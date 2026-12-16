import mysql from 'mysql2/promise';
import crypto from 'crypto';
import fs from 'fs';
import { cacheGetJson, cacheSetJson } from './redis';

/**
 * Pool de conexiones MySQL con capa de traducción y soporte opcional de proxy HTTP
 * para saltar cortafuegos y bloqueos de puertos externos (ej. puerto 3306 en Raiola).
 */
const useProxy = !!process.env.DB_PROXY_URL;
const proxyUrl = process.env.DB_PROXY_URL || '';
const proxyToken = process.env.DB_PROXY_TOKEN || '';
if (
  useProxy &&
  process.env.NODE_ENV === 'production' &&
  process.env.NEXT_PHASE !== 'phase-production-build'
) {
  throw new Error('LEGACY_CONFIG_ERROR (M09-009): DB_PROXY_URL está retirado en producción; configura conexión MySQL directa en ecosierraserver.');
}
if (useProxy && !proxyToken) {
  console.warn('⚠️ Warning: DB_PROXY_URL is set but DB_PROXY_TOKEN is empty.');
}

// ─── Caché In-Memory con TTL ──────────────────────────────────────────────────
// Reduce las llamadas al proxy para queries frecuentes de solo-lectura.
// El TTL por defecto es de 5 minutos. La caché se comparte dentro del mismo
// proceso serverless mientras Vercel mantenga la instancia activa.

const CACHE_TTL_MS = 30 * 1000; // 30 segundos en L1 RAM + L2 Redis 5 min (M09-013)
const REDIS_CACHE_TTL_SEC = 300;

interface CacheEntry {
  data: any;
  expiresAt: number;
}

const queryCache = new Map<string, CacheEntry>();

/** Normaliza una query SQL para usarla como clave de caché */
function normalizeSql(sql: string): string {
  return sql.replace(/\s+/g, ' ').trim().toLowerCase();
}

/**
 * VULN-28: Determina si una query es cacheable de forma segura.
 * Solo se cachean SELECTs de tablas de catálogo estáticas públicas (ej. sectors)
 * que no contengan PII ni dependan de estados mutables de usuario/administración.
 */
const CACHEABLE_STATIC_TABLES = ['sectors', 'seo_category_metrics'];

function isCacheable(sql: string, params: any[]): boolean {
  const s = sql.trim().toLowerCase();
  if (!s.startsWith('select')) return false;
  // No cachear si tiene parámetros (queries dinámicas por ID/ciudad etc.)
  if (params && params.length > 0) return false;
  
  // Rechazar terminantemente tablas con PII o transacciones mutables
  const hasSensitiveTables = /\b(from|join)\s+`?(subscribers|premium_leads|email_tracking|alerts|sponsored_jobs|company_reviews|review_reports|job_reactions|newsletter_sponsors)`?\b/i.test(s);
  if (hasSensitiveTables) return false;

  // Solo admitir si referencia explícitamente alguna tabla de la lista blanca estática
  const hasAllowedTable = CACHEABLE_STATIC_TABLES.some(table => 
    new RegExp(`\\b(from|join)\\s+\`?${table}\`?\\b`, 'i').test(s)
  );
  return hasAllowedTable;
}

function getCached(key: string): any | null {
  const entry = queryCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    queryCache.delete(key);
    return null;
  }
  return entry.data;
}

function getCacheTagForSql(sql: string): string {
  const low = sql.toLowerCase();
  if (/\bseo_category_metrics\b/.test(low)) return 'seo-metrics';
  return 'sectors';
}

export function clearLocalDbQueryCache(): void {
  queryCache.clear();
}

export async function cachedQuery<T = any>(
  tag: string,
  key: string,
  ttlSeconds: number,
  sql: string,
  params: any[] = []
): Promise<{ rows: T[]; rowCount: number }> {
  const redisKey = `dbcache:${tag}:${key}`;
  const cached = await cacheGetJson<{ rows: T[]; rowCount: number }>(redisKey);
  if (cached && Array.isArray(cached.rows)) {
    return cached;
  }
  const result = await executeQuery(poolConnection, sql, params);
  await cacheSetJson(redisKey, result, ttlSeconds, [tag]);
  return result;
}
// ─────────────────────────────────────────────────────────────────────────────

