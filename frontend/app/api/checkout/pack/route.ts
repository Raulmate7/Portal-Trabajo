import { NextResponse } from 'next/server';
import crypto from 'crypto';
import stripe from '@/lib/stripe';
import { checkoutLimiter, getClientIp } from '@/lib/rate-limit';
import { BASE_URL } from '@/lib/constants';
import { isValidApiOrigin } from '@/lib/urlSafety';
import { verifyTurnstileToken } from '@/lib/turnstile';
import { getJobPackConfig } from '@/lib/pricingPlans';

const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

export async function POST(request: Request) {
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
    const turnstileOk = await verifyTurnstileToken(body.turnstileToken || body['cf-turnstile-response'], ip);
    if (!turnstileOk) {
      return NextResponse.json(
        { error: 'Verificación anti-bot fallida. Recarga e inténtalo de nuevo.' },
        { status: 400 }
      );
    }

    const {
      pack_id,
      company_name,
      company_email,
      company_nif,
      company_fiscal_address,
      privacy_accepted,
      waiver_accepted,
      affiliate_code,
    } = body;
    const cleanAffiliateCode =
      typeof affiliate_code === 'string' && /^RECR-[A-Z0-9]{4,12}$/i.test(affiliate_code.trim())
        ? affiliate_code.trim().toUpperCase()
        : '';

    const packConfig = getJobPackConfig(typeof pack_id === 'string' ? pack_id : null);
    if (!packConfig) {
      return NextResponse.json({ error: 'Pack multi-vacante no válido.' }, { status: 400 });
    }

    const cleanCompany = typeof company_name === 'string' ? company_name.trim() : '';
    const cleanEmail = typeof company_email === 'string' ? company_email.trim().toLowerCase() : '';
    const cleanNif = typeof company_nif === 'string' ? company_nif.trim() : '';
    const cleanFiscalAddress = typeof company_fiscal_address === 'string' ? company_fiscal_address.trim() : '';

    if (cleanCompany.length < 2 || cleanCompany.length > 120) {
      return NextResponse.json({ error: 'Indica una razón social válida (2-120 caracteres).' }, { status: 400 });
    }
    if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail) || cleanEmail.length > 150) {
      return NextResponse.json({ error: 'Indica un correo corporativo válido.' }, { status: 400 });
    }
    if (cleanNif.length < 5 || cleanNif.length > 64 || cleanFiscalAddress.length < 5 || cleanFiscalAddress.length > 255) {
      return NextResponse.json(
        { error: 'Debes indicar un NIF/CIF y domicilio fiscal válidos (RD 1619/2012).' },
        { status: 400 }
      );
    }
    if (privacy_accepted !== true || waiver_accepted !== true) {
      return NextResponse.json(
        { error: 'Debes aceptar la Política de Privacidad y la renuncia de desistimiento B2B (Art. 103.m TRLGDCU).' },
        { status: 400 }
      );
    }

    const b2bTaxRateId = (process.env.STRIPE_B2B_TAX_RATE_ID || '').trim();
    if (process.env.NODE_ENV === 'production' && process.env.STRIPE_AUTOMATIC_TAX !== 'true' && !b2bTaxRateId) {
      console.error('[TAX] Configuración fiscal B2B incompleta en /api/checkout/pack.');
      return NextResponse.json(
        { error: 'Pasarela B2B temporalmente indisponible por configuración fiscal pendiente.' },
        { status: 503 }
      );
    }

    // R3-M03-020: Clave de idempotencia anti-doble-clic por minuto
    const minuteBucket = Math.floor(Date.now() / 60000);
    const idempotencyKey = crypto
      .createHash('sha256')
      .update(`pack:${cleanEmail}:${packConfig.id}:${minuteBucket}`)
      .digest('hex');

    const session = await stripe.checkout.sessions.create(
      {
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
                name: `${packConfig.name} — Portal Trabajo IT`,
                description: `${packConfig.description} (+21% IVA aplicable).`,
              },
              unit_amount: packConfig.unitAmountCents,
              tax_behavior: 'exclusive',
            },
            quantity: 1,
            ...(process.env.STRIPE_AUTOMATIC_TAX !== 'true' && b2bTaxRateId ? { tax_rates: [b2bTaxRateId] } : {}),
          },
        ],
        mode: 'payment',
        customer_email: cleanEmail,
        success_url: `${BASE_URL}/precios?pack_success=true&pack=${encodeURIComponent(packConfig.id)}&session_id={CHECKOUT_SESSION_ID}#packs-b2b`,
        cancel_url: `${BASE_URL}/precios?pack_canceled=true#packs-b2b`,
        metadata: {
          type: 'job_pack',
          pack_id: packConfig.id,
          plan: packConfig.id,
          target_job_plan: packConfig.targetJobPlan,
          credits_total: String(packConfig.creditsTotal),
          company_name: cleanCompany.slice(0, 120),
          company_email: cleanEmail,
          company_nif: cleanNif.slice(0, 64),
          company_fiscal_address: cleanFiscalAddress.slice(0, 200),
          ...(cleanAffiliateCode ? { affiliate_code: cleanAffiliateCode } : {}),
        },
      },
      { idempotencyKey }
    );

    return NextResponse.json({ url: session.url });
  } catch (error) {
    console.error('Error creando Checkout Session para Pack B2B:', error);
    return NextResponse.json(
      { error: 'No se pudo iniciar la pasarela de pago. Inténtalo de nuevo.' },
      { status: 500 }
    );
  }
}
