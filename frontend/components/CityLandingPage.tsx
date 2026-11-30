import pool from "@/lib/db";
import JobCard from "@/components/JobCard";
import SubscribeForm from "@/components/SubscribeForm";
import PushSubscribe from "@/components/PushSubscribe";
import AdBanner from "@/components/AdBanner";
import Link from "next/link";
import { Metadata } from "next";
import { BASE_URL, safeJsonLdString } from "@/lib/constants";
import { getJobSlug } from "@/lib/slug";
import Breadcrumbs from "@/components/Breadcrumbs";

export const revalidate = 3600; // Cache de 1 hora

interface Props {
  citySlug: string;
  cityName: string;
  searchParams: { [key: string]: string | string[] | undefined };
  locale?: 'es' | 'en' | 'ca' | 'eu';
}

// 1. Obtener ofertas locales con paginación
async function getCityJobs(city: string, page: number = 1) {
  const limit = 20;
  const offset = (page - 1) * limit;
  const client = await pool.connect();
  try {
    const sql = `
      SELECT id, title, title_es, company, location, salary, created_at, url_source, description_snippet, category, is_featured FROM jobs 
      WHERE is_active = TRUE 
        AND location ILIKE $1
      ORDER BY created_at DESC 
      LIMIT $2 OFFSET $3
    `;
    const result = await client.query(sql, [`%${city}%`, limit, offset]);
    return result.rows;
  } catch (error) {
    console.error(`Error fetching jobs for ${city}:`, error);
    return [];
  } finally {
    client.release();
  }
}

// 2. Obtener estadísticas locales
async function getCityStats(city: string) {
  const client = await pool.connect();
  try {
    const totalRes = await client.query(`
      SELECT COUNT(*) as count
      FROM jobs 
      WHERE is_active = TRUE 
        AND location ILIKE $1
    `, [`%${city}%`]);
    
    // Calcular salario medio en la ciudad
    const salaryRes = await client.query(`
      SELECT AVG((salary_min + salary_max) / 2) as avg_sal
      FROM jobs
      WHERE is_active = TRUE
        AND location ILIKE $1
        AND salary_min IS NOT NULL
        AND salary_max IS NOT NULL
        AND salary_min >= 12000
        AND salary_max <= 150000
    `, [`%${city}%`]);
    
    const count = parseInt(totalRes.rows[0]?.count || '0', 10);
    const avgSalary = salaryRes.rows[0]?.avg_sal ? Math.round(parseFloat(salaryRes.rows[0].avg_sal)) : null;

    return {
      total: count,
      avgSalary: avgSalary
    };
  } catch (error) {
    console.error(`Error fetching stats for ${city}:`, error);
    return { total: 0, avgSalary: null };
  } finally {
    client.release();
  }
}

