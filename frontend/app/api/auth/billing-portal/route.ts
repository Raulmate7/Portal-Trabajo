import { NextRequest, NextResponse } from 'next/server';
import stripe from '@/lib/stripe';
import pool from '@/lib/db';
import { getCurrentUser } from '@/lib/userAuth';
import { BASE_URL } from '@/lib/constants';
import { isValidApiOrigin } from '@/lib/urlSafety';
import { actionsRateLimiter, getClientIp, rateLimitResponse } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  if (!isValidApiOrigin(request, BASE_URL)) {
    return NextResponse.json({ error: 'Origen de petición no autorizado.' }, { status: 403 });
  }

  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'Sesión no válida o expirada.' }, { status: 401 });
  }

  const rl = await actionsRateLimiter.limitKeyAsync(`billing_portal:${user.id}:${getClientIp(request)}`);
  if (!rl.success) {
    return rateLimitResponse(rl);
  }

  const client = await pool.connect();
  try {
    const subRes = await client.query(
      'SELECT stripe_customer_id FROM subscribers WHERE email = $1 LIMIT 1',
      [user.email]
    );
    const stripeCustomerId = String(subRes.rows?.[0]?.stripe_customer_id || '').trim();
    if (!stripeCustomerId) {
      return NextResponse.json(
        { error: 'No existe ninguna suscripción activa vinculada en Stripe para este correo.' },
        { status: 404 }
      );
    }

    const portalSession = await stripe.billingPortal.sessions.create({
      customer: stripeCustomerId,
      return_url: `${BASE_URL}/mi-perfil`,
    });

    return NextResponse.json({ url: portalSession.url });
  } catch (err) {
    console.error('Error abriendo Stripe Customer Portal:', err);
    return NextResponse.json(
      { error: 'No se pudo abrir el portal de gestión de suscripción.' },
      { status: 500 }
    );
  } finally {
    client.release();
  }
}
