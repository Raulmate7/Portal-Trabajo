import { Metadata } from 'next';
import Link from 'next/link';
import pool from '@/lib/db';
import { BASE_URL, safeJsonLdString } from '@/lib/constants';
import { ACTIVE_MODERATED_JOB_SQL, RELEVANT_IT_SCOPE_SQL } from '@/lib/jobFiltersSql';
import { getJobOfTheDay } from '@/lib/jobs';
import { getJobSlug } from '@/lib/slug';
import {
  buildJobPostingJsonLd,
  inferEmploymentTypes,
  inferJobCountryCode,
} from '@/lib/schemas/jobPosting';
import { extractJobSource, getJobSourcePolicy } from '@/lib/sourcePolicy';
import { formatSalaryEur } from '@/lib/salary';
import { extractJobTechs } from '@/lib/techExtract';
import AdBanner from '@/components/AdBanner';
import SubscribeForm from '@/components/SubscribeForm';
import PushSubscribe from '@/components/PushSubscribe';
import ShareButton from '@/components/ShareButton';
import CompanyLogo from '@/components/CompanyLogo';
import Breadcrumbs from '@/components/Breadcrumbs';
import ApplyButton from '@/components/ApplyButton';
import SaveJobButton from '@/components/SaveJobButton';

export const revalidate = 3600; // Actualizar cada hora

