import { resolveDomainSecret } from '@/lib/secrets';
import crypto from 'crypto';
import { cookies } from 'next/headers';
import pool from '@/lib/db';
import { getSensitiveCookieName, readCookieWithLegacyFallback } from '@/lib/cookieNames';

export const USER_SESSION_COOKIE_NAME = 'user_session';
export function getUserSessionCookieName(): string {
  return getSensitiveCookieName('user_session');
}
const SHORT_SESSION_MS = 24 * 60 * 60 * 1000; // 24 horas
const LONG_SESSION_MS = 30 * 24 * 60 * 60 * 1000; // 30 días

/**
 * Garantiza de forma automática e idempotente que las tablas de usuario existan en MySQL
 * (compatible con db_proxy.php gracias a CREATE TABLE IF NOT EXISTS).
 */
export async function ensureUserAuthTables(): Promise<void> {
  // CAND-041: El esquema de auth vive exclusivamente en backend/consolidate_production_schema.py
  return;
}

export interface AuthenticatedUser {
  id: number;
  uuid: string;
  email: string;
  fullName: string | null;
  role: 'candidate' | 'company' | 'recruiter';
  emailVerified: boolean;
  emailNotificationsEnabled: boolean;
  emailConsentUpdatedAt: string | null;
  sessionVersion: number;
  jti: string;
}

function getUserSessionSecret(): string {
  const isProd = process.env.NODE_ENV === 'production';
  const secret =
    process.env.USER_SESSION_SECRET ||
    (isProd ? undefined : process.env.APP_SECRET);
  const minLen = isProd ? 32 : 16;

  if (!secret || secret.trim().length < minLen) {
    throw new Error(
      'Configuración de seguridad de sesiones de usuario incompleta (se requiere USER_SESSION_SECRET válido).'
    );
  }
  return secret.trim();
}

/**
 * Genera un hash seguro de contraseña usando Node crypto.scrypt con salt aleatorio de 16 bytes.
 * Formato almacenado: scrypt:{saltHex}:{derivedKeyHex}
 */
export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  const derivedKey = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 }, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });
  return `scrypt:${salt}:${derivedKey.toString('hex')}`;
}

/**
 * Verifica una contraseña en texto plano contra su hash almacenado en tiempo constante.
 */
export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  if (!password || !storedHash || !storedHash.startsWith('scrypt:')) {
    return false;
  }
  const parts = storedHash.split(':');
  if (parts.length !== 3) return false;
  const [, salt, hashHex] = parts;
  if (!salt || !hashHex) return false;

  try {
    const expectedBuf = Buffer.from(hashHex, 'hex');
    const derivedKey = await new Promise<Buffer>((resolve, reject) => {
      crypto.scrypt(password, salt, expectedBuf.length, { N: 16384, r: 8, p: 1 }, (err, key) => {
        if (err) reject(err);
        else resolve(key);
      });
    });
    if (derivedKey.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(derivedKey, expectedBuf);
  } catch {
    return false;
  }
}

export interface ParsedUserToken {
  userId: number;
  issuedAt: number;
  expiresAt: number;
  sessionVersion: number;
  jti: string;
}

/**
 * Genera un token HMAC-SHA256 para la cookie HttpOnly de usuario.
 * Formato: {userId}.{issuedAt}.{expiresAt}.{sessionVersion}.{jti}.{hmac}
 */
export function createUserSessionToken(
  userId: number,
  sessionVersion: number = 1,
  rememberMe: boolean = true
): { token: string; jti: string; expiresAt: number; maxAgeSeconds: number } {
  const secret = getUserSessionSecret();
  const issuedAt = Date.now();
  const durationMs = rememberMe ? LONG_SESSION_MS : SHORT_SESSION_MS;
  const expiresAt = issuedAt + durationMs;
  const jti = crypto.randomBytes(16).toString('hex');
  const payload = `user_session:${userId}:${issuedAt}:${expiresAt}:${sessionVersion}:${jti}`;
  const signature = crypto.createHmac('sha256', secret).update(payload).digest('hex');

  return {
    token: `${userId}.${issuedAt}.${expiresAt}.${sessionVersion}.${jti}.${signature}`,
    jti,
    expiresAt,
    maxAgeSeconds: Math.floor(durationMs / 1000),
  };
}

/**
 * Verifica criptográficamente la firma HMAC y la expiración de un token de sesión de usuario.
 */
