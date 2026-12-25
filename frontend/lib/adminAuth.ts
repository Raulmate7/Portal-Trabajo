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
import { cacheGetJson, cacheSetJson, execLocalRedisCommands } from './redis';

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

// ADM-012 / M10-003: Tablas creadas por consolidate_production_schema.py; estado cacheado en Redis 60s.
const REDIS_SEC_STATE_KEY = 'admin:sec_state';

async function loadSecurityState(): Promise<{ version: number; revokeBefore: number }> {
  try {
    const cached = await cacheGetJson<{ version: number; revokeBefore: number }>(REDIS_SEC_STATE_KEY);
    if (cached && typeof cached.version === 'number') {
      currentSessionVersion = Math.max(currentSessionVersion, cached.version);
      globalRevokeBefore = Math.max(globalRevokeBefore, Number(cached.revokeBefore) || 0);
      return { version: currentSessionVersion, revokeBefore: globalRevokeBefore };
    }
    const res = await pool.query(
      'SELECT session_version, global_revoke_before FROM admin_security_state WHERE id = 1 LIMIT 1'
    );
    if (res.rows && res.rows.length > 0) {
      const ver = Number(res.rows[0].session_version) || 1;
      const rev = Number(res.rows[0].global_revoke_before) || 0;
      currentSessionVersion = Math.max(currentSessionVersion, ver);
      globalRevokeBefore = Math.max(globalRevokeBefore, rev);
      await cacheSetJson(REDIS_SEC_STATE_KEY, { version: ver, revokeBefore: rev }, 60);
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
    await cacheSetJson(`admin:revoked_jti:${jti.slice(0, 64)}`, true, 8 * 60 * 60);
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
    const redisUrl = (process.env.REDIS_URL || '').trim();
    if (redisUrl) {
      await execLocalRedisCommands(redisUrl, [['DEL', REDIS_SEC_STATE_KEY]]).catch(() => {});
    }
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
    const revCached = await cacheGetJson<boolean>(`admin:revoked_jti:${jti.slice(0, 64)}`);
    if (revCached === true) {
      return false;
    }
    const res = await pool.query(
      'SELECT 1 FROM revoked_admin_sessions WHERE jti = $1 LIMIT 1',
      [jti]
    );
    if (res.rows && res.rows.length > 0) {
      await cacheSetJson(`admin:revoked_jti:${jti.slice(0, 64)}`, true, 8 * 60 * 60);
      return false;
    }
  } catch (err: any) {
    // R3-M10-011: Fail-closed en producción cuando falla la comprobación de revocación en MySQL
    if (process.env.NODE_ENV === 'production') {
      console.warn('[adminAuth] Fallo verificando revocación de sesión en MySQL (fail-closed):', err?.code || err?.name || 'db_error');
      return false;
    }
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
    const redisUrl = (process.env.REDIS_URL || '').trim();
    if (redisUrl) {
      await execLocalRedisCommands(redisUrl, [['DEL', `admin:trusted:${parsed.deviceId}`]]).catch(() => {});
    }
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

    const cacheKey = `admin:trusted:${parsed.deviceId}`;
    let row = await cacheGetJson<{ revoked: boolean | number; expires_at: number; user_agent_hash: string | null }>(cacheKey);
    if (!row) {
      const res = await pool.query(
        'SELECT revoked, expires_at, user_agent_hash FROM admin_trusted_devices WHERE device_id = $1 LIMIT 1',
        [parsed.deviceId]
      );
      if (!res.rows || res.rows.length === 0) {
        return false;
      }
      row = res.rows[0];
      if (row) {
        await cacheSetJson(cacheKey, row, 120);
      }
    }
    if (!row || row.revoked === true || row.revoked === 1 || Number(row.expires_at) < Date.now()) {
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

    const redisUrl = (process.env.REDIS_URL || '').trim();
    let shouldTouch = true;
    if (redisUrl) {
      try {
        const [setRes] = await execLocalRedisCommands(redisUrl, [
          ['SET', `admin:trusted_touch:${parsed.deviceId}`, '1', 'EX', '3600', 'NX'],
        ]);
        shouldTouch = setRes === 'OK';
      } catch {
        shouldTouch = true;
      }
    }
    if (shouldTouch) {
      await pool
        .query('UPDATE admin_trusted_devices SET last_used_at = NOW() WHERE device_id = $1', [
          parsed.deviceId,
        ])
        .catch(() => {});
    }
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

export interface AdminTrustedDeviceRecord {
  deviceId: string;
  devicePrefix: string;
  userAgentHashPrefix: string | null;
  issuedAt: number;
  expiresAt: number;
  revoked: boolean;
  lastUsedAt: string | null;
}

export interface AdminAuditLogRecord {
  id: number;
  eventType: string;
  userAgent: string | null;
  success: boolean;
  details: string | null;
  createdAt: string;
}

export async function listAdminTrustedDevicesAndAuditAsync(): Promise<{
  devices: AdminTrustedDeviceRecord[];
  auditLogs: AdminAuditLogRecord[];
}> {
  const client = await pool.connect();
  try {
    const [devRes, auditRes] = await Promise.all([
      client.query(
        `SELECT device_id, user_agent_hash, issued_at, expires_at, revoked, last_used_at
         FROM admin_trusted_devices
         WHERE revoked = FALSE AND expires_at > $1
         ORDER BY COALESCE(last_used_at, created_at) DESC
         LIMIT 25`,
        [Date.now()]
      ),
      client.query(
        `SELECT id, event_type, user_agent, success, details, created_at
         FROM admin_audit_logs
         ORDER BY created_at DESC
         LIMIT 15`
      ),
    ]);

    const devices: AdminTrustedDeviceRecord[] = (devRes.rows || []).map((r: any) => {
      const fullId = String(r.device_id || '');
      return {
        deviceId: fullId,
        devicePrefix: fullId.length > 10 ? `${fullId.slice(0, 6)}…${fullId.slice(-4)}` : fullId,
        userAgentHashPrefix: r.user_agent_hash ? String(r.user_agent_hash).slice(0, 12) : null,
        issuedAt: Number(r.issued_at || 0),
        expiresAt: Number(r.expires_at || 0),
        revoked: Boolean(r.revoked),
        lastUsedAt: r.last_used_at ? new Date(r.last_used_at).toISOString() : null,
      };
    });

    const auditLogs: AdminAuditLogRecord[] = (auditRes.rows || []).map((r: any) => ({
      id: Number(r.id),
      eventType: String(r.event_type || ''),
      userAgent: r.user_agent ? String(r.user_agent).slice(0, 140) : null,
      success: Boolean(r.success),
      details: r.details ? String(r.details).slice(0, 220) : null,
      createdAt: r.created_at ? new Date(r.created_at).toISOString() : '',
    }));

    return { devices, auditLogs };
  } catch {
    return { devices: [], auditLogs: [] };
  } finally {
    client.release();
  }
}

export async function revokeAdminTrustedDeviceByIdAsync(deviceId: string): Promise<boolean> {
  const cleanId = deviceId.trim();
  if (!/^[a-fA-F0-9_-]{6,64}$/.test(cleanId)) return false;
  try {
    const res = await pool.query(
      'UPDATE admin_trusted_devices SET revoked = TRUE WHERE device_id = $1 AND revoked = FALSE',
      [cleanId]
    );
    const redisUrl = (process.env.REDIS_URL || '').trim();
    if (redisUrl) {
      await execLocalRedisCommands(redisUrl, [['DEL', `admin:trusted:${cleanId}`]]).catch(() => {});
    }
    return Number(res.rowCount || 0) > 0;
  } catch {
    return false;
  }
}
