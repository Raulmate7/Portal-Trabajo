import { NextRequest, NextResponse } from 'next/server';
import stripe from '@/lib/stripe';
import pool from '@/lib/db';
import { getJobSlug } from '@/lib/slug';
import { checkoutLimiter, getClientIp } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const clientIp = getClientIp(request);
  const rl = await checkoutLimiter.limitAsync(clientIp);
  if (!rl.success) {
    return NextResponse.json({ paid: false, error: 'Demasiadas peticiones.' }, { status: 429 });
  }

  const sessionId = (request.nextUrl.searchParams.get('session_id') || '').trim();
  const expectedType = (request.nextUrl.searchParams.get('expected_type') || '').trim();
  if (!sessionId || !sessionId.startsWith('cs_')) {
    return NextResponse.json(
      { paid: false, error: 'Identificador de sesión de pago no válido.' },
      { status: 400 }
    );
  }

  try {
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    const metaType = String(session.metadata?.type || 'sponsored_job');
    // R3-M03-018: Validar metadata.type cuando se solicita expected_type
    if (expectedType && metaType !== expectedType) {
      return NextResponse.json(
        { paid: false, status: 'type_mismatch', type: metaType },
        { headers: { 'Cache-Control': 'private, no-store' } }
      );
    }

    const paid = session.payment_status === 'paid';
    const resolvedJobId = session.metadata?.jobId || session.metadata?.job_id || null;
    let jobSlug: string | null = null;
    let jobActive = false;

    if (paid && resolvedJobId) {
      const client = await pool.connect();
      try {
        const res = await client.query(
          'SELECT id, title, title_es, location, company, is_active FROM jobs WHERE id = $1 LIMIT 1',
          [resolvedJobId]
        );
        const row = res.rows?.[0];
        if (row && row.is_active) {
          jobActive = true;
          jobSlug = getJobSlug({
            id: row.id,
            title: row.title,
            title_es: row.title_es,
            location: row.location,
            company: row.company,
          });
        }
      } catch {
      } finally {
        client.release();
      }
    }

    const creditsTotal =
      metaType === 'job_pack' && session.metadata?.credits_total
        ? Number(session.metadata.credits_total)
        : null;

    return NextResponse.json(
      {
        paid,
        status: session.payment_status,
        type: metaType,
        plan: session.metadata?.plan || null,
        jobId: resolvedJobId,
        jobSlug,
        jobActive,
        creditsTotal,
      },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  } catch (err) {
    console.error('Error verificando sesión Stripe B2B:', err);
    return NextResponse.json(
      { paid: false, error: 'No se pudo comprobar el estado de la sesión de pago en Stripe.' },
      { status: 502 }
    );
  }
}
