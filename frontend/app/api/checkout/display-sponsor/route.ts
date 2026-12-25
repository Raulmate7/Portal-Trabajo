import { NextResponse } from 'next/server';
import crypto from 'crypto';
import stripe from '@/lib/stripe';
import pool from '@/lib/db';
import { checkoutLimiter, getClientIp } from '@/lib/rate-limit';
import { BASE_URL } from '@/lib/constants';
import { isValidApiOrigin } from '@/lib/urlSafety';
import { isSafePublicUrlWithDns } from '@/lib/urlSafetyServer';
import { verifyTurnstileToken } from '@/lib/turnstile';
import { DISPLAY_BANNER_MONTHLY_AMOUNT_CENTS } from '@/lib/pricingPlans';

const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

/**
 * M03-030: Checkout autoservicio de Banners Display (79 €/mes + IVA en suscripción Stripe).
 */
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
      return NextResponse.json({ error: 'Verificación anti-bot fallida. Recarga e inténtalo de nuevo.' }, { status: 400 });
    }

    const {
      company_name,
      company_email,
      company_nif,
      company_fiscal_address,
      headline,
      description,
      cta_text,
      target_url,
      slot_type = 'leaderboard',
      privacy_accepted,
    } = body;

    if (privacy_accepted !== true && privacy_accepted !== 'true') {
      return NextResponse.json({ error: 'Debes aceptar las Condiciones y la Política de Privacidad' }, { status: 400 });
    }

    const cleanName = typeof company_name === 'string' ? company_name.trim().slice(0, 150) : '';
    const cleanEmail = typeof company_email === 'string' ? company_email.trim().toLowerCase().slice(0, 150) : '';
    const cleanNif = typeof company_nif === 'string' ? company_nif.trim().slice(0, 64) : '';
    const cleanFiscalAddress = typeof company_fiscal_address === 'string' ? company_fiscal_address.trim().slice(0, 255) : '';
    // R3-M03-010: Alinear límites exactamente con display_sponsors (VARCHAR 120/280/60)
    const cleanHeadline = typeof headline === 'string' ? headline.trim().slice(0, 120) : '';
    const cleanDescription = typeof description === 'string' ? description.trim().slice(0, 280) : '';
    const cleanCta = typeof cta_text === 'string' && cta_text.trim() ? cta_text.trim().slice(0, 60) : 'Ver más';
    const cleanTargetUrl = typeof target_url === 'string' ? target_url.trim().slice(0, 500) : '';
    const ALLOWED_SLOTS = new Set(['leaderboard', 'sidebar', 'inline', 'all']);
    const cleanSlot = ALLOWED_SLOTS.has(String(slot_type || '')) ? String(slot_type) : 'leaderboard';

    if (!cleanName || !EMAIL_REGEX.test(cleanEmail)) {
      return NextResponse.json({ error: 'Nombre de empresa o correo corporativo inválido' }, { status: 400 });
    }
    if (cleanNif.length < 5 || cleanFiscalAddress.length < 5) {
      return NextResponse.json(
        { error: 'Debes indicar un NIF/CIF y domicilio fiscal válidos (RD 1619/2012).' },
        { status: 400 }
      );
    }
    if (cleanHeadline.length < 5 || cleanDescription.length < 10) {
      return NextResponse.json(
        { error: 'El titular (>=5 caracteres) y la descripción (>=10 caracteres) del banner son obligatorios.' },
        { status: 400 }
      );
    }
    if (!(await isSafePublicUrlWithDns(cleanTargetUrl))) {
      return NextResponse.json(
        { error: 'La URL de destino del banner no es válida o no es accesible públicamente.' },
        { status: 400 }
      );
    }

    const b2bTaxRateId = (process.env.STRIPE_B2B_TAX_RATE_ID || '').trim();
    if (process.env.NODE_ENV === 'production' && process.env.STRIPE_AUTOMATIC_TAX !== 'true' && !b2bTaxRateId) {
      console.error('[TAX] Configuración fiscal B2B incompleta para banner display.');
      return NextResponse.json(
        { error: 'Pasarela B2B temporalmente indisponible por configuración fiscal pendiente.' },
        { status: 503 }
      );
    }

    const clientRef = `pending_disp_${crypto.randomUUID()}`;
    const client = await pool.connect();
    let sponsorId: number;
    try {
      await client.query(
        `INSERT INTO display_sponsors (
          company_name, company_email, company_nif, company_fiscal_address,
          headline, description, cta_text, target_url, slot_type, status, stripe_session_id, created_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'pendiente', $10, NOW())`,
        [
          cleanName,
          cleanEmail,
          cleanNif,
          cleanFiscalAddress,
          cleanHeadline,
          cleanDescription,
          cleanCta,
          cleanTargetUrl,
          cleanSlot,
          clientRef,
        ]
      );
      const res = await client.query(
        'SELECT id FROM display_sponsors WHERE stripe_session_id = $1 LIMIT 1',
        [clientRef]
      );
      if (!res.rows || res.rows.length === 0) {
        throw new Error('No se pudo recuperar el ID del patrocinador display');
      }
      sponsorId = Number(res.rows[0].id);
    } finally {
      client.release();
    }

    let session;
    try {
      session = await stripe.checkout.sessions.create({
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
                name: 'Banner de Marca Display Mensual - Portal Trabajo IT',
                description: `Patrocinio mensual nativo (${cleanSlot}) sin ad-blockers (+21% IVA aplicable).`,
              },
              unit_amount: DISPLAY_BANNER_MONTHLY_AMOUNT_CENTS,
              tax_behavior: 'exclusive',
              recurring: { interval: 'month' },
            },
            quantity: 1,
            ...(process.env.STRIPE_AUTOMATIC_TAX !== 'true' && b2bTaxRateId ? { tax_rates: [b2bTaxRateId] } : {}),
          },
        ],
        mode: 'subscription',
        subscription_data: {
          metadata: {
            sponsorId: String(sponsorId),
            company_email: cleanEmail,
            type: 'display_sponsor',
          },
        },
        success_url: `${BASE_URL}/publicidad?display_success=true&sponsor_id=${sponsorId}&session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${BASE_URL}/publicidad?canceled=true`,
        metadata: {
          sponsorId: String(sponsorId),
          company_email: cleanEmail,
          company_nif: cleanNif.slice(0, 64),
          company_fiscal_address: cleanFiscalAddress.slice(0, 200),
          type: 'display_sponsor',
        },
      });
    } catch (stripeErr) {
      const cleanupClient = await pool.connect();
      try {
        await cleanupClient.query("DELETE FROM display_sponsors WHERE id = $1 AND status = 'pendiente'", [sponsorId]);
      } catch {} finally {
        cleanupClient.release();
      }
      throw stripeErr;
    }

    const updateClient = await pool.connect();
    try {
      await updateClient.query('UPDATE display_sponsors SET stripe_session_id = $1 WHERE id = $2', [session.id, sponsorId]);
    } finally {
      updateClient.release();
    }

    return NextResponse.json({ url: session.url });
  } catch (error) {
    console.error('Error creando Stripe Display Sponsor Session:', error);
    return NextResponse.json({ error: 'Error al procesar el patrocinio display' }, { status: 500 });
  }
}
