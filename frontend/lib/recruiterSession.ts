import { cookies } from 'next/headers';
import { isTokenRevokedAsync, revokeSecureToken } from './magicTokens';
import { getSensitiveCookieName, readCookieWithLegacyFallback } from './cookieNames';
import {
  RECRUITER_SESSION_COOKIE_NAME,
  RECRUITER_SESSION_TTL_MS,
  createSignedRecruiterCookieToken,
  verifySignedRecruiterCookieToken,
} from './recruiterSessionPure';

export { RECRUITER_SESSION_COOKIE_NAME, createSignedRecruiterCookieToken, verifySignedRecruiterCookieToken };

export async function setRecruiterSessionCookie(email: string): Promise<void> {
  const token = createSignedRecruiterCookieToken(email);
  const cookieStore = await cookies();
  cookieStore.set(getSensitiveCookieName('recruiter_session'), token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: Math.floor(RECRUITER_SESSION_TTL_MS / 1000),
  });
}

export async function getRecruiterSessionEmail(): Promise<string | null> {
  try {
    const cookieStore = await cookies();
    const token = readCookieWithLegacyFallback((n) => cookieStore.get(n)?.value, 'recruiter_session');
    const parsed = verifySignedRecruiterCookieToken(token);
    if (!parsed || !token) return null;
    if (await isTokenRevokedAsync(token)) return null;
    return parsed.email;
  } catch {
    return null;
  }
}

export async function clearRecruiterSessionCookie(): Promise<void> {
  try {
    const cookieStore = await cookies();
    const token = readCookieWithLegacyFallback((n) => cookieStore.get(n)?.value, 'recruiter_session');
    if (token) {
      await revokeSecureToken(token, RECRUITER_SESSION_TTL_MS);
    }
    const primary = getSensitiveCookieName('recruiter_session');
    for (const name of new Set([primary, RECRUITER_SESSION_COOKIE_NAME])) {
      cookieStore.set(name, '', {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        path: '/',
        maxAge: 0,
      });
    }
  } catch {}
}
