import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import {
  createAdminSessionTokenAsync,
  createAdminTrustedDeviceTokenAsync,
  recordAdminAuditLog,
  revokeAdminSessionAsync,
  verifyAdminTrustedDeviceTokenAsync,
} from '@/lib/adminAuth';
import {
  createAdmin2faChallenge,
  get2faCapabilities,
  notifyTelegramBackupTotpUsed,
  sendTelegramAdmin2faCode,
  TRUSTED_DEVICE_TTL_SECONDS,
  verifyAdmin2faChallenge,
} from '@/lib/admin2fa';
import { adminAuthLimiter, getClientIp } from '@/lib/rate-limit';
import { logSecurityEvent } from '@/lib/securityLogger';

export const dynamic = 'force-dynamic';

async function issueAdminSessionResponse(
  message: string,
  extraPayload: Record<string, unknown> = {}
): Promise<NextResponse> {
  const sessionToken = await createAdminSessionTokenAsync();
  const response = NextResponse.json({ success: true, message, ...extraPayload });
  response.cookies.set('admin_session', sessionToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/',
    maxAge: 8 * 60 * 60, // 8 horas
  });
  return response;
}

export async function POST(request: NextRequest) {
  // 1. Rate Limiting estricto anti-fuerza bruta (Vector 11)
  const clientIp = getClientIp(request);
  const userAgent = request.headers.get('user-agent');
  const rateLimitResult = await adminAuthLimiter.limitAsync(clientIp);

  if (!rateLimitResult.success) {
    await recordAdminAuditLog({
      eventType: 'admin_login_rate_limited',
      clientIp,
      userAgent,
      success: false,
      details: 'Bloqueo temporal por exceso de intentos',
    });
    await logSecurityEvent('SECURITY_CRITICAL', 'admin_auth_rate_limited', { clientIp });
    const retryAfterSec = Math.max(1, Math.ceil((rateLimitResult.reset - Date.now()) / 1000));
    return NextResponse.json(
      {
        success: false,
        error: `Demasiados intentos fallidos. Acceso bloqueado temporalmente por seguridad. Inténtalo de nuevo en ${Math.ceil(retryAfterSec / 60)} minutos.`,
      },
      {
        status: 429,
        headers: {
          'Retry-After': String(retryAfterSec),
        },
      }
    );
  }

  const adminPassword = process.env.ADMIN_PASSWORD;

  // Fail-closed estricto: Si no hay contraseña configurada en el entorno, bloquear todo acceso
  if (!adminPassword || adminPassword.trim() === '') {
    return NextResponse.json(
      { success: false, error: 'El panel de administración no tiene una contraseña configurada en el servidor.' },
      { status: 503 }
    );
  }

  let password = '';
  let challengeToken = '';
  let code = '';
  let trustDevice = false;
  const contentType = request.headers.get('content-type') || '';

  if (contentType.includes('application/json')) {
    const body = await request.json().catch(() => ({}));
    password = (body.password || '').toString();
    challengeToken = (body.challengeToken || '').toString();
    code = (body.code || body.otp || '').toString();
    trustDevice = Boolean(body.trustDevice);
  } else if (contentType.includes('application/x-www-form-urlencoded') || contentType.includes('multipart/form-data')) {
    const formData = await request.formData().catch(() => null);
    password = (formData?.get('password') || '').toString();
    challengeToken = (formData?.get('challengeToken') || '').toString();
    code = (formData?.get('code') || formData?.get('otp') || '').toString();
    const rawTrust = (formData?.get('trustDevice') || '').toString().toLowerCase();
    trustDevice = rawTrust === 'true' || rawTrust === 'on' || rawTrust === '1';
  }

  const secretKey = process.env.ADMIN_SESSION_SECRET || adminPassword;

  // Paso 2: Verificación del código 2FA (Telegram OTP o respaldo TOTP)
  if (challengeToken) {
    const verifyRes = await verifyAdmin2faChallenge({
      challengeToken,
      code,
      secretKey,
      totpSecret: process.env.ADMIN_TOTP_SECRET,
    });

    if (!verifyRes.valid) {
      const expiredOrLocked =
        verifyRes.attemptsRemaining === 0 ||
        verifyRes.reason === 'expired' ||
        verifyRes.reason === 'already_used' ||
        verifyRes.reason === 'max_attempts' ||
        verifyRes.reason === 'invalid_challenge' ||
        verifyRes.reason === 'invalid_signature';

      await recordAdminAuditLog({
        eventType: 'admin_login_2fa_failed',
        clientIp,
        userAgent,
        success: false,
        details: `Fallo 2FA (${verifyRes.reason || 'unknown'})`,
      });
      await logSecurityEvent('SECURITY_WARN', 'admin_auth_invalid_2fa', {
        clientIp,
        reason: verifyRes.reason,
      });
      await new Promise((resolve) => setTimeout(resolve, 250));

      let errorMsg = 'Código incorrecto.';
      if (verifyRes.reason === 'invalid_format') {
        errorMsg = 'Introduce exactamente 6 dígitos numéricos.';
      } else if (verifyRes.reason === 'totp_replayed') {
        errorMsg = 'Ese código de autenticador ya fue utilizado. Espera al siguiente código.';
      } else if (expiredOrLocked) {
        errorMsg = 'El reto 2FA ha caducado o superado los intentos permitidos. Vuelve a introducir tu contraseña.';
      } else if (typeof verifyRes.attemptsRemaining === 'number') {
        errorMsg = `Código incorrecto. Te quedan ${verifyRes.attemptsRemaining} intento(s).`;
      }

      return NextResponse.json(
        {
          success: false,
          error: errorMsg,
          restartRequired: expiredOrLocked,
        },
        { status: 401 }
      );
    }

    await adminAuthLimiter.resetAsync(clientIp);
    await recordAdminAuditLog({
      eventType: 'admin_login_success',
      clientIp,
      userAgent,
      success: true,
      details: `Inicio de sesión administrativo válido (2FA vía ${verifyRes.method}, trusted=${trustDevice})`,
    });

    if (verifyRes.method === 'totp') {
      void notifyTelegramBackupTotpUsed();
    }

    const response = await issueAdminSessionResponse('Autenticación 2FA completada.', {
      method: verifyRes.method,
      trustedDeviceSet: trustDevice,
    });

    if (trustDevice) {
      const trustedToken = await createAdminTrustedDeviceTokenAsync();
      response.cookies.set('admin_trusted_device', trustedToken, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'strict',
        path: '/',
        maxAge: TRUSTED_DEVICE_TTL_SECONDS,
      });
    }

    return response;
  }

  // Paso 1: Validación de contraseña en tiempo constante
  if (!password) {
    return NextResponse.json({ success: false, error: 'Contraseña requerida.' }, { status: 400 });
  }

  const inputHash = crypto.createHash('sha256').update(password).digest();
  const targetHash = crypto.createHash('sha256').update(adminPassword).digest();
  const isValid = crypto.timingSafeEqual(inputHash, targetHash);

  if (!isValid) {
    await recordAdminAuditLog({
      eventType: 'admin_login_failed',
      clientIp,
      userAgent,
      success: false,
      details: 'Contraseña incorrecta',
    });
    await logSecurityEvent('SECURITY_WARN', 'admin_auth_invalid_password', { clientIp });
    await new Promise((resolve) => setTimeout(resolve, 250));
    return NextResponse.json({ success: false, error: 'Contraseña incorrecta.' }, { status: 401 });
  }

  const trustedCookie = request.cookies.get('admin_trusted_device')?.value;
  if (await verifyAdminTrustedDeviceTokenAsync(trustedCookie)) {
    await adminAuthLimiter.resetAsync(clientIp);
    await recordAdminAuditLog({
      eventType: 'admin_login_success',
      clientIp,
      userAgent,
      success: true,
      details: 'Inicio de sesión administrativo (dispositivo de confianza 30d)',
    });
    return issueAdminSessionResponse('Autenticación exitosa en dispositivo de confianza.', {
      method: 'trusted_device',
    });
  }

  const caps = get2faCapabilities();
  if (!caps.enabled) {
    if (process.env.NODE_ENV === 'production' && process.env.ADMIN_ALLOW_SINGLE_FACTOR !== 'true') {
      return NextResponse.json(
        {
          success: false,
          error: 'Autenticación en dos pasos no configurada en el servidor (requiere Telegram o TOTP).',
        },
        { status: 503 }
      );
    }

    await adminAuthLimiter.resetAsync(clientIp);
    await recordAdminAuditLog({
      eventType: 'admin_login_success',
      clientIp,
      userAgent,
      success: true,
      details: 'Inicio de sesión administrativo (entorno local sin 2FA)',
    });
    return issueAdminSessionResponse('Autenticación exitosa.');
  }

  const challenge = createAdmin2faChallenge(secretKey);
  const telegramDelivered = caps.telegramReady
    ? await sendTelegramAdmin2faCode(challenge.otpCode)
    : false;

  if (!telegramDelivered && !caps.totpReady) {
    await recordAdminAuditLog({
      eventType: 'admin_login_2fa_delivery_failed',
      clientIp,
      userAgent,
      success: false,
      details: 'Fallo al enviar código Telegram y sin TOTP de respaldo configurado',
    });
    return NextResponse.json(
      {
        success: false,
        error: 'No se pudo enviar el código por Telegram y no hay app autenticadora de respaldo configurada.',
      },
      { status: 503 }
    );
  }

  await recordAdminAuditLog({
    eventType: 'admin_login_2fa_challenge_issued',
    clientIp,
    userAgent,
    success: true,
    details: `Reto 2FA emitido (telegram=${telegramDelivered}, totp=${caps.totpReady})`,
  });

  return NextResponse.json({
    success: false,
    requires2FA: true,
    challengeToken: challenge.challengeToken,
    telegramDelivered,
    totpAvailable: caps.totpReady,
    expiresInSec: 300,
  });
}

export async function DELETE(request: NextRequest) {
  // Revocación activa de la sesión en servidor y BD (SEC-021)
  const clientIp = getClientIp(request);
  const sessionToken = request.cookies.get('admin_session')?.value;
  if (sessionToken) {
    await revokeAdminSessionAsync(sessionToken);
  }
  await recordAdminAuditLog({
    eventType: 'admin_logout',
    clientIp,
    userAgent: request.headers.get('user-agent'),
    success: true,
    details: 'Cierre de sesión administrativo',
  });

  const response = NextResponse.json({ success: true, message: 'Sesión cerrada.' });
  response.cookies.delete('admin_session');
  return response;
}
