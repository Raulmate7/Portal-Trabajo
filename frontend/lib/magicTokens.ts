import crypto from 'crypto';
import pool from './db';
import { execLocalRedisCommands } from './rate-limit';

const MAGIC_LINK_TTL_MS = 30 * 60 * 1000; // 30 minutos (SEC-022)
const revokedMagicTokens = new Map<string, number>();

export function cleanupRevokedMagicTokens(maxSize: number = 2000) {
  const now = Date.now();
  for (const [key, expiry] of revokedMagicTokens.entries()) {
    if (expiry < now) {
      revokedMagicTokens.delete(key);
    }
  }
  if (revokedMagicTokens.size > maxSize) {
    const entries = Array.from(revokedMagicTokens.entries()).sort((a, b) => a[1] - b[1]);
    const excess = entries.length - maxSize;
    for (let i = 0; i < excess; i++) {
      revokedMagicTokens.delete(entries[i][0]);
    }
  }
}

export function _setRevokedMagicTokenForTest(key: string, expiry: number) {
  revokedMagicTokens.set(key, expiry);
}

export function _getRevokedMagicTokensSizeForTest(): number {
  return revokedMagicTokens.size;
}

export function _hasRevokedMagicTokenForTest(key: string): boolean {
  return revokedMagicTokens.has(key);
}

export function _clearRevokedMagicTokensForTest() {
  revokedMagicTokens.clear();
}

async function ensureMagicTokenTable(): Promise<void> {
  // CAND-029: La tabla revoked_magic_tokens se garantiza en backend/consolidate_production_schema.py
  return;
}

function getMagicLinkSecret(): string | null {
  const secret =
    process.env.MAGIC_LINK_SECRET ||
    (process.env.NODE_ENV === 'production' ? undefined : process.env.CRON_SECRET);
  return secret && secret.trim() !== '' ? secret.trim() : null;
}

export function extractMagicJti(token: string): string {
  const parts = token.split('.');
  if (parts.length === 3 && parts[1]) {
    return parts[1].slice(0, 64);
  }
  return crypto.createHash('sha256').update(token).digest('hex');
}

export async function revokeSecureToken(token: string, ttlMs: number = MAGIC_LINK_TTL_MS): Promise<void> {
  if (!token || typeof token !== 'string') return;
  const expiresAt = Date.now() + ttlMs;
  const jti = extractMagicJti(token);

  revokedMagicTokens.set(token, expiresAt);
  revokedMagicTokens.set(jti, expiresAt);
  if (revokedMagicTokens.size > 2000) {
    cleanupRevokedMagicTokens();
  }

  const ttlSec = Math.max(1, Math.ceil(ttlMs / 1000));
  const localRedisUrl = process.env.REDIS_URL;
  if (localRedisUrl) {
    try {
      await execLocalRedisCommands(localRedisUrl, [
        ['SET', `magic_revoked:${jti}`, '1', 'EX', String(ttlSec)],
      ]);
    } catch {}
  }

  const redisUrl = process.env.UPSTASH_REDIS_REST_URL;
  const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (redisUrl && redisToken) {
    try {
      await fetch(`${redisUrl}/set/magic_revoked:${encodeURIComponent(jti)}/1/EX/${ttlSec}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${redisToken}` },
        cache: 'no-store',
      });
    } catch {}
  }

  await ensureMagicTokenTable();
  try {
    await pool.query(
      'INSERT IGNORE INTO revoked_magic_tokens (jti, expires_at) VALUES ($1, $2)',
      [jti, expiresAt]
    );
    if (Math.random() < 0.05) {
      pool.query('DELETE FROM revoked_magic_tokens WHERE expires_at < $1 LIMIT 250', [Date.now()]).catch(() => {});
    }
  } catch {}
}

export function generateSecureToken(email: string): string {
  const secret = getMagicLinkSecret();
  if (!secret) throw new Error('MAGIC_LINK_SECRET no configurado');
  const timestamp = Date.now();
  const nonce = crypto.randomBytes(16).toString('hex');
  const hash = crypto
    .createHmac('sha256', secret)
    .update(`${email.trim().toLowerCase()}:${timestamp}:${nonce}`)
    .digest('hex');
  return `${timestamp}.${nonce}.${hash}`;
}

export async function isTokenRevokedAsync(token: string): Promise<boolean> {
  if (!token || typeof token !== 'string') return true;
  if (revokedMagicTokens.has(token)) return true;

  const jti = extractMagicJti(token);
  if (revokedMagicTokens.has(jti)) return true;

  const now = Date.now();
  const localRedisUrl = process.env.REDIS_URL;
  if (localRedisUrl) {
    try {
      const [val] = await execLocalRedisCommands(localRedisUrl, [['GET', `magic_revoked:${jti}`]]);
      if (val) {
        revokedMagicTokens.set(jti, now + MAGIC_LINK_TTL_MS);
        return true;
      }
    } catch {}
  }

  const redisUrl = process.env.UPSTASH_REDIS_REST_URL;
  const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (redisUrl && redisToken) {
    try {
      const r = await fetch(`${redisUrl}/get/magic_revoked:${encodeURIComponent(jti)}`, {
        headers: { Authorization: `Bearer ${redisToken}` },
        cache: 'no-store',
      });
      if (r.ok) {
        const d = await r.json();
        if (d?.result) {
          revokedMagicTokens.set(jti, now + MAGIC_LINK_TTL_MS);
          return true;
        }
      }
    } catch {}
  }

  await ensureMagicTokenTable();
  try {
    const dbRes = await pool.query(
      'SELECT 1 FROM revoked_magic_tokens WHERE jti = $1 LIMIT 1',
      [jti]
    );
    if (dbRes.rows && dbRes.rows.length > 0) {
      revokedMagicTokens.set(jti, now + MAGIC_LINK_TTL_MS);
      return true;
    }
  } catch {}
  return false;
}

