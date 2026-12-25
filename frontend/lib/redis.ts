import net from 'net';
import tls from 'tls';

export class RedisReplyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RedisReplyError';
  }
}

export type RespValue = number | string | null | RedisReplyError | RespValue[];

const MAX_CACHE_PAYLOAD_BYTES = 512 * 1024;
const MAX_SOCKET_WRITE_BUFFER_BYTES = 4 * 1024 * 1024;

function encodeRespCommand(args: string[]): string {
  let out = `*${args.length}\r\n`;
  for (const arg of args) {
    const bufLen = Buffer.byteLength(arg, 'utf8');
    out += `$${bufLen}\r\n${arg}\r\n`;
  }
  return out;
}

function parseRespValues(buf: Buffer): { values: RespValue[]; consumed: number } {
  let offset = 0;
  const values: RespValue[] = [];

  const readOne = (): RespValue | undefined => {
    if (offset >= buf.length) return undefined;
    const prefix = String.fromCharCode(buf[offset]);
    const crlfIdx = buf.indexOf('\r\n', offset);
    if (crlfIdx === -1) return undefined;

    if (prefix === ':' || prefix === '+' || prefix === '-') {
      const text = buf.subarray(offset + 1, crlfIdx).toString('utf8');
      offset = crlfIdx + 2;
      if (prefix === ':') return Number(text);
      if (prefix === '-') return new RedisReplyError(text);
      return text;
    }

    if (prefix === '$') {
      const len = parseInt(buf.subarray(offset + 1, crlfIdx).toString('ascii'), 10);
      if (len === -1) {
        offset = crlfIdx + 2;
        return null;
      }
      const dataStart = crlfIdx + 2;
      const dataEnd = dataStart + len;
      if (dataEnd + 2 > buf.length) return undefined;
      const val = buf.subarray(dataStart, dataEnd).toString('utf8');
      offset = dataEnd + 2;
      return val;
    }

    if (prefix === '*') {
      const count = parseInt(buf.subarray(offset + 1, crlfIdx).toString('ascii'), 10);
      if (count === -1) {
        offset = crlfIdx + 2;
        return null;
      }
      offset = crlfIdx + 2;
      const arr: RespValue[] = [];
      for (let i = 0; i < count; i++) {
        const elem = readOne();
        if (elem === undefined) return undefined;
        arr.push(elem);
      }
      return arr;
    }

    offset = crlfIdx + 2;
    return null;
  };

  while (offset < buf.length) {
    const checkpoint = offset;
    const next = readOne();
    if (next === undefined) {
      offset = checkpoint;
      break;
    }
    values.push(next);
  }

  return { values, consumed: offset };
}

interface PendingRedisBatch {
  expected: number;
  collected: RespValue[];
  resolve: (vals: RespValue[]) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * Cliente RESP2 persistente con reconexión resiliente y pipelining seguro (SEC-2026-028, M09-012).
 */
export class PooledLocalRedisClient {
  private url: string;
  private socket: net.Socket | tls.TLSSocket | null = null;
  private connecting: Promise<void> | null = null;
  private recvBuf: Buffer = Buffer.alloc(0);
  private pending: PendingRedisBatch[] = [];
  private consecutiveFailures = 0;
  private backoffUntil = 0;

  constructor(url: string) {
    this.url = url;
  }

  private rejectAll(err: Error) {
    while (this.pending.length > 0) {
      const item = this.pending.shift()!;
      clearTimeout(item.timer);
      item.reject(err);
    }
  }

  private resetSocket(err?: Error) {
    if (this.socket) {
      this.socket.removeAllListeners();
      this.socket.destroy();
      this.socket = null;
    }
    this.recvBuf = Buffer.alloc(0);
    if (err) {
      this.consecutiveFailures = Math.min(this.consecutiveFailures + 1, 6);
      const backoffMs = Math.min(5000, 100 * Math.pow(2, this.consecutiveFailures - 1));
      this.backoffUntil = Date.now() + backoffMs;
      this.rejectAll(err);
    }
  }

