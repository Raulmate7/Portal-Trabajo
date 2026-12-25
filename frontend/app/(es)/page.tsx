import { Metadata } from "next";
import { BASE_URL , safeJsonLdString } from "@/lib/constants";
import Link from "next/link";
import SearchFilters from "./components/SearchFilters";
import AdBanner from "@/components/AdBanner";
import SubscribeForm from "@/components/SubscribeForm";
import FeaturedJobCard from "@/components/FeaturedJobCard";
import JobCard from "@/components/JobCard";
import { getBreakUiJobs, normalizeBreakUiDataset } from "@/lib/breakUiFixtures";
import PushSubscribe from "@/components/PushSubscribe";
import { Suspense } from "react";
import { getJobs, getFeaturedJobs, getJobsCount, getFilteredJobsCount, getJobOfTheDay, getTrendingTech, getCachedStackSalaryBenchmarks } from "@/lib/jobs";
import LoadMoreJobs from "@/components/LoadMoreJobs";
import { RecentlyViewedList } from "@/components/RecentlyViewed";
import { JobOfTheDayWidget, TrendingTechWidget, ReferralWidget } from "@/components/Widgets";
import HeroAmbientBackdrop from "@/components/HeroAmbientBackdrop";
import AmazonBooksWidget from "@/components/AmazonBooksWidget";
import { getLatestBlogPosts } from "@/lib/blog";
import { formatSalaryEur } from "@/lib/salary";
import { getJobSlug } from "@/lib/slug";
import { resolveKnownCitySlug, resolveKnownTechSlug } from "@/lib/searchIntent";
import { getIndexableSectorSlugsSet } from "@/lib/seoInsights";
import { TECH_DETAILS } from "@/lib/salarios";
import type { JobSummary } from "@/types/job";

export const revalidate = 300; // Cache de 5 minutos para reducir consultas frecuentes a BD

type Props = {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const resolvedParams = await searchParams;
  const q = typeof resolvedParams.q === 'string' ? resolvedParams.q.trim() : '';
  const loc = typeof resolvedParams.location === 'string' ? resolvedParams.location.trim() : '';
  const minSalaryStr = typeof resolvedParams.min_salary === 'string' ? resolvedParams.min_salary : '';
  const minSalary = minSalaryStr ? parseInt(minSalaryStr, 10) : undefined;
  const modality = typeof resolvedParams.modality === 'string' ? resolvedParams.modality : undefined;
  const dateRange = typeof resolvedParams.date_range === 'string' ? resolvedParams.date_range : undefined;
  const experience = typeof resolvedParams.experience === 'string' ? resolvedParams.experience : undefined;
  const withSalary = resolvedParams.with_salary === '1';
  const sort = resolvedParams.sort === 'salary' ? 'salary' : 'recent';
  const rawPage = typeof resolvedParams.page === 'string' ? parseInt(resolvedParams.page, 10) : 1;
  const page = !isNaN(rawPage) && rawPage >= 1 ? rawPage : 1;
  const isPaged = page > 1;
  const lang = resolvedParams.lang === 'en' ? 'en' : 'es';
  const isEnglish = lang === 'en';

  const hasFilters = Boolean(q || loc || minSalary || modality || dateRange || experience || withSalary || sort !== 'recent');
  const totalJobs = hasFilters
    ? await getFilteredJobsCount({
        query: q,
        location: loc,
        minSalary,
        withSalary,
        sort,
        modality,
        dateRange,
        experience,
      })
    : await getJobsCount();

  const limit = 20;
  const hasNextPage = page * limit < totalJobs;

  const metadata: Metadata = {};

  // Las páginas paginadas no deben indexarse (evitar contenido duplicado)
  if (isPaged) {
    metadata.robots = { index: false, follow: true };
  }

  // Mapa unificado en searchIntent.ts
  const hasExtraParamFilters = Boolean(minSalary || modality || dateRange || experience || withSalary || sort !== 'recent');

  let canonicalUrl = isEnglish ? `${BASE_URL}/en` : `${BASE_URL}/`;

  if (q || loc) {
    const techSlug = resolveKnownTechSlug(q);
    const citySlug = loc.trim() ? resolveKnownCitySlug(loc) : null;
    const hasUnknownLocation = Boolean(loc.trim() && !citySlug);

    const candidateSectorSlug = techSlug
      ? citySlug
        ? citySlug === 'remoto'
          ? `${techSlug}-remoto`
          : `${techSlug}-en-${citySlug}`
        : techSlug
      : null;

    let isCandidateIndexable = false;
    if (candidateSectorSlug && !hasExtraParamFilters && !hasUnknownLocation && !isPaged && totalJobs > 0) {
      const idxSet = await getIndexableSectorSlugsSet([candidateSectorSlug]).catch(() => null);
      isCandidateIndexable = Boolean(idxSet && idxSet.has(candidateSectorSlug));
    }

    if (candidateSectorSlug && isCandidateIndexable) {
      const sectorSlug = candidateSectorSlug;

      canonicalUrl = isEnglish
        ? `${BASE_URL}/en/trabajos/${sectorSlug}`
        : `${BASE_URL}/trabajos/${sectorSlug}`;

      metadata.alternates = {
        canonical: canonicalUrl,
        languages: {
          'es-ES': `${BASE_URL}/trabajos/${sectorSlug}`,
          'en': `${BASE_URL}/en/trabajos/${sectorSlug}`,
          'x-default': `${BASE_URL}/trabajos/${sectorSlug}`,
        },
        types: {
          'application/rss+xml': `${BASE_URL}/feed.xml`,
        },
      };
    } else {
      canonicalUrl = isEnglish ? `${BASE_URL}/en` : `${BASE_URL}/`;
      metadata.alternates = {
        canonical: canonicalUrl,
        languages: {
          'es-ES': `${BASE_URL}/`,
          'en': `${BASE_URL}/en`,
          'x-default': `${BASE_URL}/`,
        },
        types: {
          'application/rss+xml': `${BASE_URL}/feed.xml`,
        },
      };
      metadata.robots = { index: false, follow: true };
    }
  } else {
    canonicalUrl = isEnglish ? `${BASE_URL}/en` : `${BASE_URL}/`;

    metadata.alternates = {
      canonical: canonicalUrl,
      languages: {
        'es-ES': `${BASE_URL}/`,
        'en': `${BASE_URL}/en`,
        'x-default': `${BASE_URL}/`,
      },
      types: {
        'application/rss+xml': `${BASE_URL}/feed.xml`,
      },
    };
    // R3-M01-010: Cualquier filtro paramétrico (sin q/location) o paginación es noindex, follow
    if (hasExtraParamFilters || isPaged) {
      metadata.robots = { index: false, follow: true };
    }
  }

  if (!hasFilters && !isPaged) {
    if (isEnglish) {
      const enTitle = 'Tech Jobs in Spain with Salary Data | Portal Trabajo IT';
      const enDesc = 'Find remote and on-site software engineering, DevOps, Data, and Cloud jobs in Spain with verified salaries and tech stack.';
      metadata.title = { absolute: enTitle };
      metadata.description = enDesc;
      metadata.openGraph = { title: enTitle, description: enDesc, url: canonicalUrl };
      metadata.twitter = { card: 'summary_large_image', title: enTitle, description: enDesc };
    }
    return metadata;
  }

  let titleText = isEnglish ? 'IT Job Offers' : 'Ofertas de Empleo IT';
  if (q) {
    titleText = isEnglish ? `Job Offers for ${q}` : `Ofertas de Empleo de ${q}`;
  }
  if (loc) {
    const formattedLoc = loc.charAt(0).toUpperCase() + loc.slice(1);
    titleText += isEnglish ? ` in ${formattedLoc}` : ` en ${formattedLoc}`;
  }
  if (isPaged) {
    titleText += isEnglish ? ` - Page ${page}` : ` - Página ${page}`;
  }

  const countPrefix = totalJobs > 0 ? `${totalJobs} ` : '';
  const descText = isEnglish
    ? `Explore ${countPrefix}IT job offers and vacancies${q ? ` for ${q}` : ''}${loc ? ` in ${loc}` : ''} in Spain updated today.${isPaged ? ` (Page ${page}${hasNextPage ? ', more available' : ''})` : ''}`
    : `Explora ${countPrefix}ofertas de empleo tecnológico${q ? ` de ${q}` : ''}${loc ? ` en ${loc}` : ''} en España actualizadas hoy.${isPaged ? ` (Página ${page}${hasNextPage ? ', con más resultados' : ''})` : ''}`;

  const ogTitle = isEnglish ? `${titleText} | IT Job Portal` : titleText;
  metadata.title = isEnglish ? { absolute: ogTitle } : titleText;
  metadata.description = descText;
  metadata.openGraph = {
    title: ogTitle,
    description: descText,
    url: canonicalUrl,
  };
  metadata.twitter = {
    card: 'summary_large_image',
    title: ogTitle,
    description: descText,
  };

  return metadata;
}

