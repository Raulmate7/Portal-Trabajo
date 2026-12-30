'use server';

import pool from '@/lib/db';
import { cacheGetJson, cacheInvalidateTag, cacheSetJson } from '@/lib/redis';
import { isValidJobId } from '@/lib/sqlUtils';
import { getJobSlug, slugify } from '@/lib/slug';
import { cache } from 'react';
import { revalidatePath, revalidateTag } from 'next/cache';
import { cookies, headers } from 'next/headers';
import crypto from 'crypto';
import { encryptReferralCode, resolveReferrerEmailFromCookie, syncReferrerRewards } from '@/lib/referral';
import { isSafePublicUrl } from '@/lib/urlSafety';
import { isSafePublicUrlWithDns } from '@/lib/urlSafetyServer';
import { hashClientIp } from '@/lib/ipHash';
import { RateLimiter, pickClientIpFromHeaders } from '@/lib/rate-limit';
import { verifyTurnstileToken } from '@/lib/turnstile';
import { getCurrentUser } from '@/lib/userAuth';
import { createDoubleOptInToken } from '@/lib/doiToken';
import { generateReportToken } from '@/lib/reportToken';
import { sendTransactionalEmail } from '@/lib/emailSender';
import {
  clearRecruiterSessionCookie,
  getRecruiterSessionEmail,
  setRecruiterSessionCookie,
} from '@/lib/recruiterSession';
import {
  consumeSecureToken,
  generateSecureToken,
  revokeSecureToken,
  validateCandidateToken,
  verifySecureToken,
} from '@/lib/magicTokens';
import { getCurrentMagicSessionEmail } from '@/lib/magicSessionCookie';
import {
  resolveTelegramAdminDestination,
  sendTelegramAdminMessage,
} from '@/lib/telegramAdmin';
import { z } from 'zod';

// --- Rate Limiter Unificado (Redis local/Upstash + fallback LRU, SEC-027) ---
const actionLimitersByWindow = new Map<number, RateLimiter>();

async function syncSubscriberSkills(
  client: { query: (sql: string, params?: unknown[]) => Promise<unknown> },
  email: string,
  keywordsList: string[]
): Promise<void> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail) return;
  const normalized = Array.from(
    new Set(
      keywordsList
        .map((k) => String(k || '').trim().toLowerCase().slice(0, 100))
        .filter((k) => k && k !== 'todas' && k !== 'reporte_mercado_2026')
    )
  ).slice(0, 25);

  try {
    await client.query('DELETE FROM subscriber_skills WHERE subscriber_email = $1', [cleanEmail]);
    // R3-M09-011: Insert multi-fila parametrizado en un solo round-trip SQL
    if (normalized.length > 0) {
      const placeholders: string[] = [];
      const values: unknown[] = [];
      normalized.forEach((skill, i) => {
        const base = i * 2;
        placeholders.push(`($${base + 1}, $${base + 2})`);
        values.push(cleanEmail, skill);
      });
      await client.query(
        `INSERT IGNORE INTO subscriber_skills (subscriber_email, skill) VALUES ${placeholders.join(', ')}`,
        values
      );
    }
  } catch {
    // Fallback tolerante si el entorno de test/BD no tiene subscriber_skills creada
  }
}

async function getActionClientIp(): Promise<string> {
  try {
    const reqHeaders = await headers();
    return pickClientIpFromHeaders((name) => reqHeaders.get(name));
  } catch {
    // Edge case if headers() is invoked in test context
  }
  return '127.0.0.1';
}

async function checkRateLimit(key: string, limitMs: number = 60000): Promise<boolean> {
  let limiter = actionLimitersByWindow.get(limitMs);
  if (!limiter) {
    limiter = new RateLimiter(limitMs, 1, `action_${limitMs}`);
    actionLimitersByWindow.set(limitMs, limiter);
  }
  const res = await limiter.limitKeyAsync(key);
  return res.success;
}

function getAllowedCsrfHosts(): Set<string> {
  const allowedHosts = new Set(['portalempleoit.com', 'www.portalempleoit.com']);
  if (process.env.NODE_ENV !== 'production') {
    allowedHosts.add('localhost');
    allowedHosts.add('127.0.0.1');
  }
  for (const envUrl of [
    process.env.NEXT_PUBLIC_SITE_URL,
    process.env.NEXT_PUBLIC_APP_URL,
    process.env.NEXT_PUBLIC_BASE_URL,
  ]) {
    if (envUrl) {
      try {
        allowedHosts.add(new URL(envUrl).hostname);
      } catch {}
    }
  }
  return allowedHosts;
}

/**
 * Valida estrictamente Origin/Referer/Sec-Fetch-Site contra hosts canónicos (SEC-016 & SEC-017).
 */
async function verifyCsrfOrigin(): Promise<boolean> {
  try {
    const h = await headers();
    const allowedHosts = getAllowedCsrfHosts();
    const origin = h.get('origin');
    if (origin) {
      const originHostname = new URL(origin).hostname;
      return allowedHosts.has(originHostname);
    }
    const referer = h.get('referer');
    if (referer) {
      const refHostname = new URL(referer).hostname;
      return allowedHosts.has(refHostname);
    }
    return h.get('sec-fetch-site') === 'same-origin';
  } catch {
    return false;
  }
}

/**
 * Sanitiza campos de texto para notificaciones de Telegram usando parse_mode: 'HTML' (Vector 23).
 * Previene ataques de phishing, inyección de enlaces camuflados y errores de parseo por caracteres especiales.
 */
