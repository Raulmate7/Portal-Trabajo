import { cache } from 'react';
import { unstable_cache } from 'next/cache';
import pool from './db';
import { ACTIVE_MODERATED_JOB_SQL, buildBooleanQueryParts, buildJobFiltersWhere, RELEVANT_IT_SCOPE_SQL, type FilterOptions } from './jobFiltersSql';
import { normalizeJobEntities } from './htmlEntities';
import { TECH_DETAILS } from './salarios';
import { extractAnnualSalaryEur, FX_TO_EUR } from './salary';
import { escapeLikePattern } from './sqlUtils';
import { extractJobTechs, parseSkillsJsonList } from './techExtract';
import type { JobSummary } from '@/types/job';

export { buildJobFiltersWhere, type FilterOptions };

function buildNormalizedSalarySortExpr(useExtendedCols: boolean = true): string {
  const eurFallback = `CASE
    WHEN UPPER(COALESCE(salary_currency, 'EUR')) = 'USD' THEN ROUND(COALESCE(salary_min, salary_max) * ${FX_TO_EUR.USD})
    WHEN UPPER(COALESCE(salary_currency, 'EUR')) = 'GBP' THEN ROUND(COALESCE(salary_min, salary_max) * ${FX_TO_EUR.GBP})
    WHEN UPPER(COALESCE(salary_currency, 'EUR')) = 'CHF' THEN ROUND(COALESCE(salary_min, salary_max) * ${FX_TO_EUR.CHF})
    WHEN UPPER(COALESCE(salary_currency, 'EUR')) = 'CAD' THEN ROUND(COALESCE(salary_min, salary_max) * ${FX_TO_EUR.CAD})
    ELSE COALESCE(salary_min, salary_max)
  END`;
  const baseExpr = useExtendedCols ? `COALESCE(salary_min_eur, ${eurFallback})` : eurFallback;
  return `CASE WHEN (${baseExpr}) BETWEEN 12000 AND 250000 THEN (${baseExpr}) ELSE 0 END DESC, created_at DESC, id DESC`;
}

function buildJobsTail(
  filters: FilterOptions,
  safeLimit: number,
  offset: number,
  paramIndex: number,
  useFulltext: boolean
): { tailSql: string; tailParams: any[] } {
  const trimmedQ = (filters.query || '').trim();
  if (filters.sort === 'salary') {
    const orderBy = buildNormalizedSalarySortExpr(useFulltext);
    return {
      tailSql: ` ORDER BY ${orderBy} LIMIT $${paramIndex} OFFSET $${paramIndex + 1}`,
      tailParams: [safeLimit, offset],
    };
  }
  if (trimmedQ && useFulltext) {
    const parts = buildBooleanQueryParts(trimmedQ);
    if (parts.fulltext) {
      const exactLike = `%${escapeLikePattern(trimmedQ.toLowerCase())}%`;
      const skillToken = trimmedQ.toLowerCase().split(/\s+/)[0] || '';
      const scoreOrder = `((CASE WHEN LOWER(COALESCE(title_es, title)) LIKE $${paramIndex} ESCAPE '\\\\' THEN 8 ELSE 0 END)
        + (MATCH(title, title_es, company, description_snippet, description_snippet_es) AGAINST ($${paramIndex + 1} IN BOOLEAN MODE) * 2)
        + (CASE WHEN JSON_CONTAINS(COALESCE(skills_json, JSON_ARRAY()), JSON_QUOTE($${paramIndex + 2})) THEN 3 ELSE 0 END)
        + (CASE WHEN created_at >= NOW() - INTERVAL 7 DAY THEN 1.5 ELSE 0 END)) DESC, created_at DESC, id DESC`;
      return {
        tailSql: ` ORDER BY ${scoreOrder} LIMIT $${paramIndex + 3} OFFSET $${paramIndex + 4}`,
        tailParams: [exactLike, parts.fulltext, skillToken, safeLimit, offset],
      };
    }
  }
  if (filters.beforeCreatedAt && !trimmedQ) {
    if (filters.beforeId) {
      return {
        tailSql: ` AND (created_at < $${paramIndex} OR (created_at = $${paramIndex} AND id < $${paramIndex + 1})) ORDER BY created_at DESC, id DESC LIMIT $${paramIndex + 2}`,
        tailParams: [filters.beforeCreatedAt, filters.beforeId, safeLimit],
      };
    }
    return {
      tailSql: ` AND created_at < $${paramIndex} ORDER BY created_at DESC, id DESC LIMIT $${paramIndex + 1}`,
      tailParams: [filters.beforeCreatedAt, safeLimit],
    };
  }
  return {
    tailSql: ` ORDER BY created_at DESC, id DESC LIMIT $${paramIndex} OFFSET $${paramIndex + 1}`,
    tailParams: [safeLimit, offset],
  };
}

