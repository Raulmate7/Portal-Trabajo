import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { revalidatePath, revalidateTag } from 'next/cache';
import pool from '@/lib/db';
import { verifyAdminSessionTokenAsync, recordAdminAuditLog } from '@/lib/adminAuth';
import { adminActionLimiter, getClientIp } from '@/lib/rate-limit';
import { requestGoogleIndexing } from '@/lib/googleIndexing';
import { submitUrlsToIndexNow } from '@/lib/indexNow';
import { getJobSlug, slugify } from '@/lib/slug';
import { BASE_URL } from '@/lib/constants';
import { escapeLikePattern } from '@/lib/sqlUtils';
import { readCookieWithLegacyFallback } from '@/lib/cookieNames';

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

    const countRes = await pool.query(`SELECT COUNT(*) AS count FROM jobs ${whereClause}`, params);
    const total = parseInt(countRes.rows?.[0]?.count || '0', 10);

    const limitIdx = params.length + 1;
    const offsetIdx = params.length + 2;
    const listRes = await pool.query(
      `SELECT id, title, company, location, salary, url_source, description_snippet, created_at
       FROM jobs
       ${whereClause}
       ORDER BY created_at DESC
       LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
      [...params, limit, offset]
    );

    return NextResponse.json({
      jobs: (listRes.rows || []).map((row: any) => ({
        id: String(row.id),
        title: String(row.title || ''),
        company: String(row.company || ''),
        location: row.location ? String(row.location) : null,
        salary: row.salary ? String(row.salary) : null,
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

    const body = await req.json();
    // BUG-003 & SEC-2026-040: jobs.id es un identificador de texto; ignorar title/company del cliente y leer los reales de BD.
    const jobId = typeof body?.jobId === 'string' ? body.jobId.trim() : '';
    const action = body?.action;

    if (!/^[a-zA-Z0-9_-]{1,255}$/.test(jobId) || (action !== 'approve' && action !== 'reject')) {
      return NextResponse.json({ error: 'Parámetros inválidos' }, { status: 400 });
    }

    const existsRes = await pool.query(
      action === 'approve'
        ? `SELECT id, title, company, url_source FROM jobs WHERE id = $1 LIMIT 1`
        : `SELECT id, title, company, url_source FROM jobs WHERE id = $1 AND is_active = FALSE LIMIT 1`,
      [jobId]
    );
    if (!existsRes.rows || existsRes.rows.length === 0) {
      return NextResponse.json(
        { error: action === 'approve' ? 'Oferta no encontrada' : 'Oferta pendiente no encontrada' },
        { status: 404 }
      );
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const lockRes = await client.query(
        action === 'approve'
          ? `SELECT id, title, company, url_source FROM jobs WHERE id = $1 LIMIT 1 FOR UPDATE`
          : `SELECT id, title, company, url_source FROM jobs WHERE id = $1 AND is_active = FALSE LIMIT 1 FOR UPDATE`,
        [jobId]
      );
      if (!lockRes.rows || lockRes.rows.length === 0) {
        await client.query('ROLLBACK');
        return NextResponse.json(
          { error: action === 'approve' ? 'Oferta no encontrada' : 'Oferta pendiente no encontrada' },
          { status: 404 }
        );
      }
      const dbTitle = String(lockRes.rows[0]?.title || '');
      const dbCompany = String(lockRes.rows[0]?.company || '');

      if (action === 'approve') {
        await client.query(
          `UPDATE jobs SET is_active = TRUE, moderation_status = 'manual_approved' WHERE id = $1`,
          [jobId]
        );

        try {
          await client.query(
            `UPDATE sponsored_jobs
             SET status = 'aprobado', job_id = COALESCE(job_id, $1)
             WHERE status = 'pendiente'
               AND (job_id = $1 OR (job_id IS NULL AND job_title = $2 AND company_name = $3))`,
            [jobId, dbTitle, dbCompany]
          );
        } catch {
          if (dbTitle && dbCompany) {
            await client.query(
              `UPDATE sponsored_jobs
               SET status = 'aprobado'
               WHERE job_title = $1 AND company_name = $2 AND status = 'pendiente'`,
              [dbTitle, dbCompany]
            );
          }
        }
      } else {
        await client.query(
          `DELETE FROM jobs WHERE id = $1 AND (is_active = FALSE OR moderation_status IN ('pending_ai', 'flagged_ai'))`,
          [jobId]
        );

        try {
          await client.query(
            `UPDATE sponsored_jobs
             SET status = 'rechazado'
             WHERE status = 'pendiente'
               AND (job_id = $1 OR (job_id IS NULL AND job_title = $2 AND company_name = $3))`,
            [jobId, dbTitle, dbCompany]
          );
        } catch {
          if (dbTitle && dbCompany) {
            await client.query(
              `UPDATE sponsored_jobs
               SET status = 'rechazado'
               WHERE job_title = $1 AND company_name = $2 AND status = 'pendiente'`,
              [dbTitle, dbCompany]
            );
          }
        }
      }

      await client.query('COMMIT');
      try {
        revalidateTag('jobs:list');
        revalidateTag('salaries:stats');
        revalidatePath('/');
      } catch {}

      if (action === 'approve') {
        try {
          const jobRes = await client.query(
            `SELECT id, title, title_es, location, company, category FROM jobs WHERE id = $1 LIMIT 1`,
            [jobId]
          );
          const job = jobRes.rows?.[0];
          if (job) {
            const jobUrl = `${BASE_URL}/job/${getJobSlug(job)}`;
            const indexNowUrls = [jobUrl];
            if (job.company) indexNowUrls.push(`${BASE_URL}/empresas/${slugify(job.company)}`);
            if (job.category) indexNowUrls.push(`${BASE_URL}/empleos/${slugify(job.category)}`);

            const [googleRes] = await Promise.allSettled([
              requestGoogleIndexing(jobUrl, 'URL_UPDATED'),
              submitUrlsToIndexNow(indexNowUrls),
            ]);
            if (googleRes.status === 'fulfilled' && googleRes.value.success) {
              await client.query(`UPDATE jobs SET google_indexed_at = NOW() WHERE id = $1`, [jobId]).catch(() => {});
            }
          }
        } catch (idxErr) {
          console.warn('⚠️ Error no bloqueante en indexación en tiempo real (admin approve):', idxErr);
        }
      }
      await recordAdminAuditLog({
        eventType: action === 'approve' ? 'job_approved' : 'job_rejected',
        clientIp: getClientIp(req),
        userAgent: req.headers.get('user-agent'),
        success: true,
        details: `Admin ${action} sobre job_id=${jobId}`,
      });
      return NextResponse.json({ success: true, action, jobId });
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  } catch (error) {
    console.error('Error en /api/admin/jobs:', error);
    return NextResponse.json({ error: 'Error interno al moderar la oferta' }, { status: 500 });
  }
}
