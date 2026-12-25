import { NextResponse } from 'next/server';
import { revalidatePath, revalidateTag } from 'next/cache';
import type Stripe from 'stripe';
import stripe from '@/lib/stripe';
import pool from '@/lib/db';
import { generateReportToken } from '@/lib/reportToken';
import { logSecurityEvent } from '@/lib/securityLogger';
import { requestGoogleIndexing } from '@/lib/googleIndexing';
import { submitUrlsToIndexNow } from '@/lib/indexNow';
import { getJobSlug, slugify } from '@/lib/slug';
import { categoryToSectorSlug } from '@/lib/sectorParser';
import { getJobSourcePolicy } from '@/lib/sourcePolicy';
import { BASE_URL } from '@/lib/constants';
import { sendTransactionalEmail } from '@/lib/emailSender';
import { sendTelegramAdminMessage } from '@/lib/telegramAdmin';
import {
  mapStripeMetadataToProductLine,
  recordPaymentLedgerEntry,
} from '@/lib/paymentsLedger';
import {
  DISPLAY_BANNER_MONTHLY_AMOUNT_CENTS,
  getExpectedJobPackAmountCents,
  getExpectedJobPlanAmountCents,
  getExpectedMarketReportAmountCents,
  getExpectedPremiumCandidateAmountCents,
  getJobPackConfig,
  isValidCheckoutPaidAmount,
  isValidPaidAmount,
  NEWSLETTER_SPONSOR_AMOUNT_CENTS,
} from '@/lib/pricingPlans';
import { execLocalRedisCommands } from '@/lib/rate-limit';

const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

/**
 * Normaliza una dirección de correo eliminando tags de subaddressing (+tag)
 * y unificando el dominio para prevenir fraude de auto-comisión con alias.
 */
function getCanonicalEmail(email: string): string {
  if (!email || !email.includes('@')) return '';
  const [local, domain] = email.toLowerCase().trim().split('@');
  let cleanLocal = local.split('+')[0];
  if (domain === 'gmail.com' || domain === 'googlemail.com') {
    cleanLocal = cleanLocal.replace(/\./g, '');
  }
  return `${cleanLocal}@${domain}`;
}

/**
 * RGPD Art. 5.1.c y Art. 32: Enmascaramiento de correos en registros de servidor para prevenir fugas de PII
 */
