import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import pool from '@/lib/db';
import { requireAdminSession, recordAdminAuditLog } from '@/lib/adminAuth';
import { adminActionLimiter, getClientIp } from '@/lib/rate-limit';
import { exportGdprSubjectData, eraseGdprSubjectData } from '@/lib/gdprSubject';
import { hashClientIp } from '@/lib/ipHash';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'private, no-store, max-age=0',
  Pragma: 'no-cache',
};

const emailSchema = z.string().trim().toLowerCase().max(255).email();

const postBodySchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('erase'),
    email: emailSchema,
  }),
  z.object({
    action: z.literal('resolve_report'),
    reportId: z.coerce.number().int().positive(),
    decision: z.enum(['hide_review', 'dismiss']),
  }),
]);

function noStoreJson(payload: unknown, status = 200) {
  return NextResponse.json(payload, { status, headers: NO_STORE_HEADERS });
}

function shortSubjectHash(email: string): string {
  return crypto.createHash('sha256').update(email).digest('hex').slice(0, 12);
}

/**
 * GET /api/admin/gdpr?email=... — Exportación ARSOLP (Art. 15 y 20 RGPD, LEG-021)
 */
export async function GET(request: NextRequest) {
  const ipLimit = await adminActionLimiter.limitKeyAsync(`admin_gdpr:${getClientIp(request)}`);
  if (!ipLimit.success) {
    return noStoreJson({ success: false, error: 'Demasiadas peticiones' }, 429);
  }
  const authError = await requireAdminSession();
  if (authError) {
    authError.headers.set('Cache-Control', 'private, no-store, max-age=0');
    return authError;
  }

  const { searchParams } = new URL(request.url);
  const parsedEmail = emailSchema.safeParse(searchParams.get('email') || '');
  if (!parsedEmail.success) {
    return noStoreJson({ success: false, error: 'Parámetro email inválido.' }, 400);
  }
  const email = parsedEmail.data;

  const client = await pool.connect();
  try {
    const data = await exportGdprSubjectData(client, email);

    await recordAdminAuditLog({
      eventType: 'gdpr_export',
      clientIp: getClientIp(request),
      userAgent: request.headers.get('user-agent'),
      success: true,
      details: `Exportación ARSOLP ejecutada [ref=${shortSubjectHash(email)}] (${data.subscribers.length} suscripciones, ${data.users.length} cuentas, warnings=${data.partialWarnings.length})`,
    });

    return noStoreJson({
      exportedAt: new Date().toISOString(),
      subject: email,
      partialWarnings: data.partialWarnings,
      data,
    });
  } catch (err) {
    console.error('[admin/gdpr GET] Error:', err);
    return noStoreJson({ success: false, error: 'Error interno exportando datos RGPD.' }, 500);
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
    return noStoreJson({ success: false, error: 'Demasiadas peticiones' }, 429);
  }
  const authError = await requireAdminSession();
  if (authError) {
    authError.headers.set('Cache-Control', 'private, no-store, max-age=0');
    return authError;
  }

  const rawBody = await request.json().catch(() => null);
  const parsedBody = postBodySchema.safeParse(rawBody);
  if (!parsedBody.success) {
    return noStoreJson(
      { success: false, error: parsedBody.error.issues[0]?.message || 'Solicitud inválida.' },
      400
    );
  }

  const payload = parsedBody.data;
  const client = await pool.connect();

  try {
    if (payload.action === 'erase') {
      const email = payload.email;
      const clientIp = getClientIp(request);
      const refHash = shortSubjectHash(email);

      let eraseResult;
      try {
        await client.query('START TRANSACTION');
        eraseResult = await eraseGdprSubjectData(client, email, {
          ipHash: hashClientIp(clientIp),
          suppressionReason: 'gdpr_erasure',
          auditAction: 'gdpr_erasure',
        });
        if (!eraseResult.ok) {
          await client.query('ROLLBACK').catch(() => {});
        } else {
          await client.query('COMMIT');
        }
      } catch (txErr) {
        await client.query('ROLLBACK').catch(() => {});
        throw txErr;
      }

      await recordAdminAuditLog({
        eventType: 'gdpr_erasure',
        clientIp,
        userAgent: request.headers.get('user-agent'),
        success: eraseResult.ok,
        details: eraseResult.ok
          ? `Supresión RGPD integral ejecutada [ref=${refHash}] (${eraseResult.tablesProcessed.length} operaciones)`
          : `Supresión RGPD revertida (ROLLBACK) [ref=${refHash}] (${eraseResult.errors.length} errores)`,
      });

      if (!eraseResult.ok) {
        return noStoreJson(
          {
            success: false,
            message: 'Supresión RGPD revertida por error en base de datos (sin borrado parcial).',
            tablesProcessed: eraseResult.tablesProcessed,
            errors: eraseResult.errors,
          },
          500
        );
      }

      return noStoreJson({
        success: true,
        message: 'Datos suprimidos y bloqueados conforme al Art. 17 RGPD.',
        tablesProcessed: eraseResult.tablesProcessed,
      });
    }

    const reportId = payload.reportId;
    const decision = payload.decision === 'hide_review' ? 'resolved_hidden' : 'dismissed';

    const repRes = await client.query(
      'SELECT review_id, company_slug FROM review_reports WHERE id = $1 LIMIT 1',
      [reportId]
    );
    if (!repRes.rows || repRes.rows.length === 0) {
      return noStoreJson({ success: false, error: 'Reporte no encontrado.' }, 404);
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

    return noStoreJson({ success: true, status: decision });
  } catch (err) {
    console.error('[admin/gdpr POST] Error:', err);
    return noStoreJson({ success: false, error: 'Error interno procesando solicitud RGPD.' }, 500);
  } finally {
    client.release();
  }
}
