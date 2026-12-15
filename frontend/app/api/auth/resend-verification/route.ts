import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import pool from '@/lib/db';
import { getCurrentUser } from '@/lib/userAuth';
import { getClientIp, passwordResetLimiter } from '@/lib/rate-limit';
import { sendTransactionalEmail } from '@/lib/emailSender';
import { verifyTurnstileToken } from '@/lib/turnstile';

export const dynamic = 'force-dynamic';

const NEUTRAL_PUBLIC_MSG =
  'Si tu cuenta está registrada y pendiente de verificación, hemos enviado un nuevo enlace a tu correo.';

async function ensureMinLatency(startedAt: number, minMs: number = 360) {
  const elapsed = Date.now() - startedAt;
  if (elapsed < minMs) {
    await new Promise((r) => setTimeout(r, minMs - elapsed));
  }
}

async function issueAndSendVerificationEmail(
  client: Awaited<ReturnType<typeof pool.connect>>,
  userId: number,
  email: string
) {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
  const expiresAt = Date.now() + 24 * 60 * 60 * 1000;

  await client.query(
    'UPDATE user_email_verifications SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL',
    [userId]
  );
  await client.query(
    `INSERT INTO user_email_verifications (token_hash, user_id, email, expires_at, created_at)
     VALUES ($1, $2, $3, $4, NOW())`,
    [tokenHash, userId, email, expiresAt]
  );
  if (Math.random() < 0.05) {
    client.query('DELETE FROM user_email_verifications WHERE expires_at < $1 LIMIT 250', [Date.now()]).catch(() => {});
  }

  const baseUrl = (process.env.NEXT_PUBLIC_SITE_URL || 'https://portalempleoit.com').replace(/\/+$/, '');
  const verifyUrl = `${baseUrl}/api/auth/verify-email?token=${encodeURIComponent(rawToken)}`;

  return sendTransactionalEmail({
    to: email,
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
}

/**
 * Reenvía el enlace de verificación de correo para cuentas autenticadas o recién registradas sin sesión (CAND-021, M02-001).
 */
export async function POST(request: NextRequest) {
  const startedAt = Date.now();
  const clientIp = getClientIp(request);
  const user = await getCurrentUser();

  if (!user) {
    const body = await request.json().catch(() => ({} as Record<string, unknown>));
    const email = String(body?.email || '').trim().toLowerCase();
    const turnstileToken = String(body?.turnstileToken || body?.['cf-turnstile-response'] || '').trim();

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
      return NextResponse.json({ success: false, error: 'Introduce un correo electrónico válido.' }, { status: 400 });
    }

    const turnstileOk = await verifyTurnstileToken(turnstileToken, clientIp);
    if (!turnstileOk) {
      return NextResponse.json({ success: false, error: 'Verificación anti-bot inválida o ausente.' }, { status: 403 });
    }

    const emailHash = crypto.createHash('sha256').update(email).digest('hex');
    const ipLimit = await passwordResetLimiter.limitKeyAsync(`resend_verif_ip:${clientIp}`);
    const emailLimit = await passwordResetLimiter.limitKeyAsync(`resend_verif_email:${emailHash}`);
    if (!ipLimit.success || !emailLimit.success) {
      return NextResponse.json(
        { success: false, error: 'Has solicitado varios enlaces recientemente. Espera unos minutos.' },
        { status: 429 }
      );
    }

    const client = await pool.connect();
    try {
      const userRes = await client.query(
        'SELECT id, email, email_verified, is_active FROM users WHERE email = $1 LIMIT 1',
        [email]
      );
      const row = userRes.rows?.[0];
      if (row && row.is_active && !row.email_verified) {
        await issueAndSendVerificationEmail(client, Number(row.id), String(row.email)).catch(() => {});
      }
      await ensureMinLatency(startedAt, 360);
      return NextResponse.json({ success: true, message: NEUTRAL_PUBLIC_MSG });
    } catch (err) {
      console.error('Error en POST /api/auth/resend-verification (público):', err);
      await ensureMinLatency(startedAt, 360);
      return NextResponse.json({ success: true, message: NEUTRAL_PUBLIC_MSG });
    } finally {
      client.release();
    }
  }

  if (user.emailVerified) {
    return NextResponse.json({
      success: true,
      alreadyVerified: true,
      message: 'Tu correo electrónico ya está verificado.',
    });
  }

  const rl = await passwordResetLimiter.limitKeyAsync(`resend_verif:${user.id}:${clientIp}`);
  if (!rl.success) {
    return NextResponse.json(
      { success: false, error: 'Has solicitado varios enlaces recientemente. Espera unos minutos.' },
      { status: 429 }
    );
  }

  const client = await pool.connect();
  try {
    const emailRes = await issueAndSendVerificationEmail(client, user.id, user.email);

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
