import { NextRequest, NextResponse } from 'next/server';
import { getUserSessionCookieName, revokeUserSession, USER_SESSION_COOKIE_NAME } from '@/lib/userAuth';
import { MAGIC_SESSION_COOKIE } from '@/lib/magicSessionCookie';
import { readCookieWithLegacyFallback } from '@/lib/cookieNames';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const token = readCookieWithLegacyFallback((n) => request.cookies.get(n)?.value, 'user_session');
  await revokeUserSession(token);

  const response = NextResponse.json({ success: true });
  for (const name of new Set([getUserSessionCookieName(), USER_SESSION_COOKIE_NAME])) {
    response.cookies.set(name, '', {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 0,
    });
  }
  response.cookies.set(MAGIC_SESSION_COOKIE, '', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });

  return response;
}
