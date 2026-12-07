import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/userAuth';

export const dynamic = 'force-dynamic';

/**
 * Endpoint interno ligero en Node Runtime para verificar en tiempo real si un token user_session
 * firmado sigue activo en BD (no revocado y con session_version vigente).
 */
export async function GET(req: NextRequest) {
  const internalHost = req.headers.get('host') || '';
  const isLoopback =
    internalHost.startsWith('127.0.0.1') || internalHost.startsWith('localhost');
  if (!isLoopback) {
    return NextResponse.json({ valid: false }, { status: 403 });
  }

  const user = await getCurrentUser();
  const valid = Boolean(user);
  return NextResponse.json(
    { valid },
    {
      status: valid ? 200 : 401,
      headers: { 'Cache-Control': 'private, no-store, max-age=0' },
    }
  );
}
