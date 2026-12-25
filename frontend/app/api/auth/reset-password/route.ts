import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { z } from 'zod';
import pool from '@/lib/db';
import { ensureUserAuthTables, hashPassword } from '@/lib/userAuth';
import { passwordResetLimiter, userLoginLimiter, getClientIp } from '@/lib/rate-limit';
import { syncEmailNotificationPreference } from '@/lib/emailSync';

export const dynamic = 'force-dynamic';

const resetSchema = z.object({
  token: z.string().trim().min(32).max(128),
  newPassword: z
    .string()
    .min(8, 'La contraseña debe tener al menos 8 caracteres.')
    .max(128)
    .refine((val) => /[a-zA-Z]/.test(val) && /\d/.test(val), {
      message: 'La contraseña debe incluir al menos una letra y un número.',
    }),
});

export async function POST(request: NextRequest) {
  try {
    // CAND-027: Validar esquema antes de consumir cuota de rate-limit
    const rawBody = await request.json().catch(() => ({}));
    const parsed = resetSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Datos inválidos.' },
        { status: 400 }
      );
    }

    const clientIp = getClientIp(request);
    const ipLimit = await passwordResetLimiter.limitKeyAsync(`reset_confirm:ip:${clientIp}`);
    if (!ipLimit.success) {
      return NextResponse.json(
        { success: false, error: 'Demasiados intentos. Espera unos minutos antes de volver a intentarlo.' },
        { status: 429 }
      );
    }

    await ensureUserAuthTables();

    const tokenHash = crypto.createHash('sha256').update(parsed.data.token).digest('hex');
    const client = await pool.connect();

    try {
      // SEC-2026-025: Consumo atómico en transacción única evitando race condition check-then-act
      const newHash = await hashPassword(parsed.data.newPassword);
      await client.query('START TRANSACTION');

      const claimRes = await client.query(
        `UPDATE user_password_resets
         SET used_at = NOW()
         WHERE token_hash = $1 AND used_at IS NULL AND expires_at >= $2`,
        [tokenHash, Date.now()]
      );

      if (!claimRes.rowCount || claimRes.rowCount !== 1) {
        await client.query('ROLLBACK').catch(() => {});
        return NextResponse.json(
          { success: false, error: 'El enlace de recuperación no es válido, ha caducado o ya fue utilizado.' },
          { status: 400 }
        );
      }

      const rowRes = await client.query(
        'SELECT user_id FROM user_password_resets WHERE token_hash = $1 LIMIT 1',
        [tokenHash]
      );
      const userId = Number(rowRes.rows?.[0]?.user_id || 0);
      if (!userId) {
        await client.query('ROLLBACK').catch(() => {});
        return NextResponse.json(
          { success: false, error: 'El enlace de recuperación no es válido.' },
          { status: 400 }
        );
      }

      await client.query(
        'UPDATE users SET password_hash = $1, email_verified = TRUE, session_version = session_version + 1 WHERE id = $2',
        [newHash, userId]
      );
      await client.query('UPDATE user_sessions SET revoked = TRUE WHERE user_id = $1', [userId]);
      const emailRes = await client.query(
        'SELECT email, pending_prefs_json FROM users WHERE id = $1 LIMIT 1',
        [userId]
      );
      const cleanEmail = String(emailRes.rows?.[0]?.email || '').trim().toLowerCase();

      // R3-M02-012: Activar suscripciones pending_verification o aplicar pending_prefs_json tras verificar propiedad por reset
      if (cleanEmail) {
        let pendingPrefs: any = null;
        try {
          if (emailRes.rows?.[0]?.pending_prefs_json) {
            pendingPrefs = JSON.parse(String(emailRes.rows[0].pending_prefs_json));
          }
        } catch {}

        const subRes = await client.query(
          'SELECT status, tech_keywords, tech_keywords_json, location_pref, frequency, min_salary_pref FROM subscribers WHERE email = $1 LIMIT 1',
          [cleanEmail]
        ).catch(() => ({ rows: [] as any[] }));
        const subRow = subRes.rows?.[0];
        if (subRow?.status === 'pending_verification' || pendingPrefs?.wantsEmails) {
          await client.query('UPDATE users SET email_notifications_enabled = TRUE, pending_prefs_json = NULL WHERE id = $1', [userId]);
          await syncEmailNotificationPreference({
            client,
            userId,
            email: cleanEmail,
            enabled: true,
            emailNotificationsChanged: true,
            emailVerified: true,
            clientIp,
            action: 'profile_email_verified',
            techKeywords: pendingPrefs?.techKeywords || subRow?.tech_keywords || undefined,
            locationPref: pendingPrefs?.locationPref || subRow?.location_pref || undefined,
            frequency: pendingPrefs?.frequency || subRow?.frequency || undefined,
            techKeywordsJson: pendingPrefs?.techKeywordsJson || subRow?.tech_keywords_json || undefined,
            minSalaryPref:
              pendingPrefs?.minSalaryPref !== undefined
                ? pendingPrefs.minSalaryPref
                : subRow?.min_salary_pref,
          });
        }
      }

      await client.query('COMMIT');
      if (cleanEmail) {
        const emailHash = crypto.createHash('sha256').update(cleanEmail).digest('hex');
        await userLoginLimiter.resetAsync(`ip_email_${clientIp}_${emailHash}`).catch(() => {});
        await userLoginLimiter.resetAsync(`email_${emailHash}`).catch(() => {});
      }

      return NextResponse.json({
        success: true,
        message: 'Tu contraseña se ha actualizado correctamente. Ya puedes iniciar sesión.',
      });
    } catch (txErr) {
      await client.query('ROLLBACK').catch(() => {});
      throw txErr;
    } finally {
      client.release();
    }
  } catch (error) {
    console.error('Error en /api/auth/reset-password:', error);
    return NextResponse.json(
      { success: false, error: 'Error interno al restablecer la contraseña.' },
      { status: 500 }
    );
  }
}
