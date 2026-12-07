import crypto from 'crypto';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import pool from './db';
import {
  createTrustedDeviceToken,
  parseTrustedDeviceToken,
  verifyTrustedDeviceToken,
} from './admin2fa';
import { getAdminPasswordEpochMaterial } from './adminPassword';
import {
  createAdminSessionTokenPayload,
  getAdminSessionSecretOrThrow,
  isUserAdminAccountPure,
  verifyStrictAdminSessionToken,
} from './adminTokenPure';
import { readCookieWithLegacyFallback } from './cookieNames';

// Registro en memoria de sesiones revocadas (token o JTI -> timestamp de expiración)
const revokedSessions = new Map<string, number>();
let globalRevokeBefore: number = 0;
let currentSessionVersion: number = 1;

function getSessionSecret(): string {
  return getAdminSessionSecretOrThrow();
}

function cleanupRevoked() {
  const now = Date.now();
  for (const [key, expiry] of revokedSessions.entries()) {
    if (expiry < now) {
      revokedSessions.delete(key);
    }
  }
}

// ADM-012: Tablas creadas por backend/consolidate_production_schema.py; sin DDL en caliente en runtime web.
async function loadSecurityState(): Promise<{ version: number; revokeBefore: number }> {
  try {
    const res = await pool.query(
      'SELECT session_version, global_revoke_before FROM admin_security_state WHERE id = 1 LIMIT 1'
    );
    if (res.rows && res.rows.length > 0) {
      const ver = Number(res.rows[0].session_version) || 1;
      const rev = Number(res.rows[0].global_revoke_before) || 0;
      currentSessionVersion = Math.max(currentSessionVersion, ver);
      globalRevokeBefore = Math.max(globalRevokeBefore, rev);
    }
  } catch {
    // Usar estado en memoria si la BD no responde
  }
  return { version: currentSessionVersion, revokeBefore: globalRevokeBefore };
}

/**
 * Genera un token de sesión seguro con versión revocable y JTI.
 * Formato: {timestamp}.{version}.{jti}.{signature}
 */
export function createAdminSessionToken(version: number = currentSessionVersion): string {
  return createAdminSessionTokenPayload(version);
}

export async function createAdminSessionTokenAsync(): Promise<string> {
  const state = await loadSecurityState();
  return createAdminSessionToken(state.version);
}

/**
 * Revoca un token de sesión específico en memoria y en base de datos.
 */
export function revokeAdminSession(token: string | undefined | null): void {
  if (!token || typeof token !== 'string') return;
  try {
    const parts = token.split('.');
    const timestamp = parseInt(parts[0], 10);
    const ttl = (isNaN(timestamp) ? Date.now() : timestamp) + (8 * 60 * 60 * 1000);

    revokedSessions.set(token, ttl);
    if (parts.length === 4) {
      revokedSessions.set(parts[2], ttl);
    }

    if (revokedSessions.size > 1000) {
      cleanupRevoked();
    }
  } catch {
    // ignore
  }
}

export async function revokeAdminSessionAsync(token: string | undefined | null): Promise<void> {
  revokeAdminSession(token);
  if (!token || typeof token !== 'string') return;
  const parts = token.split('.');
  const jti = parts.length === 4 ? parts[2] : null;
  if (!jti) return;
  const timestamp = parseInt(parts[0], 10);
  const expiresAt = (isNaN(timestamp) ? Date.now() : timestamp) + (8 * 60 * 60 * 1000);

  try {
    await pool.query(
      'INSERT IGNORE INTO revoked_admin_sessions (jti, expires_at) VALUES ($1, $2)',
      [jti.slice(0, 64), expiresAt]
    );
  } catch {
    // ignore
  }
}

/**
 * Revoca globalmente todas las sesiones activas incrementando session_version y global_revoke_before.
 */
export function revokeAllAdminSessions(): void {
  globalRevokeBefore = Date.now();
  currentSessionVersion += 1;
}

export async function revokeAllAdminSessionsAsync(): Promise<void> {
  revokeAllAdminSessions();
  try {
    await pool.query(
      'UPDATE admin_security_state SET session_version = session_version + 1, global_revoke_before = $1 WHERE id = 1',
      [globalRevokeBefore]
    );
    await pool.query('UPDATE admin_trusted_devices SET revoked = TRUE WHERE revoked = FALSE');
  } catch {
    // ignore
  }
}

/**
 * Registra eventos de autenticación administrativa en admin_audit_logs (SEC-021).
 */
export async function recordAdminAuditLog(params: {
  eventType: string;
  clientIp: string;
  userAgent?: string | null;
  success: boolean;
  details?: string;
}): Promise<void> {
  const salt = getSessionSecret();
  const ipHash = crypto.createHash('sha256').update(`${params.clientIp}:${salt}`).digest('hex');
  const ua = (params.userAgent || '').slice(0, 250);
  const details = (params.details || '').slice(0, 250);
  try {
    await pool.query(
      `INSERT INTO admin_audit_logs (event_type, ip_hash, user_agent, success, details)
       VALUES ($1, $2, $3, $4, $5)`,
      [params.eventType.slice(0, 64), ipHash, ua, params.success, details]
    );
  } catch {
    // No bloquear el flujo de auth si falla el log secundario
  }
}

/**
 * Valida criptográficamente el token de sesión en memoria (estrictamente 4 partes, SEC-021).
 */
export function verifyAdminSessionToken(token: string | undefined | null): boolean {
  return verifyStrictAdminSessionToken(token, {
    minVersion: currentSessionVersion,
    revokeBeforeMs: globalRevokeBefore,
    isRevoked: (tok, jti) => revokedSessions.has(tok) || revokedSessions.has(jti),
  });
}

