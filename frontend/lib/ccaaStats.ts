import pool from '@/lib/db';
import { extractAnnualSalaryEur } from '@/lib/salary';
import { execLocalRedisCommands } from '@/lib/rate-limit';
import { TECH_DETAILS, getTechSalaryTitleFilter } from '@/lib/salarios';
import { CCAA_CODES, CcaaStat, isSpainNationalSalaryRow, mapLocationToCcaa } from '@/lib/ccaaPure';
import { resolveTechTaxonomy } from '@/lib/techTaxonomy';

export type { CcaaStat };
export { mapLocationToCcaa };

const ALL_CCAAS = Object.keys(CCAA_CODES).filter((c) => c !== 'Otros');

export async function getJobStatsByCcaa(techSlug?: string | null): Promise<CcaaStat[]> {
  const rawSlug = (techSlug || '').trim().toLowerCase();
  const tax = rawSlug ? resolveTechTaxonomy(rawSlug) : null;
  const canonical = tax?.salariesSlug || tax?.canonicalSlug || rawSlug;
  const validTech = canonical && TECH_DETAILS[canonical] ? canonical : '';
  const cacheKey = `stats:ccaa:v4:${validTech || 'all'}`;
  const redisUrl = process.env.REDIS_URL;

  if (redisUrl) {
    try {
      const [cached] = await execLocalRedisCommands(redisUrl, [['GET', cacheKey]]);
      if (typeof cached === 'string' && cached) {
        return JSON.parse(cached) as CcaaStat[];
      }
    } catch {}
  }

  const client = await pool.connect();
  try {
    const techFilter = validTech
      ? getTechSalaryTitleFilter(validTech, TECH_DETAILS[validTech].label, 1)
      : null;
    const techFilterSql = techFilter ? ` AND ${techFilter.clause}` : '';

    const res = await client.query(
      `
      SELECT location, work_mode, salary, salary_min, salary_max, salary_currency
      FROM jobs
      WHERE is_active = TRUE
        AND (moderation_status IS NULL OR moderation_status NOT IN ('pending_ai','flagged_ai','manual_rejected'))
        ${techFilterSql}
      ORDER BY created_at DESC
      LIMIT 8000
    `,
      techFilter ? techFilter.params : []
    );

    const ccaaData: Record<
      string,
      { count: number; remoteCount: number; salaries: number[]; nationalSalaries: number[] }
    > = {};

    for (const c of ALL_CCAAS) {
      ccaaData[c] = { count: 0, remoteCount: 0, salaries: [], nationalSalaries: [] };
    }
    ccaaData['Otros'] = { count: 0, remoteCount: 0, salaries: [], nationalSalaries: [] };

    for (const row of res.rows || []) {
      const loc = String(row.location || '');
      const ccaa = mapLocationToCcaa(loc);
      const bucket = ccaaData[ccaa] || ccaaData['Otros'];
      bucket.count++;

      const locLower = loc.toLowerCase();
      const wm = String(row.work_mode || '').toLowerCase();
      if (
        wm === 'remote' ||
        ccaa === 'Remoto' ||
        locLower.includes('remoto') ||
        locLower.includes('teletrabajo') ||
        locLower.includes('remote')
      ) {
        bucket.remoteCount++;
      }

      const eur = extractAnnualSalaryEur(row, { minEur: 12000, maxEur: 180000 });
      if (eur !== null) {
        bucket.salaries.push(eur);
        // R3-M05-011: Filtrar filas nacionales España (sin divisas ni hubs extranjeros) para mediana robusta
        if (isSpainNationalSalaryRow(row) && eur >= 15000 && eur <= 140000) {
          bucket.nationalSalaries.push(eur);
        }
      }
    }

    const stats: CcaaStat[] = Object.keys(ccaaData).map((name) => {
      const s = ccaaData[name];
      const avg =
        s.salaries.length > 0
          ? Math.round(s.salaries.reduce((a, b) => a + b, 0) / s.salaries.length)
          : null;
      const medPool = s.nationalSalaries.length > 0 ? s.nationalSalaries : s.salaries;
      const sortedMed = [...medPool].sort((a, b) => a - b);
      const medianSalary =
        sortedMed.length > 0 ? sortedMed[Math.floor(sortedMed.length / 2)] : null;
      const remotePct = s.count > 0 ? Math.round((s.remoteCount / s.count) * 100) : 0;

      return {
        name,
        count: s.count,
        averageSalary: avg,
        medianSalary,
        remotePct,
        code: CCAA_CODES[name] || 'OT',
      };
    });

    stats.sort((a, b) => b.count - a.count);

    if (redisUrl) {
      try {
        await execLocalRedisCommands(redisUrl, [
          ['SET', cacheKey, JSON.stringify(stats), 'EX', '1800'],
        ]);
      } catch {}
    }

    return stats;
  } catch (error) {
    console.error('Error computing CCAA stats:', error);
    throw error;
  } finally {
    client.release();
  }
}
