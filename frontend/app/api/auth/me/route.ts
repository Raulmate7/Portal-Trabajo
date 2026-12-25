import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import crypto from 'crypto';
import { z } from 'zod';
import pool from '@/lib/db';
import { hasAdminShortcutAccessAsync } from '@/lib/adminAuth';
import { readCookieWithLegacyFallback } from '@/lib/cookieNames';
import { getClientIp, userLoginLimiter } from '@/lib/rate-limit';
import {
  createAndPersistUserSession,
  getCurrentUser,
  getCurrentUserWithStatus,
  getUserSessionCookieName,
  getUserSessionCookieOptions,
  hashPassword,
  USER_SESSION_COOKIE_NAME,
  verifyPassword,
} from '@/lib/userAuth';
import { syncEmailNotificationPreference } from '@/lib/emailSync';
import { eraseGdprSubjectData } from '@/lib/gdprSubject';
import { MAGIC_SESSION_COOKIE } from '@/lib/magicSessionCookie';

export const dynamic = 'force-dynamic';

const techKeywordsPayloadSchema = z.object({
  keywords: z.array(z.string().trim().min(1).max(60)).max(50),
  operator: z.enum(['OR', 'AND']).optional(),
  customKeywords: z.array(z.string().trim().min(1).max(60)).max(30).optional(),
});

const patchMeSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  emailNotificationsEnabled: z.boolean().optional(),
  techKeywords: z.string().max(500).optional(),
  locationPref: z.string().max(100).optional(),
  frequency: z.enum(['daily', 'weekly', 'biweekly', 'monthly']).optional(),
  techKeywordsJson: z
    .string()
    .max(4000)
    .refine((val) => {
      try {
        const parsed = JSON.parse(val);
        return techKeywordsPayloadSchema.safeParse(parsed).success;
      } catch {
        return false;
      }
    }, { message: 'Formato inválido de techKeywordsJson.' })
    .nullable()
    .optional(),
  minSalaryPref: z.number().int().min(0).max(300000).nullable().optional(),
  currentPassword: z.string().min(1).max(128).optional(),
  newPassword: z
    .string()
    .min(8, 'La nueva contraseña debe tener al menos 8 caracteres.')
    .max(128)
    .refine((val) => /[a-zA-Z]/.test(val) && /\d/.test(val), {
      message: 'La nueva contraseña debe incluir al menos una letra y un número.',
    })
    .optional(),
});

