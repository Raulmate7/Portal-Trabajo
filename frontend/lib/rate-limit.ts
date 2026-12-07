import net from 'net';
import tls from 'tls';

interface RateLimitInfo {
  count: number;
  resetAt: number;
}

/**
 * Normaliza direcciones IP para mitigar ataques de rotación de direcciones (Vector 18).
 * Para IPv6: agrupa por prefijo /64 (primeros 4 hextetos).
 * Para IPv4: elimina puertos espurios y espacios.
 */
export function normalizeIp(rawIp: string | null | undefined): string {
  if (!rawIp || typeof rawIp !== 'string') return '127.0.0.1';
  let ip = rawIp.trim();

  if (/^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}:\d+$/.test(ip)) {
    ip = ip.split(':')[0];
  }

  if (ip.includes(':')) {
    const parts = ip.split(':').filter(p => p.length > 0);
    if (parts.length >= 4) {
      return `${parts.slice(0, 4).join(':')}::/64`.toLowerCase();
    }
    return ip.toLowerCase();
  }

  return ip;
}

/**
 * Cliente RESP2 persistente y atomicidad MULTI/EXEC sobre socket único para Redis local (SEC-2026-028).
 */
type RespValue = number | string | null | RespValue[];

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

    // Fallback: descartar línea desconocida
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

class PooledLocalRedisClient {
  private url: string;
  private socket: net.Socket | tls.TLSSocket | null = null;
  private connecting: Promise<void> | null = null;
  private recvBuf: Buffer = Buffer.alloc(0);
  private pending: PendingRedisBatch[] = [];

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
    if (err) this.rejectAll(err);
  }

  private async ensureConnected(): Promise<net.Socket | tls.TLSSocket> {
    if (this.socket && !this.socket.destroyed) return this.socket;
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
        if (!password) {
          resolve();
          return;
        }
        // Autenticar una única vez al abrir la conexión persistente
        this.enqueueOnSocket(sock, [['AUTH', password]], 400)
          .then((res) => {
            if (String(res[0] || '').toUpperCase().startsWith('ERR')) {
              reject(new Error(String(res[0])));
            } else {
              resolve();
            }
          })
          .catch(reject);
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
            head.resolve(head.collected);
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
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = this.pending.findIndex((p) => p.resolve === resolve);
        if (idx >= 0) this.pending.splice(idx, 1);
        this.resetSocket(new Error('Redis TCP timeout'));
        reject(new Error('Redis TCP timeout'));
      }, timeoutMs);

      this.pending.push({
        expected: commands.length,
        collected: [],
        resolve,
        reject,
        timer,
      });

      sock.write(commands.map(encodeRespCommand).join(''));
    });
  }

  async run(commands: string[][]): Promise<RespValue[]> {
    const sock = await this.ensureConnected();
    return this.enqueueOnSocket(sock, commands, 400);
  }

  close(): void {
    if (this.socket && !this.socket.destroyed) {
      this.socket.destroy();
    }
    this.resetSocket(new Error('Redis pool closed'));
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
    globalForRedis.__portalLocalRedisPool = {
      url: redisUrl,
      client: new PooledLocalRedisClient(redisUrl),
    };
  }
  return globalForRedis.__portalLocalRedisPool.client.run(commands);
}

let redisMissingWarned = false;

export class RateLimiter {
  private ipMap: Map<string, RateLimitInfo> = new Map();
  private windowMs: number;
  private maxRequests: number;
  private name: string;
  private failClosed: boolean;

  constructor(windowMs: number, maxRequests: number, name: string = 'default', failClosed: boolean = false) {
    this.windowMs = windowMs;
    this.maxRequests = maxRequests;
    this.name = name;
    this.failClosed = failClosed;
  }

  /**
   * @deprecated Usar limitAsync() o limitKeyAsync() para soportar Redis distribuido/local.
   */
  limit(rawIp: string): { success: boolean; limit: number; remaining: number; reset: number } {
    const ip = normalizeIp(rawIp);
    return this.limitLocalKey(ip);
  }

  private limitLocalKey(key: string): { success: boolean; limit: number; remaining: number; reset: number } {
    const now = Date.now();
    let info = this.ipMap.get(key);

    if (!info || info.resetAt < now) {
      info = { count: 0, resetAt: now + this.windowMs };
    }

    info.count++;
    this.ipMap.set(key, info);

    if (this.ipMap.size > 5000) {
      this.cleanup();
    }

    const remaining = Math.max(0, this.maxRequests - info.count);
    return {
      success: info.count <= this.maxRequests,
      limit: this.maxRequests,
      remaining,
      reset: info.resetAt
    };
  }

  async limitAsync(rawIp: string): Promise<{ success: boolean; limit: number; remaining: number; reset: number }> {
    const ip = normalizeIp(rawIp);
    return this.limitKeyAsync(ip);
  }

