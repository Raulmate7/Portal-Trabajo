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
    // R3-M03-007: Buscar factura en todos los SKUs B2B (sponsored_jobs, recruiter_credits, newsletter_sponsors, display_sponsors)
    let matchedTable: 'sponsored_jobs' | 'recruiter_credits' | 'newsletter_sponsors' | 'display_sponsors' | null = null;
    let invoiceId: string | null = null;
    let subscriptionId: string | null = null;

    const lookupTables: Array<{
      table: 'sponsored_jobs' | 'recruiter_credits' | 'newsletter_sponsors' | 'display_sponsors';
      hasSub: boolean;
    }> = [
      { table: 'sponsored_jobs', hasSub: false },
      { table: 'recruiter_credits', hasSub: false },
      { table: 'newsletter_sponsors', hasSub: false },
      { table: 'display_sponsors', hasSub: true },
    ];

    for (const item of lookupTables) {
      const sql = item.hasSub
        ? `SELECT stripe_subscription_id FROM ${item.table} WHERE LOWER(company_email) = $1 AND stripe_session_id = $2 LIMIT 1`
        : `SELECT stripe_invoice_id FROM ${item.table} WHERE LOWER(company_email) = $1 AND stripe_session_id = $2 LIMIT 1`;
      const rowRes = await client
        .query(sql, [recruiterEmail, sessionId])
        .catch(async () =>
          client.query(
            `SELECT id FROM ${item.table} WHERE LOWER(company_email) = $1 AND stripe_session_id = $2 LIMIT 1`,
            [recruiterEmail, sessionId]
          ).catch(() => ({ rows: [] as any[] }))
        );
      if (rowRes.rows && rowRes.rows.length > 0) {
        matchedTable = item.table;
        invoiceId = rowRes.rows[0]?.stripe_invoice_id ? String(rowRes.rows[0].stripe_invoice_id) : null;
        subscriptionId = rowRes.rows[0]?.stripe_subscription_id ? String(rowRes.rows[0].stripe_subscription_id) : null;
        break;
      }
    }

    if (!matchedTable) {
      return NextResponse.json({ error: 'Factura no encontrada para esta empresa.' }, { status: 404 });
    }

    if (!invoiceId) {
      const checkoutSession = await stripe.checkout.sessions.retrieve(sessionId);
      invoiceId =
        typeof checkoutSession.invoice === 'string'
          ? checkoutSession.invoice
          : checkoutSession.invoice?.id || null;
      if (!invoiceId && subscriptionId) {
        const invList = await stripe.invoices.list({ subscription: subscriptionId, limit: 1 }).catch(() => null);
        invoiceId = invList?.data?.[0]?.id || null;
      }
      if (invoiceId && matchedTable !== 'display_sponsors') {
        const updateInvoiceSql = {
          sponsored_jobs: 'UPDATE sponsored_jobs SET stripe_invoice_id = $1 WHERE stripe_session_id = $2',
          recruiter_credits: 'UPDATE recruiter_credits SET stripe_invoice_id = $1 WHERE stripe_session_id = $2',
          newsletter_sponsors: 'UPDATE newsletter_sponsors SET stripe_invoice_id = $1 WHERE stripe_session_id = $2',
        } as const;
        await client
          .query(updateInvoiceSql[matchedTable], [invoiceId, sessionId])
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
