import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import pool from '@/lib/db';
import { verifyAdminSessionTokenAsync } from '@/lib/adminAuth';
import { adminActionLimiter, getClientIp } from '@/lib/rate-limit';
import { readCookieWithLegacyFallback } from '@/lib/cookieNames';

export const dynamic = 'force-dynamic';

function parseJsonSafe(raw: unknown): Record<string, any> | null {
  if (!raw) return null;
  if (typeof raw === 'object') return raw as Record<string, any>;
  try {
    return JSON.parse(String(raw));
  } catch {
    return null;
  }
}

export async function GET(req: NextRequest) {
  try {
    const ipLimit = await adminActionLimiter.limitKeyAsync(`admin_seclegal_get:${getClientIp(req)}`);
    if (!ipLimit.success) {
      return NextResponse.json({ error: 'Demasiadas peticiones' }, { status: 429 });
    }

    const cookieStore = await cookies();
    const sessionToken = readCookieWithLegacyFallback((n) => cookieStore.get(n)?.value, 'admin_session');
    if (!(await verifyAdminSessionTokenAsync(sessionToken))) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    const client = await pool.connect();
    try {
      const [rowsRes, countsRes] = await Promise.all([
        client.query(
          `SELECT id, fingerprint, agent_key, domain, check_id, target, severity, complexity,
                  status, title, details_json, remediation, occurrences, first_seen_at,
                  last_seen_at, resolved_at, resolution_note
           FROM security_legal_findings
           ORDER BY FIELD(severity, 'critical', 'high', 'medium', 'low', 'info'), last_seen_at DESC
           LIMIT 500`
        ),
        client.query(
          `SELECT severity, COUNT(*) AS cnt
           FROM security_legal_findings
           WHERE status = 'open'
           GROUP BY severity`
        ),
      ]);

      const openCounts: Record<string, number> = {
        critical: 0,
        high: 0,
        medium: 0,
        low: 0,
        info: 0,
      };
      for (const r of countsRes.rows) {
        const sev = String(r.severity || '');
        if (sev in openCounts) {
          openCounts[sev] = Number(r.cnt || 0);
        }
      }

      const findings = rowsRes.rows.map((r: any) => ({
        id: Number(r.id),
        fingerprint: String(r.fingerprint),
        agent_key: String(r.agent_key),
        domain: r.domain,
        check_id: String(r.check_id),
        target: String(r.target),
        severity: r.severity,
        complexity: r.complexity,
        status: r.status,
        title: String(r.title),
        details: parseJsonSafe(r.details_json),
        remediation: r.remediation ? String(r.remediation) : null,
        occurrences: Number(r.occurrences || 1),
        first_seen_at: r.first_seen_at,
        last_seen_at: r.last_seen_at,
        resolved_at: r.resolved_at || null,
        resolution_note: r.resolution_note ? String(r.resolution_note) : null,
      }));

      return NextResponse.json({
        timestamp: new Date().toISOString(),
        openCounts,
        findings,
      });
    } finally {
      client.release();
    }
  } catch (err) {
    console.error('Error en GET /api/admin/seguridad-legal:', err);
    return NextResponse.json({ error: 'Error consultando hallazgos de seguridad y legal' }, { status: 500 });
  }
}
