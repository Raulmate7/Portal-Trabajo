import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import pool from '@/lib/db';
import { getCurrentUser } from '@/lib/userAuth';
import { actionsRateLimiter, getClientIp, rateLimitResponse } from '@/lib/rate-limit';
import { resolveDomainSecret } from '@/lib/secrets';

export const dynamic = 'force-dynamic';

function getSessionPublicId(jti: string): string {
  const secret = resolveDomainSecret('session_public_id', ['USER_SESSION_SECRET', 'APP_SECRET']);
  return crypto.createHmac('sha256', secret).update(jti).digest('hex').slice(0, 24);
}

function summarizeUserAgent(uaRaw: string | null | undefined): string {
  const ua = (uaRaw || '').trim();
  if (!ua) return 'Dispositivo web desconocido';

  let browser = 'Navegador';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browser = 'Chrome';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';

  let os = 'Desktop';
  if (/Android/i.test(ua)) os = 'Android';
  else if (/iPhone|iPad|iOS/i.test(ua)) os = 'iOS';
  else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Linux/i.test(ua)) os = 'Linux';

  return `${browser} en ${os}`;
}

export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ success: false, error: 'No autorizado.' }, { status: 401 });
  }

  const rl = await actionsRateLimiter.limitKeyAsync(`sessions_get:${user.id}:${getClientIp(request)}`);
  if (!rl.success) {
    return rateLimitResponse(rl);
  }

  const client = await pool.connect();
  try {
    const res = await client
      .query(
        `SELECT jti, user_agent, created_at, expires_at, last_active_at
         FROM user_sessions
         WHERE user_id = $1 AND revoked = FALSE AND expires_at > $2
         ORDER BY created_at DESC
         LIMIT 25`,
        [user.id, Date.now()]
      )
      .catch(async (err: any) => {
        if (err?.code === 'ER_BAD_FIELD_ERROR' || Number(err?.errno || 0) === 1054) {
          return client.query(
            `SELECT jti, user_agent, created_at, expires_at
             FROM user_sessions
             WHERE user_id = $1 AND revoked = FALSE AND expires_at > $2
             ORDER BY created_at DESC
             LIMIT 25`,
            [user.id, Date.now()]
          );
        }
        throw err;
      });

    const sessions = (res.rows || []).map((row: any) => {
      const jti = String(row.jti || '');
      return {
        id: getSessionPublicId(jti),
        device: summarizeUserAgent(row.user_agent),
        createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
        expiresAt: row.expires_at ? new Date(Number(row.expires_at)).toISOString() : null,
        lastActiveAt: row.last_active_at ? new Date(row.last_active_at).toISOString() : null,
        isCurrent: jti === user.jti,
      };
    });

    return NextResponse.json(
      { success: true, sessions },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  } finally {
    client.release();
  }
}

export async function DELETE(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ success: false, error: 'No autorizado.' }, { status: 401 });
  }

  const rl = await actionsRateLimiter.limitKeyAsync(`sessions_del:${user.id}:${getClientIp(request)}`);
  if (!rl.success) {
    return rateLimitResponse(rl);
  }

  const scope = request.nextUrl.searchParams.get('scope');
  const targetPublicId = request.nextUrl.searchParams.get('id');

  const client = await pool.connect();
  try {
    if (scope === 'others') {
      const res = await client.query(
        'UPDATE user_sessions SET revoked = TRUE WHERE user_id = $1 AND jti != $2 AND revoked = FALSE',
        [user.id, user.jti]
      );
      return NextResponse.json({
        success: true,
        revokedOthers: true,
        affected: Number((res as any)?.rowCount || 0),
      });
    }

    if (targetPublicId) {
      const activeRes = await client.query(
        'SELECT jti FROM user_sessions WHERE user_id = $1 AND revoked = FALSE AND expires_at > $2',
        [user.id, Date.now()]
      );
      const match = (activeRes.rows || []).find(
        (row: any) => getSessionPublicId(String(row.jti)) === targetPublicId
      );
      if (!match) {
        return NextResponse.json({ success: false, error: 'Sesión no encontrada.' }, { status: 404 });
      }
      if (String(match.jti) === user.jti) {
        return NextResponse.json(
          { success: false, error: 'Usa Cerrar sesión para finalizar tu sesión actual.' },
          { status: 400 }
        );
      }
      await client.query(
        'UPDATE user_sessions SET revoked = TRUE WHERE user_id = $1 AND jti = $2',
        [user.id, String(match.jti)]
      );
      return NextResponse.json({ success: true });
    }

    return NextResponse.json({ success: false, error: 'Parámetro inválido (usa ?scope=others o ?id=...).' }, { status: 400 });
  } finally {
    client.release();
  }
}
