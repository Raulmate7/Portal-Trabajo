import { NextRequest, NextResponse } from 'next/server';
import pool from '@/lib/db';
import { getCurrentUser } from '@/lib/userAuth';
import { getClientIp, RateLimiter, rateLimitResponse } from '@/lib/rate-limit';
import { exportGdprSubjectData } from '@/lib/gdprSubject';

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
    // R3-M02-015: Delegar en exportGdprSubjectData y fallar con 503 si falta una fuente crítica
    const data = await exportGdprSubjectData(client, user.email);
    const criticalErrors = (data.partialWarnings || []).filter((w) =>
      !w.includes('(esquema)') && (
        w.startsWith('users ') ||
        w.startsWith('subscribers ') ||
        w.startsWith('user_saved_jobs ') ||
        w.startsWith('consent_audit_log ')
      )
    );
    if (criticalErrors.length > 0) {
      console.error('[GDPR_EXPORT] Error crítico recopilando exportación:', criticalErrors);
      return NextResponse.json(
        { success: false, error: 'No se pudo completar la exportación de datos en este momento. Inténtalo de nuevo más tarde.' },
        { status: 503, headers: { 'Cache-Control': 'private, no-store' } }
      );
    }

    const sanitizedSessions = (data.userSessions || []).map((s: any) => ({
      user_id: s.user_id,
      user_agent: s.user_agent,
      revoked: s.revoked,
      created_at: s.created_at,
      expires_at: s.expires_at,
    }));
    const sanitizedVerifications = (data.userEmailVerifications || []).map((v: any) => ({
      email: v.email,
      created_at: v.created_at,
      expires_at: v.expires_at,
      used_at: v.used_at,
    }));

    const payload = {
      exportedAt: new Date().toISOString(),
      controller: 'Portal Trabajo IT (portalempleoit.com)',
      gdprBasis: 'Artículos 15 y 20 RGPD (Derecho de acceso y portabilidad)',
      profile: data.users?.[0] || null,
      preferences: data.subscribers?.[0] || null,
      subscriberSkills: data.subscriberSkills || [],
      savedJobs: data.savedJobs || [],
      reactions: data.jobReactions || [],
      sessions: sanitizedSessions,
      emailVerifications: sanitizedVerifications,
      streakReminders: data.streakReminders || [],
      savedReminders: data.savedReminders || [],
      emailDeliveries: data.emailDeliveries || [],
      notifications: data.subscriberJobNotifications || [],
      tracking: data.tracking || [],
      consentAudit: data.consentAuditLog || [],
      reviewReports: data.reviewReports || [],
      reportDownloads: data.reportDownloads || [],
      warnings: data.partialWarnings || [],
    };

    return new NextResponse(JSON.stringify(payload, null, 2), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': 'attachment; filename="portalempleoit-mis-datos.json"',
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (err) {
    console.error('Error en GET /api/auth/export:', err);
    return NextResponse.json(
      { success: false, error: 'Error interno al exportar tus datos.' },
      { status: 503, headers: { 'Cache-Control': 'private, no-store' } }
    );
  } finally {
    client.release();
  }
}