  private async ensureConnected(): Promise<net.Socket | tls.TLSSocket> {
    if (this.socket && !this.socket.destroyed) return this.socket;
    if (Date.now() < this.backoffUntil) {
      throw new Error('Redis backoff active');
    }
    if (this.connecting) {
      await this.connecting;
      if (this.socket && !this.socket.destroyed) return this.socket;
    }

    const parsed = new URL(this.url);
    const host = parsed.hostname || '127.0.0.1';
    const port = Number(parsed.port) || 6379;
    const password = parsed.password ? decodeURIComponent(parsed.password) : '';
    const useTls = parsed.protocol === 'rediss:';

    this.connecting = new Promise<void>((resolve, reject) => {
      const sock = useTls
        ? tls.connect({ host, port, servername: host })
        : net.createConnection({ host, port });

      const connTimer = setTimeout(() => {
        sock.destroy();
        reject(new Error('Redis pooled connect timeout'));
      }, 400);

      sock.setKeepAlive(true, 15000);
      sock.on(useTls ? 'secureConnect' : 'connect', () => {
        clearTimeout(connTimer);
        this.socket = sock;
        this.consecutiveFailures = 0;
        this.backoffUntil = 0;
        if (!password) {
          resolve();
          return;
        }
        this.enqueueOnSocket(sock, [['AUTH', password]], 400)
          .then(() => {
            resolve();
          })
          .catch((authErr) => {
            clearTimeout(connTimer);
            this.resetSocket(authErr instanceof Error ? authErr : new Error(String(authErr)));
            reject(authErr);
          });
      });

      sock.on('data', (chunk: Buffer) => {
        this.recvBuf = Buffer.concat([this.recvBuf, chunk]);
        const { values, consumed } = parseRespValues(this.recvBuf);
        if (consumed > 0) {
          this.recvBuf = this.recvBuf.subarray(consumed);
        }
        for (const val of values) {
          const head = this.pending[0];
          if (!head) break;
          head.collected.push(val);
          if (head.collected.length >= head.expected) {
            this.pending.shift();
            clearTimeout(head.timer);
            const replyErr = head.collected.find((v): v is RedisReplyError => v instanceof RedisReplyError);
            if (replyErr) {
              head.reject(replyErr);
            } else {
              head.resolve(head.collected);
            }
          }
        }
      });

      sock.on('error', (err) => {
        clearTimeout(connTimer);
        this.resetSocket(err);
        reject(err);
      });

      sock.on('close', () => {
        this.resetSocket(new Error('Redis connection closed'));
      });
    }).finally(() => {
      this.connecting = null;
    });

    await this.connecting;
    if (!this.socket || this.socket.destroyed) {
      throw new Error('Redis socket unavailable');
    }
    return this.socket;
  }

  private enqueueOnSocket(sock: net.Socket | tls.TLSSocket, commands: string[][], timeoutMs: number): Promise<RespValue[]> {
    if (this.pending.length >= 256) {
      return Promise.reject(new Error('Redis command queue saturated'));
    }
    if (sock.writableLength > MAX_SOCKET_WRITE_BUFFER_BYTES) {
      return Promise.reject(new Error('Redis socket write buffer backpressure'));
    }
    return new Promise((resolve, reject) => {
      const entry: PendingRedisBatch = {
        expected: commands.length,
        collected: [],
        resolve,
        reject,
        timer: setTimeout(() => {
          const idx = this.pending.indexOf(entry);
          if (idx >= 0) {
            this.pending.splice(idx, 1);
            // RESP2 pipelining is strictly FIFO; reset socket to prevent framing desynchronization
            this.resetSocket(new Error('Redis TCP timeout'));
          }
          reject(new Error('Redis TCP timeout'));
        }, timeoutMs),
      };

      this.pending.push(entry);

      sock.write(commands.map(encodeRespCommand).join(''));
    });
  }

  async run(commands: string[][], readTimeoutMs = 800): Promise<RespValue[]> {
    const sock = await this.ensureConnected();
    return this.enqueueOnSocket(sock, commands, readTimeoutMs);
  }

