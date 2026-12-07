import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import pool from '@/lib/db';
import { ensureUserAuthTables, getCurrentUser } from '@/lib/userAuth';
import { actionsRateLimiter, getClientIp, rateLimitResponse } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

const syncSchema = z.object({
  jobIds: z.array(z.string().trim().min(1).max(255)).max(100),
});

export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ success: false, error: 'No autorizado.' }, { status: 401 });
  }

  const rateLimit = await actionsRateLimiter.limitKeyAsync(`saved_jobs_get:${user.id}:${getClientIp(request)}`);
  if (!rateLimit.success) {
    return rateLimitResponse(rateLimit);
  }

  await ensureUserAuthTables();
  const client = await pool.connect();
  try {
    const res = await client.query(
      `SELECT u.job_id, u.saved_at, j.title, j.title_es, j.company, j.location, j.salary,
              j.salary_min, j.salary_max, j.is_active, j.created_at, j.expired_at,
              COALESCE(j.expired_at, DATE_ADD(j.created_at, INTERVAL 45 DAY)) AS effective_expiry
       FROM user_saved_jobs u
       INNER JOIN jobs j ON j.id = u.job_id
       WHERE u.user_id = $1
       ORDER BY u.saved_at DESC
       LIMIT 100`,
      [user.id]
    );
    const nowMs = Date.now();
    const savedJobs = (res.rows || []).map((row: any) => {
      const expiryMs = row.effective_expiry ? new Date(row.effective_expiry).getTime() : nowMs;
      const isExpired = !row.is_active || (Number.isFinite(expiryMs) && nowMs >= expiryMs);
      const graceEndMs = Number.isFinite(expiryMs) ? expiryMs + 40 * 24 * 60 * 60 * 1000 : nowMs;
      const daysRemaining = isExpired
        ? Math.max(0, Math.ceil((graceEndMs - nowMs) / (1000 * 60 * 60 * 24)))
        : null;
      return {
        ...row,
        isExpired,
        daysRemaining,
      };
    });
    return NextResponse.json(
      { success: true, savedJobs },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  } finally {
    client.release();
  }
}

export async function POST(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ success: false, error: 'No autorizado.' }, { status: 401 });
  }

  const rateLimit = await actionsRateLimiter.limitKeyAsync(`saved_jobs_post:${user.id}:${getClientIp(request)}`);
  if (!rateLimit.success) {
    return rateLimitResponse(rateLimit);
  }

  const rawBody = await request.json().catch(() => ({}));
  const parsed = syncSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ success: false, error: 'Lista de ofertas inválida.' }, { status: 400 });
  }

  const uniqueJobIds = Array.from(new Set(parsed.data.jobIds));
  if (uniqueJobIds.length === 0) {
    return NextResponse.json({ success: true, synced: 0 });
  }

  await ensureUserAuthTables();
  const client = await pool.connect();
  try {
    const placeholders: string[] = [];
    const params: unknown[] = [];
    for (const jobId of uniqueJobIds) {
      const userParamIdx = params.length + 1;
      const jobParamIdx = params.length + 2;
      placeholders.push(`($${userParamIdx}, $${jobParamIdx}, NOW())`);
      params.push(user.id, jobId);
    }
    await client.query(
      `INSERT IGNORE INTO user_saved_jobs (user_id, job_id, saved_at) VALUES ${placeholders.join(', ')}`,
      params
    );
    return NextResponse.json({ success: true, synced: uniqueJobIds.length });
  } finally {
    client.release();
  }
}

export async function DELETE(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ success: false, error: 'No autorizado.' }, { status: 401 });
  }

  const rateLimit = await actionsRateLimiter.limitKeyAsync(`saved_jobs_del:${user.id}:${getClientIp(request)}`);
  if (!rateLimit.success) {
    return rateLimitResponse(rateLimit);
  }

  const jobId = request.nextUrl.searchParams.get('jobId') || '';
  if (!jobId) {
    return NextResponse.json({ success: false, error: 'Falta jobId.' }, { status: 400 });
  }

  await ensureUserAuthTables();
  const client = await pool.connect();
  try {
    await client.query('DELETE FROM user_saved_jobs WHERE user_id = $1 AND job_id = $2', [
      user.id,
      jobId.slice(0, 255),
    ]);
    return NextResponse.json({ success: true });
  } finally {
    client.release();
  }
}
