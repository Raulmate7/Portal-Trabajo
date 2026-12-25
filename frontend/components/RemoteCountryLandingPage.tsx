import pool from "@/lib/db";
import JobCard from "@/components/JobCard";
import SubscribeForm from "@/components/SubscribeForm";
import PushSubscribe from "@/components/PushSubscribe";
import AdBanner from "@/components/AdBanner";
import Breadcrumbs from "@/components/Breadcrumbs";
import Link from "next/link";
import { Metadata } from "next";
import { BASE_URL } from "@/lib/constants";
import { ACTIVE_MODERATED_JOB_SQL } from "@/lib/jobFiltersSql";
import { extractAnnualSalaryEur } from "@/lib/salary";

interface Props {
  countryKey: string;
  countryName: string;
  countryNameEn: string;
  sqlFilter: string;
  sqlParams: string[];
  page: number;
  lang: string;
}

// Obtener ofertas remotas por país
async function getRemoteCountryJobs(sqlFilter: string, sqlParams: string[], page: number = 1) {
  const limit = 30;
  const offset = (page - 1) * limit;
  const client = await pool.connect();
  try {
    const sql = `
      SELECT id, title, title_es, company, location, salary, created_at, url_source, description_snippet, category, is_featured FROM jobs 
      WHERE ${ACTIVE_MODERATED_JOB_SQL}
        AND (location ILIKE '%remoto%' OR location ILIKE '%remote%' OR location ILIKE '%teletrabajo%' OR location ILIKE '%anywhere%' OR location ILIKE '%worldwide%')
        AND (${sqlFilter})
      ORDER BY created_at DESC 
      LIMIT $${sqlParams.length + 1} OFFSET $${sqlParams.length + 2}
    `;
    const result = await client.query(sql, [...sqlParams, limit, offset]);
    return result.rows;
  } catch (error) {
    console.error(`Error fetching remote jobs for country filter:`, error);
    return [];
  } finally {
    client.release();
  }
}

// Obtener estadísticas de remoto por país
async function getRemoteCountryStats(sqlFilter: string, sqlParams: string[]) {
  const client = await pool.connect();
  try {
    const totalRes = await client.query(`
      SELECT COUNT(*) as count
      FROM jobs 
      WHERE ${ACTIVE_MODERATED_JOB_SQL}
        AND (location ILIKE '%remoto%' OR location ILIKE '%remote%' OR location ILIKE '%teletrabajo%' OR location ILIKE '%anywhere%' OR location ILIKE '%worldwide%')
        AND (${sqlFilter})
    `, sqlParams);
    
    const salaryRes = await client.query(`
      SELECT salary, salary_min, salary_max, salary_currency
      FROM jobs
      WHERE ${ACTIVE_MODERATED_JOB_SQL}
        AND (location ILIKE '%remoto%' OR location ILIKE '%remote%' OR location ILIKE '%teletrabajo%' OR location ILIKE '%anywhere%' OR location ILIKE '%worldwide%')
        AND (${sqlFilter})
        AND (salary IS NOT NULL OR salary_min IS NOT NULL OR salary_max IS NOT NULL)
      ORDER BY created_at DESC
      LIMIT 400
    `, sqlParams);

    const salaries = (salaryRes.rows || [])
      .map((r: any) => extractAnnualSalaryEur(r, { minEur: 15000, maxEur: 180000 }))
      .filter((v: number | null): v is number => v !== null);
    
    const count = parseInt(totalRes.rows[0]?.count || '0', 10);
    const avgSalary =
      salaries.length >= 2
        ? Math.round(salaries.reduce((sum: number, v: number) => sum + v, 0) / salaries.length)
        : null;

    return {
      total: count,
      avgSalary: avgSalary
    };
  } catch (error) {
    console.error("Error fetching remote country stats:", error);
    return { total: 0, avgSalary: null };
  } finally {
    client.release();
  }
}

