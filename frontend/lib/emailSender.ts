import { logSecurityEvent } from './securityLogger';

export interface SendEmailOptions {
  to: string | string[];
  subject: string;
  html: string;
  from?: string;
  context: string;
  timeoutMs?: number;
}

export interface SendEmailResult {
  sent: boolean;
  reason?: 'missing_api_key' | 'http_error' | 'network_error';
  statusCode?: number;
}

const missingKeyAlertCooldown = new Map<string, number>();

export async function sendTransactionalEmail(opts: SendEmailOptions): Promise<SendEmailResult> {
  const apiKey = (process.env.RESEND_API_KEY || '').trim();
  if (!apiKey) {
    const now = Date.now();
    const lastAlert = missingKeyAlertCooldown.get(opts.context) || 0;
    if (now - lastAlert > 15 * 60 * 1000) {
      missingKeyAlertCooldown.set(opts.context, now);
      await logSecurityEvent('SECURITY_CRITICAL', 'resend_api_key_missing', {
        context: opts.context,
      }).catch(() => {});
    }
    console.error(`[EMAIL_CRITICAL] RESEND_API_KEY ausente al intentar enviar correo (${opts.context}).`);
    return { sent: false, reason: 'missing_api_key' };
  }

  const from =
    opts.from ||
    process.env.EMAIL_FROM ||
    process.env.RESEND_FROM_EMAIL ||
    'Portal Trabajo IT <no-reply@portalempleoit.com>';

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), opts.timeoutMs ?? 4500);

  try {
    const resp = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: opts.to,
        subject: opts.subject,
        html: opts.html,
      }),
    });

    if (!resp.ok) {
      await logSecurityEvent('SECURITY_WARN', 'resend_delivery_failed', {
        context: opts.context,
        statusCode: resp.status,
      }).catch(() => {});
      console.error(`[EMAIL_ERROR] Resend devolvió HTTP ${resp.status} en ${opts.context}.`);
      return { sent: false, reason: 'http_error', statusCode: resp.status };
    }

    return { sent: true, statusCode: resp.status };
  } catch (err: any) {
    console.error(`[EMAIL_ERROR] Excepción enviando correo (${opts.context}):`, err?.message || err);
    return { sent: false, reason: 'network_error' };
  } finally {
    clearTimeout(timeoutId);
  }
}
