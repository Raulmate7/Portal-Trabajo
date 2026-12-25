import crypto from 'crypto';
import { resolveDomainSecret } from './secrets';

export const DOI_TOKEN_TTL_MS = 48 * 60 * 60 * 1000; // 48 horas

function getDoiSecret(overrideSecret?: string): string {
  if (overrideSecret && overrideSecret.trim().length >= 16) {
    return overrideSecret.trim();
  }
  const isProd = process.env.NODE_ENV === 'production';
  // R3-M02-029: Desacoplar DOI de CRON_SECRET en producción
  const explicit = (
    process.env.UNSUBSCRIBE_SECRET ||
    (isProd ? '' : process.env.CRON_SECRET || process.env.APP_SECRET || '')
  ).trim();
  if (explicit.length >= 16) {
    return explicit;
  }
  return resolveDomainSecret(
    'double_opt_in',
    isProd ? ['UNSUBSCRIBE_SECRET'] : ['UNSUBSCRIBE_SECRET', 'CRON_SECRET', 'APP_SECRET']
  );
}

function getDoiVerifySecrets(overrideSecret?: string): string[] {
  const list = [getDoiSecret(overrideSecret)];
  const prev = (process.env.UNSUBSCRIBE_SECRET_PREVIOUS || '').trim();
  if (!overrideSecret && prev.length >= 16 && !list.includes(prev)) {
    list.push(prev);
  }
  return list;
}

export function createDoubleOptInToken(
  email: string,
  nowMs: number = Date.now(),
  overrideSecret?: string
): string {
  const cleanEmail = email.trim().toLowerCase();
  const expiresAt = nowMs + DOI_TOKEN_TTL_MS;
  const secret = getDoiSecret(overrideSecret);
  const sig = crypto
    .createHmac('sha256', secret)
    .update(`confirm:${cleanEmail}:${expiresAt}`)
    .digest('hex');
  return `${expiresAt}.${sig}`;
}

export function verifyDoubleOptInToken(
  email: string,
  token: string,
  nowMs: number = Date.now(),
  overrideSecret?: string
): { valid: boolean; reason?: 'malformed' | 'expired' | 'invalid_sig' } {
  if (!email || !token || typeof token !== 'string') {
    return { valid: false, reason: 'malformed' };
  }
  const parts = token.trim().split('.');
  if (parts.length !== 2) {
    return { valid: false, reason: 'malformed' };
  }

  const [expStr, sigHex] = parts;
  if (!/^\d{10,16}$/.test(expStr) || !/^[a-f0-9]{64}$/.test(sigHex)) {
    return { valid: false, reason: 'malformed' };
  }

  const expiresAt = Number(expStr);
  if (!Number.isFinite(expiresAt) || nowMs > expiresAt || expiresAt - nowMs > DOI_TOKEN_TTL_MS + 60_000) {
    return { valid: false, reason: 'expired' };
  }

  const cleanEmail = email.trim().toLowerCase();
  const secrets = getDoiVerifySecrets(overrideSecret);
  const ok = secrets.some((secret) => {
    const expected = crypto
      .createHmac('sha256', secret)
      .update(`confirm:${cleanEmail}:${expStr}`)
      .digest('hex');
    if (sigHex.length !== expected.length) return false;
    return crypto.timingSafeEqual(Buffer.from(sigHex, 'utf8'), Buffer.from(expected, 'utf8'));
  });
  return ok ? { valid: true } : { valid: false, reason: 'invalid_sig' };
}