export async function generateMetadata(): Promise<Metadata> {
  const job = await getJobOfTheDay();
  const title = job
    ? `${job.title_es || job.title} en ${job.company} — Oferta del Día`
    : 'Oferta de Empleo IT del Día';
  const description = job
    ? `La mejor oferta de empleo tech de hoy: ${job.title_es || job.title} en ${job.company} (${job.location}). Descúbrela en Portal Trabajo IT.`
    : 'Descubre la mejor oferta de empleo IT del día en nuestro portal de trabajo para programadores en España.';

  return {
    title,
    description,
    ...(job ? {} : { robots: { index: false, follow: true } }),
    alternates: {
      canonical: `${BASE_URL}/empleo-del-dia`,
    },
    openGraph: {
      title,
      description,
      url: `${BASE_URL}/empleo-del-dia`,
      siteName: 'Portal Trabajo IT',
      type: 'website',
      images: [
        {
          url: `${BASE_URL}/og-image.png`,
          width: 1200,
          height: 630,
          alt: 'Oferta de empleo IT del día en Portal Trabajo IT',
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [`${BASE_URL}/og-image.png`],
    },
  };
}

async function getRecentJobs(excludeId: number | string, limit = 6) {
  const client = await pool.connect();
  try {
    const res = await client.query(
      `SELECT id, title, title_es, company, location, category, salary, salary_min, salary_max, salary_currency, work_mode, description_snippet_es, created_at
       FROM jobs
       WHERE ${ACTIVE_MODERATED_JOB_SQL}
         AND ${RELEVANT_IT_SCOPE_SQL}
         AND id != $1
       ORDER BY created_at DESC
       LIMIT $2`,
      [excludeId, limit]
    );
    return res.rows;
  } catch {
    return [];
  } finally {
    client.release();
  }
}

export default async function EmpleoDelDiaPage() {
  const job = await getJobOfTheDay();

  const createdMs = job?.created_at ? new Date(job.created_at).getTime() : Date.now();
  const validThroughDate = new Date((Number.isNaN(createdMs) ? Date.now() : createdMs) + 45 * 24 * 60 * 60 * 1000);
  const locLower = `${job?.location || ''} ${job?.title || ''}`.toLowerCase();
  const isWorldwide = /worldwide|anywhere|global|latam|europe/i.test(locLower);
  const salaryMin = job?.salary_min ? Number(job.salary_min) : null;
  const salaryMax = job?.salary_max ? Number(job.salary_max) : null;
  const baseSalaryObj = salaryMin || salaryMax
    ? {
      currency: job.salary_currency || 'EUR',
      value: {
        minValue: salaryMin ?? salaryMax,
        maxValue: salaryMax ?? salaryMin,
        unitText: 'YEAR',
      },
    }
    : null;

  const sourceLabel = job ? extractJobSource(job.description_snippet) : 'Portal Trabajo IT';
  const employmentTypes = job
    ? inferEmploymentTypes(`${job.title} ${job.location || ''} ${job.description_snippet || ''}`)
    : ['FULL_TIME'];
  const countryCode = job ? inferJobCountryCode(job.location, sourceLabel) : 'ES';
  const mainSalaryInfo = job ? formatSalaryEur(job) : { isKnown: false, text: '' };
  const detectedTech = job ? (extractJobTechs(job)[0]?.query ?? null) : null;

  const jsonLd = job
    ? {
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      name: `Oferta del Día: ${job.title_es || job.title} en ${job.company}`,
      url: `${BASE_URL}/empleo-del-dia`,
      mainEntity: {
        '@type': 'ItemList',
        numberOfItems: 1,
        itemListElement: [
          {
            '@type': 'ListItem',
            position: 1,
            url: `${BASE_URL}/job/${getJobSlug(job)}`,
            name: job.title_es || job.title,
          },
        ],
      },
    }
    : null;

  const breadcrumbItems = [
    { label: 'Inicio', href: '/' },
    { label: 'Oferta del Día' },
  ];

  if (!job) {
    return (
      <main className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] pt-[calc(var(--nav)+40px)] pb-12 px-4">
        <div className="max-w-3xl mx-auto text-center py-20 space-y-4">
          <h1 className="text-[28px] font-medium text-[var(--text-primary)] m-0">Hoy no hay una oferta destacada disponible</h1>
          <p className="text-[var(--text-secondary)] text-[15px] m-0">Explora las vacantes publicadas hoy o las mejor remuneradas de la semana.</p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <Link href="/ofertas-hoy" className="btn-primary inline-flex">
              Ver ofertas de hoy →
            </Link>
            <Link href="/mejores-ofertas-semana" className="btn-secondary inline-flex">
              Mejores ofertas de la semana
            </Link>
          </div>
        </div>
      </main>
    );
  }

  const jobSlug = getJobSlug(job);
  const detailUrl = `/job/${jobSlug}`;
  const displayTitle = job.title_es || job.title;
  const recentJobs = await getRecentJobs(job.id, 6);
  const jobUrl = `${BASE_URL}/empleo-del-dia`;

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] pt-[calc(var(--nav)+24px)] pb-16">
      {jsonLd && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLdString(jsonLd) }} />
      )}

      <div className="wrap space-y-8">
        <Breadcrumbs items={breadcrumbItems} />

        {/* Ficha Oferta del Día */}
        <div className="relative ledger-card border-[var(--border-featured)] p-6 md:p-10 pl-8 overflow-hidden space-y-5">
          <span aria-hidden="true" className="absolute inset-y-0 left-0 w-[3px] bg-[var(--status-amber)]" />
          <span className="inline-flex items-center font-mono text-[13px] font-medium px-2.5 py-1 rounded-[var(--r-sm)] bg-[var(--status-amber-tint)] text-[var(--status-amber)] border border-[var(--border-featured)]">
            Oferta del día
          </span>

          <div className="flex flex-col md:flex-row md:items-start gap-5">
            <CompanyLogo company={job.company} size={16} />

            <div className="flex-1 min-w-0 space-y-3">
              <h1 className="text-[26px] md:text-[32px] font-medium tracking-[-0.025em] text-[var(--text-primary)] leading-tight m-0 [overflow-wrap:anywhere]">
                {displayTitle}
              </h1>
              <div className="flex flex-wrap gap-2 text-[14px]">
                <span className="px-3 py-1 rounded-[var(--r-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] font-medium text-[var(--text-primary)]">
                  {job.company}
                </span>
                <span className="px-3 py-1 rounded-[var(--r-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
                  {job.location}
                </span>
                {job.category && (
                  <span className="px-3 py-1 rounded-[var(--r-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] font-mono text-[13px] text-[var(--text-secondary)]">
                    {job.category}
                  </span>
                )}
                {mainSalaryInfo.isKnown && (
                  <span className="px-3 py-1 rounded-[var(--r-sm)] bg-[var(--status-emerald-tint)] border border-[var(--status-emerald)]/25 font-mono tabular-nums text-[13px] font-medium text-[var(--status-emerald)]">
                    {mainSalaryInfo.text}
                  </span>
                )}
              </div>

              {(job.description_snippet_es || job.description_snippet) && (
                <p className="text-[var(--text-secondary)] text-[15px] leading-relaxed line-clamp-3 max-w-2xl m-0">
                  {job.description_snippet_es || job.description_snippet}
                </p>
              )}

              <div className="flex flex-wrap gap-3 items-center pt-2">
                <div className="w-full sm:w-auto">
                  <ApplyButton url={job.url_source} company={job.company} title={displayTitle} lang="es" jobId={job.id} detectedTech={detectedTech} />
                </div>
                <Link href={detailUrl} className="btn-secondary text-[14px]">
                  Ver detalles
                </Link>
                <SaveJobButton job={job} variant="detail" />
              </div>
            </div>
          </div>
        </div>

        <AdBanner variant="inline" />

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Columna principal */}
          <div className="lg:col-span-8 space-y-6">
            {/* Compartir */}
            <div className="ledger-card p-6 space-y-4">
              <h2 className="text-[18px] font-medium text-[var(--text-primary)] m-0">
                Comparte esta oferta
              </h2>
              <p className="text-[var(--text-secondary)] text-[14px] leading-relaxed m-0">
                ¿Conoces a alguien que encaje en este puesto? Comparte la oferta del día en tus redes.
              </p>
              <div className="flex flex-wrap gap-3">
                <a
                  href={`https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(jobUrl)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-secondary text-[14px]"
                >
                  LinkedIn
                </a>
                <a
                  href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(`Oferta del Día: ${displayTitle} en ${job.company} (${job.location}) — ${jobUrl}`)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-secondary text-[14px]"
                >
                  X / Twitter
                </a>
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(`Oferta del Día IT: ${displayTitle} en ${job.company} — ${jobUrl}`)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-secondary text-[14px]"
                >
                  WhatsApp
                </a>
                <ShareButton title={displayTitle} company={job.company} />
              </div>
            </div>

            {/* Por qué es la Oferta del Día */}
            <div className="ledger-card p-6 space-y-4">
              <h2 className="text-[18px] font-medium text-[var(--text-primary)] m-0">
                ¿Por qué es la oferta del día?
              </h2>
              <ul className="space-y-2.5 text-[var(--text-secondary)] text-[14px] leading-relaxed list-disc pl-5 m-0">
                <li>Seleccionada entre miles de vacantes activas por su relevancia y banda salarial.</li>
                <li>Empresa con sólida trayectoria en el mercado tecnológico español.</li>
                <li>Posición activa y verificada recientemente.</li>
              </ul>
              <div className="pt-4 border-t border-[var(--border-subtle)]">
                <Link href={detailUrl} className="link-arrow text-[14px] text-[var(--accent-primary)]">
                  Ver descripción completa y postularme →
                </Link>
              </div>
            </div>

            <AdBanner variant="multiplex" />

            {/* Más Ofertas Recientes */}
            {recentJobs.length > 0 && (
              <div className="space-y-4">
                <h2 className="text-[20px] font-medium text-[var(--text-primary)] m-0">
                  Otras ofertas recientes
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {recentJobs.map((rj: any) => {
                    const rjSlug = getJobSlug(rj);
                    const rjTitle = rj.title_es || rj.title;
                    return (
                      <Link
                        key={rj.id}
                        href={`/job/${rjSlug}`}
                        className="ledger-card ledger-card-interactive p-4 group flex items-start gap-3"
                      >
                        <CompanyLogo company={rj.company} size={10} />
                        <div className="min-w-0">
                          <h3 className="font-medium text-[var(--text-primary)] group-hover:text-[var(--accent-primary)] transition-colors text-[15px] line-clamp-2 leading-snug m-0">
                            {rjTitle}
                          </h3>
                          <p className="text-[13px] text-[var(--text-secondary)] mt-1 m-0">{rj.company} · {rj.location}</p>
                          {(() => {
                            const rjSalary = formatSalaryEur(rj);
                            return rjSalary.isKnown ? (
                              <span className="inline-block mt-1.5 font-mono tabular-nums text-[13px] font-medium text-[var(--status-emerald)] bg-[var(--status-emerald-tint)] border border-[var(--status-emerald)]/25 px-2 py-0.5 rounded-[var(--r-sm)]">
                                {rjSalary.text}
                              </span>
                            ) : null;
                          })()}
                        </div>
                      </Link>
                    );
                  })}
                </div>
                <div className="pt-2">
                  <Link href="/trabajos/informatica-tecnologia" className="btn-primary text-[14px]">
                    Ver todas las ofertas IT →
                  </Link>
                </div>
              </div>
            )}
          </div>

          {/* Sidebar */}
          <aside className="lg:col-span-4 space-y-5 lg:sticky lg:top-[88px]">
            <SubscribeForm location={job.location || 'España'} />
            <PushSubscribe />

            <div className="ledger-card p-6 space-y-3">
              <h3 className="font-medium text-[var(--text-primary)] text-[17px] m-0">Vuelve mañana</h3>
              <p className="text-[var(--text-secondary)] text-[14px] leading-relaxed m-0">
                Cada día seleccionamos la mejor oferta tech activa en España.
              </p>
              <Link href="/" className="btn-secondary w-full text-[14px]">
                Ver más ofertas hoy →
              </Link>
            </div>

            <AdBanner variant="sidebar" />
          </aside>
        </div>
      </div>
    </main>
  );
}
