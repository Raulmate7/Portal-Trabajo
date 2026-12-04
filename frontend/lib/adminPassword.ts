import crypto from 'crypto';

/**
 * SEC-2026-016: Verificación de contraseña administrativa con KDF (scrypt) y sal aleatoria.
 * Formato de ADMIN_PASSWORD_HASH: `scrypt:N:r:p:saltHex:hashHex` (ver scripts/hash-admin-password.mjs).
 * Compatibilidad transitoria: si solo existe ADMIN_PASSWORD (texto claro) se acepta con alerta crítica.
 */
const SCRYPT_KEYLEN = 64;
const SCRYPT_MAX_N = 1 << 17;

export function hashAdminPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  const N = 32768;
  const r = 8;
  const p = 1;
  const hash = crypto.scryptSync(password, salt, SCRYPT_KEYLEN, { N, r, p, maxmem: 128 * N * r * 2 });
  return `scrypt:${N}:${r}:${p}:${salt.toString('hex')}:${hash.toString('hex')}`;
}

export function verifyScryptHash(password: string, stored: string): boolean {
  const parts = stored.trim().split(':');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const N = parseInt(parts[1], 10);
  const r = parseInt(parts[2], 10);
  const p = parseInt(parts[3], 10);
  if (!Number.isInteger(N) || !Number.isInteger(r) || !Number.isInteger(p)) return false;
  if (N < 16384 || N > SCRYPT_MAX_N || r < 1 || r > 16 || p < 1 || p > 4) return false;
  if (!/^[0-9a-f]+$/i.test(parts[4]) || !/^[0-9a-f]+$/i.test(parts[5])) return false;
  const salt = Buffer.from(parts[4], 'hex');
  const expected = Buffer.from(parts[5], 'hex');
  if (salt.length < 8 || expected.length < 32) return false;
  try {
    const actual = crypto.scryptSync(password, salt, expected.length, { N, r, p, maxmem: 128 * N * r * 2 });
    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export type AdminPasswordCheck =
  | { configured: false }
  | { configured: true; valid: boolean; legacyPlaintext: boolean };

export function checkAdminPassword(input: string): AdminPasswordCheck {
  const stored = (process.env.ADMIN_PASSWORD_HASH || '').trim();
  if (stored) {
    return { configured: true, valid: verifyScryptHash(input, stored), legacyPlaintext: false };
  }
  const legacy = process.env.ADMIN_PASSWORD;
  if (legacy && legacy.trim() !== '') {
    const a = crypto.createHash('sha256').update(input).digest();
    const b = crypto.createHash('sha256').update(legacy).digest();
    return { configured: true, valid: crypto.timingSafeEqual(a, b), legacyPlaintext: true };
  }
  return { configured: false };
}

/** Tag de época para dispositivos de confianza: se deriva del hash (o de la contraseña heredada). */
export function getAdminPasswordEpochMaterial(): string {
  return (process.env.ADMIN_PASSWORD_HASH || process.env.ADMIN_PASSWORD || '').trim();
}
