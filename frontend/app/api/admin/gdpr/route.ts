import { NextRequest, NextResponse } from 'next/server';
import pool from '@/lib/db';
import { requireAdminSession, recordAdminAuditLog } from '@/lib/adminAuth';
import { adminActionLimiter, getClientIp } from '@/lib/rate-limit';
import { exportGdprSubjectData, eraseGdprSubjectData } from '@/lib/gdprSubject';
import { hashClientIp } from '@/lib/ipHash';

export const dynamic = 'force-dynamic';

/**
 * GET /api/admin/gdpr?email=... — Exportación ARSOLP (Art. 15 y 20 RGPD, LEG-021)
 */
export async function GET(request: NextRequest) {
  const ipLimit = await adminActionLimiter.limitKeyAsync(`admin_gdpr:${getClientIp(request)}`);
  if (!ipLimit.success) {
    return NextResponse.json({ success: false, error: 'Demasiadas peticiones' }, { status: 429 });
  }
  const authError = await requireAdminSession();
  if (authError) return authError;

  const { searchParams } = new URL(request.url);
  const email = (searchParams.get('email') || '').trim().toLowerCase();
  if (!email || !email.includes('@')) {
    return NextResponse.json({ success: false, error: 'Parámetro email inválido.' }, { status: 400 });
  }

  const client = await pool.connect();
  try {
    const data = await exportGdprSubjectData(client, email);

    await recordAdminAuditLog({
      eventType: 'gdpr_export',
      clientIp: getClientIp(request),
      userAgent: request.headers.get('user-agent'),
      success: true,
      details: `Exportación ARSOLP ejecutada (${data.subscribers.length} suscripciones, ${data.users.length} cuentas)`,
    });

    return NextResponse.json({
      exportedAt: new Date().toISOString(),
      subject: email,
      data,
    });
  } finally {
    client.release();
  }
}

/**
 * POST /api/admin/gdpr — Supresión RGPD en 1 clic o moderación de review_reports (LEG-021)
 */
export async function POST(request: NextRequest) {
  const ipLimit = await adminActionLimiter.limitKeyAsync(`admin_gdpr:${getClientIp(request)}`);
  if (!ipLimit.success) {
    return NextResponse.json({ success: false, error: 'Demasiadas peticiones' }, { status: 429 });
  }
  const authError = await requireAdminSession();
  if (authError) return authError;

  const body = await request.json().catch(() => ({}));
  const action = (body.action || '').toString();
  const client = await pool.connect();

  try {
    if (action === 'erase') {
      const email = (body.email || '').toString().trim().toLowerCase();
      if (!email || !email.includes('@')) {
        return NextResponse.json({ success: false, error: 'Email inválido.' }, { status: 400 });
      }
      const clientIp = getClientIp(request);
      await eraseGdprSubjectData(client, email, {
        ipHash: hashClientIp(clientIp),
        suppressionReason: 'gdpr_erasure',
        auditAction: 'gdpr_erasure',
      });

      await recordAdminAuditLog({
        eventType: 'gdpr_erasure',
        clientIp,
        userAgent: request.headers.get('user-agent'),
        success: true,
        details: 'Supresión RGPD integral ejecutada',
      });

      return NextResponse.json({ success: true, message: 'Datos suprimidos y bloqueados conforme al Art. 17 RGPD.' });
    }

    if (action === 'resolve_report') {
      const reportId = Number(body.reportId);
      const decision = body.decision === 'hide_review' ? 'resolved_hidden' : 'dismissed';
      if (!Number.isInteger(reportId) || reportId <= 0) {
        return NextResponse.json({ success: false, error: 'reportId inválido.' }, { status: 400 });
      }

      if (decision === 'resolved_hidden') {
        const repRes = await client.query('SELECT review_id FROM review_reports WHERE id = $1 LIMIT 1', [reportId]);
        const reviewId = repRes.rows?.[0]?.review_id;
        if (reviewId) {
          await client.query('UPDATE company_reviews SET is_hidden = TRUE WHERE id = $1', [reviewId]).catch(() => {});
        }
      }
      await client.query('UPDATE review_reports SET status = $1 WHERE id = $2', [decision, reportId]).catch(() => {});

      return NextResponse.json({ success: true, status: decision });
    }

    return NextResponse.json({ success: false, error: 'Acción no soportada.' }, { status: 400 });
  } finally {
    client.release();
  }
}
