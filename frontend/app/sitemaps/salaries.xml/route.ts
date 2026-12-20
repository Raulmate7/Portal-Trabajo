import pool from '@/lib/db';
import { getTechSalaryTitleFilter, SPAIN_NATIONAL_SALARY_FILTER, TECH_DETAILS } from '@/lib/salarios';
import { computeSalaryStatsSummary } from '@/lib/salary';
import { BASE_URL, buildUrlSetXml, STRUCTURAL_FALLBACK_DATE, xmlResponse } from '@/lib/sitemaps';

export const revalidate = 7200;

export async function GET() {
  const client = await pool.connect();
  try {
    const res = await client.query(`
      SELECT tech_slug, city_slug, seniority_slug, salary_sample_count, last_job_created_at
      FROM seo_category_metrics
      WHERE route_type = 'salary' AND salary_sample_count >= 5
      ORDER BY salary_sample_count DESC
      LIMIT 5000
    `).catch(() => ({ rows: [] as any[] }));

    const entries = [
      {
        url: `${BASE_URL}/salarios`,
        lastModified: STRUCTURAL_FALLBACK_DATE,
        changeFrequency: 'daily' as const,
        priority: 0.9,
      },
      {
        url: `${BASE_URL}/salarios/por-nivel`,
        lastModified: STRUCTURAL_FALLBACK_DATE,
        changeFrequency: 'weekly' as const,
        priority: 0.8,
      },
      {
        url: `${BASE_URL}/salarios/por-empresa`,
        lastModified: STRUCTURAL_FALLBACK_DATE,
        changeFrequency: 'weekly' as const,
        priority: 0.8,
      },
    ];

    const seen = new Set(entries.map((e) => e.url));
    for (const row of res.rows || []) {
      const techSlug = String(row.tech_slug || '').toLowerCase().trim();
      const techInfo = TECH_DETAILS[techSlug];
      if (!techSlug || !techInfo) continue;

      // Verificar umbral real España/EUR activo usando computeSalaryStatsSummary (exacto a salarios/[tecnologia]/page.tsx)
      if (!row.city_slug && !row.seniority_slug) {
        const titleFilter = getTechSalaryTitleFilter(techSlug, techInfo.label, 1);
        const liveRes = await client.query(
          `SELECT salary, salary_min, salary_max, salary_currency
           FROM jobs
           WHERE is_active = TRUE
             AND (moderation_status IS NULL OR moderation_status NOT IN ('pending_ai','flagged_ai','manual_rejected'))
             AND ((salary_min IS NOT NULL AND salary_min > 0) OR (salary IS NOT NULL AND salary != 'Consultar' AND salary != ''))
             AND ${titleFilter.clause}
             ${SPAIN_NATIONAL_SALARY_FILTER}
           LIMIT 500`,
          titleFilter.params
        ).catch(() => ({ rows: [] as any[] }));
        const liveStats = computeSalaryStatsSummary(liveRes.rows || [], { minEur: 15000, maxEur: 180000 });
        const liveCount = Number(liveStats?.count || 0);
        if (liveCount < 5) continue;
      }

      let path = `/salarios/${techSlug}`;
      if (row.city_slug) path += `/${row.city_slug}`;
      if (row.seniority_slug && ['junior', 'mid', 'senior'].includes(row.seniority_slug)) {
        path += `/${row.seniority_slug}`;
      }
      const fullUrl = `${BASE_URL}${path}`;
      if (seen.has(fullUrl)) continue;
      seen.add(fullUrl);
      entries.push({
        url: fullUrl,
        lastModified: row.last_job_created_at || STRUCTURAL_FALLBACK_DATE,
        changeFrequency: 'weekly' as const,
        priority: row.seniority_slug ? 0.75 : 0.8,
      });
    }

    return xmlResponse(buildUrlSetXml(entries), 7200);
  } finally {
    client.release();
  }
}