const RECOVERABLE_SCHEMA_ERRNOS = new Set([1054, 1191]);
const RECOVERABLE_SCHEMA_CODES = new Set(['ER_BAD_FIELD_ERROR', 'ER_FT_MATCHING_KEY_NOT_FOUND']);

async function queryJobsWithFilterFallback(
  baseSelect: string,
  filters: FilterOptions,
  tailBuilder: (startIdx: number, useFulltext?: boolean) => { tailSql: string; tailParams: any[] }
) {
  const client = await pool.connect();
  try {
    const attempt = async (useFulltext: boolean) => {
      const { whereSql, params, nextIndex } = buildJobFiltersWhere(filters, 1, useFulltext);
      const { tailSql, tailParams } = tailBuilder(nextIndex, useFulltext);
      const sqlQuery = `${baseSelect}${whereSql}${tailSql}`;
      const result = await client.query(sqlQuery, [...params, ...tailParams]);
      return result.rows;
    };

    try {
      return await attempt(true);
    } catch (err: any) {
      const errno = Number(err?.errno);
      const code = typeof err?.code === 'string' ? err.code : '';
      const isRecoverableSchemaMismatch =
        RECOVERABLE_SCHEMA_ERRNOS.has(errno) || RECOVERABLE_SCHEMA_CODES.has(code);
      if (!isRecoverableSchemaMismatch) {
        console.error('Error SQL no recuperable en jobs query:', code || errno || 'unknown');
        return [];
      }
      // Fallback seguro si el entorno aún no tiene FULLTEXT INDEX o columnas work_mode / seniority_level / salary_min_eur migradas
      const { whereSql, params, nextIndex } = buildJobFiltersWhere(
        { ...filters, modality: undefined },
        1,
        false,
        false,
        false
      );
      const fallbackModalityMap: Record<string, string> = {
        remoto: ` AND (LOWER(location) LIKE '%remoto%' OR LOWER(location) LIKE '%remote%' OR LOWER(location) LIKE '%teletrabajo%')`,
        hibrido: ` AND (LOWER(location) LIKE '%hibrido%' OR LOWER(location) LIKE '%híbrido%' OR LOWER(location) LIKE '%hybrid%')`,
        presencial: ` AND (LOWER(location) NOT LIKE '%remoto%' AND LOWER(location) NOT LIKE '%remote%' AND LOWER(location) NOT LIKE '%teletrabajo%' AND LOWER(location) NOT LIKE '%hibrido%' AND LOWER(location) NOT LIKE '%híbrido%' AND LOWER(location) NOT LIKE '%hybrid%')`,
      };
      const safeWhere = whereSql + (filters.modality ? fallbackModalityMap[filters.modality] || '' : '');
      const { tailSql, tailParams } = tailBuilder(nextIndex, false);
      const fallbackSql = `${baseSelect}${safeWhere}${tailSql}`;
      const result = await client.query(fallbackSql, [...params, ...tailParams]);
      return result.rows;
    }
  } catch (error) {
    console.error("Error BD in jobs query:", error);
    return [];
  } finally {
    client.release();
  }
}