/**
 * Valida sesión administrativa contrastando además versión global y revocación persistente en BD (SEC-021).
 */
export async function verifyAdminSessionTokenAsync(token: string | undefined | null): Promise<boolean> {
  await loadSecurityState();
  if (!verifyAdminSessionToken(token)) return false;
  if (!token) return false;

  const parts = token.split('.');
  const jti = parts.length === 4 ? parts[2] : null;
  if (!jti) return false;
  try {
    const res = await pool.query(
      'SELECT 1 FROM revoked_admin_sessions WHERE jti = $1 LIMIT 1',
      [jti]
    );
    if (res.rows && res.rows.length > 0) {
      return false;
    }
  } catch {
    // Si falla consulta secundaria tras validar firma, se mantiene el chequeo en memoria
  }
  return true;
}

export async function requireAdminSession(): Promise<NextResponse | null> {
  const cookieStore = await cookies();
  const token = readCookieWithLegacyFallback((n) => cookieStore.get(n)?.value, 'admin_session');
  const ok = await verifyAdminSessionTokenAsync(token);
  if (!ok) {
    return NextResponse.json({ success: false, error: 'No autorizado' }, { status: 401 });
  }
  return null;
}

export async function createAdminTrustedDeviceTokenAsync(userAgent?: string | null): Promise<string> {
  const state = await loadSecurityState();
  const secretKey = getSessionSecret();
  const adminPassword = getAdminPasswordEpochMaterial() || secretKey;
  const token = createTrustedDeviceToken({
    secretKey,
    adminPassword,
    version: state.version,
  });
  const parsed = parseTrustedDeviceToken(token);
  if (parsed) {
    const uaHash = userAgent
      ? crypto.createHash('sha256').update(`${userAgent.slice(0, 200)}:${secretKey}`).digest('hex')
      : null;
    const expiresAt = parsed.issuedAt + 30 * 24 * 60 * 60 * 1000;
    await pool
      .query(
        `INSERT INTO admin_trusted_devices (device_id, user_agent_hash, issued_at, expires_at, revoked, last_used_at)
         VALUES ($1, $2, $3, $4, FALSE, NOW())`,
        [parsed.deviceId, uaHash, parsed.issuedAt, expiresAt]
      )
      .catch(() => {});
  }
  return token;
}

export async function revokeAdminTrustedDeviceAsync(token: string | undefined | null): Promise<void> {
  const parsed = parseTrustedDeviceToken(token);
  if (!parsed) return;
  try {
    await pool.query('UPDATE admin_trusted_devices SET revoked = TRUE WHERE device_id = $1', [
      parsed.deviceId,
    ]);
  } catch {}
}

export async function verifyAdminTrustedDeviceTokenAsync(
  token: string | undefined | null,
  userAgent?: string | null
): Promise<boolean> {
  if (!token) return false;
  try {
    const state = await loadSecurityState();
    const secretKey = getSessionSecret();
    const adminPassword = getAdminPasswordEpochMaterial() || secretKey;
    const sigOk = verifyTrustedDeviceToken({
      token,
      secretKey,
      adminPassword,
      minVersion: state.version,
      revokeBeforeMs: state.revokeBefore,
    });
    if (!sigOk) return false;

    const parsed = parseTrustedDeviceToken(token);
    if (!parsed) return false;
    const res = await pool.query(
      'SELECT revoked, expires_at, user_agent_hash FROM admin_trusted_devices WHERE device_id = $1 LIMIT 1',
      [parsed.deviceId]
    );
    if (!res.rows || res.rows.length === 0) {
      return false;
    }
    const row = res.rows[0];
    if (row.revoked === true || row.revoked === 1 || Number(row.expires_at) < Date.now()) {
      return false;
    }

    // ADM-014: Verificar huella de User-Agent almacenada en tiempo constante
    const storedUaHash = typeof row.user_agent_hash === 'string' ? row.user_agent_hash.trim() : '';
    if (storedUaHash) {
      if (!userAgent) return false;
      const expectedUaHash = crypto
        .createHash('sha256')
        .update(`${userAgent.slice(0, 200)}:${secretKey}`)
        .digest('hex');
      const a = Buffer.from(storedUaHash, 'utf8');
      const b = Buffer.from(expectedUaHash, 'utf8');
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        return false;
      }
    }

    await pool
      .query('UPDATE admin_trusted_devices SET last_used_at = NOW() WHERE device_id = $1', [
        parsed.deviceId,
      ])
      .catch(() => {});
    return true;
  } catch {
    return false;
  }
}

export function isUserAdminAccount(
  email: string | null | undefined,
  role?: string | null,
  emailVerified: boolean = false
): boolean {
  return isUserAdminAccountPure(email, role, emailVerified);
}

/**
 * Determina exclusivamente en servidor si el navegador actual pertenece al administrador
 * (por sesión de cuenta ADMIN_EMAIL verificada/admin, cookie admin_session o dispositivo confiable 30d).
 */
export async function hasAdminShortcutAccessAsync(params: {
  email?: string | null;
  role?: string | null;
  emailVerified?: boolean;
  adminSessionToken?: string | null;
  trustedDeviceToken?: string | null;
  userAgent?: string | null;
}): Promise<boolean> {
  if (isUserAdminAccount(params.email, params.role, Boolean(params.emailVerified))) {
    return true;
  }
  if (params.adminSessionToken && (await verifyAdminSessionTokenAsync(params.adminSessionToken))) {
    return true;
  }
  if (
    params.trustedDeviceToken &&
    (await verifyAdminTrustedDeviceTokenAsync(params.trustedDeviceToken, params.userAgent))
  ) {
    return true;
  }
  return false;
}
