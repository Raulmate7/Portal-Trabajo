import pool from "@/lib/db";
import JobCard from "@/components/JobCard";
import SubscribeForm from "@/components/SubscribeForm";
import PushSubscribe from "@/components/PushSubscribe";
import AdBanner from "@/components/AdBanner";
import Link from "next/link";
import { Metadata } from "next";
import { BASE_URL } from "@/lib/constants";
import { ACTIVE_MODERATED_JOB_SQL, RELEVANT_IT_SCOPE_SQL } from "@/lib/jobFiltersSql";
import Breadcrumbs from "@/components/Breadcrumbs";

export const revalidate = 1800; // Cache 30 minutos

type Props = {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
};

async function getBestJobsOfTheWeek(): Promise<{ jobs: any[]; windowDays: 7 | 14 }> {
  const client = await pool.connect();
  try {
    const queryWindow = async (days: number) => {
      const sql = `
        SELECT id, title, title_es, company, location, salary, salary_min, salary_max, salary_currency, created_at, url_source, description_snippet, description_snippet_es, work_mode, category, is_featured
        FROM jobs
        WHERE ${ACTIVE_MODERATED_JOB_SQL}
          AND ${RELEVANT_IT_SCOPE_SQL}
          AND created_at >= NOW() - INTERVAL ${days} DAY
          AND (
            is_featured = TRUE
            OR COALESCE(salary_min_eur, CASE UPPER(COALESCE(salary_currency, 'EUR')) WHEN 'USD' THEN salary_min * 0.92 WHEN 'GBP' THEN salary_min * 1.17 ELSE salary_min END) >= 45000
            OR (
              COALESCE(salary_max_eur, CASE UPPER(COALESCE(salary_currency, 'EUR')) WHEN 'USD' THEN salary_max * 0.92 WHEN 'GBP' THEN salary_max * 1.17 ELSE salary_max END) >= 50000
              AND COALESCE(salary_min_eur, CASE UPPER(COALESCE(salary_currency, 'EUR')) WHEN 'USD' THEN salary_min * 0.92 WHEN 'GBP' THEN salary_min * 1.17 ELSE salary_min END) >= 35000
            )
          )
        ORDER BY is_featured DESC,
          COALESCE(salary_min_eur, CASE UPPER(COALESCE(salary_currency, 'EUR')) WHEN 'USD' THEN salary_min * 0.92 WHEN 'GBP' THEN salary_min * 1.17 ELSE salary_min END) DESC,
          created_at DESC
        LIMIT 40
      `;
      const res = await client.query(sql);
      return res.rows;
    };

    const weekJobs = await queryWindow(7);
    if (weekJobs.length >= 6) {
      return { jobs: weekJobs, windowDays: 7 };
    }
    const twoWeekJobs = await queryWindow(14);
    return { jobs: twoWeekJobs.length > weekJobs.length ? twoWeekJobs : weekJobs, windowDays: 14 };
  } catch (error) {
    console.error("Error loading best jobs of the week:", error);
    return { jobs: [], windowDays: 7 };
  } finally {
    client.release();
  }
}

export async function generateMetadata(): Promise<Metadata> {
  const title = "Las Mejores Ofertas de Empleo IT de la Semana";
  const description = "Recopilación exclusiva de las mejores ofertas de trabajo para desarrolladores, DevOps, Data y Cloud en España. Puestos destacados y salarios premium.";
  return {
    title,
    description,
    alternates: {
      canonical: `${BASE_URL}/mejores-ofertas-semana`,
    },
    openGraph: {
      title,
      description,
      url: `${BASE_URL}/mejores-ofertas-semana`,
    }
  };
}

export default async function BestJobsWeekPage({ searchParams }: Props) {
  const resolvedSearchParams = await searchParams;
  const lang = resolvedSearchParams.lang === 'en' ? 'en' : 'es';
  const isEnglish = lang === 'en';

  const { jobs, windowDays } = await getBestJobsOfTheWeek();

  const breadcrumbItems = [
    { label: isEnglish ? 'Home' : 'Inicio', href: isEnglish ? '/?lang=en' : '/' },
    { label: isEnglish ? 'Best Jobs of the Week' : 'Mejores Ofertas de la Semana' }
  ];

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] pb-16">
      <header className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] pt-[calc(var(--nav)+24px)] pb-8">
        <div className="wrap space-y-4">
          <Breadcrumbs items={breadcrumbItems} />
          <div className="max-w-3xl space-y-2">
            <span className="font-mono text-[13px] font-medium text-[var(--status-amber)] block">
              {isEnglish ? `FEATURED SELECTION · LAST ${windowDays} DAYS` : `SELECCIÓN DESTACADA · ÚLTIMOS ${windowDays} DÍAS`}
            </span>
            <h1 className="text-[length:var(--t-h2)] font-medium leading-[1.08] tracking-[var(--display-tracking)] text-[var(--text-primary)] m-0">
              {isEnglish ? 'Best tech jobs of the week' : 'Mejores ofertas de empleo IT de la semana'}
            </h1>
            <p className="text-[16px] text-[var(--text-secondary)] leading-relaxed m-0">
              {isEnglish
                ? `Hand-picked featured vacancies or high-paying roles published during the last ${windowDays} days.`
                : `Selección de vacantes destacadas o con bandas salariales superiores a 45.000€ publicadas en los últimos ${windowDays} días.`}
            </p>
          </div>
        </div>
      </header>

      <div className="wrap py-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-8 space-y-4">
            {jobs.length === 0 ? (
              <div className="ledger-card text-center py-16 px-6 space-y-2">
                <h3 className="text-[18px] font-medium text-[var(--text-primary)] m-0">
                  {isEnglish ? 'No premium offers right now' : 'Sin ofertas destacadas esta semana'}
                </h3>
                <p className="text-[14px] text-[var(--text-secondary)] m-0">
                  {isEnglish
                    ? 'Check back later or browse all active listings.'
                    : 'Las ofertas destacadas se actualizan a lo largo del día. Revisa el buscador general.'}
                </p>
                <Link href={isEnglish ? '/?lang=en' : '/'} className="link-arrow inline-flex mt-4 text-[14px] text-[var(--accent-primary)]">
                  {isEnglish ? 'Go to job search →' : 'Ir al buscador general →'}
                </Link>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {jobs.flatMap((job: any, index: number) => {
                  const card = <JobCard key={job.id} job={job} lang={lang} />;
                  if (index === 6) {
                    return [
                      <div key={`ad-inline-${job.id}`} className="col-span-full my-2">
                        <AdBanner variant="inline" />
                      </div>,
                      card
                    ];
                  }
                  return [card];
                })}
              </div>
            )}
            
            <div className="mt-8">
              <AdBanner variant="multiplex" />
            </div>
          </div>

          <aside className="lg:col-span-4 space-y-6 lg:sticky lg:top-[88px]">
            <SubscribeForm location="Mejores Ofertas IT" />
            <PushSubscribe />
            <AdBanner variant="sidebar" />
          </aside>
        </div>
      </div>
    </main>
  );
}
