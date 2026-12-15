import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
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

    return NextResponse.json(
      {
        exportedAt: new Date().toISOString(),
        subject: email,
        data,
      },
      {
        headers: {
          'Cache-Control': 'private, no-store, max-age=0',
          Pragma: 'no-cache',
        },
      }
    );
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
      const eraseResult = await eraseGdprSubjectData(client, email, {
        ipHash: hashClientIp(clientIp),
        suppressionReason: 'gdpr_erasure',
        auditAction: 'gdpr_erasure',
      });

      await recordAdminAuditLog({
        eventType: 'gdpr_erasure',
        clientIp,
        userAgent: request.headers.get('user-agent'),
        success: eraseResult.ok,
        details: eraseResult.ok
          ? `Supresión RGPD integral ejecutada (${eraseResult.tablesProcessed.length} operaciones)`
          : `Supresión RGPD parcial con ${eraseResult.errors.length} errores`,
      });

      if (!eraseResult.ok) {
        return NextResponse.json(
          {
            success: false,
            message: 'Supresión RGPD completada parcialmente con errores en base de datos.',
            tablesProcessed: eraseResult.tablesProcessed,
            errors: eraseResult.errors,
          },
          { status: 500 }
        );
      }

      return NextResponse.json(
        {
          success: true,
          message: 'Datos suprimidos y bloqueados conforme al Art. 17 RGPD.',
          tablesProcessed: eraseResult.tablesProcessed,
        },
        {
          headers: {
            'Cache-Control': 'private, no-store, max-age=0',
            Pragma: 'no-cache',
          },
        }
      );
    }

    if (action === 'resolve_report') {
      const reportId = Number(body.reportId);
      const decision = body.decision === 'hide_review' ? 'resolved_hidden' : 'dismissed';
      if (!Number.isInteger(reportId) || reportId <= 0) {
        return NextResponse.json({ success: false, error: 'reportId inválido.' }, { status: 400 });
      }

      const repRes = await client.query(
        'SELECT review_id, company_slug FROM review_reports WHERE id = $1 LIMIT 1',
        [reportId]
      );
      if (!repRes.rows || repRes.rows.length === 0) {
        return NextResponse.json({ success: false, error: 'Reporte no encontrado.' }, { status: 404 });
      }

      const reviewId = repRes.rows[0]?.review_id;
      const companySlug = String(repRes.rows[0]?.company_slug || '').trim();

      try {
        await client.query('START TRANSACTION');
        if (decision === 'resolved_hidden' && reviewId) {
          await client.query('UPDATE company_reviews SET is_hidden = TRUE WHERE id = $1', [reviewId]);
        }
        await client.query('UPDATE review_reports SET status = $1 WHERE id = $2', [decision, reportId]);
        await client.query('COMMIT');
      } catch (txErr) {
        await client.query('ROLLBACK').catch(() => {});
        throw txErr;
      }

      if (companySlug) {
        revalidatePath(`/empresas/${companySlug}`);
        revalidatePath('/empresas');
        revalidatePath('/ranking-empresas-it');
      }

      await recordAdminAuditLog({
        eventType: 'gdpr_report_resolved',
        clientIp: getClientIp(request),
        userAgent: request.headers.get('user-agent'),
        success: true,
        details: `Reporte #${reportId} resuelto (${decision})`,
      });

      return NextResponse.json(
        { success: true, status: decision },
        {
          headers: {
            'Cache-Control': 'private, no-store, max-age=0',
            Pragma: 'no-cache',
          },
        }
      );
    }

    return NextResponse.json({ success: false, error: 'Acción no soportada.' }, { status: 400 });
  } finally {
    client.release();
  }
}
