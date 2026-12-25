import { NextRequest, NextResponse } from 'next/server';
import { getUserSessionCookieName, revokeUserSession, USER_SESSION_COOKIE_NAME } from '@/lib/userAuth';
import { MAGIC_SESSION_COOKIE } from '@/lib/magicSessionCookie';
import { readCookieWithLegacyFallback } from '@/lib/cookieNames';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const token = readCookieWithLegacyFallback((n) => request.cookies.get(n)?.value, 'user_session');
  await revokeUserSession(token);

  const response = NextResponse.json({ success: true });
  const expireOpts = {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/',
    maxAge: 0,
  };
  for (const name of new Set([getUserSessionCookieName(), USER_SESSION_COOKIE_NAME])) {
    response.cookies.set(name, '', expireOpts);
  }
  response.cookies.set(MAGIC_SESSION_COOKIE, '', expireOpts);
  // R3-M02-005: Limpiar cookie de racha al cerrar sesión para evitar contaminación entre cuentas
  response.cookies.set('portal_streak_sig', '', expireOpts);
  response.cookies.set('__Host-portal_streak_sig', '', expireOpts);

  return response;
}
