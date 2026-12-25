import crypto from 'crypto';
import { resolveDomainSecret } from './secrets';
import { execLocalRedisCommands } from './redis';

export interface TrackingPayload {
  email: string;
  campaign: string;
  redirect?: string;
  exp?: number;
}

const MAX_LOCAL_DEDUP_SIZE = 2000;
const localTrackingDedup = new Map<string, number>();

export async function isDuplicateTrackingEvent(
  prefix: string,
  dedupKey: string,
  ttlSeconds = 30
): Promise<boolean> {
  const keyHash = crypto.createHash('sha256').update(`${prefix}:${dedupKey}`).digest('hex').slice(0, 32);
  const redisKey = `track_dedup:${prefix}:${keyHash}`;
  const redisUrl = (process.env.REDIS_URL || '').trim();
  if (redisUrl) {
    try {
      const [res] = await execLocalRedisCommands(redisUrl, [
        ['SET', redisKey, '1', 'EX', String(Math.max(1, Math.floor(ttlSeconds))), 'NX'],
      ]);
      if (res === null) return true;
      if (res === 'OK') return false;
    } catch {
      // Fallback local si Redis no está disponible
    }
  }

  const now = Date.now();
  if (localTrackingDedup.size > MAX_LOCAL_DEDUP_SIZE) {
    for (const [k, exp] of localTrackingDedup.entries()) {
      if (now >= exp) localTrackingDedup.delete(k);
    }
  }
  const existingExp = localTrackingDedup.get(redisKey);
  if (existingExp && now < existingExp) {
    return true;
  }
  localTrackingDedup.set(redisKey, now + ttlSeconds * 1000);
  return false;
}

function getTrackingSecret(): string | null {
  try {
    return resolveDomainSecret('tracking-hmac', ['TRACKING_HMAC_SECRET'], { minLength: 32 });
  } catch {
    return null;
  }
}

function timingSafeHexEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length || !/^[0-9a-fA-F]+$/.test(a) || !/^[0-9a-fA-F]+$/.test(b)) {
    return false;
  }
  return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
}

/**
 * SEC-012, SEC-042 & SEC-043: Verifica un token opaco cifrado AES-256-GCM (`v2.<iv>.<ct>.<tag>`)
 * o firmado HMAC-SHA256 legacy (`<b64url>.<hexSig>`), sin exponer PII en claro en URLs ni logs.
 */
export function verifyOpaqueTrackingToken(token: string): TrackingPayload | null {
  const primary = getTrackingSecret();
  if (primary) {
    const res = verifyWithSecret(token, primary);
    if (res) return res;
  }
  // R3-M09-012: Desacoplado de UNSUBSCRIBE_SECRET salvo opt-in transitorio explícito
  if (process.env.ALLOW_LEGACY_TRACKING_TOKENS === 'true') {
    const legacy = (process.env.UNSUBSCRIBE_SECRET || '').trim();
    if (legacy && legacy !== primary) return verifyWithSecret(token, legacy);
  }
  return null;
}

function verifyWithSecret(token: string, secret: string): TrackingPayload | null {
  if (!secret || !token || !token.includes('.')) return null;

  if (token.startsWith('v2.')) {
    const parts = token.split('.');
    if (parts.length !== 4) return null;
    try {
      const iv = Buffer.from(parts[1], 'base64url');
      const ct = Buffer.from(parts[2], 'base64url');
      const tag = Buffer.from(parts[3], 'base64url');
      if (iv.length !== 12 || tag.length !== 16) return null;

      const key = crypto.createHash('sha256').update(secret, 'utf8').digest();
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAAD(Buffer.from('tracking-v2', 'utf8'));
      decipher.setAuthTag(tag);
      const plaintext = Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
      const parsed = JSON.parse(plaintext);
      if (!parsed || typeof parsed.e !== 'string' || typeof parsed.c !== 'string') {
        return null;
      }
      // M09-027: Exigir exp explícita y no caducada en tokens cifrados v2
      if (typeof parsed.exp !== 'number' || !Number.isFinite(parsed.exp) || parsed.exp <= 0) {
        return null;
      }
      if (Math.floor(Date.now() / 1000) > parsed.exp) {
        return null;
      }
      return {
        email: parsed.e.trim().toLowerCase(),
        campaign: parsed.c.trim(),
        redirect: typeof parsed.r === 'string' ? parsed.r : undefined,
        exp: typeof parsed.exp === 'number' ? parsed.exp : undefined,
      };
    } catch {
      return null;
    }
  }

  const dotIdx = token.indexOf('.');
  const b64 = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!b64 || !sig) return null;

  const expectedSig = crypto.createHmac('sha256', secret).update(b64).digest('hex');
  if (!timingSafeHexEqual(sig, expectedSig)) {
    return null;
  }

  const allowLegacyWithoutExp = process.env.ALLOW_LEGACY_TRACKING_TOKENS === 'true';

  try {
    const jsonStr = Buffer.from(b64, 'base64url').toString('utf8');
    const parsed = JSON.parse(jsonStr);
    if (!parsed || typeof parsed.e !== 'string' || typeof parsed.c !== 'string') {
      return null;
    }
    const hasValidExp = typeof parsed.exp === 'number' && Number.isFinite(parsed.exp) && parsed.exp > 0;
    if (!hasValidExp && !allowLegacyWithoutExp) {
      return null;
    }
    if (hasValidExp && Math.floor(Date.now() / 1000) > parsed.exp) {
      return null;
    }
    return {
      email: parsed.e.trim().toLowerCase(),
      campaign: parsed.c.trim(),
      redirect: typeof parsed.r === 'string' ? parsed.r : undefined,
      exp: hasValidExp ? parsed.exp : undefined,
    };
  } catch {
    return null;
  }
}

/**
 * Verifica firma HMAC-SHA256 sobre parámetros explícitos (compatibilidad con enlaces firmados legacy).
 */
export function verifyTrackingSignature(
  email: string,
  campaign: string,
  sig: string,
  redirect = '',
  expStr = ''
): boolean {
  const secret = getTrackingSecret();
  if (!secret || !sig) return false;

  const allowLegacyWithoutExp = process.env.ALLOW_LEGACY_TRACKING_TOKENS === 'true';
  if (expStr) {
    const exp = Number.parseInt(expStr, 10);
    if (!Number.isFinite(exp) || exp <= 0 || Math.floor(Date.now() / 1000) > exp) {
      return false;
    }
  } else if (!allowLegacyWithoutExp) {
    return false;
  }

  const canonical = redirect
    ? `${email}|${campaign}|${redirect}${expStr ? `|${expStr}` : ''}`
    : `${email}|${campaign}${expStr ? `|${expStr}` : ''}`;

  const expectedSig = crypto.createHmac('sha256', secret).update(canonical).digest('hex');
  return timingSafeHexEqual(sig, expectedSig);
}
