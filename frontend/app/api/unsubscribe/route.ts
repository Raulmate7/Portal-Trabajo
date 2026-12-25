import { NextRequest, NextResponse } from 'next/server';
import pool from '@/lib/db';
import crypto from 'crypto';
import { getClientIp, unsubscribeLinkLimiter } from '@/lib/rate-limit';
import { sendTransactionalEmail } from '@/lib/emailSender';
import { canOverrideEmailSuppression } from '@/lib/emailSync';
import { hashClientIp } from '@/lib/ipHash';
import { logSecurityEvent } from '@/lib/securityLogger';

export const dynamic = 'force-dynamic';

async function enforceConstantMinLatency(startedAt: number, targetMinMs: number = 380) {
  const jitter = Math.floor(Math.random() * 40);
  const elapsed = Date.now() - startedAt;
  const remaining = targetMinMs + jitter - elapsed;
  if (remaining > 0) {
    await new Promise((resolve) => setTimeout(resolve, remaining));
  }
}

function getUnsubscribeSecret(): string | null {
  // R3-M02-029: Desacoplar UNSUBSCRIBE_SECRET de CRON_SECRET en producción
  const secret =
    process.env.UNSUBSCRIBE_SECRET ||
    (process.env.NODE_ENV === 'production' ? undefined : process.env.CRON_SECRET);
  return secret && secret.trim().length > 0 ? secret.trim() : null;
}

function verifyUnsubscribeToken(email: string, token: string): boolean {
  const primary = getUnsubscribeSecret();
  const previous = process.env.UNSUBSCRIBE_SECRET_PREVIOUS?.trim() || '';
  const secrets = [primary, previous].filter((s): s is string => Boolean(s));
  if (secrets.length === 0 || !email || !token) return false;

  const cleanEmail = email.trim().toLowerCase();
  return secrets.some((sec) => {
    const expectedHash = crypto.createHmac('sha256', sec).update(cleanEmail).digest('hex');
    if (token.length !== expectedHash.length) return false;
    return crypto.timingSafeEqual(Buffer.from(token, 'utf-8'), Buffer.from(expectedHash, 'utf-8'));
  });
}

function getSafeSiteBaseUrl(): string {
  const candidate = (
    process.env.NEXT_PUBLIC_SITE_URL ||
    process.env.NEXT_PUBLIC_BASE_URL ||
    'https://portalempleoit.com'
  ).trim();
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === 'https:' || (parsed.protocol === 'http:' && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1'))) {
      return `${parsed.protocol}//${parsed.host}`;
    }
  } catch {}
  return 'https://portalempleoit.com';
}

// Handler GET: Redirige a la página de confirmación para evitar que crawlers o prefetch de clientes de correo cancelen la suscripción
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const email = searchParams.get('email') || '';
  const token = searchParams.get('token') || '';

  const baseUrl = getSafeSiteBaseUrl();

  const redirectUrl = new URL('/darse-de-baja', baseUrl);
  if (email) redirectUrl.searchParams.set('email', email);
  if (token) redirectUrl.searchParams.set('token', token);

  return NextResponse.redirect(redirectUrl.toString());
}