function escapeTelegramHtml(str: string | null | undefined): string {
  if (!str) return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Helpers internos de tokens mágicos migrados a @/lib/magicTokens (SEC-2026-032).
export async function logoutRecruiterSession(): Promise<{ success: boolean }> {
  if (!await verifyCsrfOrigin()) {
    return { success: false };
  }
  await clearRecruiterSessionCookie();
  return { success: true };
}

export async function logoutMagicSession(email: string, token: string): Promise<{ success: boolean }> {
  if (!await verifyCsrfOrigin()) {
    return { success: false };
  }
  if (!email || !token) return { success: false };
  const cleanEmail = email.trim().toLowerCase();
  const clientIp = await getActionClientIp();
  if (!(await checkRateLimit(`logout_magic_${clientIp}`, 2000))) {
    return { success: false };
  }
  if (!(await verifySecureToken(cleanEmail, token))) {
    return { success: false };
  }
  await revokeSecureToken(token);
  return { success: true };
}

async function sendMagicLinkEmail(toEmail: string, loginUrl: string, type: 'recruiter' | 'candidate') {
  const isRecruiter = type === 'recruiter';
  const subject = isRecruiter
    ? 'Acceso a tu Panel de Empresa — Portal Trabajo IT'
    : 'Acceso a tu Perfil de Candidato — Portal Trabajo IT';

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e5e7eb; border-radius: 12px; background: #ffffff;">
      <h2 style="color: #4338ca; margin-top: 0;">Portal Trabajo IT</h2>
      <p style="color: #374151; font-size: 15px;">Hola,</p>
      <p style="color: #374151; font-size: 14px; line-height: 1.5;">
        Has solicitado un enlace de acceso para ${isRecruiter ? 'gestionar tus ofertas de empleo' : 'configurar tus preferencias de alertas y candidato'}.
      </p>
      <div style="margin: 24px 0;">
        <a href="${loginUrl}" style="background-color: #4f46e5; color: white; padding: 12px 24px; text-decoration: none; border-radius: 8px; font-weight: bold; display: inline-block; font-size: 14px;">
          Acceder a mi panel seguro →
        </a>
      </div>
      <p style="color: #6b7280; font-size: 12px; border-top: 1px solid #f3f4f6; padding-top: 16px;">
        Este enlace es personal, de un solo uso y expira en 30 minutos.<br/>
        Si no has solicitado este acceso, puedes ignorar este correo de forma segura.
      </p>
    </div>
  `;

  await sendTransactionalEmail({
    to: toEmail,
    from: process.env.EMAIL_FROM || 'Portal Trabajo IT <alertas@portalempleoit.com>',
    subject,
    html,
    context: `magic_link_${type}`,
  });
}

/**
 * Genera un enlace de recomendación con código opaco y cifrado (Vector 8).
 * SEC-2026-032: Requiere sesión autenticada coincidente (cookie o magic token) para evitar oráculo AES-GCM.
 */
export async function getReferralLink(email: string, token?: string): Promise<string> {
  if (!await verifyCsrfOrigin()) return '';
  if (!email || !email.includes('@')) return '';
  const cleanEmail = email.trim().toLowerCase();

  const clientIp = await getActionClientIp();
  if (!(await checkRateLimit(`ref_link_${clientIp}`, 3000))) {
    return '';
  }

  const sessionUser = await getCurrentUser().catch(() => null);
  const magicEmail = await getCurrentMagicSessionEmail().catch(() => null);
  const cookieAuthorized = Boolean(sessionUser && sessionUser.email.trim().toLowerCase() === cleanEmail);
  const magicCookieAuthorized = Boolean(magicEmail && magicEmail === cleanEmail);
  const tokenAuthorized =
    !cookieAuthorized && !magicCookieAuthorized && token ? await verifySecureToken(cleanEmail, token) : false;
  if (!cookieAuthorized && !magicCookieAuthorized && !tokenAuthorized) {
    return '';
  }

  const code = encryptReferralCode(cleanEmail);
  const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || 'https://portalempleoit.com';
  return `${baseUrl}/ref/${code}`;
}

// ------------------------------------------

export async function subscribeUser(formData: FormData) {
  if (!await verifyCsrfOrigin()) {
    return { message: 'Petición rechazada por política de seguridad de origen (CSRF).', success: false };
  }
  const pathname = formData.get('pathname') as string;
  const privacyAccepted = formData.get('privacy_accepted') === 'on' || formData.get('privacy_accepted') === 'true';
  const marketingAccepted = formData.get('marketing_accepted') === 'on' || formData.get('marketing_accepted') === 'true';

  if (!privacyAccepted) {
    return { message: 'Debes aceptar la Política de Privacidad para suscribirte.', success: false };
  }

  const parsedSub = subscribeSchema.safeParse({
    email: String(formData.get('email') ?? ''),
    techKeywords: String(formData.get('tech_keywords') ?? ''),
    locationPref: String(formData.get('location_pref') ?? ''),
    frequency: String(formData.get('frequency') ?? 'weekly').trim(),
    operator: String(formData.get('operator') ?? 'OR').trim().toUpperCase(),
  });
  if (!parsedSub.success) {
    return {
      message: parsedSub.error.issues[0]?.message || 'Por favor, escribe un email válido.',
      success: false,
    };
  }
  const { email, techKeywords, locationPref, frequency, operator } = parsedSub.data;

  // Vector 10 & CAND-030: Leer cookie referrer_email cifrada httpOnly como fallback si no viene en el formulario
  const cookieStore = await cookies();
  const cookieReferrer = resolveReferrerEmailFromCookie(
    cookieStore.get('referrer_email')?.value,
    email
  );
  const rawReferredBy = (formData.get('referred_by') as string || '').trim().toLowerCase().slice(0, 255);
  const validRawReferredBy =
    rawReferredBy && /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(rawReferredBy)
      ? rawReferredBy
      : '';
  const candidateReferrer = (validRawReferredBy || cookieReferrer || '').trim().toLowerCase().slice(0, 255);
  // SEC-056: Prevenir auto-referido (referrer_email !== email)
  const referredBy = candidateReferrer && candidateReferrer !== email ? candidateReferrer : null;

  // Vector 24: Mitigación de spam masivo y agotamiento de recursos por IP y por email
  const clientIp = await getActionClientIp();
  const turnstileOk = await verifyTurnstileToken(
    (formData.get('turnstileToken') || formData.get('cf-turnstile-response')) as string | null,
    clientIp
  );
  if (!turnstileOk) {
    return { message: 'Verificación anti-bot inválida o ausente.', success: false };
  }
  if (!(await checkRateLimit(`ip_sub_${clientIp}`, 10000))) {
    return { message: 'Demasiadas solicitudes desde tu red. Espera unos segundos antes de volver a intentarlo.', success: false };
  }
  if (!(await checkRateLimit(`sub_${email}`, 30000))) {
    return { message: 'Estás haciendo demasiadas peticiones. Espera un momento.', success: false };
  }

  // RGPD Art. 7.1: Trazabilidad probatoria del consentimiento expreso (SEC-013)
  const consentIpHash = hashClientIp(clientIp);
  const consentPolicyVersion = 'v2026.11';

  const client = await pool.connect();
  try {
    // LEG-007: Comprobar lista de supresión RGPD antes de procesar el alta
    const emailHash = crypto.createHash('sha256').update(email).digest('hex');
    try {
      const supRes = await client.query(
        'SELECT 1 FROM email_suppression_list WHERE email_hash = $1 LIMIT 1',
        [emailHash]
      );
      if (supRes.rows && supRes.rows.length > 0) {
        return {
          message: '¡Gracias por suscribirte! Si tu correo es válido, recibirás nuestras alertas de empleo en tu bandeja de entrada. 🚀',
          success: true,
        };
      }
    } catch {}

    // 1. Comprobar si el suscriptor ya existe para evitar que terceros sobreescriban sus preferencias sin autenticación
    const checkRes = await client.query(
      "SELECT id FROM subscribers WHERE email = $1 LIMIT 1",
      [email]
    );

    // Vector 12: Unificar la respuesta para suscriptores existentes y nuevos.
    // Previene la enumeración de usuarios (un atacante no puede deducir qué correos están registrados).
    if (checkRes.rows && checkRes.rows.length > 0) {
      return { 
        message: '¡Gracias por suscribirte! Si tu correo es válido, recibirás nuestras alertas de empleo en tu bandeja de entrada. 🚀', 
        success: true 
      };
    }

    // 2. LEG-002 & LEG-003 & SEC-2026-039: Trazabilidad RGPD + Double Opt-In con token expirado (48h)
    const jsonVal = JSON.stringify({ keywords: techKeywords.split(',').map((s: string) => s.trim()).filter(Boolean), operator });
    const requireDoubleOptIn = process.env.DOUBLE_OPT_IN_REQUIRED !== 'false';
    const optInToken = requireDoubleOptIn ? createDoubleOptInToken(email) : null;
    const initialActive = !requireDoubleOptIn;
    const initialStatus = requireDoubleOptIn ? 'pending_confirmation' : 'active';

    await client.query(
      `INSERT INTO subscribers (email, tech_keywords, location_pref, frequency, referred_by, is_active, status, created_at, tech_keywords_json, consent_timestamp, consent_ip_hash, consent_policy_version, marketing_accepted)
       VALUES ($1, $2, $3, $4, $5, $6, $7, NOW(), $8, NOW(), $9, $10, $11)`,
      [email, techKeywords, locationPref, frequency, referredBy, initialActive, initialStatus, jsonVal, consentIpHash, consentPolicyVersion, marketingAccepted]
    );

    const parsedKeywords = techKeywords.split(',').map((s: string) => s.trim()).filter(Boolean);
    await syncSubscriberSkills(client, email, parsedKeywords);

    if (initialActive && referredBy) {
      await syncReferrerRewards(client, referredBy, email);
    }

    try {
      await client.query(
        'INSERT INTO consent_audit_log (email_hash, action, policy_version, marketing_accepted, ip_hash, created_at) VALUES ($1, $2, $3, $4, $5, NOW())',
        [emailHash, requireDoubleOptIn ? 'subscribe_pending_doi' : 'subscribe_active', consentPolicyVersion, marketingAccepted, consentIpHash]
      );
    } catch {}

    const isFreeMarketReport = techKeywords === 'reporte_mercado_2026';
    const baseUrl = (process.env.NEXT_PUBLIC_SITE_URL || 'https://portalempleoit.com').replace(/\/+$/, '');

    if (requireDoubleOptIn && optInToken) {
      const reportQuery = isFreeMarketReport ? '&report=free' : '';
      const confirmUrl = `${baseUrl}/api/subscribe/confirm?email=${encodeURIComponent(email)}&token=${encodeURIComponent(optInToken)}${reportQuery}`;
      await sendTransactionalEmail({
        to: [email],
        from: process.env.EMAIL_FROM || process.env.RESEND_FROM_EMAIL || 'Portal Trabajo IT <no-reply@portalempleoit.com>',
        subject: isFreeMarketReport
          ? 'Confirma tu correo para descargar el Informe de Mercado IT 2026'
          : 'Confirma tu suscripción a las alertas de Portal Trabajo IT',
        context: 'action_subscribe_doi',
        html: isFreeMarketReport
          ? `<p>Haz clic en el siguiente enlace para confirmar tu correo y descargar inmediatamente tu resumen ejecutivo en PDF del Informe de Mercado IT 2026:</p><p><a href="${confirmUrl}">Confirmar y descargar informe</a></p>`
          : `<p>Haz clic en el siguiente enlace para confirmar tu correo y activar tus alertas de empleo:</p><p><a href="${confirmUrl}">Confirmar mi suscripción</a></p>`,
      });
    } else if (isFreeMarketReport) {
      const summaryToken = generateReportToken(email, 'summary', `free_${emailHash.slice(0, 16)}`);
      const downloadPath = `/api/checkout/report/download?token=${encodeURIComponent(summaryToken)}`;
      await sendTransactionalEmail({
        to: [email],
        from: process.env.EMAIL_FROM || process.env.RESEND_FROM_EMAIL || 'Portal Trabajo IT <no-reply@portalempleoit.com>',
        subject: 'Tu Informe Resumido de Mercado IT 2026 (PDF) — Portal Trabajo IT',
        context: 'action_free_report',
        html: `<p>Aquí tienes tu enlace personal de descarga del Informe Resumido de Mercado IT 2026 (PDF):</p><p><a href="${baseUrl}${downloadPath}">Descargar Informe Resumido PDF →</a></p>`,
      }).catch(() => {});
      const safeRevalidatePath = pathname && /^\/[a-zA-Z0-9/_-]{0,180}$/.test(pathname) ? pathname : '/';
      revalidatePath(safeRevalidatePath);
      return {
        message: 'Suscrito con éxito. Revisa tu bandeja de entrada o descarga el resumen directamente.',
        success: true,
        downloadUrl: downloadPath,
      };
    }

    const safeRevalidatePath = pathname && /^\/[a-zA-Z0-9/_-]{0,180}$/.test(pathname) ? pathname : '/';
    revalidatePath(safeRevalidatePath);
    return { message: '¡Gracias por suscribirte! Si tu correo es válido, recibirás nuestras alertas de empleo en tu bandeja de entrada. 🚀', success: true };

  } catch (error: any) {
    console.error('Error guardando suscriptor:', error);
    return { message: 'Hubo un error al guardar tu email.', success: false };
  } finally {
    client.release();
  }
}

const premiumLeadSchema = z.object({
  name: z.string().trim().min(2, 'El nombre debe tener al menos 2 caracteres.').max(120, 'El nombre excede el máximo de 120 caracteres.'),
  email: z.string().trim().toLowerCase().email('El email no tiene un formato válido.').max(150, 'El email excede el máximo de 150 caracteres.'),
  stack: z.string().trim().min(2, 'Indica tu stack principal.').max(300, 'El stack excede el máximo de 300 caracteres.'),
  experience: z.string().trim().min(1, 'Indica tus años de experiencia.').max(50, 'La experiencia excede el máximo de 50 caracteres.'),
  linkedin: z.string().trim().max(300, 'La URL de LinkedIn excede el máximo de 300 caracteres.').optional().nullable(),
});

function isValidLinkedInUrl(rawUrl: string): boolean {
  if (!isSafePublicUrl(rawUrl)) return false;
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase();
    return host === 'linkedin.com' || host.endsWith('.linkedin.com');
  } catch {
    return false;
  }
}

export async function submitPremiumLead(formData: FormData) {
  if (!await verifyCsrfOrigin()) {
    return { message: 'Petición rechazada por política de seguridad de origen (CSRF).', success: false };
  }
  const rawName = (formData.get('name') as string) || '';
  const rawEmail = (formData.get('email') as string) || '';
  const rawStack = (formData.get('stack') as string) || '';
  const rawExperience = (formData.get('experience') as string) || '';
  const rawLinkedin = ((formData.get('linkedin') as string) || '').trim();
  const privacyAccepted = formData.get('privacy_accepted') === 'on' || formData.get('privacy_accepted') === 'true';

  if (!privacyAccepted) {
    return { message: 'Debes aceptar la Política de Privacidad para unirte al programa.', success: false };
  }

  const leadIp = await getActionClientIp();
  const leadTurnstileOk = await verifyTurnstileToken(
    (formData.get('turnstileToken') || formData.get('cf-turnstile-response')) as string | null,
    leadIp
  );
  if (!leadTurnstileOk) {
    return { message: 'Verificación anti-bot inválida o ausente.', success: false };
  }

  const parsedLead = premiumLeadSchema.safeParse({
    name: rawName,
    email: rawEmail,
    stack: rawStack,
    experience: rawExperience,
    linkedin: rawLinkedin || null,
  });
  if (!parsedLead.success) {
    return { message: parsedLead.error.issues[0]?.message || 'Por favor, revisa los datos del formulario.', success: false };
  }

  const { name, email: cleanEmail, stack, experience, linkedin } = parsedLead.data;
  if (linkedin && !isValidLinkedInUrl(linkedin)) {
    return { message: 'La URL de LinkedIn debe apuntar a un perfil válido en linkedin.com.', success: false };
  }
  const clientIp = await getActionClientIp();
  if (!(await checkRateLimit(`ip_lead_${clientIp}`, 15000))) {
    return { message: 'Demasiadas solicitudes desde tu red. Espera unos segundos.', success: false };
  }
  if (!(await checkRateLimit(`lead_${cleanEmail}`, 60000))) {
    return { message: 'Estás enviando demasiadas solicitudes. Espera un minuto.', success: false };
  }

  // RGPD Art. 7.1: Trazabilidad probatoria del consentimiento expreso (SEC-013)
  const consentIpHash = hashClientIp(clientIp);
  const consentPolicyVersion = 'v2026.11';

  const client = await pool.connect();
  try {
    // Vector 11: Comprobar si ya existe un lead reciente para este correo (últimas 24h)
    // Previene spam y sobreescrituras no deseadas sin autenticación
    const checkExisting = await client.query(
      "SELECT id FROM premium_leads WHERE email = $1 AND created_at > NOW() - INTERVAL 24 HOUR LIMIT 1",
      [cleanEmail]
    );

    if (checkExisting.rows && checkExisting.rows.length > 0) {
      return { message: '¡Gracias! Hemos recibido tu solicitud.', success: true };
    }

    try {
      await client.query(
        "INSERT INTO premium_leads (name, email, stack, experience, linkedin, created_at, consent_timestamp, consent_ip_hash, consent_policy_version) VALUES ($1, $2, $3, $4, $5, NOW(), NOW(), $6, $7)",
        [name, cleanEmail, stack, experience, linkedin, consentIpHash, consentPolicyVersion]
      );
    } catch (insertErr: any) {
      // R3-M09-011: Solo degradar a INSERT legacy ante ER_BAD_FIELD_ERROR (1054); nunca descartar evidencia RGPD por otros fallos
      const isMissingColumn = insertErr?.code === 'ER_BAD_FIELD_ERROR' || insertErr?.errno === 1054;
      if (!isMissingColumn) {
        throw insertErr;
      }
      await client.query(
        "INSERT INTO premium_leads (name, email, stack, experience, linkedin, created_at) VALUES ($1, $2, $3, $4, $5, NOW())",
        [name, cleanEmail, stack, experience, linkedin]
      );
    }

    // Vector 7 & RGPD Art. 5.1.c (Minimización) + Art. 44 (Sin transferencia internacional indebida de PII):
    // Notificación operativa al administrador sin filtrar datos identificativos personales (nombre, correo o URL de LinkedIn) a la API externa de Telegram.
    const telegramToken = process.env.TELEGRAM_TOKEN?.trim();
    const adminDestination = resolveTelegramAdminDestination('business');

    if (telegramToken && adminDestination) {
      const text = `🚨 <b>NUEVO CANDIDATO EN TALENTO PREMIUM</b> 🚨\n\n` +
        `💻 <b>Stack:</b> ${escapeTelegramHtml(stack)}\n` +
        `⏱ <b>Experiencia:</b> ${escapeTelegramHtml(experience)} años\n` +
        `📅 <b>Fecha:</b> ${new Date().toISOString()}\n\n` +
        `🔒 <i>Por cumplimiento del RGPD, los datos personales identificativos (PII) se almacenan de forma segura en la base de datos interna y no se envían a plataformas externas de mensajería. Consulta el panel de administración privado para revisarlos.</i>`;

      const sent = await sendTelegramAdminMessage(text, {
        topic: 'business',
        parseMode: 'HTML',
        disableWebPagePreview: false,
      });
      if (!sent) {
        console.error("Error enviando notificación de Telegram (Talento Premium).");
      }
    } else if (!adminDestination) {
      console.warn('[SECURITY] Destino Telegram Admin no configurado; no se envía lead al canal público para evitar filtración de PII.');
    }

    return { message: '¡Gracias! Hemos recibido tu solicitud.', success: true };
  } catch (error: any) {
    const errorMsg = error?.message || '';
    const errorCode = String(error?.code || '');
    const isDuplicate = 
      errorCode === '23505' || // Postgres
      errorCode === '1062' || // MySQL numeric
      errorCode === 'ER_DUP_ENTRY' || // MySQL string
      errorMsg.includes('1062') || // Proxy PDO error code
      errorMsg.includes('Duplicate entry'); // Proxy PDO message

    if (isDuplicate) {
      // Vector 11 & 16: Anti-Enumeración y protección contra sobreescritura no autorizada de perfiles
      return { message: '¡Gracias! Hemos recibido tu solicitud.', success: true };
    }
    console.error('Error guardando lead premium:', error);
    return { message: 'Hubo un error interno. Inténtalo más tarde.', success: false };
  } finally {
    client.release();
  }
}

const ALLOWED_JOB_CATEGORIES = [
  'Backend',
  'Frontend',
  'Fullstack',
  'Cloud & DevOps',
  'Data & AI',
  'Mobile',
  'Ciberseguridad',
  'QA',
  'Otros',
] as const;

const subscribeSchema = z.object({
  email: z.string().trim().toLowerCase().email('Por favor, escribe un email válido.').max(255, 'Por favor, escribe un email válido.'),
  techKeywords: z.string().trim().max(500, 'Las palabras clave exceden el límite permitido.').default(''),
  locationPref: z.string().trim().max(100, 'La ubicación excede el límite permitido.').default(''),
  frequency: z.enum(['daily', 'weekly', 'biweekly', 'monthly']).catch('weekly'),
  operator: z.enum(['OR', 'AND']).catch('OR'),
});

const companyReviewSchema = z.object({
  companySlug: z.string().trim().toLowerCase().regex(/^[a-z0-9-]+$/, 'Identificador de empresa inválido.').max(100, 'Identificador de empresa inválido.'),
  rating: z.coerce.number().int().min(1, 'Por favor, proporciona una puntuación válida (1-5) y un comentario de entre 5 y 2000 caracteres.').max(5, 'Por favor, proporciona una puntuación válida (1-5) y un comentario de entre 5 y 2000 caracteres.'),
  reviewText: z.string().trim().min(5, 'Por favor, proporciona una puntuación válida (1-5) y un comentario de entre 5 y 2000 caracteres.').max(2000, 'Por favor, proporciona una puntuación válida (1-5) y un comentario de entre 5 y 2000 caracteres.'),
  role: z.string().trim().max(60).transform((v) => v || 'Anónimo'),
  pros: z.string().trim().max(500).transform((v) => v || null).nullable().optional(),
  cons: z.string().trim().max(500).transform((v) => v || null).nullable().optional(),
});

const reviewReportSchema = z.object({
  reviewId: z.coerce.number().int().positive('Por favor, completa todos los campos requeridos para la notificación legal conforme al Art. 16 de la DSA.'),
  companySlug: z.string().trim().toLowerCase().regex(/^[a-z0-9-]+$/, 'Identificador de empresa inválido.').max(100),
  reason: z.string().trim().min(1, 'Por favor, completa todos los campos requeridos para la notificación legal conforme al Art. 16 de la DSA.').max(100),
  explanation: z.string().trim().min(15, 'La explicación motivada debe contener entre 15 y 2000 caracteres describiendo por qué consideras que el contenido es ilícito.').max(2000, 'La explicación motivada debe contener entre 15 y 2000 caracteres describiendo por qué consideras que el contenido es ilícito.'),
  reporterEmail: z.string().trim().toLowerCase().email('Por favor, introduce un correo electrónico válido para recibir el acuse de recibo exigido por la DSA.').max(120, 'Por favor, introduce un correo electrónico válido para recibir el acuse de recibo exigido por la DSA.'),
});

const techKeywordsJsonSchema = z.object({
  keywords: z.array(z.string().trim().min(1).max(60)).max(25),
  operator: z.enum(['OR', 'AND']).default('OR'),
});

const subscriberPreferencesSchema = z.object({
  techKeywords: z.string().trim().max(500).transform((v) => v.slice(0, 500)),
  locationPref: z.string().trim().max(100).transform((v) => v.slice(0, 100)),
  frequency: z.enum(['daily', 'weekly', 'biweekly', 'monthly']).catch('weekly'),
});

const sponsoredJobSchema = z.object({
  company_name: z.string().trim().min(2, 'El nombre de la empresa debe tener al menos 2 caracteres.').max(120, 'El nombre de la empresa excede el máximo de 120 caracteres.'),
  company_email: z.string().trim().toLowerCase().email('El email de empresa no tiene un formato válido.').max(150, 'El email excede el máximo de 150 caracteres.'),
  company_phone: z.string().trim().max(30, 'El teléfono excede el máximo de 30 caracteres.').nullable(),
  company_nif: z.string().trim().max(64, 'El NIF/CIF excede el máximo de 64 caracteres.').optional().nullable(),
  company_fiscal_address: z.string().trim().max(300, 'El domicilio fiscal excede el máximo de 300 caracteres.').optional().nullable(),
  job_title: z.string().trim().min(5, 'El título del puesto debe tener al menos 5 caracteres.').max(150, 'El título del puesto excede el máximo de 150 caracteres.'),
  job_location: z.string().trim().min(2, 'La ubicación debe tener al menos 2 caracteres.').max(120, 'La ubicación excede el máximo de 120 caracteres.'),
  job_salary: z.string().trim().min(3, 'Debes indicar la banda salarial o retribución inicial (Directiva UE 2023/970).').max(80, 'El salario excede el máximo de 80 caracteres.'),
  salary_min: z.coerce.number().int().min(0).max(1000000).optional().nullable(),
  salary_max: z.coerce.number().int().min(0).max(1000000).optional().nullable(),
  job_description: z.string().trim().min(50, 'La descripción de la oferta debe tener al menos 50 caracteres.').max(15000, 'La descripción excede el máximo de 15.000 caracteres.'),
  job_url: z.string().trim().max(500, 'La URL de la oferta excede el máximo de 500 caracteres.'),
  category: z.enum(ALLOWED_JOB_CATEGORIES).optional().default('Otros'),
  plan: z.enum(['basico', 'destacado_basico', 'destacado_pro', 'destacado_enterprise'], {
    message: 'El plan seleccionado no es válido.',
  }),
}).refine(
  (d) => d.salary_min == null || d.salary_max == null || d.salary_max >= d.salary_min,
  { message: 'El salario máximo no puede ser inferior al mínimo.' }
);

export async function submitSponsoredJob(formData: FormData) {
  if (!await verifyCsrfOrigin()) {
    return { message: 'Petición rechazada por política de seguridad de origen (CSRF).', success: false };
  }

  // VULN-21: Trampa honeypot en Server Action contra spam bots en publicaciones gratuitas
  const honeypot = (formData.get('website_hp') || formData.get('company_website_hp') || '') as string;
  if (honeypot.trim().length > 0) {
    return { message: 'Tu oferta ha sido enviada para moderación.', success: true, redirectUrl: '/publicar-oferta?success=true&free=true' };
  }

  const privacyAccepted = formData.get('privacy_accepted') === 'on' || formData.get('privacy_accepted') === 'true';

  if (!privacyAccepted) {
    return { message: 'Debes aceptar la Política de Privacidad para publicar una oferta.', success: false };
  }

  const rawPhone = (formData.get('company_phone') as string | null)?.trim() || null;
  const rawNif = (formData.get('company_nif') as string | null)?.trim() || null;
  const rawFiscalAddress = (formData.get('company_fiscal_address') as string | null)?.trim() || null;
  const rawSalary = (formData.get('job_salary') as string | null)?.trim() || null;
  const rawCategory = (formData.get('category') as string | null)?.trim() || 'Otros';

  const parsed = sponsoredJobSchema.safeParse({
    company_name: String(formData.get('company_name') ?? ''),
    company_email: String(formData.get('company_email') ?? ''),
    company_phone: rawPhone,
    company_nif: rawNif,
    company_fiscal_address: rawFiscalAddress,
    job_title: String(formData.get('job_title') ?? ''),
    job_location: String(formData.get('job_location') ?? ''),
    job_salary: rawSalary,
    salary_min: formData.get('salary_min') ? Number(formData.get('salary_min')) : null,
    salary_max: formData.get('salary_max') ? Number(formData.get('salary_max')) : null,
    job_description: String(formData.get('job_description') ?? ''),
    job_url: String(formData.get('job_url') ?? ''),
    category: (ALLOWED_JOB_CATEGORIES as readonly string[]).includes(rawCategory) ? rawCategory : 'Otros',
    plan: String(formData.get('plan') ?? ''),
  });

  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message || 'Por favor, revisa los campos del formulario.';
    return { message: firstIssue, success: false };
  }

  const {
    company_name,
    company_email,
    company_phone,
    company_nif,
    company_fiscal_address,
    job_title,
    job_location,
    job_salary,
    salary_min,
    salary_max,
    job_description,
    job_url: cleanJobUrl,
    category,
    plan,
  } = parsed.data;

  if (!(await isSafePublicUrlWithDns(cleanJobUrl))) {
    return { message: 'La URL de la oferta no es válida o apunta a una dirección interna o no permitida.', success: false };
  }

  // LEG-032: Detección preventiva de términos discriminatorios (Ley 15/2022 y Art. 17.1 ET)
  const combinedOfferText = `${job_title} ${job_description || ''}`;
  const discriminatoryRegex = /\b(menor\s+de\s+\d{2}\s+a[ñn]os|edad\s+m[aá]xima|entre\s+\d{2}\s+y\s+\d{2}\s+a[ñn]os|reci[eé]n\s+titulado\s+joven|solo\s+(hombres|mujeres|varones|chicas)|imprescindible\s+buena\s+presencia|nacionalidad\s+espa[ñn]ola\s+exclusiva)\b/i;
  if (discriminatoryRegex.test(combinedOfferText)) {
    return {
      message:
        'La oferta contiene términos potencialmente discriminatorios por edad, género o condición personal (Ley 15/2022 y Art. 17 ET). Por favor, revisa el texto antes de enviarla.',
      success: false,
    };
  }

  const clientIp = await getActionClientIp();
  // SEC-2026-035: Verificación Turnstile obligatoria al enviar ofertas
  const jobTurnstileOk = await verifyTurnstileToken(
    (formData.get('turnstileToken') || formData.get('cf-turnstile-response')) as string | null,
    clientIp
  );
  if (!jobTurnstileOk) {
    return { message: 'Verificación anti-bot inválida o ausente.', success: false };
  }

  if (!(await checkRateLimit(`ip_job_${clientIp}`, 15000))) {
    return { message: 'Demasiadas publicaciones desde tu conexión. Por favor, espera unos segundos.', success: false };
  }

  if (!(await checkRateLimit(`job_${company_email}`, 60000))) {
    return { message: 'Por favor, espera un minuto entre publicaciones.', success: false };
  }

  const client = await pool.connect();
  try {
    await client.query('START TRANSACTION');

    const linkedJobId = plan === 'basico' ? crypto.randomUUID() : null;

    try {
      await client.query(
        `INSERT INTO sponsored_jobs (company_name, company_email, company_phone, company_nif, company_fiscal_address, job_title, job_location, job_salary, job_description, job_url, plan, status, job_id, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, NOW())`,
        [
          company_name,
          company_email,
          company_phone,
          company_nif || null,
          company_fiscal_address || null,
          job_title,
          job_location,
          job_salary,
          job_description,
          cleanJobUrl,
          plan,
          'pendiente', // Vector 21: Toda solicitud pasa por estado 'pendiente' para moderación humana previa
          linkedJobId,
        ]
      );
    } catch (sponColErr: any) {
      const msg = (sponColErr?.message || '').toLowerCase();
      if (msg.includes('unknown column') || msg.includes('er_bad_field_error')) {
        await client.query(
          `INSERT INTO sponsored_jobs (company_name, company_email, company_phone, job_title, job_location, job_salary, job_description, job_url, plan, status, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW())`,
          [
            company_name,
            company_email,
            company_phone,
            job_title,
            job_location,
            job_salary,
            job_description,
            cleanJobUrl,
            plan,
            'pendiente',
          ]
        );
      } else {
        throw sponColErr;
      }
    }

    // Vector 21: Moderación previa obligatoria. NUNCA auto-activar ofertas gratuitas sin revisión
    // (previene inyecciones masivas de ofertas de phishing, spam o estafas en portada y sitemaps)
    if (plan === 'basico' && linkedJobId) {
      await client.query(
        `INSERT INTO jobs (id, title, company, company_slug, company_email, location, salary, salary_min, salary_max, salary_currency, description_snippet, url_source, source_key, category, is_active, is_featured, plan, moderation_status, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'EUR', $10, $11, 'direct', $12, FALSE, FALSE, 'basico', 'pending_ai', NOW())`,
        [
          linkedJobId,
          job_title,
          company_name,
          slugify(company_name).slice(0, 255) || null,
          company_email,
          job_location || 'Remoto',
          job_salary || 'Consultar',
          salary_min ?? null,
          salary_max ?? null,
          job_description || '',
          cleanJobUrl,
          category || 'Otros'
        ]
      );
    }

    await client.query('COMMIT');

    // Vector 7: Notificar por Telegram EXCLUSIVAMENTE al entorno de administración privada (Supergrupo Admin o DM).
    // NUNCA enviar solicitudes con datos de contacto o solicitudes de publicación al canal público para evitar filtración de PII.
    const telegramToken = process.env.TELEGRAM_TOKEN?.trim();
    const adminDestination = resolveTelegramAdminDestination('business');
    // SEC-2026-035: Acotar alertas Telegram inmediatas para altas gratuitas (cola pendiente sigue en /admin)
    const allowImmediateTelegram =
      plan !== 'basico' || (await checkRateLimit('tg_admin_free_job_notify', 60000));

    if (telegramToken && adminDestination && allowImmediateTelegram) {
      let planLabel = '📋 Básico (Gratis - Pendiente de Moderación)';
      if (plan === 'destacado_basico') planLabel = '⭐ Destacado Básico (9€)';
      else if (plan === 'destacado_pro') planLabel = '⭐ Destado Pro (19€)';
      else if (plan === 'destacado_enterprise') planLabel = '⭐ Enterprise (49€)';

      // M09-035 & RGPD Art. 5.1.c: Cero envío de PII de contacto hacia Telegram; los datos completos quedan solo en MySQL y /admin.
      const companyDomain = escapeTelegramHtml((company_email.split('@')[1] || 'corporativo').toLowerCase());
      const moderationRef = escapeTelegramHtml(String(linkedJobId || 'revisar_admin'));

      const text = `💰 <b>NUEVA SOLICITUD DE OFERTA</b> 💰\n\n` +
        `📋 <b>Plan:</b> ${escapeTelegramHtml(planLabel)}\n` +
        `🏢 <b>Empresa:</b> ${escapeTelegramHtml(company_name)} (<code>@${companyDomain}</code>)\n` +
        `🔖 <b>Ref. moderación:</b> <code>${moderationRef}</code>\n\n` +
        `💼 <b>Puesto:</b> ${escapeTelegramHtml(job_title)}\n` +
        `📍 <b>Ubicación:</b> ${escapeTelegramHtml(job_location)}\n` +
        `💰 <b>Salario:</b> ${escapeTelegramHtml(job_salary || 'No indicado')}\n` +
        `🔗 <b>URL:</b> ${escapeTelegramHtml(cleanJobUrl)}\n\n` +
        `🛡️ <a href="https://portalempleoit.com/admin">Moderar en Panel Admin</a>`;

      const sent = await sendTelegramAdminMessage(text, {
        topic: 'business',
        parseMode: 'HTML',
        disableWebPagePreview: false,
      });
      if (!sent) {
        console.error("Error enviando notificación de Telegram (Solicitud de oferta).");
      }
    } else if (!adminDestination) {
      console.warn('[SECURITY] Destino Telegram Admin no configurado; no se envía solicitud de oferta al canal público para evitar filtración de PII corporativo.');
    }

    return { 
      message: plan === 'basico' 
        ? '¡Tu oferta de empleo ha sido recibida con éxito! Nuestro equipo la revisará y se activará en breve tras su validación.' 
        : '¡Solicitud enviada correctamente!', 
      success: true,
      redirectUrl: plan === 'basico' ? '/publicar-oferta?success=true&pending=true' : undefined
    };
  } catch (error: any) {
    try {
      await client.query('ROLLBACK');
    } catch {}
    console.error('Error guardando oferta patrocinada:', error);
    return { message: 'Hubo un error interno. Inténtalo más tarde.', success: false };
  } finally {
    client.release();
  }
}

export async function reactToJob(jobId: string, reactionType: 'like' | 'dislike') {
  if (!await verifyCsrfOrigin()) {
    return { success: false, error: 'Petición rechazada por política de seguridad de origen (CSRF).' };
  }

  if (!jobId || !['like', 'dislike'].includes(reactionType)) {
    return { success: false, error: 'Parámetros inválidos' };
  }

  // Validar formato del ID (UUID o numérico)
  if (!isValidJobId(jobId)) {
    return { success: false, error: 'Identificador de oferta inválido.' };
  }

  // Rate limiting anti-spam por IP + oferta (SEC-026)
  const clientIp = await getActionClientIp();
  if (!(await checkRateLimit(`reaction_${clientIp}_${jobId}`, 1000))) {
    return { success: false, error: 'Demasiadas solicitudes. Espera un momento.' };
  }

  const sessionUser = await getCurrentUser().catch(() => null);
  const ipHash = hashClientIp(clientIp);

  const client = await pool.connect();
  try {
    // CAND-019: Verificar que la oferta exista antes de registrar reacción
    const jobRes = await client.query('SELECT id FROM jobs WHERE id = $1 LIMIT 1', [jobId]);
    if (!jobRes.rows || jobRes.rows.length === 0) {
      return { success: false, error: 'La oferta no existe o ha caducado.' };
    }

    let nextUserReaction: 'like' | 'dislike' | null = reactionType;

    if (sessionUser) {
      const existing = await client.query(
        'SELECT id, reaction_type FROM job_reactions WHERE job_id = $1 AND user_id = $2 LIMIT 1',
        [jobId, sessionUser.id]
      );
      if (existing.rows && existing.rows.length > 0) {
        const prev = existing.rows[0];
        if (prev.reaction_type === reactionType) {
          await client.query('DELETE FROM job_reactions WHERE id = $1', [prev.id]);
          nextUserReaction = null;
        } else {
          await client.query('UPDATE job_reactions SET reaction_type = $1 WHERE id = $2', [reactionType, prev.id]);
        }
      } else {
        await client.query(
          'INSERT INTO job_reactions (job_id, reaction_type, user_id, client_ip_hash, created_at) VALUES ($1, $2, $3, $4, NOW())',
          [jobId, reactionType, sessionUser.id, ipHash]
        );
      }
    } else {
      const existing = await client.query(
        'SELECT id, reaction_type FROM job_reactions WHERE job_id = $1 AND client_ip_hash = $2 AND user_id IS NULL LIMIT 1',
        [jobId, ipHash]
      );
      if (existing.rows && existing.rows.length > 0) {
        const prev = existing.rows[0];
        if (prev.reaction_type === reactionType) {
          await client.query('DELETE FROM job_reactions WHERE id = $1', [prev.id]);
          nextUserReaction = null;
        } else {
          await client.query('UPDATE job_reactions SET reaction_type = $1 WHERE id = $2', [reactionType, prev.id]);
        }
      } else {
        await client.query(
          'INSERT INTO job_reactions (job_id, reaction_type, client_ip_hash, created_at) VALUES ($1, $2, $3, NOW())',
          [jobId, reactionType, ipHash]
        );
      }
    }

    const counts = await client.query(
      `SELECT
         SUM(CASE WHEN reaction_type = 'like' THEN 1 ELSE 0 END) AS likes,
         SUM(CASE WHEN reaction_type = 'dislike' THEN 1 ELSE 0 END) AS dislikes
       FROM job_reactions WHERE job_id = $1`,
      [jobId]
    );
    const row = counts.rows?.[0];
    const likes = parseInt(row?.likes || '0', 10);
    const dislikes = parseInt(row?.dislikes || '0', 10);
    try {
      await cacheInvalidateTag(`job-reactions:${jobId}`);
      await cacheSetJson(`job:reactions:${jobId}`, { likes, dislikes }, 120, [`job-reactions:${jobId}`]);
    } catch {}
    return {
      success: true,
      userReaction: nextUserReaction,
      likes,
      dislikes,
    };
  } catch (error: any) {
    console.error("Error guardando reacción:", error);
    return { success: false, error: 'Error interno al registrar la reacción.' };
  } finally {
    client.release();
  }
}

export async function getJobReactions(jobId: string) {
  if (!isValidJobId(jobId)) {
    return { likes: 0, dislikes: 0 };
  }
  const cacheKey = `job:reactions:${jobId}`;
  try {
    const cached = await cacheGetJson<{ likes: number; dislikes: number }>(cacheKey);
    if (cached && typeof cached.likes === 'number' && typeof cached.dislikes === 'number') {
      return cached;
    }
  } catch {}

  const client = await pool.connect();
  try {
    const res = await client.query(
      `SELECT 
         SUM(CASE WHEN reaction_type = 'like' THEN 1 ELSE 0 END) AS likes,
         SUM(CASE WHEN reaction_type = 'dislike' THEN 1 ELSE 0 END) AS dislikes
       FROM job_reactions WHERE job_id = $1`,
      [jobId]
    );
    const row = res.rows[0];
    const payload = {
      likes: parseInt(row?.likes || '0', 10),
      dislikes: parseInt(row?.dislikes || '0', 10)
    };
    try {
      await cacheSetJson(cacheKey, payload, 120, [`job-reactions:${jobId}`]);
    } catch {}
    return payload;
  } catch (error) {
    console.error("Error obteniendo reacciones:", error);
    return { likes: 0, dislikes: 0 };
  } finally {
    client.release();
  }
}

export async function getReferralStats(email: string, token?: string, kind: 'candidato' | 'reclutador' = 'candidato') {
  if (!email || !email.includes('@')) {
    return { count: 0, success: false, authenticated: false };
  }
  const cleanEmail = email.trim().toLowerCase();

  // Vector 13: Rate limiting estricto para evitar ataques de fuerza bruta y sondeo
  if (!(await checkRateLimit(`ref_stats_${cleanEmail}`, 10000))) {
    return { count: 0, success: false, authenticated: false };
  }

  // CAND-031 / CAND-023: Permitir sesión autenticada (user_session), cookie HttpOnly mágica o enlace mágico firmado
  const sessionUser = await getCurrentUser().catch(() => null);
  const magicEmail = await getCurrentMagicSessionEmail().catch(() => null);
  const cookieAuthenticated = Boolean(sessionUser && sessionUser.email.trim().toLowerCase() === cleanEmail);
  const magicCookieAuthenticated = Boolean(magicEmail && magicEmail === cleanEmail);
  const isAuthenticated =
    cookieAuthenticated ||
    magicCookieAuthenticated ||
    (token ? await verifySecureToken(cleanEmail, token) : false);
  if (!isAuthenticated) {
    return { count: 0, success: true, authenticated: false };
  }

  const client = await pool.connect();
  try {
    const res =
      kind === 'reclutador'
        ? await client.query(
            `SELECT COUNT(DISTINCT u.id) AS count
             FROM users u
             INNER JOIN subscribers s ON s.email = u.email
             WHERE s.referred_by = $1
               AND u.role IN ('company', 'recruiter')
               AND u.is_active = TRUE`,
            [cleanEmail]
          )
        : await client.query(
            `SELECT COUNT(*) AS count
             FROM subscribers
             WHERE referred_by = $1
               AND is_active = TRUE
               AND (status IS NULL OR status != 'erased')`,
            [cleanEmail]
          );
    const countValue = res.rows[0]?.count || 0;
    return { count: parseInt(String(countValue), 10), success: true, authenticated: true };
  } catch (error) {
    console.error("Error obteniendo estadísticas de referidos:", error);
    return { count: 0, success: false, authenticated: false };
  } finally {
    client.release();
  }
}

export async function submitCompanyReview(formData: FormData) {
  if (!await verifyCsrfOrigin()) {
    return { message: 'Petición rechazada por política de seguridad de origen (CSRF).', success: false };
  }

  const parsedReview = companyReviewSchema.safeParse({
    companySlug: String(formData.get('company_slug') ?? ''),
    rating: formData.get('rating') ?? '0',
    reviewText: String(formData.get('review_text') ?? ''),
    role: String(formData.get('role') ?? 'Anónimo'),
    pros: (formData.get('pros') as string | null) ?? '',
    cons: (formData.get('cons') as string | null) ?? '',
  });
  if (!parsedReview.success) {
    return {
      message: parsedReview.error.issues[0]?.message || 'Por favor, revisa los datos de la reseña.',
      success: false,
    };
  }
  const { companySlug, rating, reviewText, role } = parsedReview.data;
  const pros = parsedReview.data.pros ?? null;
  const cons = parsedReview.data.cons ?? null;

  const parseOptionalSubRating = (key: string): number | null => {
    const v = parseInt(formData.get(key) as string || '0', 10);
    return Number.isFinite(v) && v >= 1 && v <= 5 ? v : null;
  };
  const salaryRating = parseOptionalSubRating('salary_rating');
  const cultureRating = parseOptionalSubRating('culture_rating');
  const remoteRating = parseOptionalSubRating('remote_rating');
  const recommendsRaw = (formData.get('recommends') as string || '').trim().toLowerCase();
  const recommends = recommendsRaw === 'true' ? true : recommendsRaw === 'false' ? false : null;
  const guidelinesAccepted = formData.get('guidelines_accepted') === 'on' || formData.get('guidelines_accepted') === 'true';
  const privacyAccepted = formData.get('privacy_accepted') === 'on' || formData.get('privacy_accepted') === 'true';

  const reviewIp = await getActionClientIp();
  const reviewTurnstileOk = await verifyTurnstileToken(
    (formData.get('turnstileToken') || formData.get('cf-turnstile-response')) as string | null,
    reviewIp
  );
  if (!reviewTurnstileOk) {
    return { message: 'Verificación anti-bot inválida o ausente.', success: false };
  }

  if (!guidelinesAccepted) {
    return { message: 'Debes confirmar que tu opinión respeta las normas de la comunidad y no contiene datos personales ni difamaciones.', success: false };
  }

  if (!privacyAccepted) {
    return { message: 'Debes aceptar la Política de Privacidad para publicar tu reseña.', success: false };
  }

  // Prevención de Doxing y revelación de datos personales de terceros (RGPD Art. 6 / AEPD)
  const phonePattern = /(?:\+34|0034)?[6789]\d{8}/;
  const dniPattern = /\b\d{8}[A-HJ-NP-TV-Z]\b/i;
  const emailPattern = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/;
  const fullReviewContent = [reviewText, pros || '', cons || ''].join('\n');

  if (phonePattern.test(fullReviewContent) || dniPattern.test(fullReviewContent) || emailPattern.test(fullReviewContent)) {
    return {
      message: 'Por motivos de protección de datos (RGPD) y normas de la comunidad, no está permitido incluir números de teléfono, DNI o correos electrónicos en las opiniones públicas.',
      success: false
    };
  }

  const clientIp = await getActionClientIp();
  if (!(await checkRateLimit(`review_${clientIp}_${companySlug}`, 30000))) {
    return { message: 'Demasiadas reseñas en poco tiempo. Espera un momento.', success: false };
  }

  const client = await pool.connect();
  try {
    // R3-M09-010: Verificar que el company_slug exista en el catálogo real de empresas u ofertas
    const existsRes = await client.query(
      `SELECT 1 FROM companies WHERE slug = $1 LIMIT 1`,
      [companySlug]
    );
    if (!existsRes.rows || existsRes.rows.length === 0) {
      const jobExistsRes = await client.query(
        `SELECT 1 FROM jobs WHERE company_slug = $1 LIMIT 1`,
        [companySlug]
      );
      if (!jobExistsRes.rows || jobExistsRes.rows.length === 0) {
        return {
          message: 'No encontramos esta empresa en el directorio. Solo se admiten reseñas de empresas registradas.',
          success: false,
        };
      }
    }

    const normalizedReview = reviewText.trim().toLowerCase().replace(/\s+/g, ' ');
    const contentHash = crypto.createHash('sha256').update(normalizedReview).digest('hex');

    try {
      const dupRes = await client.query(
        `SELECT 1 FROM company_reviews
         WHERE company_slug = $1 AND content_hash = $2 AND created_at > NOW() - INTERVAL 30 DAY
         LIMIT 1`,
        [companySlug, contentHash]
      );
      if (dupRes.rows && dupRes.rows.length > 0) {
        return {
          message: 'Ya hemos registrado una reseña idéntica recientemente para esta empresa.',
          success: false,
        };
      }
    } catch (dupErr) {
      const errno = Number((dupErr as { errno?: number })?.errno || 0);
      const code = String((dupErr as { code?: string })?.code || '');
      if (errno !== 1054 && code !== 'ER_BAD_FIELD_ERROR') {
        throw dupErr;
      }
    }

    try {
      await client.query(
        `INSERT INTO company_reviews (company_slug, rating, salary_rating, culture_rating, remote_rating, recommends, pros, cons, review_text, content_hash, role, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, NOW())`,
        [companySlug, rating, salaryRating, cultureRating, remoteRating, recommends, pros, cons, reviewText, contentHash, role]
      );
    } catch (insertErr) {
      const errno = Number((insertErr as { errno?: number })?.errno || 0);
      const code = String((insertErr as { code?: string })?.code || '');
      if (errno !== 1054 && code !== 'ER_BAD_FIELD_ERROR') {
        throw insertErr;
      }
      await client.query(
        `INSERT INTO company_reviews (company_slug, rating, review_text, role, created_at)
         VALUES ($1, $2, $3, $4, NOW())`,
        [companySlug, rating, reviewText, role]
      );
    }
    revalidatePath(`/empresas/${companySlug}`);
    return { message: '¡Gracias por dejar tu reseña! 🚀 Se ha publicado con éxito.', success: true };
  } catch (error) {
    console.error('Error guardando reseña de empresa:', error);
    return { message: 'Hubo un error al guardar tu reseña.', success: false };
  } finally {
    client.release();
  }
}

export async function reportCompanyReview(formData: FormData) {
  if (!await verifyCsrfOrigin()) {
    return { message: 'Petición rechazada por política de seguridad de origen (CSRF).', success: false };
  }

  const goodFaith = formData.get('good_faith') === 'on' || formData.get('good_faith') === 'true';
  if (!goodFaith) {
    return { message: 'Debes declarar de buena fe la exactitud y veracidad de la información comunicada.', success: false };
  }

  const parsedReport = reviewReportSchema.safeParse({
    reviewId: formData.get('review_id') ?? '0',
    companySlug: String(formData.get('company_slug') ?? ''),
    reason: String(formData.get('reason') ?? ''),
    explanation: String(formData.get('explanation') ?? ''),
    reporterEmail: String(formData.get('reporter_email') ?? ''),
  });
  if (!parsedReport.success) {
    return {
      message: parsedReport.error.issues[0]?.message || 'Por favor, completa todos los campos requeridos para la notificación legal conforme al Art. 16 de la DSA.',
      success: false,
    };
  }
  const { reviewId, companySlug, reason, explanation, reporterEmail } = parsedReport.data;

  const clientIp = await getActionClientIp();
  const turnstileOk = await verifyTurnstileToken(
    (formData.get('turnstileToken') || formData.get('cf-turnstile-response')) as string | null,
    clientIp
  );
  if (!turnstileOk) {
    return { message: 'Verificación anti-bot inválida o ausente.', success: false };
  }

  if (!(await checkRateLimit(`report_review_${reporterEmail}`, 30000))) {
    return { message: 'Por favor, espera un momento antes de enviar otra notificación.', success: false };
  }

  const client = await pool.connect();
  try {
    await client.query(
      `INSERT INTO review_reports (review_id, company_slug, reason, explanation, reporter_email, status, created_at)
       VALUES ($1, $2, $3, $4, $5, 'pendiente_moderacion', NOW())`,
      [reviewId, companySlug, reason.slice(0, 100), explanation.slice(0, 2000), reporterEmail]
    );

    return {
      message: 'Notificación registrada con éxito. Conforme al Art. 16 de la DSA, nuestro equipo analizará la reseña con presteza y te remitirá la resolución al correo facilitado.',
      success: true,
    };
  } catch (error) {
    console.error('Error registrando reporte DSA de reseña:', error);
    return { message: 'Hubo un error al procesar tu notificación.', success: false };
  } finally {
    client.release();
  }
}

const getCompanyReviewsCached = cache(async (companySlug: string) => {
  if (!companySlug) return [];
  const client = await pool.connect();
  try {
    let res;
    try {
      res = await client.query(
        `SELECT id, rating, salary_rating, culture_rating, remote_rating, recommends, pros, cons, review_text, role, created_at 
         FROM company_reviews 
         WHERE company_slug = $1 AND (is_hidden IS NULL OR is_hidden = FALSE)
         ORDER BY created_at DESC
         LIMIT 100`,
        [companySlug]
      );
    } catch (err) {
      const errno = Number((err as { errno?: number })?.errno || 0);
      const code = String((err as { code?: string })?.code || '');
      if (errno !== 1054 && code !== 'ER_BAD_FIELD_ERROR') throw err;
      try {
        res = await client.query(
          `SELECT id, rating, review_text, role, created_at 
           FROM company_reviews 
           WHERE company_slug = $1 AND (is_hidden IS NULL OR is_hidden = FALSE)
           ORDER BY created_at DESC
           LIMIT 100`,
          [companySlug]
        );
      } catch (err2) {
        const errno2 = Number((err2 as { errno?: number })?.errno || 0);
        const code2 = String((err2 as { code?: string })?.code || '');
        if (errno2 !== 1054 && code2 !== 'ER_BAD_FIELD_ERROR') throw err2;
        res = await client.query(
          `SELECT id, rating, review_text, role, created_at 
           FROM company_reviews 
           WHERE company_slug = $1 
           ORDER BY created_at DESC
           LIMIT 100`,
          [companySlug]
        );
      }
    }
    return res.rows || [];
  } catch (error) {
    console.error("Error obteniendo reseñas de empresa:", error);
    return [];
  } finally {
    client.release();
  }
});

export async function getCompanyReviews(companySlug: string) {
  return getCompanyReviewsCached(companySlug);
}

export async function generateRecruiterLoginLink(email: string, turnstileToken?: string) {
  if (!await verifyCsrfOrigin()) {
    return { success: false, message: 'Petición rechazada por política de seguridad de origen (CSRF).' };
  }

  if (!email || !email.includes('@')) {
    return { success: false, message: 'Por favor, proporciona un correo válido.' };
  }

  const cleanEmail = email.trim().toLowerCase();

  // Vector 24 & SEC-2026-034: Turnstile + Rate limiting estricto anti-bombardeo de correos (IP + Email)
  const clientIp = await getActionClientIp();
  if (!(await verifyTurnstileToken(turnstileToken, clientIp))) {
    return { success: false, message: 'Verificación anti-bot inválida o ausente.' };
  }
  if (!(await checkRateLimit(`ip_recr_magic_${clientIp}`, 15000))) {
    return { success: false, message: 'Demasiadas solicitudes de acceso desde tu red. Espera unos segundos antes de volver a intentarlo.' };
  }
  if (!(await checkRateLimit(`recr_magic_${cleanEmail}`, 60000))) {
    return { success: false, message: 'Demasiadas solicitudes de acceso. Espera un minuto antes de volver a intentarlo.' };
  }

  const client = await pool.connect();
  try {
    // B2B-012 + M03-020: Emitir magic link a reclutadores con solicitudes patrocinadas, ofertas propias (incl. gratuitas) o afiliados
    const checkSponsored = await client.query(
      `SELECT (
         (SELECT COUNT(*) FROM sponsored_jobs WHERE LOWER(company_email) = $1 AND status IN ('aprobado', 'pendiente')) +
         (SELECT COUNT(*) FROM jobs WHERE LOWER(COALESCE(company_email, '')) = $1) +
         (SELECT COUNT(*) FROM recruiter_affiliates WHERE LOWER(recruiter_email) = $1)
       ) AS count`,
      [cleanEmail]
    );

    const totalJobs = parseInt(checkSponsored.rows[0]?.count || '0', 10);
    
    if (totalJobs === 0) {
      return { 
        success: true, 
        message: 'Si este correo figura en nuestros registros con ofertas activas, hemos enviado un enlace de acceso seguro a tu bandeja de entrada. Revisa tu correo (y la carpeta de spam).' 
      };
    }

    // Generar token seguro sin estado
    let token: string;
    try {
      token = generateSecureToken(cleanEmail);
    } catch (_e: any) {
      return { success: false, message: 'Configuración del servidor incompleta (CRON_SECRET).' };
    }
    
    const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || 'https://portalempleoit.com';
    const fullLoginUrl = `${baseUrl}/empresa-dashboard?email=${encodeURIComponent(cleanEmail)}&token=${token}`;
    await sendMagicLinkEmail(cleanEmail, fullLoginUrl, 'recruiter');

    return { 
      success: true, 
      message: 'Si este correo tiene ofertas activas, hemos enviado un enlace de acceso seguro a tu bandeja de entrada. Revisa tu correo (y la carpeta de spam).'
    };

  } catch (error) {
    console.error("Error generating recruiter login:", error);
    return { success: false, message: 'Ocurrió un error al procesar tu solicitud.' };
  } finally {
    client.release();
  }
}

export async function getRecruiterJobs(email?: string, token?: string) {
  let authedEmail: string | null = await getRecruiterSessionEmail();

  if (email && token) {
    const cleanEmail = email.trim().toLowerCase();
    if (!(await verifySecureToken(cleanEmail, token))) {
      return { success: false, error: 'Acceso no autorizado. El token no es válido o ha expirado.' };
    }
    // Vector 18 & SEC-2026-066: Consumir magic link de un solo uso y emitir sesión en cookie HttpOnly
    await revokeSecureToken(token);
    await setRecruiterSessionCookie(cleanEmail);
    authedEmail = cleanEmail;
  }

  if (!authedEmail) {
    return { success: false, error: 'Sesión no iniciada o expirada.' };
  }

  const client = await pool.connect();
  try {
    // Obtener solicitudes patrocinadas (pendientes o aprobadas) con referencia de sesión/factura
    let sponsoredRes: { rows: any[] };
    try {
      sponsoredRes = await client.query(
        `SELECT id, company_name, job_title, plan, status, stripe_session_id, stripe_invoice_id, created_at 
         FROM sponsored_jobs 
         WHERE company_email = $1 
         ORDER BY created_at DESC`,
        [authedEmail]
      );
    } catch {
      sponsoredRes = await client.query(
        `SELECT id, company_name, job_title, plan, status, created_at 
         FROM sponsored_jobs 
         WHERE company_email = $1 
         ORDER BY created_at DESC`,
        [authedEmail]
      );
    }

    // SEC-2026-030 + M03-020: Vincular ofertas patrocinadas aprobadas Y vacantes gratuitas propias por company_email
    let jobsList: any[] = [];
    try {
      const jobsQuery = `
        SELECT DISTINCT j.id, j.title, j.title_es, j.company, j.location, j.plan, j.is_featured, j.featured_expires_at, j.created_at, j.is_active, j.archived_reason, j.moderation_status,
          COALESCE(j.impressions_count, 0) AS impressions_count,
          COALESCE(j.clicks_count, 0) AS clicks_count
        FROM jobs j
        LEFT JOIN sponsored_jobs s
          ON ((s.job_id IS NOT NULL AND j.id = s.job_id) OR (s.job_id IS NULL AND j.url_source = s.job_url))
        WHERE LOWER(COALESCE(j.company_email, '')) = $1
           OR (LOWER(s.company_email) = $1 AND s.status = 'aprobado')
        ORDER BY j.created_at DESC
      `;
      const jRes = await client.query(jobsQuery, [authedEmail]);
      jobsList = jRes.rows || [];
    } catch {
      const fallbackQuery = `
        SELECT DISTINCT j.id, j.title, j.company, j.location, j.plan, j.is_featured, j.created_at, j.is_active, 'auto_scraper' AS moderation_status,
          0 AS impressions_count, 0 AS clicks_count
        FROM jobs j
        LEFT JOIN sponsored_jobs s ON j.url_source = s.job_url
        WHERE LOWER(COALESCE(j.company_email, '')) = $1
           OR (LOWER(s.company_email) = $1 AND s.status = 'aprobado')
        ORDER BY j.created_at DESC
      `;
      const jRes = await client.query(fallbackQuery, [authedEmail]);
      jobsList = jRes.rows || [];
    }

    // M03-018 & R3-M09-024: Serie temporal diaria 30d usando rutas exactas indexadas (sin LIKE '/job/%-...')
    let dailySeries: Array<{ date: string; views: number; clicks: number }> = [];
    let benchmarkCtr = 0;
    try {
      if (jobsList.length > 0) {
        const pathSet = new Set<string>();
        for (const j of jobsList.slice(0, 25)) {
          const idStr = String(j.id || '').trim();
          if (!idStr) continue;
          pathSet.add(`/job/${getJobSlug(j)}`);
          pathSet.add(`/job/${idStr}`);
        }
        const exactPaths = Array.from(pathSet).slice(0, 50);
        if (exactPaths.length > 0) {
          const inPlaceholders = exactPaths.map((_, idx) => `$${idx + 1}`).join(', ');
          const tsRes = await client.query(
            `SELECT DATE_FORMAT(metric_date, '%Y-%m-%d') AS date,
                    COALESCE(SUM(views), 0) AS views,
                    COALESCE(SUM(apply_clicks), 0) AS clicks
             FROM analytics_daily_pages
             WHERE route_group = 'job'
               AND metric_date >= DATE_SUB(CURDATE(), INTERVAL 30 DAY)
               AND path IN (${inPlaceholders})
             GROUP BY metric_date
             ORDER BY metric_date ASC`,
            exactPaths
          );
          dailySeries = (tsRes.rows || []).map((r: any) => ({
            date: String(r.date),
            views: Number(r.views || 0),
            clicks: Number(r.clicks || 0),
          }));
        }
      }
      const benchRes = await client.query(
        `SELECT COALESCE(SUM(views), 0) AS views, COALESCE(SUM(apply_clicks), 0) AS clicks
         FROM analytics_daily_pages
         WHERE route_group = 'job'
           AND metric_date >= DATE_SUB(CURDATE(), INTERVAL 30 DAY)`
      );
      const bViews = Number(benchRes.rows?.[0]?.views || 0);
      const bClicks = Number(benchRes.rows?.[0]?.clicks || 0);
      benchmarkCtr = bViews > 0 ? Number(((bClicks / bViews) * 100).toFixed(2)) : 3.2;
    } catch {
      benchmarkCtr = 3.2;
    }

    return { 
      success: true, 
      email: authedEmail,
      jobs: jobsList, 
      sponsoredJobs: sponsoredRes.rows || [],
      dailySeries,
      benchmarkCtr,
    };

  } catch (error) {
    console.error("Error fetching recruiter jobs:", error);
    return { success: false, error: 'Error cargando las ofertas de empleo.' };
  } finally {
    client.release();
  }
}

export async function getRecruiterAffiliateSession() {
  const authedEmail = await getRecruiterSessionEmail();
  if (!authedEmail) {
    return { authenticated: false as const };
  }
  const client = await pool.connect();
  try {
    const checkRes = await client.query(
      'SELECT affiliate_code FROM recruiter_affiliates WHERE recruiter_email = $1 LIMIT 1',
      [authedEmail]
    );
    if (!checkRes.rows || checkRes.rows.length === 0) {
      return { authenticated: true as const, email: authedEmail, code: null, referrals: [] };
    }
    const statsRes = await client.query(
      'SELECT referred_company_name, plan, commission_cents, commission_paid, payout_requested_at, created_at FROM recruiter_affiliates WHERE recruiter_email = $1 AND referred_company_name IS NOT NULL ORDER BY created_at DESC',
      [authedEmail]
    ).catch(async () =>
      client.query(
        'SELECT referred_company_name, plan, commission_cents, commission_paid, created_at FROM recruiter_affiliates WHERE recruiter_email = $1 AND referred_company_name IS NOT NULL ORDER BY created_at DESC',
        [authedEmail]
      ).catch(async () =>
        client.query(
          'SELECT referred_company_name, commission_paid, created_at FROM recruiter_affiliates WHERE recruiter_email = $1 AND referred_company_name IS NOT NULL',
          [authedEmail]
        )
      )
    );
    return {
      authenticated: true as const,
      email: authedEmail,
      code: String(checkRes.rows[0].affiliate_code),
      referrals: statsRes.rows || [],
    };
  } catch {
    return { authenticated: false as const };
  } finally {
    client.release();
  }
}

/**
 * M03-014: Obtiene borrador de una vacante del reclutador autenticado para clonarla (?clone=).
 */
export async function getRecruiterJobDraft(jobId: string) {
  const authedEmail = await getRecruiterSessionEmail();
  const cleanId = (jobId || '').trim();
  if (!authedEmail || !cleanId || !isValidJobId(cleanId)) {
    return { success: false as const, error: 'Sesión no autorizada o vacante inválida.' };
  }
  const client = await pool.connect();
  try {
    const res = await client.query(
      `SELECT j.id, j.title, j.company, j.location, j.salary, j.description_snippet, j.url_source, j.category,
              s.company_email, s.company_phone, s.company_nif, s.company_fiscal_address, s.plan
       FROM jobs j
       INNER JOIN sponsored_jobs s
         ON ((s.job_id IS NOT NULL AND j.id = s.job_id) OR (s.job_id IS NULL AND j.url_source = s.job_url))
       WHERE j.id = $1 AND LOWER(s.company_email) = $2 AND s.status = 'aprobado'
       LIMIT 1`,
      [cleanId, authedEmail]
    );
    const row = res.rows?.[0];
    if (!row) {
      return { success: false as const, error: 'No se encontró la vacante solicitada.' };
    }
    return {
      success: true as const,
      draft: {
        company_name: String(row.company || ''),
        company_nif: String(row.company_nif || ''),
        company_fiscal_address: String(row.company_fiscal_address || ''),
        company_email: String(row.company_email || authedEmail),
        company_phone: String(row.company_phone || ''),
        job_title: String(row.title || ''),
        job_location: String(row.location || ''),
        job_salary: String(row.salary || ''),
        job_description: String(row.description_snippet || ''),
        job_url: String(row.url_source || ''),
        category: String(row.category || 'Otros'),
      },
    };
  } catch {
    return { success: false as const, error: 'Error cargando borrador.' };
  } finally {
    client.release();
  }
}

/**
 * M03-017: Permite pausar/marcar como cubierta o reactivar una oferta propia del reclutador.
 */
export async function toggleRecruiterJobStatus(jobId: string, active: boolean) {
  if (!(await verifyCsrfOrigin())) {
    return { success: false, error: 'Origen no autorizado.' };
  }
  const authedEmail = await getRecruiterSessionEmail();
  const cleanId = (jobId || '').trim();
  if (!authedEmail || !cleanId || !isValidJobId(cleanId)) {
    return { success: false, error: 'Sesión expirada o parámetro inválido.' };
  }
  const client = await pool.connect();
  try {
    const ownRes = await client.query(
      `SELECT j.id, j.moderation_status, j.created_at
       FROM jobs j
       INNER JOIN sponsored_jobs s
         ON ((s.job_id IS NOT NULL AND j.id = s.job_id) OR (s.job_id IS NULL AND j.url_source = s.job_url))
       WHERE j.id = $1 AND LOWER(s.company_email) = $2 AND s.status = 'aprobado'
       LIMIT 1`,
      [cleanId, authedEmail]
    );
    const jobRow = ownRes.rows?.[0];
    if (!jobRow) {
      return { success: false, error: 'Oferta no encontrada o sin permisos.' };
    }
    if (active) {
      if (jobRow.moderation_status === 'flagged_ai' || jobRow.moderation_status === 'manual_rejected') {
        return { success: false, error: 'La vacante fue rechazada por moderación y no puede reactivarse.' };
      }
      const createdAtMs = new Date(jobRow.created_at).getTime();
      if (Number.isFinite(createdAtMs) && Date.now() - createdAtMs > 45 * 24 * 60 * 60 * 1000) {
        return { success: false, error: 'Oferta expirada (>45 días). Usa Renovar 1 clic o duplica la vacante.' };
      }
    }

    await client.query(
      `UPDATE jobs
       SET is_active = $2,
           archived_reason = CASE WHEN $2 THEN NULL ELSE 'filled_by_recruiter' END
       WHERE id = $1`,
      [cleanId, Boolean(active)]
    );
    await cacheInvalidateTag('jobs:list').catch(() => {});
    try {
      revalidateTag('jobs:list');
      revalidatePath('/');
      revalidatePath('/empresa-dashboard');
    } catch {}
    return { success: true, isActive: Boolean(active) };
  } catch (err) {
    console.error('[toggleRecruiterJobStatus] Error:', err);
    return { success: false, error: 'No se pudo actualizar el estado de la oferta.' };
  } finally {
    client.release();
  }
}

/**
 * M03-048: Solicitud de liquidación de comisiones de afiliado B2B (>= 20 € = 2000 céntimos).
 */
export async function requestAffiliatePayout(payoutMethod: string) {
  if (!(await verifyCsrfOrigin())) {
    return { success: false, error: 'Origen no autorizado.' };
  }
  const authedEmail = await getRecruiterSessionEmail();
  if (!authedEmail) {
    return { success: false, error: 'Debes iniciar sesión como afiliado.' };
  }
  if (!(await checkRateLimit(`aff_payout_${authedEmail}`, 60_000))) {
    return { success: false, error: 'Ya enviaste una solicitud recientemente. Espera un minuto.' };
  }
  const cleanMethod = (payoutMethod || '').trim().slice(0, 120);
  if (cleanMethod.length < 4) {
    return { success: false, error: 'Indica un método o referencia válida para la liquidación (IBAN / PayPal / Factura).' };
  }
  const client = await pool.connect();
  try {
    const sumRes = await client.query(
      `SELECT MAX(affiliate_code) AS code,
              COALESCE(SUM(CASE WHEN commission_paid = FALSE THEN commission_cents ELSE 0 END), 0) AS pending_cents
       FROM recruiter_affiliates
       WHERE recruiter_email = $1 AND referred_company_name IS NOT NULL`,
      [authedEmail]
    );
    const pendingCents = Number(sumRes.rows?.[0]?.pending_cents || 0);
    const affCode = String(sumRes.rows?.[0]?.code || 'RECR');
    if (pendingCents < 2000) {
      return { success: false, error: 'El importe mínimo para solicitar liquidación es de 20,00 €.' };
    }
    try {
      await client.query(
        `UPDATE recruiter_affiliates
         SET payout_requested_at = COALESCE(payout_requested_at, NOW()),
             payout_method_note = $2
         WHERE recruiter_email = $1 AND referred_company_name IS NOT NULL AND commission_paid = FALSE`,
        [authedEmail, cleanMethod]
      );
    } catch (updErr: any) {
      const isMissingColumn = updErr?.code === 'ER_BAD_FIELD_ERROR' || updErr?.errno === 1054;
      if (!isMissingColumn) throw updErr;
      await client.query(
        `UPDATE recruiter_affiliates
         SET payout_requested_at = COALESCE(payout_requested_at, NOW())
         WHERE recruiter_email = $1 AND referred_company_name IS NOT NULL AND commission_paid = FALSE`,
        [authedEmail]
      );
    }
    // R3-M09-024: Nunca enviar IBAN/PayPal/PII a Telegram; solo código escapado e importe
    await sendTelegramAdminMessage(
      `💸 <b>SOLICITUD DE LIQUIDACIÓN AFILIADO B2B</b>\n🏷️ <b>Código:</b> ${escapeTelegramHtml(affCode)}\n💶 <b>Pendiente:</b> ${(pendingCents / 100).toFixed(2)} €\n🔒 <i>Referencia de pago guardada en /admin (sin PII en Telegram).</i>`,
      { topic: 'business', parseMode: 'HTML' }
    ).catch(() => {});
    return {
      success: true,
      message: 'Solicitud de liquidación registrada. Nuestro equipo procesará el pago en menos de 72h laborables.',
    };
  } catch {
    return { success: false, error: 'No se pudo registrar la solicitud de liquidación.' };
  } finally {
    client.release();
  }
}

/**
 * Registra o recupera el código de afiliado para un reclutador (cookie HttpOnly, SEC-2026-066).
 */
export async function registerRecruiterAffiliate(email: string, token?: string, turnstileToken?: string) {
  if (!await verifyCsrfOrigin()) {
    return { success: false, error: 'Petición rechazada por política de seguridad de origen (CSRF).' };
  }

  const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
  const cookieEmail = await getRecruiterSessionEmail();
  const cleanEmail = ((email || '').trim().toLowerCase()) || cookieEmail || '';
  if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail) || cleanEmail.length > 254) {
    return { success: false, error: 'Por favor, proporciona un correo válido.' };
  }

  // SEC-023 & SEC-2026-034 & SEC-2026-066: Cookie HttpOnly coincidente o magic link válido
  const clientIp = await getActionClientIp();
  const cookieValid = Boolean(cookieEmail && cookieEmail === cleanEmail);
  const tokenValid = !cookieValid && token ? await verifySecureToken(cleanEmail, token) : false;
  const isAuthenticated = cookieValid || tokenValid;

  if (!isAuthenticated && !(await verifyTurnstileToken(turnstileToken, clientIp))) {
    return { success: false, error: 'Verificación anti-bot inválida o ausente.' };
  }
  if (!(await checkRateLimit(`ip_affiliate_reg_${clientIp}`, 15000))) {
    return { success: false, error: 'Demasiadas solicitudes desde tu red. Espera unos segundos antes de intentarlo de nuevo.' };
  }
  if (!(await checkRateLimit(`affiliate_reg_${cleanEmail}`, 30000))) {
    return { success: false, error: 'Demasiadas solicitudes para este correo. Espera unos segundos antes de intentarlo de nuevo.' };
  }

  if (!isAuthenticated) {
    try {
      const magicToken = generateSecureToken(cleanEmail);
      const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || 'https://portalempleoit.com';
      const fullLoginUrl = `${baseUrl}/afiliados-empresa?email=${encodeURIComponent(cleanEmail)}&token=${magicToken}`;
      await sendMagicLinkEmail(cleanEmail, fullLoginUrl, 'recruiter');
    } catch (mailErr) {
      console.error("Error enviando enlace seguro de afiliado:", mailErr);
    }

    return {
      success: false,
      error: 'Te hemos enviado un enlace de confirmación a tu correo. Haz clic en el enlace para verificar tu identidad y acceder a tu panel y código de afiliado.',
      requiresAuth: true,
    };
  }

  // Consumir el enlace mágico de un solo uso y persistir sesión HttpOnly si entró por token
  if (tokenValid && token) {
    await revokeSecureToken(token);
    await setRecruiterSessionCookie(cleanEmail);
  }

  const client = await pool.connect();

  try {
    // 1. Comprobar si ya está registrado
    const checkRes = await client.query(
      "SELECT affiliate_code FROM recruiter_affiliates WHERE recruiter_email = $1 LIMIT 1",
      [cleanEmail]
    );

    if (checkRes.rows && checkRes.rows.length > 0) {
      const code = checkRes.rows[0].affiliate_code;
      const statsRes = await client.query(
        "SELECT referred_company_name, plan, commission_cents, commission_paid, created_at FROM recruiter_affiliates WHERE recruiter_email = $1 AND referred_company_name IS NOT NULL ORDER BY created_at DESC",
        [cleanEmail]
      ).catch(async () =>
        client.query(
          "SELECT referred_company_name, commission_paid, created_at FROM recruiter_affiliates WHERE recruiter_email = $1 AND referred_company_name IS NOT NULL",
          [cleanEmail]
        )
      );
      const referrals = statsRes.rows || [];

      return {
        success: true,
        code,
        referrals,
        authenticated: true,
      };
    }

    // 2. Si no existe, crear un nuevo código criptográficamente seguro de afiliado (idempotente ante concurrencia B2B-015)
    const randomSuffix = crypto.randomBytes(4).toString('hex').toUpperCase();
    const newCode = `RECR-${randomSuffix}`;

    try {
      await client.query(
        "INSERT INTO recruiter_affiliates (recruiter_email, affiliate_code) VALUES ($1, $2)",
        [cleanEmail, newCode]
      );
      return {
        success: true,
        code: newCode,
        referrals: [],
        authenticated: true,
      };
    } catch (insErr: any) {
      const errMsg = (insErr?.message || '').toLowerCase();
      if (errMsg.includes('duplicate') || errMsg.includes('1062') || errMsg.includes('er_dup_entry')) {
        const retryRes = await client.query(
          "SELECT affiliate_code FROM recruiter_affiliates WHERE recruiter_email = $1 LIMIT 1",
          [cleanEmail]
        );
        if (retryRes.rows?.[0]?.affiliate_code) {
          return {
            success: true,
            code: String(retryRes.rows[0].affiliate_code),
            referrals: [],
            authenticated: true,
          };
        }
      }
      throw insErr;
    }

  } catch (error) {
    console.error("Error en registerRecruiterAffiliate:", error);
    return { success: false, error: 'Error procesando tu solicitud de afiliado.' };
  } finally {
    client.release();
  }
}

// SEC-2026-032: validateCandidateToken movida a @/lib/magicTokens sin exportación 'use server'

export async function getSubscriberPreferences(email: string, token: string) {
  if (!(await verifyCsrfOrigin())) {
    return { success: false, error: 'Petición rechazada por política de seguridad de origen (CSRF).' };
  }
  const validation = await validateCandidateToken(email, token);
  if (!validation.success) return { success: false, error: 'No autorizado' };
  
  // Vector 18: Anti-replay. El enlace recibido en el correo se revoca de inmediato para que sea de un solo uso
  await revokeSecureToken(token);
  // Se genera un nuevo token de sesión de corta duración para las acciones del usuario
  const sessionToken = generateSecureToken(email);

  const client = await pool.connect();
  try {
    const res = await client.query(
      "SELECT email, tech_keywords, location_pref, frequency, tech_keywords_json FROM subscribers WHERE email = $1 LIMIT 1",
      [email.trim().toLowerCase()]
    );
    return { success: true, subscriber: res.rows[0], sessionToken };
  } catch (error: any) {
    console.error('Error obteniendo preferencias de suscriptor:', error);
    return { success: false, error: 'Error al consultar las preferencias del suscriptor.' };
  } finally {
    client.release();
  }
}

export async function updateSubscriberPreferences(
  email: string, 
  token: string, 
  techKeywords: string, 
  locationPref: string, 
  frequency: string, 
  techKeywordsJson: string,
  minSalaryPref?: number | null
) {
  if (!await verifyCsrfOrigin()) {
    return { success: false, error: 'Petición rechazada por política de seguridad de origen (CSRF).' };
  }

  const cleanEmail = email.trim().toLowerCase();
  const magicEmail = await getCurrentMagicSessionEmail().catch(() => null);
  let nextSessionToken: string | undefined;
  if (magicEmail && magicEmail === cleanEmail) {
    const checkClient = await pool.connect();
    try {
      const subRes = await checkClient.query(
        "SELECT 1 FROM subscribers WHERE email = $1 AND is_active = TRUE AND (status IS NULL OR status != 'erased') LIMIT 1",
        [cleanEmail]
      );
      if (!subRes.rows || subRes.rows.length === 0) {
        return { success: false, error: 'Tu suscripción no está activa o fue dada de baja.' };
      }
    } finally {
      checkClient.release();
    }
  } else {
    const validation = await validateCandidateToken(cleanEmail, token);
    if (!validation.success) return { success: false, error: 'No autorizado' };
    const consumed = await consumeSecureToken(cleanEmail, token);
    if (!consumed) return { success: false, error: 'No autorizado' };
    nextSessionToken = generateSecureToken(cleanEmail);
  }
  
  // Validación Zod y cotas estrictas de longitud/estructura (M09-026)
  const parsedPrefs = subscriberPreferencesSchema.safeParse({
    techKeywords: techKeywords || '',
    locationPref: locationPref || '',
    frequency: frequency || 'weekly',
  });
  if (!parsedPrefs.success) {
    return { success: false, error: 'Parámetros de preferencias inválidos.' };
  }
  const { techKeywords: cleanTech, locationPref: cleanLocation, frequency: cleanFreq } = parsedPrefs.data;

  let validJson: string | null = null;
  if (techKeywordsJson) {
    if (Buffer.byteLength(techKeywordsJson, 'utf8') > 2048) {
      return { success: false, error: 'El filtro estructurado supera el tamaño máximo permitido (2 KB).' };
    }
    try {
      const parsedRaw = JSON.parse(techKeywordsJson);
      const checkedJson = techKeywordsJsonSchema.safeParse(parsedRaw);
      if (!checkedJson.success) {
        return { success: false, error: 'Estructura de filtros JSON no válida.' };
      }
      validJson = JSON.stringify(checkedJson.data);
    } catch {
      return { success: false, error: 'Formato JSON de filtros inválido.' };
    }
  }

  const cleanMinSalary =
    typeof minSalaryPref === 'number' && Number.isFinite(minSalaryPref) && minSalaryPref >= 0 && minSalaryPref <= 300000
      ? Math.floor(minSalaryPref)
      : minSalaryPref === null
        ? null
        : undefined;

  const client = await pool.connect();
  try {
    try {
      if (cleanMinSalary !== undefined) {
        await client.query(
          `UPDATE subscribers 
           SET tech_keywords = $1, location_pref = $2, frequency = $3, tech_keywords_json = $4, min_salary_pref = $5
           WHERE email = $6`,
          [cleanTech, cleanLocation, cleanFreq, validJson, cleanMinSalary, email.trim().toLowerCase()]
        );
      } else {
        await client.query(
          `UPDATE subscribers 
           SET tech_keywords = $1, location_pref = $2, frequency = $3, tech_keywords_json = $4
           WHERE email = $5`,
          [cleanTech, cleanLocation, cleanFreq, validJson, email.trim().toLowerCase()]
        );
      }
    } catch {
      await client.query(
        `UPDATE subscribers 
         SET tech_keywords = $1, location_pref = $2, frequency = $3
         WHERE email = $4`,
        [cleanTech, cleanLocation, cleanFreq, email.trim().toLowerCase()]
      );
    }
    const updatedSkillList = cleanTech.split(',').map((s: string) => s.trim()).filter(Boolean);
    await syncSubscriberSkills(client, cleanEmail, updatedSkillList);
    return { success: true, sessionToken: nextSessionToken };
  } catch (error: any) {
    console.error('Error actualizando preferencias de suscriptor:', error);
    return { success: false, error: 'Error al actualizar las preferencias de suscriptor.' };
  } finally {
    client.release();
  }
}

export async function generateCandidateLoginLink(email: string, turnstileToken?: string) {
  if (!await verifyCsrfOrigin()) {
    return { success: false, message: 'Petición rechazada por política de seguridad de origen (CSRF).' };
  }
  if (!email || !email.includes('@')) {
    return { success: false, message: 'Por favor, proporciona un correo válido.' };
  }
  const cleanEmail = email.trim().toLowerCase();

  // Vector 24 & SEC-2026-034: Turnstile + Rate limiting estricto anti-bombardeo (IP + Email)
  const clientIp = await getActionClientIp();
  if (!(await verifyTurnstileToken(turnstileToken, clientIp))) {
    return { success: false, message: 'Verificación anti-bot inválida o ausente.' };
  }
  if (!(await checkRateLimit(`ip_cand_magic_${clientIp}`, 15000))) {
    return { success: false, message: 'Demasiadas solicitudes de acceso desde tu red. Espera unos segundos antes de volver a intentarlo.' };
  }
  if (!(await checkRateLimit(`cand_magic_${cleanEmail}`, 60000))) {
    return { success: false, message: 'Demasiadas solicitudes de acceso. Espera un minuto antes de volver a intentarlo.' };
  }

  const client = await pool.connect();
  try {
    const res = await client.query("SELECT email FROM subscribers WHERE email = $1 LIMIT 1", [cleanEmail]);
    if (!res.rows || res.rows.length === 0) {
      return { 
        success: true, 
        message: 'Si este correo está registrado en nuestro boletín, hemos enviado un enlace de acceso seguro a tu bandeja de entrada. Revisa tu correo (y la carpeta de spam).' 
      };
    }
    
    let token: string;
    try {
      token = generateSecureToken(cleanEmail);
    } catch (_e: any) {
      return { success: false, message: 'Configuración del servidor incompleta.' };
    }
    
    const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || 'https://portalempleoit.com';
    const fullLoginUrl = `${baseUrl}/mi-perfil?email=${encodeURIComponent(cleanEmail)}&token=${token}`;
    await sendMagicLinkEmail(cleanEmail, fullLoginUrl, 'candidate');

    return { 
      success: true, 
      message: 'Si este correo está registrado en nuestro boletín, hemos enviado un enlace de acceso seguro a tu bandeja de entrada. Revisa tu correo (y la carpeta de spam).' 
    };
  } catch (_error) {
    return { success: false, message: 'Ocurrió un error al procesar tu solicitud.' };
  } finally {
    client.release();
  }
}