  /**
   * Rate limiting sobre clave arbitraria usando Redis local (REDIS_URL), Upstash REST o fallback LRU en RAM.
   */
  async limitKeyAsync(rawKey: string): Promise<{ success: boolean; limit: number; remaining: number; reset: number }> {
    const safeKey = rawKey.trim().slice(0, 160);
    const redisKey = `ratelimit:${this.name}:${safeKey}`;

    // 1. Priorizar Redis local TCP agrupando MULTI/EXEC atómico en una sola operación (SEC-2026-028)
    const localRedisUrl = process.env.REDIS_URL;
    if (localRedisUrl) {
      try {
        const res = await execLocalRedisCommands(localRedisUrl, [
          ['MULTI'],
          ['INCR', redisKey],
          ['PEXPIRE', redisKey, String(this.windowMs), 'NX'],
          ['PTTL', redisKey],
          ['EXEC'],
        ]);
        const execArr = Array.isArray(res[4]) ? (res[4] as RespValue[]) : [];
        const count = Number(execArr[0] ?? 1);
        const pttl = Number(execArr[2] ?? this.windowMs);
        const now = Date.now();
        return {
          success: count <= this.maxRequests,
          limit: this.maxRequests,
          remaining: Math.max(0, this.maxRequests - count),
          reset: now + (pttl > 0 ? pttl : this.windowMs),
        };
      } catch (redisErr) {
        console.error(`❌ Error Redis local en RateLimiter(${this.name}):`, redisErr);
        if (this.failClosed && isFailClosedEnabled()) {
          return { success: false, limit: this.maxRequests, remaining: 0, reset: Date.now() + this.windowMs };
        }
      }
    }

    if (process.env.NODE_ENV === 'production' && !localRedisUrl && !process.env.UPSTASH_REDIS_REST_URL && !redisMissingWarned) {
      redisMissingWarned = true;
      console.error('CRITICAL: REDIS_URL/UPSTASH_REDIS_REST_URL no configurado en producción; rate-limit usando RAM local por worker.');
    }

    // 2. Upstash Redis REST si está configurado
    const redisUrl = process.env.UPSTASH_REDIS_REST_URL;
    const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN;
    if (redisUrl && redisToken) {
      try {
        const res = await fetch(`${redisUrl}/pipeline`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${redisToken}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify([
            ['INCR', redisKey],
            ['PTTL', redisKey]
          ]),
          cache: 'no-store'
        });

        if (res.ok) {
          const data = await res.json();
          const count = Number(data[0]?.result || 1);
          let pttl = Number(data[1]?.result || -1);

          if (pttl < 0) {
            await fetch(`${redisUrl}/pexpire/${encodeURIComponent(redisKey)}/${this.windowMs}`, {
              method: 'POST',
              headers: { Authorization: `Bearer ${redisToken}` },
              cache: 'no-store'
            }).catch(() => {});
            pttl = this.windowMs;
          }

          const now = Date.now();
          return {
            success: count <= this.maxRequests,
            limit: this.maxRequests,
            remaining: Math.max(0, this.maxRequests - count),
            reset: now + (pttl > 0 ? pttl : this.windowMs)
          };
        }
      } catch {
        // Fallback a memoria
      }
    }

