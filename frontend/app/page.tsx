import { Metadata } from "next";
import { BASE_URL , safeJsonLdString } from "@/lib/constants";
import Link from "next/link";
import pool from "@/lib/db";
import SearchFilters from "./components/SearchFilters";
import AdBanner from "@/components/AdBanner";
import SubscribeForm from "@/components/SubscribeForm";
import FeaturedJobCard from "@/components/FeaturedJobCard";
import JobCard from "@/components/JobCard";
import { getBreakUiJobs, normalizeBreakUiDataset } from "@/lib/breakUiFixtures";
import PushSubscribe from "@/components/PushSubscribe";
import { Suspense } from "react";
import { headers } from "next/headers";
import { getJobs, getFeaturedJobs, getJobsCount, getFilteredJobsCount, getJobOfTheDay, getTrendingTech } from "@/lib/jobs";
import LoadMoreJobs from "@/components/LoadMoreJobs";
import { RecentlyViewedList } from "@/components/RecentlyViewed";
import { JobOfTheDayWidget, TrendingTechWidget, ReferralWidget } from "@/components/Widgets";
import AmazonBooksWidget from "@/components/AmazonBooksWidget";
import { getLatestBlogPosts } from "@/lib/blog";
import { formatSalaryEur } from "@/lib/salary";
import { getJobSlug } from "@/lib/slug";
import { TECH_DETAILS } from "@/lib/salarios";

export const revalidate = 300; // Cache de 5 minutos para reducir consultas frecuentes a BD

