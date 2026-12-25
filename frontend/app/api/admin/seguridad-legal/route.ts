import { NextRequest, NextResponse } from 'next/server';
import pool from '@/lib/db';
import { requireAdminSession } from '@/lib/adminAuth';
import { isLegalConfigComplete } from '@/lib/legalConfig';
import { adminActionLimiter, getClientIp } from '@/lib/rate-limit';
import { escapeLikePattern } from '@/lib/sqlUtils';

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

export async function GET(req: NextRequest) {
  try {
    const ipLimit = await adminActionLimiter.limitKeyAsync(`admin_seclegal_get:${getClientIp(req)}`);
    if (!ipLimit.success) {
      return NextResponse.json({ error: 'Demasiadas peticiones' }, { status: 429, headers: NO_STORE_HEADERS });
    }

    const authError = await requireAdminSession();
    if (authError) return authError;

    const sp = req.nextUrl.searchParams;
    const q = (sp.get('q') || '').trim().slice(0, 100);
    const domain = sp.get('domain') || 'all';
    const status = sp.get('status') || 'all';
    const severity = sp.get('severity') || 'all';
    const complexity = sp.get('complexity') || 'all';
    const agent = sp.get('agent') || 'all';
    const page = Math.max(1, parseInt(sp.get('page') || '1', 10) || 1);
    const limit = Math.min(200, Math.max(10, parseInt(sp.get('limit') || '100', 10) || 100));
    const offset = (page - 1) * limit;

    const whereParts: string[] = [];
    const params: any[] = [];
    let idx = 1;

    if (domain === 'security' || domain === 'legal') {
      whereParts.push(`domain = $${idx++}`);
      params.push(domain);
    }
    if (['open', 'resolved', 'accepted_risk', 'false_positive'].includes(status)) {
      whereParts.push(`status = $${idx++}`);
      params.push(status);
    }
    if (['critical', 'high', 'medium', 'low', 'info'].includes(severity)) {
      whereParts.push(`severity = $${idx++}`);
      params.push(severity);
    }
    if (['low', 'medium', 'high'].includes(complexity)) {
      whereParts.push(`complexity = $${idx++}`);
      params.push(complexity);
    }
    if (agent !== 'all' && agent.length <= 50) {
      whereParts.push(`agent_key = $${idx++}`);
      params.push(agent);
    }
    if (q) {
      // R3-M09-021: Usar índice FULLTEXT ft_slf_search cuando q >= 3 caracteres (fallback LIKE para términos cortos)
      const ftTerms = q
        .replace(/[+\-><()~*"@]+/g, ' ')
        .trim()
        .split(/\s+/)
        .filter((t) => t.length >= 2)
        .map((t) => `+${t}*`)
        .slice(0, 6);
      if (q.length >= 3 && ftTerms.length > 0) {
        whereParts.push(`MATCH(title, target, check_id) AGAINST ($${idx} IN BOOLEAN MODE)`);
        params.push(ftTerms.join(' '));
        idx += 1;
      } else {
        const pattern = `%${escapeLikePattern(q)}%`;
        whereParts.push(
          `(title LIKE $${idx} ESCAPE '\\\\' OR target LIKE $${idx + 1} ESCAPE '\\\\' OR check_id LIKE $${idx + 2} ESCAPE '\\\\')`
        );
        params.push(pattern, pattern, pattern);
        idx += 3;
      }
    }

    const whereSql = whereParts.length > 0 ? `WHERE ${whereParts.join(' AND ')}` : '';

    const client = await pool.connect();
    try {
      const listSql = `SELECT id, fingerprint, agent_key, domain, check_id, target, severity, complexity,
                  status, title, details_json, remediation, occurrences, first_seen_at,
                  last_seen_at, resolved_at, resolution_note
           FROM security_legal_findings
           ${whereSql}
           ORDER BY severity ASC, last_seen_at DESC
           LIMIT $${idx} OFFSET $${idx + 1}`;
      const countSql = `SELECT COUNT(*) AS cnt FROM security_legal_findings ${whereSql}`;

      let reportsQueryFailed = false;
      const [rowsRes, totalRes, countsRes, reportsRes] = await Promise.all([
        client.query(listSql, [...params, limit, offset]),
        client.query(countSql, params),
        client.query(
          `SELECT severity, COUNT(*) AS cnt
           FROM security_legal_findings
           WHERE status = 'open'
           GROUP BY severity`
        ),
        client
          .query(
            `SELECT rr.id, rr.review_id, rr.company_slug, rr.reason, rr.explanation, rr.status, rr.created_at,
                    cr.rating, cr.review_text, cr.role
             FROM review_reports rr
             LEFT JOIN company_reviews cr ON cr.id = rr.review_id
             WHERE rr.status = 'pendiente_moderacion'
             ORDER BY rr.created_at DESC
             LIMIT 50`
          )
          .catch((err) => {
            reportsQueryFailed = true;
            console.error('Error consultando review_reports DSA en /api/admin/seguridad-legal:', err);
            return { rows: [] as any[] };
          }),
      ]);

      const total = Number(totalRes.rows?.[0]?.cnt || 0);
      const totalPages = Math.max(1, Math.ceil(total / limit));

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

      const pendingReviewReports = (reportsRes.rows || []).map((r: any) => ({
        id: Number(r.id),
        review_id: r.review_id ? Number(r.review_id) : null,
        company_slug: String(r.company_slug || ''),
        reason: String(r.reason || ''),
        explanation: r.explanation ? String(r.explanation) : null,
        status: String(r.status || ''),
        created_at: r.created_at,
        rating: r.rating != null ? Number(r.rating) : null,
        review_text: r.review_text ? String(r.review_text) : null,
        role: r.role ? String(r.role) : null,
      }));

      return NextResponse.json(
        {
          timestamp: new Date().toISOString(),
          legalConfigComplete: isLegalConfigComplete(),
          openCounts,
          findings,
          total,
          page,
          totalPages,
          pendingReviewReports,
          reportsQueryFailed,
        },
        {
          headers: NO_STORE_HEADERS,
        }
      );
    } finally {
      client.release();
    }
  } catch (err) {
    console.error('Error en GET /api/admin/seguridad-legal:', err);
    return NextResponse.json(
      { error: 'Error consultando hallazgos de seguridad y legal' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
