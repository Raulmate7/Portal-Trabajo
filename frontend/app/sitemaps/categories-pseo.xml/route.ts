import pool from '@/lib/db';
import { cacheGetJson, cacheSetJson } from '@/lib/redis';
import { BASE_URL, buildUrlSetXml, SitemapUrlEntry, STRUCTURAL_FALLBACK_DATE, xmlResponse } from '@/lib/sitemaps';
import { countPseoMatrix, PSEO_ROLES } from '@/lib/pseoMatrix';
import { KNOWN_SECTOR_SLUGS, parseSectorSlug } from '@/lib/sectorParser';

export const revalidate = 3600;
const SITEMAP_CACHE_KEY = 'sitemap:v1:categories-pseo';

export async function GET() {
  const cached = await cacheGetJson<{ xml: string }>(SITEMAP_CACHE_KEY).catch(() => null);
  if (cached?.xml) {
    return xmlResponse(cached.xml, 3600);
  }

  const client = await pool.connect();
  try {
    const [sectorRes, juniorRes, freelanceRes, salaryRes] = await Promise.all([
      client.query(`
        SELECT slug, city_slug, active_count, remote_pct, last_job_created_at
        FROM seo_category_metrics
        WHERE route_type = 'jobs_sector' AND active_count >= 5
        ORDER BY active_count DESC
        LIMIT 7500
      `).catch(() => ({ rows: [] as any[] })),
      client.query(`
        SELECT tech_slug
        FROM seo_category_metrics
        WHERE route_type = 'junior_tech' AND active_count >= 5 AND tech_slug IS NOT NULL
      `).catch(() => ({ rows: [] as any[] })),
      client.query(`
        SELECT tech_slug
        FROM seo_category_metrics
        WHERE route_type = 'freelance_tech' AND active_count >= 5 AND tech_slug IS NOT NULL
      `).catch(() => ({ rows: [] as any[] })),
      client.query(`
        SELECT tech_slug
        FROM seo_category_metrics
        WHERE route_type = 'salary' AND city_slug IS NULL AND seniority_slug IS NULL AND salary_sample_count >= 5 AND tech_slug IS NOT NULL
      `).catch(() => ({ rows: [] as any[] })),
    ]);

    const rawJuniorCandidates = (juniorRes.rows || [])
      .map((r: any) => String(r.tech_slug || '').toLowerCase())
      .filter((s: string) => Boolean(s && PSEO_ROLES[s]));
    const rawFreelanceCandidates = (freelanceRes.rows || [])
      .map((r: any) => String(r.tech_slug || '').toLowerCase())
      .filter((s: string) => Boolean(s && PSEO_ROLES[s]));
    const rows = sectorRes.rows || [];
    const rawRemoteCandidates = rows
      .filter((r: any) => !r.city_slug && Number(r.active_count || 0) >= 5)
      .map((r: any) => String(r.slug || '').toLowerCase().trim())
      .filter((s: string) => Boolean(s && PSEO_ROLES[s]));
    const [juniorCounts, freelanceCounts, remoteCounts] = await Promise.all([
      Promise.all(rawJuniorCandidates.map(async (s: string) => [s, await countPseoMatrix(s, 'junior')] as const)),
      Promise.all(rawFreelanceCandidates.map(async (s: string) => [s, await countPseoMatrix(s, 'freelance')] as const)),
      Promise.all(rawRemoteCandidates.map(async (s: string) => [s, await countPseoMatrix(s, 'remote_companies')] as const)),
    ]);
    const juniorEligible = new Set<string>(juniorCounts.filter(([, cnt]) => cnt >= 5).map(([s]) => s));
    const freelanceEligible = new Set<string>(freelanceCounts.filter(([, cnt]) => cnt >= 5).map(([s]) => s));
    const remoteEligible = new Set<string>(remoteCounts.filter(([, cnt]) => cnt >= 5).map(([s]) => s));
    const salaryEligible = new Set<string>((salaryRes.rows || []).map((r: any) => String(r.tech_slug || '').toLowerCase()));

    const entries: SitemapUrlEntry[] = [];
    const seen = new Set<string>();

    for (const r of rows) {
      const slug = String(r.slug || '').toLowerCase().trim();
      if (!slug) continue;
      const parsed = parseSectorSlug(slug);
      if (!KNOWN_SECTOR_SLUGS.has(parsed.tec)) continue;

      const isBaseTech = !r.city_slug;
      const activeCount = Number(r.active_count || 0);
      if (activeCount < 5) continue;

      const sectorUrl = `${BASE_URL}/trabajos/${slug}`;
      if (!seen.has(sectorUrl)) {
        seen.add(sectorUrl);
        entries.push({
          url: sectorUrl,
          lastModified: r.last_job_created_at || STRUCTURAL_FALLBACK_DATE,
          changeFrequency: 'daily',
          priority: isBaseTech ? 0.85 : 0.8,
          ...(isBaseTech
            ? {
                alternates: {
                  'es-ES': sectorUrl,
                  en: `${BASE_URL}/en/trabajos/${slug}`,
                  'x-default': sectorUrl,
                },
              }
            : {}),
        });
      }

      if (isBaseTech) {
        const empUrl = `${BASE_URL}/trabajos/${slug}/empresas`;
        if (!seen.has(empUrl)) {
          seen.add(empUrl);
          entries.push({
            url: empUrl,
            lastModified: r.last_job_created_at || STRUCTURAL_FALLBACK_DATE,
            changeFrequency: 'weekly',
            priority: 0.74,
          });
        }
      }

      if (isBaseTech && PSEO_ROLES[slug]) {
        if (salaryEligible.has(slug)) {
          const guiaUrl = `${BASE_URL}/cuanto-gana-un-${slug}-en-espana`;
          if (!seen.has(guiaUrl)) {
            seen.add(guiaUrl);
            entries.push({
              url: guiaUrl,
              lastModified: r.last_job_created_at || STRUCTURAL_FALLBACK_DATE,
              changeFrequency: 'weekly',
              priority: 0.78,
            });
          }
        }
        if (juniorEligible.has(slug)) {
          const juniorUrl = `${BASE_URL}/primer-empleo-it/${slug}`;
          if (!seen.has(juniorUrl)) {
            seen.add(juniorUrl);
            entries.push({
              url: juniorUrl,
              lastModified: r.last_job_created_at || STRUCTURAL_FALLBACK_DATE,
              changeFrequency: 'weekly',
              priority: 0.74,
            });
          }
        }
        if (freelanceEligible.has(slug)) {
          const freelanceUrl = `${BASE_URL}/trabajo-freelance-it/${slug}`;
          if (!seen.has(freelanceUrl)) {
            seen.add(freelanceUrl);
            entries.push({
              url: freelanceUrl,
              lastModified: r.last_job_created_at || STRUCTURAL_FALLBACK_DATE,
              changeFrequency: 'weekly',
              priority: 0.74,
            });
          }
        }
        if (remoteEligible.has(slug)) {
          const remUrl = `${BASE_URL}/empresas-remotas/${slug}`;
          if (!seen.has(remUrl)) {
            seen.add(remUrl);
            entries.push({
              url: remUrl,
              lastModified: r.last_job_created_at || STRUCTURAL_FALLBACK_DATE,
              changeFrequency: 'daily',
              priority: 0.75,
            });
          }
        }
      }
    }

    if (entries.length === 0) {
      for (const base of ['informatica-tecnologia', 'backend', 'frontend', 'data', 'cloud', 'mobile', 'react', 'python', 'java', 'node']) {
        entries.push({
          url: `${BASE_URL}/trabajos/${base}`,
          lastModified: STRUCTURAL_FALLBACK_DATE,
          changeFrequency: 'daily' as const,
          priority: 0.85,
          alternates: {
            'es-ES': `${BASE_URL}/trabajos/${base}`,
            en: `${BASE_URL}/en/trabajos/${base}`,
            'x-default': `${BASE_URL}/trabajos/${base}`,
          },
        });
      }
    }

    const xml = buildUrlSetXml(entries);
    await cacheSetJson(SITEMAP_CACHE_KEY, { xml }, 3600).catch(() => {});
    return xmlResponse(xml, 3600);
  } finally {
    client.release();
  }
}
