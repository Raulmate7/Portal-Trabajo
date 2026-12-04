import crypto from 'crypto';

/**
 * SEC-2026-019: Resolución de secretos criptográficos con separación de dominios.
 * En producción NO existen fallbacks cruzados ni sales literales: si falta el secreto dedicado, se lanza error.
 * Fuera de producción se usa una clave efímera de desarrollo derivada del nombre del dominio.
 */
export function resolveDomainSecret(
  domain: string,
  envNames: string[],
  options: { minLength?: number } = {}
): string {
  const minLength = options.minLength ?? 32;
  for (const name of envNames) {
    const value = (process.env[name] || '').trim();
    if (value.length >= minLength) return value;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      `Configuración de seguridad incompleta: define ${envNames[0]} (>= ${minLength} caracteres) para el dominio "${domain}".`
    );
  }
  return `dev-only-${domain}-secret-not-for-production-use`;
}

export function hmacHex(secret: string, message: string): string {
  return crypto.createHmac('sha256', secret).update(message).digest('hex');
}