export default async function Home({ searchParams }: Props) {
  const resolvedParams = await searchParams;
  
  // Parámetros de búsqueda general
  const q = typeof resolvedParams.q === 'string' ? resolvedParams.q : '';
  const loc = typeof resolvedParams.location === 'string' ? resolvedParams.location : '';
  
  // Parámetros de búsqueda avanzada
  const minSalaryStr = typeof resolvedParams.min_salary === 'string' ? resolvedParams.min_salary : '';
  const minSalary = minSalaryStr ? parseInt(minSalaryStr, 10) : undefined;
  const modality = typeof resolvedParams.modality === 'string' ? resolvedParams.modality : undefined;
  const dateRange = typeof resolvedParams.date_range === 'string' ? resolvedParams.date_range : undefined;
  const experience = typeof resolvedParams.experience === 'string' ? resolvedParams.experience : undefined;
  const withSalary = resolvedParams.with_salary === '1';
  const sort = resolvedParams.sort === 'salary' ? 'salary' : 'recent';

  const page = typeof resolvedParams.page === 'string' ? parseInt(resolvedParams.page, 10) : 1;
  const validPage = isNaN(page) || page < 1 ? 1 : page;
  // CAT-007: Derivar lang sin headers() para preservar ISR revalidate=300 real y coherencia con generateMetadata
  const lang: 'es' | 'en' = resolvedParams.lang === 'en' ? 'en' : 'es';
  const isEnglish = lang === 'en';

  const filters = {
    query: q,
    location: loc,
    minSalary,
    withSalary,
    sort,
    modality,
    dateRange,
    experience
  } as const;

  const queryParam = isEnglish ? '?lang=en' : '';
  const isPaged = validPage > 1;
  const hasSearchOrPage = Boolean(
    q.trim() ||
    loc.trim() ||
    minSalary ||
    modality ||
    dateRange ||
    experience ||
    withSalary ||
    sort !== 'recent' ||
    isPaged
  );

  // Carga de datos concurrentes en el servidor (evita getJobsCount redundante en búsquedas)
  const [rawJobs, featuredJobs, totalJobs, filteredCount, jobOfTheDay, trendingTech, lastPosts, topStacksBenchmarks] = await Promise.all([
    getJobs(filters, validPage),
    getFeaturedJobs(filters),
    hasSearchOrPage ? Promise.resolve(0) : getJobsCount(),
    getFilteredJobsCount(filters),
    getJobOfTheDay(),
    getTrendingTech(),
    getLatestBlogPosts(3),
    getCachedStackSalaryBenchmarks(['react', 'node', 'python', 'aws', 'go']),
  ]);

  const isDevBreakUi = process.env.NODE_ENV === 'development' && resolvedParams?.debug === 'break-ui';
  const breakUiKey = isDevBreakUi
    ? normalizeBreakUiDataset(typeof resolvedParams?.data === 'string' ? resolvedParams.data : undefined)
    : 'demo';
  const jobs = isDevBreakUi && breakUiKey !== 'demo' ? getBreakUiJobs(breakUiKey, rawJobs) : rawJobs;
  const displayCount = isDevBreakUi && breakUiKey !== 'demo' ? jobs.length : filteredCount;
  const totalMatchingDisplay = displayCount + featuredJobs.length;

  const websiteJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    'name': 'Portal Trabajo IT',
    'url': BASE_URL,
    'potentialAction': {
      '@type': 'SearchAction',
      'target': {
        '@type': 'EntryPoint',
        'urlTemplate': `${BASE_URL}/?q={search_term_string}`
      },
      'query-input': 'required name=search_term_string'
    }
  };

  const organizationJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    'name': 'Portal Trabajo IT',
    'url': BASE_URL,
    'logo': `${BASE_URL}/logo.png`,
    'description': 'Agregador de empleo tecnológico en España. Vacantes de React, Python, Java, DevOps, Data Science y más. Actualizado cada 6 horas.',
    'sameAs': [
      'https://t.me/PortalDeTrabajo',
      'https://www.linkedin.com/company/portal-trabajo-it',
      'https://www.pinterest.es/portalempleoit',
      'https://www.threads.net/@portalempleoit',
      'https://mastodon.social/@portalempleoit',
      'https://www.youtube.com/@PortalEmpleoIT',
    ]
  };

  const hasNextPage = displayCount > validPage * 20;
  // R3-M01-013: Relajación progresiva real en 3 pasos para evitar pantallas vacías
  let zeroResultsFallbackJobs: JobSummary[] = [];
  let zeroResultsRelaxMode: 'relaxed' | 'recent' = 'relaxed';
  if (jobs.length === 0 && featuredJobs.length === 0 && hasSearchOrPage) {
    if (q.trim() && (minSalary || dateRange || experience)) {
      zeroResultsFallbackJobs = await getJobs({ query: q.trim(), location: loc || undefined, modality }, 1, 3);
    }
    if (zeroResultsFallbackJobs.length === 0 && q.trim() && (loc.trim() || modality)) {
      zeroResultsFallbackJobs = await getJobs({ query: q.trim() }, 1, 3);
    }
    if (zeroResultsFallbackJobs.length === 0) {
      zeroResultsFallbackJobs = await getJobs({ modality }, 1, 3);
      zeroResultsRelaxMode = 'recent';
    }
  }

  // Muestra para el app-frame del Hero Split evitando duplicar Oferta del Día ni vacantes repetidas (M01-029)
  const heroPreviewJobs: JobSummary[] = [...featuredJobs.slice(0, 1), ...jobs]
    .filter((j, i, arr) => j.id !== jobOfTheDay?.id && arr.findIndex((x) => String(x.id) === String(j.id)) === i)
    .slice(0, 3);

  const faqItems = [
    {
      question: isEnglish ? 'What is IT Job Portal?' : '¿Qué es Portal Trabajo IT?',
      answer: isEnglish 
        ? 'It is a smart technology job aggregator in Spain. We compile and categorize open positions in real time for React, Python, Java, DevOps, etc.' 
        : 'Es un agregador inteligente de empleo tecnológico en España. Recopilamos y categorizamos ofertas en tiempo real de React, Python, Java, DevOps, etc.'
    },
    {
      question: isEnglish ? 'How often are the job offers updated?' : '¿Cómo se actualizan las ofertas de empleo?',
      answer: isEnglish 
        ? 'Our platform updates the database automatically every 6 hours to ensure no expired offers are shown and the newest postings are available.' 
        : 'Nuestro portal actualiza la base de datos de manera automatizada cada 6 horas para asegurar que no haya ofertas caducadas y se muestren las más recientes.'
    },
    {
      question: isEnglish ? 'Is it free to apply or post job offers?' : '¿Es gratuito publicar ofertas o postularse?',
      answer: isEnglish 
        ? 'Yes, applying and posting job offers is 100% free (subject to brief admin review to ensure quality).' 
        : 'Sí, tanto postularse como publicar ofertas es 100% gratuito (sujeto a una breve revisión previa para garantizar la calidad).'
    }
  ];

  const faqJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    'mainEntity': faqItems.map(item => ({
      '@type': 'Question',
      'name': item.question,
      'acceptedAnswer': {
        '@type': 'Answer',
        'text': item.answer
      }
    }))
  };

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(websiteJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(organizationJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(faqJsonLd) }}
      />

      {!hasSearchOrPage ? (
        /* PANTALLA 1 — HERO SPLIT (Modo Persuade, suelo --bg-canvas) */
        <section className="relative overflow-hidden bg-[var(--bg-canvas)] pt-[calc(var(--nav)+36px)] pb-14 lg:pb-16 flex items-center">
          <HeroAmbientBackdrop triggerInputId="hero-quick-search" />
          <div className="wrap relative z-10">
            <div className="grid-12 items-center">
              {/* Col 1–5: Tesis tipográfica (60-80 palabras fuera del app-frame) */}
              <div className="lg:col-span-5 flex flex-col items-start gap-6" data-enter="lead">
                {totalJobs > 0 && (
                  <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-[var(--r-sm)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[13px] font-mono tabular-nums text-[var(--text-secondary)]">
                    <span className="w-2 h-2 rounded-full bg-[var(--status-emerald)] shrink-0" aria-hidden="true" />
                    <span>
                      <strong className="font-medium text-[var(--text-primary)]">{totalJobs.toLocaleString('es-ES')}</strong>{' '}
                      {isEnglish ? 'verified openings · Updated <6h' : 'vacantes verificadas · Hace <6h'}
                    </span>
                  </div>
                )}

                <h1 className="text-[length:var(--t-h1)] font-medium leading-[1.02] tracking-[var(--display-tracking-xl)] text-[var(--text-primary)] m-0">
                  {isEnglish ? (
                    <>
                      Tech jobs
                      <br />
                      in Spain with
                      <br />
                      salary data.
                    </>
                  ) : (
                    <>
                      Empleo tecnológico
                      <br />
                      en España con
                      <br />
                      datos salariales.
                    </>
                  )}
                </h1>

                <p className="text-[length:var(--t-lead)] text-[var(--text-secondary)] leading-[1.55] max-w-[40ch] m-0">
                  {isEnglish
                    ? 'Engineering roles updated every six hours with verified tech stack, work modality and compensation percentile.'
                    : 'Vacantes de ingeniería actualizadas cada seis horas con stack real, modalidad y percentil retributivo.'}
                </p>

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <a href="#explorador" className="btn-primary">
                    {isEnglish ? 'Explore roles ↓' : 'Explorar vacantes ↓'}
                  </a>
                  <Link href={`/publicar-oferta${queryParam}`} className="btn-secondary">
                    {isEnglish ? 'Post a job' : 'Publicar oferta'}
                  </Link>
                </div>
              </div>

              {/* Col 6–12: App-Frame HTML Vivo con ofertas reales del servidor */}
              <div className="lg:col-span-7 relative" data-enter="support">
                <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-[var(--r-lg)] p-4 sm:p-5 space-y-3">
                  {/* Barra de búsqueda rápida funcional above-the-fold */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[var(--border-subtle)]">
                    <form
                      action={isEnglish ? '/en' : '/'}
                      method="GET"
                      className="flex-1 min-h-[44px] pl-3.5 pr-1.5 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-strong)] flex items-center justify-between gap-2 focus-within:border-[var(--accent-primary)] transition-colors"
                    >
                      {isEnglish && <input type="hidden" name="lang" value="en" />}
                      <label htmlFor="hero-quick-search" className="sr-only">
                        {isEnglish ? 'Search tech jobs' : 'Buscar empleo tecnológico'}
                      </label>
                      <svg className="w-4 h-4 shrink-0 text-[var(--text-muted)]" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.75" d="M21 21l-4.35-4.35M10.5 18a7.5 7.5 0 100-15 7.5 7.5 0 000 15z" />
                      </svg>
                      <input
                        id="hero-quick-search"
                        name="q"
                        type="search"
                        enterKeyHint="search"
                        defaultValue={q}
                        placeholder={isEnglish ? 'Role, stack or city' : 'Cargo, stack o ciudad'}
                        className="w-full min-h-[40px] bg-transparent text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
                      />
                      <button
                        type="submit"
                        className="px-3 py-1.5 min-h-[34px] rounded-[var(--r-sm)] bg-[var(--accent-primary)] text-[var(--accent-ink)] text-[13px] font-medium hover:opacity-90 shrink-0 cursor-pointer"
                      >
                        {isEnglish ? 'Search' : 'Buscar →'}
                      </button>
                    </form>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {[
                        { label: 'React', href: `/trabajos/react${queryParam}` },
                        { label: 'Python', href: `/trabajos/python${queryParam}` },
                        { label: 'DevOps', href: `/trabajos/cloud${queryParam}` },
                        { label: isEnglish ? 'Remote' : 'Remoto', href: `/trabajo-remoto${queryParam}` },
                      ].map((chip) => (
                        <Link
                          key={chip.label}
                          href={chip.href}
                          className="font-mono text-[13px] font-medium px-3 min-h-[44px] inline-flex items-center rounded-[var(--r-sm)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] border border-[var(--border-subtle)] hover:border-[var(--border-accent)] hover:text-[var(--accent-primary)] transition-colors"
                        >
                          {chip.label}
                        </Link>
                      ))}
                    </div>
                  </div>

                  {/* Filas reales en vivo */}
                  <div className="divide-y divide-[var(--border-subtle)]">
                    {heroPreviewJobs.map((previewJob: JobSummary, idx: number) => {
                      const previewSlug = previewJob.id ? getJobSlug(previewJob) : '';
                      const previewUrl = previewJob.id ? `/job/${previewSlug}${queryParam}` : previewJob.url_source || '#explorador';
                      const previewTitle = isEnglish ? previewJob.title : (previewJob.title_es || previewJob.title);
                      const { text: previewSalary, isKnown } = formatSalaryEur(previewJob, { isEnglish });
                      const isPreviewFeatured = Boolean(previewJob.is_featured);

                      return (
                        <Link
                          key={previewJob.id || idx}
                          href={previewUrl}
                          className="group relative flex flex-col sm:flex-row sm:items-center justify-between gap-2 py-3.5 px-2 hover:bg-[var(--bg-canvas)] rounded-[var(--r-sm)] transition-colors"
                        >
                          {isPreviewFeatured && (
                            <span aria-hidden="true" className="absolute left-0 top-2 bottom-2 w-[3px] rounded-full bg-[var(--status-amber)]" />
                          )}
                          <div className={`min-w-0 flex-1 ${isPreviewFeatured ? 'pl-2.5' : ''}`}>
                            <div className="flex items-center gap-2">
                              {isPreviewFeatured && (
                                <span className="font-mono text-[13px] font-medium text-[var(--status-amber)] shrink-0">
                                  {isEnglish ? 'Featured' : 'Destacada'} ·
                                </span>
                              )}
                              <span className="text-[15px] font-medium text-[var(--text-primary)] group-hover:text-[var(--accent-primary)] truncate">
                                {previewTitle}
                              </span>
                            </div>
                            <div className="text-[13px] text-[var(--text-secondary)] truncate mt-0.5">
                              {previewJob.company} · {previewJob.location}
                            </div>
                          </div>

                          <div className="flex items-center gap-3 shrink-0">
                            <span
                              className={`font-mono tabular-nums text-[13px] font-medium px-2.5 py-1 rounded-[var(--r-sm)] border ${
                                isKnown
                                  ? 'bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] border-[var(--status-emerald)]/25'
                                  : 'bg-[var(--bg-subtle)] text-[var(--text-muted)] border-[var(--border-subtle)]'
                              }`}
                            >
                              {isKnown ? previewSalary : (isEnglish ? 'Negotiable' : 'Consultar')}
                            </span>
                            <span aria-hidden="true" className="text-[var(--text-muted)] group-hover:text-[var(--accent-primary)]">
                              →
                            </span>
                          </div>
                        </Link>
                      );
                    })}
                  </div>

                  {/* Float Card plana con Oferta del Día */}
                  {jobOfTheDay && (() => {
                    const jtdSlug = getJobSlug(jobOfTheDay);
                    const jtdTitle = isEnglish ? jobOfTheDay.title : (jobOfTheDay.title_es || jobOfTheDay.title);
                    const { text: jtdSalary, isKnown: jtdKnown } = formatSalaryEur(jobOfTheDay, { isEnglish });
                    return (
                      <div className="pt-2">
                        <Link
                          href={`/job/${jtdSlug}${queryParam}`}
                          className="flex items-center justify-between gap-4 p-3.5 rounded-[var(--r-md)] bg-[var(--bg-inverse)] text-[var(--p-inv-ink)] border border-[var(--border-strong)] hover:border-[var(--p-inv-accent)] transition-colors"
                        >
                          <div className="min-w-0">
                            <span className="block font-mono text-[13px] text-[var(--p-inv-accent)]">
                              {isEnglish ? 'Role of the day' : 'Oferta del día'}
                              {jtdKnown ? ` · ${jtdSalary}` : ''}
                            </span>
                            <span className="block text-[15px] font-medium truncate mt-0.5">
                              {jtdTitle} — {jobOfTheDay.company}
                            </span>
                          </div>
                          <span className="font-mono text-[13px] shrink-0 text-[var(--p-inv-ink)]" aria-hidden="true">
                            →
                          </span>
                        </Link>
                      </div>
                    );
                  })()}
                </div>
              </div>
            </div>
          </div>
        </section>
      ) : (
        /* CABECERA COMPACTA OPERATE (Cuando hay búsqueda, filtro o paginación) */
        <section className="pt-[calc(var(--nav)+24px)] pb-6 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)]">
          <div className="wrap">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
              <div>
                <p className="font-mono text-[13px] text-[var(--text-muted)] mb-1">
                  {isEnglish ? 'Active job search' : 'Explorador operativo de vacantes'}
                </p>
                <h1 className="text-[length:var(--t-h2)] font-medium leading-[1.08] tracking-[var(--display-tracking)] text-[var(--text-primary)] m-0">
                  {(() => {
                    const parts: string[] = [];
                    if (q) parts.push(isEnglish ? `Roles for ${q}` : `Ofertas de ${q}`);
                    else if (loc) parts.push(isEnglish ? `Tech roles in ${loc}` : `Empleo IT en ${loc}`);
                    else parts.push(isEnglish ? 'IT job offers' : 'Ofertas IT');
                    if (q && loc) parts.push(isEnglish ? `in ${loc}` : `en ${loc}`);
                    if (modality === 'remoto') parts.push(isEnglish ? '· Remote' : '· Remoto');
                    else if (modality === 'hibrido') parts.push(isEnglish ? '· Hybrid' : '· Híbrido');
                    else if (modality === 'presencial') parts.push(isEnglish ? '· On-site' : '· Presencial');
                    if (experience) parts.push(`· ${experience.charAt(0).toUpperCase() + experience.slice(1)}`);
                    if (minSalary) parts.push(`· ≥${minSalary.toLocaleString('es-ES')}€`);
                    if (parts.length === 1 && !q && !loc) {
                      return isEnglish ? 'All tech roles in Spain' : 'Todas las ofertas IT en España';
                    }
                    return parts.join(' ');
                  })()}
                </h1>
              </div>
              <span className="font-mono tabular-nums text-[14px] text-[var(--text-secondary)]">
                {totalMatchingDisplay.toLocaleString('es-ES')}{' '}
                {isEnglish
                  ? totalMatchingDisplay === 1 ? 'matching role' : 'matching roles'
                  : totalMatchingDisplay === 1 ? 'vacante encontrada' : 'vacantes encontradas'}
              </span>
            </div>
          </div>
        </section>
      )}

      {/* PANTALLA 2 — EXPLORADOR OPERATIVO DE VACANTES (suelo --bg-surface) */}
      <section id="explorador" className="bg-[var(--bg-surface)] py-[var(--padb)] border-t border-[var(--border-subtle)] scroll-mt-[var(--nav)]">
        <div className="wrap space-y-6">
          {!hasSearchOrPage && (
            <div className="max-w-3xl">
              <h2 className="text-[length:var(--t-h2)] font-medium leading-[1.08] tracking-[var(--display-tracking)] text-[var(--text-primary)] m-0">
                {isEnglish ? 'Active roles in Spain. ' : 'Vacantes activas en España. '}
                <span className="text-[var(--text-muted)]">
                  {isEnglish ? 'Filter by stack and salary.' : 'Filtra por tecnología y sueldo.'}
                </span>
              </h2>
            </div>
          )}

          <Suspense fallback={<div className="h-28 ledger-card animate-pulse" />}>
            <SearchFilters />
          </Suspense>

          <AdBanner variant="leaderboard" />

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* COL 1–8: Feed Principal */}
            <div className="lg:col-span-8 space-y-6">
              {featuredJobs.length > 0 && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[13px] font-medium">
                    <div className="flex items-center gap-2 text-[var(--status-amber)]">
                      <span className="w-2 h-2 rounded-full bg-[var(--status-amber)]" aria-hidden="true" />
                      <span>{isEnglish ? 'Featured roles' : 'Ofertas destacadas'}</span>
                    </div>
                    <Link
                      href={isEnglish ? '/publicar-oferta?plan=destacada&lang=en' : '/publicar-oferta?plan=destacada'}
                      className="text-[var(--text-secondary)] hover:text-[var(--accent-primary)] transition-colors"
                    >
                      {isEnglish ? 'Feature a role →' : 'Destacar vacante →'}
                    </Link>
                  </div>
                  <div className="grid grid-cols-1 gap-4">
                    {featuredJobs.map((job: JobSummary) => (
                      <FeaturedJobCard key={job.id} job={job} lang={lang} />
                    ))}
                  </div>
                </div>
              )}

              {featuredJobs.length > 0 && <AdBanner variant="inline" />}

              <div className="space-y-4">
                <div className="flex flex-wrap justify-between items-center gap-2 pt-1">
                  <h3
                    data-search-results-count={jobs.length + featuredJobs.length}
                    data-search-query={q.trim().toLowerCase()}
                    className="text-[20px] font-medium tracking-[-0.02em] text-[var(--text-primary)] font-mono tabular-nums m-0"
                  >
                    {jobs.length + featuredJobs.length === 0
                      ? (isEnglish ? 'No results' : 'Sin resultados')
                      : jobs.length === 0 && featuredJobs.length > 0
                        ? (isEnglish
                            ? `${featuredJobs.length} featured ${featuredJobs.length === 1 ? 'role' : 'roles'}`
                            : `${featuredJobs.length} ${featuredJobs.length === 1 ? 'oferta destacada' : 'ofertas destacadas'}`)
                        : (isEnglish
                            ? `${totalMatchingDisplay.toLocaleString('es-ES')} ${totalMatchingDisplay === 1 ? 'matching role' : 'matching roles'}`
                            : `${totalMatchingDisplay.toLocaleString('es-ES')} ${totalMatchingDisplay === 1 ? 'oferta encontrada' : 'ofertas encontradas'}`)}
                  </h3>
                </div>

                {(q || loc) && (
                  <div className="ledger-card p-5 border-[var(--border-accent)] bg-[var(--accent-tint)] flex flex-col md:flex-row items-center justify-between gap-4">
                    <div className="flex-1">
                      <h4 className="font-medium text-[var(--text-primary)] text-[17px] m-0">
                        {isEnglish
                          ? `Don't miss new roles ${q ? 'for ' + q : ''} ${loc ? 'in ' + loc : ''}`
                          : `No te pierdas nuevas ofertas ${q ? 'de ' + q : ''} ${loc ? 'en ' + loc : ''}`}
                      </h4>
                      <p className="text-[14px] text-[var(--text-secondary)] mt-1 m-0">
                        {isEnglish
                          ? 'Create a custom alert and receive new vacancies in your inbox.'
                          : 'Crea una alerta personalizada y recibe nuevas vacantes en tu correo.'}
                      </p>
                    </div>
                    <div className="w-full md:w-auto">
                      <SubscribeForm
                        location={loc || "España"}
                        defaultTech={q || undefined}
                        defaultLocation={loc || undefined}
                      />
                    </div>
                  </div>
                )}

                {jobs.length > 0 ? (
                  <div className="space-y-4">
                    {jobs.map((job: JobSummary, index: number) => (
                      <div key={job.id}>
                        {index === 6 && (
                          <div className="my-5">
                            <SubscribeForm
                              location={loc || "España"}
                              defaultTech={q || undefined}
                              defaultLocation={loc || undefined}
                            />
                          </div>
                        )}
                        {index === 5 && (
                          <div className="my-4">
                            <AdBanner variant="infeed" />
                          </div>
                        )}
                        {index === 15 && (
                          <div className="my-4">
                            <AdBanner variant="infeed" />
                          </div>
                        )}

                        <JobCard
                          job={job}
                          lang={lang}
                          prefetch={index < 5}
                          variant="feed"
                        />
                      </div>
                    ))}

                    <LoadMoreJobs
                      lang={lang}
                      initiallyHasMore={hasNextPage}
                      initialPage={validPage}
                      initialIds={jobs.map((j) => String(j.id))}
                      initialCursor={
                        sort !== 'salary' && !q && jobs.length > 0 && jobs[jobs.length - 1]?.created_at
                          ? {
                              createdAt: (() => {
                                const rawTs = String(jobs[jobs.length - 1].created_at ?? '');
                                return /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(rawTs)
                                  ? rawTs.slice(0, 19)
                                  : new Date(rawTs).toISOString().slice(0, 19).replace('T', ' ');
                              })(),
                              id: String(jobs[jobs.length - 1].id),
                            }
                          : null
                      }
                    />
                  </div>
                ) : featuredJobs.length > 0 ? null : (
                  <div className="space-y-6">
                    <div className="ledger-card text-center py-10 px-6 space-y-4">
                      <div className="w-11 h-11 rounded-[var(--r-md)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-[var(--text-muted)] flex items-center justify-center mx-auto">
                        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.75" d="M21 21l-4.35-4.35M10.5 18a7.5 7.5 0 100-15 7.5 7.5 0 000 15z" />
                        </svg>
                      </div>
                      <p className="text-[17px] text-[var(--text-primary)] font-medium m-0">
                        {isEnglish ? 'No offers were found matching your exact filters.' : 'No se encontraron ofertas con esa combinación exacta de filtros.'}
                      </p>
                      <p className="text-[var(--text-secondary)] text-[14px] max-w-md mx-auto leading-relaxed m-0">
                        {isEnglish
                          ? 'Relax location/salary constraints or jump directly to our main active tech hubs.'
                          : 'Relaja los criterios de ubicación o salario para ampliar resultados, o explora nuestras categorías principales.'}
                      </p>

                      <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                        <Link
                          href={isEnglish ? '/?lang=en#explorador' : '/#explorador'}
                          className="btn-primary text-[14px] min-h-[44px]"
                        >
                          {isEnglish ? 'Clear all filters' : 'Limpiar todos los filtros'}
                        </Link>
                        {loc.trim() && (
                          <Link
                            href={`/${q ? `?q=${encodeURIComponent(q)}${isEnglish ? '&lang=en' : ''}` : queryParam}#explorador`}
                            className="btn-secondary text-[14px] min-h-[44px]"
                          >
                            {isEnglish ? 'Remove location filter' : 'Quitar filtro de ubicación'}
                          </Link>
                        )}
                        {modality !== 'remoto' && (
                          <Link
                            href={`/?modality=remoto${q ? `&q=${encodeURIComponent(q)}` : ''}${isEnglish ? '&lang=en' : ''}#explorador`}
                            className="btn-secondary text-[14px] min-h-[44px]"
                          >
                            {isEnglish ? 'View 100% Remote' : 'Ver en 100% Remoto'}
                          </Link>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center justify-center gap-1.5 pt-2">
                        {[
                          { label: 'React', href: `/trabajos/react${queryParam}` },
                          { label: 'Python', href: `/trabajos/python${queryParam}` },
                          { label: 'Java', href: `/trabajos/java${queryParam}` },
                          { label: isEnglish ? 'Remote jobs' : 'Trabajo remoto', href: `/trabajo-remoto${queryParam}` },
                        ].map((chip) => (
                          <Link
                            key={chip.href}
                            href={chip.href}
                            className="text-[13px] font-mono px-3 py-1.5 rounded-full bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--accent-primary)] hover:border-[var(--border-accent)]"
                          >
                            {chip.label}
                          </Link>
                        ))}
                      </div>
                    </div>

                    {zeroResultsFallbackJobs.length > 0 && (
                      <div className="space-y-3">
                        <h3 className="text-[16px] font-medium text-[var(--text-primary)] m-0">
                          {zeroResultsRelaxMode === 'recent' && q.trim()
                            ? (isEnglish
                                ? `No exact matches for «${q.trim()}». Recent IT roles:`
                                : `No hubo coincidencias exactas para «${q.trim()}». Ofertas IT recientes:`)
                            : (isEnglish
                                ? 'You might be interested without location/salary restrictions:'
                                : 'Quizá te interese sin restricciones de ubicación o salario:')}
                        </h3>
                        <div className="space-y-3">
                          {zeroResultsFallbackJobs.map((altJob: JobSummary) => (
                            <JobCard key={`alt-${altJob.id}`} job={altJob} lang={lang} variant="feed" />
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* COL 9–12: Rail de Retención Técnico */}
            <aside className="lg:col-span-4 space-y-5">
              <div className="hidden lg:block">
                <SubscribeForm
                  location={loc || "España"}
                  defaultTech={q || undefined}
                  defaultLocation={loc || undefined}
                />
              </div>

              <PushSubscribe />

              <JobOfTheDayWidget job={jobOfTheDay} lang={lang} />

              <ReferralWidget lang={lang} />

              <TrendingTechWidget trends={trendingTech} lang={lang} />

              <AmazonBooksWidget lang={lang} />

              <RecentlyViewedList lang={lang} />

              <div className="pt-1">
                <AdBanner variant="sidebar" />
              </div>
            </aside>
          </div>
        </div>
      </section>

      {/* Paginación HTML progresiva para rastreadores y navegación sin JS (SEO-042 / CAT-009) */}
      {filteredCount > validPage * 20 && (() => {
        const nextNavParams = new URLSearchParams();
        if (q) nextNavParams.set('q', q);
        if (loc) nextNavParams.set('location', loc);
        if (minSalary) nextNavParams.set('min_salary', String(minSalary));
        if (modality) nextNavParams.set('modality', modality);
        if (dateRange) nextNavParams.set('date_range', dateRange);
        if (experience) nextNavParams.set('experience', experience);
        if (withSalary) nextNavParams.set('with_salary', '1');
        if (sort && sort !== 'recent') nextNavParams.set('sort', sort);
        if (isEnglish) nextNavParams.set('lang', 'en');
        nextNavParams.set('page', String(validPage + 1));
        return (
          <nav aria-label={isEnglish ? 'Pagination' : 'Paginación'} className="sr-only">
            <Link href={`/?${nextNavParams.toString()}`}>
              {isEnglish ? `Next page (${validPage + 1})` : `Página siguiente (${validPage + 1})`}
            </Link>
          </nav>
        );
      })()}

      {/* PANTALLA 3 — INTELIGENCIA SALARIAL Y MAPA DE STACKS (suelo --bg-canvas) */}
      <section className="bg-[var(--bg-canvas)] py-[var(--padb)] border-t border-[var(--border-subtle)]">
        <div className="wrap space-y-10">
          <div className="max-w-3xl">
            <h2 className="text-[length:var(--t-h2)] font-medium leading-[1.08] tracking-[var(--display-tracking)] text-[var(--text-primary)] m-0">
              {isEnglish ? 'Salary transparency by stack. ' : 'Transparencia salarial por stack. '}
              <span className="text-[var(--text-muted)]">
                {isEnglish ? 'Real percentiles in Spain.' : 'Percentiles reales en España.'}
              </span>
            </h2>
          </div>

          <div className="grid-12 items-start">
            {/* Col 1–5: Explicación + Matriz de 14 Stacks pSEO */}
            <div className="lg:col-span-5 space-y-6">
              <p className="text-[16px] text-[var(--text-secondary)] leading-relaxed m-0">
                {isEnglish
                  ? 'We extract required technologies, seniority and salary ranges across every indexed vacancy to publish real market benchmarks in Spain.'
                  : 'Analizamos cada vacante indexada para extraer el stack requerido, el nivel de experiencia y las bandas salariales reales en España.'}
              </p>

              <div className="flex flex-wrap gap-2">
                {[
                  { label: 'React', slug: 'react' },
                  { label: 'Angular', slug: 'angular' },
                  { label: 'Vue.js', slug: 'vue' },
                  { label: 'Node.js', slug: 'node' },
                  { label: 'Python', slug: 'python' },
                  { label: 'Java', slug: 'java' },
                  { label: 'TypeScript', slug: 'typescript' },
                  { label: 'DevOps / Cloud', slug: 'cloud' },
                  { label: 'AWS', slug: 'aws' },
                  { label: 'Docker', slug: 'docker' },
                  { label: 'PHP / Laravel', slug: 'php' },
                  { label: 'SQL', slug: 'sql' },
                  { label: 'C# / .NET', slug: 'csharp' },
                  { label: 'Flutter', slug: 'flutter' },
                ].map((tech) => (
                  <Link
                    key={tech.slug}
                    href={`/trabajos/${tech.slug}${queryParam}`}
                    className="font-mono text-[13px] font-medium min-h-[44px] inline-flex items-center px-3 py-1 rounded-[var(--r-sm)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--accent-primary)] border border-[var(--border-subtle)] hover:border-[var(--border-accent)] transition-colors"
                  >
                    {tech.label}
                  </Link>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <Link href={`/salarios${queryParam}`} className="btn-primary">
                  {isEnglish ? 'Open salary calculator →' : 'Abrir calculadora salarial →'}
                </Link>
                <Link href={`/mapa-empleo${queryParam}`} className="link-arrow text-[15px] px-2 min-h-[44px]">
                  {isEnglish ? 'Spain job map →' : 'Mapa de empleo →'}
                </Link>
              </div>
            </div>

            {/* Col 6–12: Tabla Comparador Salarial P25/P50/P75 */}
            <div className="lg:col-span-7 ledger-card p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--border-subtle)]">
                <h3 className="text-[18px] font-medium tracking-[-0.015em] text-[var(--text-primary)] m-0">
                  {isEnglish ? 'National salary benchmarks (Gross / year)' : 'Referencia salarial nacional (Bruto / año)'}
                </h3>
                <Link href={`/comparar${queryParam}`} className="link-arrow text-[14px]">
                  {isEnglish ? 'Compare stacks →' : 'Comparar stacks →'}
                </Link>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[var(--border-subtle)] font-mono text-[13px] text-[var(--text-muted)]">
                      <th className="py-2.5 pr-4 font-medium">Stack</th>
                      <th className="py-2.5 px-3 font-medium">P25 (Jr)</th>
                      <th className="py-2.5 px-3 font-medium">P50 (Mid)</th>
                      <th className="py-2.5 pl-3 font-medium text-right">P75 (Sr)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)] font-mono tabular-nums text-[14px]">
                    {topStacksBenchmarks.map((item) => {
                      const { p25, p50, p75, sampleCount, source } = item;
                      return (
                        <tr key={item.slug} className="hover:bg-[var(--bg-canvas)] transition-colors">
                          <td className="py-3 pr-4 font-sans font-medium text-[var(--text-primary)]">
                            <Link href={`/salarios/${item.slug}${queryParam}`} className="hover:text-[var(--accent-primary)] transition-colors">
                              {item.label}
                            </Link>
                            {source === 'db' && sampleCount >= 5 ? (
                              <span
                                className="ml-2 font-mono text-[11px] text-[var(--text-muted)]"
                                title={isEnglish ? `Calculated from ${sampleCount} active listings (90d)` : `Calculado sobre ${sampleCount} ofertas activas (90d)`}
                              >
                                (n={sampleCount} · 90d)
                              </span>
                            ) : (
                              <span
                                className="ml-2 font-mono text-[11px] text-[var(--text-muted)] bg-[var(--bg-subtle)] px-1.5 py-0.5 rounded-[var(--r-sm)]"
                                title={isEnglish ? 'Editorial reference estimate' : 'Estimación editorial de referencia'}
                              >
                                {isEnglish ? 'Editorial ref.' : 'Ref. editorial'}
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-3 text-[var(--text-secondary)]">{p25.toLocaleString('es-ES')}€</td>
                          <td className="py-3 px-3 font-medium text-[var(--status-emerald)]">{p50.toLocaleString('es-ES')}€</td>
                          <td className="py-3 pl-3 text-right text-[var(--text-primary)]">{p75.toLocaleString('es-ES')}€</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* PANTALLA 4 — GUÍAS E-E-A-T Y PREGUNTAS FRECUENTES (suelo --bg-surface) */}
      <section className="bg-[var(--bg-surface)] py-[var(--padb)] border-t border-[var(--border-subtle)]">
        <div className="wrap space-y-12">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <h2 className="text-[length:var(--t-h2)] font-medium leading-[1.08] tracking-[var(--display-tracking)] text-[var(--text-primary)] m-0">
              {isEnglish ? 'Career guides & methodology. ' : 'Guías de carrera y metodología. '}
              <span className="text-[var(--text-muted)]">
                {isEnglish ? 'Indexing criteria.' : 'Criterios de indexación.'}
              </span>
            </h2>
            <Link href={`/blog${queryParam}`} className="link-arrow text-[15px] shrink-0">
              {isEnglish ? 'View all guides →' : 'Ver todo el blog →'}
            </Link>
          </div>

          {lastPosts && lastPosts.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {lastPosts.map((post: any) => (
                <article key={post.slug} className="ledger-card ledger-card-interactive p-6 flex flex-col justify-between bg-[var(--bg-canvas)]">
                  <div>
                    <span className="font-mono text-[13px] font-medium text-[var(--accent-primary)]">
                      {post.category || (isEnglish ? 'Career' : 'Orientación')}
                    </span>
                    <h3 className="font-medium text-[var(--text-primary)] text-[18px] leading-snug tracking-[-0.015em] mt-2 mb-2 line-clamp-2">
                      <Link href={`/blog/${post.slug}${queryParam}`} className="hover:text-[var(--accent-primary)] transition-colors">
                        {post.title}
                      </Link>
                    </h3>
                    <p className="text-[14px] text-[var(--text-secondary)] line-clamp-3 leading-relaxed mb-4">
                      {post.excerpt}
                    </p>
                  </div>
                  <Link
                    href={`/blog/${post.slug}${queryParam}`}
                    className="link-arrow text-[14px] text-[var(--accent-primary)]"
                  >
                    {isEnglish ? 'Read article →' : 'Leer artículo →'}
                  </Link>
                </article>
              ))}
            </div>
          )}

          {/* FAQ abiertas sin acordeón (JSON-LD FAQPage intacto) */}
          <div className="border-t border-[var(--border-subtle)] pt-10 space-y-6">
            <h3 className="text-[length:var(--t-h3)] font-medium tracking-[-0.025em] text-[var(--text-primary)] m-0">
              {isEnglish ? 'Frequently asked questions' : 'Preguntas frecuentes'}
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {faqItems.map((item, idx) => (
                <div key={idx} className="ledger-card p-6 flex flex-col justify-start bg-[var(--bg-canvas)]">
                  <h4 className="font-medium text-[var(--text-primary)] text-[17px] leading-snug mb-2">
                    {item.question}
                  </h4>
                  <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed m-0">
                    {item.answer}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
