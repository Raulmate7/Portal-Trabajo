import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import pool from '@/lib/db';
import { getCurrentUser } from '@/lib/userAuth';
import { getClientIp, passwordResetLimiter } from '@/lib/rate-limit';
import { sendTransactionalEmail } from '@/lib/emailSender';

export const dynamic = 'force-dynamic';

/**
 * Reenvía el enlace de verificación de correo para cuentas autenticadas sin verificar (CAND-021).
 */
export async function POST(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ success: false, error: 'Sesión no válida o expirada.' }, { status: 401 });
  }

  if (user.emailVerified) {
    return NextResponse.json({
      success: true,
      alreadyVerified: true,
      message: 'Tu correo electrónico ya está verificado.',
    });
  }

  const clientIp = getClientIp(request);
  const rl = await passwordResetLimiter.limitKeyAsync(`resend_verif:${user.id}:${clientIp}`);
  if (!rl.success) {
    return NextResponse.json(
      { success: false, error: 'Has solicitado varios enlaces recientemente. Espera unos minutos.' },
      { status: 429 }
    );
  }

  const client = await pool.connect();
  try {
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const expiresAt = Date.now() + 24 * 60 * 60 * 1000;

    await client.query(
      'UPDATE user_email_verifications SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL',
      [user.id]
    );
    await client.query(
      `INSERT INTO user_email_verifications (token_hash, user_id, email, expires_at, created_at)
       VALUES ($1, $2, $3, $4, NOW())`,
      [tokenHash, user.id, user.email, expiresAt]
    );

    const baseUrl = (process.env.NEXT_PUBLIC_SITE_URL || 'https://portalempleoit.com').replace(/\/+$/, '');
    const verifyUrl = `${baseUrl}/api/auth/verify-email?token=${encodeURIComponent(rawToken)}`;

    const emailRes = await sendTransactionalEmail({
      to: user.email,
      from: process.env.EMAIL_FROM || 'Portal Trabajo IT <no-reply@portalempleoit.com>',
      subject: 'Verifica tu correo en Portal Trabajo IT',
      context: 'auth_resend_verify_email',
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; border: 1px solid #e5e7eb; border-radius: 12px;">
          <h2 style="color: #4338ca; margin-top: 0;">Confirma tu correo electrónico</h2>
          <p style="color: #374151; font-size: 14px; line-height: 1.5;">
            Pulsa en el siguiente enlace para verificar tu dirección de correo en <strong>Portal Trabajo IT</strong> (válido 24h):
          </p>
          <p style="margin: 24px 0;">
            <a href="${verifyUrl}" style="background-color: #4f46e5; color: #ffffff; padding: 12px 24px; border-radius: 8px; text-decoration: none; font-weight: bold; display: inline-block;">
              Verificar mi correo →
            </a>
          </p>
        </div>
      `,
    });

    if (!emailRes.sent) {
      return NextResponse.json(
        { success: false, error: 'Servicio de envío temporalmente no disponible. Inténtalo en unos minutos.' },
        { status: 503 }
      );
    }

    return NextResponse.json({
      success: true,
      message: 'Te hemos enviado un nuevo enlace de verificación. Revisa tu bandeja de entrada.',
    });
  } catch (err) {
    console.error('Error en POST /api/auth/resend-verification:', err);
    return NextResponse.json({ success: false, error: 'Error reenviando verificación.' }, { status: 500 });
  } finally {
    client.release();
  }
}