export function verifyUserSessionToken(token: string | undefined | null): ParsedUserToken | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 6) return null;

  const [userIdStr, issuedAtStr, expiresAtStr, versionStr, jti, sigHex] = parts;
  const userId = parseInt(userIdStr, 10);
  const issuedAt = parseInt(issuedAtStr, 10);
  const expiresAt = parseInt(expiresAtStr, 10);
  const sessionVersion = parseInt(versionStr, 10);

  if (
    isNaN(userId) ||
    userId <= 0 ||
    isNaN(issuedAt) ||
    isNaN(expiresAt) ||
    isNaN(sessionVersion) ||
    !jti ||
    !sigHex
  ) {
    return null;
  }

  const now = Date.now();
  if (now > expiresAt || issuedAt > now + 60000) {
    return null;
  }

  let secret: string;
  try {
    secret = getUserSessionSecret();
  } catch {
    return null;
  }

  const payload = `user_session:${userId}:${issuedAt}:${expiresAt}:${sessionVersion}:${jti}`;
  const expectedSig = crypto.createHmac('sha256', secret).update(payload).digest('hex');

  if (sigHex.length !== expectedSig.length) return null;
  try {
    const valid = crypto.timingSafeEqual(Buffer.from(sigHex, 'utf8'), Buffer.from(expectedSig, 'utf8'));
    if (!valid) return null;
  } catch {
    return null;
  }

  return { userId, issuedAt, expiresAt, sessionVersion, jti };
}

export function getUserSessionCookieOptions(maxAgeSeconds: number) {
  return {
    name: getUserSessionCookieName(),
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/',
    maxAge: maxAgeSeconds,
  };
}

/**
 * Crea la sesión en la tabla user_sessions y devuelve el token listo para guardar en cookie.
 */
export async function createAndPersistUserSession(params: {
  userId: number;
  sessionVersion: number;
  rememberMe?: boolean;
  clientIp?: string;
  userAgent?: string | null;
}): Promise<{ token: string; jti: string; expiresAt: number; maxAgeSeconds: number }> {
  const { token, jti, expiresAt, maxAgeSeconds } = createUserSessionToken(
    params.userId,
    params.sessionVersion,
    params.rememberMe ?? true
  );

  const ipSalt = resolveDomainSecret('user_session_ip', ['IP_HASH_SECRET', 'APP_SECRET']);
  const ipHash = params.clientIp
    ? crypto.createHash('sha256').update(`${params.clientIp}:${ipSalt}`).digest('hex')
    : null;
  const ua = (params.userAgent || '').slice(0, 250) || null;

  // R3-M02-027: Límite máximo de 15 sesiones activas simultáneas por usuario (revocar las más antiguas)
  try {
    const activeRes = await pool.query(
      `SELECT jti FROM user_sessions
       WHERE user_id = $1 AND revoked = FALSE AND expires_at > $2
       ORDER BY created_at DESC
       LIMIT 100`,
      [params.userId, Date.now()]
    );
    const activeRows = activeRes.rows || [];
    if (activeRows.length >= 15) {
      const toRevoke = activeRows
        .slice(14)
        .map((r: { jti?: unknown }) => String(r.jti))
        .filter(Boolean);
      if (toRevoke.length > 0) {
        const ph = toRevoke.map((_: string, i: number) => `$${i + 1}`).join(',');
        // sql-safe: ph contiene únicamente placeholders $1..$n generados y valores en toRevoke
        await pool.query(`UPDATE user_sessions SET revoked = TRUE WHERE jti IN (${ph})`, toRevoke);
      }
    }
  } catch {}

  // SEC-2026-020: Fail-closed — si falla la persistencia en BD no se emite sesión fantasma
  try {
    await pool.query(
      `INSERT INTO user_sessions (jti, user_id, ip_hash, user_agent, expires_at, revoked, created_at, last_active_at)
       VALUES ($1, $2, $3, $4, $5, FALSE, NOW(), NOW())`,
      [jti, params.userId, ipHash, ua, expiresAt]
    );
  } catch (err: any) {
    if (err?.code === 'ER_BAD_FIELD_ERROR' || Number(err?.errno || 0) === 1054) {
      await pool.query(
        `INSERT INTO user_sessions (jti, user_id, ip_hash, user_agent, expires_at, revoked, created_at)
         VALUES ($1, $2, $3, $4, $5, FALSE, NOW())`,
        [jti, params.userId, ipHash, ua, expiresAt]
      );
    } else {
      throw err;
    }
  }

  // CAND-041: Limpieza probabilística de sesiones caducadas o revocadas antiguas
  if (Math.random() < 0.05) {
    pool
      .query('DELETE FROM user_sessions WHERE expires_at < $1 LIMIT 250', [Date.now()])
      .catch(() => {});
  }

  return { token, jti, expiresAt, maxAgeSeconds };
}

