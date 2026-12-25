import { NextRequest, NextResponse } from 'next/server';
import pool from '@/lib/db';
import { requireAdminSession } from '@/lib/adminAuth';
import { adminActionLimiter, getClientIp } from '@/lib/rate-limit';
import { buildComplexMarkdown, type SecurityLegalFinding } from '@/lib/securityFindings';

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

const NO_STORE_HEADERS = {
  'Cache-Control': 'private, no-store, max-age=0',
  Pragma: 'no-cache',
};

const MAX_EXPORT_ROWS = 500;

export async function GET(req: NextRequest) {
  try {
    const ipLimit = await adminActionLimiter.limitKeyAsync(`admin_seclegal_exp:${getClientIp(req)}`);
    if (!ipLimit.success) {
      return NextResponse.json({ error: 'Demasiadas peticiones' }, { status: 429, headers: NO_STORE_HEADERS });
    }

    const authError = await requireAdminSession();
    if (authError) return authError;

    const client = await pool.connect();
    try {
      const res = await client.query(
        `SELECT id, fingerprint, agent_key, domain, check_id, target, severity, complexity,
                status, title, details_json, remediation, occurrences, first_seen_at,
                last_seen_at, resolved_at, resolution_note
         FROM security_legal_findings
         WHERE status = 'open' AND complexity IN ('medium', 'high')
         ORDER BY domain ASC, FIELD(severity, 'critical', 'high', 'medium', 'low', 'info'), last_seen_at DESC
         LIMIT $1`,
        [MAX_EXPORT_ROWS + 1]
      );

      const truncated = res.rows.length > MAX_EXPORT_ROWS;
      const sliced = truncated ? res.rows.slice(0, MAX_EXPORT_ROWS) : res.rows;
      const rows: SecurityLegalFinding[] = sliced.map((r: any) => ({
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
        first_seen_at: r.first_seen_at ? String(r.first_seen_at) : '',
        last_seen_at: r.last_seen_at ? String(r.last_seen_at) : '',
        resolved_at: r.resolved_at ? String(r.resolved_at) : null,
        resolution_note: r.resolution_note ? String(r.resolution_note) : null,
      }));

      const rawMd = buildComplexMarkdown(rows);
      const markdown = truncated
        ? `${rawMd}\n> ⚠️ Exportación truncada a ${MAX_EXPORT_ROWS} hallazgos. Filtra en el panel para ver el resto.\n`
        : rawMd;
      const today = new Date().toISOString().slice(0, 10);

      return new NextResponse(markdown, {
        status: 200,
        headers: {
          'Content-Type': 'text/markdown; charset=utf-8',
          'Content-Disposition': `attachment; filename="pendientes-complejos-${today}.md"`,
          ...NO_STORE_HEADERS,
        },
      });
    } finally {
      client.release();
    }
  } catch (err) {
    console.error('Error en GET /api/admin/seguridad-legal/export:', err);
    return NextResponse.json(
      { error: 'Error generando exportación Markdown' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
