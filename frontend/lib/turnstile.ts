import { logSecurityEvent } from './securityLogger';

const MISSING_SECRET_ALERT_INTERVAL_MS = 10 * 60 * 1000;
let lastMissingSecretAlertAt = 0;

function getAllowedTurnstileHostnames(): Set<string> {
  const extra = (process.env.TURNSTILE_ALLOWED_HOSTNAMES || '')
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  const defaults =
    process.env.NODE_ENV === 'production'
      ? ['portalempleoit.com', 'www.portalempleoit.com']
      : ['portalempleoit.com', 'www.portalempleoit.com', 'localhost', '127.0.0.1'];
  return new Set([...defaults, ...extra]);
}

/**
 * SEC-052 & SEC-2026-015 & R3-M09-025: Verificación centralizada de Cloudflare Turnstile en servidor.
 * Fail-Closed estricto en producción si falta TURNSTILE_SECRET_KEY o no coincide hostname/action.
 */
export async function verifyTurnstileToken(
  token: string | null | undefined,
  clientIp: string,
  expectedAction?: string
): Promise<boolean> {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret || secret.trim() === '') {
    if (process.env.NODE_ENV === 'production') {
      const now = Date.now();
      if (now - lastMissingSecretAlertAt >= MISSING_SECRET_ALERT_INTERVAL_MS) {
        lastMissingSecretAlertAt = now;
        await logSecurityEvent('SECURITY_CRITICAL', 'turnstile_secret_missing', {
          reason: 'TURNSTILE_SECRET_KEY no configurada en producción; verificación anti-bot denegada (fail-closed).',
        });
      }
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
    if (!data?.success) return false;

    if (typeof data.hostname === 'string' && data.hostname.trim()) {
      const allowedHosts = getAllowedTurnstileHostnames();
      if (!allowedHosts.has(data.hostname.trim().toLowerCase())) {
        return false;
      }
    }
    if (expectedAction && typeof data.action === 'string' && data.action.trim() && data.action.trim() !== expectedAction) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}
