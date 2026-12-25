import { revalidatePath, revalidateTag } from 'next/cache';
import { requestGoogleIndexing } from './googleIndexing';
import { submitUrlsToIndexNow } from './indexNow';
import { getJobSlug, slugify } from './slug';
import { categoryToSectorSlug } from './sectorParser';
import { BASE_URL } from './constants';
import { cleanupResolvedTelegramMessages } from './telegramAdmin';
import { recordAdminAuditLog } from './adminAuth';
import { getJobSourcePolicy } from './sourcePolicy';

export interface DbTransactionClient {
  query: (sql: string, params?: any[]) => Promise<{ rows: any[]; rowCount?: number }>;
}

export async function moderateAdminJob(params: {
  client: DbTransactionClient;
  jobId: string;
  action: 'approve' | 'reject';
  moderationNote: string;
  allowAnyStatus?: boolean;
  ip: string;
  userAgent?: string | null;
  auditPrefix: string;
}): Promise<{ ok: true; message: string } | { ok: false; status: number; error: string }> {
  const {
    client,
    jobId,
    action,
    moderationNote,
    allowAnyStatus = false,
    ip,
    userAgent,
    auditPrefix,
  } = params;

  await client.query('BEGIN');
  let evIds: number[] = [];
  let jobRow: any = null;

  try {
    const lockWhere = allowAnyStatus
      ? action === 'approve'
        ? `WHERE id = $1`
        : `WHERE id = $1 AND (is_active = FALSE OR moderation_status IN ('pending_ai', 'flagged_ai'))`
      : `WHERE id = $1 AND moderation_status IN ('pending_ai', 'flagged_ai')`;

    const lockRes = await client.query(
      `SELECT id, title, title_es, location, company, category, url_source, source_key, description_snippet, is_active, moderation_status
       FROM jobs
       ${lockWhere}
       LIMIT 1 FOR UPDATE`,
      [jobId]
    );

    if (!lockRes.rows || lockRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return {
        ok: false,
        status: allowAnyStatus ? 404 : 409,
        error: allowAnyStatus
          ? action === 'approve'
            ? 'Oferta no encontrada'
            : 'Oferta pendiente no encontrada'
          : 'La oferta no existe o ya fue moderada.',
      };
    }

    jobRow = lockRes.rows[0];
    const dbTitle = String(jobRow?.title || '');
    const dbCompany = String(jobRow?.company || '');

    if (action === 'approve') {
      await client.query(
        `UPDATE jobs
         SET is_active = TRUE,
             moderation_status = 'manual_approved',
             moderation_notes = $2
         WHERE id = $1`,
        [jobId, moderationNote]
      );

      await client
        .query(
          `UPDATE sponsored_jobs
           SET status = 'aprobado', job_id = COALESCE(job_id, $1)
           WHERE status = 'pendiente'
             AND (job_id = $1 OR (job_id IS NULL AND job_title = $2 AND company_name = $3))`,
          [jobId, dbTitle, dbCompany]
        )
        .catch(() => {});
    } else {
      await client.query(
        `UPDATE jobs
         SET is_active = FALSE,
             moderation_status = 'manual_rejected',
             moderation_notes = $2
         WHERE id = $1`,
        [jobId, moderationNote]
      );

      await client
        .query(
          `UPDATE sponsored_jobs
           SET status = 'rechazado'
           WHERE status = 'pendiente'
             AND (job_id = $1 OR (job_id IS NULL AND job_title = $2 AND company_name = $3))`,
          [jobId, dbTitle, dbCompany]
        )
        .catch(() => {});
    }

    const evIdsRes = await client
      .query(
        `SELECT id FROM agent_events
         WHERE event_type = 'offer_flagged_ai'
           AND JSON_UNQUOTE(JSON_EXTRACT(details_json, '$.job_id')) = $1`,
        [jobId]
      )
      .catch(() => ({ rows: [] as any[] }));

    evIds = (evIdsRes.rows || [])
      .map((r: Record<string, unknown>) => Number(r.id))
      .filter((id) => Number.isFinite(id) && id > 0);

    await client
      .query(
        `UPDATE agent_events
         SET review_status = $1
         WHERE event_type = 'offer_flagged_ai'
           AND JSON_UNQUOTE(JSON_EXTRACT(details_json, '$.job_id')) = $2`,
        [action === 'approve' ? 'approved' : 'rejected', jobId]
      )
      .catch(() => {});

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  }

  // Operaciones post-commit compartidas: Telegram, cachés e indexación SEO
  if (evIds.length > 0) {
    await cleanupResolvedTelegramMessages(client as any, evIds).catch(() => {});
  }

  try {
    revalidateTag('jobs:list');
    revalidateTag('salaries:stats');
    revalidatePath('/');
    revalidatePath('/trabajos/informatica-tecnologia');
    revalidatePath('/sitemap.xml');
    revalidatePath('/sitemaps/jobs-today.xml');
    if (jobRow?.company) {
      revalidatePath(`/empresas/${slugify(jobRow.company)}`);
    }
    if (jobRow?.category) {
      revalidatePath(`/trabajos/${categoryToSectorSlug(jobRow.category)}`);
    }
  } catch {}

  if (action === 'approve' && jobRow && getJobSourcePolicy(jobRow).allowIndexingApi === true) {
    try {
      const jobUrl = `${BASE_URL}/job/${getJobSlug(jobRow)}`;
      const indexNowUrls = [jobUrl];
      if (jobRow.company) indexNowUrls.push(`${BASE_URL}/empresas/${slugify(jobRow.company)}`);
      if (jobRow.category) indexNowUrls.push(`${BASE_URL}/trabajos/${categoryToSectorSlug(jobRow.category)}`);

      const [googleRes] = await Promise.allSettled([
        requestGoogleIndexing(jobUrl, 'URL_UPDATED'),
        submitUrlsToIndexNow(indexNowUrls),
      ]);
      if (googleRes.status === 'fulfilled' && googleRes.value.success) {
        await client
          .query(`UPDATE jobs SET google_indexed_at = NOW() WHERE id = $1`, [jobId])
          .catch(() => {});
      }
    } catch (idxErr) {
      console.warn('⚠️ Error no bloqueante en indexación en tiempo real (admin approve):', idxErr);
    }
  }

  await recordAdminAuditLog({
    eventType: action === 'approve' ? 'job_approved' : 'job_rejected',
    clientIp: ip,
    userAgent: userAgent || null,
    success: true,
    details: `${auditPrefix} ${action} job_id=${jobId}`,
  });

  return {
    ok: true,
    message: action === 'approve' ? 'Oferta aprobada y publicada.' : 'Oferta descartada.',
  };
}
