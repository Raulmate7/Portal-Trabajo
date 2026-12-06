import { sendTelegramAdminMessage } from '@/lib/telegramAdmin';

/**
 * SEC-065: Telemetría estructurada de seguridad y alertas operativas tempranas.
 */
export type SecurityLevel = 'SECURITY_INFO' | 'SECURITY_WARN' | 'SECURITY_CRITICAL';

export async function logSecurityEvent(
  level: SecurityLevel,
  event: string,
  details: Record<string, unknown> = {}
): Promise<void> {
  const payload = {
    ts: new Date().toISOString(),
    level,
    event,
    ...details,
  };

  if (level === 'SECURITY_CRITICAL') {
    console.error(JSON.stringify(payload));
  } else {
    console.warn(JSON.stringify(payload));
  }

  if (level === 'SECURITY_CRITICAL') {
    const text = `🚨 [SECURITY_CRITICAL] ${event}\n${JSON.stringify(details).slice(0, 500)}`;
    void sendTelegramAdminMessage(text, {
      topic: 'security',
      timeoutMs: 3000,
    });
  }
}
