import pool from "@/lib/db";
import { unstable_cache } from "next/cache";
import JobCard from "@/components/JobCard";
import SubscribeForm from "@/components/SubscribeForm";
import PushSubscribe from "@/components/PushSubscribe";
import AdBanner from "@/components/AdBanner";
import Link from "next/link";
import { Metadata } from "next";
import { BASE_URL, safeJsonLdString } from "@/lib/constants";
import { ACTIVE_MODERATED_JOB_SQL, buildJobFiltersWhere, RELEVANT_IT_SCOPE_SQL } from "@/lib/jobFiltersSql";
import Breadcrumbs from "@/components/Breadcrumbs";
import { getJobSlug } from "@/lib/slug";

export const revalidate = 900; // Cache 15 minutos

const PAGE_SIZE = 24;
const QUICK_TECH_CHIPS = [
  { label: 'React', slug: 'react' },
  { label: 'Python', slug: 'python' },
  { label: 'Java', slug: 'java' },
  { label: 'TypeScript', slug: 'typescript' },
  { label: 'Node.js', slug: 'node' },
  { label: 'AWS', slug: 'aws' },
  { label: 'DevOps', slug: 'devops' },
  { label: 'Go', slug: 'go' },
  { label: 'C#', slug: 'csharp' },
];

type Props = {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
};

const getJobsOfToday = unstable_cache(
  async (modalityFilter: string, techFilter: string, experienceFilter: string, page: number) => {
    const client = await pool.connect();
    try {
      const sqlModality =
        modalityFilter === 'remote' ? 'remoto' : modalityFilter === 'hybrid' ? 'hibrido' : undefined;
      const sqlExp =
        experienceFilter === 'junior' || experienceFilter === 'senior' ? experienceFilter : undefined;
      const { whereSql, params, nextIndex } = buildJobFiltersWhere(
        { query: techFilter || undefined, modality: sqlModality, experience: sqlExp },
        1,
        true,
        true,
        true,
        { includeModeration: false, includeItScope: false }
      );
      const baseWhere = `${ACTIVE_MODERATED_JOB_SQL} AND ${RELEVANT_IT_SCOPE_SQL} AND created_at >= NOW() - INTERVAL 1 DAY${whereSql}`;
      const countRes = await client.query(`SELECT COUNT(*) AS cnt FROM jobs WHERE ${baseWhere}`, params);
      const totalCount = Number(countRes.rows?.[0]?.cnt || 0);
      const offset = (page - 1) * PAGE_SIZE;
      const listSql = `
        SELECT id, title, title_es, company, location, salary, salary_min, salary_max, salary_currency, created_at, url_source, description_snippet, description_snippet_es, work_mode, skills_json, seniority_level, category, is_featured FROM jobs
        WHERE ${baseWhere}
        ORDER BY created_at DESC, id DESC
        LIMIT $${nextIndex} OFFSET $${nextIndex + 1}
      `;
      const res = await client.query(listSql, [...params, PAGE_SIZE, offset]);
      return { rows: res.rows || [], totalCount };
    } catch (error) {
      console.error("Error loading jobs of today:", error);
      return { rows: [], totalCount: 0 };
    } finally {
      client.release();
    }
  },
  ['jobs-today-sql-v2'],
  { revalidate: 300, tags: ['jobs-today', 'jobs:list'] }
);

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const resolved = await searchParams;
  const lang = resolved.lang === 'en' ? 'en' : 'es';
  const isEnglish = lang === 'en';
  const rawPage = typeof resolved.page === 'string' ? parseInt(resolved.page, 10) : 1;
  const page = !Number.isNaN(rawPage) && rawPage > 1 ? rawPage : 1;
  const hasFilters = Boolean(resolved.modality || resolved.tech);

  const title = isEnglish
    ? "IT Jobs Posted Today | Fresh Software Engineering Openings"
    : "Ofertas de Empleo IT de Hoy | Nuevas Vacantes de Programación";
  const description = isEnglish
    ? "Explore software engineering, data, DevOps, and cloud roles indexed in the last 24 hours."
    : "Revisa las ofertas de trabajo en tecnología y desarrollo de software publicadas en las últimas 24 horas. Mantente al día de las últimas novedades.";

  return {
    title,
    description,
    robots: page > 1 || hasFilters ? { index: false, follow: true } : undefined,
    alternates: {
      canonical: isEnglish ? `${BASE_URL}/ofertas-hoy?lang=en` : `${BASE_URL}/ofertas-hoy`,
      languages: {
        'es-ES': `${BASE_URL}/ofertas-hoy`,
        'en': `${BASE_URL}/ofertas-hoy?lang=en`,
      },
    },
    openGraph: {
      title,
      description,
      url: `${BASE_URL}/ofertas-hoy`,
    }
  };
}