export async function GET(request: NextRequest) {
  const { user, status } = await getCurrentUserWithStatus();
  const cookieStore = await cookies();
  const adminSessionToken = readCookieWithLegacyFallback((n) => cookieStore.get(n)?.value, 'admin_session');
  const trustedDeviceToken = readCookieWithLegacyFallback((n) => cookieStore.get(n)?.value, 'admin_trusted_device');

  const showAdminShortcut = await hasAdminShortcutAccessAsync({
    email: user?.email,
    role: user?.role,
    emailVerified: user?.emailVerified,
    adminSessionToken,
    trustedDeviceToken,
    userAgent: request.headers.get('user-agent'),
  });

  if (status === 'db_error') {
    return NextResponse.json(
      { authenticated: false, transientError: true, user: null, showAdminShortcut },
      { status: 503, headers: { 'Cache-Control': 'private, no-store' } }
    );
  }

  if (!user) {
    const strict = request.nextUrl.searchParams.get('strict') === '1';
    const rawUserCookie = readCookieWithLegacyFallback((n) => cookieStore.get(n)?.value, 'user_session');
    const res = NextResponse.json(
      { authenticated: false, user: null, showAdminShortcut },
      {
        status: strict ? 401 : 200,
        headers: { 'Cache-Control': 'private, no-store' },
      }
    );
    if (rawUserCookie && status === 'invalid_or_revoked') {
      const { name: _n, ...clearOpts } = getUserSessionCookieOptions(0);
      for (const name of new Set([getUserSessionCookieName(), USER_SESSION_COOKIE_NAME])) {
        res.cookies.set(name, '', clearOpts);
      }
    }
    return res;
  }

  const client = await pool.connect();
  try {
    let subscriberPrefs: any = null;
    try {
      const subRes = await client.query(
        `SELECT tech_keywords, location_pref, frequency, tech_keywords_json, referrals_count, is_premium, stripe_customer_id, min_salary_pref
         FROM subscribers
         WHERE email = $1
         LIMIT 1`,
        [user.email]
      );
      if (subRes.rows && subRes.rows.length > 0) {
        subscriberPrefs = subRes.rows[0];
      }
    } catch { }

    let savedJobsCount = 0;
    let savedJobIds: string[] = [];
    try {
      const savedRes = await client.query(
        `SELECT u.job_id
         FROM user_saved_jobs u
         INNER JOIN jobs j ON j.id = u.job_id
         WHERE u.user_id = $1
         ORDER BY u.saved_at DESC
         LIMIT 200`,
        [user.id]
      );
      savedJobIds = (savedRes.rows || []).map((r: any) => String(r.job_id));
      savedJobsCount = savedJobIds.length;
    } catch { }

    return NextResponse.json(
      {
        authenticated: true,
        showAdminShortcut,
        user: {
          uuid: user.uuid,
          email: user.email,
          fullName: user.fullName,
          role: user.role,
          emailVerified: user.emailVerified,
          emailNotificationsEnabled: user.emailNotificationsEnabled,
          emailConsentUpdatedAt: user.emailConsentUpdatedAt,
          isPremium: Boolean(subscriberPrefs?.is_premium),
          hasBillingPortal: Boolean(subscriberPrefs?.stripe_customer_id),
        },
        preferences: subscriberPrefs || {
          tech_keywords: '',
          location_pref: 'Remoto/España',
          frequency: 'weekly',
          tech_keywords_json: null,
          referrals_count: 0,
        },
        savedJobsCount,
        savedJobIds,
      },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  } finally {
    client.release();
  }
}

export async function PATCH(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ success: false, error: 'Sesión no válida o expirada.' }, { status: 401 });
  }

  const rawBody = await request.json().catch(() => ({}));
  const parsed = patchMeSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { success: false, error: parsed.error.issues[0]?.message || 'Datos inválidos.' },
      { status: 400 }
    );
  }

  const data = parsed.data;
  if (data.emailNotificationsEnabled === true && !user.emailVerified) {
    return NextResponse.json(
      {
        success: false,
        error: 'Debes verificar tu correo electrónico antes de activar las notificaciones por email.',
      },
      { status: 403 }
    );
  }
  const clientIp = getClientIp(request);
  const client = await pool.connect();

  try {
    let rotatedSessionToken: { token: string; maxAgeSeconds: number } | null = null;

    if (data.newPassword) {
      if (!data.currentPassword) {
        return NextResponse.json(
          { success: false, error: 'Debes indicar tu contraseña actual para cambiarla.' },
          { status: 400 }
        );
      }

      const pwdRateKey = `me_pwd:${user.id}:${clientIp}`;
      const pwdLimit = await userLoginLimiter.limitKeyAsync(pwdRateKey);
      if (!pwdLimit.success) {
        return NextResponse.json(
          { success: false, error: 'Demasiados intentos fallidos de contraseña. Espera 15 minutos.' },
          { status: 429 }
        );
      }

      const passRes = await client.query('SELECT password_hash, session_version FROM users WHERE id = $1 LIMIT 1', [
        user.id,
      ]);
      const currentHash = String(passRes.rows[0]?.password_hash || '');
      const valid = await verifyPassword(data.currentPassword, currentHash);
      if (!valid) {
        return NextResponse.json(
          { success: false, error: 'La contraseña actual no es correcta.' },
          { status: 403 }
        );
      }
      await userLoginLimiter.resetAsync(pwdRateKey);

      const newHash = await hashPassword(data.newPassword);
      const nextVersion = Number(passRes.rows[0]?.session_version || user.sessionVersion) + 1;
      await client.query(
        'UPDATE users SET password_hash = $1, session_version = $2 WHERE id = $3',
        [newHash, nextVersion, user.id]
      );
      await client.query('UPDATE user_sessions SET revoked = TRUE WHERE user_id = $1', [user.id]);

      // R3-M02-027: Preservar duración restante aproximada de la sesión actual al rotar contraseña
      const curSessRes = await client
        .query('SELECT expires_at FROM user_sessions WHERE jti = $1 LIMIT 1', [user.jti])
        .catch(() => ({ rows: [] as any[] }));
      const curExpMs = Number(curSessRes.rows?.[0]?.expires_at || 0);
      const keepRememberMe = curExpMs ? curExpMs - Date.now() > 24 * 60 * 60 * 1000 : true;

      const newSession = await createAndPersistUserSession({
        userId: user.id,
        sessionVersion: nextVersion,
        rememberMe: keepRememberMe,
        clientIp,
        userAgent: request.headers.get('user-agent'),
      });
      rotatedSessionToken = { token: newSession.token, maxAgeSeconds: newSession.maxAgeSeconds };
    }

    if (data.fullName !== undefined) {
      await client.query('UPDATE users SET full_name = $1 WHERE id = $2', [data.fullName, user.id]);
    }

    const nextEmailPref =
      data.emailNotificationsEnabled !== undefined
        ? data.emailNotificationsEnabled
        : user.emailNotificationsEnabled;

    if (data.emailNotificationsEnabled !== undefined) {
      await client.query(
        'UPDATE users SET email_notifications_enabled = $1, email_consent_updated_at = NOW() WHERE id = $2',
        [data.emailNotificationsEnabled, user.id]
      );
    }

    if (
      data.emailNotificationsEnabled !== undefined ||
      data.techKeywords !== undefined ||
      data.locationPref !== undefined ||
      data.frequency !== undefined ||
      data.techKeywordsJson !== undefined ||
      data.minSalaryPref !== undefined
    ) {
      await syncEmailNotificationPreference({
        client,
        userId: user.id,
        email: user.email,
        enabled: nextEmailPref,
        emailNotificationsChanged: data.emailNotificationsEnabled !== undefined,
        emailVerified: user.emailVerified,
        clientIp,
        action:
          data.emailNotificationsEnabled === true
            ? 'profile_opt_in_emails'
            : data.emailNotificationsEnabled === false
              ? 'profile_opt_out_emails'
              : 'profile_update_alert_preferences',
        techKeywords: data.techKeywords,
        locationPref: data.locationPref,
        frequency: data.frequency,
        techKeywordsJson: data.techKeywordsJson,
        minSalaryPref: data.minSalaryPref,
      });
    }

    const response = NextResponse.json({
      success: true,
      emailNotificationsEnabled: nextEmailPref,
      message: 'Preferencias actualizadas correctamente.',
    });

    if (rotatedSessionToken) {
      const { name, ...cookieOpts } = getUserSessionCookieOptions(rotatedSessionToken.maxAgeSeconds);
      response.cookies.set(name, rotatedSessionToken.token, cookieOpts);
    }

    return response;
  } catch (error) {
    console.error('Error en PATCH /api/auth/me:', error);
    return NextResponse.json(
      { success: false, error: 'Error al actualizar el perfil.' },
      { status: 500 }
    );
  } finally {
    client.release();
  }
}

