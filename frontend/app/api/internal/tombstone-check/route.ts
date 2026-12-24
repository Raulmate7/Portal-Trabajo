import { NextRequest, NextResponse } from 'next/server';
import pool from '@/lib/db';
import { cacheGetJson, cacheSetJson } from '@/lib/redis';
import {
  isStrictLoopbackRequest,
  verifyInternalSessionCheckTokenNode,
} from '@/lib/internalLoopback';

export const dynamic = 'force-dynamic';

const VALID_JOB_ID_RE = /^(?:\d{1,20}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
const SAFE_REL_PATH_RE = /^\/(?!\/)[a-zA-Z0-9/_-]{1,200}$/;

interface TombstonePayload {
  action: '410' | '301' | null;
  redirectPath: string | null;
}

/**
 * Endpoint interno loopback (R3-M01-003) para que middleware.ts devuelva HTTP 410 real
 * (rewrite a /job-gone) o 301 sin exponer consultas BD al Edge Runtime.
 */
export async function GET(req: NextRequest) {
  const internalHeader = req.headers.get('x-internal-session-check') || '';
  if (
    !isStrictLoopbackRequest(req) ||
    !verifyInternalSessionCheckTokenNode(internalHeader, '/api/internal/tombstone-check')
  ) {
    return NextResponse.json(
      { action: null, redirectPath: null },
      { status: 403, headers: { 'Cache-Control': 'private, no-store, max-age=0' } }
    );
  }

  const jobId = (req.nextUrl.searchParams.get('id') || '').trim();
  if (!jobId || !VALID_JOB_ID_RE.test(jobId)) {
    return NextResponse.json(
      { action: null, redirectPath: null },
      { status: 400, headers: { 'Cache-Control': 'private, no-store, max-age=0' } }
    );
  }

  const cacheKey = `tombstone:${jobId}`;
  const cached = await cacheGetJson<TombstonePayload>(cacheKey).catch(() => null);
  if (cached !== null) {
    return NextResponse.json(cached, {
      status: 200,
      headers: { 'Cache-Control': 'private, no-store, max-age=0' },
    });
  }

  let payload: TombstonePayload = { action: null, redirectPath: null };
  try {
    const res = await pool.query(
      'SELECT action, redirect_path FROM expired_jobs_tombstones WHERE job_id = $1 LIMIT 1',
      [jobId]
    );
    const row = res.rows?.[0];
    if (row?.action === '410') {
      payload = { action: '410', redirectPath: null };
    } else if (row?.action === '301') {
      const rp = typeof row.redirect_path === 'string' ? row.redirect_path.trim() : '';
      if (SAFE_REL_PATH_RE.test(rp)) {
        payload = { action: '301', redirectPath: rp };
      }
    }
    await cacheSetJson(cacheKey, payload, payload.action ? 3600 : 300).catch(() => {});
  } catch {
    // Fail-open si la tabla aún no existe o hay error transitorio de BD
  }

  return NextResponse.json(payload, {
    status: 200,
    headers: { 'Cache-Control': 'private, no-store, max-age=0' },
  });
}