const getJobsSharedUnfiltered = unstable_cache(
  async (serializedFilters: string, safePage: number, safeLimit: number): Promise<JobSummary[]> => {
    const filters: FilterOptions = JSON.parse(serializedFilters);
    const offset = (safePage - 1) * safeLimit;
    const baseSelect = "SELECT id, title, title_es, company, location, salary, salary_min, salary_max, salary_currency, created_at, url_source, description_snippet, description_snippet_es, work_mode, skills_json, seniority_level, category, is_featured FROM jobs WHERE (is_featured = FALSE OR is_featured IS NULL) AND is_active = TRUE";

    const rows = await queryJobsWithFilterFallback(baseSelect, filters, (paramIndex, useFt) =>
      buildJobsTail(filters, safeLimit, offset, paramIndex, useFt !== false)
    );

    // BUG-006: nunca devolver ofertas ficticias; 0 resultados reales = lista vacia
    return (rows || []).map((r: JobSummary) => normalizeJobEntities(r));
  },
  ['jobs-feed-unfiltered-v1'],
  { revalidate: 180, tags: ['jobs-feed', 'jobs:list'] }
);

const getJobsSharedFiltered = unstable_cache(
  async (serializedFilters: string, safePage: number, safeLimit: number): Promise<JobSummary[]> => {
    const filters: FilterOptions = JSON.parse(serializedFilters);
    const offset = (safePage - 1) * safeLimit;
    const baseSelect = "SELECT id, title, title_es, company, location, salary, salary_min, salary_max, salary_currency, created_at, url_source, description_snippet, description_snippet_es, work_mode, skills_json, seniority_level, category, is_featured FROM jobs WHERE (is_featured = FALSE OR is_featured IS NULL) AND is_active = TRUE";

    const rows = await queryJobsWithFilterFallback(baseSelect, filters, (paramIndex, useFt) =>
      buildJobsTail(filters, safeLimit, offset, paramIndex, useFt !== false)
    );

    return (rows || []).map((r: JobSummary) => normalizeJobEntities(r));
  },
  ['jobs-feed-filtered-v1'],
  { revalidate: 120, tags: ['jobs-feed', 'jobs:list'] }
);

function hasActiveJobFilters(f: FilterOptions): boolean {
  return Boolean(
    f.query?.trim() ||
    f.location?.trim() ||
    f.minSalary ||
    f.withSalary ||
    f.modality ||
    f.dateRange ||
    f.experience ||
    f.beforeCreatedAt ||
    (f.sort && f.sort !== 'recent')
  );
}

const getJobsCached = cache(async (serializedFilters: string, safePage: number, safeLimit: number): Promise<JobSummary[]> => {
  const filters: FilterOptions = JSON.parse(serializedFilters);
  if (!hasActiveJobFilters(filters) && safePage === 1) {
    return getJobsSharedUnfiltered(serializedFilters, safePage, safeLimit);
  }
  return getJobsSharedFiltered(serializedFilters, safePage, safeLimit);
});

export async function getJobs(filters: FilterOptions, page: number = 1, limit: number = 20): Promise<JobSummary[]> {
  // SEC-029 & FUNC-040: Limitar OFFSET máximo a 50 páginas (1000 filas) y soportar paginación keyset por cursor
  const safePage = Math.max(1, Math.min(50, isNaN(page) ? 1 : page));
  const safeLimit = Math.max(1, Math.min(100, isNaN(limit) ? 20 : limit));
  return getJobsCached(JSON.stringify(filters || {}), safePage, safeLimit);
}

const getFilteredJobsCountShared = unstable_cache(
  async (serializedFilters: string): Promise<number> => {
    const filters: FilterOptions = JSON.parse(serializedFilters);
    const baseSelect =
      'SELECT COUNT(*) AS count FROM jobs WHERE (is_featured = FALSE OR is_featured IS NULL) AND is_active = TRUE';
    const rows = await queryJobsWithFilterFallback(baseSelect, filters, () => ({
      tailSql: '',
      tailParams: [],
    }));
    const count = parseInt(String(rows?.[0]?.count ?? '0'), 10);
    return isNaN(count) ? 0 : count;
  },
  ['jobs-filtered-count-v1'],
  { revalidate: 120, tags: ['jobs-feed', 'jobs:list'] }
);

