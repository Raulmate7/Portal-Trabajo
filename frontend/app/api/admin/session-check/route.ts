import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminSessionTokenAsync } from '@/lib/adminAuth';
import { readCookieWithLegacyFallback } from '@/lib/cookieNames';

export const dynamic = 'force-dynamic';

/**
 * Endpoint interno ligero en Node Runtime para verificar en tiempo real si un token admin_session
 * firmado fue revocado individualmente (jti) o globalmente (session_version / global_revoke_before).
 */
export async function GET(req: NextRequest) {
  const internalHost = req.headers.get('host') || '';
  const isLoopback =
    internalHost.startsWith('127.0.0.1') || internalHost.startsWith('localhost');
  if (!isLoopback) {
    return NextResponse.json({ valid: false }, { status: 403 });
  }

  const sessionToken = readCookieWithLegacyFallback((n) => req.cookies.get(n)?.value, 'admin_session');
  const valid = await verifyAdminSessionTokenAsync(sessionToken);
  return NextResponse.json(
    { valid },
    {
      status: valid ? 200 : 401,
      headers: { 'Cache-Control': 'private, no-store, max-age=0' },
    }
  );
}