  close(): void {
    if (this.socket && !this.socket.destroyed) {
      this.socket.destroy();
    }
    this.resetSocket();
  }
}

const globalForRedis = globalThis as unknown as {
  __portalLocalRedisPool?: { url: string; client: PooledLocalRedisClient };
};

export function closeLocalRedisPoolForTests(): void {
  if (globalForRedis.__portalLocalRedisPool) {
    globalForRedis.__portalLocalRedisPool.client.close();
    globalForRedis.__portalLocalRedisPool = undefined;
  }
}

export async function execLocalRedisCommands(redisUrl: string, commands: string[][]): Promise<RespValue[]> {
  if (!globalForRedis.__portalLocalRedisPool || globalForRedis.__portalLocalRedisPool.url !== redisUrl) {
    if (globalForRedis.__portalLocalRedisPool) {
      globalForRedis.__portalLocalRedisPool.client.close();
    }
    globalForRedis.__portalLocalRedisPool = {
      url: redisUrl,
      client: new PooledLocalRedisClient(redisUrl),
    };
  }
  return globalForRedis.__portalLocalRedisPool.client.run(commands);
}

export async function cacheGetJson<T>(key: string): Promise<T | null> {
  const redisUrl = (process.env.REDIS_URL || '').trim();
  if (!redisUrl) return null;
  try {
    const [raw] = await execLocalRedisCommands(redisUrl, [['GET', key]]);
    if (typeof raw !== 'string' || !raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function cacheGetTagVersion(tag: string): Promise<number> {
  const redisUrl = (process.env.REDIS_URL || '').trim();
  const cleanTag = tag.trim();
  if (!redisUrl || !cleanTag) return 0;
  try {
    const [raw] = await execLocalRedisCommands(redisUrl, [['GET', `cache:ver:${cleanTag}`]]);
    const n = typeof raw === 'number' ? raw : Number.parseInt(String(raw || '0'), 10);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  } catch {
    return 0;
  }
}

export async function cacheSetJson(
  key: string,
  value: unknown,
  ttlSeconds: number,
  tags: string[] = []
): Promise<boolean> {
  const redisUrl = (process.env.REDIS_URL || '').trim();
  if (!redisUrl) return false;
  const ttl = Math.max(1, Math.floor(ttlSeconds));
  try {
    const serialized = JSON.stringify(value);
    if (Buffer.byteLength(serialized, 'utf8') > MAX_CACHE_PAYLOAD_BYTES) {
      return false;
    }
    const cmds: string[][] = [['SETEX', key, String(ttl), serialized]];
    for (const tag of tags) {
      const cleanTag = tag.trim();
      if (!cleanTag) continue;
      const tagKey = `cache:tag:${cleanTag}`;
      cmds.push(['SADD', tagKey, key]);
      // R3-M09-009: GT evita acortar un TTL más largo ya establecido en el set del tag (Redis 7+)
      cmds.push(['EXPIRE', tagKey, String(Math.max(ttl, 3600)), 'GT']);
    }
    await execLocalRedisCommands(redisUrl, cmds);
    return true;
  } catch {
    return false;
  }
}

export async function cacheDeleteKey(key: string): Promise<boolean> {
  const redisUrl = (process.env.REDIS_URL || '').trim();
  const cleanKey = key.trim();
  if (!redisUrl || !cleanKey) return false;
  try {
    await execLocalRedisCommands(redisUrl, [['DEL', cleanKey]]);
    return true;
  } catch {
    return false;
  }
}

export async function cacheInvalidateTag(tag: string): Promise<number> {
  const redisUrl = (process.env.REDIS_URL || '').trim();
  const cleanTag = tag.trim();
  if (!redisUrl || !cleanTag) return 0;
  const tagKey = `cache:tag:${cleanTag}`;
  const verKey = `cache:ver:${cleanTag}`;
  let deleted = 0;
  try {
    // R3-M09-009: Incrementar versión del tag para invalidación coherente L1 RAM entre workers
    // y recorrer el set con SSCAN paginado (evita SMEMBERS bloqueante O(N)).
    await execLocalRedisCommands(redisUrl, [['INCR', verKey]]);
    let cursor = '0';
    let guard = 0;
    do {
      const [scanRes] = await execLocalRedisCommands(redisUrl, [
        ['SSCAN', tagKey, cursor, 'COUNT', '100'],
      ]);
      if (!Array.isArray(scanRes) || scanRes.length < 2) break;
      cursor = typeof scanRes[0] === 'string' ? scanRes[0] : '0';
      const batch = Array.isArray(scanRes[1])
        ? scanRes[1].filter((m): m is string => typeof m === 'string' && m.length > 0)
        : [];
      if (batch.length > 0) {
        const [delCount] = await execLocalRedisCommands(redisUrl, [['DEL', ...batch]]);
        deleted += typeof delCount === 'number' ? delCount : batch.length;
      }
      guard += 1;
    } while (cursor !== '0' && guard < 200);
    await execLocalRedisCommands(redisUrl, [['DEL', tagKey]]);
    return deleted;
  } catch {
    return deleted;
  }
}