function buildPageHref(params: { lang: string; modality?: string; tech?: string; experience?: string; page?: number }): string {
  const qs = new URLSearchParams();
  if (params.lang === 'en') qs.set('lang', 'en');
  if (params.modality) qs.set('modality', params.modality);
  if (params.tech) qs.set('tech', params.tech);
  if (params.experience) qs.set('experience', params.experience);
  if (params.page && params.page > 1) qs.set('page', String(params.page));
  const encoded = qs.toString();
  return encoded ? `/ofertas-hoy?${encoded}` : '/ofertas-hoy';
}

export default async function JobsTodayPage({ searchParams }: Props) {
  const resolvedSearchParams = await searchParams;
  const lang = resolvedSearchParams.lang === 'en' ? 'en' : 'es';
  const isEnglish = lang === 'en';
  const modalityFilter = typeof resolvedSearchParams.modality === 'string' ? resolvedSearchParams.modality.toLowerCase() : '';
  const techFilter = typeof resolvedSearchParams.tech === 'string' ? resolvedSearchParams.tech.toLowerCase() : '';
  const experienceFilter = typeof resolvedSearchParams.experience === 'string' ? resolvedSearchParams.experience.toLowerCase() : '';
  const rawPage = typeof resolvedSearchParams.page === 'string' ? parseInt(resolvedSearchParams.page, 10) : 1;
  const currentPage = !Number.isNaN(rawPage) && rawPage >= 1 ? Math.min(50, rawPage) : 1;

  const { rows: jobs, totalCount } = await getJobsOfToday(modalityFilter, techFilter, experienceFilter, currentPage);
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const startIdx = (safePage - 1) * PAGE_SIZE;

  const collectionJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: isEnglish ? 'Tech jobs posted today' : 'Ofertas de empleo IT publicadas hoy',
    url: isEnglish ? `${BASE_URL}/ofertas-hoy?lang=en` : `${BASE_URL}/ofertas-hoy`,
    mainEntity: {
      '@type': 'ItemList',
      numberOfItems: totalCount,
      itemListElement: jobs.slice(0, 24).map((job: any, idx: number) => ({
        '@type': 'ListItem',
        position: startIdx + idx + 1,
        url: `${BASE_URL}/job/${getJobSlug(job)}`,
        name: isEnglish ? job.title : (job.title_es || job.title),
      })),
    },
  };

  const breadcrumbItems = [
    { label: isEnglish ? 'Home' : 'Inicio', href: isEnglish ? '/?lang=en' : '/' },
    { label: isEnglish ? 'Jobs Posted Today' : 'Ofertas de Hoy' }
  ];

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] pb-16">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLdString(collectionJsonLd) }} />
      <header className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] pt-[calc(var(--nav)+24px)] pb-8">
        <div className="wrap space-y-4">
          <Breadcrumbs items={breadcrumbItems} />
          <div className="max-w-3xl space-y-2">
            <span className="inline-flex items-center gap-2 font-mono text-[13px] font-medium text-[var(--status-emerald)]">
              <span className="w-2 h-2 rounded-full bg-[var(--status-emerald)]" aria-hidden="true" />
              {isEnglish ? `New openings today · ${totalCount} available` : `Vacantes nuevas de hoy · ${totalCount} disponibles`}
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

          <div className="flex flex-wrap items-center gap-2 pt-2">
            <Link
              href={buildPageHref({ lang })}
              className={`min-h-[44px] inline-flex items-center px-3 py-1.5 rounded-[var(--r-sm)] font-mono text-[13px] font-medium border transition-colors ${
                !modalityFilter && !techFilter && !experienceFilter
                  ? 'bg-[var(--accent-primary)] border-[var(--accent-primary)] text-[var(--p-action-ink)]'
                  : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {isEnglish ? 'All' : 'Todas'}
            </Link>
            <Link
              href={buildPageHref({ lang, modality: modalityFilter === 'remote' ? undefined : 'remote', tech: techFilter || undefined, experience: experienceFilter || undefined })}
              className={`min-h-[44px] inline-flex items-center px-3 py-1.5 rounded-[var(--r-sm)] font-mono text-[13px] font-medium border transition-colors ${
                modalityFilter === 'remote'
                  ? 'bg-[var(--status-emerald-tint)] border-[var(--status-emerald)] text-[var(--status-emerald)]'
                  : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {isEnglish ? 'Remote' : 'Remoto'}
            </Link>
            <Link
              href={buildPageHref({ lang, modality: modalityFilter === 'hybrid' ? undefined : 'hybrid', tech: techFilter || undefined, experience: experienceFilter || undefined })}
              className={`min-h-[44px] inline-flex items-center px-3 py-1.5 rounded-[var(--r-sm)] font-mono text-[13px] font-medium border transition-colors ${
                modalityFilter === 'hybrid'
                  ? 'bg-[var(--status-emerald-tint)] border-[var(--status-emerald)] text-[var(--status-emerald)]'
                  : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {isEnglish ? 'Hybrid' : 'Híbrido'}
            </Link>
            {(['junior', 'senior'] as const).map((lvl) => (
              <Link
                key={lvl}
                href={buildPageHref({ lang, modality: modalityFilter || undefined, tech: techFilter || undefined, experience: experienceFilter === lvl ? undefined : lvl })}
                className={`min-h-[44px] inline-flex items-center px-3 py-1.5 rounded-[var(--r-sm)] font-mono text-[13px] font-medium border transition-colors ${
                  experienceFilter === lvl
                    ? 'bg-[var(--accent-tint)] border-[var(--border-accent)] text-[var(--accent-primary)]'
                    : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {lvl === 'junior' ? 'Junior' : 'Senior'}
              </Link>
            ))}
            {QUICK_TECH_CHIPS.map((chip) => {
              const active = techFilter === chip.slug;
              return (
                <Link
                  key={chip.slug}
                  href={buildPageHref({ lang, modality: modalityFilter || undefined, tech: active ? undefined : chip.slug, experience: experienceFilter || undefined })}
                  className={`min-h-[44px] inline-flex items-center px-3 py-1.5 rounded-[var(--r-sm)] font-mono text-[13px] font-medium border transition-colors ${
                    active
                      ? 'bg-[var(--accent-tint)] border-[var(--border-accent)] text-[var(--accent-primary)]'
                      : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {chip.label}
                </Link>
              );
            })}
          </div>
        </div>
      </header>

      <div className="wrap py-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-8 space-y-4">
            {jobs.length === 0 ? (
              <div className="ledger-card text-center py-16 px-6 space-y-2">
                <h3 className="text-[18px] font-medium text-[var(--text-primary)] m-0">
                  {isEnglish ? 'No matching offers today' : 'No hay ofertas que coincidan hoy'}
                </h3>
                <p className="text-[14px] text-[var(--text-secondary)] m-0">
                  {isEnglish
                    ? 'Try clearing filters or check back soon — our scrapers run every 6 hours.'
                    : 'Prueba a quitar algún filtro o vuelve pronto: el índice se actualiza cada 6 horas.'}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-3">
                  {(modalityFilter || techFilter || experienceFilter) && (
                    <Link href={buildPageHref({ lang })} className="btn-primary text-[14px] min-h-[44px]">
                      {isEnglish ? 'Clear active filter' : 'Quitar filtro activo'}
                    </Link>
                  )}
                  <Link href={isEnglish ? '/mejores-ofertas-semana?lang=en' : '/mejores-ofertas-semana'} className="btn-secondary text-[14px] min-h-[44px]">
                    {isEnglish ? 'Best jobs this week →' : 'Mejores ofertas de la semana →'}
                  </Link>
                  {techFilter && (
                    <Link href={`/trabajos/${techFilter}${isEnglish ? '?lang=en' : ''}`} className="btn-secondary text-[14px] min-h-[44px]">
                      {isEnglish ? `All ${techFilter} jobs` : `Ver todo de ${techFilter}`}
                    </Link>
                  )}
                </div>
              </div>
            ) : (
              <>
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

                {totalPages > 1 && (
                  <nav className="flex items-center justify-between pt-4 border-t border-[var(--border-subtle)]" aria-label={isEnglish ? 'Pagination' : 'Paginación'}>
                    <span className="font-mono text-[13px] text-[var(--text-muted)]">
                      {isEnglish ? `Page ${safePage} of ${totalPages}` : `Página ${safePage} de ${totalPages}`}
                    </span>
                    <div className="flex gap-2">
                      {safePage > 1 && (
                        <Link
                          href={buildPageHref({ lang, modality: modalityFilter || undefined, tech: techFilter || undefined, page: safePage - 1 })}
                          className="btn-secondary min-h-[44px] px-4 inline-flex items-center text-[14px]"
                        >
                          {isEnglish ? '← Previous' : '← Anterior'}
                        </Link>
                      )}
                      {safePage < totalPages && (
                        <Link
                          href={buildPageHref({ lang, modality: modalityFilter || undefined, tech: techFilter || undefined, page: safePage + 1 })}
                          className="btn-secondary min-h-[44px] px-4 inline-flex items-center text-[14px]"
                        >
                          {isEnglish ? 'Next →' : 'Siguiente →'}
                        </Link>
                      )}
                    </div>
                  </nav>
                )}
              </>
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
