import pool from './db';
import { NON_SALARY_PLACEHOLDERS } from './salary';
import { ACTIVE_MODERATED_JOB_SQL } from './jobFiltersSql';
import { cacheGetJson, cacheSetJson } from './redis';

export const RDL_EFFECTIVE_DATE = '2026-11-19';

const COLLECTIVE_AGREEMENT_RE =
  /\b(convenio\s+colectivo|convenio\s+(?:de\s+)?(?:consultor[ií]a|tic|oficinas\s+y\s+despachos|metal|siderometal[uú]rgico|telecomunicaciones|banca|ingenier[ií]a|comercio|artes\s+gr[aá]ficas|seguros|audiovisual)|convenio\s+propio|seg[uú]n\s+convenio|por\s+encima\s+de\s+convenio|xviii\s+convenio|xix\s+convenio|xx\s+convenio|estatuto\s+de\s+los\s+trabajadores)\b/i;

const NON_SPAIN_SOURCE_SET = new Set(['remotive', 'remoteok', 'himalayas', 'workingnomads', 'wwr', 'pythonorg']);

export interface RdlCategoryRow {
  category: string;
  total: number;
  withSalary: number;
  salaryPct: number;
  withAgreement: number;
  agreementPct: number;
}

export interface RdlPeriodRow {
  period: string;
  total: number;
  withSalary: number;
  salaryPct: number;
  withAgreement: number;
  agreementPct: number;
}

export interface RdlObservatoryStats {
  updatedAt: string;
  totalJobs: number;
  withSalaryCount: number;
  salaryPct: number;
  withAgreementCount: number;
  agreementPct: number;
  bothCount: number;
  bothPct: number;
  byCategory: RdlCategoryRow[];
  byPeriod: RdlPeriodRow[];
  dbAvailable: boolean;
}

export function rowHasInitialSalary(row: {
  salary?: string | null;
  salary_min?: number | string | null;
  salary_max?: number | string | null;
}): boolean {
  const sMin = Number(row.salary_min);
  const sMax = Number(row.salary_max);
  if ((Number.isFinite(sMin) && sMin > 0) || (Number.isFinite(sMax) && sMax > 0)) {
    return true;
  }
  const raw = String(row.salary || '').trim().toLowerCase();
  if (!raw || NON_SALARY_PLACEHOLDERS.has(raw)) return false;
  return /\d/.test(raw);
}

export function rowHasCollectiveAgreement(row: { description_snippet?: string | null }): boolean {
  return COLLECTIVE_AGREEMENT_RE.test(String(row.description_snippet || ''));
}

export function isSpainScopedRow(row: { source_key?: string | null; location?: string | null }): boolean {
  const src = String(row.source_key || '').trim().toLowerCase();
  const loc = String(row.location || '').toLowerCase();
  if (NON_SPAIN_SOURCE_SET.has(src)) {
    return /\b(españa|espana|spain|madrid|barcelona|valencia|sevilla|málaga|malaga|bilbao|zaragoza)\b/.test(loc);
  }
  return true;
}

