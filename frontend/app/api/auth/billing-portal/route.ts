import { NextRequest, NextResponse } from 'next/server';
import stripe from '@/lib/stripe';
import pool from '@/lib/db';
import { getCurrentUser } from '@/lib/userAuth';
import { BASE_URL } from '@/lib/constants';
import { isValidApiOrigin } from '@/lib/urlSafety';
import { actionsRateLimiter, getClientIp, rateLimitResponse } from '@/lib/rate-limit';
import { cacheDeleteKey, cacheGetJson, cacheSetJson } from '@/lib/redis';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'Sesión no válida o expirada.' }, { status: 401 });
  }

  const rl = await actionsRateLimiter.limitKeyAsync(`billing_status:${user.id}:${getClientIp(request)}`);
  if (!rl.success) {
    return rateLimitResponse(rl);
  }

  const cacheKey = `billing_sub_status:v1:${user.id}`;
  const cached = await cacheGetJson<{
    status: string;
    currentPeriodEnd: string | null;
    cancelAtPeriodEnd: boolean;
  }>(cacheKey);
  if (cached) {
    return NextResponse.json(cached, { headers: { 'Cache-Control': 'private, no-store' } });
  }

  const client = await pool.connect();
  try {
    const subRes = await client.query(
      'SELECT stripe_subscription_id, is_premium FROM subscribers WHERE email = $1 LIMIT 1',
      [user.email]
    );
    const subId = String(subRes.rows?.[0]?.stripe_subscription_id || '').trim();
    const isPremiumDb = Boolean(subRes.rows?.[0]?.is_premium);
    if (!subId || !subId.startsWith('sub_')) {
      const payload = {
        status: isPremiumDb ? 'active' : 'none',
        currentPeriodEnd: null,
        cancelAtPeriodEnd: false,
      };
      await cacheSetJson(cacheKey, payload, 300);
      return NextResponse.json(payload, { headers: { 'Cache-Control': 'private, no-store' } });
    }

    const sub = await stripe.subscriptions.retrieve(subId);
    const periodEndUnix = (sub as { current_period_end?: number }).current_period_end;
    const payload = {
      status: String(sub.status || 'active'),
      currentPeriodEnd: typeof periodEndUnix === 'number' && periodEndUnix > 0
        ? new Date(periodEndUnix * 1000).toISOString()
        : null,
      cancelAtPeriodEnd: Boolean(sub.cancel_at_period_end),
    };
    await cacheSetJson(cacheKey, payload, 300);
    return NextResponse.json(payload, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (err) {
    console.error('Error consultando estado de suscripción Stripe:', err);
    return NextResponse.json(
      { error: 'No se pudo consultar el estado de facturación en Stripe.', status: 'unknown', currentPeriodEnd: null, cancelAtPeriodEnd: false },
      { status: 502, headers: { 'Cache-Control': 'private, no-store' } }
    );
  } finally {
    client.release();
  }
}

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

    // R3-M02-027: Invalidar caché de estado de suscripción al abrir el portal de Stripe
    await cacheDeleteKey(`billing_sub_status:v1:${user.id}`).catch(() => {});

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
