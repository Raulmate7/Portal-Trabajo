import pool from '@/lib/db';
import { cacheGetJson, cacheSetJson } from '@/lib/redis';
import {
  BASE_URL,
  buildUrlSetXml,
  SitemapUrlEntry,
  STRUCTURAL_FALLBACK_DATE,
  xmlResponse,
} from '@/lib/sitemaps';
import { KNOWN_SECTOR_SLUGS } from '@/lib/sectorParser';

export const revalidate = 3600;
const SITEMAP_CACHE_KEY = 'sitemap:v1:international';

export async function GET() {
  const cached = await cacheGetJson<{ xml: string }>(SITEMAP_CACHE_KEY).catch(() => null);
  if (cached?.xml) {
    return xmlResponse(cached.xml, 3600);
  }

  const sectorDates = new Map<string, Date>();
  let maxDate: Date = STRUCTURAL_FALLBACK_DATE;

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
      let d = STRUCTURAL_FALLBACK_DATE;
      if (row.updated_at) {
        const parsed = new Date(row.updated_at);
        if (!Number.isNaN(parsed.getTime())) {
          d = parsed;
          if (d > maxDate) maxDate = d;
        }
      }
      const prev = sectorDates.get(s);
      if (!prev || d > prev) {
        sectorDates.set(s, d);
      }
    }
  } catch {
    for (const base of ['react', 'python', 'node', 'java', 'typescript', 'aws', 'docker', 'kubernetes', 'backend', 'frontend', 'fullstack']) {
      sectorDates.set(base, STRUCTURAL_FALLBACK_DATE);
    }
  } finally {
    client.release();
  }

  const entries: SitemapUrlEntry[] = [
    {
      url: `${BASE_URL}/en`,
      lastModified: maxDate,
      changeFrequency: 'hourly',
      priority: 0.9,
      alternates: {
        'es-ES': BASE_URL,
        en: `${BASE_URL}/en`,
        'x-default': BASE_URL,
      },
    },
    {
      url: `${BASE_URL}/en/trabajo-remoto`,
      lastModified: maxDate,
      changeFrequency: 'hourly',
      priority: 0.85,
      alternates: {
        'es-ES': `${BASE_URL}/trabajo-remoto`,
        en: `${BASE_URL}/en/trabajo-remoto`,
        'x-default': `${BASE_URL}/trabajo-remoto`,
      },
    },
    ...Array.from(sectorDates.entries()).map(([slug, lastMod]) => {
      const esUrl = `${BASE_URL}/trabajos/${slug}`;
      const enUrl = `${BASE_URL}/en/trabajos/${slug}`;
      return {
        url: enUrl,
        lastModified: lastMod,
        changeFrequency: 'daily' as const,
        priority: 0.75,
        alternates: {
          'es-ES': esUrl,
          en: enUrl,
          'x-default': esUrl,
        },
      };
    }),
  ];

  const xml = buildUrlSetXml(entries);
  await cacheSetJson(SITEMAP_CACHE_KEY, { xml }, 3600).catch(() => {});
  return xmlResponse(xml, 3600);
}
