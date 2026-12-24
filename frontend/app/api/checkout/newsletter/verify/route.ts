import { NextRequest, NextResponse } from 'next/server';
import stripe from '@/lib/stripe';
import { checkoutLimiter, getClientIp } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const clientIp = getClientIp(request);
  const rl = await checkoutLimiter.limitAsync(clientIp);
  if (!rl.success) {
    return NextResponse.json({ paid: false, error: 'Demasiadas peticiones.' }, { status: 429 });
  }

  const sessionId = (request.nextUrl.searchParams.get('session_id') || '').trim();
  if (!sessionId || !sessionId.startsWith('cs_')) {
    return NextResponse.json(
      { paid: false, error: 'Identificador de sesión de pago no válido.' },
      { status: 400 }
    );
  }

  try {
    const requestedType = (request.nextUrl.searchParams.get('type') || '').trim();
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    const metaType = String(session.metadata?.type || '');
    const allowedType =
      requestedType === 'display_sponsor'
        ? metaType === 'display_sponsor'
        : requestedType === 'newsletter_sponsor'
          ? metaType === 'newsletter_sponsor'
          : metaType === 'newsletter_sponsor' || metaType === 'display_sponsor';
    const paid = session.payment_status === 'paid' && allowedType;
    return NextResponse.json(
      {
        paid,
        status: session.payment_status,
        type: metaType || null,
        sponsorId: session.metadata?.sponsorId || null,
      },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  } catch (err) {
    console.error('Error verificando sesión Stripe Newsletter:', err);
    return NextResponse.json(
      { paid: false, error: 'No se pudo comprobar el estado de la sesión de pago en Stripe.' },
      { status: 502 }
    );
  }
}
