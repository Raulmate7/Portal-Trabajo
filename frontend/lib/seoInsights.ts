import pool from '@/lib/db';
import { cacheGetJson, cacheSetJson } from '@/lib/redis';

export interface CityHubInsight {
  citySlug: string;
  activeCount: number;
  remotePct: number;
  salaryAvg: number | null;
  salaryMedian: number | null;
}

export async function getCityHubInsights(citySlug: string): Promise<CityHubInsight | null> {
  const cleanCity = citySlug.toLowerCase().trim();
  if (!cleanCity) return null;
  const cacheKey = `seo:city_hub:v1:${cleanCity}`;
  const cached = await cacheGetJson<CityHubInsight>(cacheKey).catch(() => null);
  if (cached) return cached;

  const client = await pool.connect();
  try {
    const res = await client.query(
      `SELECT city_slug, active_count, remote_pct, salary_avg, salary_median
       FROM seo_category_metrics
       WHERE route_type = 'city_hub'
         AND (LOWER(city_slug) = $1 OR LOWER(slug) = $1)
       ORDER BY active_count DESC
       LIMIT 1`,
      [cleanCity]
    );
    const row = res.rows?.[0];
    if (!row) return null;
    const out: CityHubInsight = {
      citySlug: String(row.city_slug || cleanCity).toLowerCase(),
      activeCount: Number(row.active_count || 0),
      remotePct: Number(row.remote_pct || 0),
      salaryAvg: row.salary_avg !== null ? Number(row.salary_avg) : null,
      salaryMedian: row.salary_median !== null ? Number(row.salary_median) : null,
    };
    await cacheSetJson(cacheKey, out, 600).catch(() => {});
    return out;
  } catch {
    return null;
  } finally {
    client.release();
  }
}

export async function getAllCityHubsInsights(): Promise<CityHubInsight[]> {
  const cacheKey = 'seo:city_hubs:all:v1';
  const cached = await cacheGetJson<CityHubInsight[]>(cacheKey).catch(() => null);
  if (cached) return cached;

  const client = await pool.connect();
  try {
    const res = await client.query(
      `SELECT city_slug, active_count, remote_pct, salary_avg, salary_median
       FROM seo_category_metrics
       WHERE route_type = 'city_hub' AND active_count >= 1
       ORDER BY active_count DESC`
    );
    const list: CityHubInsight[] = (res.rows || []).map((r: any) => ({
      citySlug: String(r.city_slug || '').toLowerCase(),
      activeCount: Number(r.active_count || 0),
      remotePct: Number(r.remote_pct || 0),
      salaryAvg: r.salary_avg !== null ? Number(r.salary_avg) : null,
      salaryMedian: r.salary_median !== null ? Number(r.salary_median) : null,
    }));
    await cacheSetJson(cacheKey, list, 600).catch(() => {});
    return list;
  } catch {
    return [];
  } finally {
    client.release();
  }
}

export interface ProgrammaticMarketInsights {
  activeCount: number;
  new72hCount: number;
  historical180dCount: number;
  salarySampleCount: number;
  salaryAvg: number | null;
  salaryMedian: number | null;
  salaryP25: number | null;
  salaryP75: number | null;
  remotePct: number;
  hybridPct: number;
  onsitePct: number;
  topCompanies: Array<{ name: string; slug: string; count: number; avgSalary: number | null }>;
  relatedSkills: Array<{ skill: string; slug: string; pct: number }>;
  lastJobCreatedAt: Date | null;
  isIndexable: boolean;
  includeInSitemap: boolean;
}

export async function getProgrammaticMarketInsights(slug: string): Promise<ProgrammaticMarketInsights | null> {
  const cleanSlug = String(slug || '').toLowerCase().trim();
  if (!cleanSlug) return null;

  const cacheKey = `seo:market_insights:${cleanSlug}:v1`;
  const cached = await cacheGetJson<ProgrammaticMarketInsights>(cacheKey).catch(() => null);
  if (cached) {
    return {
      ...cached,
      lastJobCreatedAt: cached.lastJobCreatedAt ? new Date(cached.lastJobCreatedAt) : null,
    };
  }

  const client = await pool.connect();
  try {
    const res = await client.query(
      `SELECT * FROM seo_category_metrics
       WHERE route_type = 'jobs_sector'
         AND slug = $1
         AND city_slug IS NULL
         AND seniority_slug IS NULL
       LIMIT 1`,
      [cleanSlug]
    );
    const row = res.rows?.[0];
    if (!row) return null;

    const activeCount = Number(row.active_count || 0);
    const historical180dCount = Number(row.historical_180d_count || 0);

    const result: ProgrammaticMarketInsights = {
      activeCount,
      new72hCount: Number(row.new_72h_count || 0),
      historical180dCount,
      salarySampleCount: Number(row.salary_sample_count || 0),
      salaryAvg: row.salary_avg ? Number(row.salary_avg) : null,
      salaryMedian: row.salary_median ? Number(row.salary_median) : null,
      salaryP25: row.salary_p25 ? Number(row.salary_p25) : null,
      salaryP75: row.salary_p75 ? Number(row.salary_p75) : null,
      remotePct: Number(row.remote_pct || 0),
      hybridPct: Number(row.hybrid_pct || 0),
      onsitePct: Number(row.onsite_pct || 0),
      topCompanies: typeof row.top_companies_json === 'string'
        ? JSON.parse(row.top_companies_json)
        : (row.top_companies_json || []),
      relatedSkills: typeof row.related_skills_json === 'string'
        ? JSON.parse(row.related_skills_json)
        : (row.related_skills_json || []),
      lastJobCreatedAt: row.last_job_created_at ? new Date(row.last_job_created_at) : null,
      isIndexable: activeCount >= 5 || (activeCount >= 3 && historical180dCount >= 10),
      includeInSitemap: activeCount >= 5,
    };

    await cacheSetJson(cacheKey, result, 600).catch(() => {});
    return result;
  } catch {
    return null;
  } finally {
    client.release();
  }
}

/**
 * Filtra un listado de slugs de /trabajos/[slug] devolviendo un Set con los que tienen
 * >= 5 ofertas activas en seo_category_metrics. Si la tabla está vacía, devuelve null
 * para que el caller conserve los enlaces por defecto sin romper entornos sin agregador.
 */
export async function getIndexableSectorSlugsSet(slugs: string[]): Promise<Set<string> | null> {
  const cleanSlugs = Array.from(new Set(slugs.map((s) => s.toLowerCase().trim()).filter(Boolean)));
  if (cleanSlugs.length === 0) return new Set();

  const allKey = 'seo:indexable_sectors:v1';
  let allIndexable = await cacheGetJson<string[] | null>(allKey).catch(() => undefined);

  if (allIndexable === undefined) {
    const client = await pool.connect();
    try {
      const res = await client.query(
        `SELECT slug FROM seo_category_metrics WHERE route_type = 'jobs_sector' AND active_count >= 5 LIMIT 8000`
      );
      const list = (res.rows || []).map((r: any) => String(r.slug || '').toLowerCase()).filter(Boolean);
      if (list.length === 0) {
        return null;
      }
      allIndexable = list;
      await cacheSetJson(allKey, allIndexable, 600).catch(() => {});
    } catch {
      return null;
    } finally {
      client.release();
    }
  }

  if (!Array.isArray(allIndexable) || allIndexable.length === 0) return null;
  const fullSet = new Set(allIndexable);
  const filtered = new Set<string>();
  for (const s of cleanSlugs) {
    if (fullSet.has(s)) filtered.add(s);
  }
  return filtered;
}
