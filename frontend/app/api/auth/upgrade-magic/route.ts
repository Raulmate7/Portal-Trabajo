import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { z } from 'zod';
import pool from '@/lib/db';
import { getCurrentMagicSessionEmail, MAGIC_SESSION_COOKIE } from '@/lib/magicSessionCookie';
import {
  createAndPersistUserSession,
  ensureUserAuthTables,
  getUserSessionCookieName,
  getUserSessionCookieOptions,
  hashPassword,
  USER_SESSION_COOKIE_NAME,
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
    await client.query(
      `INSERT INTO users (
         uuid, email, password_hash, full_name, role, email_verified,
         email_notifications_enabled, email_consent_updated_at, session_version, is_active, created_at
       )
       VALUES ($1, $2, $3, $4, 'candidate', TRUE, TRUE, NOW(), 1, TRUE, NOW())`,
      [userUuid, magicEmail, pwdHash, parsed.data.fullName]
    );

    const createdRes = await client.query('SELECT id FROM users WHERE uuid = $1 LIMIT 1', [userUuid]);
    const userId = Number(createdRes.rows?.[0]?.id || 0);
    if (!userId) {
      throw new Error('No se pudo recuperar el usuario recién creado.');
    }

    await client.query('UPDATE subscribers SET user_id = $1 WHERE email = $2', [userId, magicEmail]).catch(() => {});
    await client.query('COMMIT');

    const session = await createAndPersistUserSession({
      userId,
      sessionVersion: 1,
      rememberMe: true,
      clientIp,
      userAgent: request.headers.get('user-agent'),
    });

    const response = NextResponse.json({
      success: true,
      message: 'Cuenta creada y vinculada correctamente.',
    });
    const { name, ...cookieOpts } = getUserSessionCookieOptions(session.maxAgeSeconds);
    for (const cName of new Set([getUserSessionCookieName(), USER_SESSION_COOKIE_NAME])) {
      if (cName === name) {
        response.cookies.set(cName, session.token, cookieOpts);
      }
    }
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
