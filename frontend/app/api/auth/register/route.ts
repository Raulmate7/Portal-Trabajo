import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { z } from 'zod';
import pool from '@/lib/db';
import { getClientIp, userRegisterLimiter } from '@/lib/rate-limit';
import { verifyTurnstileToken } from '@/lib/turnstile';
import { hashClientIp } from '@/lib/ipHash';
import { ensureUserAuthTables, hashPassword } from '@/lib/userAuth';
import { sendTransactionalEmail } from '@/lib/emailSender';
import { sanitizeNextUrl } from '@/lib/urlSafety';
import { resolveReferrerEmailFromCookie } from '@/lib/referral';
import { normalizeTechKeywordsPayload } from '@/lib/techOptions';

export const dynamic = 'force-dynamic';

async function enforceRegisterMinLatency(startedAt: number, targetMinMs: number = 360) {
  const jitter = Math.floor(Math.random() * 45);
  const remaining = targetMinMs + jitter - (Date.now() - startedAt);
  if (remaining > 0) {
    await new Promise((resolve) => setTimeout(resolve, remaining));
  }
}

const registerSchema = z.object({
  fullName: z.string().trim().min(2, 'Introduce tu nombre (mínimo 2 caracteres).').max(120),
  email: z.string().trim().email('Introduce un correo electrónico válido.').max(255),
  password: z
    .string()
    .min(8, 'La contraseña debe tener al menos 8 caracteres.')
    .max(128)
    .refine((val) => /[a-zA-Z]/.test(val) && /\d/.test(val), {
      message: 'La contraseña debe incluir al menos una letra y un número.',
    }),
  role: z.enum(['candidate', 'company', 'recruiter']).optional().default('candidate'),
  privacyAccepted: z.literal(true, {
    error: 'Debes aceptar la Política de Privacidad y los Términos de Uso.',
  }),
  wantsEmails: z.boolean().optional().default(false),
  techKeywords: z.string().max(500).optional(),
  techKeywordsJson: z.string().max(4000).nullable().optional(),
  locationPref: z.string().max(100).optional(),
  frequency: z.enum(['daily', 'weekly']).optional(),
  minSalaryPref: z.number().int().min(0).max(300000).nullable().optional(),
  next: z.string().max(300).optional(),
  turnstileToken: z.string().optional(),
  'cf-turnstile-response': z.string().optional(),
});

