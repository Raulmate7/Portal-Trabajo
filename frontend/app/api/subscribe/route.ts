import { NextRequest, NextResponse } from 'next/server';
import pool from '@/lib/db';
import crypto from 'crypto';
import { getClientIp, subscribeLimiter } from '@/lib/rate-limit';
import { verifyTurnstileToken } from '@/lib/turnstile';
import { hashClientIp } from '@/lib/ipHash';
import { canOverrideEmailSuppression } from '@/lib/emailSync';
import { createDoubleOptInToken } from '@/lib/doiToken';
import { sendTransactionalEmail } from '@/lib/emailSender';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  try {
    const clientIp = getClientIp(request);
    const rateLimit = await subscribeLimiter.limitAsync(clientIp);
    if (!rateLimit.success) {
      return NextResponse.json(
        { success: false, error: 'Demasiadas solicitudes. Espera unos segundos.' },
        { status: 429 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const email = (body.email as string || '').trim().toLowerCase();
    const source = (body.source as string || 'web').trim().slice(0, 50);
    const privacyAccepted = body.privacy_accepted === true || body.privacy_accepted === 'true';
    const marketingAccepted = body.marketing_accepted === true || body.marketing_accepted === 'true';

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!email || !emailRegex.test(email) || email.length > 255) {
      return NextResponse.json(
        { success: false, error: 'Por favor, proporciona un correo electrónico válido.' },
        { status: 400 }
      );
    }

    const emailHash = crypto.createHash('sha256').update(email).digest('hex');
    const emailLimit = await subscribeLimiter.limitKeyAsync(`email_${emailHash}`);
    if (!emailLimit.success) {
      return NextResponse.json(
        { success: false, error: 'Demasiadas solicitudes para este correo. Espera un minuto.' },
        { status: 429 }
      );
    }

    // RGPD Art. 6.1.a y Art. 7: Consentimiento expreso obligatorio
    if (!privacyAccepted) {
      return NextResponse.json(
        { success: false, error: 'Debes aceptar la Política de Privacidad para activar el servicio.' },
        { status: 400 }
      );
    }

    // SEC-052: Verificación anti-bot Turnstile cuando TURNSTILE_SECRET_KEY está configurada
    const turnstileOk = await verifyTurnstileToken(body.turnstileToken || body['cf-turnstile-response'], clientIp);
    if (!turnstileOk) {
      return NextResponse.json(
        { success: false, error: 'Verificación anti-bot inválida o ausente.' },
        { status: 403 }
      );
    }

    const client = await pool.connect();
    try {
      // SEC-2026-031: Respetar email_suppression_list (en especial bajas RGPD Art. 17)
      let suppressionReason: string | null = null;
      try {
        const supRes = await client.query(
          'SELECT reason FROM email_suppression_list WHERE email_hash = $1 LIMIT 1',
          [emailHash]
        );
        if (supRes.rows && supRes.rows.length > 0) {
          suppressionReason = String(supRes.rows[0]?.reason || 'unsubscribe');
        }
      } catch {}

      const requireDoubleOptIn = process.env.DOUBLE_OPT_IN_REQUIRED === 'true';
      if (
        suppressionReason &&
        !canOverrideEmailSuppression(suppressionReason, { doubleOptInConfirmed: false }) &&
        (!requireDoubleOptIn || !canOverrideEmailSuppression(suppressionReason, { doubleOptInConfirmed: true }))
      ) {
        return NextResponse.json({
          success: true,
          doubleOptInPending: requireDoubleOptIn,
          message: 'Si tu correo es válido y elegible, recibirás confirmación en tu bandeja.',
        });
      }

      const checkRes = await client.query(
        "SELECT id, is_active, status FROM subscribers WHERE email = $1 LIMIT 1",
        [email]
      );
      const existingSub = checkRes.rows?.[0];
      if (existingSub && existingSub.is_active && existingSub.status === 'active') {
        return NextResponse.json({
          success: true,
          message: 'Recordatorio registrado correctamente.'
        });
      }

      // Guardar con frecuencia puntual para recordatorios de guardado o racha
      const frequency = source.includes('reminder') ? 'once' : 'weekly';
      const techKeywords = 'todas';

      // RGPD Art. 7.1: Trazabilidad del consentimiento y Double Opt-In con token expirado (48h)
      const consentIpHash = hashClientIp(clientIp);
      const consentPolicyVersion = 'v2026.11';
      const optInToken = requireDoubleOptIn ? createDoubleOptInToken(email) : null;
      const initialActive = !requireDoubleOptIn;
      const initialStatus = requireDoubleOptIn ? 'pending_confirmation' : 'active';

      if (existingSub) {
        try {
          await client.query(
            `UPDATE subscribers
             SET tech_keywords = COALESCE(NULLIF(tech_keywords, ''), $2),
                 frequency = COALESCE(NULLIF(frequency, ''), $3),
                 source = $4,
                 is_active = $5,
                 status = $6,
                 unsubscribed_at = NULL,
                 consent_timestamp = NOW(),
                 consent_ip_hash = $7,
                 consent_policy_version = $8,
                 marketing_accepted = COALESCE(marketing_accepted, FALSE) OR $9,
                 consent_alerts_at = NOW(),
                 consent_marketing_at = CASE WHEN $9 THEN NOW() ELSE consent_marketing_at END
             WHERE id = $1`,
            [existingSub.id, techKeywords, frequency, source, initialActive, initialStatus, consentIpHash, consentPolicyVersion, marketingAccepted]
          );
        } catch (updErr: any) {
          const msg = (updErr?.message || '').toLowerCase();
          if (msg.includes('unknown column') || msg.includes('er_bad_field_error')) {
            await client.query(
              `UPDATE subscribers SET is_active = $2, status = $3 WHERE id = $1`,
              [existingSub.id, initialActive, initialStatus]
            );
          } else {
            throw updErr;
          }
        }
      } else {
        try {
          await client.query(
            `INSERT INTO subscribers (email, tech_keywords, location_pref, frequency, source, is_active, status, created_at, consent_timestamp, consent_ip_hash, consent_policy_version, marketing_accepted, consent_alerts_at, consent_marketing_at)
             VALUES ($1, $2, 'Remoto/España', $3, $4, $5, $6, NOW(), NOW(), $7, $8, $9, NOW(), ${marketingAccepted ? 'NOW()' : 'NULL'})`,
            [email, techKeywords, frequency, source, initialActive, initialStatus, consentIpHash, consentPolicyVersion, marketingAccepted]
          );
        } catch (insertErr: any) {
          const msg = (insertErr?.message || '').toLowerCase();
          if (msg.includes('unknown column') || msg.includes('er_bad_field_error')) {
            await client.query(
              `INSERT INTO subscribers (email, tech_keywords, location_pref, frequency, created_at)
               VALUES ($1, $2, 'Remoto/España', $3, NOW())`,
              [email, techKeywords, frequency]
            );
          } else {
            throw insertErr;
          }
        }
      }

      try {
        await client.query(
          "INSERT INTO consent_audit_log (email_hash, action, policy_version, marketing_accepted, ip_hash, created_at) VALUES ($1, $2, $3, $4, $5, NOW())",
          [emailHash, requireDoubleOptIn ? 'subscribe_pending_doi' : 'subscribe_active', consentPolicyVersion, marketingAccepted, consentIpHash]
        );
      } catch {}

      if (requireDoubleOptIn && optInToken) {
        const baseUrl = (process.env.NEXT_PUBLIC_SITE_URL || 'https://portalempleoit.com').replace(/\/+$/, '');
        const confirmUrl = `${baseUrl}/api/subscribe/confirm?email=${encodeURIComponent(email)}&token=${encodeURIComponent(optInToken)}`;
        const mailRes = await sendTransactionalEmail({
          to: email,
          from: process.env.EMAIL_FROM || 'Portal Trabajo IT <no-reply@portalempleoit.com>',
          subject: 'Confirma tu suscripción a Portal Trabajo IT',
          context: 'api_subscribe_doi',
          html: `<p>Hola, pulsa en el siguiente enlace para confirmar tu correo y activar tus alertas: <a href="${confirmUrl}">Confirmar suscripción</a></p>`,
        });
        if (!mailRes.sent) {
          return NextResponse.json(
            {
              success: false,
              error: 'No se pudo enviar el correo de confirmación en este momento. Inténtalo de nuevo más tarde.',
            },
            { status: 503 }
          );
        }
      }

      return NextResponse.json({
        success: true,
        doubleOptInPending: requireDoubleOptIn,
        message: requireDoubleOptIn
          ? 'Te hemos enviado un correo de confirmación para activar tus alertas.'
          : 'Recordatorio registrado con éxito.',
      });
    } finally {
      client.release();
    }
  } catch (error: any) {
    console.error('Error en /api/subscribe:', error);
    return NextResponse.json(
      { success: false, error: 'Error interno del servidor.' },
      { status: 500 }
    );
  }
}

