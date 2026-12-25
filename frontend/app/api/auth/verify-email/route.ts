import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import pool from '@/lib/db';
import { ensureUserAuthTables, getCurrentUser } from '@/lib/userAuth';
import { syncEmailNotificationPreference } from '@/lib/emailSync';
import { getClientIp, subscribeLimiter } from '@/lib/rate-limit';
import { sanitizeNextUrl } from '@/lib/urlSafety';

export const dynamic = 'force-dynamic';

function escapeHtmlAttr(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function renderHtmlResult(title: string, message: string, status: number, loginHref = '/login') {
  const safeTitle = escapeHtmlAttr(title);
  const safeMsg = escapeHtmlAttr(message);
  const safeHref = escapeHtmlAttr(loginHref);
  return new NextResponse(
    `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${safeTitle} — Portal Trabajo IT</title>
</head>
<body style="font-family:system-ui,sans-serif;background:#f8fafc;margin:0;padding:32px;display:flex;justify-content:center;align-items:center;min-height:100vh;">
  <main style="background:#fff;border:1px solid #e2e8f0;border-radius:16px;max-width:460px;width:100%;padding:32px;text-align:center;">
    <h1 style="margin:0 0 12px;font-size:20px;color:#0f172a;">${safeTitle}</h1>
    <p style="margin:0 0 24px;font-size:14px;color:#475569;line-height:1.5;">${safeMsg}</p>
    <a href="${safeHref}" style="background:#4f46e5;color:#fff;border-radius:10px;padding:12px 24px;font-size:14px;font-weight:600;text-decoration:none;display:inline-block;">Ir a Iniciar sesión →</a>
  </main>
</body>
</html>`,
    { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } }
  );
}

/**
 * GET /api/auth/verify-email?token=...
 * Renderiza página de confirmación por POST para evitar consumo automático por escáneres de correo.
 */
