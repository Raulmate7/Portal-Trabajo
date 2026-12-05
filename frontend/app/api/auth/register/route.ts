import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { z } from 'zod';
import pool from '@/lib/db';
import { getClientIp, userRegisterLimiter } from '@/lib/rate-limit';
import { verifyTurnstileToken } from '@/lib/turnstile';
import { hashClientIp } from '@/lib/ipHash';
import {
  createAndPersistUserSession,
  ensureUserAuthTables,
  getUserSessionCookieName,
  hashPassword,
} from '@/lib/userAuth';
import { syncEmailNotificationPreference } from '@/lib/emailSync';
import { sendTransactionalEmail } from '@/lib/emailSender';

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
  locationPref: z.string().max(100).optional(),
  frequency: z.enum(['daily', 'weekly']).optional(),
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

      const insertRes = await client.query(
        `INSERT INTO users (
           uuid, email, password_hash, full_name, role, email_verified,
           email_notifications_enabled, email_consent_updated_at,
           privacy_policy_version, consent_ip_hash, session_version, last_login_at, is_active
         )
         VALUES ($1, $2, $3, $4, $5, FALSE, $6, NOW(), 'v2026.11', $7, 1, NOW(), TRUE)`,
        [userUuid, cleanEmail, passwordHash, data.fullName, data.role, data.wantsEmails, consentIpHash]
      );

      let userId = Number((insertRes as any).insertId || 0);
      if (!userId) {
        const lookup = await client.query('SELECT id FROM users WHERE email = $1 LIMIT 1', [cleanEmail]);
        userId = Number(lookup.rows[0]?.id || 0);
      }

      // SEC-2026-026: Solo activar suscripciones reales tras confirmar correo; antes solo emitir token de verificación
      if (data.wantsEmails) {
        await syncEmailNotificationPreference({
          client,
          userId,
          email: cleanEmail,
          enabled: false,
          emailVerified: false,
          clientIp,
          action: 'register_pending_email_verification',
          techKeywords: data.techKeywords,
          locationPref: data.locationPref,
          frequency: data.frequency,
        });
      }

      const verifRawToken = crypto.randomBytes(32).toString('hex');
      const verifTokenHash = crypto.createHash('sha256').update(verifRawToken).digest('hex');
      const verifExpiresAt = Date.now() + 24 * 60 * 60 * 1000;
      await client
        .query(
          `INSERT INTO user_email_verifications (token_hash, user_id, email, expires_at, created_at)
           VALUES ($1, $2, $3, $4, NOW())`,
          [verifTokenHash, userId, cleanEmail, verifExpiresAt]
        )
        .catch(() => {});

      const baseUrl = (process.env.NEXT_PUBLIC_SITE_URL || 'https://portalempleoit.com').replace(/\/+$/, '');
      const verifyUrl = `${baseUrl}/api/auth/verify-email?token=${encodeURIComponent(verifRawToken)}`;
      await sendTransactionalEmail({
        to: cleanEmail,
        from: process.env.EMAIL_FROM || 'Portal Trabajo IT <no-reply@portalempleoit.com>',
        subject: 'Verifica tu correo en Portal Trabajo IT',
        context: 'auth_register_verify_email',
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; border: 1px solid #e5e7eb; border-radius: 12px;">
            <h2 style="color: #4338ca; margin-top: 0;">Confirma tu correo electrónico</h2>
            <p style="color: #374151; font-size: 14px; line-height: 1.5;">
              Gracias por registrarte en <strong>Portal Trabajo IT</strong>. Para verificar tu dirección de correo y habilitar tus alertas personalizadas, pulsa en el siguiente enlace (válido 24h):
            </p>
            <p style="margin: 24px 0;">
              <a href="${verifyUrl}" style="background-color: #4f46e5; color: #ffffff; padding: 12px 24px; border-radius: 8px; text-decoration: none; font-weight: bold; display: inline-block;">
                Verificar correo →
              </a>
            </p>
          </div>
        `,
      });

      try {
        await client.query(
          'INSERT INTO consent_audit_log (email_hash, action, policy_version, marketing_accepted, ip_hash, created_at) VALUES ($1, $2, $3, $4, $5, NOW())',
          [emailHash, 'register_account', 'v2026.11', data.wantsEmails, consentIpHash]
        );
      } catch {}

      const session = await createAndPersistUserSession({
        userId,
        sessionVersion: 1,
        rememberMe: true,
        clientIp,
        userAgent: request.headers.get('user-agent'),
      });

      const response = NextResponse.json(
        {
          success: true,
          message: data.wantsEmails
            ? 'Cuenta creada correctamente con las alertas de correo activadas.'
            : 'Cuenta creada correctamente. No recibirás correos electrónicos promocionales ni alertas salvo que los actives en tu perfil.',
          user: {
            uuid: userUuid,
            email: cleanEmail,
            fullName: data.fullName,
            role: data.role,
            emailNotificationsEnabled: data.wantsEmails,
          },
        },
        { status: 201 }
      );

      response.cookies.set(getUserSessionCookieName(), session.token, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        path: '/',
        maxAge: session.maxAgeSeconds,
      });

      return response;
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