/**
 * Revoca una sesión específica en base de datos por token o JTI.
 */
export async function revokeUserSession(token: string | undefined | null): Promise<void> {
  const parsed = verifyUserSessionToken(token);
  if (!parsed) return;
  try {
    await pool.query('UPDATE user_sessions SET revoked = TRUE WHERE jti = $1', [parsed.jti]);
  } catch {}
}

export type UserAuthStatus = 'authenticated' | 'unauthenticated' | 'invalid_or_revoked' | 'db_error';

export interface CurrentUserResult {
  user: AuthenticatedUser | null;
  status: UserAuthStatus;
}

/**
 * Lee la cookie user_session del contexto actual (Server Components / Route Handlers)
 * distinguiendo entre cookie ausente/inválida/revocada y error transitorio de MySQL (M02-017).
 */
export async function getCurrentUserWithStatus(): Promise<CurrentUserResult> {
  try {
    const cookieStore = await cookies();
    const token = readCookieWithLegacyFallback((n) => cookieStore.get(n)?.value, 'user_session');
    if (!token) {
      return { user: null, status: 'unauthenticated' };
    }
    const parsed = verifyUserSessionToken(token);
    if (!parsed) {
      return { user: null, status: 'invalid_or_revoked' };
    }

    await ensureUserAuthTables();

    // SEC-2026-020: INNER JOIN estricto exige registro vivo no revocado ni expirado en user_sessions
    const res = await pool.query(
      `SELECT u.id, u.uuid, u.email, u.full_name, u.role, u.email_verified,
              u.email_notifications_enabled, u.email_consent_updated_at,
              u.session_version, u.is_active,
              s.revoked AS session_revoked, s.expires_at AS session_expires_at
       FROM users u
       INNER JOIN user_sessions s ON s.jti = $1 AND s.user_id = u.id
       WHERE u.id = $2
         AND s.revoked = FALSE
         AND s.expires_at > $3
       LIMIT 1`,
      [parsed.jti, parsed.userId, Date.now()]
    );

    if (!res.rows || res.rows.length === 0) {
      return { user: null, status: 'invalid_or_revoked' };
    }
    const row = res.rows[0];

    if (!row.is_active) return { user: null, status: 'invalid_or_revoked' };
    if (Number(row.session_version) !== parsed.sessionVersion) return { user: null, status: 'invalid_or_revoked' };
    if (row.session_revoked === true || row.session_revoked === 1) return { user: null, status: 'invalid_or_revoked' };
    if (row.session_expires_at && Number(row.session_expires_at) < Date.now()) {
      return { user: null, status: 'invalid_or_revoked' };
    }

    // R3-M02-027: Actualizar last_active_at de forma muestreada/ligera
    if (Math.random() < 0.25) {
      pool.query('UPDATE user_sessions SET last_active_at = NOW() WHERE jti = $1', [parsed.jti]).catch(() => {});
    }

    return {
      status: 'authenticated',
      user: {
        id: Number(row.id),
        uuid: String(row.uuid),
        email: String(row.email),
        fullName: row.full_name ? String(row.full_name) : null,
        role: (row.role || 'candidate') as 'candidate' | 'company' | 'recruiter',
        emailVerified: Boolean(row.email_verified),
        emailNotificationsEnabled: Boolean(row.email_notifications_enabled),
        emailConsentUpdatedAt: row.email_consent_updated_at
          ? new Date(row.email_consent_updated_at).toISOString()
          : null,
        sessionVersion: Number(row.session_version),
        jti: parsed.jti,
      },
    };
  } catch (err) {
    console.error('Error consultando sesión de usuario en MySQL:', err);
    return { user: null, status: 'db_error' };
  }
}

export async function getCurrentUser(): Promise<AuthenticatedUser | null> {
  const result = await getCurrentUserWithStatus();
  return result.user;
}
