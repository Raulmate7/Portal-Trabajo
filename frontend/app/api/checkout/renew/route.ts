import { NextRequest, NextResponse } from 'next/server';
import stripe from '@/lib/stripe';
import pool from '@/lib/db';
import { BASE_URL } from '@/lib/constants';
import { checkoutLimiter, getClientIp } from '@/lib/rate-limit';
import { getRecruiterSessionEmail } from '@/lib/recruiterSession';
import { JOB_PRICING_PLANS, VALID_JOB_PLAN_IDS } from '@/lib/pricingPlans';
import { isValidApiOrigin } from '@/lib/urlSafety';

export const dynamic = 'force-dynamic';

/**
 * POST /api/checkout/renew — Renovación o upgrade en 1 clic de una oferta existente desde /empresa-dashboard (M03-013).
 */
export async function POST(request: NextRequest) {
  if (!isValidApiOrigin(request, BASE_URL)) {
    return NextResponse.json({ error: 'Origen de petición no autorizado' }, { status: 403 });
  }

  const ip = getClientIp(request);
  const rl = await checkoutLimiter.limitAsync(ip);
  if (!rl.success) {
    return NextResponse.json({ error: 'Demasiadas peticiones. Espera un momento.' }, { status: 429 });
  }

  const recruiterEmail = await getRecruiterSessionEmail();
  if (!recruiterEmail) {
    return NextResponse.json({ error: 'Debes iniciar sesión en el Panel de Empresa.' }, { status: 401 });
  }

  const body = await request.json().catch(() => ({} as Record<string, unknown>));
  const jobId = String(body.jobId || '').trim();
  const rawPlan = String(body.plan || 'destacado_pro').trim().toLowerCase();
  const selectedPlan = rawPlan === 'destacado_30d' ? 'destacado_pro' : rawPlan;

  if (!jobId || !VALID_JOB_PLAN_IDS.has(selectedPlan)) {
    return NextResponse.json({ error: 'Oferta o plan de renovación inválido.' }, { status: 400 });
  }

  const planConfig = JOB_PRICING_PLANS[selectedPlan];
  const b2bTaxRateId = (process.env.STRIPE_B2B_TAX_RATE_ID || '').trim();
  if (process.env.NODE_ENV === 'production' && process.env.STRIPE_AUTOMATIC_TAX !== 'true' && !b2bTaxRateId) {
    return NextResponse.json(
      { error: 'Pasarela B2B temporalmente indisponible por configuración fiscal pendiente.' },
      { status: 503 }
    );
  }

  const client = await pool.connect();
  try {
    const jobRes = await client.query(
      `SELECT j.id, j.title, j.company, j.company_email, j.url_source
       FROM jobs j
       WHERE j.id = $1
         AND (
           LOWER(COALESCE(j.company_email, '')) = $2
           OR EXISTS (
             SELECT 1 FROM sponsored_jobs sj
             WHERE (sj.job_id = j.id OR sj.job_url = j.url_source)
               AND LOWER(sj.company_email) = $2
           )
         )
       LIMIT 1`,
      [jobId, recruiterEmail]
    );

    if (!jobRes.rows || jobRes.rows.length === 0) {
      return NextResponse.json({ error: 'Oferta no encontrada o sin permisos.' }, { status: 404 });
    }

    const jobRow = jobRes.rows[0];
    let companyNif = '';
    let companyFiscalAddress = '';
    try {
      const fiscalRes = await client.query(
        `SELECT company_nif, company_fiscal_address
         FROM sponsored_jobs
         WHERE LOWER(company_email) = $1
           AND (company_nif IS NOT NULL OR company_fiscal_address IS NOT NULL)
         ORDER BY id DESC
         LIMIT 1`,
        [recruiterEmail]
      );
      if (fiscalRes.rows && fiscalRes.rows.length > 0) {
        companyNif = String(fiscalRes.rows[0]?.company_nif || '').trim();
        companyFiscalAddress = String(fiscalRes.rows[0]?.company_fiscal_address || '').trim();
      }
    } catch {}

    const session = await stripe.checkout.sessions.create({
      payment_method_types: ['card'],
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
              name: `Renovación ${planConfig.name} - Portal Trabajo IT`,
              description: `${planConfig.description} (Oferta: "${String(jobRow.title).trim()}" · +21% IVA aplicable).`,
            },
            unit_amount: planConfig.unitAmountCents,
            tax_behavior: 'exclusive',
          },
          quantity: 1,
          ...(process.env.STRIPE_AUTOMATIC_TAX !== 'true' && b2bTaxRateId ? { tax_rates: [b2bTaxRateId] } : {}),
        },
      ],
      mode: 'payment',
      customer_email: recruiterEmail,
      success_url: `${BASE_URL}/empresa-dashboard?renewed=1&job_id=${encodeURIComponent(jobId)}&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${BASE_URL}/empresa-dashboard?canceled=1`,
      metadata: {
        type: 'sponsored_job',
        jobId: String(jobId),
        plan: String(selectedPlan),
        renewal: 'true',
        company_email: recruiterEmail,
        company_nif: companyNif.slice(0, 64),
        company_fiscal_address: companyFiscalAddress.slice(0, 200),
      },
    });

    return NextResponse.json({ url: session.url });
  } catch (err) {
    console.error('Error iniciando renovación Stripe 1 clic:', err);
    return NextResponse.json({ error: 'No se pudo iniciar la renovación en Stripe.' }, { status: 500 });
  } finally {
    client.release();
  }
}