type Props = {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const resolvedParams = await searchParams;
  const q = typeof resolvedParams.q === 'string' ? resolvedParams.q.trim() : '';
  const loc = typeof resolvedParams.location === 'string' ? resolvedParams.location.trim() : '';
  const page = typeof resolvedParams.page === 'string' ? parseInt(resolvedParams.page, 10) : 1;
  const isPaged = !isNaN(page) && page > 1;
  const lang = resolvedParams.lang === 'en' ? 'en' : 'es';
  const isEnglish = lang === 'en';

  let totalJobs = 0;
  if (!q && !loc) {
    totalJobs = await getJobsCount();
  } else {
    const client = await pool.connect();
    try {
      let countSql = "SELECT COUNT(*) FROM jobs WHERE is_active = TRUE AND (is_featured = FALSE OR is_featured IS NULL)";
      const countParams: any[] = [];
      let paramIdx = 1;
      if (q) {
        countSql += ` AND (title LIKE $${paramIdx} OR company LIKE $${paramIdx} OR description_snippet LIKE $${paramIdx})`;
        countParams.push(`%${q}%`);
        paramIdx++;
      }
      if (loc) {
        countSql += ` AND location LIKE $${paramIdx}`;
        countParams.push(`%${loc}%`);
      }
      const countRes = await client.query(countSql, countParams);
      totalJobs = parseInt(countRes.rows[0].count || '0', 10);
    } catch {
      totalJobs = 500;
    } finally {
      client.release();
    }
  }

  const limit = 20;
  const hasNextPage = page * limit < totalJobs;

  const metadata: Metadata = {};

  // Las páginas paginadas no deben indexarse (evitar contenido duplicado)
  if (isPaged) {
    metadata.robots = { index: false, follow: true };
  }

  // Mapa de tecnologías conocidas a sus slugs de ruta programática
  const KNOWN_TECH_SLUGS: Record<string, string> = {
    'react': 'react', 'angular': 'angular', 'vue': 'vue', 'node': 'node', 'node.js': 'node',
    'python': 'python', 'java': 'java', 'php': 'php', 'c#': 'csharp', 'ruby': 'ruby',
    'go': 'go', 'javascript': 'javascript', 'typescript': 'typescript', 'aws': 'aws',
    'docker': 'docker', 'kubernetes': 'kubernetes', 'backend': 'backend', 'frontend': 'frontend',
    'data': 'data', 'cloud': 'cloud', 'mobile': 'mobile', 'nextjs': 'nextjs', 'next.js': 'nextjs',
    'flutter': 'flutter', 'kotlin': 'kotlin', 'swift': 'swift', 'sql': 'sql',
    'fullstack': 'fullstack', 'devops': 'cloud', 'cybersecurity': 'cybersecurity',
  };
  const KNOWN_CITY_SLUGS: Record<string, string> = {
    'madrid': 'madrid', 'barcelona': 'barcelona', 'valencia': 'valencia', 'sevilla': 'sevilla',
    'bilbao': 'bilbao', 'malaga': 'malaga', 'málaga': 'malaga', 'zaragoza': 'zaragoza',
    'alicante': 'alicante', 'granada': 'granada', 'remoto': 'remoto', 'remote': 'remoto',
    'teletrabajo': 'remoto',
  };

  const queryParam = isEnglish ? '&lang=en' : '';
  let canonicalUrl = `${BASE_URL}/`;

  if (q || loc) {
    const techSlug = KNOWN_TECH_SLUGS[q.toLowerCase().trim()];
    const citySlug = KNOWN_CITY_SLUGS[loc.toLowerCase().trim()];

    if (techSlug) {
      // La búsqueda coincide con una tecnología conocida: apuntar a la página programática canónica
      let sectorSlug = '';
      if (citySlug) {
        sectorSlug = citySlug === 'remoto'
          ? `${techSlug}-remoto`
          : `${techSlug}-en-${citySlug}`;
      } else {
        sectorSlug = techSlug;
      }
      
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
      return metadata;
    } else {
      // Búsqueda libre sin tecnología conocida: canonical apunta a la home para no desperdiciar crawl budget
      // y se marca la página como no indexable para evitar que Google indexe queries basura/spam.
      canonicalUrl = isEnglish ? `${BASE_URL}/?lang=en` : `${BASE_URL}/`;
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
      return metadata;
    }
  } else if (isEnglish) {
    canonicalUrl = `${BASE_URL}/en`;
  }

  const baseLangUrl = `${BASE_URL}/`;

  const metadataAlternates: any = {
    canonical: canonicalUrl,
    languages: {
      'es-ES': baseLangUrl,
      'en': `${BASE_URL}/en`,
      'x-default': baseLangUrl,
    },
    types: {
      'application/rss+xml': `${BASE_URL}/feed.xml`,
    },
  };

  metadata.alternates = metadataAlternates;

  if (!q && !loc) {
    if (isPaged) {
      metadata.title = isEnglish ? `Page ${page} | IT Job Portal` : `Página ${page} | Portal Trabajo IT`;
      metadata.alternates = {
        canonical: isEnglish ? `${BASE_URL}/en?page=${page}` : `${BASE_URL}/?page=${page}`,
        languages: {
          'es-ES': `${BASE_URL}/`,
          'en': `${BASE_URL}/en`,
          'x-default': `${BASE_URL}/`,
        },
        types: {
          'application/rss+xml': `${BASE_URL}/feed.xml`,
        },
      };
      return metadata;
    }
    return metadata;
  }

  let titleText = isEnglish ? 'Job Offers' : 'Ofertas de Empleo';
  if (q) {
    titleText += isEnglish ? ` for ${q}` : ` de ${q}`;
  }
  if (loc) {
    const formattedLoc = loc.charAt(0).toUpperCase() + loc.slice(1);
    titleText += isEnglish ? ` in ${formattedLoc}` : ` en ${formattedLoc}`;
  }
  if (isPaged) {
    titleText += isEnglish ? ` - Page ${page}` : ` - Página ${page}`;
  }

  const descText = isEnglish
    ? `Find the best IT job offers and vacancies ${q ? `for ${q}` : ''} ${loc ? `in ${loc}` : ''} in Spain updated today.${isPaged ? ` (Page ${page})` : ''}`
    : `Encuentra las mejores ofertas de trabajo y vacantes${q ? ` de ${q}` : ''}${loc ? ` en ${loc}` : ''} en España actualizadas hoy.${isPaged ? ` (Página ${page})` : ''}`;

  metadata.title = isEnglish ? `${titleText} | IT Job Portal` : `${titleText} | Portal Trabajo IT`;
  metadata.description = descText;
  metadata.openGraph = {
    title: isEnglish ? `${titleText} | IT Job Portal` : `${titleText} | Portal Trabajo IT`,
    description: descText,
    url: canonicalUrl,
  };
  metadata.twitter = {
    card: 'summary_large_image',
    title: isEnglish ? `${titleText} | IT Job Portal` : `${titleText} | Portal Trabajo IT`,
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
  const reqHeaders = await headers();
  const nonce = reqHeaders.get('x-nonce') || undefined;
  let lang: 'es' | 'en' = resolvedParams.lang === 'en' ? 'en' : resolvedParams.lang === 'es' ? 'es' : 'es';
  if (resolvedParams.lang !== 'en' && resolvedParams.lang !== 'es') {
    const acceptLang = (reqHeaders.get('accept-language') || '').toLowerCase();
    if (acceptLang.split(',')[0]?.trim().startsWith('en')) {
      lang = 'en';
    }
  }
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

  // Carga de datos concurrentes en el servidor
  const [rawJobs, featuredJobs, totalJobs, filteredCount, jobOfTheDay, trendingTech, lastPosts] = await Promise.all([
    getJobs(filters, validPage),
    getFeaturedJobs(filters),
    getJobsCount(),
    getFilteredJobsCount(filters),
    getJobOfTheDay(),
    getTrendingTech(),
    getLatestBlogPosts(3),
  ]);

  const isDevBreakUi = process.env.NODE_ENV === 'development' && resolvedParams?.debug === 'break-ui';
  const breakUiKey = isDevBreakUi
    ? normalizeBreakUiDataset(typeof resolvedParams?.data === 'string' ? resolvedParams.data : undefined)
    : 'demo';
  const jobs = isDevBreakUi && breakUiKey !== 'demo' ? getBreakUiJobs(breakUiKey, rawJobs) : rawJobs;
  const displayCount = isDevBreakUi && breakUiKey !== 'demo' ? jobs.length : filteredCount;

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

  const queryParam = isEnglish ? '?lang=en' : '';
  const isPaged = validPage > 1;
  const hasNextPage = jobs.length === 20;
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

  // Muestra para el app-frame del Hero Split (hasta 3 ofertas reales)
  const heroPreviewJobs = [...featuredJobs.slice(0, 1), ...jobs].slice(0, 3);
  const topStacksBenchmarks = ['react', 'node', 'python', 'aws', 'go']
    .map((slug) => ({ slug, ...TECH_DETAILS[slug] }))
    .filter((item) => Boolean(item.label));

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
        nonce={nonce}
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(websiteJsonLd) }}
      />
      <script
        nonce={nonce}
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(organizationJsonLd) }}
      />
      <script
        nonce={nonce}
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(faqJsonLd) }}
      />

      {!hasSearchOrPage ? (
        /* PANTALLA 1 — HERO SPLIT 100svh (Modo Persuade, suelo --bg-canvas) */
        <section className="min-h-[100svh] bg-[var(--bg-canvas)] pt-[calc(var(--nav)+32px)] pb-[var(--padb)] flex items-center">
          <div className="wrap">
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

                <h1 className="text-[var(--t-h1)] font-medium leading-[1.02] tracking-[var(--display-tracking-xl)] text-[var(--text-primary)] m-0">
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

                <p className="text-[var(--t-lead)] text-[var(--text-secondary)] leading-[1.55] max-w-[40ch] m-0">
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
                  {/* Barra de búsqueda rápida simulada con salto directo al explorador */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[var(--border-subtle)]">
                    <a
                      href="#explorador"
                      className="flex-1 min-h-[44px] px-3.5 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-strong)] flex items-center justify-between text-[14px] text-[var(--text-muted)] hover:border-[var(--accent-primary)] transition-colors"
                    >
                      <span className="flex items-center gap-2.5 truncate">
                        <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.75" d="M21 21l-4.35-4.35M10.5 18a7.5 7.5 0 100-15 7.5 7.5 0 000 15z" />
                        </svg>
                        <span className="truncate">
                          {isEnglish ? 'Role, stack or city (React, Go, Remote...)' : 'Cargo, stack o ciudad (React, Go, Remoto...)'}
                        </span>
                      </span>
                      <kbd className="hidden sm:inline-flex items-center justify-center min-w-[24px] px-1.5 py-0.5 text-[13px] font-mono bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-[var(--r-sm)] text-[var(--text-muted)]">
                        /
                      </kbd>
                    </a>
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
                          className="font-mono text-[13px] font-medium px-2.5 min-h-[36px] inline-flex items-center rounded-[var(--r-sm)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] border border-[var(--border-subtle)] hover:border-[var(--border-accent)] hover:text-[var(--accent-primary)] transition-colors"
                        >
                          {chip.label}
                        </Link>
                      ))}
                    </div>
                  </div>

                  {/* Filas reales en vivo */}
                  <div className="divide-y divide-[var(--border-subtle)]">
                    {heroPreviewJobs.map((previewJob: any, idx: number) => {
                      const previewSlug = previewJob.id ? getJobSlug(previewJob) : '';
                      const previewUrl = previewJob.id ? `/job/${previewSlug}${queryParam}` : previewJob.url_source || '#explorador';
                      const previewTitle = isEnglish ? previewJob.title : (previewJob.title_es || previewJob.title);
                      const { text: previewSalary, isKnown } = formatSalaryEur(previewJob, { isEnglish });

                      return (
                        <Link
                          key={previewJob.id || idx}
                          href={previewUrl}
                          className="group relative flex flex-col sm:flex-row sm:items-center justify-between gap-2 py-3.5 px-2 hover:bg-[var(--bg-canvas)] rounded-[var(--r-sm)] transition-colors"
                        >
                          {previewJob.is_featured && (
                            <span aria-hidden="true" className="absolute left-0 top-2 bottom-2 w-[3px] rounded-full bg-[var(--status-amber)]" />
                          )}
                          <div className={`min-w-0 flex-1 ${previewJob.is_featured ? 'pl-2.5' : ''}`}>
                            <div className="flex items-center gap-2">
                              {previewJob.is_featured && (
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
                <h1 className="text-[var(--t-h2)] font-medium leading-[1.08] tracking-[var(--display-tracking)] text-[var(--text-primary)] m-0">
                  {q
                    ? (isEnglish ? `Roles for ${q}` : `Ofertas de ${q}`)
                    : loc
                      ? (isEnglish ? `Tech roles in ${loc}` : `Empleo IT en ${loc}`)
                      : (isEnglish ? 'All tech roles in Spain' : 'Todas las ofertas IT en España')}
                </h1>
              </div>
              <span className="font-mono tabular-nums text-[14px] text-[var(--text-secondary)]">
                {displayCount.toLocaleString('es-ES')}{' '}
                {isEnglish
                  ? displayCount === 1 ? 'matching role' : 'matching roles'
                  : displayCount === 1 ? 'vacante encontrada' : 'vacantes encontradas'}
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
              <h2 className="text-[var(--t-h2)] font-medium leading-[1.08] tracking-[var(--display-tracking)] text-[var(--text-primary)] m-0">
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
                  <div className="flex items-center gap-2 font-mono text-[13px] font-medium text-[var(--status-amber)]">
                    <span className="w-2 h-2 rounded-full bg-[var(--status-amber)]" aria-hidden="true" />
                    <span>{isEnglish ? 'Featured roles' : 'Ofertas destacadas'}</span>
                  </div>
                  <div className="grid grid-cols-1 gap-4">
                    {featuredJobs.map((job: any) => (
                      <FeaturedJobCard key={job.id} job={job} lang={lang} />
                    ))}
                  </div>
                </div>
              )}

              <AdBanner variant="inline" />

              <div className="space-y-4">
                <div className="flex flex-wrap justify-between items-center gap-2 pt-1">
                  <h3
                    data-search-results-count={jobs.length}
                    className="text-[20px] font-medium tracking-[-0.02em] text-[var(--text-primary)] font-mono tabular-nums m-0"
                  >
                    {jobs.length === 0
                      ? (isEnglish ? 'No results' : 'Sin resultados')
                      : (isEnglish
                          ? `${displayCount.toLocaleString('es-ES')} ${displayCount === 1 ? 'matching role' : 'matching roles'}`
                          : `${displayCount.toLocaleString('es-ES')} ${displayCount === 1 ? 'oferta encontrada' : 'ofertas encontradas'}`)}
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
                    {jobs.map((job: any, index: number) => (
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

                    <LoadMoreJobs lang={lang} initiallyHasMore={hasNextPage} />
                  </div>
                ) : (
                  <div className="ledger-card text-center py-14 px-6">
                    <div className="w-11 h-11 rounded-[var(--r-md)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-[var(--text-muted)] flex items-center justify-center mx-auto mb-3">
                      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.75" d="M21 21l-4.35-4.35M10.5 18a7.5 7.5 0 100-15 7.5 7.5 0 000 15z" />
                      </svg>
                    </div>
                    <p className="text-[17px] text-[var(--text-primary)] font-medium">
                      {isEnglish ? 'No offers were found matching your criteria.' : 'No se encontraron ofertas con esos filtros.'}
                    </p>
                    <p className="text-[var(--text-secondary)] mt-1.5 text-[14px] max-w-sm mx-auto leading-relaxed">
                      {isEnglish
                        ? 'Try clearing some filters or searching for general keywords like React, Node or Python.'
                        : 'Intenta limpiar algunos filtros avanzados o buscar términos generales como React, Java o Python.'}
                    </p>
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

      {/* Paginación HTML progresiva para rastreadores y navegación sin JS (SEO-042) */}
      {totalJobs > validPage * 20 && (
        <nav aria-label={isEnglish ? 'Pagination' : 'Paginación'} className="sr-only">
          <Link href={`/?page=${validPage + 1}${isEnglish ? '&lang=en' : ''}`}>
            {isEnglish ? `Next page (${validPage + 1})` : `Página siguiente (${validPage + 1})`}
          </Link>
        </nav>
      )}

      {/* PANTALLA 3 — INTELIGENCIA SALARIAL Y MAPA DE STACKS (suelo --bg-canvas) */}
      <section className="bg-[var(--bg-canvas)] py-[var(--padb)] border-t border-[var(--border-subtle)]">
        <div className="wrap space-y-10">
          <div className="max-w-3xl">
            <h2 className="text-[var(--t-h2)] font-medium leading-[1.08] tracking-[var(--display-tracking)] text-[var(--text-primary)] m-0">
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
                    className="font-mono text-[13px] font-medium min-h-[36px] inline-flex items-center px-3 py-1 rounded-[var(--r-sm)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--accent-primary)] border border-[var(--border-subtle)] hover:border-[var(--border-accent)] transition-colors"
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
                      const p25 = Math.round(item.baseAvg * 0.72);
                      const p50 = item.baseAvg;
                      const p75 = Math.round(item.baseAvg * 1.38);
                      return (
                        <tr key={item.slug} className="hover:bg-[var(--bg-canvas)] transition-colors">
                          <td className="py-3 pr-4 font-sans font-medium text-[var(--text-primary)]">
                            <Link href={`/salarios/${item.slug}${queryParam}`} className="hover:text-[var(--accent-primary)] transition-colors">
                              {item.label}
                            </Link>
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
            <h2 className="text-[var(--t-h2)] font-medium leading-[1.08] tracking-[var(--display-tracking)] text-[var(--text-primary)] m-0">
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
            <h3 className="text-[var(--t-h3)] font-medium tracking-[-0.025em] text-[var(--text-primary)] m-0">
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