export async function generateRemoteCountryMetadata(
  countryKey: string, 
  countryName: string, 
  countryNameEn: string,
  sqlFilter: string, 
  sqlParams: string[], 
  page: number, 
  lang: string
): Promise<Metadata> {
  const isPaged = page > 1;
  const isEnglish = lang === 'en';
  const stats = await getRemoteCountryStats(sqlFilter, sqlParams);

  const currentYear = new Date().getFullYear();
  const title = isEnglish
    ? { absolute: `Remote IT Jobs in ${countryNameEn}${isPaged ? ` - Page ${page}` : ''} [${currentYear}] | IT Job Portal` }
    : `Trabajo Remoto IT en ${countryName}${isPaged ? ` - Página ${page}` : ''} [${currentYear}]`;

  const description = isEnglish
    ? `Find active remote jobs for candidates residing in Spain or worldwide working for companies in ${countryNameEn}. Browse ${stats.total} listings.`
    : `Encuentra ofertas de empleo 100% remoto para trabajar en empresas de ${countryName}. Trabaja desde España para el extranjero. ${stats.total} vacantes.`;

  const basePath = `${BASE_URL}/trabajo-remoto-${countryKey}`;
  const canonicalUrl = basePath;

  const metadata: Metadata = {
    title,
    description,
    robots: {
      index: !isPaged && stats.total >= 5,
      follow: true,
    },
    alternates: {
      canonical: canonicalUrl,
      languages: {
        'es-ES': basePath,
        'x-default': basePath,
      }
    },
    openGraph: {
      title: typeof title === 'string' ? title : title.absolute,
      description,
      url: canonicalUrl,
      images: [
        {
          url: `${BASE_URL}/og-image.png`,
          width: 1200,
          height: 630,
          alt: typeof title === 'string' ? title : title.absolute,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: typeof title === 'string' ? title : title.absolute,
      description,
      images: [`${BASE_URL}/og-image.png`],
    },
  };

  if (isPaged) {
    metadata.robots = { index: false, follow: true };
  }

  return metadata;
}

export default async function RemoteCountryLandingPage({
  countryKey,
  countryName,
  countryNameEn,
  sqlFilter,
  sqlParams,
  page,
  lang
}: Props) {
  const validPage = isNaN(page) || page < 1 ? 1 : page;
  const isEnglish = lang === 'en';

  const [jobs, stats] = await Promise.all([
    getRemoteCountryJobs(sqlFilter, sqlParams, validPage),
    getRemoteCountryStats(sqlFilter, sqlParams),
  ]);

  const isPaged = validPage > 1;
  const hasNextPage = validPage * 30 < stats.total;
  
  const prevUrl = isPaged ? `/trabajo-remoto-${countryKey}${validPage > 2 ? `?page=${validPage - 1}` : ''}` : null;
  const nextUrl = hasNextPage ? `/trabajo-remoto-${countryKey}?page=${validPage + 1}` : null;

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {prevUrl && <link rel="prev" href={`${BASE_URL}${prevUrl}`} />}
      {nextUrl && <link rel="next" href={`${BASE_URL}${nextUrl}`} />}

      {/* Cabecera Operativa Compacta */}
      <header className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] pt-[calc(var(--nav)+24px)] pb-8">
        <div className="wrap space-y-5">
          <Breadcrumbs
            items={[
              { label: isEnglish ? 'Home' : 'Inicio', href: isEnglish ? '/en' : '/' },
              { label: isEnglish ? 'Remote jobs' : 'Trabajo remoto', href: isEnglish ? '/en/trabajo-remoto' : '/trabajo-remoto' },
              { label: isEnglish ? countryNameEn : countryName },
            ]}
          />
          <div className="max-w-3xl space-y-2.5">
            <span className="font-mono text-[13px] font-medium text-[var(--accent-primary)] block">
              {isEnglish ? 'INTERNATIONAL REMOTE WORK' : 'TELETRABAJO INTERNACIONAL'}
            </span>
            <h1 className="text-[length:var(--t-h2)] font-medium leading-[1.08] tracking-[var(--display-tracking)] text-[var(--text-primary)] m-0">
              {isEnglish ? `Remote tech jobs in ${countryNameEn}` : `Trabajo remoto IT en ${countryName}`}
            </h1>
            <p className="text-[16px] text-[var(--text-secondary)] leading-relaxed m-0">
              {isEnglish
                ? `Developer and tech vacancies 100% remote for companies in ${countryNameEn}.`
                : `Ofertas de empleo tecnológico en remoto para empresas de ${countryName}.`}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 border border-[var(--border-subtle)] rounded-[var(--r-md)] bg-[var(--bg-canvas)] divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-subtle)]">
            <div className="p-4">
              <span className="block font-mono text-[13px] text-[var(--text-muted)]">
                {isEnglish ? 'Active openings' : 'Vacantes activas'}
              </span>
              <span className="font-mono tabular-nums text-[22px] font-medium text-[var(--text-primary)]">
                {stats.total.toLocaleString('es-ES')}
              </span>
            </div>
            <div className="p-4">
              <span className="block font-mono text-[13px] text-[var(--text-muted)]">
                {isEnglish ? 'Estimated avg salary' : 'Salario medio estimado'}
              </span>
              <span className="font-mono tabular-nums text-[22px] font-medium text-[var(--status-emerald)]">
                {stats.avgSalary ? `${stats.avgSalary.toLocaleString('es-ES')}€` : 'N/D'}
              </span>
              {!stats.avgSalary && (
                <Link href="/salarios" className="block text-[11px] text-[var(--accent-primary)] hover:underline mt-0.5">
                  Consultar bandas en Calculadora Salarial →
                </Link>
              )}
            </div>
            <div className="p-4">
              <span className="block font-mono text-[13px] text-[var(--text-muted)]">
                {isEnglish ? 'Update cadence' : 'Actualización'}
              </span>
              <span className="font-mono tabular-nums text-[22px] font-medium text-[var(--text-primary)]">
                &lt; 6h
              </span>
            </div>
          </div>
        </div>
      </header>

      {/* Main Content Layout */}
      <div className="wrap py-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Resultados de Ofertas */}
          <div className="lg:col-span-8 space-y-5">
            <div className="flex flex-wrap justify-between items-center gap-3">
              <h2 className="text-[20px] font-medium tracking-[-0.02em] text-[var(--text-primary)] m-0">
                {isEnglish ? `Active openings from ${countryNameEn}` : `Ofertas activas en ${countryName}`}
              </h2>
              <Link href={isEnglish ? '/trabajo-remoto?lang=en' : '/trabajo-remoto'} className="link-arrow text-[14px] text-[var(--accent-primary)]">
                {isEnglish ? '← All remote jobs' : '← Ver todo el trabajo remoto'}
              </Link>
            </div>

            {jobs && jobs.length > 0 ? (
              <>
                <div className="space-y-4">
                  {jobs.map((job: any, index: number) => (
                    <JobCard key={job.id} job={job} lang={lang} prefetch={index < 5} />
                  ))}
                </div>

                {/* Controles de Paginación */}
                <div className="flex justify-between items-center pt-6 border-t border-[var(--border-subtle)]">
                  {isPaged ? (
                    <Link
                      href={`/trabajo-remoto-${countryKey}?page=${validPage - 1}${isEnglish ? '&lang=en' : ''}`}
                      className="btn-secondary text-[14px]"
                    >
                      ← {isEnglish ? 'Previous' : 'Anterior'}
                    </Link>
                  ) : (
                    <div />
                  )}
                  <span className="font-mono tabular-nums text-[13px] text-[var(--text-muted)]">
                    {isEnglish ? `Page ${validPage}` : `Página ${validPage}`}
                  </span>
                  {hasNextPage ? (
                    <Link
                      href={`/trabajo-remoto-${countryKey}?page=${validPage + 1}${isEnglish ? '&lang=en' : ''}`}
                      className="btn-secondary text-[14px]"
                    >
                      {isEnglish ? 'Next →' : 'Siguiente →'}
                    </Link>
                  ) : (
                    <div />
                  )}
                </div>
              </>
            ) : (
              <div className="ledger-card text-center py-16 px-6">
                <h3 className="text-[18px] font-medium text-[var(--text-primary)] m-0">
                  {isEnglish ? 'No vacancies available' : 'No hay ofertas disponibles'}
                </h3>
                <p className="text-[14px] text-[var(--text-secondary)] mt-1.5 mb-0">
                  {isEnglish
                    ? 'Check back later for new updates or check general remote opportunities.'
                    : 'Prueba a consultar el listado general de teletrabajo.'}
                </p>
                <Link href={isEnglish ? '/trabajo-remoto?lang=en' : '/trabajo-remoto'} className="link-arrow inline-flex mt-5 text-[14px] text-[var(--accent-primary)]">
                  {isEnglish ? 'View general remote jobs →' : 'Ver ofertas generales de remoto →'}
                </Link>
              </div>
            )}
          </div>

          {/* Sidebar */}
          <aside className="lg:col-span-4 space-y-5 lg:sticky lg:top-[88px]">
            <SubscribeForm location={`${isEnglish ? countryNameEn : countryName} Remoto`} defaultLocation="remoto" />
            <PushSubscribe />
            <AdBanner variant="sidebar" />
          </aside>
        </div>
      </div>
    </main>
  );
}
