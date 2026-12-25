import { NextResponse } from 'next/server';
import pool from '@/lib/db';
import { BASE_URL } from '@/lib/constants';
import { STRUCTURAL_FALLBACK_DATE } from '@/lib/sitemaps';
import { ACTIVE_MODERATED_JOB_SQL } from '@/lib/jobFiltersSql';

export const revalidate = 1800; // Cache 30 minutos

function toIsoOrFallback(val: unknown, fallback: Date): string {
  if (!val) return fallback.toISOString();
  const d = new Date(val as string | number | Date);
  return !isNaN(d.getTime()) ? d.toISOString() : fallback.toISOString();
}

export async function GET() {
  let totalOlderActive = 0;
  let totalTodayActive = 0;
  const fallbackIso = STRUCTURAL_FALLBACK_DATE.toISOString();
  let latestTodayJobDate = fallbackIso;
  let latestOlderJobDate = fallbackIso;
  let latestJobDate = fallbackIso;
  let latestMetricsDate = fallbackIso;
  let latestEditorialDate = fallbackIso;
  let recentNewsCount = 0;

  const client = await pool.connect();
  try {
    const [olderRes, todayRes, metricsRes, blogRes, recentNewsRes] = await Promise.all([
      client.query(`
        SELECT
          COUNT(*) AS older_count,
          MAX(COALESCE(updated_at, created_at)) AS latest_created
        FROM jobs
        WHERE ${ACTIVE_MODERATED_JOB_SQL}
          AND COALESCE(updated_at, created_at) < NOW() - INTERVAL 48 HOUR
      `),
      client.query(`
        SELECT
          COUNT(*) AS today_count,
          MAX(COALESCE(updated_at, created_at)) AS latest_today
        FROM jobs
        WHERE ${ACTIVE_MODERATED_JOB_SQL}
          AND COALESCE(updated_at, created_at) >= NOW() - INTERVAL 48 HOUR
      `),
      client.query(`
        SELECT MAX(COALESCE(updated_at, last_job_created_at)) AS latest_metric
        FROM seo_category_metrics
      `).catch(() => ({ rows: [] as Array<Record<string, unknown>> })),
      client.query(`
        SELECT MAX(COALESCE(updated_at, date)) AS latest_post
        FROM blog_posts
      `).catch(() => ({ rows: [] as Array<Record<string, unknown>> })),
      client.query(`
        SELECT COUNT(*) AS cnt
        FROM blog_posts bp
        LEFT JOIN blog_tombstones bt ON bt.slug COLLATE utf8mb4_unicode_ci = bp.slug COLLATE utf8mb4_unicode_ci
        WHERE bt.slug IS NULL
          AND (bp.slug LIKE 'tendencias-%' OR bp.post_type = 'news' OR bp.author = 'Sistema de Tendencias IT')
          AND bp.date >= NOW() - INTERVAL 48 HOUR
      `).catch(() => ({ rows: [] as Array<Record<string, unknown>> })),
    ]);

    totalOlderActive = Number(olderRes.rows?.[0]?.older_count || 0);
    totalTodayActive = Number(todayRes.rows?.[0]?.today_count || 0);
    recentNewsCount = Number(recentNewsRes.rows?.[0]?.cnt || 0);

    const todayCandidate = todayRes.rows?.[0]?.latest_today;
    const olderCandidate = olderRes.rows?.[0]?.latest_created;
    const jobDateCandidate = todayCandidate || olderCandidate;
    latestTodayJobDate = toIsoOrFallback(todayCandidate || olderCandidate, STRUCTURAL_FALLBACK_DATE);
    latestOlderJobDate = toIsoOrFallback(olderCandidate, STRUCTURAL_FALLBACK_DATE);
    latestJobDate = toIsoOrFallback(jobDateCandidate, STRUCTURAL_FALLBACK_DATE);
    latestMetricsDate = toIsoOrFallback(metricsRes.rows?.[0]?.latest_metric || jobDateCandidate, STRUCTURAL_FALLBACK_DATE);
    latestEditorialDate = toIsoOrFallback(blogRes.rows?.[0]?.latest_post, STRUCTURAL_FALLBACK_DATE);
  } catch (err) {
    console.error('Error querying sitemap.xml index:', err);
  } finally {
    client.release();
  }

  const todayShardCount = Math.max(1, Math.ceil(totalTodayActive / 5000));
  const jobTodayShards = Array.from({ length: todayShardCount }, (_, i) => {
    const loc = i === 0
      ? `${BASE_URL}/sitemaps/jobs-today.xml`
      : `${BASE_URL}/sitemaps/jobs-today.xml?shard=${i + 1}`;
    return `
  <sitemap>
    <loc>${loc}</loc>
    <lastmod>${latestTodayJobDate}</lastmod>
  </sitemap>`;
  }).join('');

  const olderShardCount = totalOlderActive > 0 ? Math.ceil(totalOlderActive / 10000) : 0;
  const jobActiveShards = Array.from({ length: olderShardCount }, (_, i) => `
  <sitemap>
    <loc>${BASE_URL}/sitemaps/jobs-active/${i + 1}.xml</loc>
    <lastmod>${latestOlderJobDate}</lastmod>
  </sitemap>`).join('');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${jobTodayShards}${jobActiveShards}
  <sitemap>
    <loc>${BASE_URL}/sitemaps/cities.xml</loc>
    <lastmod>${latestMetricsDate}</lastmod>
  </sitemap>
  <sitemap>
    <loc>${BASE_URL}/sitemaps/categories-pseo.xml</loc>
    <lastmod>${latestMetricsDate}</lastmod>
  </sitemap>
  <sitemap>
    <loc>${BASE_URL}/sitemaps/salaries.xml</loc>
    <lastmod>${latestMetricsDate}</lastmod>
  </sitemap>
  <sitemap>
    <loc>${BASE_URL}/sitemaps/companies.xml</loc>
    <lastmod>${latestJobDate}</lastmod>
  </sitemap>
  <sitemap>
    <loc>${BASE_URL}/sitemaps/editorial.xml</loc>
    <lastmod>${latestEditorialDate}</lastmod>
  </sitemap>
  <sitemap>
    <loc>${BASE_URL}/sitemaps/international.xml</loc>
    <lastmod>${latestMetricsDate}</lastmod>
  </sitemap>
  <sitemap>
    <loc>${BASE_URL}/sitemap-images.xml</loc>
    <lastmod>${fallbackIso}</lastmod>
  </sitemap>${recentNewsCount > 0 ? `
  <sitemap>
    <loc>${BASE_URL}/sitemap-news.xml</loc>
    <lastmod>${latestEditorialDate}</lastmod>
  </sitemap>` : ''}
</sitemapindex>`.trim();

  return new NextResponse(xml, {
    status: 200,
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=1800, s-maxage=1800, stale-while-revalidate=3600',
    },
  });
}