const getFilteredJobsCountCached = cache(async (serializedFilters: string): Promise<number> => {
  return getFilteredJobsCountShared(serializedFilters);
});

export async function getFilteredJobsCount(filters: FilterOptions): Promise<number> {
  return getFilteredJobsCountCached(JSON.stringify(filters || {}));
}

const getFeaturedJobsShared = unstable_cache(
  async (serializedFilters: string, safeLimit: number): Promise<JobSummary[]> => {
    const filters: FilterOptions = JSON.parse(serializedFilters);
    const baseSelect = "SELECT id, title, title_es, company, location, salary, salary_min, salary_max, salary_currency, created_at, url_source, description_snippet, description_snippet_es, work_mode, skills_json, seniority_level, category, is_featured FROM jobs WHERE is_featured = TRUE AND is_active = TRUE";

    const rows = await queryJobsWithFilterFallback(baseSelect, filters, (paramIndex) => ({
      tailSql: ` ORDER BY created_at DESC LIMIT $${paramIndex}`,
      tailParams: [safeLimit],
    }));

    return (rows || []).map((r: JobSummary) => normalizeJobEntities(r));
  },
  ['jobs-featured-v1'],
  { revalidate: 180, tags: ['jobs-feed', 'jobs:list'] }
);

const getFeaturedJobsCached = cache(async (serializedFilters: string, safeLimit: number): Promise<JobSummary[]> => {
  return getFeaturedJobsShared(serializedFilters, safeLimit);
});

export async function getFeaturedJobs(filters: FilterOptions, limit: number = 3): Promise<JobSummary[]> {
  const safeLimit = Math.max(1, Math.min(20, isNaN(limit) ? 3 : limit));
  return getFeaturedJobsCached(JSON.stringify(filters || {}), safeLimit);
}

const getCachedTotalActiveJobsCount = unstable_cache(
  async () => {
    const client = await pool.connect();
    try {
      const result = await client.query(
        `SELECT COUNT(*) AS count FROM jobs WHERE ${ACTIVE_MODERATED_JOB_SQL} AND ${RELEVANT_IT_SCOPE_SQL}`
      );
      const count = parseInt(String(result.rows[0]?.count ?? '0'), 10);
      return Number.isNaN(count) ? 0 : count;
    } catch (error) {
      console.error("Error counting jobs:", error);
      return 0;
    } finally {
      client.release();
    }
  },
  ['jobs-active-count'],
  { revalidate: 180, tags: ['jobs-count'] }
);

export async function getJobsCount(filters?: FilterOptions) {
  if (
    !filters ||
    (!filters.query &&
      !filters.location &&
      !filters.minSalary &&
      !filters.withSalary &&
      !filters.modality &&
      !filters.dateRange &&
      !filters.experience)
  ) {
    return getCachedTotalActiveJobsCount();
  }
  // R3-M01-008: unificar con getFilteredJobsCount (excluye destacadas para paridad con el listado paginado)
  return getFilteredJobsCount(filters);
}

