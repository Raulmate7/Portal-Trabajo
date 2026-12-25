export type SensitiveCookieBaseName =
  | 'admin_session'
  | 'admin_trusted_device'
  | 'user_session'
  | 'recruiter_session';

/**
 * SEC-2026-027: En producción antepone __Host- (exige Secure, Path=/ y prohíbe Domain)
 * mitigando Cookie Tossing desde subdominios. En desarrollo usa el nombre base sobre HTTP local.
 */
export function getSensitiveCookieName(baseName: SensitiveCookieBaseName): string {
  return process.env.NODE_ENV === 'production' ? `__Host-${baseName}` : baseName;
}

/**
 * Lee la cookie usando el prefijo __Host- en producción.
 * R3-M09-030: El fallback al nombre legado sin prefijo requiere opt-in explícito
 * (ALLOW_LEGACY_COOKIE_NAMES === 'true') para cerrar Cookie Tossing tras ventana de transición.
 */
export function readCookieWithLegacyFallback(
  getCookie: (name: string) => string | undefined,
  baseName: SensitiveCookieBaseName
): string | undefined {
  const primary = getSensitiveCookieName(baseName);
  const value = getCookie(primary);
  if (value !== undefined) return value;
  if (primary !== baseName && process.env.ALLOW_LEGACY_COOKIE_NAMES === 'true') {
    return getCookie(baseName);
  }
  return undefined;
}
