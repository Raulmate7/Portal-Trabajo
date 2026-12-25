import crypto from 'crypto';
import { cacheGetJson, cacheSetJson } from './redis';

function getReportTokenSecret(): string {
  // VULN-08: Se elimina terminantemente la reutilización de STRIPE_SECRET_KEY o CRON_SECRET.
  // Se exige un secreto criptográfico dedicado exclusivamente para firma de tokens de descarga (Key Separation).
  const secret = process.env.REPORT_TOKEN_SECRET || process.env.REPORT_DOWNLOAD_SECRET;
  if (!secret || secret.length < 32) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('Configuración de seguridad incompleta: REPORT_TOKEN_SECRET debe estar definido con al menos 32 caracteres');
    }
    return 'dev-report-token-secret-only-in-non-prod-32chars!';
  }
  return secret;
}

/**
 * Genera un token firmado criptográficamente (HMAC-SHA256) para autorizar la descarga
 * de informes de mercado IT de pago, con identificador único `jti` revocable por Redis (M03-039).
 */
export function generateReportToken(email: string, plan: string, sessionId: string, customExpiresAt?: number): string {
  const secret = getReportTokenSecret();
  const expiresAt = customExpiresAt || (Date.now() + 24 * 60 * 60 * 1000);
  const cleanEmail = (email || '').trim().toLowerCase();
  const cleanPlan = (plan || 'full').trim().toLowerCase();
  const cleanSessionId = (sessionId || '').trim();
  const jti = crypto.randomBytes(12).toString('hex');

  const payloadObj = {
    e: cleanEmail,
    p: cleanPlan,
    s: cleanSessionId,
    exp: expiresAt,
    jti,
  };
  const payload = Buffer.from(JSON.stringify(payloadObj), 'utf-8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('hex');

  const tokenObj = {
    p: payload,
    s: sig,
  };

  return Buffer.from(JSON.stringify(tokenObj), 'utf-8').toString('base64url');
}

/**
 * Verifica la firma y la fecha de expiración del token de descarga del informe (estricto JSON base64url).
 */
export function verifyReportToken(token: string): { valid: boolean; email?: string; plan?: string; sessionId?: string; jti?: string; expiresAt?: number } {
  if (!token || typeof token !== 'string') {
    return { valid: false };
  }

  try {
    const raw = Buffer.from(token, 'base64url').toString('utf-8');
    const tokenObj = JSON.parse(raw);
    const { p: payload, s: sig } = tokenObj;

    if (!payload || !sig || typeof payload !== 'string' || typeof sig !== 'string') {
      return { valid: false };
    }

    const secret = getReportTokenSecret();
    const expectedSig = crypto.createHmac('sha256', secret).update(payload).digest('hex');

    const sigBuf = Buffer.from(sig, 'utf-8');
    const expBuf = Buffer.from(expectedSig, 'utf-8');

    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return { valid: false };
    }

    const jsonStr = payload.startsWith('{') ? payload : Buffer.from(payload, 'base64url').toString('utf-8');
    const data = JSON.parse(jsonStr);
    const email = typeof data?.e === 'string' ? data.e : '';
    const plan = typeof data?.p === 'string' ? data.p : '';
    const sessionId = typeof data?.s === 'string' ? data.s : '';
    const expiresAt = Number(data?.exp);
    const jti = typeof data?.jti === 'string' ? data.jti : undefined;

    if (!email || !sessionId || Number.isNaN(expiresAt) || Date.now() > expiresAt) {
      return { valid: false };
    }

    return {
      valid: true,
      email,
      plan,
      sessionId,
      jti,
      expiresAt,
    };
  } catch {
    return { valid: false };
  }
}

export async function revokeReportTokenJti(jti: string, ttlSeconds = 48 * 3600): Promise<boolean> {
  if (!jti || !/^[a-f0-9]{16,64}$/i.test(jti)) return false;
  try {
    await cacheSetJson(`revoked_report_jti:${jti}`, true, Math.max(60, ttlSeconds));
    return true;
  } catch {
    return false;
  }
}

export async function isReportTokenJtiRevoked(jti?: string): Promise<boolean> {
  if (!jti) return false;
  try {
    const val = await cacheGetJson<boolean>(`revoked_report_jti:${jti}`);
    return val === true;
  } catch {
    return false;
  }
}

