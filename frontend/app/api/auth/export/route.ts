import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import pool from '@/lib/db';
import { getCurrentUser } from '@/lib/userAuth';
import { getClientIp, RateLimiter, rateLimitResponse } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

const exportRateLimiter = new RateLimiter(3, 15 * 60 * 1000, 'gdpr_export');

export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ success: false, error: 'No autorizado.' }, { status: 401 });
  }

  const rl = await exportRateLimiter.limitKeyAsync(`${user.id}:${getClientIp(request)}`);
  if (!rl.success) {
    return rateLimitResponse(rl);
  }

  const client = await pool.connect();
  try {
    const emailHash = crypto.createHash('sha256').update(user.email.trim().toLowerCase()).digest('hex');

    const [userRes, subRes, savedRes, reactRes, consentRes] = await Promise.all([
      client.query(
        'SELECT uuid, email, full_name, role, email_verified, email_notifications_enabled, email_consent_updated_at, created_at FROM users WHERE id = $1 LIMIT 1',
        [user.id]
      ),
      client.query(
        'SELECT tech_keywords, tech_keywords_json, location_pref, frequency, min_salary_pref, is_active, status, referrals_count, is_premium, consent_timestamp, consent_policy_version, marketing_accepted, created_at FROM subscribers WHERE email = $1 LIMIT 1',
        [user.email]
      ).catch(() => ({ rows: [] as any[] })),
      client.query(
        `SELECT u.job_id, u.saved_at, u.application_status, u.applied_at, u.personal_note, j.title, j.company, j.location
         FROM user_saved_jobs u
         LEFT JOIN jobs j ON j.id = u.job_id
         WHERE u.user_id = $1
         ORDER BY u.saved_at DESC
         LIMIT 500`,
        [user.id]
      ).catch(() => ({ rows: [] as any[] })),
      client.query(
        'SELECT job_id, reaction_type, created_at FROM job_reactions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 500',
        [user.id]
      ).catch(() => ({ rows: [] as any[] })),
      client.query(
        'SELECT action, policy_version, marketing_accepted, created_at FROM consent_audit_log WHERE email_hash = $1 ORDER BY created_at DESC LIMIT 200',
        [emailHash]
      ).catch(() => ({ rows: [] as any[] })),
    ]);

    const payload = {
      exportedAt: new Date().toISOString(),
      controller: 'Portal Trabajo IT (portalempleoit.com)',
      gdprBasis: 'Artículos 15 y 20 RGPD (Derecho de acceso y portabilidad)',
      profile: userRes.rows?.[0] || null,
      preferences: subRes.rows?.[0] || null,
      savedJobs: savedRes.rows || [],
      reactions: reactRes.rows || [],
      consentAudit: consentRes.rows || [],
    };

    return new NextResponse(JSON.stringify(payload, null, 2), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': 'attachment; filename="portalempleoit-mis-datos.json"',
        'Cache-Control': 'private, no-store',
      },
    });
  } finally {
    client.release();
  }
}
