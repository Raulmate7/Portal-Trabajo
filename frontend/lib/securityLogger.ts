import { sendTelegramAdminMessage } from './telegramAdmin';

/**
 * SEC-065: Telemetría estructurada de seguridad y alertas operativas tempranas.
 */
export type SecurityLevel = 'SECURITY_INFO' | 'SECURITY_WARN' | 'SECURITY_CRITICAL';

export function redactSensitiveValues(text: string): string {
  if (!text) return '';
  return String(text)
    .replace(/([a-zA-Z0-9+.-]+:\/\/[^:\s/@]+:)([^@\s]+)(@)/g, '$1***$3')
    .replace(/(Bearer\s+)[A-Za-z0-9._\-]+/gi, '$1***')
    .replace(/(Basic\s+)[A-Za-z0-9+/=._\-]+/gi, '$1***')
    .replace(/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g, '[PRIVATE_KEY_REDACTED]')
    .replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, '[JWT_REDACTED]')
    .replace(/\b\d{7,12}:AA[A-Za-z0-9_-]{20,}\b/g, '[TELEGRAM_TOKEN_REDACTED]')
    .replace(/\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{20,}\b/g, '[GITHUB_TOKEN_REDACTED]')
    .replace(/\bgithub_pat_[A-Za-z0-9_]{20,}\b/g, '[GITHUB_TOKEN_REDACTED]')
    .replace(/\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}\b/g, '[STRIPE_KEY_REDACTED]')
    .replace(/\bwhsec_[A-Za-z0-9]{16,}\b/g, '[STRIPE_WEBHOOK_REDACTED]')
    .replace(/\bgsk_[A-Za-z0-9]{20,}\b/g, '[GROQ_KEY_REDACTED]')
    .replace(/\bnvapi-[A-Za-z0-9_-]{20,}\b/g, '[NVIDIA_KEY_REDACTED]')
    .replace(/\bsk-or-v1-[A-Za-z0-9]{20,}\b/g, '[OPENROUTER_KEY_REDACTED]')
    .replace(/\b(?:cfat|cfut)_[A-Za-z0-9_-]{20,}\b/g, '[CLOUDFLARE_TOKEN_REDACTED]')
    .replace(/\bre_[A-Za-z0-9_]{16,}\b/g, '[RESEND_KEY_REDACTED]')
    .replace(/\bAIza[0-9A-Za-z\-_]{25,}\b/g, '[GOOGLE_API_KEY_REDACTED]')
    .replace(/((?:MYSQL_PASSWORD|SMTP_PASSWORD|ADMIN_SESSION_SECRET|INTERNAL_API_SECRET|CRON_SECRET|R2_SECRET_ACCESS_KEY)\s*[:=]\s*)\S+/gi, '$1***')
    .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '[redacted-email]');
}

const CRITICAL_ALERT_DEDUP_MS = 60_000;
const recentCriticalAlerts = new Map<string, number>();

export function redactSensitiveDetails(value: unknown, depth = 0): unknown {
  if (depth > 3 || value == null) return value;
  if (typeof value === 'string') {
    return redactSensitiveValues(value);
  }
  if (Array.isArray(value)) {
    return value.slice(0, 10).map((item) => redactSensitiveDetails(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (/(email|token|secret|password|passwd|ip|cookie|phone|tel|dni|nif|auth|session|key|iban)/i.test(k)) {
        out[k] = '[redacted]';
      } else {
        out[k] = redactSensitiveDetails(v, depth + 1);
      }
    }
    return out;
  }
  return value;
}

export async function logSecurityEvent(
  level: SecurityLevel,
  event: string,
  details: Record<string, unknown> = {}
): Promise<void> {
  // R3-M09-015: Redactar secretos/PII antes de volcar a journald/consola, no solo hacia Telegram
  const safeDetails = redactSensitiveDetails(details) as Record<string, unknown>;
  const safeEvent = redactSensitiveValues(event).replace(/[\r\n\x00-\x1f]/g, ' ');
  const payload = {
    ts: new Date().toISOString(),
    level,
    event: safeEvent,
    ...(safeDetails && typeof safeDetails === 'object' ? safeDetails : {}),
  };

  if (level === 'SECURITY_CRITICAL') {
    console.error(JSON.stringify(payload));
  } else {
    console.warn(JSON.stringify(payload));
  }

  if (level === 'SECURITY_CRITICAL') {
    const now = Date.now();
    const lastSent = recentCriticalAlerts.get(safeEvent) || 0;
    if (now - lastSent < CRITICAL_ALERT_DEDUP_MS) {
      return;
    }
    if (recentCriticalAlerts.size > 200) {
      for (const [k, ts] of recentCriticalAlerts.entries()) {
        if (now - ts >= CRITICAL_ALERT_DEDUP_MS) recentCriticalAlerts.delete(k);
      }
    }
    recentCriticalAlerts.set(safeEvent, now);
    const text = `🚨 [SECURITY_CRITICAL] ${safeEvent}\n${JSON.stringify(safeDetails).slice(0, 500)}`;
    void sendTelegramAdminMessage(text, {
      topic: 'security',
      timeoutMs: 3000,
    });
  }
}
