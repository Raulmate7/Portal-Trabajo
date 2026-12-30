import pool from '@/lib/db';
import { slugify } from '@/lib/slug';
import { BASE_URL, buildUrlSetXml, xmlResponse } from '@/lib/sitemaps';
import { ACTIVE_MODERATED_JOB_SQL, EXCLUDED_ANONYMOUS_COMPANIES_SQL } from '@/lib/jobFiltersSql';
import { MIN_JOBS_FOR_INDEX_CATEGORY, MIN_JOBS_FOR_INDEX_COMPANY } from '@/lib/seoThresholds';

export const revalidate = 7200;

const CATEGORY_SLUG_MAP: Record<string, string> = {
  'Backend': 'backend',
  'Frontend': 'frontend',
  'Data & AI': 'data-ai',
  'Cloud & DevOps': 'cloud-devops',
  'Mobile': 'mobile',
};

export async function GET() {
  const client = await pool.connect();
  try {
    const res = await client.query(`
      SELECT company, category, COUNT(*) AS cnt, MAX(COALESCE(updated_at, created_at)) AS last_mod
      FROM jobs
      WHERE ${ACTIVE_MODERATED_JOB_SQL}
        AND ${EXCLUDED_ANONYMOUS_COMPANIES_SQL}
      GROUP BY company, category
      ORDER BY cnt DESC, last_mod DESC
      LIMIT 8000
    `);

    const companyMap = new Map<string, { date: Date; totalCount: number }>();
    const companyCatMap = new Map<string, { date: Date; count: number; cSlug: string; catSlug: string }>();

    for (const row of res.rows || []) {
      const cSlug = slugify(row.company);
      if (!cSlug || cSlug.length < 2) continue;
      const modDate = new Date(row.last_mod);
      const cnt = Number(row.cnt || 0);
      const prev = companyMap.get(cSlug);
      if (!prev) {
        companyMap.set(cSlug, { date: modDate, totalCount: cnt });
      } else {
        companyMap.set(cSlug, {
          date: modDate > prev.date ? modDate : prev.date,
          totalCount: prev.totalCount + cnt,
        });
      }
      const catSlug = row.category ? CATEGORY_SLUG_MAP[row.category] : null;
      if (catSlug) {
        const catKey = `${cSlug}/${catSlug}`;
        const prevCat = companyCatMap.get(catKey);
        if (!prevCat) {
          companyCatMap.set(catKey, { date: modDate, count: cnt, cSlug, catSlug });
        } else {
          companyCatMap.set(catKey, {
            date: modDate > prevCat.date ? modDate : prevCat.date,
            count: prevCat.count + cnt,
            cSlug,
            catSlug,
          });
        }
      }
    }

    const entries = Array.from(companyCatMap.values())
      .filter((info) => info.count >= MIN_JOBS_FOR_INDEX_CATEGORY)
      .sort((a, b) => b.count - a.count)
      .map((info) => ({
        url: `${BASE_URL}/empresas/${info.cSlug}/${info.catSlug}`,
        lastModified: info.date,
        changeFrequency: 'weekly' as const,
        priority: 0.55,
      }));

    const companyEntries = Array.from(companyMap.entries())
      .filter(([, info]) => info.totalCount >= MIN_JOBS_FOR_INDEX_COMPANY)
      .sort((a, b) => b[1].totalCount - a[1].totalCount)
      .map(([cSlug, info]) => ({
        url: `${BASE_URL}/empresas/${cSlug}`,
        lastModified: info.date,
        changeFrequency: 'weekly' as const,
        priority: 0.65,
      }));

    return xmlResponse(buildUrlSetXml([...companyEntries, ...entries].slice(0, 10000)), 7200);
  } catch (error) {
    console.error('Error generating sitemaps/companies.xml:', error);
    return xmlResponse(buildUrlSetXml([]), 300);
  } finally {
    client.release();
  }
}