// 3. Editorial dinámico por ciudad
function getCityEditorial(cityName: string, totalCount: number, averageSalary: number | null, isEnglish: boolean) {
  if (isEnglish) {
    const salaryText = averageSalary 
      ? `The estimated average tech salary in ${cityName} is ${averageSalary.toLocaleString('es-ES')}€ gross per year, showing a highly competitive job market.`
      : `Tech salaries in ${cityName} vary widely depending on experience, seniority, and specific roles.`;
      
    return (
      <div className="text-[var(--text-secondary)] leading-relaxed text-[14px] md:text-[15px] space-y-4">
        <p>
          Are you looking for job opportunities in the technology sector in <strong className="text-[var(--text-primary)] font-medium">{cityName}</strong>? You have come to the right place. {cityName} is one of the main tech hubs in southern Europe, hosting thousands of startups, multinational corporate offices, and software development agencies.
        </p>
        <p>
          Currently, our portal lists <strong className="text-[var(--text-primary)] font-medium">{totalCount} active job offers</strong> in this region. {salaryText} The local tech ecosystem stands out for its high demand in roles like Software Engineers (React, Node, Java, Python), DevOps Specialists, Cloud Architects, and Data Scientists.
        </p>
        <p>
          Whether you are looking for an on-site position in a modern tech office, a hybrid schedule with flexible hours, or a local team, we update our job board every 6 hours to bring you the latest hiring options. Explore the listings below and apply today to boost your career.
        </p>
      </div>
    );
  }

  const salaryText = averageSalary 
    ? `El salario medio tecnológico estimado en ${cityName} se sitúa en los ${averageSalary.toLocaleString('es-ES')}€ brutos anuales, reflejando un mercado laboral dinámico y competitivo.`
    : `Las bandas salariales en la provincia de ${cityName} varían de forma importante según los niveles de experiencia, perfiles y las tecnologías solicitadas.`;

  return (
    <div className="text-[var(--text-secondary)] leading-relaxed text-[14px] md:text-[15px] space-y-4">
      <p>
        ¿Estás buscando dar el siguiente salto en tu carrera tecnológica en la zona de <strong className="text-[var(--text-primary)] font-medium">{cityName}</strong>? Has llegado al portal idóneo. {cityName} se consolida año tras año como uno de los motores de empleo e innovación del sector tecnológico nacional, concentrando un gran tejido de startups innovadoras y sedes de grandes multinacionales.
      </p>
      <p>
        Actualmente recopilamos un total de <strong className="text-[var(--text-primary)] font-medium">{totalCount} ofertas de empleo activas</strong> en la región. {salaryText} El ecosistema local destaca por una alta demanda en especialidades como Ingeniería de Software (React, Node, Java, Python), perfiles DevOps/Cloud, administradores de sistemas y analistas de datos.
      </p>
      <p>
        Tanto si buscas un puesto 100% presencial en oficinas modernas en el centro de la ciudad, un modelo híbrido flexible con teletrabajo o un proyecto estable a largo plazo, actualizamos nuestros listados cada 6 horas para que no te pierdas nada. Te invitamos a explorar las vacantes disponibles abajo y postularte hoy mismo.
      </p>
    </div>
  );
}