const getCachedJobOfTheDay = unstable_cache(
  async () => {
    const client = await pool.connect();
    try {
      const res = await client.query(`
        SELECT * FROM jobs
        WHERE ${ACTIVE_MODERATED_JOB_SQL}
          AND ${RELEVANT_IT_SCOPE_SQL}
          AND COALESCE(salary_min_eur, CASE WHEN UPPER(COALESCE(salary_currency, 'EUR')) = 'USD' THEN ROUND(salary_min * 0.92) WHEN UPPER(COALESCE(salary_currency, 'EUR')) = 'GBP' THEN ROUND(salary_min * 1.17) ELSE salary_min END, 0) >= 35000
          AND created_at >= DATE_SUB(NOW(), INTERVAL 72 HOUR)
        ORDER BY is_featured DESC, (COALESCE(salary_min_eur, salary_min, 0) >= 40000) DESC, created_at DESC
        LIMIT 10
      `);
      if (res.rows.length > 0) {
        const now = new Date();
        const startOfYear = new Date(Date.UTC(now.getUTCFullYear(), 0, 0));
        const dayOfYear = Math.floor((now.getTime() - startOfYear.getTime()) / (1000 * 60 * 60 * 24));
        return normalizeJobEntities(res.rows[dayOfYear % res.rows.length]);
      }

      // Fallback a cualquier oferta activa moderada en ámbito España/UE
      const fallbackRes = await client.query(`
        SELECT * FROM jobs
        WHERE ${ACTIVE_MODERATED_JOB_SQL}
          AND ${RELEVANT_IT_SCOPE_SQL}
        ORDER BY created_at DESC
        LIMIT 1
      `);
      if (fallbackRes.rows.length > 0) return normalizeJobEntities(fallbackRes.rows[0]);
      return null;
    } catch (error) {
      console.error("Error fetching job of the day:", error);
      return null;
    } finally {
      client.release();
    }
  },
  ['job-of-the-day'],
  { revalidate: 3600, tags: ['jobs-daily'] }
);

export async function getJobOfTheDay() {
  return getCachedJobOfTheDay();
}

const getCachedTrendingTech = unstable_cache(
  async () => {
    const client = await pool.connect();
    try {
      // Calcular ofertas por categoría o tecnología en los últimos 7 días
      const res = await client.query(`
        SELECT category, COUNT(*) as count
        FROM jobs
        WHERE is_active = TRUE
          AND COALESCE(moderation_status, 'auto_scraper') NOT IN ('pending_ai', 'flagged_ai', 'manual_rejected')
          AND created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY)
          AND category IS NOT NULL
          AND category != 'Otros'
        GROUP BY category
        ORDER BY count DESC
        LIMIT 3
      `);

      // Si no hay suficientes ofertas en los últimos 7 días, hacemos consulta global
      if (res.rows.length < 3) {
        const globalRes = await client.query(`
          SELECT category, COUNT(*) as count
          FROM jobs
          WHERE is_active = TRUE
            AND COALESCE(moderation_status, 'auto_scraper') NOT IN ('pending_ai', 'flagged_ai', 'manual_rejected')
            AND category IS NOT NULL
            AND category != 'Otros'
          GROUP BY category
          ORDER BY count DESC
          LIMIT 3
        `);
        return globalRes.rows;
      }

      return res.rows;
    } catch (error) {
      console.error("Error fetching trending tech:", error);
      return [];
    } finally {
      client.release();
    }
  },
  ['trending-tech'],
  { revalidate: 600, tags: ['jobs-trending'] }
);

export async function getTrendingTech() {
  return getCachedTrendingTech();
}

export async function getJobsByIds(ids: string[]): Promise<any[]> {
  const cleanIds = Array.from(new Set(ids.map((id) => String(id).trim()).filter(Boolean))).slice(0, 50);
  if (cleanIds.length === 0) return [];
  const client = await pool.connect();
  try {
    const placeholders = cleanIds.map((_, i) => `$${i + 1}`).join(',');
    const res = await client.query(
      `SELECT id, title, title_es, company, location, salary, salary_min, salary_max, salary_currency,
              description_snippet, description_snippet_es, work_mode, skills_json, seniority_level, category, created_at, is_active
       FROM jobs
       WHERE id IN (${placeholders})
         AND COALESCE(moderation_status, 'auto_scraper') NOT IN ('pending_ai', 'flagged_ai', 'manual_rejected')`,
      cleanIds
    );
    const byId = new Map<string, any>();
    for (const row of res.rows || []) {
      const normalized = normalizeJobEntities(row);
      byId.set(String(normalized.id), normalized);
    }
    return cleanIds.map((id) => byId.get(id)).filter(Boolean);
  } catch (error) {
    console.error('Error fetching jobs by ids:', error);
    return [];
  } finally {
    client.release();
  }
}

export interface StackSalaryBenchmark {
  slug: string;
  label: string;
  p25: number;
  p50: number;
  p75: number;
  sampleCount: number;
  source: 'db' | 'editorial';
}

