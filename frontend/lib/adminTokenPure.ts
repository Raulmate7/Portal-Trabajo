import crypto from 'crypto';

/**
 * Funciones puras criptográficas y de rol administrativo sin dependencias de runtime Next/MySQL
 * para permitir verificación directa tanto en Edge/Node como en tests unitarios aislados.
 */

export function getAdminSessionSecretOrThrow(): string {
  const secret = process.env.ADMIN_SESSION_SECRET;
  if (!secret || secret.trim().length < 32) {
    throw new Error(
      'Configuración de seguridad de administración no inicializada (se requiere ADMIN_SESSION_SECRET de >= 32 caracteres)'
    );
  }
  return secret;
}

export function createAdminSessionTokenPayload(version: number): string {
  const secret = getAdminSessionSecretOrThrow();
  const timestamp = Date.now().toString();
  const jti = crypto.randomBytes(16).toString('hex');
  const signature = crypto
    .createHmac('sha256', secret)
    .update(`admin_session:${timestamp}:${version}:${jti}`)
    .digest('hex');
  return `${timestamp}.${version}.${jti}.${signature}`;
}

export function verifyStrictAdminSessionToken(
  token: string | undefined | null,
  opts: {
    minVersion?: number;
    revokeBeforeMs?: number;
    isRevoked?: (token: string, jti: string) => boolean;
  } = {}
): boolean {
  if (!token || typeof token !== 'string' || !token.includes('.')) return false;
  try {
    const parts = token.split('.');
    // SEC-2026-021: Únicamente formato {timestamp}.{version}.{jti}.{signature} (4 partes)
    if (parts.length !== 4) return false;

    const timestampStr = parts[0];
    const timestamp = parseInt(timestampStr, 10);
    if (isNaN(timestamp)) return false;

    const SESSION_DURATION = 8 * 60 * 60 * 1000;
    const now = Date.now();
    if (now - timestamp > SESSION_DURATION || now < timestamp) {
      return false;
    }

    if (typeof opts.revokeBeforeMs === 'number' && timestamp <= opts.revokeBeforeMs) {
      return false;
    }

    const secret = getAdminSessionSecretOrThrow();
    const [, versionStr, jti, signature] = parts;
    const version = parseInt(versionStr, 10);
    const minVer = opts.minVersion ?? 1;
    if (isNaN(version) || version < minVer || !jti || !signature) return false;
    if (opts.isRevoked?.(token, jti)) return false;

    const expectedSig = crypto
      .createHmac('sha256', secret)
      .update(`admin_session:${timestampStr}:${versionStr}:${jti}`)
      .digest('hex');
    if (signature.length !== expectedSig.length) return false;
    return crypto.timingSafeEqual(Buffer.from(signature, 'utf-8'), Buffer.from(expectedSig, 'utf-8'));
  } catch {
    return false;
  }
}

export function isUserAdminAccountPure(
  email: string | null | undefined,
  role?: string | null,
  emailVerified: boolean = false
): boolean {
  if (role === 'admin') return true;
  if (!emailVerified) return false;
  const adminEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  if (!adminEmail || !email) return false;
  return email.trim().toLowerCase() === adminEmail;
}
