import pool from '@/lib/db';
import OrientacionQuizClient, { type OrientationBranchMetric } from './OrientacionQuizClient';

export const revalidate = 3600;

async function getOrientationMetrics(): Promise<Record<'frontend' | 'backend' | 'devops' | 'data', OrientationBranchMetric>> {
  const defaults: Record<'frontend' | 'backend' | 'devops' | 'data', OrientationBranchMetric> = {
    frontend: { branch: 'frontend', median: 40000, p25: 28000, p75: 54000, activeCount: 0 },
    backend: { branch: 'backend', median: 44000, p25: 31000, p75: 59000, activeCount: 0 },
    devops: { branch: 'devops', median: 48000, p25: 35000, p75: 66000, activeCount: 0 },
    data: { branch: 'data', median: 45000, p25: 32000, p75: 62000, activeCount: 0 },
  };

  const client = await pool.connect();
  try {
    const res = await client.query(
      `SELECT LOWER(COALESCE(tech_slug, slug)) AS k, active_count, salary_median, salary_avg, salary_p25, salary_p75
       FROM seo_category_metrics
       WHERE route_type IN ('jobs_sector', 'salary')
         AND LOWER(COALESCE(tech_slug, slug)) IN ('frontend', 'backend', 'cloud', 'devops', 'data', 'react', 'node', 'aws', 'python')
       ORDER BY salary_sample_count DESC`
    );

    const mapToBranch: Record<string, 'frontend' | 'backend' | 'devops' | 'data'> = {
      frontend: 'frontend',
      react: 'frontend',
      backend: 'backend',
      node: 'backend',
      cloud: 'devops',
      devops: 'devops',
      aws: 'devops',
      data: 'data',
      python: 'data',
    };

    for (const r of res.rows || []) {
      const k = String(r.k || '').toLowerCase();
      const branch = mapToBranch[k];
      if (!branch) continue;
      const cur = defaults[branch];
      const active = Number(r.active_count || 0);
      if (active > cur.activeCount) cur.activeCount = active;
      const med = Number(r.salary_median || r.salary_avg || 0);
      if (med > 0 && (cur.median === 40000 || cur.median === 44000 || cur.median === 48000 || cur.median === 45000)) {
        cur.median = med;
        if (Number(r.salary_p25 || 0) > 0) cur.p25 = Number(r.salary_p25);
        if (Number(r.salary_p75 || 0) > 0) cur.p75 = Number(r.salary_p75);
      }
    }
  } catch {} finally {
    client.release();
  }

  return defaults;
}

export default async function OrientacionProfesionalPage() {
  const metrics = await getOrientationMetrics();
  return <OrientacionQuizClient metrics={metrics} />;
}
