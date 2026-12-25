import { NextRequest, NextResponse } from 'next/server';
import stripe from '@/lib/stripe';
import pool from '@/lib/db';
import { generateReportToken, isReportTokenJtiRevoked, verifyReportToken } from '@/lib/reportToken';
import { checkoutLimiter, getClientIp } from '@/lib/rate-limit';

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

  // M03-010: Pasarela PayPal PDT retirada definitivamente en favor de Stripe Checkout
  if (searchParams.get('paypal_order') === 'true') {
    return NextResponse.json(
      { valid: false, error: 'El pago mediante PayPal PDT ha sido retirado. Usa Stripe Checkout o escribe a contacto@portalempleoit.com si necesitas soporte con un pedido antiguo.' },
      { status: 410 }
    );
  }

  // M03-038 + M03-036 + M03-039: Validación directa de token HMAC + jti + cuota en servidor sin consumir descarga
  if (tokenParam && !sessionId) {
    const verified = verifyReportToken(tokenParam);
    if (!verified.valid || !verified.sessionId || (await isReportTokenJtiRevoked(verified.jti))) {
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
        downloadsUsed: count,
        maxDownloads: maxDl,
        remainingDownloads: Math.max(0, maxDl - count),
        expiresAtIso:
          typeof verified.expiresAt === 'number' && Number.isFinite(verified.expiresAt)
            ? new Date(verified.expiresAt).toISOString()
            : null,
        downloadUrl: `/api/checkout/report/download?token=${encodeURIComponent(tokenParam)}`,
      });
    } finally {
      checkClient.release();
    }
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
    const sessionCreatedAtMs = session.created * 1000;
    const maxAllowedTimestamp = sessionCreatedAtMs + (48 * 60 * 60 * 1000);
    if (Date.now() > maxAllowedTimestamp) {
      return NextResponse.json(
        { valid: false, error: 'El plazo de descarga para esta compra (48 horas tras el pago) ha expirado definitivamente.' },
        { status: 410 }
      );
    }

    const email = session.customer_details?.email || session.metadata?.email || '';
    const plan = session.metadata?.plan || 'full';

    let downloadsUsed = 0;
    let maxDownloads = 5;
    const checkClient = await pool.connect();
    try {
      const dlRes = await checkClient.query(
        'SELECT download_count, COALESCE(max_downloads, 5) AS max_downloads FROM report_downloads WHERE session_id = $1 LIMIT 1',
        [session.id]
      );
      if (dlRes.rows && dlRes.rows.length > 0) {
        downloadsUsed = Number(dlRes.rows[0].download_count || 0);
        maxDownloads = Number(dlRes.rows[0].max_downloads || 5);
        if (downloadsUsed >= maxDownloads) {
          return NextResponse.json(
            { valid: false, error: 'Descarga revocada por reembolso, disputa o límite de descargas alcanzado.' },
            { status: 403 }
          );
        }
      }
    } finally {
      checkClient.release();
    }

    const tokenExpiresAt = Math.min(Date.now() + 24 * 60 * 60 * 1000, maxAllowedTimestamp);
    const token = generateReportToken(email, plan, session.id, tokenExpiresAt);

    // VULN-31: Enmascaramiento de PII + M03-036 cuota/caducidad
    return NextResponse.json({
      valid: true,
      email: maskEmail(email),
      plan,
      token,
      downloadsUsed,
      maxDownloads,
      remainingDownloads: Math.max(0, maxDownloads - downloadsUsed),
      expiresAtIso: new Date(maxAllowedTimestamp).toISOString(),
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

