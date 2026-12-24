import { NextResponse } from 'next/server';
import stripe from '@/lib/stripe';
import pool from '@/lib/db';
import { checkoutLimiter, getClientIp } from '@/lib/rate-limit';
import { BASE_URL } from '@/lib/constants';
import { isValidApiOrigin } from '@/lib/urlSafety';
import { verifyTurnstileToken } from '@/lib/turnstile';
import { getCurrentUser } from '@/lib/userAuth';
import { PREMIUM_CANDIDATE_PLANS, type PremiumCandidateInterval } from '@/lib/pricingPlans';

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
    // SEC-2026-035: Exigir Turnstile de forma incondicional en endpoints de checkout
    const turnstileOk = await verifyTurnstileToken(body.turnstileToken || body['cf-turnstile-response'], ip);
    if (!turnstileOk) {
      return NextResponse.json({ error: 'Verificación anti-bot fallida. Recarga e inténtalo de nuevo.' }, { status: 400 });
    }
    const { email, privacy_accepted, interval: rawInterval } = body;
    const planInterval: PremiumCandidateInterval = rawInterval === 'yearly' ? 'yearly' : 'monthly';
    const selectedPlan = PREMIUM_CANDIDATE_PLANS[planInterval];

    if (privacy_accepted !== true && privacy_accepted !== 'true') {
      return NextResponse.json({ error: 'Debes aceptar las Condiciones y la Política de Privacidad.' }, { status: 400 });
    }

    const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
    const cleanEmail = (email || '').toString().trim().toLowerCase();

    if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail) || cleanEmail.length > 120) {
      return NextResponse.json({ error: 'Por favor, proporciona un correo válido.' }, { status: 400 });
    }

    // SEC-2026-024 + VULN-18: Solo informar 409 si la petición proviene del propio usuario autenticado
    const authUser = await getCurrentUser().catch(() => null);
    if (authUser && authUser.email.trim().toLowerCase() === cleanEmail) {
      const client = await pool.connect();
      try {
        const existingSub = await client.query(
          "SELECT id, is_premium FROM subscribers WHERE email = $1 LIMIT 1",
          [cleanEmail]
        );
        if (existingSub.rows && existingSub.rows.length > 0 && existingSub.rows[0].is_premium) {
          return NextResponse.json(
            { error: 'Esta dirección de correo ya cuenta con una suscripción activa a Candidato Premium.' },
            { status: 409 }
          );
        }
      } finally {
        client.release();
      }
    }

    // Crear sesión de Stripe Checkout en modo Suscripción usando BASE_URL seguro
    const session = await stripe.checkout.sessions.create({
      allow_promotion_codes: true,
      customer_email: cleanEmail,
      billing_address_collection: 'required',
      tax_id_collection: { enabled: true },
      consent_collection: { terms_of_service: 'required' },
      ...(process.env.STRIPE_AUTOMATIC_TAX === 'true' ? { automatic_tax: { enabled: true } } : {}),
      line_items: [
        {
          price_data: {
            currency: 'eur',
            product_data: {
              name:
                planInterval === 'yearly'
                  ? 'Acceso Candidato Premium Anual - Portal Trabajo IT'
                  : 'Acceso Candidato Premium - Portal Trabajo IT',
              description:
                planInterval === 'yearly'
                  ? 'Alertas diarias prioritarias, radar salarial y autocancelación en 1 clic durante 12 meses (39,90 €/año IVA incluido · ahorra 33%).'
                  : 'Alertas diarias prioritarias, resumen semanal, radar salarial y portal de autocancelación en 1 clic desde tu perfil (4,99 €/mes IVA incluido).',
            },
            unit_amount: selectedPlan.unitAmountCents,
            tax_behavior: 'inclusive',
            recurring: {
              interval: selectedPlan.interval,
            },
          },
          quantity: 1,
        },
      ],
      mode: 'subscription',
      subscription_data: {
        metadata: {
          email: cleanEmail,
          type: 'premium_candidate',
          plan_interval: planInterval,
        },
      },
      success_url: `${BASE_URL}/mi-perfil?checkout_success=true`,
      cancel_url: `${BASE_URL}/precios?checkout_canceled=true`,
      metadata: {
        email: cleanEmail,
        type: 'premium_candidate',
        plan_interval: planInterval,
      },
    });

    return NextResponse.json({ url: session.url });
  } catch (error: any) {
    console.error('Error creando Stripe Premium Candidate Session:', error);
    return NextResponse.json({ error: 'Error al procesar la suscripción de candidato' }, { status: 500 });
  }
}
