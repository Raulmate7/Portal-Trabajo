import { NextRequest, NextResponse } from 'next/server';
import pool from '@/lib/db';
import stripe from '@/lib/stripe';
import { getRecruiterSessionEmail } from '@/lib/recruiterSession';
import { adminActionLimiter, getClientIp } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

function isSafeStripeInvoiceUrl(rawUrl: unknown): rawUrl is string {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const u = new URL(rawUrl);
    return (
      u.protocol === 'https:' &&
      (u.hostname.endsWith('.stripe.com') || u.hostname === 'stripe.com')
    );
  } catch {
    return false;
  }
}

/**
 * M03-017: Descarga segura de factura Stripe (PDF / hosted_invoice_url) verificando propiedad por sesión reclutador.
 */
export async function GET(request: NextRequest) {
  const ipLimit = await adminActionLimiter.limitKeyAsync(`recruiter_invoice:${getClientIp(request)}`);
  if (!ipLimit.success) {
    return NextResponse.json({ error: 'Demasiadas peticiones' }, { status: 429 });
  }

  const recruiterEmail = await getRecruiterSessionEmail();
  if (!recruiterEmail) {
    return NextResponse.json({ error: 'Sesión de reclutador no iniciada.' }, { status: 401 });
  }

  const sessionId = (request.nextUrl.searchParams.get('session_id') || '').trim();
  const redirectMode = request.nextUrl.searchParams.get('redirect') === '1';
  if (!sessionId || !sessionId.startsWith('cs_')) {
    return NextResponse.json({ error: 'Parámetro session_id inválido.' }, { status: 400 });
  }

  const client = await pool.connect();
  try {
    let sponRow: { stripe_invoice_id?: string | null; status?: string | null } | null = null;
    try {
      const res = await client.query(
        `SELECT stripe_invoice_id, status
         FROM sponsored_jobs
         WHERE company_email = $1 AND stripe_session_id = $2
         LIMIT 1`,
        [recruiterEmail, sessionId]
      );
      sponRow = res.rows?.[0] || null;
    } catch {
      const res = await client.query(
        `SELECT status
         FROM sponsored_jobs
         WHERE company_email = $1 AND stripe_session_id = $2
         LIMIT 1`,
        [recruiterEmail, sessionId]
      );
      sponRow = res.rows?.[0] || null;
    }

    if (!sponRow) {
      return NextResponse.json({ error: 'Factura no encontrada para esta empresa.' }, { status: 404 });
    }

    let invoiceId = sponRow.stripe_invoice_id || null;
    if (!invoiceId) {
      const checkoutSession = await stripe.checkout.sessions.retrieve(sessionId);
      invoiceId =
        typeof checkoutSession.invoice === 'string'
          ? checkoutSession.invoice
          : checkoutSession.invoice?.id || null;
      if (invoiceId) {
        await client
          .query('UPDATE sponsored_jobs SET stripe_invoice_id = $1 WHERE stripe_session_id = $2', [
            invoiceId,
            sessionId,
          ])
          .catch(() => {});
      }
    }

    if (!invoiceId) {
      return NextResponse.json({ error: 'La factura aún no ha sido emitida en Stripe.' }, { status: 404 });
    }

    const invoice = await stripe.invoices.retrieve(invoiceId);
    const invoicePdf = isSafeStripeInvoiceUrl(invoice.invoice_pdf) ? invoice.invoice_pdf : null;
    const hostedInvoiceUrl = isSafeStripeInvoiceUrl(invoice.hosted_invoice_url)
      ? invoice.hosted_invoice_url
      : null;

    if (!invoicePdf && !hostedInvoiceUrl) {
      return NextResponse.json({ error: 'No hay PDF de factura disponible para esta sesión.' }, { status: 404 });
    }

    if (redirectMode) {
      return NextResponse.redirect((invoicePdf || hostedInvoiceUrl)!, { status: 302 });
    }

    return NextResponse.json({
      invoiceId,
      invoicePdf,
      hostedInvoiceUrl,
    });
  } catch (err) {
    console.error('[recruiter/invoice] Error obteniendo factura Stripe:', err);
    return NextResponse.json({ error: 'No se pudo recuperar la factura en este momento.' }, { status: 500 });
  } finally {
    client.release();
  }
}