let poolConnection: mysql.Pool | null = null;
// BUG-022: singleton del pool en globalThis para sobrevivir a HMR / multiples bundles de Next.js
const globalForDb = globalThis as unknown as { __portalMysqlPool?: mysql.Pool };
if (!useProxy && globalForDb.__portalMysqlPool) {
  poolConnection = globalForDb.__portalMysqlPool;
} else if (!useProxy) {
  const connectionLimit = Number(process.env.MYSQL_CONNECTION_LIMIT) || 25;
  const connectionString = process.env.DATABASE_URL;
  const socketPath = (process.env.MYSQL_SOCKET_PATH || '').trim() || undefined;
  const host = (process.env.MYSQL_HOST || 'localhost').trim();
  const isLocalHost = host === 'localhost' || host === '127.0.0.1';

  // SEC-2026-014: Prohibir desactivar la verificación de certificado TLS fuera de loopback/socket
  if (
    process.env.NODE_ENV === 'production' &&
    process.env.DB_SSL_REJECT_UNAUTHORIZED === 'false' &&
    (!isLocalHost || process.env.MYSQL_SSL === 'true')
  ) {
    throw new Error('SEC-2026-014: DB_SSL_REJECT_UNAUTHORIZED=false está prohibido para conexiones TLS a MySQL en producción.');
  }

  let caPem: string | undefined;
  const caPath = (process.env.MYSQL_SSL_CA || '').trim();
  if (caPath && fs.existsSync(caPath)) {
    caPem = fs.readFileSync(caPath, 'utf-8');
  }

  // VULN-14 & SEC-2026-014: En socket Unix local no hay tráfico por red; en TCP se exige TLS verificado por defecto.
  const sslOptions =
    !socketPath && (process.env.MYSQL_SSL === 'true' || !isLocalHost)
      ? {
          rejectUnauthorized: process.env.DB_SSL_REJECT_UNAUTHORIZED !== 'false',
          ...(caPem ? { ca: caPem } : {}),
        }
      : undefined;

  poolConnection = connectionString
    ? mysql.createPool({
        uri: connectionString,
        connectionLimit,
        queueLimit: 50,
        waitForConnections: true,
        idleTimeout: 30000,
        connectTimeout: 5000,
        enableKeepAlive: true,
        keepAliveInitialDelay: 10000,
        ssl: sslOptions,
      })
    : mysql.createPool({
        ...(socketPath ? { socketPath } : { host, port: Number(process.env.MYSQL_PORT) || 3306 }),
        user: process.env.MYSQL_USER,
        password: process.env.MYSQL_PASSWORD,
        database: process.env.MYSQL_DATABASE,
        connectionLimit,
        queueLimit: 50,
        waitForConnections: true,
        idleTimeout: 30000,
        connectTimeout: 5000,
        enableKeepAlive: true,
        keepAliveInitialDelay: 10000,
        ...(sslOptions ? { ssl: sslOptions } : {}),
      });
  globalForDb.__portalMysqlPool = poolConnection;
}

export function getDbPoolHealth(): {
  configured: boolean;
  allConnections: number | null;
  freeConnections: number | null;
  queuedRequests: number | null;
} {
  const internalPool = (poolConnection as unknown as {
    pool?: {
      _allConnections?: unknown[];
      _freeConnections?: unknown[];
      _connectionQueue?: unknown[];
    };
  })?.pool;
  if (!internalPool) {
    return { configured: Boolean(poolConnection), allConnections: null, freeConnections: null, queuedRequests: null };
  }
  return {
    configured: true,
    allConnections: Array.isArray(internalPool._allConnections) ? internalPool._allConnections.length : null,
    freeConnections: Array.isArray(internalPool._freeConnections) ? internalPool._freeConnections.length : null,
    queuedRequests: Array.isArray(internalPool._connectionQueue) ? internalPool._connectionQueue.length : null,
  };
}