export async function GET(request: NextRequest) {
  const token = (request.nextUrl.searchParams.get('token') || '').trim();
  const safeNext = sanitizeNextUrl(request.nextUrl.searchParams.get('next'), '');
  if (!/^[a-f0-9]{64}$/i.test(token)) {
    return renderHtmlResult(
      'Enlace de verificación no válido',
      'Este enlace de confirmación no es válido. Solicita uno nuevo desde Iniciar sesión o Mi perfil.',
      400
    );
  }

  const safeToken = escapeHtmlAttr(token);
  const safeNextInput = safeNext ? `<input type="hidden" name="next" value="${escapeHtmlAttr(safeNext)}" />` : '';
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
      ${safeNextInput}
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
  const contentType = request.headers.get('content-type') || '';
  const isJson = contentType.includes('application/json');

  const rl = await subscribeLimiter.limitKeyAsync(`verify_email:${clientIp}`);
  if (!rl.success) {
    return isJson
      ? NextResponse.json({ success: false, error: 'Demasiadas peticiones.' }, { status: 429 })
      : renderHtmlResult('Demasiadas peticiones', 'Espera unos minutos antes de volver a intentarlo.', 429);
  }

  let token = '';
  let rawNext = '';
  if (isJson) {
    const body = await request.json().catch(() => ({}));
    token = typeof body?.token === 'string' ? body.token.trim() : '';
    rawNext = typeof body?.next === 'string' ? body.next : '';
  } else {
    const form = await request.formData().catch(() => null);
    token = form ? String(form.get('token') || '').trim() : '';
    rawNext = form ? String(form.get('next') || '') : '';
  }
  const safeNext = sanitizeNextUrl(rawNext, '');

  if (!/^[a-f0-9]{64}$/i.test(token)) {
    return isJson
      ? NextResponse.json({ success: false, error: 'Token inválido.' }, { status: 400 })
      : renderHtmlResult('Token inválido', 'El token de verificación está mal formado.', 400);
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
      return isJson
        ? NextResponse.json(
            { success: false, error: 'El enlace de verificación ha caducado o ya fue utilizado.' },
            { status: 400 }
          )
        : renderHtmlResult(
            'Enlace caducado o ya utilizado',
            'El enlace de verificación ha caducado o ya fue utilizado. Inicia sesión y solicita un nuevo correo de verificación desde tu perfil.',
            400,
            '/login?verified=error'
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
      return isJson
        ? NextResponse.json({ success: false, error: 'Registro inválido.' }, { status: 400 })
        : renderHtmlResult('Registro inválido', 'No encontramos una cuenta asociada a este enlace.', 400);
    }

    await client.query('UPDATE users SET email_verified = TRUE WHERE id = $1', [userId]);

    const userPrefRes = await client.query(
      'SELECT email_notifications_enabled, pending_prefs_json FROM users WHERE id = $1 LIMIT 1',
      [userId]
    ).catch(async () =>
      client.query('SELECT email_notifications_enabled FROM users WHERE id = $1 LIMIT 1', [userId])
    );
    let pendingPrefs: any = null;
    try {
      if (userPrefRes.rows?.[0]?.pending_prefs_json) {
        pendingPrefs = JSON.parse(String(userPrefRes.rows[0].pending_prefs_json));
      }
    } catch {}

    const pendingSubRes = await client.query(
      `SELECT id, tech_keywords, tech_keywords_json, location_pref, frequency, min_salary_pref, status, is_active, referred_by
       FROM subscribers
       WHERE email = $1
       LIMIT 1`,
      [email]
    );
    const pendingSub = pendingSubRes.rows?.[0];
    const hasPendingOptIn = pendingSub?.status === 'pending_verification' || Boolean(pendingPrefs?.wantsEmails);
    const wantsEmails =
      Boolean(userPrefRes.rows?.[0]?.email_notifications_enabled) ||
      hasPendingOptIn ||
      Boolean(pendingSub?.is_active);

    if (wantsEmails) {
      await client.query(
        'UPDATE users SET email_notifications_enabled = TRUE, pending_prefs_json = NULL WHERE id = $1',
        [userId]
      ).catch(async () =>
        client.query('UPDATE users SET email_notifications_enabled = TRUE WHERE id = $1', [userId])
      );
      await syncEmailNotificationPreference({
        client,
        userId,
        email,
        enabled: true,
        emailNotificationsChanged: true,
        emailVerified: true,
        clientIp,
        action: 'profile_email_verified',
        techKeywords: pendingPrefs?.techKeywords || pendingSub?.tech_keywords || undefined,
        locationPref: pendingPrefs?.locationPref || pendingSub?.location_pref || undefined,
        frequency: pendingPrefs?.frequency || pendingSub?.frequency || undefined,
        techKeywordsJson: pendingPrefs?.techKeywordsJson || pendingSub?.tech_keywords_json || undefined,
        minSalaryPref:
          pendingPrefs?.minSalaryPref !== undefined
            ? pendingPrefs.minSalaryPref
            : pendingSub?.min_salary_pref,
      });

      // CAND-030 + M02-043: Actualizar referrals_count e is_premium del recomendador con referidos activos
      const refEmail = String(pendingPrefs?.referredBy || pendingSub?.referred_by || '').trim().toLowerCase();
      if (refEmail && refEmail !== email) {
        const { syncReferrerRewards } = await import('@/lib/referral');
        await syncReferrerRewards(client, refEmail, email);
      }
    } else if (pendingPrefs) {
      await client.query('UPDATE users SET pending_prefs_json = NULL WHERE id = $1', [userId]).catch(() => {});
    }

    await client.query('COMMIT');

    const baseUrl = (process.env.NEXT_PUBLIC_SITE_URL || 'https://portalempleoit.com').replace(/\/+$/, '');
    if (isJson) {
      return NextResponse.json({ success: true, verified: true });
    }
    const activeUser = await getCurrentUser().catch(() => null);
    if (activeUser && activeUser.id === userId) {
      const targetUrl = new URL(safeNext || '/mi-perfil', baseUrl);
      targetUrl.searchParams.set('verified', 'true');
      return NextResponse.redirect(targetUrl.toString(), 303);
    }
    const loginUrl = new URL('/login', baseUrl);
    loginUrl.searchParams.set('verified', 'true');
    if (safeNext) {
      loginUrl.searchParams.set('next', safeNext);
    }
    return NextResponse.redirect(loginUrl.toString(), 303);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('Error en /api/auth/verify-email:', err);
    return isJson
      ? NextResponse.json({ success: false, error: 'Error verificando correo.' }, { status: 500 })
      : renderHtmlResult(
          'Error al verificar correo',
          'Ocurrió un problema temporal verificando tu correo. Inténtalo de nuevo en unos minutos.',
          500
        );
  } finally {
    client.release();
  }
}
