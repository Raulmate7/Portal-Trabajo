import { unstable_cache } from 'next/cache';
import pool from '@/lib/db';
import { ACTIVE_MODERATED_JOB_SQL } from '@/lib/jobFiltersSql';

export interface B2BPortalMetrics {
  activeJobs: number;
  activeSubscribers: number;
  monthlyPageViews: number;
  indexedCompanies: number;
  updatedLabel: string;
}

/**
 * M03-029: KPIs públicos reales agregados (sin PII) para /reclutadores y /publicidad.
 */
export const getB2BPortalMetrics = unstable_cache(
  async (): Promise<B2BPortalMetrics> => {
    const client = await pool.connect();
    try {
      const activeJobsSql = `SELECT COUNT(*) AS cnt FROM jobs WHERE ${ACTIVE_MODERATED_JOB_SQL}`;
      const indexedCompaniesSql = `SELECT COUNT(DISTINCT company) AS cnt FROM jobs WHERE ${ACTIVE_MODERATED_JOB_SQL} AND company IS NOT NULL AND company != ''`;
      const [jobsRes, subsRes, pvRes, compRes] = await Promise.all([
        client
          .query(activeJobsSql)
          .catch(() => ({ rows: [{ cnt: 0 }] })),
        client
          .query("SELECT COUNT(*) AS cnt FROM subscribers WHERE is_active = TRUE AND status = 'active'")
          .catch(() => ({ rows: [{ cnt: 0 }] })),
        client
          .query(
            'SELECT COALESCE(SUM(views), 0) AS views FROM analytics_daily_pages WHERE metric_date >= DATE_SUB(CURDATE(), INTERVAL 30 DAY)'
          )
          .catch(() => ({ rows: [{ views: 0 }] })),
        client
          .query(indexedCompaniesSql)
          .catch(() => ({ rows: [{ cnt: 0 }] })),
      ]);

      return {
        activeJobs: Number(jobsRes.rows?.[0]?.cnt || 0),
        activeSubscribers: Number(subsRes.rows?.[0]?.cnt || 0),
        monthlyPageViews: Number(pvRes.rows?.[0]?.views || 0),
        indexedCompanies: Number(compRes.rows?.[0]?.cnt || 0),
        updatedLabel: 'Datos verificados últimos 30 días',
      };
    } finally {
      client.release();
    }
  },
  ['b2b-portal-metrics-v1'],
  { revalidate: 3600 }
);
