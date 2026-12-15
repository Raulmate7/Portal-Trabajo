import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminSessionTokenAsync } from '@/lib/adminAuth';
import { readCookieWithLegacyFallback } from '@/lib/cookieNames';

export const dynamic = 'force-dynamic';

function verifyInternalCheckHeader(provided: string): boolean {
  const secret = process.env.ADMIN_SESSION_SECRET || '';
  if (!secret || secret.trim().length < 32 || !provided) return false;
  const expected = crypto
    .createHmac('sha256', secret)
    .update('internal_admin_session_check')
    .digest('hex');
  const a = Buffer.from(provided.trim());
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Endpoint interno ligero en Node Runtime para verificar en tiempo real si un token admin_session
 * firmado fue revocado individualmente (jti) o globalmente (session_version / global_revoke_before).
 */
export async function GET(req: NextRequest) {
  const internalHost = req.headers.get('host') || '';
  const isLoopback =
    internalHost.startsWith('127.0.0.1') || internalHost.startsWith('localhost');
  const internalHeader = req.headers.get('x-internal-session-check') || '';
  if (!isLoopback || !verifyInternalCheckHeader(internalHeader)) {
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
