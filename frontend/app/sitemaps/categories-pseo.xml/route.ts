import pool from '@/lib/db';
import { BASE_URL, buildUrlSetXml, SitemapUrlEntry, STRUCTURAL_FALLBACK_DATE, xmlResponse } from '@/lib/sitemaps';
import { countPseoMatrix, PSEO_ROLES } from '@/lib/pseoMatrix';
import { ACTIVE_MODERATED_JOB_SQL } from '@/lib/jobFiltersSql';
import { buildSectorJobsWhereClause, KNOWN_SECTOR_SLUGS, parseSectorSlug } from '@/lib/sectorParser';

export const revalidate = 3600;

export async function GET() {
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

    const juniorEligible = new Set<string>((juniorRes.rows || []).map((r: any) => String(r.tech_slug || '').toLowerCase()));
    const freelanceEligible = new Set<string>((freelanceRes.rows || []).map((r: any) => String(r.tech_slug || '').toLowerCase()));
    const salaryEligible = new Set<string>((salaryRes.rows || []).map((r: any) => String(r.tech_slug || '').toLowerCase()));

    const rows = sectorRes.rows || [];
    const entries: SitemapUrlEntry[] = [];
    const seen = new Set<string>();

    for (const r of rows) {
      const slug = String(r.slug || '').toLowerCase().trim();
      if (!slug) continue;
      const parsed = parseSectorSlug(slug);
      if (!KNOWN_SECTOR_SLUGS.has(parsed.tec)) continue;

      const isBaseTech = !r.city_slug;

      // Alinear umbral de /trabajos/:slug con la consulta exacta que usa trabajos/[sector]/page.tsx
      const { clauses, params } = buildSectorJobsWhereClause(parsed, 1);
      const extraWhere = clauses.length > 0 ? ` AND ${clauses.join(' AND ')}` : '';
      const liveSectorRes = await client.query(
        `SELECT COUNT(*) AS cnt FROM jobs WHERE ${ACTIVE_MODERATED_JOB_SQL}${extraWhere}`,
        params
      ).catch(() => ({ rows: [{ cnt: 0 }] }));
      const liveSectorCount = Number(liveSectorRes.rows?.[0]?.cnt || 0);
      if (liveSectorCount < 5) continue;

      const sectorUrl = `${BASE_URL}/trabajos/${slug}`;
      if (!seen.has(sectorUrl)) {
        seen.add(sectorUrl);
        entries.push({
          url: sectorUrl,
          lastModified: r.last_job_created_at || STRUCTURAL_FALLBACK_DATE,
          changeFrequency: 'daily',
          priority: isBaseTech ? 0.85 : 0.8,
          ...(isBaseTech ? {
            alternates: {
              'es-ES': sectorUrl,
              'en': `${BASE_URL}/en/trabajos/${slug}`,
              'x-default': sectorUrl,
            },
          } : {}),
        });
      }

      if (isBaseTech) {
        const empUrl = `${BASE_URL}/trabajos/${r.slug}/empresas`;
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
        if (juniorEligible.has(slug) && (await countPseoMatrix(slug, 'junior')) >= 5) {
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
        if (freelanceEligible.has(slug) && (await countPseoMatrix(slug, 'freelance')) >= 5) {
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
        if (Math.floor((Number(r.active_count || 0) * Number(r.remote_pct || 0)) / 100) >= 6) {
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

    // Asegurar páginas pilar principales incluso antes de la primera ejecución del agregador
    if (entries.length === 0) {
      for (const base of ['informatica-tecnologia', 'backend', 'frontend', 'data', 'cloud', 'mobile', 'react', 'python', 'java', 'node']) {
        entries.push({
          url: `${BASE_URL}/trabajos/${base}`,
          lastModified: STRUCTURAL_FALLBACK_DATE,
          changeFrequency: 'daily' as const,
          priority: 0.85,
          alternates: {
            'es-ES': `${BASE_URL}/trabajos/${base}`,
            'en': `${BASE_URL}/en/trabajos/${base}`,
            'x-default': `${BASE_URL}/trabajos/${base}`,
          },
        });
      }
    }

    return xmlResponse(buildUrlSetXml(entries), 3600);
  } finally {
    client.release();
  }
}
