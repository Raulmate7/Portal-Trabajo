import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { z } from 'zod';
import pool from '@/lib/db';
import { verifyAdminSessionTokenAsync } from '@/lib/adminAuth';
import { moderateAdminJob } from '@/lib/adminJobModeration';
import { adminActionLimiter, getClientIp } from '@/lib/rate-limit';
import { escapeLikePattern } from '@/lib/sqlUtils';
import { readCookieWithLegacyFallback } from '@/lib/cookieNames';

const adminJobModerationSchema = z
  .object({
    jobId: z.string().trim().regex(/^[a-zA-Z0-9_-]{1,255}$/).optional(),
    jobIds: z.array(z.string().trim().regex(/^[a-zA-Z0-9_-]{1,255}$/)).min(1).max(25).optional(),
    action: z.enum(['approve', 'reject']),
    reason: z.string().trim().max(240).optional(),
  })
  .refine((d) => Boolean(d.jobId) || Boolean(d.jobIds && d.jobIds.length > 0), {
    message: 'Debes indicar al menos una oferta para moderar.',
  });

export async function GET(req: NextRequest) {
  try {
    const ipLimit = await adminActionLimiter.limitKeyAsync(`admin_jobs_list:${getClientIp(req)}`);
    if (!ipLimit.success) {
      return NextResponse.json({ error: 'Demasiadas peticiones' }, { status: 429 });
    }
    const cookieStore = await cookies();
    const sessionToken = readCookieWithLegacyFallback((n) => cookieStore.get(n)?.value, 'admin_session');
    const isAuthenticated = await verifyAdminSessionTokenAsync(sessionToken);
    if (!isAuthenticated) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const q = (searchParams.get('q') || '').trim().slice(0, 100);
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(searchParams.get('limit') || '50', 10) || 50));
    const offset = (page - 1) * limit;

    const params: any[] = [];
    let whereClause = "WHERE moderation_status IN ('pending_ai', 'flagged_ai')";
    if (q) {
      whereClause += ` AND (LOWER(title) LIKE LOWER($1) ESCAPE '\\\\' OR LOWER(company) LIKE LOWER($2) ESCAPE '\\\\')`;
      const pattern = `%${escapeLikePattern(q)}%`;
      params.push(pattern, pattern);
    }

    const countSql = `SELECT COUNT(*) AS count FROM jobs ${whereClause}`;
    const countRes = await pool.query(countSql, params);
    const total = parseInt(countRes.rows?.[0]?.count || '0', 10);

    const limitIdx = params.length + 1;
    const offsetIdx = params.length + 2;
    const listSql = `SELECT id, title, company, location, salary, category, moderation_status, moderation_notes, url_source, description_snippet, created_at
       FROM jobs
       ${whereClause}
       ORDER BY created_at DESC
       LIMIT $${limitIdx} OFFSET $${offsetIdx}`;
    const listRes = await pool.query(listSql, [...params, limit, offset]);

    return NextResponse.json({
      jobs: (listRes.rows || []).map((row: any) => ({
        id: String(row.id),
        title: String(row.title || ''),
        company: String(row.company || ''),
        location: row.location ? String(row.location) : null,
        salary: row.salary ? String(row.salary) : null,
        category: row.category ? String(row.category) : null,
        moderation_status: row.moderation_status ? String(row.moderation_status) : null,
        moderation_notes: row.moderation_notes ? String(row.moderation_notes) : null,
        url_source: row.url_source ? String(row.url_source) : null,
        description_snippet: row.description_snippet ? String(row.description_snippet) : null,
        created_at: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
      })),
      total,
      page,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    });
  } catch (error) {
    console.error('Error en GET /api/admin/jobs:', error);
    return NextResponse.json({ error: 'Error interno al listar ofertas pendientes' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const ipLimit = await adminActionLimiter.limitKeyAsync(`admin_jobs:${getClientIp(req)}`);
    if (!ipLimit.success) {
      return NextResponse.json({ error: 'Demasiadas peticiones' }, { status: 429 });
    }
    const cookieStore = await cookies();
    const sessionToken = readCookieWithLegacyFallback((n) => cookieStore.get(n)?.value, 'admin_session');
    const isAuthenticated = await verifyAdminSessionTokenAsync(sessionToken);

    if (!isAuthenticated) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    const body = await req.json().catch(() => null);
    // BUG-003 & SEC-2026-040: jobs.id es un identificador de texto; ignorar title/company del cliente y leer los reales de BD.
    const parsed = adminJobModerationSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Parámetros inválidos' },
        { status: 400 }
      );
    }

    const { action, reason } = parsed.data;
    const targetIds = Array.from(
      new Set([
        ...(parsed.data.jobIds || []),
        ...(parsed.data.jobId ? [parsed.data.jobId] : []),
      ])
    ).slice(0, 25);

    const moderationNote =
      action === 'approve'
        ? 'Aprobada desde /admin'
        : (reason && reason.trim()) || 'Descartada desde /admin';

    const ip = getClientIp(req);
    const client = await pool.connect();
    try {
      if (targetIds.length === 1 && parsed.data.jobId && !parsed.data.jobIds) {
        const singleId = targetIds[0];
        const outcome = await moderateAdminJob({
          client,
          jobId: singleId,
          action,
          moderationNote,
          allowAnyStatus: true,
          ip,
          userAgent: req.headers.get('user-agent'),
          auditPrefix: 'Admin',
        });
        if (!outcome.ok) {
          return NextResponse.json({ error: outcome.error }, { status: outcome.status });
        }
        return NextResponse.json({
          success: true,
          action,
          jobId: singleId,
          message: outcome.message,
        });
      }

      const processed: string[] = [];
      const failed: Array<{ jobId: string; error: string }> = [];
      for (const id of targetIds) {
        const outcome = await moderateAdminJob({
          client,
          jobId: id,
          action,
          moderationNote,
          allowAnyStatus: true,
          ip,
          userAgent: req.headers.get('user-agent'),
          auditPrefix: 'Admin lote',
        });
        if (outcome.ok) {
          processed.push(id);
        } else {
          failed.push({ jobId: id, error: outcome.error });
        }
      }
      if (processed.length === 0 && failed.length > 0) {
        return NextResponse.json({ error: failed[0].error, failed }, { status: 404 });
      }
      return NextResponse.json({
        success: true,
        action,
        processed,
        failed,
        message: `${processed.length} ofertas ${action === 'approve' ? 'aprobadas' : 'rechazadas'}.`,
      });
    } finally {
      client.release();
    }
  } catch (error) {
    console.error('Error en /api/admin/jobs:', error);
    return NextResponse.json({ error: 'Error interno al moderar la oferta' }, { status: 500 });
  }
}