    // 3. Fallback LRU acotado en memoria
    return this.limitLocalKey(safeKey);
  }

  reset(rawIp: string): void {
    const ip = normalizeIp(rawIp);
    this.ipMap.delete(ip);
  }

  /**
   * Purga el contador de rate limit tanto en memoria local como en Redis local/Upstash (SEC-020).
   */
  async resetAsync(rawIp: string): Promise<void> {
    const ip = normalizeIp(rawIp);
    this.ipMap.delete(ip);
    const redisKey = `ratelimit:${this.name}:${ip}`;

    const localRedisUrl = process.env.REDIS_URL;
    if (localRedisUrl) {
      try {
        await execLocalRedisCommands(localRedisUrl, [['DEL', redisKey]]);
      } catch {}
    }

    const redisUrl = process.env.UPSTASH_REDIS_REST_URL;
    const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN;
    if (redisUrl && redisToken) {
      try {
        await fetch(`${redisUrl}/del/${encodeURIComponent(redisKey)}`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${redisToken}` },
          cache: 'no-store'
        });
      } catch {}
    }
  }

  private cleanup() {
    const now = Date.now();
    for (const [ip, info] of this.ipMap.entries()) {
      if (info.resetAt < now) {
        this.ipMap.delete(ip);
      }
    }
    if (this.ipMap.size > 5000) {
      let toRemove = this.ipMap.size - 4000;
      for (const ip of this.ipMap.keys()) {
        this.ipMap.delete(ip);
        toRemove--;
        if (toRemove <= 0) break;
      }
    }
  }
}

// Instancias globales de limitadores para distintos endpoints con nombres para Redis
export const freshAlertsLimiter = new RateLimiter(60000, 10, 'fresh_alerts'); // 10 req / min
export const trackOpenLimiter = new RateLimiter(60000, 20, 'track_open'); // 20 req / min
export const trackClickLimiter = new RateLimiter(60000, 30, 'track_click'); // 30 req / min
export const vacantesWidgetLimiter = new RateLimiter(60000, 30, 'widget_vacantes'); // 30 req / min
export const checkoutLimiter = new RateLimiter(60000, 5, 'checkout', true); // 5 req / min
export const adminAuthLimiter = new RateLimiter(15 * 60 * 1000, 5, 'admin_auth', true); // 5 intentos / 15 min
// SEC-2026-017: limitadores globales independientes de IP (anti rotación de IPs)
export const adminAuthGlobalLimiter = new RateLimiter(15 * 60 * 1000, 20, 'admin_auth_global', true); // 20 envíos / 15 min en total
export const adminChallengeGlobalLimiter = new RateLimiter(5 * 60 * 1000, 3, 'admin_2fa_issue_global', true); // 3 códigos / 5 min en total
export const adminActionLimiter = new RateLimiter(60000, 30, 'admin_action'); // 30 req / min
export const companyLogoLimiter = new RateLimiter(60000, 60, 'company_logo'); // 60 req / min
export const jobsApiLimiter = new RateLimiter(60000, 60, 'jobs_api'); // 60 req / min
export const salariosLimiter = new RateLimiter(60000, 40, 'salarios_api'); // 40 req / min
export const indexJobLimiter = new RateLimiter(60000, 30, 'index_job'); // 30 req / min
export const subscribeLimiter = new RateLimiter(60000, 6, 'subscribe'); // 6 req / min
export const unsubscribeLinkLimiter = new RateLimiter(15 * 60 * 1000, 3, 'unsub_link'); // 3 req / 15 min
export const actionsRateLimiter = new RateLimiter(60000, 10, 'actions'); // 10 req / min
export const userLoginLimiter = new RateLimiter(15 * 60 * 1000, 5, 'user_login', true); // 5 intentos / 15 min
export const userRegisterLimiter = new RateLimiter(15 * 60 * 1000, 5, 'user_register', true); // 5 registros / 15 min
export const passwordResetLimiter = new RateLimiter(15 * 60 * 1000, 3, 'password_reset', true); // 3 solicitudes / 15 min
export const metricsCollectLimiter = new RateLimiter(60000, 120, 'metrics_collect'); // 120 eventos / min por IP
export const streakLimiter = new RateLimiter(60000, 30, 'streak'); // 30 req / min por IP (dedicado)

/**
 * SEC-057: Respuesta 429 estándar con cabeceras Retry-After y X-RateLimit-*.
 */
export function rateLimitResponse(
  result: { limit: number; remaining: number; reset: number },
  message: string = 'Demasiadas solicitudes. Por favor, espera un momento.'
) {
  const retryAfterSec = Math.max(1, Math.ceil((result.reset - Date.now()) / 1000));
  return new Response(JSON.stringify({ error: message }), {
    status: 429,
    headers: {
      'Content-Type': 'application/json',
      'Retry-After': String(retryAfterSec),
      'X-RateLimit-Limit': String(result.limit),
      'X-RateLimit-Remaining': String(result.remaining),
      'X-RateLimit-Reset': String(Math.ceil(result.reset / 1000)),
    },
  });
}

/**
 * SEC-2026-018: En producción el rate limiting falla cerrado por defecto salvo RATE_LIMIT_FAIL_CLOSED=false.
 */
export function isFailClosedEnabled(): boolean {
  const flag = process.env.RATE_LIMIT_FAIL_CLOSED;
  if (process.env.NODE_ENV === 'production') return flag !== 'false';
  return flag === 'true';
}

/**
 * SEC-2026-018: Selección de IP cliente a partir de cabeceras.
 * Prioriza `x-verified-client-ip`, que Nginx fija sobrescribiendo cualquier valor del cliente
 * (el puerto de Next.js escucha solo en loopback). Los fallbacks heredados se mantienen para
 * entornos sin Nginx actualizado y para desarrollo.
 */
export function pickClientIpFromHeaders(get: (name: string) => string | null | undefined): string {
  const verified = get('x-verified-client-ip');
  if (verified && verified.trim()) return verified.trim();

  const cfIp = get('cf-connecting-ip');
  if (cfIp) return cfIp.trim();

  const realIp = get('x-real-ip');
  if (realIp) return realIp.trim();

  const forwardedFor = get('x-forwarded-for');
  if (forwardedFor) {
    const ips = forwardedFor.split(',').map(s => s.trim()).filter(Boolean);
    if (ips.length > 0) {
      return ips[ips.length - 1];
    }
  }

  return '127.0.0.1';
}

export function getClientIp(request: Request): string {
  const nextReq = request as any;
  if (nextReq.ip && typeof nextReq.ip === 'string') {
    return nextReq.ip.trim();
  }
  return pickClientIpFromHeaders((name) => request.headers.get(name));
}
