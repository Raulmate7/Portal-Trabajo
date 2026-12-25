import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { z } from 'zod';
import pool from '@/lib/db';
import { getClientIp, passwordResetLimiter } from '@/lib/rate-limit';
import { ensureUserAuthTables } from '@/lib/userAuth';
import { verifyTurnstileToken } from '@/lib/turnstile';
import { sendTransactionalEmail } from '@/lib/emailSender';
import { logSecurityEvent } from '@/lib/securityLogger';

export const dynamic = 'force-dynamic';

const forgotSchema = z.object({
  email: z.string().trim().email('Introduce un correo electrónico válido.').max(255),
  turnstileToken: z.string().optional(),
  'cf-turnstile-response': z.string().optional(),
});

async function enforceConstantMinLatency(startedAt: number, targetMinMs: number = 360) {
  const jitter = Math.floor(Math.random() * 45);
  const elapsed = Date.now() - startedAt;
  const remaining = targetMinMs + jitter - elapsed;
  if (remaining > 0) {
    await new Promise((resolve) => setTimeout(resolve, remaining));
  }
}

export async function POST(request: NextRequest) {
  const startedAt = Date.now();
  try {
    const clientIp = getClientIp(request);
    const ipLimit = await passwordResetLimiter.limitAsync(clientIp);
    if (!ipLimit.success) {
      return NextResponse.json(
        { success: false, error: 'Has superado el límite de solicitudes. Espera 15 minutos.' },
        { status: 429 }
      );
    }

    const rawBody = await request.json().catch(() => ({}));
    const parsed = forgotSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Correo inválido.' },
        { status: 400 }
      );
    }

    const tsToken = parsed.data.turnstileToken || parsed.data['cf-turnstile-response'];
    const turnstileOk = await verifyTurnstileToken(tsToken, clientIp);
    if (!turnstileOk) {
      return NextResponse.json(
        { success: false, error: 'Verificación anti-bot inválida o ausente.' },
        { status: 403 }
      );
    }

    const cleanEmail = parsed.data.email.toLowerCase();
    const emailHash = crypto.createHash('sha256').update(cleanEmail).digest('hex');
    const emailLimit = await passwordResetLimiter.limitKeyAsync(`reset_${emailHash}`);
    if (!emailLimit.success) {
      await enforceConstantMinLatency(startedAt);
      return NextResponse.json(
        { success: true, message: 'Si existe una cuenta con ese correo, te enviaremos instrucciones de recuperación.' }
      );
    }

    await ensureUserAuthTables();

    const client = await pool.connect();
    try {
      const res = await client.query(
        'SELECT id, full_name, is_active FROM users WHERE email = $1 LIMIT 1',
        [cleanEmail]
      );

      if (res.rows && res.rows.length > 0 && res.rows[0].is_active) {
        const userId = Number(res.rows[0].id);
        const rawToken = crypto.randomBytes(32).toString('hex');
        const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
        const expiresAt = Date.now() + 30 * 60 * 1000; // 30 minutos

        const baseUrl = (process.env.NEXT_PUBLIC_SITE_URL || 'https://portalempleoit.com').replace(/\/+$/, '');
        const resetUrl = `${baseUrl}/recuperar-password?token=${encodeURIComponent(rawToken)}`;

        // R3-M02-009: Transacción atómica — solo invalida tokens previos si el correo sale con éxito
        await client.query('START TRANSACTION');
        await client.query(
          'UPDATE user_password_resets SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL',
          [userId]
        );
        await client.query(
          `INSERT INTO user_password_resets (token_hash, user_id, expires_at, created_at)
           VALUES ($1, $2, $3, NOW())`,
          [tokenHash, userId, expiresAt]
        );

        const emailRes = await sendTransactionalEmail({
          to: cleanEmail,
          from: process.env.EMAIL_FROM || 'Portal Trabajo IT <no-reply@portalempleoit.com>',
          subject: 'Restablecer contraseña — Portal Trabajo IT',
          context: 'auth_forgot_password',
          html: `
            <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; border: 1px solid #e5e7eb; border-radius: 12px;">
              <h2 style="color: #4338ca; margin-top: 0;">Recuperación de contraseña</h2>
              <p style="color: #374151; font-size: 14px; line-height: 1.5;">
                Hemos recibido una solicitud para restablecer la contraseña de tu cuenta en <strong>Portal Trabajo IT</strong>.
                Este enlace caduca en 30 minutos y solo puede usarse una vez.
              </p>
              <p style="margin: 24px 0;">
                <a href="${resetUrl}" style="background-color: #4f46e5; color: #ffffff; padding: 12px 24px; border-radius: 8px; text-decoration: none; font-weight: bold; display: inline-block;">
                  Restablecer mi contraseña
                </a>
              </p>
              <p style="color: #6b7280; font-size: 12px;">
                Si no solicitaste este cambio, puedes ignorar este correo de forma segura.
              </p>
            </div>
          `,
        });

        if (!emailRes.sent) {
          await client.query('ROLLBACK').catch(() => {});
          await logSecurityEvent('SECURITY_CRITICAL', 'forgot_password_send_failed', {
            reason: emailRes.reason || 'unknown',
            statusCode: emailRes.statusCode ?? null,
          }).catch(() => {});
          console.error('CRITICAL: Fallo enviando correo de recuperación de contraseña');
        } else {
          await client.query('COMMIT');
          if (Math.random() < 0.05) {
            client.query('DELETE FROM user_password_resets WHERE expires_at < $1 LIMIT 250', [Date.now()]).catch(() => {});
          }
        }
      }

      await enforceConstantMinLatency(startedAt);
      return NextResponse.json({
        success: true,
        message: 'Si existe una cuenta con ese correo, te hemos enviado un enlace para restablecer tu contraseña.',
      });
    } finally {
      client.release();
    }
  } catch (error) {
    console.error('Error en /api/auth/forgot-password:', error);
    return NextResponse.json(
      { success: false, error: 'Error interno al procesar la solicitud.' },
      { status: 500 }
    );
  }
}