export async function verifySecureToken(email: string, token: string): Promise<boolean> {
  const primarySecret = getMagicLinkSecret();
  const legacySecret =
    process.env.NODE_ENV === 'production' ? (process.env.CRON_SECRET || '').trim() : '';
  if ((!primarySecret && !legacySecret) || !token || !token.includes('.')) return false;

  if (revokedMagicTokens.has(token)) {
    return false;
  }

  const parts = token.split('.');
  if (parts.length !== 3) return false;

  const cleanEmail = email.trim().toLowerCase();
  const [timestampStr, nonce, hash] = parts;
  const timestamp = parseInt(timestampStr, 10);
  if (isNaN(timestamp) || !nonce || nonce.length < 16) return false;

  const now = Date.now();
  if (now - timestamp > MAGIC_LINK_TTL_MS || now < timestamp) return false;

  const jti = extractMagicJti(token);
  if (revokedMagicTokens.has(jti)) return false;

  const matchesWith = (sec: string): boolean => {
    const expectedHash = crypto
      .createHmac('sha256', sec)
      .update(`${cleanEmail}:${timestampStr}:${nonce}`)
      .digest('hex');
    if (!hash || hash.length !== expectedHash.length) return false;
    return crypto.timingSafeEqual(Buffer.from(hash, 'utf-8'), Buffer.from(expectedHash, 'utf-8'));
  };

  const sigValid =
    (primarySecret ? matchesWith(primarySecret) : false) ||
    (legacySecret && legacySecret !== primarySecret ? matchesWith(legacySecret) : false);
  if (!sigValid) {
    return false;
  }

  const localRedisUrl = process.env.REDIS_URL;
  if (localRedisUrl) {
    try {
      const [val] = await execLocalRedisCommands(localRedisUrl, [['GET', `magic_revoked:${jti}`]]);
      if (val) {
        revokedMagicTokens.set(jti, now + MAGIC_LINK_TTL_MS);
        return false;
      }
    } catch {}
  }

  const redisUrl = process.env.UPSTASH_REDIS_REST_URL;
  const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (redisUrl && redisToken) {
    try {
      const r = await fetch(`${redisUrl}/get/magic_revoked:${encodeURIComponent(jti)}`, {
        headers: { Authorization: `Bearer ${redisToken}` },
        cache: 'no-store',
      });
      if (r.ok) {
        const d = await r.json();
        if (d?.result) {
          revokedMagicTokens.set(jti, now + MAGIC_LINK_TTL_MS);
          return false;
        }
      }
    } catch {}
  }

  await ensureMagicTokenTable();
  try {
    const dbRes = await pool.query(
      'SELECT 1 FROM revoked_magic_tokens WHERE jti = $1 LIMIT 1',
      [jti]
    );
    if (dbRes.rows && dbRes.rows.length > 0) {
      revokedMagicTokens.set(jti, now + MAGIC_LINK_TTL_MS);
      return false;
    }
  } catch {}

  return true;
}

/**
 * CAND-029: Consumo atómico de un solo uso para evitar carreras TOCTOU entre validación y revocación.
 */
export async function consumeSecureToken(
  email: string,
  token: string,
  ttlMs: number = MAGIC_LINK_TTL_MS
): Promise<boolean> {
  const valid = await verifySecureToken(email, token);
  if (!valid) return false;

  const jti = extractMagicJti(token);
  const ttlSec = Math.max(1, Math.ceil(ttlMs / 1000));
  const localRedisUrl = process.env.REDIS_URL;
  if (localRedisUrl) {
    try {
      const [claimed] = await execLocalRedisCommands(localRedisUrl, [
        ['SET', `magic_revoked:${jti}`, '1', 'EX', String(ttlSec), 'NX'],
      ]);
      if (claimed !== 'OK') {
        revokedMagicTokens.set(jti, Date.now() + ttlMs);
        return false;
      }
    } catch {}
  }

  await revokeSecureToken(token, ttlMs);
  return true;
}

export async function validateCandidateToken(email: string, token: string) {
  if (!email || !token) return { success: false };
  const cleanEmail = email.trim().toLowerCase();

  if (!(await verifySecureToken(cleanEmail, token))) {
    return { success: false, message: 'Token inválido o caducado.' };
  }

  const client = await pool.connect();
  try {
    const res = await client.query(
      "SELECT email, is_active, status FROM subscribers WHERE email = $1 AND is_active = TRUE AND (status IS NULL OR status != 'erased') LIMIT 1",
      [cleanEmail]
    );
    if (res.rows && res.rows.length > 0) {
      return { success: true };
    }
    return {
      success: false,
      message: 'Tu suscripción no está activa o fue dada de baja. Suscríbete de nuevo o crea una cuenta.',
    };
  } catch {
    return { success: false };
  } finally {
    client.release();
  }
}
