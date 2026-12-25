import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import pool from '@/lib/db';
import { GDPR_SUPPRESSION_REASONS } from '@/lib/emailSync';
import { verifyDoubleOptInToken } from '@/lib/doiToken';
import { generateReportToken } from '@/lib/reportToken';
import { sendTransactionalEmail } from '@/lib/emailSender';
import { getClientIp, subscribeLimiter } from '@/lib/rate-limit';
import { syncReferrerRewards } from '@/lib/referral';
import { getCurrentUser } from '@/lib/userAuth';
import { MAGIC_SESSION_COOKIE, MAGIC_SESSION_TTL_MS, signMagicCookie } from '@/lib/magicSessionCookie';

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
 * Confirmación Double Opt-In (Art. 7.1 RGPD, LEG-015, SEC-2026-039).
 * GET solo muestra confirmación interactiva segura contra prefetchers/escáneres de correo.
 */
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const email = (searchParams.get('email') || '').trim().toLowerCase();
  const token = (searchParams.get('token') || '').trim();
  const reportMode = (searchParams.get('report') || '').trim().toLowerCase();

  const check = verifyDoubleOptInToken(email, token);
  if (!check.valid) {
    const errorMsg =
      check.reason === 'expired'
        ? 'El enlace de confirmación ha caducado (validez máxima 48 horas). Vuelve a suscribirte para recibir uno nuevo.'
        : 'Enlace de confirmación inválido o manipulado.';
    return new NextResponse(
      `<!doctype html><html lang="es"><body style="font-family:sans-serif;padding:40px;text-align:center"><h2>No se pudo validar tu enlace</h2><p>${escapeHtmlAttr(errorMsg)}</p></body></html>`,
      { status: check.reason === 'expired' ? 410 : 400, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } }
    );
  }

  const safeEmail = escapeHtmlAttr(email);
  const safeToken = escapeHtmlAttr(token);
  const safeReportInput = reportMode === 'free' ? '<input type="hidden" name="report" value="free" />' : '';
  const html = `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <meta name="referrer" content="no-referrer" />
  <title>Confirmar suscripción — Portal Trabajo IT</title>
</head>
<body style="font-family:system-ui,sans-serif;background:#f8fafc;margin:0;padding:32px;display:flex;justify-content:center;align-items:center;min-height:100vh;">
  <main style="background:#fff;border:1px solid #e2e8f0;border-radius:16px;max-width:460px;width:100%;padding:32px;text-align:center;box-shadow:0 4px 20px rgba(0,0,0,.04);">
    <h1 style="margin:0 0 12px;font-size:22px;color:#0f172a;">Activa tus alertas de empleo</h1>
    <p style="margin:0 0 24px;font-size:14px;color:#475569;line-height:1.5;">Pulsa el botón para confirmar la suscripción de <strong>${safeEmail}</strong> en <strong>Portal Trabajo IT</strong>.</p>
    <form method="POST" action="/api/subscribe/confirm">
      <input type="hidden" name="email" value="${safeEmail}" />
      <input type="hidden" name="token" value="${safeToken}" />
      ${safeReportInput}
      <button type="submit" style="background:#4f46e5;color:#fff;border:0;border-radius:10px;padding:12px 24px;font-size:15px;font-weight:600;cursor:pointer;">Confirmar mi suscripción →</button>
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
  const rl = await subscribeLimiter.limitKeyAsync(`doi_confirm:${clientIp}`);
  if (!rl.success) {
    return NextResponse.json({ success: false, error: 'Demasiadas peticiones.' }, { status: 429 });
  }

  let email = '';
  let token = '';
  let reportMode = '';
  const contentType = request.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    const body = await request.json().catch(() => ({}));
    email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    token = typeof body?.token === 'string' ? body.token.trim() : '';
    reportMode = typeof body?.report === 'string' ? body.report.trim().toLowerCase() : '';
  } else {
    const form = await request.formData().catch(() => null);
    email = form ? String(form.get('email') || '').trim().toLowerCase() : '';
    token = form ? String(form.get('token') || '').trim() : '';
    reportMode = form ? String(form.get('report') || '').trim().toLowerCase() : '';
  }

  const check = verifyDoubleOptInToken(email, token);
  if (!check.valid) {
    return NextResponse.json(
      {
        success: false,
        error: check.reason === 'expired' ? 'Token de confirmación expirado.' : 'Token de confirmación inválido o manipulado.',
      },
      { status: check.reason === 'expired' ? 410 : 403 }
    );
  }

  const emailHash = crypto.createHash('sha256').update(email).digest('hex');
  const client = await pool.connect();
  let newlyConfirmed = false;
  try {
    // SEC-2026-031: Nunca activar una suscripción suprimida por RGPD Art. 17 desde Double Opt-In público
    const supRes = await client.query(
      'SELECT reason FROM email_suppression_list WHERE email_hash = $1 LIMIT 1',
      [emailHash]
    ).catch(() => ({ rows: [] as any[] }));
    const supReason = supRes.rows?.[0]?.reason ? String(supRes.rows[0].reason).toLowerCase() : null;
    if (supReason && GDPR_SUPPRESSION_REASONS.has(supReason)) {
      return NextResponse.json(
        { success: false, error: 'Este correo tiene una supresión RGPD activa y no puede reactivarse desde este enlace.' },
        { status: 403 }
      );
    }

    // R3-M02-006: Consumo estricto de un solo uso — solo confirma si está pending_confirmation y sin confirmed_at
    await client.query('START TRANSACTION');
    try {
      const claimSub = await client.query(
        `UPDATE subscribers
         SET is_active = TRUE, status = 'active', confirmed_at = NOW(), consent_alerts_at = COALESCE(consent_alerts_at, NOW())
         WHERE email = $1 AND status = 'pending_confirmation' AND confirmed_at IS NULL`,
        [email]
      );
      if (!claimSub.rowCount || claimSub.rowCount !== 1) {
        await client.query('ROLLBACK').catch(() => {});
        return NextResponse.json(
          {
            success: false,
            error: 'Este enlace de confirmación ya fue utilizado o la suscripción no está pendiente de activación.',
          },
          { status: 409 }
        );
      }
      newlyConfirmed = true;

      if (supReason) {
        await client.query('DELETE FROM email_suppression_list WHERE email_hash = $1', [emailHash]).catch(() => {});
      }
      try {
        const userLookup = await client.query('SELECT id FROM users WHERE email = $1 LIMIT 1', [email]);
        const matchedUserId = userLookup.rows?.[0]?.id;
        if (matchedUserId) {
          await client.query(
            'UPDATE users SET email_verified = TRUE, email_notifications_enabled = TRUE, email_consent_updated_at = NOW() WHERE id = $1',
            [matchedUserId]
          );
          await client.query(
            'UPDATE subscribers SET user_id = COALESCE(user_id, $1) WHERE email = $2',
            [matchedUserId, email]
          );
        }
      } catch {}
      try {
        const refLookup = await client.query(
          'SELECT referred_by FROM subscribers WHERE email = $1 LIMIT 1',
          [email]
        );
        const refEmail = String(refLookup.rows?.[0]?.referred_by || '').trim().toLowerCase();
        await syncReferrerRewards(client, refEmail, email);
      } catch {}
      try {
        await client.query(
          "INSERT INTO consent_audit_log (email_hash, action, policy_version, created_at) VALUES ($1, 'double_opt_in_confirmed', 'v2026.11', NOW())",
          [emailHash]
        );
      } catch (auditErr) {
        console.error('CRITICAL: Error registrando consent_audit_log en confirmación double opt-in:', auditErr);
        await client.query('ROLLBACK');
        return NextResponse.json({ success: false, error: 'Error interno registrando consentimiento.' }, { status: 500 });
      }
      await client.query('COMMIT');
    } catch (txErr) {
      try {
        await client.query('ROLLBACK');
      } catch {}
      throw txErr;
    }
  } finally {
    client.release();
  }

  const baseUrl = (process.env.NEXT_PUBLIC_SITE_URL || 'https://portalempleoit.com').replace(/\/+$/, '');
  if (reportMode === 'free') {
    const summaryToken = generateReportToken(email, 'summary', `free_${emailHash.slice(0, 16)}`);
    const downloadUrl = `${baseUrl}/api/checkout/report/download?token=${encodeURIComponent(summaryToken)}`;
    await sendTransactionalEmail({
      to: email,
      from: process.env.EMAIL_FROM || 'Portal Trabajo IT <no-reply@portalempleoit.com>',
      subject: 'Tu Informe Resumido de Mercado IT 2026 (PDF) — Portal Trabajo IT',
      context: 'doi_free_report',
      html: `<p>¡Correo confirmado! Aquí tienes tu descarga directa del resumen ejecutivo del Informe de Mercado IT 2026:</p><p><a href="${downloadUrl}">Descargar Informe Resumido PDF →</a></p>`,
    }).catch(() => {});
    if (contentType.includes('application/json')) {
      return NextResponse.json({ success: true, confirmed: true, downloadUrl });
    }
    return NextResponse.redirect(`${baseUrl}/informe-mercado-it?token=${encodeURIComponent(summaryToken)}`, 303);
  }
  if (contentType.includes('application/json')) {
    return NextResponse.json({ success: true, confirmed: true });
  }
  const activeUser = await getCurrentUser().catch(() => null);
  if (activeUser && activeUser.email.trim().toLowerCase() === email) {
    return NextResponse.redirect(`${baseUrl}/mi-perfil?confirmed=true`, 303);
  }
  // Verificar si ya existe cuenta en users; si no existe y acaba de confirmarse, conceder magic session directa
  let hasAccount = false;
  const checkClient = await pool.connect();
  try {
    const uRes = await checkClient.query('SELECT id FROM users WHERE email = $1 LIMIT 1', [email]);
    hasAccount = Boolean(uRes.rows && uRes.rows.length > 0);
  } catch {} finally {
    checkClient.release();
  }
  if (!hasAccount && newlyConfirmed) {
    const res = NextResponse.redirect(`${baseUrl}/mi-perfil?confirmed=true`, 303);
    res.cookies.set(MAGIC_SESSION_COOKIE, signMagicCookie(email), {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: Math.floor(MAGIC_SESSION_TTL_MS / 1000),
    });
    return res;
  }
  return NextResponse.redirect(`${baseUrl}/?confirmed=true`, 303);
}