export async function DELETE(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ success: false, error: 'No autorizado.' }, { status: 401 });
  }

  const rawBody = await request.json().catch(() => ({}));
  const currentPassword = typeof rawBody.currentPassword === 'string' ? rawBody.currentPassword : '';
  if (!currentPassword) {
    return NextResponse.json(
      { success: false, error: 'Confirma tu contraseña para eliminar tu cuenta.' },
      { status: 400 }
    );
  }

  const clientIp = getClientIp(request);
  const pwdRateKey = `me_pwd:${user.id}:${clientIp}`;
  const pwdLimit = await userLoginLimiter.limitKeyAsync(pwdRateKey);
  if (!pwdLimit.success) {
    return NextResponse.json(
      { success: false, error: 'Demasiados intentos fallidos de contraseña. Espera 15 minutos.' },
      { status: 429 }
    );
  }

  const client = await pool.connect();

  try {
    const passRes = await client.query('SELECT password_hash FROM users WHERE id = $1 LIMIT 1', [user.id]);
    const currentHash = String(passRes.rows[0]?.password_hash || '');
    const valid = await verifyPassword(currentPassword, currentHash);
    if (!valid) {
      return NextResponse.json(
        { success: false, error: 'La contraseña introducida no es correcta.' },
        { status: 403 }
      );
    }
    await userLoginLimiter.resetAsync(pwdRateKey);

    const { hashClientIp } = await import('@/lib/ipHash');
    const ipHash = hashClientIp(clientIp);

    await client.query('START TRANSACTION');
    await eraseGdprSubjectData(client, user.email, {
      ipHash,
      suppressionReason: 'account_deleted_gdpr',
      auditAction: 'account_deleted_gdpr',
    });
    await client.query('COMMIT');

    const response = NextResponse.json({
      success: true,
      message: 'Tu cuenta y datos personales han sido eliminados de forma permanente.',
    });
    const { name: _n, ...clearSessionOpts } = getUserSessionCookieOptions(0);
    for (const name of new Set([getUserSessionCookieName(), USER_SESSION_COOKIE_NAME])) {
      response.cookies.set(name, '', clearSessionOpts);
    }
    response.cookies.set('portal_streak_sig', '', clearSessionOpts);
    response.cookies.set('__Host-portal_streak_sig', '', clearSessionOpts);
    response.cookies.set('referrer_email', '', clearSessionOpts);
    // R3-M02-014: Limpiar también cookie de enlace mágico al eliminar la cuenta
    response.cookies.set(MAGIC_SESSION_COOKIE, '', clearSessionOpts);
    return response;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => { });
    console.error('Error en DELETE /api/auth/me:', error);
    return NextResponse.json(
      { success: false, error: 'Error interno al eliminar la cuenta.' },
      { status: 500 }
    );
  } finally {
    client.release();
  }
}
