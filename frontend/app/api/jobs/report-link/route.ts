import { NextRequest, NextResponse } from 'next/server';
import pool from '@/lib/db';
import { getNumericId } from '@/lib/slug';
import { isSameSiteBrowserOrigin } from '@/lib/metricsCollect';
import { getClientIp, rateLimitResponse, reportLinkLimiter } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

const VALID_JOB_ID_REGEX = /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\d+)$/i;
const VALID_REASONS = new Set(['broken_link', 'closed', 'other']);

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
    const jobIdParam: string | number = /^\d+$/.test(extractedId) ? Number(extractedId) : extractedId.toLowerCase();
    if (typeof jobIdParam === 'number' && (!Number.isSafeInteger(jobIdParam) || jobIdParam <= 0)) {
      return NextResponse.json({ ok: false, error: 'ID de oferta inválido' }, { status: 400 });
    }

    const client = await pool.connect();
    try {
      const res = await client.query(
        'UPDATE jobs SET link_fail_count = LEAST(255, COALESCE(link_fail_count, 0) + 1) WHERE id = $1',
        [jobIdParam]
      );
      if (!res.rowCount) {
        return NextResponse.json({ ok: false, error: 'Oferta no encontrada' }, { status: 404 });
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
