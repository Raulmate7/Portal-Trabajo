import crypto from 'crypto';
import { cookies } from 'next/headers';
import { resolveDomainSecret } from '@/lib/secrets';

export const MAGIC_SESSION_COOKIE = 'portal_magic_session';
export const MAGIC_SESSION_TTL_MS = 24 * 60 * 60 * 1000;

function getMagicCookieSecret(): string {
  return resolveDomainSecret('magic_cookie_session', ['MAGIC_LINK_SECRET', 'APP_SECRET']);
}

export function signMagicCookie(email: string): string {
  const cleanEmail = email.trim().toLowerCase();
  const expiresAt = Date.now() + MAGIC_SESSION_TTL_MS;
  const payload = Buffer.from(JSON.stringify({ email: cleanEmail, expiresAt }), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getMagicCookieSecret()).update(payload).digest('hex');
  return `${payload}.${sig}`;
}

export function verifyMagicCookie(raw: string | undefined): string | null {
  if (!raw || !raw.includes('.')) return null;
  const [payload, sig] = raw.split('.', 2);
  if (!payload || !sig) return null;
  const expected = crypto.createHmac('sha256', getMagicCookieSecret()).update(payload).digest('hex');
  if (sig.length !== expected.length || !/^[0-9a-f]+$/i.test(sig)) return null;
  if (!crypto.timingSafeEqual(Buffer.from(sig, 'hex'), Buffer.from(expected, 'hex'))) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (
      parsed &&
      typeof parsed.email === 'string' &&
      typeof parsed.expiresAt === 'number' &&
      parsed.expiresAt > Date.now()
    ) {
      return parsed.email.trim().toLowerCase();
    }
  } catch {}
  return null;
}

export async function getCurrentMagicSessionEmail(): Promise<string | null> {
  try {
    const cookieStore = await cookies();
    const raw = cookieStore.get(MAGIC_SESSION_COOKIE)?.value;
    return verifyMagicCookie(raw);
  } catch {
    return null;
  }
}
