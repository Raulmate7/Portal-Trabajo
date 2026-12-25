import { NextResponse } from 'next/server';
import stripe from '@/lib/stripe';
import pool from '@/lib/db';
import crypto from 'crypto';
import { checkoutLimiter, getClientIp } from '@/lib/rate-limit';
import { BASE_URL } from '@/lib/constants';
import { isSafePublicUrl, isValidApiOrigin } from '@/lib/urlSafety';
import { isSafePublicUrlWithDns } from '@/lib/urlSafetyServer';
import { slugify } from '@/lib/slug';
import { verifyTurnstileToken } from '@/lib/turnstile';
import { JOB_PRICING_PLANS, VALID_JOB_PLAN_IDS } from '@/lib/pricingPlans';

const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

export async function POST(request: Request) {
  // VULN-30: Validación estricta de origen permitido (CORS/CSRF prevention)
  if (!isValidApiOrigin(request, BASE_URL)) {
    return NextResponse.json({ error: 'Origen de petición no autorizado' }, { status: 403 });
  }

  const ip = getClientIp(request);
  const rateLimit = await checkoutLimiter.limitAsync(ip);
  if (!rateLimit.success) {
    return new NextResponse('Too Many Requests', { status: 429 });
  }

  try {
    const body = await request.json().catch(() => ({}));
    // SEC-2026-035: Verificación Turnstile incondicional en endpoints de checkout
    const turnstileOk = await verifyTurnstileToken(body.turnstileToken || body['cf-turnstile-response'], ip);
    if (!turnstileOk) {
      return NextResponse.json({ error: 'Verificación anti-bot fallida. Recarga e inténtalo de nuevo.' }, { status: 400 });
    }
    const { title, company, company_email, company_phone, company_nif, company_fiscal_address, privacy_accepted, waiver_accepted, location, salary, description_snippet, url_source, category, plan = 'destacado_pro', affiliate_code } = body;

    if (!title || !company || !url_source) {
      return NextResponse.json({ error: 'Faltan campos obligatorios' }, { status: 400 });
    }
    if (privacy_accepted !== true) {
      return NextResponse.json({ error: 'Debes aceptar la Política de Privacidad y Condiciones Generales.' }, { status: 400 });
    }
    if (waiver_accepted !== true) {
      return NextResponse.json({ error: 'Debes aceptar la renuncia expresa al derecho de desistimiento (Art. 103.m TRLGDCU).' }, { status: 400 });
    }
    const cleanNif = typeof company_nif === 'string' ? company_nif.trim() : '';
    const cleanFiscalAddress = typeof company_fiscal_address === 'string' ? company_fiscal_address.trim() : '';
    if (cleanNif.length < 5 || cleanNif.length > 64 || cleanFiscalAddress.length < 5 || cleanFiscalAddress.length > 255) {
      return NextResponse.json({ error: 'Debes indicar un NIF/CIF y domicilio fiscal válidos (RD 1619/2012).' }, { status: 400 });
    }

    // 1. Validación estricta unificada de longitudes y tipos
    if (typeof title !== 'string' || title.trim().length < 5 || title.trim().length > 150) {
      return NextResponse.json({ error: 'El título debe tener entre 5 y 150 caracteres' }, { status: 400 });
    }
    if (typeof company !== 'string' || company.trim().length < 2 || company.trim().length > 120) {
      return NextResponse.json({ error: 'La empresa debe tener entre 2 y 120 caracteres' }, { status: 400 });
    }
    if (typeof url_source !== 'string' || url_source.trim().length === 0 || url_source.trim().length > 500) {
      return NextResponse.json({ error: 'La URL es inválida o supera los 500 caracteres' }, { status: 400 });
    }
    const cleanEmailRaw = typeof company_email === 'string' ? company_email.trim().toLowerCase() : '';
    if (!cleanEmailRaw || !EMAIL_REGEX.test(cleanEmailRaw) || cleanEmailRaw.length > 150) {
      return NextResponse.json({ error: 'Debes proporcionar un correo corporativo válido (máximo 150 caracteres).' }, { status: 400 });
    }
    const cleanSalary = typeof salary === 'string' ? salary.trim() : '';
    const EVASIVE_SALARY_RE = /^(?:a\s+convenir|seg[uú]n\s+val[ií]a|competitivo|consultar|n\/?a|negociable|por\s+definir)$/i;
    if (cleanSalary.length < 3 || cleanSalary.length > 80 || !/\d/.test(cleanSalary) || EVASIVE_SALARY_RE.test(cleanSalary)) {
      return NextResponse.json(
        { error: 'La banda salarial numérica es obligatoria (ej. 40.000€ - 55.000€, Directiva UE 2023/970).' },
        { status: 400 }
      );
    }
    const cleanDesc = typeof description_snippet === 'string' ? description_snippet.trim() : '';
    if (cleanDesc.length < 50 || cleanDesc.length > 15000) {
      return NextResponse.json({ error: 'La descripción debe tener entre 50 y 15.000 caracteres.' }, { status: 400 });
    }
    const cleanLocation = typeof location === 'string' && location.trim().length >= 2 ? location.trim().slice(0, 120) : 'Remoto';
    const ALLOWED_CATEGORIES = new Set(['Backend', 'Frontend', 'Fullstack', 'Cloud & DevOps', 'Data & AI', 'Mobile', 'Ciberseguridad', 'QA', 'Otros']);
    const cleanCategory = typeof category === 'string' && ALLOWED_CATEGORIES.has(category.trim()) ? category.trim() : 'Otros';
    const cleanPhone = typeof company_phone === 'string' && company_phone.trim() ? company_phone.trim().slice(0, 30) : null;

    // VULN-14: Normalización canónica del plan seleccionado con matriz centralizada
    const rawPlan = (plan || 'destacado_pro').toString().trim().toLowerCase();
    const selectedPlan = rawPlan === 'destacado_30d' ? 'destacado_pro' : rawPlan;
    if (!VALID_JOB_PLAN_IDS.has(selectedPlan)) {
      return NextResponse.json({ error: 'Plan seleccionado no válido' }, { status: 400 });
    }
    const planConfig = JOB_PRICING_PLANS[selectedPlan];

    // Validar formato, protocolo y destino público real vía DNS (SEC-2026-048)
    const cleanUrlSource = url_source.trim();
    if (!(await isSafePublicUrlWithDns(cleanUrlSource))) {
      return NextResponse.json({ error: 'La URL de la oferta no es válida o apunta a una dirección no permitida' }, { status: 400 });
    }

    // M03-004: Validar configuración fiscal B2B antes de cualquier INSERT en BD
    const b2bTaxRateId = (process.env.STRIPE_B2B_TAX_RATE_ID || '').trim();
    if (process.env.NODE_ENV === 'production' && process.env.STRIPE_AUTOMATIC_TAX !== 'true' && !b2bTaxRateId) {
      console.error('[TAX] Configuración fiscal B2B incompleta: falta STRIPE_AUTOMATIC_TAX=true o STRIPE_B2B_TAX_RATE_ID.');
      return NextResponse.json(
        { error: 'Pasarela B2B temporalmente indisponible por configuración fiscal pendiente.' },
        { status: 503 }
      );
    }

    // Validación de código de afiliado seguro y existencia real en la base de datos (VULN-25)
    let cleanAffiliateCode = '';
    if (affiliate_code && typeof affiliate_code === 'string') {
      const trimmedCode = affiliate_code.trim();
      if (/^RECR-[A-Z0-9]{4,12}$/i.test(trimmedCode)) {
        cleanAffiliateCode = trimmedCode.toUpperCase();
        const checkAffClient = await pool.connect();
        try {
          const affRes = await checkAffClient.query(
            "SELECT 1 FROM recruiter_affiliates WHERE affiliate_code = $1 LIMIT 1",
            [cleanAffiliateCode]
          );
          if (!affRes.rows || affRes.rows.length === 0) {
            cleanAffiliateCode = ''; // Descartar código inexistente
          }
        } catch {
          cleanAffiliateCode = '';
        } finally {
          checkAffClient.release();
        }
      }
    }

    // Validación rigurosa de formato de correo (obligatorio y <= 150 chars para metadata Stripe)
    const validCustomerEmail = cleanEmailRaw;

    // 2. Insertar la oferta en la base de datos con is_active = FALSE y is_featured = FALSE (pendiente de pago)
    const jobId = crypto.randomUUID();
    const client = await pool.connect();
    try {
      // B2B-028: Purgar únicamente borradores abandonados sin pago ni archivo previo
      try {
        await client.query(
          `DELETE FROM jobs
           WHERE is_active = FALSE
             AND created_at < DATE_SUB(NOW(), INTERVAL $1 HOUR)
             AND (plan LIKE 'destacado_%' OR plan = 'abandoned')
             AND (moderation_status IS NULL OR moderation_status != 'auto_paid')
             AND expired_at IS NULL
             AND archived_reason IS NULL
             AND NOT EXISTS (
               SELECT 1 FROM sponsored_jobs s
               WHERE s.job_id = jobs.id AND s.status != 'pendiente'
             )`,
          [24]
        );
      } catch (purgeErr) {
        // Purga defensiva tolerante a fallos
      }

      const query = `
        INSERT INTO jobs (id, title, company, company_slug, company_email, location, salary, description_snippet, url_source, category, is_active, is_featured, created_at, plan)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, FALSE, FALSE, NOW(), $11)
      `;
      await client.query(query, [
        jobId,
        title.trim(),
        company.trim(),
        slugify(company.trim()).slice(0, 255) || null,
        validCustomerEmail,
        cleanLocation,
        cleanSalary,
        cleanDesc.slice(0, 2000),
        cleanUrlSource,
        cleanCategory,
        selectedPlan
      ]);

      try {
        await client.query(
          `INSERT INTO sponsored_jobs (company_name, company_email, company_phone, company_nif, company_fiscal_address, job_title, job_location, job_salary, job_description, job_url, plan, status, job_id, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'pendiente', $12, NOW())`,
          [
            company.trim(),
            validCustomerEmail,
            cleanPhone,
            cleanNif,
            cleanFiscalAddress,
            title.trim(),
            cleanLocation,
            cleanSalary,
            cleanDesc,
            cleanUrlSource,
            selectedPlan,
            jobId,
          ]
        );
      } catch (sponErr: any) {
        const msg = (sponErr?.message || '').toLowerCase();
        if (msg.includes('unknown column') || msg.includes('er_bad_field_error')) {
          await client.query(
            `INSERT INTO sponsored_jobs (company_name, company_email, company_phone, job_title, job_location, job_salary, job_description, job_url, plan, status, job_id, created_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'pendiente', $10, NOW())`,
            [
              company.trim(),
              validCustomerEmail,
              cleanPhone,
              title.trim(),
              cleanLocation,
              cleanSalary,
              cleanDesc,
              cleanUrlSource,
              selectedPlan,
              jobId,
            ]
          ).catch(() => {});
        }
      }
    } finally {
      client.release();
    }

    // 3. Determinar precio y datos del producto según el plan elegido (VULN-14: Fuente única de verdad)
    const unitAmount = planConfig.unitAmountCents;
    const planName = `${planConfig.name} - Portal Trabajo IT`;
    const planDesc = `${planConfig.description} (Oferta: "${title.trim()}" · +21% IVA aplicable).`;

    // 4. Crear la sesión de checkout en Stripe usando BASE_URL seguro
    let session;
    try {
      session = await stripe.checkout.sessions.create({
        allow_promotion_codes: true,
        billing_address_collection: 'required',
        tax_id_collection: { enabled: true },
        invoice_creation: { enabled: true },
        consent_collection: { terms_of_service: 'required' },
        ...(process.env.STRIPE_AUTOMATIC_TAX === 'true' ? { automatic_tax: { enabled: true } } : {}),
        line_items: [
          {
            price_data: {
              currency: 'eur',
              product_data: {
                name: planName,
                description: planDesc,
              },
              unit_amount: unitAmount,
              tax_behavior: 'exclusive',
            },
            quantity: 1,
            ...(process.env.STRIPE_AUTOMATIC_TAX !== 'true' && b2bTaxRateId ? { tax_rates: [b2bTaxRateId] } : {}),
          },
        ],
        mode: 'payment',
        customer_email: validCustomerEmail,
        success_url: `${BASE_URL}/publicar-oferta?success=true&job_id=${jobId}&session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${BASE_URL}/publicar-oferta?canceled=true`,
        metadata: {
          type: 'sponsored_job',
          jobId: String(jobId),
          plan: String(selectedPlan),
          affiliate_code: cleanAffiliateCode,
          company_email: validCustomerEmail || '',
          company_nif: cleanNif.slice(0, 64),
          company_fiscal_address: cleanFiscalAddress.slice(0, 200),
        },
      });
    } catch (stripeErr) {
      // VULN-13 & M03-004: Limpieza garantizada de jobs y sponsored_jobs huérfanos si Stripe rechaza la sesión
      const cleanupClient = await pool.connect();
      try {
        await cleanupClient.query("DELETE FROM sponsored_jobs WHERE job_id = $1 AND status = 'pendiente'", [jobId]);
        await cleanupClient.query("DELETE FROM jobs WHERE id = $1 AND is_active = FALSE", [jobId]);
      } catch (cleanErr) {
        try {
          await cleanupClient.query("DELETE FROM sponsored_jobs WHERE job_id = $1 AND status = 'pendiente'", [jobId]);
          await cleanupClient.query("UPDATE jobs SET is_active = FALSE, plan = 'abandoned' WHERE id = $1", [jobId]);
        } catch {}
      } finally {
        cleanupClient.release();
      }
      throw stripeErr;
    }

    return NextResponse.json({ url: session.url });
  } catch (error: any) {
    console.error('Error creando Stripe Checkout Session:', error);
    return NextResponse.json({ error: 'No se pudo iniciar la pasarela de pago. Por favor, revisa los datos e inténtalo de nuevo.' }, { status: 500 });
  }
}
