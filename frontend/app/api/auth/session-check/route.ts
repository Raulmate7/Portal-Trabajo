import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUserWithStatus } from '@/lib/userAuth';
import {
  isStrictLoopbackRequest,
  verifyInternalSessionCheckTokenNode,
} from '@/lib/internalLoopback';

export const dynamic = 'force-dynamic';

/**
 * Endpoint interno ligero en Node Runtime para verificar en tiempo real si un token user_session
 * firmado sigue activo en BD (no revocado y con session_version vigente).
 */
export async function GET(req: NextRequest) {
  const internalHeader = req.headers.get('x-internal-session-check') || '';
  if (
    !isStrictLoopbackRequest(req) ||
    !verifyInternalSessionCheckTokenNode(internalHeader, '/api/auth/session-check')
  ) {
    return NextResponse.json(
      { valid: false },
      { status: 403, headers: { 'Cache-Control': 'private, no-store, max-age=0' } }
    );
  }

  const { user, status } = await getCurrentUserWithStatus();
  if (status === 'db_error') {
    return NextResponse.json(
      { valid: false, transientError: true },
      { status: 503, headers: { 'Cache-Control': 'private, no-store, max-age=0' } }
    );
  }
  const valid = Boolean(user);
  return NextResponse.json(
    { valid },
    {
      status: valid ? 200 : 401,
      headers: { 'Cache-Control': 'private, no-store, max-age=0' },
    }
  );
}
