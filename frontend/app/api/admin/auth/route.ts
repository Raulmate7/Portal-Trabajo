import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import {
  createAdminSessionTokenAsync,
  createAdminTrustedDeviceTokenAsync,
  listAdminTrustedDevicesAndAuditAsync,
  recordAdminAuditLog,
  requireAdminSession,
  revokeAdminSessionAsync,
  revokeAdminTrustedDeviceAsync,
  revokeAdminTrustedDeviceByIdAsync,
  revokeAllAdminSessionsAsync,
  verifyAdminSessionTokenAsync,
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
import { adminActionLimiter, adminAuthLimiter, adminAuthGlobalLimiter, adminChallengeGlobalLimiter, getClientIp } from '@/lib/rate-limit';
import { logSecurityEvent } from '@/lib/securityLogger';
import { checkAdminPassword } from '@/lib/adminPassword';
import { hashClientIp } from '@/lib/ipHash';
import { verifyTurnstileToken } from '@/lib/turnstile';
import { getSensitiveCookieName, readCookieWithLegacyFallback } from '@/lib/cookieNames';

export const dynamic = 'force-dynamic';

async function issueAdminSessionResponse(
  message: string,
  extraPayload: Record<string, unknown> = {}
): Promise<NextResponse> {
  const sessionToken = await createAdminSessionTokenAsync();
  const response = NextResponse.json({ success: true, message, ...extraPayload });
  response.cookies.set(getSensitiveCookieName('admin_session'), sessionToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/',
    maxAge: 8 * 60 * 60, // 8 horas
  });
  return response;
}