export async function POST(request: NextRequest) {
  const startedAt = Date.now();
  try {
    const clientIp = getClientIp(request);
    const ipLimit = await userRegisterLimiter.limitAsync(clientIp);
    if (!ipLimit.success) {
      return NextResponse.json(
        { success: false, error: 'Demasiados intentos de registro desde tu red. Espera unos minutos.' },
        { status: 429 }
      );
    }

    const rawBody = await request.json().catch(() => ({}));
    const parsed = registerSchema.safeParse(rawBody);
    if (!parsed.success) {
      const firstError = parsed.error.issues[0]?.message || 'Datos de registro inválidos.';
      return NextResponse.json({ success: false, error: firstError }, { status: 400 });
    }

    const data = parsed.data;
    const cleanEmail = data.email.toLowerCase();

    const tsToken = data.turnstileToken || data['cf-turnstile-response'];
    const turnstileOk = await verifyTurnstileToken(tsToken, clientIp);
    if (!turnstileOk) {
      return NextResponse.json(
        { success: false, error: 'Verificación de seguridad anti-bot inválida o ausente.' },
        { status: 403 }
      );
    }

    await ensureUserAuthTables();

    const client = await pool.connect();
    try {
      const existing = await client.query('SELECT id FROM users WHERE email = $1 LIMIT 1', [cleanEmail]);
      if (existing.rows && existing.rows.length > 0) {
        // SEC-2026-024: Respuesta neutral + latencia constante para impedir enumeración de cuentas registradas
        await enforceRegisterMinLatency(startedAt);
        return NextResponse.json(
          {
            success: true,
            verificationRequired: true,
            message:
              'Si los datos proporcionados son válidos y el correo es elegible, recibirás un enlace de verificación en tu bandeja.',
          },
          { status: 200 }
        );
      }

      const passwordHash = await hashPassword(data.password);
      const userUuid = crypto.randomUUID();
      const consentIpHash = hashClientIp(clientIp);
      const emailHash = crypto.createHash('sha256').update(cleanEmail).digest('hex');

      const referredBy = resolveReferrerEmailFromCookie(
        request.cookies.get('referrer_email')?.value,
        cleanEmail
      );

      // CAND-004 + R3-M02-012 + R3-M02-013 + R3-M02-030:
      // No activar email_notifications_enabled ni last_login_at hasta verificar el correo e iniciar sesión.
      const cleanTech = (data.techKeywords || 'todas').trim().slice(0, 500) || 'todas';
      const cleanLoc = (data.locationPref || 'Remoto/España').trim().slice(0, 100) || 'Remoto/España';
      const cleanFreq = data.frequency || 'weekly';
      const parsedTechPayload = normalizeTechKeywordsPayload(data.techKeywordsJson);
      const techJson = JSON.stringify(
        parsedTechPayload || {
          keywords: cleanTech === 'todas' ? [] : cleanTech.split(',').map((s) => s.trim()).filter(Boolean),
          operator: 'OR',
        }
      );
      const cleanMinSalary =
        typeof data.minSalaryPref === 'number' && data.minSalaryPref > 0 ? data.minSalaryPref : null;
      const pendingPrefsJson = JSON.stringify({
        wantsEmails: data.wantsEmails,
        techKeywords: cleanTech,
        techKeywordsJson: techJson,
        locationPref: cleanLoc,
        frequency: cleanFreq,
        minSalaryPref: cleanMinSalary,
        referredBy,
      });

      let insertRes: any;
      try {
        insertRes = await client.query(
          `INSERT INTO users (
             uuid, email, password_hash, full_name, role, email_verified,
             email_notifications_enabled, email_consent_updated_at,
             privacy_policy_version, consent_ip_hash, session_version, last_login_at, is_active, pending_prefs_json
           )
           VALUES ($1, $2, $3, $4, $5, FALSE, FALSE, NOW(), 'v2026.11', $6, 1, NULL, TRUE, $7)`,
          [userUuid, cleanEmail, passwordHash, data.fullName, data.role, consentIpHash, pendingPrefsJson]
        );
      } catch (insErr: any) {
        if (insErr?.code === 'ER_BAD_FIELD_ERROR' || Number(insErr?.errno || 0) === 1054) {
          insertRes = await client.query(
            `INSERT INTO users (
               uuid, email, password_hash, full_name, role, email_verified,
               email_notifications_enabled, email_consent_updated_at,
               privacy_policy_version, consent_ip_hash, session_version, last_login_at, is_active
             )
             VALUES ($1, $2, $3, $4, $5, FALSE, FALSE, NOW(), 'v2026.11', $6, 1, NULL, TRUE)`,
            [userUuid, cleanEmail, passwordHash, data.fullName, data.role, consentIpHash]
          );
        } else {
          throw insErr;
        }
      }

      let userId = Number((insertRes as any).insertId || 0);
      if (!userId) {
        const lookup = await client.query('SELECT id FROM users WHERE email = $1 LIMIT 1', [cleanEmail]);
        userId = Number(lookup.rows[0]?.id || 0);
      }

      // R3-M02-012: Nunca mutar filas existentes de subscribers antes de verificar el correo electrónico.
      const existingSub = await client.query(
        'SELECT id, is_active, status FROM subscribers WHERE email = $1 LIMIT 1',
        [cleanEmail]
      );

      if (!existingSub.rows || existingSub.rows.length === 0) {
        if (data.wantsEmails || referredBy) {
          await client.query(
            `INSERT INTO subscribers (
               email, user_id, tech_keywords, tech_keywords_json, location_pref, frequency, min_salary_pref,
               referred_by, source, is_active, status, created_at, consent_timestamp,
               consent_ip_hash, consent_policy_version, marketing_accepted
             )
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'account_register', FALSE, $9, NOW(), NOW(), $10, 'v2026.11', $11)`,
            [
              cleanEmail,
              userId,
              cleanTech,
              techJson,
              cleanLoc,
              cleanFreq,
              cleanMinSalary,
              referredBy,
              data.wantsEmails ? 'pending_verification' : 'account_only_no_email',
              consentIpHash,
              data.wantsEmails,
            ]
          );
        }
      }

      const verifRawToken = crypto.randomBytes(32).toString('hex');
      const verifTokenHash = crypto.createHash('sha256').update(verifRawToken).digest('hex');
      const verifExpiresAt = Date.now() + 24 * 60 * 60 * 1000;
      await client.query(
        `INSERT INTO user_email_verifications (token_hash, user_id, email, expires_at, created_at)
         VALUES ($1, $2, $3, $4, NOW())`,
        [verifTokenHash, userId, cleanEmail, verifExpiresAt]
      );

      const baseUrl = (process.env.NEXT_PUBLIC_SITE_URL || 'https://portalempleoit.com').replace(/\/+$/, '');
      const safeNext = sanitizeNextUrl(data.next, '');
      const nextQs = safeNext ? `&next=${encodeURIComponent(safeNext)}` : '';
      const verifyUrl = `${baseUrl}/api/auth/verify-email?token=${encodeURIComponent(verifRawToken)}${nextQs}`;
      const emailRes = await sendTransactionalEmail({
        to: cleanEmail,
        from: process.env.EMAIL_FROM || 'Portal Trabajo IT <no-reply@portalempleoit.com>',
        subject: 'Verifica tu correo en Portal Trabajo IT',
        context: 'auth_register_verify_email',
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; border: 1px solid #e5e7eb; border-radius: 12px;">
            <h2 style="color: #4338ca; margin-top: 0;">Confirma tu correo electrónico</h2>
            <p style="color: #374151; font-size: 14px; line-height: 1.5;">
              Gracias por registrarte en <strong>Portal Trabajo IT</strong>. Para verificar tu dirección de correo y activar tu cuenta, pulsa en el siguiente enlace (válido 24h):
            </p>
            <p style="margin: 24px 0;">
              <a href="${verifyUrl}" style="background-color: #4f46e5; color: #ffffff; padding: 12px 24px; border-radius: 8px; text-decoration: none; font-weight: bold; display: inline-block;">
                Verificar correo →
              </a>
            </p>
          </div>
        `,
      });

      if (!emailRes.sent) {
        // Revertir usuario recién creado sin verificar para permitir reintento limpio si falla Resend
        await client.query('DELETE FROM user_email_verifications WHERE user_id = $1', [userId]).catch(() => {});
        await client.query("DELETE FROM subscribers WHERE user_id = $1 AND is_active = FALSE AND status IN ('pending_verification', 'account_only_no_email')", [userId]).catch(() => {});
        await client.query('DELETE FROM users WHERE id = $1 AND email_verified = FALSE', [userId]).catch(() => {});
        return NextResponse.json(
          {
            success: false,
            error: 'No pudimos enviar el correo de verificación en este momento. Inténtalo de nuevo en unos minutos.',
          },
          { status: 503 }
        );
      }

      try {
        await client.query(
          'INSERT INTO consent_audit_log (email_hash, action, policy_version, marketing_accepted, ip_hash, created_at) VALUES ($1, $2, $3, $4, $5, NOW())',
          [emailHash, 'register_account', 'v2026.11', data.wantsEmails, consentIpHash]
        );
      } catch {}

      await enforceRegisterMinLatency(startedAt);
      // CAND-004: Respuesta y status idénticos a cuenta existente (sin emisión de sesión previa a verificar email)
      return NextResponse.json(
        {
          success: true,
          verificationRequired: true,
          message:
            'Si los datos proporcionados son válidos y el correo es elegible, recibirás un enlace de verificación en tu bandeja.',
        },
        { status: 200 }
      );
    } finally {
      client.release();
    }
  } catch (error) {
    console.error('Error en /api/auth/register:', error);
    return NextResponse.json(
      { success: false, error: 'Error interno al crear la cuenta.' },
      { status: 500 }
    );
  }
}