export default async function CityLandingPage({ citySlug, cityName, searchParams, locale }: Props) {
  const page = typeof searchParams.page === 'string' ? parseInt(searchParams.page, 10) : 1;
  const validPage = isNaN(page) || page < 1 ? 1 : page;
  const lang = locale || (searchParams.lang === 'en' ? 'en' : 'es');
  const isEnglish = lang === 'en';
  const isCatalan = lang === 'ca';
  const isBasque = lang === 'eu';

  const [jobs, stats] = await Promise.all([
    getCityJobs(cityName, validPage),
    getCityStats(cityName),
  ]);

  const queryParam = isEnglish ? '?lang=en' : '';
  const isPaged = validPage > 1;
  const hasNextPage = jobs.length === 20; // 20 por página
  const prevUrl = isPaged ? `${BASE_URL}/trabajo-${citySlug}${validPage > 2 ? `?page=${validPage - 1}` : ''}${isEnglish ? (validPage > 2 ? '&lang=en' : '?lang=en') : ''}` : null;
  const nextUrl = hasNextPage ? `${BASE_URL}/trabajo-${citySlug}?page=${validPage + 1}${isEnglish ? '&lang=en' : ''}` : null;

  const breadcrumbItems = [
    { label: isEnglish ? 'Home' : 'Inicio', href: isEnglish ? '/?lang=en' : '/' },
    { label: isEnglish ? 'Jobs' : 'Trabajos', href: `/trabajos/informatica-tecnologia${queryParam}` },
    { label: isEnglish ? `Jobs in ${cityName}` : `Empleo en ${cityName}` }
  ];

  const breadcrumbJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: breadcrumbItems.map((item, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: item.label,
      item: item.href ? `${BASE_URL}${item.href}` : undefined
    }))
  };

  const faqItems = [
    {
      question: isEnglish 
        ? `Are there active job offers in ${cityName} currently?` 
        : `¿Hay ofertas de empleo en ${cityName} actualmente?`,
      answer: isEnglish 
        ? `Yes, currently we have ${stats.total} active job offers in ${cityName} on our portal. You can find opportunities in frontend, backend, data, and cloud.` 
        : `Sí, actualmente contamos con ${stats.total} ofertas de trabajo activas en ${cityName} y alrededores en nuestro portal. Puedes filtrar y encontrar vacantes de frontend, backend, sistemas y datos.`
    },
    stats.avgSalary ? {
      question: isEnglish 
        ? `What is the average tech salary in ${cityName}?` 
        : `¿Cuál es el salario medio tecnológico en ${cityName}?`,
      answer: isEnglish 
        ? `The estimated average salary for a tech professional in ${cityName} is approximately ${stats.avgSalary.toLocaleString('es-ES')}€ gross per year, calculated based on active offers that specify a salary range.` 
        : `El salario medio estimado para un profesional tecnológico en la zona de ${cityName} es de aproximadamente ${stats.avgSalary.toLocaleString('es-ES')}€ brutos anuales, obtenido de las ofertas que publican sueldo.`
    } : null,
    {
      question: isEnglish 
        ? `Which tech profiles are most demanded in ${cityName}?` 
        : `¿Qué perfiles tecnológicos son los más buscados en ${cityName}?`,
      answer: isEnglish 
        ? `The most sought-after profiles include software developers (React, TypeScript, Java), DevOps engineers, system administrators, and QA specialists.` 
        : `Entre los perfiles más demandados en ${cityName} se encuentran desarrolladores de software (React, TypeScript, Java), ingenieros cloud, DevOps, y perfiles de análisis de datos.`
    }
  ].filter(Boolean) as { question: string; answer: string }[];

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

  const itemListJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: isEnglish ? `Tech Jobs in ${cityName}` : `Ofertas de empleo IT en ${cityName}`,
    description: isEnglish
      ? `Active technology job openings in ${cityName}.`
      : `Listado de vacantes tecnológicas activas en ${cityName}.`,
    numberOfItems: jobs.length,
    itemListElement: jobs.map((job: any, idx: number) => ({
      '@type': 'ListItem',
      position: idx + 1,
      url: `${BASE_URL}/job/${getJobSlug(job)}`,
      name: `${job.title_es || job.title}${job.company ? ` - ${job.company}` : ''}`,
    })),
  };

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] font-sans">
      {prevUrl && <link rel="prev" href={prevUrl} />}
      {nextUrl && <link rel="next" href={nextUrl} />}
      <link 
        rel="alternate" 
        type="application/rss+xml" 
        title={`Portal Trabajo IT — Feed de Empleo en ${cityName}`} 
        href={`${BASE_URL}/feed.xml?location=${encodeURIComponent(cityName)}`} 
      />
      
      <script 
        type="application/ld+json" 
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(breadcrumbJsonLd) }} 
      />
      <script 
        type="application/ld+json" 
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(faqJsonLd) }} 
      />
      <script 
        type="application/ld+json" 
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(itemListJsonLd) }} 
      />

      {/* Cabecera Operativa Compacta */}
      <header className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] pt-[calc(var(--nav)+24px)] pb-8">
        <div className="wrap space-y-5">
          <Breadcrumbs items={breadcrumbItems} />

          <div className="max-w-3xl space-y-2.5">
            <span className="font-mono text-[13px] font-medium text-[var(--accent-primary)] block">
              {isEnglish ? `TECH HUB · ${cityName.toUpperCase()}` : isCatalan ? `FEINA TECH · ${cityName.toUpperCase()}` : isBasque ? `LANAK · ${cityName.toUpperCase()}` : `EMPLEO TECH · ${cityName.toUpperCase()}`}
            </span>
            <h1 className="text-[var(--t-h2)] font-medium leading-[1.08] tracking-[var(--display-tracking)] text-[var(--text-primary)] m-0">
              {isEnglish
                ? `Tech and programming jobs in ${cityName}`
                : isCatalan
                ? `Feina d'informàtica i desenvolupament a ${cityName}`
                : isBasque
                ? `Informatika eta garapen lanak hemen: ${cityName}`
                : `Trabajo de informática y desarrollo en ${cityName}`}
            </h1>
            <p className="text-[16px] text-[var(--text-secondary)] leading-relaxed m-0">
              {isEnglish
                ? `Active roles in React, Python, Java, DevOps, Cloud, and Data in ${cityName}. Updated every 6 hours.`
                : isCatalan
                ? `Ofertes de programació, sistemes, dades i núvol a ${cityName}. Actualitzades cada 6 hores.`
                : isBasque
                ? `Programazio, sistema, datu eta hodeiko lan-eskaintzak ${cityName}n. 6 orduro eguneratua.`
                : `Vacantes activas de programación, sistemas, datos y cloud en ${cityName}. Actualizadas cada 6 horas.`}
            </p>
          </div>

          {/* Banda de Resumen de Mercado en 1 fila (4 celdas) */}
          <div className="grid grid-cols-2 lg:grid-cols-4 border border-[var(--border-subtle)] rounded-[var(--r-md)] bg-[var(--bg-canvas)] divide-y lg:divide-y-0 lg:divide-x divide-[var(--border-subtle)]">
            <div className="p-4">
              <span className="block font-mono text-[13px] text-[var(--text-muted)]">
                {isEnglish ? 'Active roles' : isCatalan ? 'Vacants actives' : isBasque ? 'Lanpostu aktiboak' : 'Vacantes activas'}
              </span>
              <span className="font-mono tabular-nums text-[22px] font-medium text-[var(--text-primary)]">
                {stats.total.toLocaleString('es-ES')}
              </span>
            </div>
            <div className="p-4">
              <span className="block font-mono text-[13px] text-[var(--text-muted)]">
                {isEnglish ? 'Estimated avg salary' : isCatalan ? 'Salari mitjà estimat' : isBasque ? 'Batez besteko soldata' : 'Salario medio estimado'}
              </span>
              <span className="font-mono tabular-nums text-[22px] font-medium text-[var(--status-emerald)]">
                {stats.avgSalary ? `${stats.avgSalary.toLocaleString('es-ES')}€` : '38.500€'}
              </span>
            </div>
            <div className="p-4">
              <span className="block font-mono text-[13px] text-[var(--text-muted)]">
                {isEnglish ? 'Hub' : 'Localización'}
              </span>
              <span className="font-mono text-[18px] font-medium text-[var(--text-primary)] truncate block">
                {cityName}
              </span>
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

      {/* Enlaces Rápidos a Tecnologías de esta ciudad (Interlinking SEO) */}
      <section className="wrap pt-8 pb-4 space-y-4">
        <div className="max-w-3xl">
          <h2 className="text-[20px] font-medium tracking-[-0.02em] text-[var(--text-primary)] m-0">
            {isEnglish ? `Search jobs in ${cityName} by stack` : `Buscar empleo en ${cityName} por tecnología`}
          </h2>
          <p className="text-[14px] text-[var(--text-secondary)] mt-1 mb-0">
            {isEnglish
              ? `Direct listings for the most requested technical profiles in ${cityName}.`
              : `Acceso directo a las especialidades más demandadas en el mercado informático de ${cityName}.`}
          </p>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            { name: 'React', slug: 'react', tag: 'FE' },
            { name: 'Node.js', slug: 'node', tag: 'BE' },
            { name: 'Python', slug: 'python', tag: 'PY' },
            { name: 'TypeScript', slug: 'typescript', tag: 'TS' },
            { name: 'Java', slug: 'java', tag: 'JV' },
            { name: 'DevOps', slug: 'devops', tag: 'OPS' },
            { name: 'Backend', slug: 'backend', tag: 'API' },
            { name: 'Frontend', slug: 'frontend', tag: 'UI' },
          ].map((tech) => (
            <Link
              key={tech.slug}
              href={`/trabajos/${tech.slug}-en-${citySlug}${queryParam}`}
              className="ledger-card ledger-card-interactive flex items-center gap-3 p-3.5 min-h-[52px] group"
            >
              <span className="w-9 h-9 rounded-[var(--r-sm)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)] font-mono text-[13px] font-medium text-[var(--accent-primary)] flex items-center justify-center shrink-0">
                {tech.tag}
              </span>
              <span className="text-[14px] font-medium text-[var(--text-primary)] group-hover:text-[var(--accent-primary)] transition-colors">
                {tech.name}
              </span>
            </Link>
          ))}
        </div>
      </section>

      {/* Layout Principal de Contenido */}
      <div className="wrap py-8 border-t border-[var(--border-subtle)] mt-4">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Columna de Ofertas */}
          <div className="lg:col-span-8 space-y-6">
            {/* Editorial por Ciudad */}
            <div className="ledger-card p-6 md:p-7">
              <h2 className="text-[18px] font-medium tracking-[-0.015em] text-[var(--text-primary)] mb-2.5 mt-0">
                {isEnglish ? `The tech job market in ${cityName}` : `El mercado laboral tecnológico en ${cityName}`}
              </h2>
              <div className="text-[14px] text-[var(--text-secondary)] leading-relaxed">
                {getCityEditorial(cityName, stats.total, stats.avgSalary, isEnglish)}
              </div>
            </div>

            <h3 className="text-[18px] font-medium tracking-[-0.015em] text-[var(--text-primary)] pt-1 m-0">
              {isEnglish ? `Recent tech offers in ${cityName}` : `Ofertas de empleo IT recientes en ${cityName}`}
            </h3>
            
            {jobs && jobs.length > 0 ? (
              <>
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {jobs.flatMap((job: any, index: number) => {
                    const card = <JobCard key={job.id} job={job} lang={lang} prefetch={index < 5} />;
                    if (index === 3) {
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

                {/* Controles de Paginación */}
                <div className="flex justify-between items-center pt-6 border-t border-[var(--border-subtle)]">
                  {validPage > 1 ? (
                    <Link
                      href={`/trabajo-${citySlug}?page=${validPage - 1}${isEnglish ? '&lang=en' : ''}`}
                      className="ui-card ui-card-interactive ui-btn-press px-4 py-2 rounded-lg text-xs font-medium text-[var(--text-primary)]"
                    >
                      {isEnglish ? '← Previous' : '← Anterior'}
                    </Link>
                  ) : (
                    <div />
                  )}
                  <span className="font-mono tabular-nums text-xs text-[var(--text-muted)]">
                    {isEnglish ? `Page ${validPage}` : `Página ${validPage}`}
                  </span>
                  {jobs.length === 20 ? (
                    <Link
                      href={`/trabajo-${citySlug}?page=${validPage + 1}${isEnglish ? '&lang=en' : ''}`}
                      className="ui-card ui-card-interactive ui-btn-press px-4 py-2 rounded-lg text-xs font-medium text-[var(--text-primary)]"
                    >
                      {isEnglish ? 'Next →' : 'Siguiente →'}
                    </Link>
                  ) : (
                    <div />
                  )}
                </div>
              </>
            ) : (
              <div className="ui-card text-center py-16 px-6 rounded-xl">
                <div className="w-10 h-10 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-[var(--text-muted)] flex items-center justify-center mx-auto mb-3">
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.75" d="M21 21l-4.35-4.35M10.5 18a7.5 7.5 0 100-15 7.5 7.5 0 000 15z" />
                  </svg>
                </div>
                <h3 className="text-base font-semibold text-[var(--text-primary)]">
                  {isEnglish ? 'No job offers available right now' : `No hay ofertas de empleo en ${cityName} ahora mismo`}
                </h3>
                <p className="text-xs text-[var(--text-secondary)] mt-1">
                  {isEnglish ? 'Check back soon for new openings.' : 'Vuelve más tarde para ver nuevas ofertas publicadas.'}
                </p>
                <Link href={isEnglish ? '/?lang=en' : '/'} className="inline-block mt-5 text-xs font-medium text-[var(--accent-primary)] hover:underline">
                  {isEnglish ? 'Go back to main search →' : 'Volver al buscador principal →'}
                </Link>
              </div>
            )}

            {/* FAQ Visual para SEO y E-E-A-T */}
            {faqItems.length > 0 && (
              <div className="ui-card p-6 md:p-7 rounded-xl mt-8">
                <h2 className="text-lg font-semibold tracking-tight text-[var(--text-primary)] mb-5">
                  {isEnglish ? `Frequently Asked Questions about ${cityName} IT Jobs` : `Preguntas Frecuentes sobre el Empleo IT en ${cityName}`}
                </h2>
                <div className="space-y-5 divide-y divide-[var(--border-subtle)]">
                  {faqItems.map((item, idx) => (
                    <div key={idx} className={idx > 0 ? "pt-4" : ""}>
                      <h3 className="text-sm font-semibold text-[var(--text-primary)] mb-1.5">{item.question}</h3>
                      <p className="text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed m-0">{item.answer}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

          </div>

          {/* Sidebar */}
          <aside className="lg:col-span-4 space-y-5 lg:sticky lg:top-[88px]">
            <SubscribeForm location={cityName} />
            <PushSubscribe />
            <div className="space-y-6">
              <AdBanner variant="sidebar" />
            </div>
          </aside>

        </div>
      </div>
    </div>
  );
}
