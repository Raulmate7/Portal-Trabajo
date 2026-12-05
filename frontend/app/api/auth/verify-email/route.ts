import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import pool from '@/lib/db';
import { ensureUserAuthTables } from '@/lib/userAuth';
import { syncEmailNotificationPreference } from '@/lib/emailSync';
import { getClientIp, subscribeLimiter } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

function escapeHtmlAttr(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * GET /api/auth/verify-email?token=...
 * Renderiza página de confirmación por POST para evitar consumo automático por escáneres de correo.
 */
export async function GET(request: NextRequest) {
  const token = (request.nextUrl.searchParams.get('token') || '').trim();
  if (!/^[a-f0-9]{64}$/i.test(token)) {
    return new NextResponse(
      '<!doctype html><html lang="es"><body style="font-family:sans-serif;padding:40px;text-align:center"><h2>Enlace de verificación no válido</h2><p>Solicita un nuevo enlace desde tu perfil.</p></body></html>',
      { status: 400, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } }
    );
  }

  const safeToken = escapeHtmlAttr(token);
  const html = `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <meta name="referrer" content="no-referrer" />
  <title>Verificar correo — Portal Trabajo IT</title>
</head>
<body style="font-family:system-ui,sans-serif;background:#f8fafc;margin:0;padding:32px;display:flex;justify-content:center;align-items:center;min-height:100vh;">
  <main style="background:#fff;border:1px solid #e2e8f0;border-radius:16px;max-width:460px;width:100%;padding:32px;text-align:center;box-shadow:0 4px 20px rgba(0,0,0,.04);">
    <h1 style="margin:0 0 12px;font-size:22px;color:#0f172a;">Confirma tu correo electrónico</h1>
    <p style="margin:0 0 24px;font-size:14px;color:#475569;line-height:1.5;">Pulsa el botón para verificar tu cuenta en <strong>Portal Trabajo IT</strong> y habilitar todas sus funciones.</p>
    <form method="POST" action="/api/auth/verify-email">
      <input type="hidden" name="token" value="${safeToken}" />
      <button type="submit" style="background:#4f46e5;color:#fff;border:0;border-radius:10px;padding:12px 24px;font-size:15px;font-weight:600;cursor:pointer;">Verificar mi correo →</button>
    </form>
  </main>
</body>
</html>`;

  return new NextResponse(html, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Referrer-Policy': 'no-referrer',
      'Cache-Control': 'no-store',
    },
  });
}

export async function POST(request: NextRequest) {
  const clientIp = getClientIp(request);
  const rl = await subscribeLimiter.limitKeyAsync(`verify_email:${clientIp}`);
  if (!rl.success) {
    return NextResponse.json({ success: false, error: 'Demasiadas peticiones.' }, { status: 429 });
  }

  let token = '';
  const contentType = request.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    const body = await request.json().catch(() => ({}));
    token = typeof body?.token === 'string' ? body.token.trim() : '';
  } else {
    const form = await request.formData().catch(() => null);
    token = form ? String(form.get('token') || '').trim() : '';
  }

  if (!/^[a-f0-9]{64}$/i.test(token)) {
    return NextResponse.json({ success: false, error: 'Token inválido.' }, { status: 400 });
  }

  await ensureUserAuthTables();
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const client = await pool.connect();

  try {
    await client.query('START TRANSACTION');

    const claim = await client.query(
      `UPDATE user_email_verifications
       SET used_at = NOW()
       WHERE token_hash = $1 AND used_at IS NULL AND expires_at >= $2`,
      [tokenHash, Date.now()]
    );
    if (!claim.rowCount || claim.rowCount !== 1) {
      await client.query('ROLLBACK').catch(() => {});
      return NextResponse.json(
        { success: false, error: 'El enlace de verificación ha caducado o ya fue utilizado.' },
        { status: 400 }
      );
    }

    const rowRes = await client.query(
      'SELECT user_id, email FROM user_email_verifications WHERE token_hash = $1 LIMIT 1',
      [tokenHash]
    );
    const userId = Number(rowRes.rows?.[0]?.user_id || 0);
    const email = String(rowRes.rows?.[0]?.email || '').toLowerCase();
    if (!userId || !email) {
      await client.query('ROLLBACK').catch(() => {});
      return NextResponse.json({ success: false, error: 'Registro inválido.' }, { status: 400 });
    }

    await client.query('UPDATE users SET email_verified = TRUE WHERE id = $1', [userId]);

    const userPrefRes = await client.query(
      'SELECT email_notifications_enabled FROM users WHERE id = $1 LIMIT 1',
      [userId]
    );
    const wantsEmails = Boolean(userPrefRes.rows?.[0]?.email_notifications_enabled);
    if (wantsEmails) {
      await syncEmailNotificationPreference({
        client,
        userId,
        email,
        enabled: true,
        emailVerified: true,
        clientIp,
        action: 'profile_email_verified',
      });
    }

    await client.query('COMMIT');

    const baseUrl = (process.env.NEXT_PUBLIC_SITE_URL || 'https://portalempleoit.com').replace(/\/+$/, '');
    if (contentType.includes('application/json')) {
      return NextResponse.json({ success: true, verified: true });
    }
    return NextResponse.redirect(`${baseUrl}/mi-perfil?verified=true`, 303);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('Error en /api/auth/verify-email:', err);
    return NextResponse.json({ success: false, error: 'Error verificando correo.' }, { status: 500 });
  } finally {
    client.release();
  }
}
