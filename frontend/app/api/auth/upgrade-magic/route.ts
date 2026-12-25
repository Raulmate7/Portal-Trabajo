import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { z } from 'zod';
import pool from '@/lib/db';
import { getCurrentMagicSessionEmail, MAGIC_SESSION_COOKIE } from '@/lib/magicSessionCookie';
import { hashClientIp } from '@/lib/ipHash';
import {
  createAndPersistUserSession,
  ensureUserAuthTables,
  getUserSessionCookieOptions,
  hashPassword,
} from '@/lib/userAuth';
import { actionsRateLimiter, getClientIp, rateLimitResponse } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

const upgradeMagicSchema = z.object({
  fullName: z.string().trim().min(2, 'Introduce tu nombre (mínimo 2 caracteres).').max(120),
  password: z
    .string()
    .min(8, 'La contraseña debe tener al menos 8 caracteres.')
    .max(128)
    .refine((val) => /[a-zA-Z]/.test(val) && /\d/.test(val), {
      message: 'La contraseña debe incluir al menos una letra y un número.',
    }),
});

export async function POST(request: NextRequest) {
  const clientIp = getClientIp(request);
  const rl = await actionsRateLimiter.limitKeyAsync(`upgrade_magic:${clientIp}`);
  if (!rl.success) {
    return rateLimitResponse(rl);
  }

  const magicEmail = await getCurrentMagicSessionEmail();
  if (!magicEmail) {
    return NextResponse.json(
      { success: false, error: 'Tu sesión de enlace mágico ha caducado. Solicita un enlace nuevo.' },
      { status: 401 }
    );
  }

  const rawBody = await request.json().catch(() => ({}));
  const parsed = upgradeMagicSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { success: false, error: parsed.error.issues[0]?.message || 'Datos inválidos.' },
      { status: 400 }
    );
  }

  await ensureUserAuthTables();
  const client = await pool.connect();
  try {
    const existing = await client.query('SELECT id FROM users WHERE email = $1 LIMIT 1', [magicEmail]);
    if (existing.rows && existing.rows.length > 0) {
      return NextResponse.json(
        {
          success: false,
          error: 'Ya existe una cuenta registrada con este correo. Inicia sesión con tu contraseña.',
        },
        { status: 409 }
      );
    }

    const userUuid = crypto.randomUUID();
    const pwdHash = await hashPassword(parsed.data.password);

    await client.query('START TRANSACTION');
    // R3-M02-014: Verificar suscripción activa no suprimida antes de habilitar email_notifications_enabled
    const subRes = await client.query(
      'SELECT is_active, status FROM subscribers WHERE email = $1 LIMIT 1',
      [magicEmail]
    ).catch(() => ({ rows: [] as any[] }));
    const subRow = subRes.rows?.[0];
    const emailNotifActive = Boolean(subRow?.is_active) && (!subRow?.status || subRow.status !== 'erased');
    const consentIpHash = hashClientIp(clientIp);
    const emailHash = crypto.createHash('sha256').update(magicEmail).digest('hex');

    await client.query(
      `INSERT INTO users (
         uuid, email, password_hash, full_name, role, email_verified,
         email_notifications_enabled, email_consent_updated_at,
         privacy_policy_version, consent_ip_hash, session_version, last_login_at, is_active, created_at
       )
       VALUES ($1, $2, $3, $4, 'candidate', TRUE, $5, NOW(), 'v2026.11', $6, 1, NOW(), TRUE, NOW())`,
      [userUuid, magicEmail, pwdHash, parsed.data.fullName, emailNotifActive, consentIpHash]
    );

    const createdRes = await client.query('SELECT id FROM users WHERE uuid = $1 LIMIT 1', [userUuid]);
    const userId = Number(createdRes.rows?.[0]?.id || 0);
    if (!userId) {
      throw new Error('No se pudo recuperar el usuario recién creado.');
    }

    await client.query('UPDATE subscribers SET user_id = $1 WHERE email = $2', [userId, magicEmail]).catch(() => {});
    await client.query(
      `INSERT INTO consent_audit_log (email_hash, action, policy_version, marketing_accepted, ip_hash, created_at)
       VALUES ($1, 'upgrade_magic_account', 'v2026.11', $2, $3, NOW())`,
      [emailHash, emailNotifActive, consentIpHash]
    ).catch(() => {});

    // Crear sesión antes de COMMIT para evitar estado inconsistente 500 -> 409
    const session = await createAndPersistUserSession({
      userId,
      sessionVersion: 1,
      rememberMe: true,
      clientIp,
      userAgent: request.headers.get('user-agent'),
    });

    await client.query('COMMIT');

    const response = NextResponse.json({
      success: true,
      message: 'Cuenta creada y vinculada correctamente.',
    });
    const { name, ...cookieOpts } = getUserSessionCookieOptions(session.maxAgeSeconds);
    response.cookies.set(name, session.token, cookieOpts);
    response.cookies.set(MAGIC_SESSION_COOKIE, '', {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: 0,
    });
    return response;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('Error en POST /api/auth/upgrade-magic:', error);
    return NextResponse.json(
      { success: false, error: 'Error al crear la cuenta desde enlace mágico.' },
      { status: 500 }
    );
  } finally {
    client.release();
  }
}
