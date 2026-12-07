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
import { BASE_URL } from '@/lib/constants';
import { sendTransactionalEmail } from '@/lib/emailSender';
import { sendTelegramAdminMessage } from '@/lib/telegramAdmin';
import {
  mapStripeMetadataToProductLine,
  recordPaymentLedgerEntry,
} from '@/lib/paymentsLedger';
import {
  getExpectedJobPlanAmountCents,
  getExpectedMarketReportAmountCents,
  isValidPaidAmount,
  NEWSLETTER_SPONSOR_AMOUNT_CENTS,
  PREMIUM_CANDIDATE_AMOUNT_CENTS,
} from '@/lib/pricingPlans';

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
      // VULN-04 & SEC-2026-029: Validar importe mínimo esperado (bloqueando amount_total === 0 / null) sin devolver 400
      if (!isValidPaidAmount(session.amount_total, NEWSLETTER_SPONSOR_AMOUNT_CENTS)) {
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
            "SELECT status, company_name, company_email FROM newsletter_sponsors WHERE id = $1 LIMIT 1 FOR UPDATE",
            [sponsorId]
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
            if (sponsorEmail) {
              await sendTransactionalEmail({
                to: sponsorEmail,
                from: process.env.EMAIL_FROM || 'Portal Trabajo IT <alertas@portalempleoit.com>',
                subject: 'Patrocinio de Newsletter confirmado — Envía tu creatividad',
                context: 'stripe_webhook_newsletter_sponsor',
                timeoutMs: 4000,
                html: `<p>Hola ${escapeHtml(sponsorCompany)},</p><p>Hemos confirmado tu pago para patrocinar la próxima edición del boletín semanal de <strong>Portal Trabajo IT</strong>. Tu marca aparecerá en el bloque oficial de patrocinio del próximo envío.</p><p>Para maquetar tu bloque a tiempo, responde a este correo o escribe a <strong>contacto@portalempleoit.com</strong> adjuntando:</p><ul><li>Logotipo en alta resolución (PNG/SVG, fondo transparente).</li><li>Titular breve y texto descriptivo (2-3 líneas, máx. 240 caracteres).</li><li>URL de destino final con parámetros UTM si lo deseas.</li></ul>`,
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
    // --- Caso B: Suscripción de Candidato Premium ---
    else if (type === 'premium_candidate') {
      // VULN-04 & SEC-2026-029: Validar importe mínimo esperado (4.99€ = 499 céntimos, bloqueando 0/null)
      if (!isValidPaidAmount(session.amount_total, PREMIUM_CANDIDATE_AMOUNT_CENTS)) {
        await logSecurityEvent('SECURITY_CRITICAL', 'stripe_underpaid_session', {
          sessionId: session.id,
          type: 'premium_candidate',
          amountTotal: session.amount_total,
          expectedAmount: PREMIUM_CANDIDATE_AMOUNT_CENTS,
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

      // VULN-04 & SEC-2026-029: Fuente única (999 céntimos full / 4900 enterprise) + rechazo de 0/null
      if (!isValidPaidAmount(session.amount_total, expectedReportAmount)) {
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
    // --- Caso D: Oferta de trabajo destacada estándar ---
    else {
      const jobId = session.metadata?.jobId;
      const plan = session.metadata?.plan || 'destacado_30d';

      // Validar importe según matriz centralizada de planes
      const expectedJobAmount = getExpectedJobPlanAmountCents(plan);

      // VULN-04 & SEC-2026-029: Bloquear amount_total === 0 / null / inferior sin provocar reintentos 400
      if (!isValidPaidAmount(session.amount_total, expectedJobAmount)) {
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
            "SELECT id, is_active, is_featured, company, title, title_es, location, category, salary, description_snippet, url_source FROM jobs WHERE id = $1 LIMIT 1 FOR UPDATE",
            [jobId]
          );

          if (!checkJobRes.rows || checkJobRes.rows.length === 0) {
            console.warn(`⚠️ Oferta ID ${jobId} no encontrada en la base de datos.`);
            await client.query('ROLLBACK');
            return NextResponse.json({ received: true });
          }

          const existingJob = checkJobRes.rows[0];
          const isAlreadyFeatured = Boolean(existingJob.is_featured);

          const intervalDays = plan === 'destacado_basico' ? 15 : 30;
          // VULN-01: Se elimina la interpolación dinámica de cadenas en SQL. Se utiliza un literal estricto validado por whitelist.
          const intervalClause = intervalDays === 15 ? 'INTERVAL 15 DAY' : 'INTERVAL 30 DAY';

          if (isAlreadyFeatured) {
            console.log(`ℹ️ Oferta ID ${jobId} ya estaba activada y destacada previamente. Omitiendo recálculo de días.`);
          } else {
            // Activar la oferta, marcarla como destacada y establecer expiración de destacado
            const query = `
              UPDATE jobs 
              SET is_active = TRUE, 
                  is_featured = TRUE,
                  moderation_status = 'auto_paid',
                  featured_expires_at = DATE_ADD(NOW(), ${intervalClause}),
                  plan = $2
              WHERE id = $1
            `;
            await client.query(query, [jobId, plan]);
            try {
              revalidateTag('jobs:list');
              revalidateTag('salaries:stats');
              revalidatePath('/');
            } catch {}
            console.log(`✅ Oferta ID ${jobId} activada y destacada exitosamente por ${intervalDays} días con el Plan ${plan}.`);
          }

          const payerEmail = (
            session.metadata?.company_email ||
            session.customer_details?.email || 
            session.customer_email || 
            ''
          ).toLowerCase().trim();

          // Vincular de forma segura a sponsored_jobs para el panel del reclutador (Vector 13 & 15, SEC-2026-030)
          if (payerEmail && existingJob.url_source) {
            try {
              const checkSpon = await client.query(
                "SELECT id FROM sponsored_jobs WHERE job_id = $1 OR (company_email = $2 AND job_url = $3) LIMIT 1 FOR UPDATE",
                [jobId, payerEmail, existingJob.url_source]
              );
              if (!checkSpon.rows || checkSpon.rows.length === 0) {
                await client.query(
                  `INSERT INTO sponsored_jobs (company_name, company_email, company_nif, company_fiscal_address, job_title, job_location, job_salary, job_description, job_url, plan, status, stripe_session_id, job_id, created_at)
                   VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'aprobado', $11, $12, NOW())`,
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
                    jobId,
                  ]
                );
              } else {
                await client.query(
                  "UPDATE sponsored_jobs SET company_email = COALESCE(NULLIF($1, ''), company_email), status = 'aprobado', plan = $2, stripe_session_id = COALESCE(stripe_session_id, $3), job_id = COALESCE(job_id, $4) WHERE id = $5",
                  [payerEmail, plan, session.id, jobId, checkSpon.rows[0].id]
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

          if (!isAlreadyFeatured) {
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
              if (existingJob.category) indexNowUrls.push(`${BASE_URL}/trabajos/${slugify(existingJob.category)}`);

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

    // Libro contable M3 (idempotente por event.id y sin almacenar PII)
    await recordPaymentLedgerEntry({
      provider: 'stripe',
      providerEventId: event.id,
      productLine: mapStripeMetadataToProductLine(type),
      amountGrossCents: Number(session.amount_total || 0),
      currency: (session.currency || 'eur').toUpperCase(),
      status: 'succeeded',
      customerRef: session.customer_details?.email || (typeof session.customer === 'string' ? session.customer : null),
      metadata: {
        stripe_event_type: event.type,
        plan: session.metadata?.plan || null,
        fee_estimated: true,
      },
    });
  }

  // 2. Manejo de fallos en pagos asíncronos (Asegurar que la oferta permanezca inactiva)
  else if (event.type === 'checkout.session.async_payment_failed') {
    const session = event.data.object as Stripe.Checkout.Session;
    await recordPaymentLedgerEntry({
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

  // 3. SEC-033: Ciclo de vida de suscripción, renovaciones (invoice.payment_succeeded) y revocación por cancelación/impago
  else if (
    event.type === 'customer.subscription.deleted' ||
    event.type === 'invoice.payment_failed' ||
    event.type === 'invoice.payment_succeeded'
  ) {
    if (event.type === 'customer.subscription.deleted') {
      const subscription = event.data.object as Stripe.Subscription;
      const customerId = typeof subscription.customer === 'string' ? subscription.customer : subscription.customer?.id;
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
    const customerId = typeof invoice.customer === 'string' ? invoice.customer : invoice.customer?.id;
    const customerEmail = (invoice.customer_email || '').toLowerCase().trim();

    if (event.type === 'invoice.payment_succeeded') {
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

    if (shouldRevoke && targetCharge) {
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

      // SEC-029: Usar únicamente el correo verificado en sesión/metadata; nunca billing_details.email si ya hay customerId
      const targetEmail = (
        session?.customer_details?.email ||
        session?.metadata?.email ||
        (!customerId ? (targetCharge.billing_details?.email || targetCharge.receipt_email) : '') ||
        ''
      ).toLowerCase().trim();

      const client = await pool.connect();
      try {
        const metaType = session?.metadata?.type;
        if ((metaType === 'sponsored_job' || !metaType) && session?.metadata?.jobId) {
          await client.query(
            "UPDATE jobs SET is_active = FALSE, is_featured = FALSE, archived_reason = $2 WHERE id = $1",
            [session.metadata.jobId, statusLabel]
          );
          await client.query(
            "UPDATE sponsored_jobs SET status = $2 WHERE job_id = $1",
            [session.metadata.jobId, statusLabel]
          );
          if (session.id) {
            await client.query(
              "DELETE FROM recruiter_affiliates WHERE stripe_session_id = $1 AND referred_company_name IS NOT NULL AND commission_paid = FALSE",
              [session.id]
            );
          }
        } else if (metaType === 'newsletter_sponsor' && session?.metadata?.sponsorId) {
          await client.query("UPDATE newsletter_sponsors SET status = $2 WHERE id = $1", [session.metadata.sponsorId, statusLabel]);
        } else if (metaType === 'market_report' && session?.id) {
          await client.query(
            `INSERT INTO report_downloads (session_id, email, plan, download_count, max_downloads, last_downloaded_at)
             VALUES ($1, $2, $3, 5, 5, NOW())
             ON DUPLICATE KEY UPDATE download_count = COALESCE(max_downloads, 5)`,
            [session.id, targetEmail || '', session.metadata?.plan || 'full']
          );
        } else if (metaType === 'premium_candidate' || !metaType) {
          if (customerId) {
            await client.query("UPDATE subscribers SET is_premium = FALSE WHERE stripe_customer_id = $1", [customerId]);
          }
          if (targetEmail && !customerId) {
            await client.query("UPDATE subscribers SET is_premium = FALSE WHERE email = $1", [targetEmail]);
          }
        }
        console.warn(`🚨 Privilegios revocados por ${event.type} (cliente: ${maskEmail(targetEmail)}, sesión: ${session?.id || 'n/a'}).`);
      } catch (revokeErr) {
        try { await pool.query("DELETE FROM stripe_processed_events WHERE event_id = $1", [event.id]); } catch {}
        console.error(`Error revocando privilegios tras ${event.type}:`, revokeErr);
        return NextResponse.json({ error: 'Error interno en la BD' }, { status: 500 });
      } finally {
        client.release();
      }

      const reversedCents =
        event.type === 'charge.refunded'
          ? Number(targetCharge.amount_refunded || targetCharge.amount || 0)
          : Number(targetCharge.amount || 0);
      await recordPaymentLedgerEntry({
        provider: 'stripe',
        providerEventId: event.id,
        productLine: mapStripeMetadataToProductLine(session?.metadata?.type),
        amountGrossCents: -Math.abs(reversedCents),
        feeCents: 0,
        currency: (targetCharge.currency || 'eur').toUpperCase(),
        status: event.type === 'charge.dispute.created' ? 'disputed' : 'refunded',
        customerRef: targetEmail || customerId || null,
        metadata: { stripe_event_type: event.type },
      });
    }
  }

  return NextResponse.json({ received: true });
}