export async function getRdlObservatoryStats(): Promise<RdlObservatoryStats> {
  const cacheKey = 'observatorio:rdl_39_2026:v1';
  const cached = await cacheGetJson<RdlObservatoryStats>(cacheKey).catch(() => null);
  if (cached && cached.dbAvailable) return cached;

  const empty: RdlObservatoryStats = {
    updatedAt: new Date().toISOString(),
    totalJobs: 0,
    withSalaryCount: 0,
    salaryPct: 0,
    withAgreementCount: 0,
    agreementPct: 0,
    bothCount: 0,
    bothPct: 0,
    byCategory: [],
    byPeriod: [],
    dbAvailable: false,
  };

  let client;
  try {
    client = await pool.connect();
    const res = await client.query(
      `SELECT category, salary, salary_min, salary_max, description_snippet, created_at, location, source_key
       FROM jobs
       WHERE ${ACTIVE_MODERATED_JOB_SQL}
         AND created_at >= '2026-10-01 00:00:00'
       ORDER BY created_at DESC
       LIMIT 10000`
    );
    const rows = (res.rows || []).filter(isSpainScopedRow);

    let withSalaryCount = 0;
    let withAgreementCount = 0;
    let bothCount = 0;

    const catMap = new Map<string, { total: number; withSalary: number; withAgreement: number }>();
    const periodMap = new Map<string, { total: number; withSalary: number; withAgreement: number }>();

    for (const r of rows) {
      const hasSal = rowHasInitialSalary(r);
      const hasAgr = rowHasCollectiveAgreement(r);
      if (hasSal) withSalaryCount++;
      if (hasAgr) withAgreementCount++;
      if (hasSal && hasAgr) bothCount++;

      const cat = String(r.category || 'Otros').trim() || 'Otros';
      const cEntry = catMap.get(cat) || { total: 0, withSalary: 0, withAgreement: 0 };
      cEntry.total++;
      if (hasSal) cEntry.withSalary++;
      if (hasAgr) cEntry.withAgreement++;
      catMap.set(cat, cEntry);

      let period = 'Sin fecha';
      if (r.created_at) {
        const d = new Date(r.created_at);
        if (!Number.isNaN(d.getTime())) {
          period = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
        }
      }
      const pEntry = periodMap.get(period) || { total: 0, withSalary: 0, withAgreement: 0 };
      pEntry.total++;
      if (hasSal) pEntry.withSalary++;
      if (hasAgr) pEntry.withAgreement++;
      periodMap.set(period, pEntry);
    }

    const total = rows.length;
    const pct = (num: number, den: number) => (den > 0 ? Number(((num / den) * 100).toFixed(1)) : 0);

    const byCategory: RdlCategoryRow[] = Array.from(catMap.entries())
      .map(([category, v]) => ({
        category,
        total: v.total,
        withSalary: v.withSalary,
        salaryPct: pct(v.withSalary, v.total),
        withAgreement: v.withAgreement,
        agreementPct: pct(v.withAgreement, v.total),
      }))
      .sort((a, b) => b.total - a.total);

    const byPeriod: RdlPeriodRow[] = Array.from(periodMap.entries())
      .filter(([p]) => p !== 'Sin fecha')
      .map(([period, v]) => ({
        period,
        total: v.total,
        withSalary: v.withSalary,
        salaryPct: pct(v.withSalary, v.total),
        withAgreement: v.withAgreement,
        agreementPct: pct(v.withAgreement, v.total),
      }))
      .sort((a, b) => a.period.localeCompare(b.period));

    const payload: RdlObservatoryStats = {
      updatedAt: new Date().toISOString(),
      totalJobs: total,
      withSalaryCount,
      salaryPct: pct(withSalaryCount, total),
      withAgreementCount,
      agreementPct: pct(withAgreementCount, total),
      bothCount,
      bothPct: pct(bothCount, total),
      byCategory,
      byPeriod,
      dbAvailable: true,
    };

    await cacheSetJson(cacheKey, payload, 3600).catch(() => {});
    return payload;
  } catch (error) {
    console.error('Error computing RDL observatory stats:', error);
    return empty;
  } finally {
    client?.release();
  }
}

export function formatRdlObservatoryCsv(stats: RdlObservatoryStats): string {
  const esc = (v: string | number) => {
    const s = String(v);
    const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  const lines = [
    ['tipo', 'segmento', 'total_ofertas', 'con_salario', 'pct_salario', 'con_convenio', 'pct_convenio'].join(','),
    [
      esc('resumen'),
      esc('espana_total'),
      stats.totalJobs,
      stats.withSalaryCount,
      stats.salaryPct,
      stats.withAgreementCount,
      stats.agreementPct,
    ].join(','),
    ...stats.byCategory.map((r) =>
      [esc('categoria'), esc(r.category), r.total, r.withSalary, r.salaryPct, r.withAgreement, r.agreementPct].join(',')
    ),
    ...stats.byPeriod.map((r) =>
      [esc('mes'), esc(r.period), r.total, r.withSalary, r.salaryPct, r.withAgreement, r.agreementPct].join(',')
    ),
  ];
  return lines.join('\n') + '\n';
}
