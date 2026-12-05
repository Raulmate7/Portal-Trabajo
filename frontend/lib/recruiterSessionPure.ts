import crypto from 'crypto';
import { resolveDomainSecret } from './secrets';

export const RECRUITER_SESSION_COOKIE_NAME = 'recruiter_session';
export const RECRUITER_SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 horas

function getRecruiterSessionSecret(): string {
  return resolveDomainSecret('recruiter_session', ['MAGIC_LINK_SECRET', 'USER_SESSION_SECRET']);
}

export function createSignedRecruiterCookieToken(
  email: string,
  nowMs: number = Date.now(),
  overrideSecret?: string
): string {
  const cleanEmail = email.trim().toLowerCase();
  const expiresAt = nowMs + RECRUITER_SESSION_TTL_MS;
  const jti = crypto.randomBytes(16).toString('hex');
  const encodedEmail = Buffer.from(cleanEmail, 'utf-8').toString('base64url');
  const secret =
    overrideSecret && overrideSecret.trim().length >= 16
      ? overrideSecret.trim()
      : getRecruiterSessionSecret();

  const payload = `recruiter_session:${nowMs}:${expiresAt}:${jti}:${encodedEmail}`;
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('hex');
  return `${nowMs}.${expiresAt}.${jti}.${encodedEmail}.${sig}`;
}

export function verifySignedRecruiterCookieToken(
  token: string | undefined | null,
  nowMs: number = Date.now(),
  overrideSecret?: string
): { email: string; jti: string; expiresAt: number } | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 5) return null;

  const [issuedAtStr, expiresAtStr, jti, encodedEmail, sigHex] = parts;
  const issuedAt = Number(issuedAtStr);
  const expiresAt = Number(expiresAtStr);
  if (
    !Number.isFinite(issuedAt) ||
    !Number.isFinite(expiresAt) ||
    !/^[a-f0-9]{32}$/.test(jti) ||
    !/^[a-f0-9]{64}$/.test(sigHex) ||
    !encodedEmail
  ) {
    return null;
  }

  if (nowMs > expiresAt || issuedAt > nowMs + 60_000) {
    return null;
  }

  const secret =
    overrideSecret && overrideSecret.trim().length >= 16
      ? overrideSecret.trim()
      : getRecruiterSessionSecret();
  const payload = `recruiter_session:${issuedAtStr}:${expiresAtStr}:${jti}:${encodedEmail}`;
  const expected = crypto.createHmac('sha256', secret).update(payload).digest('hex');
  if (sigHex.length !== expected.length) return null;

  if (!crypto.timingSafeEqual(Buffer.from(sigHex, 'utf8'), Buffer.from(expected, 'utf8'))) {
    return null;
  }

  try {
    const email = Buffer.from(encodedEmail, 'base64url').toString('utf-8').trim().toLowerCase();
    if (!email || !email.includes('@')) return null;
    return { email, jti, expiresAt };
  } catch {
    return null;
  }
}
