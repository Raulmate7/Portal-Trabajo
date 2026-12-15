import pool from '@/lib/db';
import { extractAnnualSalaryEur } from '@/lib/salary';
import { execLocalRedisCommands } from '@/lib/rate-limit';
import { SPAIN_NATIONAL_SALARY_FILTER, TECH_DETAILS, getTechSalaryTitleFilter } from '@/lib/salarios';
import { CCAA_CODES, CcaaStat, mapLocationToCcaa } from '@/lib/ccaaPure';

export type { CcaaStat };
export { mapLocationToCcaa };

const ALL_CCAAS = Object.keys(CCAA_CODES).filter((c) => c !== 'Otros');

function pickColorClass(count: number, maxCount: number): string {
  const ratio = maxCount > 0 ? count / maxCount : 0;
  if (ratio >= 0.45) {
    return 'bg-[var(--accent-tint)] border-[var(--border-accent)] text-[var(--accent-primary)]';
  }
  if (ratio >= 0.15) {
    return 'bg-[var(--status-emerald-tint)] border-[var(--status-emerald)]/25 text-[var(--status-emerald)]';
  }
  return 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-primary)]';
}

export async function getJobStatsByCcaa(techSlug?: string | null): Promise<CcaaStat[]> {
  const rawSlug = (techSlug || '').trim().toLowerCase();
  const validTech = rawSlug && TECH_DETAILS[rawSlug] ? rawSlug : '';
  const cacheKey = `stats:ccaa:v2:${validTech || 'all'}`;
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
      ORDER BY id DESC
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
        // También conservamos muestras dentro de banda nacional para mediana robusta
        if (!SPAIN_NATIONAL_SALARY_FILTER || (eur >= 15000 && eur <= 140000)) {
          bucket.nationalSalaries.push(eur);
        }
      }
    }

    const counts = Object.values(ccaaData).map((d) => d.count);
    const maxCount = Math.max(1, ...counts);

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
        colorClass: pickColorClass(s.count, maxCount),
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
    return ALL_CCAAS.map((name) => ({
      name,
      count: 0,
      averageSalary: null,
      medianSalary: null,
      remotePct: 0,
      code: CCAA_CODES[name] || 'OT',
      colorClass: 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-primary)]',
    }));
  } finally {
    client.release();
  }
}
