import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import pool from '@/lib/db';
import { GDPR_SUPPRESSION_REASONS } from '@/lib/emailSync';
import { verifyDoubleOptInToken } from '@/lib/doiToken';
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
 * Confirmación Double Opt-In (Art. 7.1 RGPD, LEG-015, SEC-2026-039).
 * GET solo muestra confirmación interactiva segura contra prefetchers/escáneres de correo.
 */
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const email = (searchParams.get('email') || '').trim().toLowerCase();
  const token = (searchParams.get('token') || '').trim();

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
  const contentType = request.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    const body = await request.json().catch(() => ({}));
    email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    token = typeof body?.token === 'string' ? body.token.trim() : '';
  } else {
    const form = await request.formData().catch(() => null);
    email = form ? String(form.get('email') || '').trim().toLowerCase() : '';
    token = form ? String(form.get('token') || '').trim() : '';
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
  try {
    // SEC-2026-031: Nunca activar una suscripción suprimida por RGPD Art. 17 desde Double Opt-In público
    try {
      const supRes = await client.query(
        'SELECT reason FROM email_suppression_list WHERE email_hash = $1 LIMIT 1',
        [emailHash]
      );
      if (supRes.rows && supRes.rows.length > 0) {
        const reason = String(supRes.rows[0]?.reason || '').toLowerCase();
        if (GDPR_SUPPRESSION_REASONS.has(reason)) {
          return NextResponse.json(
            { success: false, error: 'Este correo tiene una supresión RGPD activa y no puede reactivarse desde este enlace.' },
            { status: 403 }
          );
        }
        await client.query('DELETE FROM email_suppression_list WHERE email_hash = $1', [emailHash]);
      }
    } catch {}

    await client.query(
      "UPDATE subscribers SET is_active = TRUE, status = 'active', confirmed_at = NOW() WHERE email = $1",
      [email]
    );
    try {
      await client.query(
        "INSERT INTO consent_audit_log (email_hash, action, policy_version, created_at) VALUES ($1, 'double_opt_in_confirmed', 'v2026.11', NOW())",
        [emailHash]
      );
    } catch (auditErr) {
      console.error('CRITICAL: Error registrando consent_audit_log en confirmación double opt-in:', auditErr);
      return NextResponse.json({ success: false, error: 'Error interno registrando consentimiento.' }, { status: 500 });
    }
  } finally {
    client.release();
  }

  if (contentType.includes('application/json')) {
    return NextResponse.json({ success: true, confirmed: true });
  }
  const baseUrl = (process.env.NEXT_PUBLIC_SITE_URL || 'https://portalempleoit.com').replace(/\/+$/, '');
  return NextResponse.redirect(`${baseUrl}/?confirmed=true`, 303);
}
