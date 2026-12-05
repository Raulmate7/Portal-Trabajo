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
 * Lee la cookie usando el prefijo __Host- en producción con respaldo transitorio del nombre legado.
 */
export function readCookieWithLegacyFallback(
  getCookie: (name: string) => string | undefined,
  baseName: SensitiveCookieBaseName
): string | undefined {
  const primary = getSensitiveCookieName(baseName);
  return getCookie(primary) ?? (primary !== baseName ? getCookie(baseName) : undefined);
}