function computePercentile(sortedValues: number[], percentile: number): number {
  if (sortedValues.length === 0) return 0;
  const idx = (sortedValues.length - 1) * percentile;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return Math.round(sortedValues[lo]);
  const frac = idx - lo;
  return Math.round(sortedValues[lo] + (sortedValues[hi] - sortedValues[lo]) * frac);
}

const getCachedRawStackBenchmarks = unstable_cache(
  async (): Promise<Record<string, { p25: number; p50: number; p75: number; sampleCount: number }>> => {
    const client = await pool.connect();
    try {
      const res = await client.query(`
        SELECT title, title_es, skills_json, category, salary_min, salary_max, salary_currency, salary
        FROM jobs
        WHERE ${ACTIVE_MODERATED_JOB_SQL}
          AND ${RELEVANT_IT_SCOPE_SQL}
          AND created_at >= NOW() - INTERVAL 90 DAY
          AND (salary_min IS NOT NULL OR salary_max IS NOT NULL OR salary IS NOT NULL)
        ORDER BY created_at DESC
        LIMIT 2500
      `);

      const buckets = new Map<string, number[]>();
      for (const row of res.rows || []) {
        const eur = extractAnnualSalaryEur(row, { minEur: 15000, maxEur: 180000 });
        if (!eur) continue;

        const slugsForRow = new Set<string>();
        for (const t of extractJobTechs(row)) {
          slugsForRow.add(t.query);
        }
        for (const rawSkill of parseSkillsJsonList(row.skills_json)) {
          const normalized = rawSkill === 'nodejs' ? 'node' : rawSkill === 'golang' ? 'go' : rawSkill;
          if (TECH_DETAILS[normalized]) {
            slugsForRow.add(normalized);
          }
        }
        const cat = String(row.category || '').trim().toLowerCase();
        if (cat && TECH_DETAILS[cat]) {
          slugsForRow.add(cat);
        }

        for (const slug of slugsForRow) {
          const list = buckets.get(slug);
          if (list) {
            list.push(eur);
          } else {
            buckets.set(slug, [eur]);
          }
        }
      }

      const summary: Record<string, { p25: number; p50: number; p75: number; sampleCount: number }> = {};
      for (const [slug, vals] of buckets.entries()) {
        if (vals.length < 5) continue;
        vals.sort((a, b) => a - b);
        summary[slug] = {
          p25: computePercentile(vals, 0.25),
          p50: computePercentile(vals, 0.5),
          p75: computePercentile(vals, 0.75),
          sampleCount: vals.length,
        };
      }
      return summary;
    } catch (error) {
      console.error('Error computing stack salary benchmarks:', error);
      return {};
    } finally {
      client.release();
    }
  },
  ['stack-salary-benchmarks-90d'],
  { revalidate: 21600, tags: ['salary-benchmarks'] }
);

export async function getCachedStackSalaryBenchmarks(
  slugs: string[] = ['react', 'node', 'python', 'aws', 'go']
): Promise<StackSalaryBenchmark[]> {
  const dbMap = await getCachedRawStackBenchmarks();
  return slugs
    .map((rawSlug) => {
      const slug = String(rawSlug || '').trim().toLowerCase();
      const editorial = TECH_DETAILS[slug];
      const live = dbMap[slug];
      if (!editorial && !live) return null;
      const fallbackMid = editorial?.baseAvg || 42000;
      const useLive = Boolean(live && live.sampleCount >= 5);
      return {
        slug,
        label: editorial?.label || slug.charAt(0).toUpperCase() + slug.slice(1),
        p25: useLive ? live.p25 : Math.round(fallbackMid * 0.72),
        p50: useLive ? live.p50 : fallbackMid,
        p75: useLive ? live.p75 : Math.round(fallbackMid * 1.38),
        sampleCount: live?.sampleCount || 0,
        source: useLive ? 'db' : 'editorial',
      } satisfies StackSalaryBenchmark;
    })
    .filter((item): item is StackSalaryBenchmark => item !== null);
}