export async function GET(request: NextRequest) {
  const clientIp = getClientIp(request);
  const ipLimit = await adminActionLimiter.limitKeyAsync(`admin_auth_get:${clientIp}`);
  if (!ipLimit.success) {
    return NextResponse.json({ error: 'Demasiadas peticiones' }, { status: 429 });
  }
  const authError = await requireAdminSession();
  if (authError) return authError;

  const { devices, auditLogs } = await listAdminTrustedDevicesAndAuditAsync();
  return NextResponse.json(
    { devices, auditLogs },
    { headers: { 'Cache-Control': 'private, no-store, max-age=0', Pragma: 'no-cache' } }
  );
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

  const adminSecret = process.env.ADMIN_SESSION_SECRET;
  if (!adminSecret || adminSecret.trim().length < 32) {
    return NextResponse.json(
      { success: false, error: 'El panel de administración no tiene una clave de sesión segura configurada en el servidor.' },
      { status: 503 }
    );
  }

  // SEC-2026-017: límite global independiente de la IP (rotación de IPs / botnets)
  const globalLimit = await adminAuthGlobalLimiter.limitAsync('global');
  if (!globalLimit.success) {
    await logSecurityEvent('SECURITY_CRITICAL', 'admin_auth_global_rate_limited', { distributedAttackSuspected: true });
    const retryAfterSec = Math.max(1, Math.ceil((globalLimit.reset - Date.now()) / 1000));
    return NextResponse.json(
      { success: false, error: 'Acceso temporalmente bloqueado por actividad anómala. Inténtalo más tarde.' },
      { status: 429, headers: { 'Retry-After': String(retryAfterSec) } }
    );
  }

  const passwordProbe = checkAdminPassword('');
  // Fail-closed estricto: Si no hay contraseña configurada en el entorno, bloquear todo acceso
  if (!passwordProbe.configured) {
    return NextResponse.json(
      { success: false, error: 'El panel de administración no tiene una contraseña configurada en el servidor.' },
      { status: 503 }
    );
  }

  let password = '';
  let challengeToken = '';
  let code = '';
  let trustDevice = false;
  let turnstileToken = '';
  const contentType = request.headers.get('content-type') || '';

  if (contentType.includes('application/json')) {
    const body = await request.json().catch(() => ({}));
    password = (body.password || '').toString();
    challengeToken = (body.challengeToken || '').toString();
    code = (body.code || body.otp || '').toString();
    trustDevice = Boolean(body.trustDevice);
    turnstileToken = (body.turnstileToken || body['cf-turnstile-response'] || '').toString();
  } else if (contentType.includes('application/x-www-form-urlencoded') || contentType.includes('multipart/form-data')) {
    const formData = await request.formData().catch(() => null);
    password = (formData?.get('password') || '').toString();
    challengeToken = (formData?.get('challengeToken') || '').toString();
    code = (formData?.get('code') || formData?.get('otp') || '').toString();
    const rawTrust = (formData?.get('trustDevice') || '').toString().toLowerCase();
    trustDevice = rawTrust === 'true' || rawTrust === 'on' || rawTrust === '1';
    turnstileToken = (formData?.get('turnstileToken') || formData?.get('cf-turnstile-response') || '').toString();
  }

  // SEC-2026-017: exigir Cloudflare Turnstile en /admin tras el primer intento previo en la ventana
  const isRetryAttempt = rateLimitResult.remaining < rateLimitResult.limit - 1;
  if (!challengeToken && isRetryAttempt) {
    const turnstileOk = await verifyTurnstileToken(turnstileToken, clientIp);
    if (!turnstileOk) {
      return NextResponse.json(
        {
          success: false,
          requiresTurnstile: true,
          error: 'Completa la verificación anti-bot (Turnstile) antes de volver a intentarlo.',
        },
        { status: 400 }
      );
    }
  }

  // SEC-2026-017: el reto 2FA queda vinculado criptográficamente a IP y User-Agent de quien superó el paso 1
  const uaFingerprint = crypto.createHash('sha256').update(userAgent || '').digest('hex').slice(0, 16);
  const secretKey = crypto
    .createHmac('sha256', adminSecret.trim())
    .update(`admin2fa-bind:${hashClientIp(clientIp)}:${uaFingerprint}`)
    .digest('hex');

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
      const trustedToken = await createAdminTrustedDeviceTokenAsync(userAgent);
      response.cookies.set(getSensitiveCookieName('admin_trusted_device'), trustedToken, {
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

  const passwordCheck = checkAdminPassword(password);
  const isValid = passwordCheck.configured && passwordCheck.valid;
  if (passwordCheck.configured && passwordCheck.legacyPlaintext && isValid) {
    await logSecurityEvent('SECURITY_CRITICAL', 'admin_password_plaintext_legacy', {
      action: 'Define ADMIN_PASSWORD_HASH (scripts/hash-admin-password.mjs) y elimina ADMIN_PASSWORD',
    });
  }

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
    return NextResponse.json({ success: false, requiresTurnstile: true, error: 'Contraseña incorrecta.' }, { status: 401 });
  }

  const trustedCookie = readCookieWithLegacyFallback((n) => request.cookies.get(n)?.value, 'admin_trusted_device');
  if (await verifyAdminTrustedDeviceTokenAsync(trustedCookie, userAgent)) {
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

  // SEC-2026-017: máximo 3 códigos 2FA emitidos / 5 min en total (anti-inundación de Telegram)
  const issueLimit = await adminChallengeGlobalLimiter.limitAsync('global');
  if (!issueLimit.success) {
    await logSecurityEvent('SECURITY_CRITICAL', 'admin_2fa_issue_global_rate_limited', { clientIp });
    return NextResponse.json(
      { success: false, error: 'Se han emitido demasiados códigos recientemente. Espera unos minutos.' },
      { status: 429, headers: { 'Retry-After': String(Math.max(1, Math.ceil((issueLimit.reset - Date.now()) / 1000))) } }
    );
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
  // Revocación activa de la sesión y opcionalmente de dispositivos de confianza / todas las sesiones (SEC-021/022, M10-001)
  const clientIp = getClientIp(request);
  const ipLimit = await adminActionLimiter.limitKeyAsync(`admin_auth_delete:${clientIp}`);
  if (!ipLimit.success) {
    return NextResponse.json({ success: false, error: 'Demasiadas peticiones' }, { status: 429 });
  }

  const { searchParams } = new URL(request.url);
  const body = await request.json().catch(() => ({} as Record<string, unknown>));
  const revokeAll = searchParams.get('scope') === 'all' || body?.revokeAll === true;
  const forgetDevice = searchParams.get('forgetDevice') === 'true' || body?.forgetDevice === true;
  const targetDeviceId = (searchParams.get('deviceId') || (typeof body?.deviceId === 'string' ? body.deviceId : '')).trim();

  const sessionToken = readCookieWithLegacyFallback((n) => request.cookies.get(n)?.value, 'admin_session');
  const trustedCookie = readCookieWithLegacyFallback((n) => request.cookies.get(n)?.value, 'admin_trusted_device');

  const isValidSession = await verifyAdminSessionTokenAsync(sessionToken);
  if ((revokeAll || forgetDevice || targetDeviceId) && !isValidSession) {
    await recordAdminAuditLog({
      eventType: 'admin_revoke_unauthorized',
      clientIp,
      userAgent: request.headers.get('user-agent'),
      success: false,
      details: 'Intento de revocación global/dispositivo sin sesión admin válida',
    });
    return NextResponse.json({ success: false, error: 'No autorizado' }, { status: 401 });
  }

  if (targetDeviceId) {
    const revoked = await revokeAdminTrustedDeviceByIdAsync(targetDeviceId);
    if (!revoked) {
      return NextResponse.json({ success: false, error: 'Dispositivo no encontrado o ya revocado' }, { status: 404 });
    }
    await recordAdminAuditLog({
      eventType: 'admin_revoke_single_device',
      clientIp,
      userAgent: request.headers.get('user-agent'),
      success: true,
      details: `Dispositivo confiable revocado (${targetDeviceId.slice(0, 8)}…)`,
    });
    return NextResponse.json({ success: true, message: 'Dispositivo revocado.' });
  }

  if (revokeAll) {
    if (sessionToken) await revokeAdminSessionAsync(sessionToken);
    if (trustedCookie) await revokeAdminTrustedDeviceAsync(trustedCookie);
    await revokeAllAdminSessionsAsync();
  } else {
    if (sessionToken) {
      await revokeAdminSessionAsync(sessionToken);
    }
    if (forgetDevice && trustedCookie) {
      await revokeAdminTrustedDeviceAsync(trustedCookie);
    }
  }

  // R3-M10-011: Evitar ruido forense de admin_logout cuando no había sesión admin válida
  if (isValidSession || revokeAll || forgetDevice) {
    await recordAdminAuditLog({
      eventType: revokeAll ? 'admin_logout_all' : forgetDevice ? 'admin_forget_device' : 'admin_logout',
      clientIp,
      userAgent: request.headers.get('user-agent'),
      success: true,
      details: revokeAll
        ? 'Revocación global de sesiones y dispositivos confiables'
        : forgetDevice
        ? 'Cierre de sesión y olvido de dispositivo confiable'
        : 'Cierre de sesión administrativo',
    });
  }

  const response = NextResponse.json({
    success: true,
    message: revokeAll
      ? 'Todas las sesiones y dispositivos han sido revocados.'
      : forgetDevice
      ? 'Sesión cerrada y dispositivo olvidado.'
      : 'Sesión cerrada.',
  });
  const sessionCookieName = getSensitiveCookieName('admin_session');
  response.cookies.delete(sessionCookieName);
  if (sessionCookieName !== 'admin_session') response.cookies.delete('admin_session');
  if (revokeAll || forgetDevice) {
    const trustedCookieName = getSensitiveCookieName('admin_trusted_device');
    response.cookies.delete(trustedCookieName);
    if (trustedCookieName !== 'admin_trusted_device') response.cookies.delete('admin_trusted_device');
  }
  return response;
}
