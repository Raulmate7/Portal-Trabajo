import pool from '@/lib/db';
import { extractAnnualSalaryEur } from '@/lib/salary';
import { execLocalRedisCommands } from '@/lib/rate-limit';
import { TECH_DETAILS, getTechSalaryTitleFilter } from '@/lib/salarios';
import { CCAA_CODES, CcaaStat, classifyCcaaSegment, isSpainNationalSalaryRow, mapLocationToCcaa } from '@/lib/ccaaPure';
import { MIN_SALARIES_FOR_INDEX } from '@/lib/seoThresholds';
import { resolveTechTaxonomy } from '@/lib/techTaxonomy';

export type { CcaaStat };
export { mapLocationToCcaa, classifyCcaaSegment };

const ALL_CCAAS = Object.keys(CCAA_CODES).filter((c) => c !== 'Otros' && c !== 'Remoto');

export async function getJobStatsByCcaa(techSlug?: string | null): Promise<CcaaStat[]> {
  const rawSlug = (techSlug || '').trim().toLowerCase();
  const tax = rawSlug ? resolveTechTaxonomy(rawSlug) : null;
  const canonical = tax?.salariesSlug || tax?.canonicalSlug || rawSlug;
  const validTech = canonical && TECH_DETAILS[canonical] ? canonical : '';
  const cacheKey = `stats:ccaa:v5:${validTech || 'all'}`;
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
      SELECT location, work_mode, salary, salary_min, salary_max, salary_currency, contract_type, source_key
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
      { count: number; remoteCount: number; nationalSalaries: number[]; globalSalaries: number[] }
    > = {};

    for (const c of ALL_CCAAS) {
      ccaaData[c] = { count: 0, remoteCount: 0, nationalSalaries: [], globalSalaries: [] };
    }
    ccaaData['Otros'] = { count: 0, remoteCount: 0, nationalSalaries: [], globalSalaries: [] };

    for (const row of res.rows || []) {
      const loc = String(row.location || '');
      const ccaa = classifyCcaaSegment(row);
      const bucket = ccaaData[ccaa] || ccaaData['Otros'];
      bucket.count++;

      const locLower = loc.toLowerCase();
      const wm = String(row.work_mode || '').toLowerCase();
      if (
        wm === 'remote' ||
        ccaa === 'Remoto (España / UE)' ||
        ccaa === 'Remoto Global' ||
        locLower.includes('remoto') ||
        locLower.includes('teletrabajo') ||
        locLower.includes('remote')
      ) {
        bucket.remoteCount++;
      }

      if (String(row.contract_type || 'full_time').toLowerCase() === 'internship') {
        continue;
      }

      const eur = extractAnnualSalaryEur(row, { minEur: 12000, maxEur: ccaa === 'Remoto Global' ? 300000 : 180000 });
      if (eur !== null) {
        if (ccaa === 'Remoto Global') {
          bucket.globalSalaries.push(eur);
        } else if (isSpainNationalSalaryRow(row) && eur >= 15000 && eur <= 180000) {
          bucket.nationalSalaries.push(eur);
        }
      }
    }

    const stats: CcaaStat[] = Object.keys(ccaaData).map((name) => {
      const s = ccaaData[name];
      const poolSalaries = name === 'Remoto Global' ? s.globalSalaries : s.nationalSalaries;
      const sampleCount = poolSalaries.length;
      const hasEnoughSample = sampleCount >= MIN_SALARIES_FOR_INDEX;
      const avg = hasEnoughSample
        ? Math.round(poolSalaries.reduce((a, b) => a + b, 0) / sampleCount)
        : null;
      const sortedMed = [...poolSalaries].sort((a, b) => a - b);
      const medianSalary = hasEnoughSample
        ? sortedMed[Math.floor(sortedMed.length / 2)]
        : null;
      const remotePct = s.count > 0 ? Math.round((s.remoteCount / s.count) * 100) : 0;

      return {
        name,
        count: s.count,
        averageSalary: avg,
        medianSalary,
        salarySampleCount: sampleCount,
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
