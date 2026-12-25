import { NextRequest, NextResponse } from 'next/server';
import pool from '@/lib/db';
import { getRecruiterSessionEmail } from '@/lib/recruiterSession';
import { getClientIp, jobsApiLimiter } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  // R3-M03-024: Rate limiting en consulta de créditos B2B
  const rl = await jobsApiLimiter.limitKeyAsync(`recruiter_credits:${getClientIp(request)}`);
  if (!rl.success) {
    return NextResponse.json(
      { authenticated: false, creditsRemaining: 0, packs: [], error: 'Demasiadas peticiones.' },
      { status: 429, headers: { 'Cache-Control': 'private, no-store, max-age=0' } }
    );
  }
  const email = await getRecruiterSessionEmail();
  if (!email) {
    return NextResponse.json(
      { authenticated: false, creditsRemaining: 0, packs: [] },
      { status: 200, headers: { 'Cache-Control': 'private, no-store, max-age=0' } }
    );
  }

  const client = await pool.connect();
  try {
    const res = await client.query(
      `SELECT id, plan, target_job_plan, credits_total, credits_remaining, expires_at, created_at
       FROM recruiter_credits
       WHERE company_email = $1
         AND credits_remaining > 0
         AND (expires_at IS NULL OR expires_at > NOW())
       ORDER BY expires_at ASC, id ASC`,
      [email]
    );
    const packs = (res.rows || []).map((row: any) => ({
      id: Number(row.id),
      plan: String(row.plan || ''),
      targetJobPlan: String(row.target_job_plan || 'destacado_pro'),
      creditsTotal: Number(row.credits_total || 0),
      creditsRemaining: Number(row.credits_remaining || 0),
      expiresAt: row.expires_at ? new Date(row.expires_at).toISOString() : null,
      createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
    }));
    const creditsRemaining = packs.reduce((acc: number, p: { creditsRemaining: number }) => acc + p.creditsRemaining, 0);

    return NextResponse.json(
      { authenticated: true, email, creditsRemaining, packs },
      { status: 200, headers: { 'Cache-Control': 'private, no-store, max-age=0' } }
    );
  } catch (err: any) {
    const msg = (err?.message || '').toLowerCase();
    if (msg.includes('doesn\'t exist') || msg.includes('no such table') || msg.includes('er_no_such_table')) {
      return NextResponse.json(
        { authenticated: true, email, creditsRemaining: 0, packs: [] },
        { status: 200, headers: { 'Cache-Control': 'private, no-store, max-age=0' } }
      );
    }
    console.error('[recruiter/credits] Error cargando bolsa de créditos:', err);
    return NextResponse.json(
      { authenticated: true, email, creditsRemaining: 0, packs: [] },
      { status: 500, headers: { 'Cache-Control': 'private, no-store, max-age=0' } }
    );
  } finally {
    client.release();
  }
}
