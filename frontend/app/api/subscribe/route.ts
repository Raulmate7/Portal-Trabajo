import { NextRequest, NextResponse } from 'next/server';
import pool from '@/lib/db';
import crypto from 'crypto';
import { getClientIp, subscribeLimiter } from '@/lib/rate-limit';
import { verifyTurnstileToken } from '@/lib/turnstile';
import { hashClientIp } from '@/lib/ipHash';
import { canOverrideEmailSuppression } from '@/lib/emailSync';
import { createDoubleOptInToken } from '@/lib/doiToken';
import { sendTransactionalEmail } from '@/lib/emailSender';
import { resolveReferrerEmailFromCookie, syncReferrerRewards } from '@/lib/referral';
import { normalizeTechKeywordsPayload } from '@/lib/techOptions';
import { sanitizeUtmValue } from '@/lib/utmAttribution';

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
    // M02-024: Eximir Turnstile cuando un usuario ya autenticado y verificado activa recordatorio de racha en 1 clic
    let skipTurnstileForVerifiedStreak = false;
    if (source === 'streak_reminder') {
      const { getCurrentUser } = await import('@/lib/userAuth');
      const authUser = await getCurrentUser().catch(() => null);
      if (authUser && authUser.emailVerified && authUser.email.trim().toLowerCase() === email) {
        skipTurnstileForVerifiedStreak = true;
      }
    }
    const turnstileOk = skipTurnstileForVerifiedStreak
      ? true
      : await verifyTurnstileToken(body.turnstileToken || body['cf-turnstile-response'], clientIp);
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

      const requireDoubleOptIn = process.env.DOUBLE_OPT_IN_REQUIRED !== 'false';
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
        "SELECT id, is_active, status, confirmed_at FROM subscribers WHERE email = $1 LIMIT 1",
        [email]
      );
      const existingSub = checkRes.rows?.[0];
      const isStreakReminder = source === 'streak_reminder';

      // R3-M02-004: Persistir opt-in real en subscribers.streak_reminder_enabled SIN contaminar
      // el log de envíos streak_reminders ni subscribers.frequency.
      if (isStreakReminder && existingSub && existingSub.is_active && existingSub.status === 'active') {
        await client.query(
          "UPDATE subscribers SET streak_reminder_enabled = TRUE WHERE id = $1",
          [existingSub.id]
        );
        return NextResponse.json({
          success: true,
          message: 'Recordatorio de racha activado correctamente.',
        });
      }

      if (existingSub && existingSub.is_active && existingSub.status === 'active') {
        return NextResponse.json({
          success: true,
          message: 'Recordatorio registrado correctamente.'
        });
      }

      // R3-M02-013: Aceptar preferencias validadas en POST /api/subscribe sin hardcodear 'weekly'/'todas'
      const rawFreq = String(body.frequency || '').trim().toLowerCase();
      const frequency = rawFreq === 'daily' || rawFreq === 'weekly' || rawFreq === 'biweekly' || rawFreq === 'monthly'
        ? rawFreq
        : 'weekly';
      const techKeywords = typeof body.tech_keywords === 'string' && body.tech_keywords.trim()
        ? body.tech_keywords.trim().slice(0, 500)
        : 'todas';
      const locationPref = typeof body.location_pref === 'string' && body.location_pref.trim()
        ? body.location_pref.trim().slice(0, 100)
        : 'Remoto/España';
      const parsedJsonPayload = normalizeTechKeywordsPayload(body.tech_keywords_json ?? body.techKeywordsJson);
      const techKeywordsJson = parsedJsonPayload
        ? JSON.stringify(parsedJsonPayload)
        : null;
      const rawMinSalary = Number(body.min_salary_pref ?? body.minSalaryPref);
      const minSalaryPref =
        Number.isFinite(rawMinSalary) && rawMinSalary >= 0 && rawMinSalary <= 300000
          ? Math.floor(rawMinSalary)
          : null;

      // RGPD Art. 7.1: Trazabilidad del consentimiento y Double Opt-In con token expirado (48h)
      const consentIpHash = hashClientIp(clientIp);
      const consentPolicyVersion = 'v2026.12';
      const consentTextSnapshot = String(
        body.consent_text_snapshot || 'Acepto recibir alertas semanales de empleo IT conforme a la Política de Privacidad.'
      ).trim().slice(0, 500);
      const modalityPref = String(body.modality_pref || '').trim().toLowerCase().slice(0, 32) || null;
      const levelPref = String(body.level_pref || '').trim().toLowerCase().slice(0, 32) || null;
      const utmSource = sanitizeUtmValue(body.utm_source) || null;
      const utmMedium = sanitizeUtmValue(body.utm_medium) || null;
      const utmCampaign = sanitizeUtmValue(body.utm_campaign) || null;
      const utmContent = sanitizeUtmValue(body.utm_content) || null;
      const utmTerm = sanitizeUtmValue(body.utm_term) || null;
      const optInToken = requireDoubleOptIn ? createDoubleOptInToken(email) : null;
      const initialActive = !requireDoubleOptIn;
      const initialStatus = requireDoubleOptIn ? 'pending_confirmation' : 'active';
      const referredBy = resolveReferrerEmailFromCookie(request.cookies.get('referrer_email')?.value, email);

      // M02-008: Envolver escritura + auditoría en transacción para no dejar filas huérfanas si falla DOI
      await client.query('START TRANSACTION');
      try {
        if (existingSub) {
          try {
            await client.query(
              `UPDATE subscribers
               SET tech_keywords = COALESCE(NULLIF(tech_keywords, ''), $2),
                   tech_keywords_json = COALESCE($12, tech_keywords_json),
                   location_pref = COALESCE(NULLIF(location_pref, ''), $13),
                   min_salary_pref = COALESCE($14, min_salary_pref),
                   frequency = COALESCE(NULLIF(frequency, ''), $3),
                   source = $4,
                   is_active = $5,
                   status = $6,
                   unsubscribed_at = NULL,
                   consent_timestamp = NOW(),
                   consent_ip_hash = $7,
                   consent_policy_version = $8,
                   marketing_accepted = COALESCE(marketing_accepted, FALSE) OR $9,
                   referred_by = COALESCE(referred_by, $10),
                   consent_alerts_at = NOW(),
                   consent_marketing_at = CASE WHEN $9 THEN NOW() ELSE consent_marketing_at END,
                   streak_reminder_enabled = CASE WHEN $11 THEN TRUE ELSE streak_reminder_enabled END
               WHERE id = $1`,
              [existingSub.id, techKeywords, frequency, source, initialActive, initialStatus, consentIpHash, consentPolicyVersion, marketingAccepted, referredBy, isStreakReminder ? 1 : 0, techKeywordsJson, locationPref, minSalaryPref]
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
              `INSERT INTO subscribers (email, tech_keywords, tech_keywords_json, location_pref, min_salary_pref, frequency, source, is_active, status, referred_by, created_at, consent_timestamp, consent_ip_hash, consent_policy_version, marketing_accepted, consent_alerts_at, consent_marketing_at, streak_reminder_enabled)
               VALUES ($1, $2, $12, $13, $14, $3, $4, $5, $6, $7, NOW(), NOW(), $8, $9, $10, NOW(), ${marketingAccepted ? 'NOW()' : 'NULL'}, $11)`,
              [email, techKeywords, frequency, source, initialActive, initialStatus, referredBy, consentIpHash, consentPolicyVersion, marketingAccepted, isStreakReminder ? 1 : 0, techKeywordsJson, locationPref, minSalaryPref]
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

        if (initialActive && referredBy) {
          await syncReferrerRewards(client, referredBy, email);
        }

        // Fase 6: guardar snapshot de consentimiento, preferencias y UTMs si las columnas ya están migradas
        try {
          await client.query(
            `UPDATE subscribers
             SET consent_text_snapshot = COALESCE($2, consent_text_snapshot),
                 modality_pref = COALESCE($3, modality_pref),
                 level_pref = COALESCE($4, level_pref),
                 utm_source = COALESCE(utm_source, $5),
                 utm_medium = COALESCE(utm_medium, $6),
                 utm_campaign = COALESCE(utm_campaign, $7),
                 utm_content = COALESCE(utm_content, $8),
                 utm_term = COALESCE(utm_term, $9)
             WHERE email = $1`,
            [email, consentTextSnapshot, modalityPref, levelPref, utmSource, utmMedium, utmCampaign, utmContent, utmTerm]
          );
        } catch {}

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
            await client.query('ROLLBACK').catch(() => {});
            return NextResponse.json(
              {
                success: false,
                error: 'No se pudo enviar el correo de confirmación en este momento. Inténtalo de nuevo más tarde.',
              },
              { status: 503 }
            );
          }
        }

        await client.query('COMMIT');
      } catch (txErr) {
        await client.query('ROLLBACK').catch(() => {});
        throw txErr;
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

