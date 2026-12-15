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

export const revalidate = 900; // Cache 15 minutos

type Props = {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
};

async function getJobsOfToday() {
  const client = await pool.connect();
  try {
    // Ofertas indexadas en las últimas 24 horas
    const sql = `
      SELECT id, title, title_es, company, location, salary, salary_min, salary_max, salary_currency, created_at, url_source, description_snippet, description_snippet_es, work_mode, category, is_featured FROM jobs 
      WHERE ${ACTIVE_MODERATED_JOB_SQL}
        AND ${RELEVANT_IT_SCOPE_SQL}
        AND created_at >= NOW() - INTERVAL 1 DAY
      ORDER BY created_at DESC
      LIMIT 100
    `;
    const res = await client.query(sql);
    return res.rows;
  } catch (error) {
    console.error("Error loading jobs of today:", error);
    return [];
  } finally {
    client.release();
  }
}

export async function generateMetadata(): Promise<Metadata> {
  const title = "Ofertas de Empleo IT de Hoy | Nuevas Vacantes de Programación";
  const description = "Revisa las ofertas de trabajo en tecnología y desarrollo de software publicadas en las últimas 24 horas. Mantente al día de las últimas novedades.";
  return {
    title,
    description,
    alternates: {
      canonical: `${BASE_URL}/ofertas-hoy`,
    },
    openGraph: {
      title,
      description,
      url: `${BASE_URL}/ofertas-hoy`,
    }
  };
}

export default async function JobsTodayPage({ searchParams }: Props) {
  const resolvedSearchParams = await searchParams;
  const lang = resolvedSearchParams.lang === 'en' ? 'en' : 'es';
  const isEnglish = lang === 'en';

  const jobs = await getJobsOfToday();

  const breadcrumbItems = [
    { label: isEnglish ? 'Home' : 'Inicio', href: isEnglish ? '/?lang=en' : '/' },
    { label: isEnglish ? 'Jobs Posted Today' : 'Ofertas de Hoy' }
  ];

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] pb-16">
      <header className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] pt-[calc(var(--nav)+24px)] pb-8">
        <div className="wrap space-y-4">
          <Breadcrumbs items={breadcrumbItems} />
          <div className="max-w-3xl space-y-2">
            <span className="inline-flex items-center gap-2 font-mono text-[13px] font-medium text-[var(--status-emerald)]">
              <span className="w-2 h-2 rounded-full bg-[var(--status-emerald)]" aria-hidden="true" />
              {isEnglish ? 'New openings today' : 'Vacantes nuevas de hoy'}
            </span>
            <h1 className="text-[length:var(--t-h2)] font-medium leading-[1.08] tracking-[var(--display-tracking)] text-[var(--text-primary)] m-0">
              {isEnglish ? 'Tech jobs posted today' : 'Ofertas de empleo IT publicadas hoy'}
            </h1>
            <p className="text-[16px] text-[var(--text-secondary)] leading-relaxed m-0">
              {isEnglish
                ? 'Technology opportunities and developer roles indexed in the last 24 hours.'
                : 'Listado completo de ofertas de programación, sistemas, datos y cloud indexadas en las últimas 24 horas.'}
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
                  {isEnglish ? 'No new offers yet today' : 'No hay ofertas nuevas hoy'}
                </h3>
                <p className="text-[14px] text-[var(--text-secondary)] m-0">
                  {isEnglish
                    ? 'Our scrapers run every 6 hours. Check back soon for new openings!'
                    : 'El índice se actualiza automáticamente cada 6 horas. Vuelve pronto para ver nuevas ofertas.'}
                </p>
                <Link href={isEnglish ? '/?lang=en' : '/'} className="link-arrow inline-flex mt-4 text-[14px] text-[var(--accent-primary)]">
                  {isEnglish ? 'Browse all active jobs →' : 'Buscar todas las ofertas activas →'}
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
            <SubscribeForm location="Ofertas IT de Hoy" />
            <PushSubscribe />
            <AdBanner variant="sidebar" />
          </aside>
        </div>
      </div>
    </main>
  );
}
