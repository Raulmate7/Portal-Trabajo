import { NextResponse } from 'next/server';
import stripe from '@/lib/stripe';
import { checkoutLimiter, getClientIp } from '@/lib/rate-limit';
import { BASE_URL } from '@/lib/constants';
import { isValidApiOrigin } from '@/lib/urlSafety';
import { verifyTurnstileToken } from '@/lib/turnstile';
import { MARKET_REPORT_PLANS } from '@/lib/pricingPlans';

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
    const { email, type = 'full', waiver_accepted, privacy_accepted, company_nif, company_fiscal_address } = body;

    // R3-M03-009: Exigir privacy_accepted y datos fiscales B2B (RD 1619/2012) en plan Enterprise
    if (privacy_accepted !== true) {
      return NextResponse.json(
        { error: 'Debes aceptar la Política de Privacidad antes de continuar.' },
        { status: 400 }
      );
    }

    if (waiver_accepted !== true) {
      return NextResponse.json(
        { error: 'Debes aceptar la renuncia al derecho de desistimiento de 14 días para la entrega digital inmediata (Art. 103.m TRLGDCU).' },
        { status: 400 }
      );
    }

    const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
    const cleanEmail = (email || '').toString().trim().toLowerCase();

    if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail) || cleanEmail.length > 120) {
      return NextResponse.json({ error: 'Por favor, proporciona un correo válido.' }, { status: 400 });
    }

    const selectedType = type === 'enterprise' ? 'enterprise' : 'full';
    const cleanNif = typeof company_nif === 'string' ? company_nif.trim().slice(0, 64) : '';
    const cleanFiscalAddress = typeof company_fiscal_address === 'string' ? company_fiscal_address.trim().slice(0, 200) : '';
    if (selectedType === 'enterprise' && (cleanNif.length < 5 || cleanFiscalAddress.length < 5)) {
      return NextResponse.json(
        { error: 'Para el informe Enterprise debes indicar un NIF/CIF y domicilio fiscal válidos (RD 1619/2012).' },
        { status: 400 }
      );
    }
    
    let unitAmount: number = MARKET_REPORT_PLANS.full.unitAmountCents; // 9,99€ IVA incluido (Reporte Completo)
    let productName = 'Informe de Mercado IT Completo - Portal Trabajo IT';
    let productDesc = 'Estadísticas detalladas de salarios reales, ciudades y stacks tecnológicos en España (PDF completo, IVA incluido).';

    if (selectedType === 'enterprise') {
      unitAmount = MARKET_REPORT_PLANS.enterprise.unitAmountCents; // 49€ + IVA (Reporte de Empresa)
      productName = 'Informe de Mercado IT Custom (Empresas) - Portal Trabajo IT';
      productDesc = 'Datos históricos completos, segmentación tecnológica específica de tu competencia e informes de contratación en España (+21% IVA aplicable).';
    }

    const b2bTaxRateId = (process.env.STRIPE_B2B_TAX_RATE_ID || '').trim();
    if (selectedType === 'enterprise' && process.env.NODE_ENV === 'production' && process.env.STRIPE_AUTOMATIC_TAX !== 'true' && !b2bTaxRateId) {
      console.error('[TAX] Configuración fiscal B2B incompleta para informe Enterprise.');
      return NextResponse.json(
        { error: 'Pasarela B2B temporalmente indisponible por configuración fiscal pendiente.' },
        { status: 503 }
      );
    }

    const session = await stripe.checkout.sessions.create({
      allow_promotion_codes: true,
      customer_email: cleanEmail,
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
              name: productName,
              description: productDesc,
            },
            unit_amount: unitAmount,
            tax_behavior: selectedType === 'full' ? 'inclusive' : 'exclusive',
          },
          quantity: 1,
          ...(selectedType === 'enterprise' && process.env.STRIPE_AUTOMATIC_TAX !== 'true' && b2bTaxRateId ? { tax_rates: [b2bTaxRateId] } : {}),
        },
      ],
      mode: 'payment',
      success_url: `${BASE_URL}/informe-mercado-it?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${BASE_URL}/informe-mercado-it?checkout_canceled=true`,
      metadata: {
        email: cleanEmail,
        plan: selectedType,
        type: 'market_report',
        ...(selectedType === 'enterprise'
          ? { company_nif: cleanNif, company_fiscal_address: cleanFiscalAddress }
          : {}),
      },
    });

    return NextResponse.json({ url: session.url });
  } catch (error: any) {
    console.error('Error creando Stripe Market Report Session:', error);
    return NextResponse.json({ error: 'Error al procesar la solicitud del informe' }, { status: 500 });
  }
}