// Códigos de error típicos de fallos de conexión
const CONNECTION_ERRORS = [
  'ECONNREFUSED',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EHOSTUNREACH',
  'ER_ACCESS_DENIED_ERROR',
  'PROTOCOL_CONNECTION_LOST',
  'HANDSHAKE_TIMEOUT'
];

/**
 * Traduce marcadores de PostgreSQL ($1, $2, ...) y sintaxis ILIKE a MySQL (?).
 */
export function translatePostgresToMysql(sql: string, params: any[] = []): { mysqlSql: string; mysqlParams: any[] } {
  let mysqlParams: any[] = [];
  let hasPgPlaceholders = false;

  let mysqlSql = '';
  let inString = false;
  let stringChar = '';
  for (let i = 0; i < sql.length; i++) {
    const char = sql[i];
    if (inString) {
      if (char === stringChar) {
        let backslashCount = 0;
        let k = i - 1;
        while (k >= 0 && sql[k] === '\\') {
          backslashCount++;
          k--;
        }
        if (backslashCount % 2 === 0) {
          inString = false;
        }
      }
      mysqlSql += char;
    } else {
      if (char === "'" || char === '"') {
        inString = true;
        stringChar = char;
        mysqlSql += char;
      } else if (char === '$') {
        let j = i + 1;
        let numStr = '';
        while (j < sql.length && sql[j] >= '0' && sql[j] <= '9') {
          numStr += sql[j];
          j++;
        }
        if (numStr.length > 0) {
          hasPgPlaceholders = true;
          const pgIndex = parseInt(numStr, 10) - 1;
          if (params && pgIndex >= 0 && pgIndex < params.length) {
            mysqlParams.push(params[pgIndex]);
          } else {
            mysqlParams.push(null);
          }
          mysqlSql += '?';
          i = j - 1;
        } else {
          mysqlSql += char;
        }
      } else if (
        sql.substring(i, i + 5).toUpperCase() === 'ILIKE' &&
        (i === 0 || !/[a-zA-Z0-9_]/.test(sql[i - 1])) &&
        (i + 5 >= sql.length || !/[a-zA-Z0-9_]/.test(sql[i + 5]))
      ) {
        mysqlSql += 'LIKE';
        i += 4;
      } else {
        mysqlSql += char;
      }
    }
  }

  if (!hasPgPlaceholders && params && params.length > 0) {
    mysqlParams = params;
  }

  return { mysqlSql, mysqlParams };
}

/**
 * Envía una petición HTTP al proxy PHP con timeout estricto (SEC-012).
 */
