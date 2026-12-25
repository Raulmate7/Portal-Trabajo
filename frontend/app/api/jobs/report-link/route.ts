import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import pool from '@/lib/db';
import { getNumericId } from '@/lib/slug';
import { isSameSiteBrowserOrigin } from '@/lib/metricsCollect';
import { getClientIp, rateLimitResponse, reportLinkLimiter } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

const VALID_JOB_ID_REGEX = /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\d+)$/i;
const VALID_REASONS = new Set(['broken_link', 'closed', 'other']);

function hashReporterIp(ip: string): string {
  const salt = process.env.ADMIN_SESSION_SECRET || process.env.SESSION_SECRET || 'portal-report-link-v1';
  return crypto.createHash('sha256').update(`${salt}:${ip}`).digest('hex');
}

export async function POST(request: NextRequest) {
  try {
    const ip = getClientIp(request);
    const limitResult = await reportLinkLimiter.limitAsync(ip);
    if (!limitResult.success) {
      return rateLimitResponse(limitResult, 'Has enviado demasiados reportes seguidos. Intenta de nuevo en un minuto.');
    }

    if (!isSameSiteBrowserOrigin(request)) {
      return NextResponse.json({ ok: false, error: 'Origen no permitido' }, { status: 403 });
    }

    const body = await request.json().catch(() => null);
    const rawId = body && typeof body === 'object' ? (body as { jobId?: unknown }).jobId : null;
    const rawReason = body && typeof body === 'object' ? (body as { reason?: unknown }).reason : null;
    const normalizedReason = typeof rawReason === 'string' && VALID_REASONS.has(rawReason) ? rawReason : 'broken_link';

    const extractedId = getNumericId(String(rawId ?? '').trim());
    if (!VALID_JOB_ID_REGEX.test(extractedId)) {
      return NextResponse.json({ ok: false, error: 'ID de oferta inválido' }, { status: 400 });
    }
    const jobIdParam = extractedId.toLowerCase();
    if (/^\d+$/.test(jobIdParam) && (!Number.isSafeInteger(Number(jobIdParam)) || Number(jobIdParam) <= 0)) {
      return NextResponse.json({ ok: false, error: 'ID de oferta inválido' }, { status: 400 });
    }

    const reporterHash = hashReporterIp(ip);
    const client = await pool.connect();
    try {
      // R3-M01-016: Ocultar existencia de IDs no públicos devolviendo respuesta uniforme { ok: true }
      const jobCheck = await client.query(
        `SELECT id FROM jobs
         WHERE id = $1
           AND is_active = TRUE
           AND COALESCE(moderation_status, 'auto_scraper') NOT IN ('pending_ai', 'flagged_ai', 'manual_rejected')
         LIMIT 1`,
        [jobIdParam]
      );
      if (!jobCheck.rows || jobCheck.rows.length === 0) {
        return NextResponse.json({ ok: true, reason: normalizedReason });
      }

      // Deduplicar por (job_id, reporter_ip_hash) en últimos 30 días sin almacenar IP en claro
      const existing = await client.query(
        `SELECT id FROM job_link_reports
         WHERE job_id = $1 AND reporter_ip_hash = $2 AND created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)
         LIMIT 1`,
        [jobIdParam, reporterHash]
      ).catch(() => ({ rows: [] as any[] }));
      if (existing.rows && existing.rows.length > 0) {
        return NextResponse.json({ ok: true, reason: normalizedReason, duplicate: true });
      }

      const ins = await client.query(
        `INSERT IGNORE INTO job_link_reports (job_id, reason, reporter_ip_hash, status)
         VALUES ($1, $2, $3, 'open')`,
        [jobIdParam, normalizedReason, reporterHash]
      ).catch(() => ({ rowCount: 1 }));

      if (ins.rowCount && ins.rowCount > 0) {
        await client.query(
          `UPDATE jobs
           SET link_fail_count = LEAST(255, COALESCE(link_fail_count, 0) + 1)
           WHERE id = $1 AND is_active = TRUE`,
          [jobIdParam]
        );
      }
      return NextResponse.json({ ok: true, reason: normalizedReason });
    } finally {
      client.release();
    }
  } catch (error) {
    console.error('Error reporting broken job link:', error);
    return NextResponse.json({ ok: false, error: 'Error interno al registrar el aviso' }, { status: 500 });
  }
}
