import { NextRequest, NextResponse } from 'next/server';
import stripe from '@/lib/stripe';
import pool from '@/lib/db';
import { generateReportToken, verifyReportToken } from '@/lib/reportToken';
import { checkoutLimiter, getClientIp } from '@/lib/rate-limit';
import { getExpectedMarketReportAmountCents } from '@/lib/pricingPlans';
import { recordPaymentLedgerEntry } from '@/lib/paymentsLedger';

export const dynamic = 'force-dynamic';

function maskEmail(emailStr: string): string {
  if (!emailStr || !emailStr.includes('@')) return '';
  const [local, domain] = emailStr.split('@');
  const visible = local.length > 2 ? `${local.slice(0, 2)}***` : `${local.slice(0, 1)}***`;
  return `${visible}@${domain}`;
}

export async function GET(request: NextRequest) {
  const clientIp = getClientIp(request);
  const rl = await checkoutLimiter.limitAsync(clientIp);
  if (!rl.success) {
    return NextResponse.json({ valid: false, error: 'Demasiadas peticiones.' }, { status: 429 });
  }

  const { searchParams } = new URL(request.url);
  const tokenParam = searchParams.get('token');
  const sessionId = searchParams.get('session_id');

  // M03-038: Validación directa de token HMAC + cuota en servidor sin consumir descarga
  if (tokenParam && !sessionId) {
    const verified = verifyReportToken(tokenParam);
    if (!verified.valid || !verified.sessionId) {
      return NextResponse.json(
        { valid: false, error: 'El enlace o token de descarga es inválido o ha caducado.' },
        { status: 403 }
      );
    }
    const checkClient = await pool.connect();
    try {
      const dlRes = await checkClient.query(
        'SELECT download_count, COALESCE(max_downloads, 5) AS max_downloads FROM report_downloads WHERE session_id = $1 LIMIT 1',
        [verified.sessionId]
      );
      const count = Number(dlRes.rows?.[0]?.download_count || 0);
      const maxDl = Number(dlRes.rows?.[0]?.max_downloads || 5);
      if (count >= maxDl) {
        return NextResponse.json(
          { valid: false, error: 'Se ha agotado el límite máximo de descargas (5) o la licencia fue revocada.' },
          { status: 403 }
        );
      }
      return NextResponse.json({
        valid: true,
        email: maskEmail(verified.email || ''),
        plan: verified.plan || 'full',
        remainingDownloads: Math.max(0, maxDl - count),
        downloadUrl: `/api/checkout/report/download?token=${encodeURIComponent(tokenParam)}`,
      });
    } finally {
      checkClient.release();
    }
  }
  const paypalTx = (searchParams.get('tx') || searchParams.get('PayerID') || '').trim();
  const paypalEmail = (searchParams.get('email') || '').trim().toLowerCase();
  const paypalPlan = (searchParams.get('plan') || 'full').trim().toLowerCase();

  // Verificación de retorno de PayPal: exigir identificador de transacción/pagador (tx o PayerID)
  // y rechazar peticiones arbitrarias que solo pasen ?paypal_order=true sin transacción válida
  if (searchParams.get('paypal_order') === 'true') {
    const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
    if (!paypalEmail || !EMAIL_REGEX.test(paypalEmail)) {
      return NextResponse.json(
        { valid: false, error: 'Email del comprador no válido para el pedido de PayPal.' },
        { status: 400 }
      );
    }
    const PAYPAL_TX_REGEX = /^[a-zA-Z0-9_-]{8,36}$/;
    if (!paypalTx || !PAYPAL_TX_REGEX.test(paypalTx)) {
      return NextResponse.json(
        {
          valid: false,
          error: 'Confirmación de transacción PayPal pendiente de validación o identificador inválido. Si ya has completado el pago, escríbenos a contacto@portalempleoit.com con tu recibo para recibir el enlace directo.',
        },
        { status: 402 }
      );
    }

    // SEC-031: Validación estricta Fail-Closed con PayPal PDT (Payment Data Transfer)
    const identityToken = process.env.PAYPAL_IDENTITY_TOKEN;
    if (!identityToken) {
      return NextResponse.json(
        { valid: false, error: 'La pasarela PayPal PDT no está configurada en el servidor.' },
        { status: 503 }
      );
    }

    const safePlan = paypalPlan === 'enterprise' ? 'enterprise' : 'full';
    const expectedGross = safePlan === 'enterprise' ? 49 : 9.99;
    let verifiedEmail = paypalEmail;

    // SEC-2026-036: Fail-closed sobre receptor autorizado de PayPal
    const expectedReceiver = (
      process.env.PAYPAL_BUSINESS_EMAIL ||
      process.env.PAYPAL_RECEIVER_EMAIL ||
      process.env.PAYPAL_EMAIL ||
      ''
    )
      .toLowerCase()
      .trim();
    if (!expectedReceiver) {
      return NextResponse.json(
        { valid: false, error: 'Cuenta receptora de PayPal no configurada en el servidor.' },
        { status: 503 }
      );
    }

    try {
      const paypalHost = process.env.PAYPAL_ENV === 'sandbox' ? 'https://www.sandbox.paypal.com' : 'https://www.paypal.com';
      const pdtRes = await fetch(`${paypalHost}/cgi-bin/webscr`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `cmd=_notify-synch&tx=${encodeURIComponent(paypalTx)}&at=${encodeURIComponent(identityToken)}`,
        signal: AbortSignal.timeout(8000),
      });

      if (!pdtRes.ok) {
        return NextResponse.json(
          { valid: false, error: 'PayPal devolvió una respuesta no válida durante la verificación.' },
          { status: 502 }
        );
      }

      const pdtText = await pdtRes.text();
      const lines = pdtText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      if (lines[0] !== 'SUCCESS') {
        return NextResponse.json(
          { valid: false, error: 'La pasarela de PayPal no ha confirmado la validez de la transacción facilitada.' },
          { status: 402 }
        );
      }

      const pdtFields = new Map<string, string>();
      for (const line of lines.slice(1)) {
        const eqIdx = line.indexOf('=');
        if (eqIdx > 0) {
          const key = line.slice(0, eqIdx).trim();
          const val = decodeURIComponent(line.slice(eqIdx + 1).replace(/\+/g, ' ')).trim();
          pdtFields.set(key, val);
        }
      }

      const paymentStatus = (pdtFields.get('payment_status') || '').toLowerCase();
      const currency = (pdtFields.get('mc_currency') || '').toUpperCase();
      const gross = Number.parseFloat(pdtFields.get('mc_gross') || '0');
      const receiverEmail = (pdtFields.get('receiver_email') || pdtFields.get('business') || '').toLowerCase();
      const pdtPayerEmail = (pdtFields.get('payer_email') || '').trim().toLowerCase();
      const itemLabel = `${pdtFields.get('item_name') || ''} ${pdtFields.get('item_name1') || ''} ${pdtFields.get('custom') || ''}`.toLowerCase();

      if (paymentStatus !== 'completed') {
        return NextResponse.json(
          { valid: false, error: 'El pago en PayPal todavía no figura como completado.' },
          { status: 402 }
        );
      }

      if (currency !== 'EUR' || !Number.isFinite(gross) || gross < expectedGross) {
        return NextResponse.json(
          { valid: false, error: 'El importe o la divisa confirmados por PayPal no coinciden con el plan seleccionado.' },
          { status: 403 }
        );
      }

      if (receiverEmail !== expectedReceiver) {
        return NextResponse.json(
          { valid: false, error: 'El destinatario del pago en PayPal no coincide con la cuenta autorizada.' },
          { status: 403 }
        );
      }

      if (itemLabel.trim() && !itemLabel.includes('informe') && !itemLabel.includes('report')) {
        return NextResponse.json(
          { valid: false, error: 'La transacción de PayPal no corresponde a un informe de mercado.' },
          { status: 403 }
        );
      }

      // B2B-008: Exigir ventana máxima de 48h desde la fecha de pago PayPal cuando viene informada
      const rawPaymentDate = pdtFields.get('payment_date');
      if (rawPaymentDate) {
        const parsedMs = Date.parse(rawPaymentDate.replace(/\s+(PST|PDT)$/i, ' UTC'));
        if (Number.isFinite(parsedMs) && Date.now() - parsedMs > 48 * 60 * 60 * 1000) {
          return NextResponse.json(
            { valid: false, error: 'El enlace de verificación de PayPal ha caducado (máximo 48 horas).' },
            { status: 410 }
          );
        }
      }

      if (pdtPayerEmail && EMAIL_REGEX.test(pdtPayerEmail)) {
        verifiedEmail = pdtPayerEmail;
      }

      // Evitar reclamar la misma transacción PayPal con un correo distinto
      const sessionKey = `pp_${paypalTx}`;
      const dbClient = await pool.connect();
      try {
        const existing = await dbClient.query(
          'SELECT email FROM report_downloads WHERE session_id = $1 LIMIT 1',
          [sessionKey]
        );
        if (existing.rows && existing.rows.length > 0) {
          const boundEmail = String(existing.rows[0]?.email || '').toLowerCase();
          if (boundEmail && boundEmail !== verifiedEmail) {
            return NextResponse.json(
              { valid: false, error: 'Esta transacción PayPal ya está vinculada a otro titular.' },
              { status: 403 }
            );
          }
        } else {
          await dbClient
            .query(
              `INSERT IGNORE INTO report_downloads (session_id, email, plan, download_count, max_downloads, last_downloaded_at)
               VALUES ($1, $2, $3, 0, 5, NOW())`,
              [sessionKey, verifiedEmail, safePlan]
            )
            .catch(() => {});
        }
      } finally {
        dbClient.release();
      }

      await recordPaymentLedgerEntry({
        provider: 'paypal',
        providerEventId: sessionKey,
        productLine: 'market_report',
        amountGrossCents: getExpectedMarketReportAmountCents(safePlan === 'enterprise' ? 'enterprise' : 'full'),
        feeCents: 0,
        currency: 'eur',
        status: 'succeeded',
        customerRef: verifiedEmail,
        metadata: { plan: safePlan, paypalTx },
      });
    } catch (pdtErr) {
      console.error('Error contactando con API PDT de PayPal:', pdtErr);
      return NextResponse.json(
        { valid: false, error: 'No se pudo verificar el pago con PayPal en este momento. Inténtalo de nuevo.' },
        { status: 503 }
      );
    }

    const token = generateReportToken(verifiedEmail, safePlan, `pp_${paypalTx}`);
    return NextResponse.json({
      valid: true,
      email: maskEmail(verifiedEmail),
      plan: safePlan,
      downloadUrl: `/api/checkout/report/download?token=${encodeURIComponent(token)}`,
    });
  }

  if (!sessionId || typeof sessionId !== 'string' || !sessionId.startsWith('cs_')) {
    return NextResponse.json(
      { valid: false, error: 'Identificador de sesión no válido.' },
      { status: 400 }
    );
  }

  try {
    const session = await stripe.checkout.sessions.retrieve(sessionId);

    // 1. Validar que el pago se haya completado efectivamente
    if (session.payment_status !== 'paid') {
      return NextResponse.json(
        { valid: false, error: 'El pago todavía no se ha completado o ha sido rechazado.' },
        { status: 402 }
      );
    }

    // 2. Validar que la sesión corresponde al producto Informe de Mercado IT
    if (session.metadata?.type !== 'market_report') {
      return NextResponse.json(
        { valid: false, error: 'La sesión no corresponde a la compra de un informe de mercado.' },
        { status: 403 }
      );
    }

    // VULN-11: Mitigar reemisión infinita de tokens mediante comprobación del ciclo de vida de la compra
    // La descarga solo puede realizarse dentro de las 48 horas posteriores al pago en Stripe.
    const sessionCreatedAtMs = session.created * 1000;
    const maxAllowedTimestamp = sessionCreatedAtMs + (48 * 60 * 60 * 1000); // 48 horas de caducidad absoluta tras la compra
    if (Date.now() > maxAllowedTimestamp) {
      return NextResponse.json(
        { valid: false, error: 'El plazo de descarga para esta compra (48 horas tras el pago) ha expirado definitivamente.' },
        { status: 410 }
      );
    }

    const email = session.customer_details?.email || session.metadata?.email || '';
    const plan = session.metadata?.plan || 'full';

    // B2B-009: Verificar que el informe no haya sido revocado por reembolso/disputa o cuota agotada antes de emitir token
    const checkClient = await pool.connect();
    try {
      const dlRes = await checkClient.query(
        'SELECT download_count, COALESCE(max_downloads, 5) AS max_downloads FROM report_downloads WHERE session_id = $1 LIMIT 1',
        [session.id]
      );
      if (dlRes.rows && dlRes.rows.length > 0) {
        const count = Number(dlRes.rows[0].download_count || 0);
        const maxDl = Number(dlRes.rows[0].max_downloads || 5);
        if (count >= maxDl) {
          return NextResponse.json(
            { valid: false, error: 'Descarga revocada por reembolso, disputa o límite de descargas alcanzado.' },
            { status: 403 }
          );
        }
      }
    } finally {
      checkClient.release();
    }

    // 3. Generar un token criptográfico acotado al límite temporal estricto
    const tokenExpiresAt = Math.min(Date.now() + 24 * 60 * 60 * 1000, maxAllowedTimestamp);
    const token = generateReportToken(email, plan, session.id, tokenExpiresAt);

    // VULN-31: Enmascaramiento de PII en la respuesta pública de verificación de sesión
    return NextResponse.json({
      valid: true,
      email: maskEmail(email),
      plan,
      token,
      downloadUrl: `/api/checkout/report/download?token=${token}`,
    });
  } catch (error: any) {
    console.error('Error verificando sesión de informe en Stripe:', error);
    return NextResponse.json(
      { valid: false, error: 'Error al contactar con la pasarela de pagos para verificar la compra.' },
      { status: 500 }
    );
  }
}