async function sendProxyRequest(payload: Record<string, any>) {
  if (
    process.env.NODE_ENV === 'production' &&
    process.env.NEXT_PHASE !== 'phase-production-build'
  ) {
    throw new Error('LEGACY_CONFIG_ERROR (M09-009): DB_PROXY_URL está retirado en producción; configura conexión MySQL directa en ecosierraserver.');
  }
  if (!proxyUrl) {
    throw new Error('DB_PROXY_URL no configurado.');
  }
  const body = JSON.stringify(payload);
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const nonce = crypto.randomBytes(16).toString('hex');
  const signature = proxyToken
    ? crypto.createHmac('sha256', proxyToken).update(`${timestamp}.${nonce}.${body}`).digest('hex')
    : '';

  const response = await fetch(proxyUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Proxy-Token': proxyToken,
      'X-Proxy-Timestamp': timestamp,
      'X-Proxy-Nonce': nonce,
      ...(signature ? { 'X-Proxy-Signature': signature } : {}),
    },
    body,
    cache: 'no-store',
    signal: AbortSignal.timeout(8000),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Proxy status ${response.status}: ${errText}`);
  }

  const resJson = await response.json();
  if (!resJson.success) {
    throw new Error(resJson.error || 'Unknown proxy error');
  }
  return resJson;
}

/**
 * Helper interno para traducir y ejecutar consultas SQL de formato Postgres a MySQL.
 */
async function executeQuery(conn: mysql.Pool | mysql.PoolConnection | null, sql: string, params: any[] = []) {
  const { mysqlSql, mysqlParams } = translatePostgresToMysql(sql, params);

  if (useProxy) {
    try {
      const resJson = await sendProxyRequest({ sql: mysqlSql, params: mysqlParams });
      if (resJson.truncated) {
        // BUG-021: el proxy corto el resultado; no debe pasar desapercibido
        console.error(`⚠️ db_proxy.php truncó el resultado (DB_PROXY_MAX_ROWS). Consulta: ${mysqlSql.slice(0, 160)}`);
      }
      const rows = resJson.rows || [];
      const rowCount = typeof resJson.affected_rows === 'number'
        ? resJson.affected_rows
        : (Array.isArray(rows) ? rows.length : 0);
      return {
        rows,
        rowCount,
      };
    } catch (error: any) {
      console.error('❌ Error de consulta en MySQL vía Proxy:', error);
      throw error;
    }
  } else if (conn) {
    // Ejecución directa de mysql2: Priorizar conn.execute (server-side prepared statements) cuando hay parámetros
    try {
      let rows: any;
      if (mysqlParams && mysqlParams.length > 0) {
        try {
          const [result] = await conn.execute(mysqlSql, mysqlParams);
          rows = result;
        } catch (execErr: any) {
          // Fallback a conn.query si la consulta particular no es preparable en el motor
          const [result] = await conn.query(mysqlSql, mysqlParams);
          rows = result;
        }
      } else {
        const [result] = await conn.query(mysqlSql);
        rows = result;
      }
      const rowCount = Array.isArray(rows)
        ? rows.length
        : (typeof (rows as any)?.affectedRows === 'number' ? (rows as any).affectedRows : 0);
      return {
        rows: rows as any[],
        rowCount,
      };
    } catch (error: any) {
      console.error('❌ Error de consulta directa en MySQL:', error);
      throw error;
    }
  }
  return { rows: [], rowCount: 0 };
}

function setCache(key: string, data: any): void {
  if (queryCache.size > 200) {
    const now = Date.now();
    for (const [k, v] of queryCache.entries()) {
      if (now > v.expiresAt) queryCache.delete(k);
    }
  }
  queryCache.set(key, { data, expiresAt: Date.now() + CACHE_TTL_MS });
}

const pool = {
  // Método directo de consulta en el pool con L1 30s + L2 Redis 5m por tag (M09-013)
  async query(sql: string, params: any[] = []) {
    if (isCacheable(sql, params)) {
      const cacheKey = normalizeSql(sql);
      const cachedL1 = getCached(cacheKey);
      if (cachedL1) {
        return cachedL1;
      }
      const tag = getCacheTagForSql(cacheKey);
      const redisKey = `dbq:${tag}:${crypto.createHash('sha1').update(cacheKey).digest('hex').slice(0, 16)}`;
      const cachedL2 = await cacheGetJson<any>(redisKey);
      if (cachedL2 && Array.isArray(cachedL2.rows)) {
        setCache(cacheKey, cachedL2);
        return cachedL2;
      }
      const result = await executeQuery(poolConnection, sql, params);
      setCache(cacheKey, result);
      await cacheSetJson(redisKey, result, REDIS_CACHE_TTL_SEC, [tag]);
      return result;
    }

    return await executeQuery(poolConnection, sql, params);
  },


  // Método connect para adquirir un cliente de forma compatible con PG
  async connect() {
    if (useProxy) {
      // SEC-009: En modo proxy HTTP, acumular sentencias entre START TRANSACTION y COMMIT
      // para ejecutarlas como un lote transaccional atómico real ($pdo->beginTransaction() en db_proxy.php).
      let inTransaction = false;
      let txQueue: Array<{ sql: string; params: any[] }> = [];

      return {
        async query(sql: string, params: any[] = []) {
          const { mysqlSql, mysqlParams } = translatePostgresToMysql(sql, params);
          const upper = mysqlSql.trim().toUpperCase();

          if (upper === 'START TRANSACTION' || upper === 'BEGIN') {
            inTransaction = true;
            txQueue = [];
            return { rows: [], rowCount: 0 };
          }
          if (upper === 'ROLLBACK') {
            inTransaction = false;
            txQueue = [];
            return { rows: [], rowCount: 0 };
          }
          if (upper === 'COMMIT') {
            if (!inTransaction) return { rows: [], rowCount: 0 };
            const batchToRun = txQueue;
            inTransaction = false;
            txQueue = [];
            if (batchToRun.length === 0) return { rows: [], rowCount: 0 };
            const resJson = await sendProxyRequest({ batch: batchToRun });
            const last = Array.isArray(resJson.results) && resJson.results.length > 0
              ? resJson.results[resJson.results.length - 1]
              : { rows: [] };
            const lastRows = last.rows || [];
            const lastRowCount = typeof last.affected_rows === 'number'
              ? last.affected_rows
              : (Array.isArray(lastRows) ? lastRows.length : 0);
            return { rows: lastRows, rowCount: lastRowCount };
          }

          if (inTransaction) {
            if (upper.startsWith('SELECT') || upper.startsWith('SHOW')) {
              // BUG-002: el proxy solo ejecuta lotes de escritura al hacer COMMIT, por lo que una lectura
              // intermedia no puede ser transaccional. En lugar de abortar (lo que rompia los webhooks de
              // Stripe) se ejecuta de inmediato fuera del lote y se descarta FOR UPDATE, que no tendria
              // efecto. La idempotencia debe apoyarse en UPDATE condicionales; con conexion MySQL directa
              // (sin DB_PROXY_URL) el bloqueo FOR UPDATE sigue siendo real.
              const readSql = mysqlSql.replace(/\s+FOR\s+UPDATE\s*$/i, '');
              return executeQuery(null, readSql, mysqlParams);
            }
            txQueue.push({ sql: mysqlSql, params: mysqlParams });
            return { rows: [], rowCount: 0 };
          }

          return executeQuery(null, sql, params);
        },
        release() {
          inTransaction = false;
          txQueue = [];
        }
      };
    }
    
    let connection: mysql.PoolConnection | null = null;
    let connectionPromise: Promise<mysql.PoolConnection> | null = null;
    let released = false;
    // BUG-022: seguimiento de transaccion abierta para hacer ROLLBACK automatico en release()
    let inTx = false;
    const ensureConnection = async (): Promise<mysql.PoolConnection> => {
      if (connection) return connection;
      if (!connectionPromise) {
        connectionPromise = poolConnection!
          .getConnection()
          .then((conn) => {
            if (released) {
              conn.release();
              throw new Error('Connection released before acquisition completed');
            }
            connection = conn;
            return conn;
          })
          .catch((err) => {
            connectionPromise = null;
            throw err;
          });
      }
      return connectionPromise;
    };
    return {
      async query(sql: string, params: any[] = []) {
        const conn = await ensureConnection();
        const u = sql.trim().toUpperCase();
        if (u === 'BEGIN' || u === 'START TRANSACTION') inTx = true;
        const result = await executeQuery(conn, sql, params);
        if (u === 'COMMIT' || u === 'ROLLBACK') inTx = false;
        return result;
      },
      release() {
        released = true;
        const conn = connection;
        connection = null;
        connectionPromise = null;
        if (!conn) {
          inTx = false;
          return;
        }
        if (inTx) {
          inTx = false;
          // Fire-and-forget: nunca devolver al pool una conexion con locks/cambios pendientes
          conn.rollback().catch(() => {}).finally(() => conn.release());
          return;
        }
        conn.release();
      }
    };
  },
  
  // Método para cerrar el pool
  async end() {
    if (poolConnection) {
      try {
        await poolConnection.end();
      } catch (e) {}
    }
  }
};

export default pool;
