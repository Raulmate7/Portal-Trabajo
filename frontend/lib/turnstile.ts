import { logSecurityEvent } from './securityLogger';

/**
 * SEC-052 & SEC-2026-015: Verificación centralizada de Cloudflare Turnstile en servidor.
 * Fail-Closed estricto en producción si falta TURNSTILE_SECRET_KEY.
 */
export async function verifyTurnstileToken(token: string | null | undefined, clientIp: string): Promise<boolean> {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret || secret.trim() === '') {
    if (process.env.NODE_ENV === 'production') {
      await logSecurityEvent('SECURITY_CRITICAL', 'turnstile_secret_missing', {
        reason: 'TURNSTILE_SECRET_KEY no configurada en producción; verificación anti-bot denegada (fail-closed).',
      });
      return false;
    }
    return process.env.TURNSTILE_BYPASS_DEV === 'true';
  }

  const cleanToken = (token || '').trim();
  if (!cleanToken) {
    return false;
  }

  try {
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        secret,
        response: cleanToken,
        remoteip: clientIp,
      }),
      signal: AbortSignal.timeout(5000),
    });

    if (!res.ok) return false;
    const data = await res.json();
    return Boolean(data?.success);
  } catch {
    return false;
  }
}