// Handler POST: Confirmación explícita con token HMAC verificado (soporta RFC 8058 One-Click, form submit y solicitud de enlace)
export async function POST(request: NextRequest) {
  const startedAt = Date.now();
  try {
    const { searchParams } = new URL(request.url);
    const contentType = request.headers.get('content-type') || '';
    let body: any = {};
    if (contentType.includes('application/json')) {
      body = await request.json().catch(() => ({}));
    } else if (contentType.includes('application/x-www-form-urlencoded') || contentType.includes('multipart/form-data')) {
      const text = await request.text().catch(() => '');
      const params = new URLSearchParams(text);
      body = Object.fromEntries(params.entries());
    } else {
      body = await request.json().catch(async () => {
        const text = await request.text().catch(() => '');
        if (text) {
          const params = new URLSearchParams(text);
          return Object.fromEntries(params.entries());
        }
        return {};
      });
    }

    const email = ((body.email as string) || searchParams.get('email') || '').trim().toLowerCase();
    const token = ((body.token as string) || searchParams.get('token') || '').trim();

    // Soporte para solicitar enlace directo de baja cuando el usuario no conserva el token
    if (body.action === 'request_link') {
      const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!email || !EMAIL_REGEX.test(email)) {
        return NextResponse.json(
          { success: false, error: 'Por favor, introduce un correo electrónico válido.' },
          { status: 400 }
        );
      }

      // SEC-025: Rate limiting distribuido por IP y por hash del correo normalizado contra Email Bombing
      const clientIp = getClientIp(request);
      const ipLimit = await unsubscribeLinkLimiter.limitAsync(clientIp);
      if (!ipLimit.success) {
        return NextResponse.json(
          { success: false, error: 'Has superado el límite de solicitudes. Inténtalo de nuevo en 15 minutos.' },
          { status: 429 }
        );
      }
      const emailHash = crypto.createHash('sha256').update(email).digest('hex');
      const emailLimit = await unsubscribeLinkLimiter.limitKeyAsync(`email_${emailHash}`);
      if (!emailLimit.success) {
        return NextResponse.json(
          { success: false, error: 'Ya hemos enviado un enlace recientemente a este correo. Revisa tu bandeja o espera 15 minutos.' },
          { status: 429 }
        );
      }

      // Verificación Turnstile obligatoria en producción (SEC-027)
      const turnstileSecret = process.env.TURNSTILE_SECRET_KEY;
      if (!turnstileSecret && process.env.NODE_ENV === 'production') {
        console.error('❌ TURNSTILE_SECRET_KEY no configurada en producción para /api/unsubscribe.');
        return NextResponse.json(
          { success: false, error: 'Servicio de verificación anti-bot no disponible temporalmente.' },
          { status: 503 }
        );
      }
      if (turnstileSecret) {
        const tsToken = (body.turnstileToken || body['cf-turnstile-response'] || '').toString().trim();
        if (!tsToken) {
          return NextResponse.json(
            { success: false, error: 'Completa la verificación anti-bot antes de solicitar el enlace.' },
            { status: 400 }
          );
        }
        const tsRes = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ secret: turnstileSecret, response: tsToken, remoteip: clientIp }),
          signal: AbortSignal.timeout(5000),
        }).then(r => r.json()).catch(() => ({ success: false }));
        if (!tsRes?.success) {
          return NextResponse.json(
            { success: false, error: 'Verificación anti-bot inválida.' },
            { status: 403 }
          );
        }
      }

      const secret = getUnsubscribeSecret();
      if (!secret) {
        console.error('❌ Configuración incompleta: falta UNSUBSCRIBE_SECRET o CRON_SECRET para emitir enlaces de baja.');
        return NextResponse.json(
          { success: false, error: 'Servicio de cancelación temporalmente no disponible.' },
          { status: 503 }
        );
      }

      // SEC-2026-034 / ADM-018: Comprobar subscribers o users con alertas activas antes de enviar
      const checkClient = await pool.connect();
      let isSubscribed = false;
      try {
        const subCheck = await checkClient.query(
          `SELECT 1 FROM subscribers WHERE email = $1 AND is_active = TRUE
           UNION ALL
           SELECT 1 FROM users WHERE email = $1 AND email_notifications_enabled = TRUE
           LIMIT 1`,
          [email]
        );
        if (subCheck.rows && subCheck.rows.length > 0) {
          isSubscribed = true;
        }
      } catch {
        isSubscribed = false;
      } finally {
        checkClient.release();
      }

      if (isSubscribed) {
        const linkToken = crypto.createHmac('sha256', secret).update(email).digest('hex');
        const baseUrl = getSafeSiteBaseUrl();
        const unsubLink = `${baseUrl}/darse-de-baja?email=${encodeURIComponent(email)}&token=${linkToken}`;
        const escapeHtml = (val: string) =>
          val
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
        const safeEmailHtml = escapeHtml(email);
        const safeUnsubLinkHtml = escapeHtml(unsubLink);
        const safeBaseUrlHtml = escapeHtml(baseUrl);

        const mailResult = await sendTransactionalEmail({
          to: email,
          from: process.env.EMAIL_FROM || 'Portal Trabajo IT <alertas@portalempleoit.com>',
          subject: 'Enlace para cancelar tu suscripción — Portal Trabajo IT',
          context: 'unsubscribe_request_link',
          html: `
            <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e5e7eb; border-radius: 12px; background: #ffffff;">
              <h2 style="color: #4338ca; margin-top: 0;">Portal Trabajo IT</h2>
              <p style="color: #374151; font-size: 15px;">Hola,</p>
              <p style="color: #374151; font-size: 14px; line-height: 1.5;">
                Has solicitado darte de baja de las alertas de empleo para <strong>${safeEmailHtml}</strong>.
              </p>
              <div style="margin: 24px 0;">
                <a href="${safeUnsubLinkHtml}" style="background-color: #ef4444; color: white; padding: 12px 24px; text-decoration: none; border-radius: 8px; font-weight: bold; display: inline-block; font-size: 14px;">
                  Confirmar baja en 1 clic →
                </a>
              </div>
              <p style="color: #6b7280; font-size: 12px; border-top: 1px solid #f3f4f6; padding-top: 16px;">
                Si no has solicitado darte de baja, puedes ignorar este mensaje con total tranquilidad.<br/>
                Portal Trabajo IT · <a href="${safeBaseUrlHtml}/privacy" style="color: #4f46e5;">Política de Privacidad</a>
              </p>
            </div>
          `,
        });

        if (!mailResult.sent) {
          // R3-M02-009: Responder siempre 200 neutral con latencia constante para no filtrar existencia de correos
          await logSecurityEvent('SECURITY_CRITICAL', 'unsubscribe_link_send_failed', {
            reason: mailResult.reason || 'unknown',
            statusCode: mailResult.statusCode ?? null,
          }).catch(() => {});
          console.error('CRITICAL: Fallo enviando enlace de baja en /api/unsubscribe');
        }
      }

      await enforceConstantMinLatency(startedAt, 380);
      return NextResponse.json({
        success: true,
        message: 'Si este correo está suscrito en nuestra lista, te hemos enviado un enlace para cancelar la suscripción con 1 clic en tu bandeja de entrada.',
      });
    }

    // M02-012 + R3-M02-006: Opción de retención post-baja ("Cambiar a resumen semanal") endurecida
    if (body.action === 'downgrade_weekly') {
      const clientIp = getClientIp(request);
      const rl = await unsubscribeLinkLimiter.limitKeyAsync(`downgrade:${clientIp}`);
      if (!rl.success) {
        return NextResponse.json(
          { success: false, error: 'Demasiados intentos. Espera unos minutos.' },
          { status: 429 }
        );
      }
      if (!email || !token || !verifyUnsubscribeToken(email, token)) {
        return NextResponse.json({ success: false, error: 'Token de seguridad inválido o caducado.' }, { status: 403 });
      }
      const emailHash = crypto.createHash('sha256').update(email).digest('hex');
      const emailRl = await unsubscribeLinkLimiter.limitKeyAsync(`downgrade_email:${emailHash}`);
      if (!emailRl.success) {
        return NextResponse.json(
          { success: false, error: 'Has cambiado tus preferencias hace poco. Espera unos minutos.' },
          { status: 429 }
        );
      }
      const ipHash = hashClientIp(clientIp);
      const client = await pool.connect();
      try {
        const supRes = await client.query(
          'SELECT reason FROM email_suppression_list WHERE email_hash = $1 LIMIT 1',
          [emailHash]
        ).catch(() => ({ rows: [] as any[] }));
        const supReason = supRes.rows?.[0]?.reason ? String(supRes.rows[0].reason) : null;
        if (supReason && !canOverrideEmailSuppression(supReason, { doubleOptInConfirmed: true })) {
          return NextResponse.json(
            { success: false, error: 'Esta cuenta tiene una supresión RGPD definitiva y no puede reactivarse desde este enlace.' },
            { status: 403 }
          );
        }

        const subCheck = await client.query(
          'SELECT marketing_accepted, unsubscribed_at, status FROM subscribers WHERE email = $1 LIMIT 1',
          [email]
        );
        const subRow = subCheck.rows?.[0];
        if (!subRow || subRow.status !== 'unsubscribed' || !subRow.unsubscribed_at) {
          return NextResponse.json(
            { success: false, error: 'No hay una baja reciente elegible para cambiar a resumen semanal.' },
            { status: 409 }
          );
        }
        const unsubAtMs = new Date(subRow.unsubscribed_at).getTime();
        if (!Number.isFinite(unsubAtMs) || Date.now() - unsubAtMs > 24 * 60 * 60 * 1000) {
          return NextResponse.json(
            { success: false, error: 'El plazo de 24 horas para revertir la baja ha caducado. Puedes suscribirte de nuevo desde la web.' },
            { status: 410 }
          );
        }
        const keepMarketing = Boolean(subRow.marketing_accepted);

        await client.query('START TRANSACTION');
        await client.query(
          "UPDATE subscribers SET is_active = TRUE, status = 'active', frequency = 'weekly', unsubscribed_at = NULL WHERE email = $1",
          [email]
        );
        await client.query(
          'UPDATE users SET email_notifications_enabled = TRUE, email_consent_updated_at = NOW() WHERE email = $1',
          [email]
        ).catch(() => {});
        await client.query(
          "DELETE FROM email_suppression_list WHERE email_hash = $1 AND reason NOT IN ('gdpr_erasure', 'account_deleted_gdpr')",
          [emailHash]
        ).catch(() => {});
        await client.query(
          "INSERT INTO consent_audit_log (email_hash, action, policy_version, marketing_accepted, ip_hash, created_at) VALUES ($1, 'downgrade_weekly_reactivation', 'v2026.11', $2, $3, NOW())",
          [emailHash, keepMarketing, ipHash]
        ).catch(() => {});
        await client.query('COMMIT');
        return NextResponse.json({
          success: true,
          frequency: 'weekly',
          message: 'Preferencia actualizada a resumen semanal correctamente.',
        });
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    }

    if (!email) {
      return NextResponse.json({ success: false, error: 'Falta el correo del suscriptor.' }, { status: 400 });
    }

    if (!token) {
      return NextResponse.json({ success: false, error: 'Falta el token de seguridad de baja.' }, { status: 400 });
    }

    if (!verifyUnsubscribeToken(email, token)) {
      return NextResponse.json({ success: false, error: 'Token de seguridad inválido o caducado.' }, { status: 403 });
    }

    const client = await pool.connect();
    try {
      await client.query('START TRANSACTION');
      // LEG-013: Baja integral multi-tabla + lista de supresión (Art. 7.3 y 21 RGPD, SEC-047 atómica)
      await client.query(
        "UPDATE subscribers SET is_active = FALSE, marketing_accepted = FALSE, streak_reminder_enabled = FALSE, unsubscribed_at = NOW(), status = 'unsubscribed' WHERE email = $1",
        [email]
      );

      // Desactivar registros vinculados en tablas auxiliares y cuentas de usuario (BUG-035)
      const auxQueries = [
        "UPDATE users SET email_notifications_enabled = FALSE, email_consent_updated_at = NOW() WHERE email = $1",
        "UPDATE premium_leads SET status = 'unsubscribed' WHERE email = $1",
      ];
      for (const q of auxQueries) {
        try {
          await client.query(q, [email]);
        } catch (auxErr) {
          console.error('Error actualizando tabla auxiliar en /api/unsubscribe:', auxErr);
        }
      }

      // Registrar en lista de supresión interna y audit log de consentimiento (BUG-063)
      const unsubEmailHash = crypto.createHash('sha256').update(email).digest('hex');
      try {
        // SEC-2026-033: Upsert idempotente para no fallar con ER_DUP_ENTRY (HTTP 500) en reintentos/doble baja
        await client.query(
          `INSERT INTO email_suppression_list (email_hash, reason, created_at)
           VALUES ($1, 'unsubscribe', NOW())
           ON DUPLICATE KEY UPDATE
             reason = IF(reason IN ('gdpr_erasure', 'account_deleted_gdpr'), reason, 'unsubscribe'),
             created_at = NOW()`,
          [unsubEmailHash]
        );
      } catch (suppErr) {
        await client.query('ROLLBACK').catch(() => {});
        console.error('CRITICAL: Error insertando en email_suppression_list:', suppErr);
        return NextResponse.json({ success: false, error: 'Error interno registrando la baja.' }, { status: 500 });
      }
      try {
        await client.query(
          "INSERT INTO consent_audit_log (email_hash, action, marketing_accepted, created_at) VALUES ($1, 'unsubscribe', FALSE, NOW())",
          [unsubEmailHash]
        );
      } catch (auditErr) {
        await client.query('ROLLBACK').catch(() => {});
        console.error('CRITICAL: Error insertando en consent_audit_log:', auditErr);
        return NextResponse.json({ success: false, error: 'Error interno registrando auditoría de baja.' }, { status: 500 });
      }

      try {
        await client.query("DELETE FROM email_tracking WHERE email = $1", [email]);
      } catch {}

      await client.query('COMMIT');
      const [localPart, domainPart] = email.split('@');
      const masked = localPart && domainPart ? `${localPart.slice(0, 2)}***@${domainPart}` : '***';
      console.log(`📭 Suscriptor dado de baja integralmente: ${masked}`);
    } catch (txErr) {
      await client.query('ROLLBACK').catch(() => {});
      throw txErr;
    } finally {
      client.release();
    }

    return NextResponse.json({ success: true, message: 'Tu suscripción ha sido cancelada correctamente.' });
  } catch (error: any) {
    console.error('Error al procesar la baja de suscripción:', error);
    return NextResponse.json({ success: false, error: 'Error interno al procesar la cancelación.' }, { status: 500 });
  }
}
