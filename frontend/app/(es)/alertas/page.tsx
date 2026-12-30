import { Metadata } from 'next';
import Link from 'next/link';
import pool from '@/lib/db';
import AlertsLandingForm from '@/components/AlertsLandingForm';
import { BASE_URL } from '@/lib/constants';
import { ACTIVE_MODERATED_JOB_SQL } from '@/lib/jobFiltersSql';
import { getJobSlug } from '@/lib/slug';

export const revalidate = 1800;

export const metadata: Metadata = {
  title: 'Alertas Semanales de Empleo IT con Salario Publicado',
  description:
    'Cada lunes: ofertas IT en remoto desde España con salario publicado — gratis, double opt-in y sin spam.',
  alternates: {
    canonical: `${BASE_URL}/alertas`,
  },
  robots: {
    index: false,
    follow: true,
  },
};

interface PreviewJob {
  id: string;
  title: string;
  title_es?: string | null;
  company: string;
  location: string;
  salary: string;
}

async function getAlertsPreviewData(): Promise<{
  jobs: PreviewJob[];
  activeWithSalary: number | null;
  weekCount: number | null;
}> {
  let client;
  try {
    client = await pool.connect();
    const [jobsRes, countRes] = await Promise.all([
      client.query(
        `SELECT id, title, title_es, company, location, salary
         FROM jobs
         WHERE ${ACTIVE_MODERATED_JOB_SQL}
           AND (
             (salary_min IS NOT NULL AND salary_min > 0)
             OR (salary IS NOT NULL AND TRIM(salary) != '' AND LOWER(TRIM(salary)) NOT IN ('consultar', 'sin especificar', 'ver en oferta', 'a convenir'))
           )
         ORDER BY created_at DESC
         LIMIT 3`
      ),
      client.query(
        `SELECT
           COUNT(*) AS active_with_salary,
           SUM(CASE WHEN created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY) THEN 1 ELSE 0 END) AS week_count
         FROM jobs
         WHERE ${ACTIVE_MODERATED_JOB_SQL}
           AND (
             (salary_min IS NOT NULL AND salary_min > 0)
             OR (salary IS NOT NULL AND TRIM(salary) != '' AND LOWER(TRIM(salary)) NOT IN ('consultar', 'sin especificar', 'ver en oferta', 'a convenir'))
           )`
      ),
    ]);
    return {
      jobs: (jobsRes.rows || []) as PreviewJob[],
      activeWithSalary: Number(countRes.rows?.[0]?.active_with_salary ?? 0),
      weekCount: Number(countRes.rows?.[0]?.week_count ?? 0),
    };
  } catch (error) {
    console.error('Error loading /alertas preview data:', error);
    return { jobs: [], activeWithSalary: null, weekCount: null };
  } finally {
    client?.release();
  }
}

export default async function AlertasLandingPage() {
  const { jobs, activeWithSalary, weekCount } = await getAlertsPreviewData();

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] pt-[calc(var(--nav)+24px)] pb-16">
      <div className="wrap max-w-2xl space-y-8">
        <header className="space-y-3 text-center sm:text-left">
          <span className="font-mono text-[12px] uppercase tracking-wider text-[var(--accent-primary)] font-medium block">
            Resumen semanal gratuito · Double Opt-In
          </span>
          <h1 className="text-[clamp(1.75rem,3vw+0.5rem,2.5rem)] font-medium leading-[1.1] tracking-[-0.03em] text-[var(--text-primary)] m-0">
            Cada lunes: ofertas IT en remoto desde España con salario publicado
          </h1>
          <p className="text-[16px] text-[var(--text-secondary)] leading-relaxed m-0">
            Gratis, sin spam y con baja en 1 clic. Sin ofertas duplicadas ni rangos ocultos.
          </p>
          {(activeWithSalary !== null || weekCount !== null) && (
            <div className="flex flex-wrap justify-center sm:justify-start gap-3 pt-1 font-mono text-[13px]">
              {activeWithSalary !== null && (
                <span className="px-3 py-1 rounded-[var(--r-sm)] bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] border border-[var(--status-emerald)]/25">
                  {activeWithSalary.toLocaleString('es-ES')} activas con sueldo
                </span>
              )}
              {weekCount !== null && (
                <span className="px-3 py-1 rounded-[var(--r-sm)] bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-subtle)]">
                  +{weekCount.toLocaleString('es-ES')} últimos 7 días
                </span>
              )}
            </div>
          )}
        </header>

        <section className="ledger-card p-6 sm:p-8">
          <AlertsLandingForm />
        </section>

        {jobs.length > 0 && (
          <section className="space-y-3">
            <h2 className="font-mono text-[12px] uppercase tracking-wider text-[var(--text-muted)] m-0">
              Últimas ofertas reales incluidas con salario publicado
            </h2>
            <ul className="space-y-2.5 list-none p-0 m-0">
              {jobs.map((job) => (
                <li key={job.id}>
                  <Link
                    href={`/job/${getJobSlug(job)}`}
                    className="ledger-card ledger-card-interactive p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 no-underline"
                  >
                    <div className="min-w-0">
                      <p className="text-[15px] font-medium text-[var(--text-primary)] m-0 truncate">
                        {job.title_es || job.title}
                      </p>
                      <p className="text-[13px] text-[var(--text-secondary)] m-0 truncate">
                        {job.company} · {job.location}
                      </p>
                    </div>
                    <span className="font-mono text-[13px] font-medium text-[var(--status-emerald)] shrink-0">
                      {job.salary}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        <footer className="text-center text-[12px] text-[var(--text-muted)] space-x-3">
          <Link href="/privacy" className="hover:underline">Privacidad</Link>
          <span>·</span>
          <Link href="/metodologia" className="hover:underline">Metodología</Link>
          <span>·</span>
          <Link href="/" className="hover:underline">Ir al portal</Link>
        </footer>
      </div>
    </main>
  );
}