function maskEmail(email: string): string {
  if (!email || !email.includes('@')) return '***';
  const [user, domain] = email.split('@');
  const visible = user.slice(0, 2);
  return `${visible}***@${domain}`;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export async function POST(request: Request) {
  const body = await request.text();
  const sig = request.headers.get('stripe-signature');

  if (!sig || !webhookSecret) {
    return NextResponse.json({ error: 'Falta la firma de Stripe o el Webhook Secret' }, { status: 400 });
  }

  let event: Stripe.Event;

  try {
    event = stripe.webhooks.constructEvent(body, sig, webhookSecret);
  } catch (err: any) {
    await logSecurityEvent('SECURITY_CRITICAL', 'stripe_webhook_invalid_signature', { message: err?.message });
    console.error(`❌ Error de verificación de Webhook: ${err.message}`);
    return NextResponse.json({ error: `Error de Webhook: ${err.message}` }, { status: 400 });
  }

  // SEC-034: Idempotencia atómica estricta mediante PRIMARY KEY en stripe_processed_events (sin DDL en runtime)
  const eventClient = await pool.connect();
  try {
    const insertRes = await eventClient.query(
      "INSERT INTO stripe_processed_events (event_id, event_type, created_at) VALUES ($1, $2, NOW())",
      [event.id, event.type]
    );
    if (insertRes.rowCount !== 1) {
      console.error(`Error inesperado al registrar idempotencia para evento ${event.id}: rowCount=${insertRes.rowCount}`);
      return NextResponse.json({ error: 'Error de base de datos registrando idempotencia' }, { status: 500 });
    }
  } catch (dupErr: any) {
    const errMsg = (dupErr?.message || '').toLowerCase();
    if (
      errMsg.includes('duplicate') ||
      errMsg.includes('1062') ||
      errMsg.includes('er_dup_entry') ||
      errMsg.includes('unique')
    ) {
      console.log(`ℹ️ Evento Stripe ${event.id} ya procesado previamente. Retornando 200 OK.`);
      return NextResponse.json({ received: true, deduplicated: true });
    }
    console.error('Error registrando idempotencia de evento Stripe:', dupErr);
    return NextResponse.json({ error: 'Error de base de datos registrando idempotencia' }, { status: 500 });
  } finally {
    eventClient.release();
  }

  // 1. Manejo de pagos completados (Inmediatos o confirmación de Asíncronos)
  if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') {
    const session = event.data.object as Stripe.Checkout.Session;

    // Vulnerabilidad 1: Comprobar explícitamente que el estado del pago sea 'paid'
    // Para métodos asíncronos (SEPA, transferencias, Boleto), checkout.session.completed llega como 'unpaid'
    if (session.payment_status !== 'paid') {
      console.log(`⏳ Sesión ${session.id} pendiente de cobro efectivo (payment_status: ${session.payment_status}). Esperando confirmación.`);
      return NextResponse.json({ received: true });
    }

    // VULN-07: Comprobación estricta de divisa (requiere explícitamente 'eur' y previene valores nulos/manipulados)
    // VULN-04: Retornar HTTP 200 para evitar tormenta de reintentos infinitos de Stripe ante pagos inválidos
    if (!session.currency || session.currency.toLowerCase() !== 'eur') {
      console.warn(`⚠️ Moneda no admitida o ausente (${session.currency}) en la sesión ${session.id}. Se requiere EUR.`);
      return NextResponse.json({ received: true, status: 'rejected_unauthorized_currency' });
    }

    const type = session.metadata?.type;

    // --- Caso A: Patrocinio directo de Newsletter ---
    if (type === 'newsletter_sponsor') {
      const sponsorId = session.metadata?.sponsorId;
      // VULN-04 & SEC-2026-029 & M03-009: Validar importe considerando códigos promocionales
      if (
        !isValidCheckoutPaidAmount({
          amountTotal: session.amount_total,
          amountSubtotal: session.amount_subtotal,
          amountDiscount: session.total_details?.amount_discount,
          expectedMinCents: NEWSLETTER_SPONSOR_AMOUNT_CENTS,
        })
      ) {
        await logSecurityEvent('SECURITY_CRITICAL', 'stripe_underpaid_session', {
          sessionId: session.id,
          type: 'newsletter_sponsor',
          sponsorId: sponsorId || null,
          amountTotal: session.amount_total,
          expectedAmount: NEWSLETTER_SPONSOR_AMOUNT_CENTS,
        });
        return NextResponse.json({ received: true, status: 'rejected_underpaid' });
      }

      if (sponsorId) {
        console.log(`💎 Pago verificado para Patrocinio de Newsletter. ID Sponsor: ${sponsorId}`);
        const client = await pool.connect();
        try {
          // VULN-03: Bloque transaccional explícito START TRANSACTION / COMMIT para que FOR UPDATE sea efectivo
          await client.query('START TRANSACTION');
          const sponsorRes = await client.query(
            "SELECT status, company_name, company_email, headline, ad_copy, target_url, scheduled_edition_date FROM newsletter_sponsors WHERE id = $1 LIMIT 1 FOR UPDATE",
            [sponsorId]
          ).catch(async () =>
            client.query(
              "SELECT status, company_name, company_email FROM newsletter_sponsors WHERE id = $1 LIMIT 1 FOR UPDATE",
              [sponsorId]
            )
          );
          const sponsorRow = sponsorRes.rows?.[0];
          const wasAlreadyApproved = sponsorRow?.status === 'aprobado';
          if (wasAlreadyApproved) {
            console.log(`ℹ️ Patrocinador ID ${sponsorId} ya estaba aprobado previamente. Omitiendo duplicación.`);
          } else {
            await client.query(
              "UPDATE newsletter_sponsors SET status = 'aprobado', stripe_session_id = COALESCE(stripe_session_id, $2) WHERE id = $1",
              [sponsorId, session.id]
            );
            console.log(`✅ Patrocinio de newsletter con ID ${sponsorId} marcado como aprobado.`);
          }
          await client.query('COMMIT');

          if (!wasAlreadyApproved) {
            const sponsorEmail = (sponsorRow?.company_email || session.customer_details?.email || '').toLowerCase().trim();
            const sponsorCompany = String(sponsorRow?.company_name || 'Patrocinador');
            const hasCreative = Boolean(sponsorRow?.headline && sponsorRow?.ad_copy && sponsorRow?.target_url);
            const schedDate = sponsorRow?.scheduled_edition_date ? String(sponsorRow.scheduled_edition_date).slice(0, 10) : '';
            if (sponsorEmail) {
              await sendTransactionalEmail({
                to: sponsorEmail,
                from: process.env.EMAIL_FROM || 'Portal Trabajo IT <alertas@portalempleoit.com>',
                subject: hasCreative
                  ? 'Patrocinio de Newsletter confirmado — Creatividad recibida'
                  : 'Patrocinio de Newsletter confirmado — Envía tu creatividad',
                context: 'stripe_webhook_newsletter_sponsor',
                timeoutMs: 4000,
                html: hasCreative
                  ? `<p>Hola ${escapeHtml(sponsorCompany)},</p><p>Hemos confirmado tu pago y recibido la creatividad para tu patrocinio de la edición${schedDate ? ` del <strong>${escapeHtml(schedDate)}</strong>` : ' semanal'} en <strong>Portal Trabajo IT</strong>.</p><p><strong>Titular:</strong> ${escapeHtml(String(sponsorRow.headline))}<br/><strong>Texto:</strong> ${escapeHtml(String(sponsorRow.ad_copy))}<br/><strong>URL:</strong> ${escapeHtml(String(sponsorRow.target_url))}</p><p>Si deseas adjuntar un logotipo adicional o hacer algún ajuste, responde a <strong>contacto@portalempleoit.com</strong>.</p>`
                  : `<p>Hola ${escapeHtml(sponsorCompany)},</p><p>Hemos confirmado tu pago para patrocinar la próxima edición del boletín semanal de <strong>Portal Trabajo IT</strong>. Tu marca aparecerá en el bloque oficial de patrocinio del próximo envío.</p><p>Para maquetar tu bloque a tiempo, responde a este correo o escribe a <strong>contacto@portalempleoit.com</strong> adjuntando:</p><ul><li>Logotipo en alta resolución (PNG/SVG, fondo transparente).</li><li>Titular breve y texto descriptivo (2-3 líneas, máx. 240 caracteres).</li><li>URL de destino final con parámetros UTM si lo deseas.</li></ul>`,
              }).catch(() => {});
            }
            await sendTelegramAdminMessage(
              `💎 <b>PATROCINIO NEWSLETTER PAGADO</b>\n\n🆔 <b>Sponsor ID:</b> ${escapeHtml(String(sponsorId))}\n🏢 <b>Empresa:</b> ${escapeHtml(sponsorCompany)}\n📋 <b>Estado:</b> aprobado`,
              { topic: 'business', parseMode: 'HTML' }
            ).catch(() => {});
          }
        } catch (dbErr) {
          try { await client.query('ROLLBACK'); } catch {}
          try { await pool.query("DELETE FROM stripe_processed_events WHERE event_id = $1", [event.id]); } catch {}
          console.error(`❌ Error en la base de datos al activar patrocinador ID ${sponsorId}:`, dbErr);
          return NextResponse.json({ error: 'Error interno en la BD' }, { status: 500 });
        } finally {
          client.release();
        }
      }
    } 
    // --- Caso A2: Patrocinio Display Mensual (79 €/mes) ---
    else if (type === 'display_sponsor') {
      const sponsorId = session.metadata?.sponsorId;
      if (
        !isValidCheckoutPaidAmount({
          amountTotal: session.amount_total,
          amountSubtotal: session.amount_subtotal,
          amountDiscount: session.total_details?.amount_discount,
          expectedMinCents: DISPLAY_BANNER_MONTHLY_AMOUNT_CENTS,
        })
      ) {
        await logSecurityEvent('SECURITY_CRITICAL', 'stripe_underpaid_session', {
          sessionId: session.id,
          type: 'display_sponsor',
          sponsorId: sponsorId || null,
          amountTotal: session.amount_total,
          expectedAmount: DISPLAY_BANNER_MONTHLY_AMOUNT_CENTS,
        });
        return NextResponse.json({ received: true, status: 'rejected_underpaid' });
      }

      if (sponsorId) {
        const subscriptionId = typeof session.subscription === 'string'
          ? session.subscription
          : (session.subscription as Stripe.Subscription | null)?.id || null;
        const customerId = typeof session.customer === 'string'
          ? session.customer
          : (session.customer as Stripe.Customer | null)?.id || null;
        const client = await pool.connect();
        try {
          await client.query('START TRANSACTION');
          const res = await client.query(
            'SELECT status, company_name FROM display_sponsors WHERE id = $1 LIMIT 1 FOR UPDATE',
            [sponsorId]
          );
          const row = res.rows?.[0];
          const wasActive = row?.status === 'activo';
          await client.query(
            `UPDATE display_sponsors
             SET status = 'activo',
                 stripe_session_id = COALESCE(stripe_session_id, $2),
                 stripe_subscription_id = COALESCE($3, stripe_subscription_id),
                 stripe_customer_id = COALESCE($4, stripe_customer_id),
                 expires_at = DATE_ADD(NOW(), INTERVAL 35 DAY)
             WHERE id = $1`,
            [sponsorId, session.id, subscriptionId, customerId]
          );
          await client.query('COMMIT');
          if (process.env.REDIS_URL) {
            await execLocalRedisCommands(process.env.REDIS_URL, [['DEL', 'cache:ads:active_sponsors:v1']]).catch(() => {});
          }
          if (!wasActive) {
            await sendTelegramAdminMessage(
              `🖼️ <b>BANNER DISPLAY ACTIVADO</b>\n\n🆔 <b>Sponsor ID:</b> ${escapeHtml(String(sponsorId))}\n🏢 <b>Empresa:</b> ${escapeHtml(String(row?.company_name || 'Anunciante'))}`,
              { topic: 'business', parseMode: 'HTML' }
            ).catch(() => {});
          }
        } catch (dbErr) {
          try { await client.query('ROLLBACK'); } catch {}
          try { await pool.query("DELETE FROM stripe_processed_events WHERE event_id = $1", [event.id]); } catch {}
          console.error(`❌ Error activando display_sponsor ID ${sponsorId}:`, dbErr);
          return NextResponse.json({ error: 'Error interno en la BD' }, { status: 500 });
        } finally {
          client.release();
        }
      }
    }
    // --- Caso B: Suscripción de Candidato Premium ---
    else if (type === 'premium_candidate') {
      const expectedPremiumAmount = getExpectedPremiumCandidateAmountCents(session.metadata?.plan_interval);
      // VULN-04 & SEC-2026-029 & M03-027 & M03-009: Soporta mensual/anual y cupones
      if (
        !isValidCheckoutPaidAmount({
          amountTotal: session.amount_total,
          amountSubtotal: session.amount_subtotal,
          amountDiscount: session.total_details?.amount_discount,
          expectedMinCents: expectedPremiumAmount,
        })
      ) {
        await logSecurityEvent('SECURITY_CRITICAL', 'stripe_underpaid_session', {
          sessionId: session.id,
          type: 'premium_candidate',
          planInterval: session.metadata?.plan_interval || 'monthly',
          amountTotal: session.amount_total,
          expectedAmount: expectedPremiumAmount,
        });
        return NextResponse.json({ received: true, status: 'rejected_underpaid' });
      }

      const email = (session.metadata?.email || session.customer_details?.email || '').toLowerCase().trim();
      const subscriptionId = typeof session.subscription === 'string' 
        ? session.subscription 
        : (session.subscription as any)?.id || null;
      const customerId = typeof session.customer === 'string' 
        ? session.customer 
        : (session.customer as any)?.id || null;

      if (email) {
        console.log(`🥇 Suscripción confirmada para Candidato Premium: ${maskEmail(email)}`);
        const client = await pool.connect();
        try {
          // VULN-03: Bloque transaccional explícito START TRANSACTION / COMMIT para exclusión mutua
          // VULN-32: Almacenar stripe_customer_id y stripe_subscription_id para gestión de ciclo de vida
          await client.query('START TRANSACTION');
          const checkSub = await client.query(
            "SELECT id, is_premium FROM subscribers WHERE email = $1 LIMIT 1 FOR UPDATE",
            [email]
          );
          if (checkSub.rows && checkSub.rows.length > 0) {
            try {
              await client.query(
                `UPDATE subscribers
                 SET is_premium = TRUE,
                     is_active = TRUE,
                     status = 'active',
                     frequency = 'daily',
                     confirmed_at = COALESCE(confirmed_at, NOW()),
                     consent_timestamp = COALESCE(consent_timestamp, NOW()),
                     marketing_accepted = TRUE,
                     stripe_customer_id = COALESCE($2, stripe_customer_id),
                     stripe_subscription_id = COALESCE($3, stripe_subscription_id)
                 WHERE email = $1`,
                [email, customerId, subscriptionId]
              );
            } catch (updErr: any) {
              const msg = (updErr?.message || '').toLowerCase();
              if (msg.includes('unknown column') || msg.includes('er_bad_field_error')) {
                await client.query(
                  "UPDATE subscribers SET is_premium = TRUE, is_active = TRUE, status = 'active', confirmed_at = COALESCE(confirmed_at, NOW()), marketing_accepted = TRUE WHERE email = $1",
                  [email]
                );
              } else {
                throw updErr;
              }
            }
          } else {
            try {
              await client.query(
                `INSERT INTO subscribers (email, is_premium, is_active, status, confirmed_at, consent_timestamp, marketing_accepted, frequency, created_at, tech_keywords, stripe_customer_id, stripe_subscription_id)
                 VALUES ($1, TRUE, TRUE, 'active', NOW(), NOW(), TRUE, 'daily', NOW(), 'todas', $2, $3)`,
                [email, customerId, subscriptionId]
              );
            } catch (insErr: any) {
              const msg = (insErr?.message || '').toLowerCase();
              if (msg.includes('unknown column') || msg.includes('er_bad_field_error')) {
                await client.query(
                  `INSERT INTO subscribers (email, is_premium, is_active, status, confirmed_at, marketing_accepted, frequency, created_at, tech_keywords)
                   VALUES ($1, TRUE, TRUE, 'active', NOW(), TRUE, 'daily', NOW(), 'todas')`,
                  [email]
                );
              } else {
                throw insErr;
              }
            }
            console.log(`✅ Nuevo suscriptor creado directamente con rango premium: ${maskEmail(email)}`);
          }
          await client.query('COMMIT');
          console.log(`✅ Suscriptor ${maskEmail(email)} actualizado a premium con suscripción vinculada.`);
        } catch (dbErr) {
          try { await client.query('ROLLBACK'); } catch {}
          try { await pool.query("DELETE FROM stripe_processed_events WHERE event_id = $1", [event.id]); } catch {}
          console.error(`❌ Error en la base de datos al actualizar premium candidate ${maskEmail(email)}:`, dbErr);
          return NextResponse.json({ error: 'Error interno en la BD' }, { status: 500 });
        } finally {
          client.release();
        }
      }
    } 
    // --- Caso C: Compra de Informe de Mercado IT ---
    else if (type === 'market_report') {
      const customerEmail = (session.customer_details?.email || session.metadata?.email || '').toLowerCase().trim();
      const plan = session.metadata?.plan || 'full';
      const expectedReportAmount = getExpectedMarketReportAmountCents(plan);

      // VULN-04 & SEC-2026-029 & M03-009: Validar importe mínimo considerando cupones
      if (
        !isValidCheckoutPaidAmount({
          amountTotal: session.amount_total,
          amountSubtotal: session.amount_subtotal,
          amountDiscount: session.total_details?.amount_discount,
          expectedMinCents: expectedReportAmount,
        })
      ) {
        await logSecurityEvent('SECURITY_CRITICAL', 'stripe_underpaid_session', {
          sessionId: session.id,
          type: 'market_report',
          plan,
          amountTotal: session.amount_total,
          expectedAmount: expectedReportAmount,
        });
        return NextResponse.json({ received: true, status: 'rejected_underpaid' });
      }

      console.log(`📊 Pago verificado para Informe de Mercado IT (${plan}) de: ${maskEmail(customerEmail)}`);

      // VULN-05 / SEC-063: Timeout estricto y alerta crítica ante falta de RESEND_API_KEY o fallo de entrega
      if (customerEmail) {
        const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || 'https://portalempleoit.com';
        const downloadToken = generateReportToken(customerEmail, plan, session.id);
        const reportDownloadUrl = `${baseUrl}/api/checkout/report/download?token=${downloadToken}`;
        const reportViewerUrl = `${baseUrl}/informe-mercado-it?session_id=${session.id}`;

        const mailRes = await sendTransactionalEmail({
          to: customerEmail,
          from: process.env.EMAIL_FROM || 'Portal Trabajo IT <alertas@portalempleoit.com>',
          subject: 'Tu Informe de Mercado IT 2026 — Portal Trabajo IT',
          context: 'stripe_webhook_market_report',
          timeoutMs: 4000,
          html: `
            <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e5e7eb; border-radius: 12px; background: #ffffff;">
              <h2 style="color: #4f46e5; margin-top: 0;">Portal Trabajo IT</h2>
              <p style="color: #374151; font-size: 15px;">Hola,</p>
              <p style="color: #374151; font-size: 14px; line-height: 1.5;">
                ¡Gracias por tu compra! Tu <strong>Informe de Mercado IT 2026 (${plan === 'enterprise' ? 'Edición Empresas / Custom' : 'Edición Completa'})</strong> ya está disponible para su descarga segura.
              </p>
              <div style="margin: 24px 0;">
                <a href="${reportDownloadUrl}" style="background-color: #4f46e5; color: white; padding: 12px 24px; text-decoration: none; border-radius: 8px; font-weight: bold; display: inline-block; font-size: 14px;">
                  📥 Descargar Informe Completo (PDF Oficial) →
                </a>
                ${plan === 'enterprise' ? `
                <a href="${reportDownloadUrl}&format=csv" style="margin-left: 8px; background-color: #0f172a; color: white; padding: 12px 18px; text-decoration: none; border-radius: 8px; font-weight: bold; display: inline-block; font-size: 14px;">
                  📊 Dataset CSV (12 meses) →
                </a>` : ''}
              </div>
              <p style="color: #4b5563; font-size: 13px;">
                También puedes acceder a la consulta online verificada en cualquier momento desde este enlace: <a href="${reportViewerUrl}" style="color: #4f46e5;">Ver informe en la web</a>
              </p>
              <p style="color: #6b7280; font-size: 12px; border-top: 1px solid #f3f4f6; padding-top: 16px;">
                El enlace de descarga directa es personal y está firmado criptográficamente para tu correo (${escapeHtml(customerEmail)}).
              </p>
            </div>
          `,
        });
        if (mailRes.sent) {
          console.log(`📧 Correo de entrega del informe enviado a ${maskEmail(customerEmail)}`);
        }
      }
    }
    // --- Caso D0: Packs Multi-Vacante B2B (`recruiter_credits`) ---
    else if (type === 'job_pack') {
      const packId = session.metadata?.pack_id || session.metadata?.plan || 'pack_3_pro';
      const packConfig = getJobPackConfig(packId);
      const expectedPackAmount = getExpectedJobPackAmountCents(packId);

      if (
        !packConfig ||
        !isValidCheckoutPaidAmount({
          amountTotal: session.amount_total,
          amountSubtotal: session.amount_subtotal,
          amountDiscount: session.total_details?.amount_discount,
          expectedMinCents: expectedPackAmount,
        })
      ) {
        await logSecurityEvent('SECURITY_CRITICAL', 'stripe_underpaid_session', {
          sessionId: session.id,
          type: 'job_pack',
          packId,
          amountTotal: session.amount_total,
          expectedAmount: expectedPackAmount,
        });
        return NextResponse.json({ received: true, status: 'rejected_underpaid' });
      }

      const payerEmail = (
        session.metadata?.company_email ||
        session.customer_details?.email ||
        session.customer_email ||
        ''
      )
        .toLowerCase()
        .trim();
      const companyName = (session.metadata?.company_name || 'Empresa B2B').trim();

      if (payerEmail) {
        const client = await pool.connect();
        try {
          await client.query(
            `INSERT IGNORE INTO recruiter_credits
               (company_email, company_name, plan, target_job_plan, credits_total, credits_remaining, stripe_session_id, expires_at, created_at)
             VALUES ($1, $2, $3, $4, $5, $5, $6, DATE_ADD(NOW(), INTERVAL 12 MONTH), NOW())`,
            [
              payerEmail,
              companyName,
              packConfig.id,
              packConfig.targetJobPlan,
              packConfig.creditsTotal,
              session.id,
            ]
          );
          // R3-M03-015: Acreditar comisión de afiliado B2B (20%) en compras de Packs Multi-Vacante
          const packAffiliateCode = (session.metadata?.affiliate_code || '').trim();
          if (packAffiliateCode && /^RECR-[A-Z0-9]{4,12}$/i.test(packAffiliateCode)) {
            const recRes = await client.query(
              'SELECT recruiter_email FROM recruiter_affiliates WHERE affiliate_code = $1 LIMIT 1 FOR UPDATE',
              [packAffiliateCode.toUpperCase()]
            ).catch(() => ({ rows: [] as any[] }));
            if (recRes.rows && recRes.rows.length > 0) {
              const recEmail = String(recRes.rows[0].recruiter_email || '').toLowerCase().trim();
              const publicDomains = new Set(['gmail.com', 'googlemail.com', 'yahoo.com', 'hotmail.com', 'outlook.com', 'icloud.com', 'proton.me', 'protonmail.com']);
              const recDomain = recEmail.split('@')[1] || '';
              const payDomain = payerEmail.split('@')[1] || '';
              const recLocal = (recEmail.split('@')[0] || '').toLowerCase().replace(/[^a-z0-9]/g, '');
              const payLocal = (payerEmail.split('@')[0] || '').toLowerCase().replace(/[^a-z0-9]/g, '');
              const isSelf =
                getCanonicalEmail(recEmail) === getCanonicalEmail(payerEmail) ||
                Boolean(recDomain && !publicDomains.has(recDomain) && recDomain === payDomain) ||
                Boolean(recLocal && payLocal && recLocal === payLocal);
              if (!isSelf) {
                const commissionCents = Math.round(Number(session.amount_total || expectedPackAmount || 0) * 0.20);
                const existsAff = await client.query(
                  'SELECT id FROM recruiter_affiliates WHERE affiliate_code = $1 AND stripe_session_id = $2 LIMIT 1',
                  [packAffiliateCode.toUpperCase(), session.id]
                ).catch(() => ({ rows: [] as any[] }));
                if (!existsAff.rows || existsAff.rows.length === 0) {
                  await client.query(
                    `INSERT INTO recruiter_affiliates (recruiter_email, affiliate_code, referred_company_name, plan, commission_cents, stripe_session_id, commission_paid, created_at)
                     VALUES ($1, $2, $3, $4, $5, $6, FALSE, NOW())`,
                    [recEmail, packAffiliateCode.toUpperCase(), companyName, packConfig.id, commissionCents, session.id]
                  ).catch(() => {});
                }
              }
            }
          }
        } finally {
          client.release();
        }

        await sendTransactionalEmail({
          to: payerEmail,
          from: process.env.EMAIL_FROM || 'Portal Trabajo IT <alertas@portalempleoit.com>',
          subject: `${packConfig.name} activado — ${packConfig.creditsTotal} créditos disponibles`,
          context: 'stripe_webhook_job_pack',
          timeoutMs: 4000,
          html: `<p>Hola ${escapeHtml(companyName)},</p><p>Hemos abonado <strong>${packConfig.creditsTotal} créditos</strong> (${escapeHtml(packConfig.name)}) en tu bolsa de reclutador válida durante 12 meses.</p><p>Inicia sesión en <a href="${BASE_URL}/empresa-dashboard">/empresa-dashboard</a> con tu correo corporativo y publica directamente en <a href="${BASE_URL}/publicar-oferta">/publicar-oferta</a> usando tus créditos sin volver a pasar por caja.</p>`,
        }).catch(() => {});

        await sendTelegramAdminMessage(
          `📦 <b>PACK B2B COMPRADO</b>\n\n🏢 <b>Empresa:</b> ${escapeHtml(companyName)}\n🎫 <b>Pack:</b> ${escapeHtml(packConfig.name)} (${packConfig.creditsTotal} créditos)`,
          { topic: 'business', parseMode: 'HTML' }
        ).catch(() => {});
      }
    }
    // --- Caso D: Oferta de trabajo destacada estándar ---
    else {
      const jobId = session.metadata?.jobId;
      const plan = session.metadata?.plan || 'destacado_30d';

      // Validar importe según matriz centralizada de planes
      const expectedJobAmount = getExpectedJobPlanAmountCents(plan);

      // VULN-04 & SEC-2026-029 & M03-009: Validar importe considerando cupones aplicados
      if (
        !isValidCheckoutPaidAmount({
          amountTotal: session.amount_total,
          amountSubtotal: session.amount_subtotal,
          amountDiscount: session.total_details?.amount_discount,
          expectedMinCents: expectedJobAmount,
        })
      ) {
        await logSecurityEvent('SECURITY_CRITICAL', 'stripe_underpaid_session', {
          sessionId: session.id,
          type: type || 'sponsored_job',
          jobId: jobId || null,
          plan,
          amountTotal: session.amount_total,
          expectedAmount: expectedJobAmount,
        });
        return NextResponse.json({ received: true, status: 'rejected_underpaid' });
      }

      if (jobId) {
        console.log(`💰 Pago verificado para la oferta ID: ${jobId} (Plan: ${plan})`);
        const client = await pool.connect();
        try {
          await client.query('START TRANSACTION');

          // Idempotencia y exclusión mutua contra race conditions (FOR UPDATE)
          const checkJobRes = await client.query(
            "SELECT id, is_active, is_featured, featured_expires_at, company, title, title_es, location, category, salary, description_snippet, url_source, source_key, plan FROM jobs WHERE id = $1 LIMIT 1 FOR UPDATE",
            [jobId]
          );

          if (!checkJobRes.rows || checkJobRes.rows.length === 0) {
            console.warn(`⚠️ Oferta ID ${jobId} no encontrada en la base de datos.`);
            await client.query('ROLLBACK');
            return NextResponse.json({ received: true });
          }

          const existingJob = checkJobRes.rows[0];
          const isAlreadyFeatured = Boolean(existingJob.is_featured);
          const isRenewal = session.metadata?.renewal === 'true';

          let sessionAlreadyApplied = false;
          try {
            const existingSessionRes = await client.query(
              'SELECT id FROM sponsored_jobs WHERE stripe_session_id = $1 LIMIT 1',
              [session.id]
            );
            sessionAlreadyApplied = Boolean(existingSessionRes.rows && existingSessionRes.rows.length > 0);
          } catch {}

          const intervalDays = plan === 'destacado_basico' ? 15 : 30;
          // VULN-01: Se elimina la interpolación dinámica de cadenas en SQL. Se utiliza un literal estricto validado por whitelist.
          const intervalClause = intervalDays === 15 ? 'INTERVAL 15 DAY' : 'INTERVAL 30 DAY';

          if (sessionAlreadyApplied) {
            console.log(`ℹ️ Sesión ${session.id} ya aplicada previamente sobre oferta ID ${jobId}. Omitiendo recálculo de días.`);
          } else {
            // R3-M03-006: No degradar un plan superior aún vigente al renovar por un plan inferior
            const planRank: Record<string, number> = {
              basico: 0,
              destacado_basico: 1,
              destacado_pro: 2,
              destacado_30d: 2,
              destacado_enterprise: 3,
            };
            const curExpMs = existingJob.featured_expires_at ? new Date(existingJob.featured_expires_at).getTime() : 0;
            const currentPlan = String(existingJob.plan || '');
            const effectivePlan =
              curExpMs > Date.now() && (planRank[currentPlan] ?? 0) > (planRank[plan] ?? 0)
                ? currentPlan
                : plan;
            // Activar o extender la oferta destacada manteniendo la misma URL SEO (M03-003)
            const query = `
              UPDATE jobs 
              SET is_active = TRUE, 
                  is_featured = TRUE,
                  moderation_status = 'auto_paid',
                  featured_expires_at = DATE_ADD(GREATEST(COALESCE(featured_expires_at, NOW()), NOW()), ${intervalClause}),
                  plan = $2
              WHERE id = $1
            `;
            await client.query(query, [jobId, effectivePlan]);
            try {
              revalidateTag('jobs:list');
              revalidateTag('salaries:stats');
              revalidatePath('/');
            } catch {}
            console.log(
              isAlreadyFeatured
                ? `🔄 Oferta ID ${jobId} renovada/ampliada +${intervalDays} días con el Plan ${plan}.`
                : `✅ Oferta ID ${jobId} activada y destacada exitosamente por ${intervalDays} días con el Plan ${plan}.`
            );
          }

          const payerEmail = (
            session.metadata?.company_email ||
            session.customer_details?.email || 
            session.customer_email || 
            ''
          ).toLowerCase().trim();

          // Vincular de forma segura a sponsored_jobs para el panel del reclutador (Vector 13 & 15, SEC-2026-030, M03-017)
          const stripeInvoiceId =
            typeof session.invoice === 'string'
              ? session.invoice
              : (session.invoice as Stripe.Invoice | null)?.id || null;
          if (payerEmail && existingJob.url_source) {
            try {
              const checkSpon = await client.query(
                "SELECT id FROM sponsored_jobs WHERE job_id = $1 OR (company_email = $2 AND job_url = $3) LIMIT 1 FOR UPDATE",
                [jobId, payerEmail, existingJob.url_source]
              );
              if (!checkSpon.rows || checkSpon.rows.length === 0 || (isRenewal && !sessionAlreadyApplied)) {
                await client.query(
                  `INSERT INTO sponsored_jobs (company_name, company_email, company_nif, company_fiscal_address, job_title, job_location, job_salary, job_description, job_url, plan, status, stripe_session_id, stripe_invoice_id, job_id, created_at)
                   VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'aprobado', $11, $12, $13, NOW())`,
                  [
                    existingJob.company,
                    payerEmail,
                    session.metadata?.company_nif || null,
                    session.metadata?.company_fiscal_address || null,
                    existingJob.title,
                    existingJob.location || 'Remoto',
                    existingJob.salary || 'Consultar',
                    existingJob.description_snippet || '',
                    existingJob.url_source,
                    plan,
                    session.id,
                    stripeInvoiceId,
                    jobId,
                  ]
                );
              } else {
                await client.query(
                  "UPDATE sponsored_jobs SET company_email = COALESCE(NULLIF($1, ''), company_email), status = 'aprobado', plan = $2, stripe_session_id = COALESCE(stripe_session_id, $3), stripe_invoice_id = COALESCE(stripe_invoice_id, $4), job_id = COALESCE(job_id, $5) WHERE id = $6",
                  [payerEmail, plan, session.id, stripeInvoiceId, jobId, checkSpon.rows[0].id]
                );
              }
            } catch (sponErr: any) {
              const msg = (sponErr?.message || '').toLowerCase();
              if (msg.includes('unknown column') || msg.includes('er_bad_field_error')) {
                const checkFallback = await client.query(
                  "SELECT id FROM sponsored_jobs WHERE company_email = $1 AND job_url = $2 LIMIT 1 FOR UPDATE",
                  [payerEmail, existingJob.url_source]
                );
                if (!checkFallback.rows || checkFallback.rows.length === 0) {
                  await client.query(
                    `INSERT INTO sponsored_jobs (company_name, company_email, job_title, job_location, job_salary, job_description, job_url, plan, status, created_at)
                     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'aprobado', NOW())`,
                    [
                      existingJob.company,
                      payerEmail,
                      existingJob.title,
                      existingJob.location || 'Remoto',
                      existingJob.salary || 'Consultar',
                      existingJob.description_snippet || '',
                      existingJob.url_source,
                      plan,
                    ]
                  );
                } else {
                  await client.query(
                    "UPDATE sponsored_jobs SET status = 'aprobado', plan = $1 WHERE id = $2",
                    [plan, checkFallback.rows[0].id]
                  );
                }
              } else {
                // VULN-06: No silenciar errores de vinculación. Propagar para que el rollback transaccional garantice consistencia
                console.error("❌ Fallo crítico vinculando oferta pagada a sponsored_jobs. Abortando transacción:", sponErr);
                throw sponErr;
              }
            }
          }

          // Guardar registro de afiliado si existía un código promocional
          const affiliateCode = (session.metadata?.affiliate_code || '').trim();
          if (affiliateCode && /^RECR-[A-Z0-9]{4,12}$/i.test(affiliateCode)) {
            console.log(`🤝 Evaluando conversión de afiliado B2B. Código: ${affiliateCode}`);
            const recruiterRes = await client.query(
              "SELECT recruiter_email FROM recruiter_affiliates WHERE affiliate_code = $1 LIMIT 1 FOR UPDATE",
              [affiliateCode.toUpperCase()]
            );

            if (recruiterRes.rows && recruiterRes.rows.length > 0) {
              const recruiterEmail = (recruiterRes.rows[0].recruiter_email || '').toLowerCase().trim();
              const payerEmail = (
                session.customer_details?.email || 
                session.customer_email || 
                ''
              ).toLowerCase().trim();

              // Mitigación de fraude de auto-adjudicación por alias o dominio
              const recruiterCanonical = getCanonicalEmail(recruiterEmail);
              const payerCanonical = getCanonicalEmail(payerEmail);
              const recruiterDomain = recruiterEmail.split('@')[1] || '';
              const payerDomain = payerEmail.split('@')[1] || '';
              const publicDomains = new Set(['gmail.com', 'googlemail.com', 'yahoo.com', 'hotmail.com', 'outlook.com', 'icloud.com', 'proton.me', 'protonmail.com']);

              // SEC-035: Igualdad exacta de identidad local tras normalización (sin coincidencia por subcadena)
              const recruiterLocal = (recruiterEmail.split('@')[0] || '').toLowerCase().replace(/[^a-z0-9]/g, '');
              const payerLocal = (payerEmail.split('@')[0] || '').toLowerCase().replace(/[^a-z0-9]/g, '');
              const isSameLocalIdentity = Boolean(recruiterLocal && payerLocal && recruiterLocal === payerLocal);

              const isSelfReferral = 
                (payerEmail && recruiterCanonical === payerCanonical) ||
                (recruiterDomain && !publicDomains.has(recruiterDomain) && recruiterDomain === payerDomain) ||
                isSameLocalIdentity;

              if (isSelfReferral) {
                console.warn(`⚠️ Intento de auto-comisión denegado: el reclutador (${maskEmail(recruiterEmail)}) coincide o comparte dominio corporativo/identidad con el pagador (${maskEmail(payerEmail)}).`);
              } else {
                const companyName = existingJob.company || 'Empresa Referida';
                const commissionCents = Math.round(Number(session.amount_total || expectedJobAmount || 0) * 0.20);

                // Idempotencia para la comisión del afiliado por sesión de pago (permite futuras compras de la misma empresa)
                const checkExistingAff = await client.query(
                  "SELECT id FROM recruiter_affiliates WHERE affiliate_code = $1 AND stripe_session_id = $2 LIMIT 1 FOR UPDATE",
                  [affiliateCode.toUpperCase(), session.id]
                );

                if (checkExistingAff.rows && checkExistingAff.rows.length > 0) {
                  console.log(`ℹ️ La comisión de afiliado para la sesión ${session.id} y código ${affiliateCode} ya fue registrada previamente.`);
                } else {
                  try {
                    await client.query(
                      `INSERT INTO recruiter_affiliates (recruiter_email, affiliate_code, referred_company_name, plan, commission_cents, stripe_session_id, commission_paid, created_at)
                       VALUES ($1, $2, $3, $4, $5, $6, FALSE, NOW())`,
                      [recruiterEmail, affiliateCode.toUpperCase(), companyName, plan, commissionCents, session.id]
                    );
                    console.log(`✅ Afiliado B2B registrado con éxito para el reclutador ${maskEmail(recruiterEmail)} y la empresa ${companyName}.`);
                  } catch (affErr) {
                    console.warn(`⚠️ Error al registrar comisión de afiliado (omitido para no abortar activación):`, affErr);
                  }
                }
              }
            }
          }

          await client.query('COMMIT');

          if (!sessionAlreadyApplied && getJobSourcePolicy(existingJob).allowIndexingApi === true) {
            try {
              const jobUrl = `${BASE_URL}/job/${getJobSlug({
                id: existingJob.id,
                title: existingJob.title,
                title_es: existingJob.title_es,
                location: existingJob.location,
                company: existingJob.company,
              })}`;
              const indexNowUrls = [jobUrl];
              if (existingJob.company) indexNowUrls.push(`${BASE_URL}/empresas/${slugify(existingJob.company)}`);
              if (existingJob.category) indexNowUrls.push(`${BASE_URL}/trabajos/${categoryToSectorSlug(existingJob.category)}`);

              const [googleRes] = await Promise.allSettled([
                requestGoogleIndexing(jobUrl, 'URL_UPDATED'),
                submitUrlsToIndexNow(indexNowUrls),
              ]);
              if (googleRes.status === 'fulfilled' && googleRes.value.success) {
                await client.query(`UPDATE jobs SET google_indexed_at = NOW() WHERE id = $1`, [jobId]).catch(() => {});
              }
            } catch (idxErr) {
              console.warn(`⚠️ Error no bloqueante en indexación en tiempo real (Stripe job_id=${jobId}):`, idxErr);
            }
          }
        } catch (dbErr) {
          try {
            await client.query('ROLLBACK');
          } catch {}
          try { await pool.query("DELETE FROM stripe_processed_events WHERE event_id = $1", [event.id]); } catch {}
          console.error(`❌ Error en la base de datos al activar oferta ID ${jobId}:`, dbErr);
          return NextResponse.json({ error: 'Error interno en la BD' }, { status: 500 });
        } finally {
          client.release();
        }
      } else {
        console.warn('⚠️ No se encontró la metadata en la sesión de Stripe Checkout.');
      }
    }

    // M03-007: Consultar comisión real balance_transaction.fee si hay payment_intent
    let realFeeCents: number | undefined = undefined;
    let feeEstimated = true;
    const paymentIntentIdForFee =
      typeof session.payment_intent === 'string'
        ? session.payment_intent
        : (session.payment_intent as Stripe.PaymentIntent | null)?.id || null;
    if (paymentIntentIdForFee) {
      try {
        const pi = await stripe.paymentIntents.retrieve(
          paymentIntentIdForFee,
          { expand: ['latest_charge.balance_transaction'] },
          { timeout: 3000 }
        );
        const latestCharge = typeof pi.latest_charge === 'object' ? pi.latest_charge : null;
        const bt = latestCharge && typeof latestCharge.balance_transaction === 'object' ? latestCharge.balance_transaction : null;
        if (bt && typeof bt.fee === 'number' && Number.isFinite(bt.fee)) {
          realFeeCents = Math.round(bt.fee);
          feeEstimated = false;
        }
      } catch {
        // Mantiene estimación automática de fallback si Stripe tarda > 3s
      }
    }

    // Libro contable M3 (idempotente por event.id y sin almacenar PII, R3-M03-008)
    const checkoutLedgerOk = await recordPaymentLedgerEntry({
      provider: 'stripe',
      providerEventId: event.id,
      productLine: mapStripeMetadataToProductLine(type),
      amountGrossCents: Number(session.amount_total || 0),
      feeCents: realFeeCents,
      currency: (session.currency || 'eur').toUpperCase(),
      status: 'succeeded',
      customerRef: session.customer_details?.email || (typeof session.customer === 'string' ? session.customer : null),
      metadata: {
        stripe_event_type: event.type,
        plan: session.metadata?.plan || session.metadata?.plan_interval || null,
        discount_cents: Number(session.total_details?.amount_discount || 0),
        fee_estimated: feeEstimated,
      },
    });
    if (!checkoutLedgerOk && process.env.REDIS_URL) {
      await execLocalRedisCommands(process.env.REDIS_URL, [
        ['LPUSH', 'ledger:failed_events', JSON.stringify({ eventId: event.id, type: event.type, productLine: mapStripeMetadataToProductLine(type), amountGrossCents: Number(session.amount_total || 0), status: 'succeeded' })],
      ]).catch(() => {});
    }
  }

  // 1b. M03-006: Sesiones Checkout expiradas tras 24h sin completar el pago
  else if (event.type === 'checkout.session.expired') {
    const session = event.data.object as Stripe.Checkout.Session;
    const jobId = session.metadata?.jobId || null;
    const client = await pool.connect();
    try {
      await client.query(
        "UPDATE sponsored_jobs SET status = 'expirado' WHERE (stripe_session_id = $1 OR ($2 IS NOT NULL AND job_id = $2)) AND status = 'pendiente'",
        [session.id, jobId]
      ).catch(() => {});
      await client.query(
        "UPDATE newsletter_sponsors SET status = 'expirado' WHERE stripe_session_id = $1 AND status = 'pendiente'",
        [session.id]
      ).catch(() => {});
      await client.query(
        "UPDATE display_sponsors SET status = 'expirado' WHERE stripe_session_id = $1 AND status = 'pendiente'",
        [session.id]
      ).catch(() => {});
      if (jobId) {
        await client.query(
          "DELETE FROM jobs WHERE id = $1 AND is_active = FALSE AND moderation_status IS NULL",
          [jobId]
        ).catch(() => {});
      }
    } finally {
      client.release();
    }
  }

  // 2. Manejo de fallos en pagos asíncronos (Asegurar que la oferta permanezca inactiva)
  else if (event.type === 'checkout.session.async_payment_failed') {
    const session = event.data.object as Stripe.Checkout.Session;
    const failedLedgerOk = await recordPaymentLedgerEntry({
      provider: 'stripe',
      providerEventId: event.id,
      productLine: mapStripeMetadataToProductLine(session.metadata?.type),
      amountGrossCents: Number(session.amount_total || 0),
      feeCents: 0,
      currency: (session.currency || 'eur').toUpperCase(),
      status: 'failed',
      customerRef: session.customer_details?.email || (typeof session.customer === 'string' ? session.customer : null),
      metadata: { stripe_event_type: event.type },
    });
    if (!failedLedgerOk && process.env.REDIS_URL) {
      await execLocalRedisCommands(process.env.REDIS_URL, [
        ['LPUSH', 'ledger:failed_events', JSON.stringify({ eventId: event.id, type: event.type, productLine: mapStripeMetadataToProductLine(session.metadata?.type), amountGrossCents: Number(session.amount_total || 0), status: 'failed' })],
      ]).catch(() => {});
    }
    const jobId = session.metadata?.jobId;
    if (jobId) {
      console.warn(`❌ Pago asíncrono fallido para la oferta ID: ${jobId}. Asegurando desactivación.`);
      const client = await pool.connect();
      try {
        await client.query(
          "UPDATE jobs SET is_active = FALSE, is_featured = FALSE WHERE id = $1",
          [jobId]
        );
      } catch (e) {
        console.error("Error marcando oferta fallida como inactiva:", e);
      } finally {
        client.release();
      }
    }
  }

  // 3. SEC-033 + R3-M03-001 + R3-M03-012: Ciclo de vida de suscripción (premium_candidate y display_sponsor)
  else if (
    event.type === 'customer.subscription.updated' ||
    event.type === 'customer.subscription.deleted' ||
    event.type === 'invoice.payment_failed' ||
    event.type === 'invoice.payment_succeeded'
  ) {
    const resolveSubscriptionMeta = async (
      subInput: string | Stripe.Subscription | null | undefined,
      inv?: Stripe.Invoice | null
    ): Promise<{
      type: string;
      sponsorId: string;
      email: string;
      subscriptionId: string;
      customerId: string;
    }> => {
      let subObj: Stripe.Subscription | null = null;
      let subscriptionId = '';
      if (subInput && typeof subInput === 'object') {
        subObj = subInput;
        subscriptionId = subInput.id;
      } else if (typeof subInput === 'string' && subInput) {
        subscriptionId = subInput;
        try {
          subObj = await stripe.subscriptions.retrieve(subInput);
        } catch (subErr) {
          console.error('Error recuperando subscription metadata en Stripe:', subErr);
        }
      }
      const rawCustomer = subObj?.customer ?? inv?.customer;
      const customerId = typeof rawCustomer === 'string' ? rawCustomer : rawCustomer?.id || '';
      const metaType = (subObj?.metadata?.type || '').trim();
      const sponsorId = (subObj?.metadata?.sponsorId || '').trim();
      const metaEmail = (
        subObj?.metadata?.email ||
        subObj?.metadata?.company_email ||
        inv?.customer_email ||
        ''
      )
        .toLowerCase()
        .trim();
      return {
        type: metaType || 'premium_candidate',
        sponsorId,
        email: metaEmail,
        subscriptionId,
        customerId,
      };
    };

    const invalidateActiveSponsorsCache = async () => {
      if (process.env.REDIS_URL) {
        await execLocalRedisCommands(process.env.REDIS_URL, [['DEL', 'cache:ads:active_sponsors:v1']]).catch(() => {});
      }
    };

    // R3-M03-012: Reflejar past_due, cancel_at_period_end y current_period_end sin revocar acceso antes de fin de periodo
    if (event.type === 'customer.subscription.updated') {
      const subscription = event.data.object as Stripe.Subscription;
      const subMeta = await resolveSubscriptionMeta(subscription);
      const subStatus = String(subscription.status || 'active').slice(0, 32);
      const cancelAtEnd = Boolean(subscription.cancel_at_period_end);
      const periodEndUnix = Number((subscription as any).current_period_end || 0);
      const periodEndSql = periodEndUnix > 0 ? new Date(periodEndUnix * 1000).toISOString().slice(0, 19).replace('T', ' ') : null;
      const displayExpSql = periodEndUnix > 0 ? new Date((periodEndUnix + 2 * 86400) * 1000).toISOString().slice(0, 19).replace('T', ' ') : null;

      const client = await pool.connect();
      try {
        if (subMeta.type === 'display_sponsor') {
          await client.query(
            `UPDATE display_sponsors
             SET subscription_status = $1,
                 cancel_at_period_end = $2,
                 current_period_end = COALESCE($3, current_period_end),
                 expires_at = COALESCE($4, expires_at),
                 status = CASE WHEN $1 IN ('canceled', 'unpaid') THEN 'expirado' ELSE status END
             WHERE stripe_subscription_id = $5`,
            [subStatus, cancelAtEnd, periodEndSql, displayExpSql, subMeta.subscriptionId]
          ).catch(() => {});
          if (subStatus === 'canceled' || subStatus === 'unpaid') {
            await invalidateActiveSponsorsCache();
          }
        } else {
          if (subMeta.customerId) {
            await client.query(
              `UPDATE subscribers
               SET subscription_status = $1,
                   cancel_at_period_end = $2,
                   current_period_end = COALESCE($3, current_period_end)
               WHERE stripe_customer_id = $4`,
              [subStatus, cancelAtEnd, periodEndSql, subMeta.customerId]
            ).catch(() => {});
          } else if (subMeta.email) {
            await client.query(
              `UPDATE subscribers
               SET subscription_status = $1,
                   cancel_at_period_end = $2,
                   current_period_end = COALESCE($3, current_period_end)
               WHERE email = $4`,
              [subStatus, cancelAtEnd, periodEndSql, subMeta.email]
            ).catch(() => {});
          }
        }
      } finally {
        client.release();
      }
      return NextResponse.json({ received: true });
    }

    if (event.type === 'customer.subscription.deleted') {
      const subscription = event.data.object as Stripe.Subscription;
      const subMeta = await resolveSubscriptionMeta(subscription);

      if (subMeta.type === 'display_sponsor') {
        const client = await pool.connect();
        try {
          if (subMeta.subscriptionId) {
            await client.query(
              "UPDATE display_sponsors SET status = 'expirado' WHERE stripe_subscription_id = $1",
              [subMeta.subscriptionId]
            );
          } else if (subMeta.sponsorId) {
            await client.query(
              "UPDATE display_sponsors SET status = 'expirado' WHERE id = $1",
              [subMeta.sponsorId]
            );
          }
          await invalidateActiveSponsorsCache();
          console.log(`⚠️ Banner Display desactivado por cancelación de suscripción (ref=${subMeta.sponsorId || subMeta.subscriptionId}).`);
        } catch (err) {
          try { await pool.query("DELETE FROM stripe_processed_events WHERE event_id = $1", [event.id]); } catch {}
          console.error('Error revocando display_sponsor en base de datos:', err);
          return NextResponse.json({ error: 'Error interno en la BD' }, { status: 500 });
        } finally {
          client.release();
        }
        return NextResponse.json({ received: true });
      }

      const customerId = subMeta.customerId;
      let customerEmail = '';
      if (customerId) {
        try {
          const customer = await stripe.customers.retrieve(customerId) as Stripe.Customer;
          if (customer && !customer.deleted && customer.email) {
            customerEmail = customer.email.toLowerCase().trim();
          }
        } catch (custErr) {
          console.error('Error recuperando cliente en Stripe para revocación:', custErr);
        }
      }

      const metadataEmail = (subscription.metadata?.email || '').toLowerCase().trim();
      const targetEmails = Array.from(new Set([customerEmail, metadataEmail].filter(Boolean)));

      if (targetEmails.length > 0 || customerId) {
        console.log(`⚠️ Desactivando rango Candidato Premium por cancelación de suscripción: ${targetEmails.map(maskEmail).join(', ')}`);
        const client = await pool.connect();
        try {
          if (customerId) {
            try {
              await client.query("UPDATE subscribers SET is_premium = FALSE WHERE stripe_customer_id = $1", [customerId]);
            } catch {}
          }
          for (const target of targetEmails) {
            await client.query("UPDATE subscribers SET is_premium = FALSE WHERE email = $1", [target]);
          }
        } catch (err) {
          try { await pool.query("DELETE FROM stripe_processed_events WHERE event_id = $1", [event.id]); } catch {}
          console.error('Error revocando suscripción premium en base de datos:', err);
          return NextResponse.json({ error: 'Error interno en la BD' }, { status: 500 });
        } finally {
          client.release();
        }
      }
      return NextResponse.json({ received: true });
    }

    const invoice = event.data.object as Stripe.Invoice;
    const subMeta = await resolveSubscriptionMeta(invoice.subscription, invoice);
    const customerId = subMeta.customerId;
    const customerEmail = subMeta.email || (invoice.customer_email || '').toLowerCase().trim();

    if (event.type === 'invoice.payment_succeeded') {
      if (subMeta.type === 'display_sponsor') {
        const client = await pool.connect();
        try {
          if (subMeta.subscriptionId) {
            await client.query(
              `UPDATE display_sponsors
               SET status = 'activo',
                   expires_at = DATE_ADD(GREATEST(COALESCE(expires_at, NOW()), NOW()), INTERVAL 35 DAY)
               WHERE stripe_subscription_id = $1`,
              [subMeta.subscriptionId]
            );
          } else if (subMeta.sponsorId) {
            await client.query(
              `UPDATE display_sponsors
               SET status = 'activo',
                   expires_at = DATE_ADD(GREATEST(COALESCE(expires_at, NOW()), NOW()), INTERVAL 35 DAY)
               WHERE id = $1`,
              [subMeta.sponsorId]
            );
          }
          await invalidateActiveSponsorsCache();
          console.log(`✅ Banner Display renovado tras invoice.payment_succeeded (ref=${subMeta.sponsorId || subMeta.subscriptionId}).`);
        } catch (err) {
          try { await pool.query("DELETE FROM stripe_processed_events WHERE event_id = $1", [event.id]); } catch {}
          console.error('Error renovando display_sponsor en invoice.payment_succeeded:', err);
          return NextResponse.json({ error: 'Error interno en la BD' }, { status: 500 });
        } finally {
          client.release();
        }
        if (invoice.billing_reason !== 'subscription_create') {
          const dispLedgerOk = await recordPaymentLedgerEntry({
            provider: 'stripe',
            providerEventId: event.id,
            productLine: 'display_sponsor',
            amountGrossCents: Number(invoice.amount_paid || 0),
            currency: (invoice.currency || 'eur').toUpperCase(),
            status: 'succeeded',
            customerRef: customerEmail || customerId || null,
            metadata: {
              billing_reason: invoice.billing_reason || null,
              sponsor_id: subMeta.sponsorId || null,
              fee_estimated: true,
            },
          });
          if (!dispLedgerOk && process.env.REDIS_URL) {
            await execLocalRedisCommands(process.env.REDIS_URL, [
              ['LPUSH', 'ledger:failed_events', JSON.stringify({ eventId: event.id, type: event.type, productLine: 'display_sponsor', amountGrossCents: Number(invoice.amount_paid || 0), status: 'succeeded' })],
            ]).catch(() => {});
          }
        }
        return NextResponse.json({ received: true });
      }

      if (customerId || customerEmail) {
        const client = await pool.connect();
        try {
          if (customerId) {
            try {
              await client.query("UPDATE subscribers SET is_premium = TRUE WHERE stripe_customer_id = $1", [customerId]);
            } catch {}
          }
          if (customerEmail) {
            await client.query("UPDATE subscribers SET is_premium = TRUE WHERE email = $1", [customerEmail]);
          }
          console.log(`✅ Suscripción premium confirmada/renovada tras invoice.payment_succeeded (${maskEmail(customerEmail)}).`);
        } catch (err) {
          try { await pool.query("DELETE FROM stripe_processed_events WHERE event_id = $1", [event.id]); } catch {}
          console.error('Error renovando suscripción premium en invoice.payment_succeeded:', err);
          return NextResponse.json({ error: 'Error interno en la BD' }, { status: 500 });
        } finally {
          client.release();
        }
      }
      if (invoice.billing_reason !== 'subscription_create') {
        await recordPaymentLedgerEntry({
          provider: 'stripe',
          providerEventId: event.id,
          productLine: 'premium_candidate',
          amountGrossCents: Number(invoice.amount_paid || 0),
          currency: (invoice.currency || 'eur').toUpperCase(),
          status: 'succeeded',
          customerRef: customerEmail || customerId || null,
          metadata: { billing_reason: invoice.billing_reason || null, fee_estimated: true },
        });
      }
      return NextResponse.json({ received: true });
    }

    // invoice.payment_failed: respetar periodo de gracia durante Smart Retries si aún quedan reintentos
    const attemptCount = invoice.attempt_count || 0;
    const hasPendingRetry = invoice.next_payment_attempt !== null && attemptCount < 3;
    if (hasPendingRetry) {
      console.warn(`⏳ Fallo transitorio en factura (intento ${attemptCount}) para ${maskEmail(customerEmail)}. Manteniendo estado past_due en periodo de gracia.`);
      return NextResponse.json({ received: true, status: 'past_due_grace' });
    }

    if (subMeta.type === 'display_sponsor') {
      const client = await pool.connect();
      try {
        if (subMeta.subscriptionId) {
          await client.query(
            "UPDATE display_sponsors SET status = 'impagado' WHERE stripe_subscription_id = $1",
            [subMeta.subscriptionId]
          );
        } else if (subMeta.sponsorId) {
          await client.query(
            "UPDATE display_sponsors SET status = 'impagado' WHERE id = $1",
            [subMeta.sponsorId]
          );
        }
        await invalidateActiveSponsorsCache();
        console.log(`⚠️ Banner Display marcado como impagado tras fallo definitivo de factura (ref=${subMeta.sponsorId || subMeta.subscriptionId}).`);
      } catch (err) {
        try { await pool.query("DELETE FROM stripe_processed_events WHERE event_id = $1", [event.id]); } catch {}
        console.error('Error marcando display_sponsor como impagado:', err);
        return NextResponse.json({ error: 'Error interno en la BD' }, { status: 500 });
      } finally {
        client.release();
      }
      return NextResponse.json({ received: true });
    }

    if (customerId || customerEmail) {
      console.log(`⚠️ Desactivando rango Candidato Premium por impago definitivo de factura: ${maskEmail(customerEmail)}`);
      const client = await pool.connect();
      try {
        if (customerId) {
          await client.query("UPDATE subscribers SET is_premium = FALSE WHERE stripe_customer_id = $1", [customerId]);
        }
        if (customerEmail) {
          await client.query("UPDATE subscribers SET is_premium = FALSE WHERE email = $1", [customerEmail]);
        }
      } catch (err) {
        try { await pool.query("DELETE FROM stripe_processed_events WHERE event_id = $1", [event.id]); } catch {}
        console.error('Error revocando suscripción premium en base de datos por impago:', err);
        return NextResponse.json({ error: 'Error interno en la BD' }, { status: 500 });
      } finally {
        client.release();
      }
    }
  }

  // 4. SEC-033: Manejo de reembolsos (charge.refunded) y disputas/contracargos (charge.dispute.created)
  else if (event.type === 'charge.refunded' || event.type === 'charge.dispute.created') {
    let targetCharge: Stripe.Charge | null = null;
    let shouldRevoke = event.type === 'charge.dispute.created';

    if (event.type === 'charge.refunded') {
      targetCharge = event.data.object as Stripe.Charge;
      shouldRevoke = Boolean(targetCharge.refunded || (targetCharge.amount > 0 && targetCharge.amount_refunded >= targetCharge.amount));
    } else {
      const dispute = event.data.object as Stripe.Dispute;
      const chargeId = typeof dispute.charge === 'string' ? dispute.charge : dispute.charge?.id;
      if (chargeId) {
        try {
          targetCharge = await stripe.charges.retrieve(chargeId);
        } catch (chargeErr) {
          console.error('Error recuperando charge asociado a disputa:', chargeErr);
        }
      }
    }

    if (targetCharge) {
      const customerId = typeof targetCharge.customer === 'string' ? targetCharge.customer : targetCharge.customer?.id;
      const paymentIntentId = typeof targetCharge.payment_intent === 'string' ? targetCharge.payment_intent : targetCharge.payment_intent?.id;
      const statusLabel = event.type === 'charge.dispute.created' ? 'disputa' : 'reembolsado';

      let session: Stripe.Checkout.Session | null = null;
      if (paymentIntentId) {
        try {
          const sessions = await stripe.checkout.sessions.list({ payment_intent: paymentIntentId, limit: 1 });
          session = sessions.data[0] || null;
        } catch (sessErr) {
          console.error('Error recuperando sesión Checkout para reversión financiera:', sessErr);
        }
      }

      // M03-005: Si no existe Checkout.Session (renovación recurrente de Invoice/Subscription), inspeccionar invoice.subscription
      let invoiceMetaType: string | undefined = undefined;
      let invoiceSubId: string | undefined = undefined;
      let invoiceEmail = '';
      if (!session && targetCharge.invoice) {
        try {
          const invoiceId = typeof targetCharge.invoice === 'string' ? targetCharge.invoice : targetCharge.invoice.id;
          if (invoiceId) {
            const inv = await stripe.invoices.retrieve(invoiceId, { expand: ['subscription'] });
            invoiceEmail = (inv.customer_email || '').toLowerCase().trim();
            const subObj = typeof inv.subscription === 'object' && inv.subscription ? inv.subscription : null;
            invoiceSubId = typeof inv.subscription === 'string' ? inv.subscription : subObj?.id;
            invoiceMetaType = subObj?.metadata?.type || (invoiceSubId ? 'premium_candidate' : undefined);
          }
        } catch (invErr) {
          console.error('Error recuperando invoice/subscription en reversión financiera:', invErr);
        }
      }

      // SEC-029: Usar únicamente el correo verificado en sesión/factura/metadata
      const targetEmail = (
        session?.customer_details?.email ||
        session?.metadata?.email ||
        invoiceEmail ||
        (!customerId ? (targetCharge.billing_details?.email || targetCharge.receipt_email) : '') ||
        ''
      ).toLowerCase().trim();

      const resolvedMetaType = session?.metadata?.type || invoiceMetaType;
      const subIdToCancel =
        invoiceSubId ||
        (typeof session?.subscription === 'string' ? session.subscription : (session?.subscription as Stripe.Subscription | null)?.id);

      if (shouldRevoke) {
        const client = await pool.connect();
        try {
          if ((resolvedMetaType === 'sponsored_job' || !resolvedMetaType) && session?.metadata?.jobId) {
            // R3-M03-016: Filtrar sponsored_jobs por stripe_session_id y no desactivar vacante previa vigente en reembolso de renovación
            if (session.metadata?.renewal === 'true') {
              const revDays = session.metadata?.plan === 'destacado_basico' ? 15 : 30;
              await client.query(
                `UPDATE jobs
                 SET featured_expires_at = DATE_SUB(featured_expires_at, INTERVAL ${revDays === 15 ? 15 : 30} DAY),
                     is_featured = IF(DATE_SUB(featured_expires_at, INTERVAL ${revDays === 15 ? 15 : 30} DAY) > NOW(), is_featured, FALSE),
                     is_active = IF(DATE_SUB(featured_expires_at, INTERVAL ${revDays === 15 ? 15 : 30} DAY) > NOW(), is_active, FALSE),
                     archived_reason = IF(DATE_SUB(featured_expires_at, INTERVAL ${revDays === 15 ? 15 : 30} DAY) > NOW(), archived_reason, $2)
                 WHERE id = $1`,
                [session.metadata.jobId, statusLabel]
              );
            } else {
              await client.query(
                "UPDATE jobs SET is_active = FALSE, is_featured = FALSE, archived_reason = $2 WHERE id = $1",
                [session.metadata.jobId, statusLabel]
              );
            }
            if (session.id) {
              await client.query(
                "UPDATE sponsored_jobs SET status = $2 WHERE stripe_session_id = $3 AND job_id = $1",
                [session.metadata.jobId, statusLabel, session.id]
              );
              await client
                .query(
                  "UPDATE recruiter_affiliates SET commission_status = 'reverted' WHERE stripe_session_id = $1 AND referred_company_name IS NOT NULL AND commission_paid = FALSE",
                  [session.id]
                )
                .catch(async () => {
                  await client.query(
                    "DELETE FROM recruiter_affiliates WHERE stripe_session_id = $1 AND referred_company_name IS NOT NULL AND commission_paid = FALSE",
                    [session.id]
                  );
                });
            }
          } else if (resolvedMetaType === 'newsletter_sponsor' && session?.metadata?.sponsorId) {
            await client.query("UPDATE newsletter_sponsors SET status = $2 WHERE id = $1", [session.metadata.sponsorId, statusLabel]);
          } else if (resolvedMetaType === 'job_pack' && session?.id) {
            // R3-M03-003: Revocar créditos B2B restantes y vacantes canjeadas ante reembolso total o disputa
            const packRes = await client.query(
              'SELECT id, credits_total, credits_remaining FROM recruiter_credits WHERE stripe_session_id = $1 LIMIT 1 FOR UPDATE',
              [session.id]
            );
            let revokedPackId: number | null = null;
            let revokedCredits = 0;
            let revokedJobsCount = 0;
            if (packRes.rows && packRes.rows.length > 0) {
              revokedPackId = Number(packRes.rows[0].id);
              revokedCredits = Number(packRes.rows[0].credits_remaining || 0);
              await client.query(
                'UPDATE recruiter_credits SET credits_remaining = 0, expires_at = NOW() WHERE id = $1',
                [revokedPackId]
              );
              const redeemedRes = await client.query(
                "SELECT id, job_id FROM sponsored_jobs WHERE stripe_session_id LIKE CONCAT('credit:', $1, ':%')",
                [String(revokedPackId)]
              );
              for (const rRow of redeemedRes.rows || []) {
                const rJobId = rRow.job_id;
                await client.query('UPDATE sponsored_jobs SET status = $2 WHERE id = $1', [rRow.id, statusLabel]);
                if (rJobId) {
                  await client.query(
                    'UPDATE jobs SET is_active = FALSE, is_featured = FALSE, archived_reason = $2 WHERE id = $1',
                    [rJobId, statusLabel]
                  );
                  revokedJobsCount += 1;
                }
              }
            }
            await sendTelegramAdminMessage(
              `🚨 <b>PACK B2B REVOCADO (${escapeHtml(statusLabel.toUpperCase())})</b>\n\n🎫 <b>Pack ID:</b> ${revokedPackId ?? 'N/A'}\n📉 <b>Créditos anulados:</b> ${revokedCredits}\n🗂️ <b>Vacantes desactivadas:</b> ${revokedJobsCount}`,
              { topic: 'security', parseMode: 'HTML' }
            ).catch(() => {});
          } else if (resolvedMetaType === 'display_sponsor') {
            if (subIdToCancel) {
              await client.query("UPDATE display_sponsors SET status = $2 WHERE stripe_subscription_id = $1", [subIdToCancel, statusLabel]).catch(() => {});
            } else if (session?.metadata?.sponsorId) {
              await client.query("UPDATE display_sponsors SET status = $2 WHERE id = $1", [session.metadata.sponsorId, statusLabel]).catch(() => {});
            }
            if (process.env.REDIS_URL) {
              await execLocalRedisCommands(process.env.REDIS_URL, [['DEL', 'cache:ads:active_sponsors:v1']]).catch(() => {});
            }
          } else if (resolvedMetaType === 'market_report' && session?.id) {
            await client.query(
              `INSERT INTO report_downloads (session_id, email, plan, download_count, max_downloads, last_downloaded_at)
               VALUES ($1, $2, $3, 5, 5, NOW())
               ON DUPLICATE KEY UPDATE download_count = COALESCE(max_downloads, 5)`,
              [session.id, targetEmail || '', session.metadata?.plan || 'full']
            );
          } else if (resolvedMetaType === 'premium_candidate' || !resolvedMetaType) {
            if (customerId) {
              await client.query("UPDATE subscribers SET is_premium = FALSE WHERE stripe_customer_id = $1", [customerId]);
            }
            if (targetEmail && !customerId) {
              await client.query("UPDATE subscribers SET is_premium = FALSE WHERE email = $1", [targetEmail]);
            }
          }
          if (event.type === 'charge.dispute.created' && subIdToCancel) {
            await stripe.subscriptions.cancel(subIdToCancel).catch(() => {});
          }
          console.warn(`🚨 Privilegios revocados por ${event.type} (cliente: ${maskEmail(targetEmail)}, sesión: ${session?.id || 'invoice'}).`);
        } catch (revokeErr) {
          try { await pool.query("DELETE FROM stripe_processed_events WHERE event_id = $1", [event.id]); } catch {}
          console.error(`Error revocando privilegios tras ${event.type}:`, revokeErr);
          return NextResponse.json({ error: 'Error interno en la BD' }, { status: 500 });
        } finally {
          client.release();
        }
      }

      // M03-005: Registrar siempre el movimiento negativo (también en reembolsos parciales)
      const reversedCents =
        event.type === 'charge.refunded'
          ? Number(targetCharge.amount_refunded || targetCharge.amount || 0)
          : Number(targetCharge.amount || 0);
      if (reversedCents > 0) {
        const revLedgerOk = await recordPaymentLedgerEntry({
          provider: 'stripe',
          providerEventId: event.id,
          productLine: mapStripeMetadataToProductLine(resolvedMetaType),
          amountGrossCents: -Math.abs(reversedCents),
          feeCents: 0,
          currency: (targetCharge.currency || 'eur').toUpperCase(),
          status: event.type === 'charge.dispute.created' ? 'disputed' : 'refunded',
          customerRef: targetEmail || customerId || null,
          metadata: {
            stripe_event_type: event.type,
            partial_refund: !shouldRevoke && event.type === 'charge.refunded',
          },
        });
        if (!revLedgerOk && process.env.REDIS_URL) {
          await execLocalRedisCommands(process.env.REDIS_URL, [
            ['LPUSH', 'ledger:failed_events', JSON.stringify({ eventId: event.id, type: event.type, productLine: mapStripeMetadataToProductLine(resolvedMetaType), amountGrossCents: -Math.abs(reversedCents), status: event.type === 'charge.dispute.created' ? 'disputed' : 'refunded' })],
          ]).catch(() => {});
        }
      }
    }
  }

  return NextResponse.json({ received: true });
}
