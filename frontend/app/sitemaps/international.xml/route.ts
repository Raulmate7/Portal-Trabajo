import { NextResponse } from 'next/server';
import pool from '@/lib/db';
import { BASE_URL } from '@/lib/constants';
import { STRUCTURAL_FALLBACK_DATE } from '@/lib/sitemaps';
import { ACTIVE_MODERATED_JOB_SQL } from '@/lib/jobFiltersSql';
import { buildSectorJobsWhereClause, KNOWN_SECTOR_SLUGS, parseSectorSlug } from '@/lib/sectorParser';

export const revalidate = 3600;

export async function GET() {
  const sectorSlugs = new Set<string>();
  let lastmodIso = STRUCTURAL_FALLBACK_DATE.toISOString();

  const client = await pool.connect();
  try {
    const res = await client.query(
      `SELECT slug, MAX(updated_at) AS updated_at
       FROM seo_category_metrics
       WHERE route_type = 'jobs_sector' AND city_slug IS NULL AND active_count >= 5
       GROUP BY slug
       ORDER BY MAX(active_count) DESC
       LIMIT 350`
    );
    for (const row of res.rows || []) {
      const s = String(row.slug || '').trim().toLowerCase();
      if (!s || !KNOWN_SECTOR_SLUGS.has(s)) continue;
      const { clauses, params } = buildSectorJobsWhereClause(parseSectorSlug(s), 1);
      const extraWhere = clauses.length > 0 ? ` AND ${clauses.join(' AND ')}` : '';
      const cntRes = await client.query(
        `SELECT COUNT(*) AS cnt FROM jobs WHERE ${ACTIVE_MODERATED_JOB_SQL}${extraWhere}`,
        params
      ).catch(() => ({ rows: [{ cnt: 0 }] }));
      if (Number(cntRes.rows?.[0]?.cnt || 0) >= 5) {
        sectorSlugs.add(s);
      }
      if (row.updated_at) {
        const d = new Date(row.updated_at);
        if (!isNaN(d.getTime())) lastmodIso = d.toISOString();
      }
    }
  } catch {
    for (const base of ['react', 'python', 'node', 'java', 'typescript', 'aws', 'docker', 'kubernetes', 'backend', 'frontend', 'fullstack']) {
      sectorSlugs.add(base);
    }
  } finally {
    client.release();
  }

  const staticRoutes = [
    { url: `${BASE_URL}/en`, priority: '0.9', freq: 'hourly' },
    { url: `${BASE_URL}/en/trabajo-remoto`, priority: '0.85', freq: 'hourly' },
  ];

  const dynamicEntries = Array.from(sectorSlugs).map(
    (slug) => `
  <url>
    <loc>${BASE_URL}/en/trabajos/${slug}</loc>
    <lastmod>${lastmodIso}</lastmod>
    <changefreq>daily</changefreq>
    <priority>0.75</priority>
  </url>`
  );

  const staticEntries = staticRoutes.map(
    (r) => `
  <url>
    <loc>${r.url}</loc>
    <lastmod>${lastmodIso}</lastmod>
    <changefreq>${r.freq}</changefreq>
    <priority>${r.priority}</priority>
  </url>`
  );

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${staticEntries.join('')}${dynamicEntries.join('')}
</urlset>`;

  return new NextResponse(xml, {
    status: 200,
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=3600, s-maxage=3600, stale-while-revalidate=7200',
    },
  });
}
