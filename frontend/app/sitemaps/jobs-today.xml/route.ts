import pool from '@/lib/db';
import { getJobSlug } from '@/lib/slug';
import { normalizeJobEntities } from '@/lib/htmlEntities';
import { BASE_URL, buildUrlSetXml, xmlResponse } from '@/lib/sitemaps';
import { ACTIVE_MODERATED_JOB_SQL } from '@/lib/jobFiltersSql';

export const revalidate = 900; // 15 min

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const shardRaw = Number.parseInt(searchParams.get('shard') || '1', 10);
  const shard = Number.isFinite(shardRaw) && shardRaw >= 1 ? shardRaw : 1;
  const pageSize = 5000;
  const offset = (shard - 1) * pageSize;

  const client = await pool.connect();
  try {
    const res = await client.query(`
      SELECT id, title, title_es, company, location, created_at, updated_at
      FROM jobs
      WHERE ${ACTIVE_MODERATED_JOB_SQL}
        AND COALESCE(updated_at, created_at) >= NOW() - INTERVAL 48 HOUR
      ORDER BY created_at DESC, id DESC
      LIMIT $1 OFFSET $2
    `, [pageSize, offset]);

    const entries = (res.rows || []).map((job: any) => {
      const slug = getJobSlug(normalizeJobEntities(job));
      return {
        url: `${BASE_URL}/job/${slug}`,
        lastModified: job.updated_at || job.created_at,
        changeFrequency: 'hourly' as const,
        priority: 0.9,
      };
    });

    return xmlResponse(buildUrlSetXml(entries), 900);
  } catch (error) {
    console.error('Error generating sitemaps/jobs-today.xml:', error);
    return xmlResponse(buildUrlSetXml([]), 300);
  } finally {
    client.release();
  }
}
