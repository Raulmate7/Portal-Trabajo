import pool from "@/lib/db";
import JobCard from "@/components/JobCard";
import SubscribeForm from "@/components/SubscribeForm";
import PushSubscribe from "@/components/PushSubscribe";
import AdBanner from "@/components/AdBanner";
import Link from "next/link";
import { Metadata } from "next";
import { BASE_URL, safeJsonLdString } from "@/lib/constants";
import { getJobSlug } from "@/lib/slug";
import { ACTIVE_MODERATED_JOB_SQL, RELEVANT_IT_SCOPE_SQL } from "@/lib/jobFiltersSql";
import { extractAnnualSalaryEur } from "@/lib/salary";
import { execLocalRedisCommands } from "@/lib/rate-limit";
import { getIndexableSectorSlugsSet } from "@/lib/seoInsights";

export const revalidate = 900; // ISR 15 min + caché Redis en rutas paginadas

type Props = {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
};

// 1. Obtener ofertas remotas de la BD con paginación y caché Redis 900s
async function getRemoteJobs(page: number = 1) {
  const redisUrl = process.env.REDIS_URL;
  const cacheKey = `cache:trabajo_remoto:jobs:p${page}:v1`;
  if (redisUrl) {
    try {
      const [cached] = await execLocalRedisCommands(redisUrl, [['GET', cacheKey]]);
      if (typeof cached === 'string' && cached) return JSON.parse(cached);
    } catch {}
  }

  const limit = 30;
  const offset = (page - 1) * limit;
  const client = await pool.connect();
  try {
    const sql = `
      SELECT id, title, title_es, company, location, salary, salary_min, salary_max, created_at, url_source, description_snippet, category, is_featured FROM jobs 
      WHERE ${ACTIVE_MODERATED_JOB_SQL}
        AND ${RELEVANT_IT_SCOPE_SQL}
        AND (location ILIKE '%remoto%' OR location ILIKE '%remote%' OR location ILIKE '%teletrabajo%')
      ORDER BY created_at DESC 
      LIMIT $1 OFFSET $2
    `;
    const result = await client.query(sql, [limit, offset]);
    const rows = result.rows || [];
    if (redisUrl && rows.length > 0) {
      try {
        await execLocalRedisCommands(redisUrl, [['SET', cacheKey, JSON.stringify(rows), 'EX', '900']]);
      } catch {}
    }
    return rows;
  } catch (error) {
    console.error("Error fetching remote jobs:", error);
    return [];
  } finally {
    client.release();
  }
}

// 2. Obtener estadísticas de remoto
async function getRemoteStats() {
  const client = await pool.connect();
  try {
    const totalRes = await client.query(`
      SELECT COUNT(*) as count
      FROM jobs 
      WHERE ${ACTIVE_MODERATED_JOB_SQL}
        AND ${RELEVANT_IT_SCOPE_SQL}
        AND (location ILIKE '%remoto%' OR location ILIKE '%remote%' OR location ILIKE '%teletrabajo%')
    `);

    // Calcular salario medio real en EUR (con conversión FX vía extractAnnualSalaryEur)
    const salaryRes = await client.query(`
      SELECT salary, salary_min, salary_max, salary_currency
      FROM jobs
      WHERE ${ACTIVE_MODERATED_JOB_SQL}
        AND ${RELEVANT_IT_SCOPE_SQL}
        AND (location ILIKE '%remoto%' OR location ILIKE '%remote%' OR location ILIKE '%teletrabajo%')
        AND (salary IS NOT NULL OR salary_min IS NOT NULL OR salary_max IS NOT NULL)
      ORDER BY created_at DESC
      LIMIT 400
    `);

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
    console.error("Error fetching remote stats:", error);
    return { total: 0, avgSalary: null };
  } finally {
    client.release();
  }
}

// 3. Metadata dinámica para SEO y robots noindex en paginación
export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const resolvedSearchParams = await searchParams;
  const page = typeof resolvedSearchParams.page === 'string' ? parseInt(resolvedSearchParams.page, 10) : 1;
  const isPaged = !isNaN(page) && page > 1;
  const isEnglish = resolvedSearchParams.lang === 'en';
  const currentYear = new Date().getFullYear();

  const stats = await getRemoteStats();
  const hasNextPage = page * 30 < stats.total;
  const canonicalBase = isEnglish ? `${BASE_URL}/en/trabajo-remoto` : `${BASE_URL}/trabajo-remoto`;

  const countLabel = stats.total > 0 ? `${stats.total} ` : '';
  const avgLabelEs = stats.avgSalary ? ` · Media ${Math.round(stats.avgSalary / 1000)}k€` : '';
  const avgLabelEn = stats.avgSalary ? ` · Avg ${Math.round(stats.avgSalary / 1000)}k€` : '';

  const metadata: Metadata = {
    title: isEnglish
      ? { absolute: `${countLabel}Remote IT Jobs Spain [${currentYear}]${avgLabelEn}${isPaged ? ` - P${page}` : ''}` }
      : { absolute: `${countLabel}Empleos Remotos IT España [${currentYear}]${avgLabelEs}${isPaged ? ` - P${page}` : ''}` },
    description: isEnglish
      ? `Apply to ${countLabel}100% remote developer and DevOps jobs open to Spain${stats.avgSalary ? ` (avg ${stats.avgSalary.toLocaleString('es-ES')}€/yr)` : ''}. Updated daily.${isPaged ? ` (Page ${page})` : ''}`
      : `Aplica a ${countLabel}ofertas de programación 100% remoto desde España${stats.avgSalary ? ` (media ${stats.avgSalary.toLocaleString('es-ES')}€/año)` : ''}. React, Python, Java y DevOps.${isPaged ? ` (Página ${page})` : ''}`,
    alternates: {
      canonical: canonicalBase,
      ...(isPaged
        ? {}
        : {
            languages: {
              'es-ES': `${BASE_URL}/trabajo-remoto`,
              en: `${BASE_URL}/en/trabajo-remoto`,
              'x-default': `${BASE_URL}/trabajo-remoto`,
            },
          }),
    },
    openGraph: {
      title: isEnglish
        ? `100% Remote IT Jobs — Work from Spain${isPaged ? ` (Page ${page})` : ''}`
        : `Empleo IT 100% Remoto — Trabaja desde Casa${isPaged ? ` (Página ${page})` : ''}`,
      description: isEnglish
        ? 'Curated 100% remote engineering and developer jobs updated every 6 hours.'
        : 'Listado exclusivo de ofertas de trabajo en modalidad remota y teletrabajo para programadores. Actualizado constantemente.',
      url: canonicalBase,
      images: [
        {
          url: `${BASE_URL}/og-image.png`,
          width: 1200,
          height: 630,
          alt: isEnglish ? 'Remote IT Jobs' : 'Trabajo Remoto IT',
        },
      ],
    },
  };

  if (isPaged) {
    metadata.robots = { index: false, follow: true };
  }

  return metadata;
}

export default async function RemoteLandingPage({ searchParams }: Props) {
  const resolvedSearchParams = await searchParams;
  const page = typeof resolvedSearchParams.page === 'string' ? parseInt(resolvedSearchParams.page, 10) : 1;
  const validPage = isNaN(page) || page < 1 ? 1 : page;
  const isEnglish = resolvedSearchParams.lang === 'en';
  const routeBase = isEnglish ? '/en/trabajo-remoto' : '/trabajo-remoto';

  const [jobs, stats] = await Promise.all([
    getRemoteJobs(validPage),
    getRemoteStats(),
  ]);

  const isPaged = validPage > 1;
  const hasNextPage = validPage * 30 < stats.total;
  const prevUrl = isPaged ? `${BASE_URL}${routeBase}${validPage > 2 ? `?page=${validPage - 1}` : ''}` : null;
  const nextUrl = hasNextPage ? `${BASE_URL}${routeBase}?page=${validPage + 1}` : null;

  const howToJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'HowTo',
    name: 'Cómo Triunfar Buscando Empleo Remoto IT',
    description: 'Tres pasos clave para destacar tu candidatura en ofertas de teletrabajo de programación.',
    step: [
      {
        '@type': 'HowToStep',
        position: 1,
        name: 'Portfolio de GitHub Sólido',
        text: 'En remoto tu código habla por ti. Mantén tus repositorios limpios y documenta la arquitectura de tus proyectos.'
      },
      {
        '@type': 'HowToStep',
        position: 2,
        name: 'Comunicación Asíncrona Eficiente',
        text: 'La comunicación escrita es la columna vertebral de los equipos remotos.'
      },
      {
        '@type': 'HowToStep',
        position: 3,
        name: 'Herramientas de Colaboración',
        text: 'Familiarízate con herramientas de gestión ágil (Jira, Trello, Linear) y control de versiones.'
      }
    ]
  };

  const itemListJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: 'Ofertas de Empleo IT 100% Remoto en España',
    numberOfItems: jobs.length,
    itemListElement: jobs.map((job: any, idx: number) => ({
      '@type': 'ListItem',
      position: (validPage - 1) * 30 + idx + 1,
      name: job.title,
      url: `${BASE_URL}/job/${getJobSlug(job)}`
    }))
  };

  return (
    <main className="min-h-screen bg-gray-50 font-sans">
      {prevUrl && <link rel="prev" href={prevUrl} />}
      {nextUrl && <link rel="next" href={nextUrl} />}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(howToJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(itemListJsonLd) }}
      />

      {/* Operate Header */}
      <header className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] pt-10 pb-8">
        <div className="wrap">
            <span className="inline-flex items-center px-3 py-1 rounded-[var(--r-sm)] bg-[var(--accent-tint)] border border-[var(--border-subtle)] text-[var(--accent-primary)] font-mono text-[13px] font-medium uppercase tracking-wider mb-4">
            {isEnglish ? '100% Remote Work' : 'Modalidad Teletrabajo'}
          </span>
          <h1 className="text-3xl sm:text-4xl font-medium tracking-tight text-[var(--text-primary)] mb-3 leading-tight">
            {isEnglish
              ? `${stats.total > 0 ? `${stats.total} ` : ''}Remote IT & Software Jobs (Spain)`
              : `${stats.total > 0 ? `${stats.total} ` : ''}Ofertas de Trabajo Remoto IT en España`}
          </h1>
          <p className="text-[15px] text-[var(--text-secondary)] max-w-3xl leading-relaxed mb-8">
            {isEnglish
              ? 'Find 100% remote software development, cloud, and data roles from Spain or worldwide with transparent salary bands.'
              : 'Encuentra las mejores oportunidades en programación, sistemas y datos 100% remotas de España y del extranjero. Sin desplazamientos, con flexibilidad horaria y conciliación real.'}
          </p>

          {/* Estadísticas */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 max-w-3xl">
            <div className="ledger-card p-4 bg-[var(--bg-canvas)]">
              <p className="text-2xl font-medium font-mono tabular-nums text-[var(--text-primary)]">{stats.total}</p>
              <p className="text-[13px] text-[var(--text-muted)] mt-1 font-mono uppercase tracking-wider">Vacantes Remotas Activas</p>
            </div>
            <div className="ledger-card p-4 bg-[var(--bg-canvas)]">
              <p className="text-2xl font-medium font-mono tabular-nums text-[var(--text-primary)]">
                {stats.avgSalary ? `${stats.avgSalary.toLocaleString('es-ES')}€` : 'N/D'}
              </p>
              <p className="text-[13px] text-[var(--text-muted)] mt-1 font-mono uppercase tracking-wider">Salario Medio Remoto Anual</p>
              {!stats.avgSalary && (
                <Link href="/salarios" className="text-[12px] text-[var(--accent-primary)] hover:underline mt-1 inline-block">
                  Consultar Calculadora Salarial →
                </Link>
              )}
            </div>
            <div className="ledger-card p-4 bg-[var(--bg-canvas)]">
              <p className="text-2xl font-medium font-mono text-[var(--text-primary)]">Cada 6h</p>
              <p className="text-[13px] text-[var(--text-muted)] mt-1 font-mono uppercase tracking-wider">Actualización de Listado</p>
            </div>
          </div>
        </div>
      </header>

      {/* Sección de Tecnologías Populares en Remoto (Interlinking SEO) */}
      <section className="wrap pt-10 pb-4">
        <div className="max-w-3xl mb-6">
          <h3 className="text-xl font-medium text-[var(--text-primary)]">Buscar Empleo por Tecnología en Remoto</h3>
          <p className="text-[14px] text-[var(--text-secondary)] mt-1">
            Accede de forma directa a las ofertas de teletrabajo de las principales especialidades y tecnologías del sector tecnológico.
          </p>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {await (async () => {
            const techLinks = [
              { name: 'React Remoto', slug: 'react-remoto', href: '/trabajos/react-remoto' },
              { name: 'Node.js Remoto', slug: 'node-remoto', href: '/trabajos/node-remoto' },
              { name: 'Python Remoto', slug: 'python-remoto', href: '/trabajos/python-remoto' },
              { name: 'TypeScript Remoto', slug: 'typescript-remoto', href: '/trabajos/typescript-remoto' },
              { name: 'Java Remoto', slug: 'java-remoto', href: '/trabajos/java-remoto' },
              { name: 'DevOps Remoto', slug: 'devops-engineer-remoto', href: '/trabajos/devops-engineer-remoto' },
              { name: 'Backend Remoto', slug: 'backend-remoto', href: '/trabajos/backend-remoto' },
              { name: 'Frontend Remoto', slug: 'frontend-remoto', href: '/trabajos/frontend-remoto' },
            ];
            const indexable = await getIndexableSectorSlugsSet(techLinks.map((t) => t.slug));
            const filtered = indexable ? techLinks.filter((t) => indexable.has(t.slug)) : techLinks;
            const visible = filtered.length > 0 ? filtered : techLinks.slice(0, 4);
            return visible.map((tech) => (
              <Link
                key={tech.name}
                href={tech.href}
                className="ledger-card ledger-card-interactive flex items-center justify-between p-4 min-h-[44px] group"
              >
                <span className="text-[14px] font-medium text-[var(--text-primary)] group-hover:text-[var(--accent-primary)] transition-colors">
                  {tech.name}
                </span>
                <span className="text-[var(--text-muted)] group-hover:text-[var(--accent-primary)]">→</span>
              </Link>
            ));
          })()}
        </div>
      </section>

      {/* Guide Section */}
      <section className="wrap py-10">
        <div className="max-w-3xl mb-6">
          <h3 className="text-xl font-medium text-[var(--text-primary)]">Guía: Cómo Triunfar Buscando Empleo Remoto IT</h3>
          <p className="text-[14px] text-[var(--text-secondary)] mt-1">
            Trabajar desde casa requiere habilidades específicas. Asegúrate de destacar estas 3 áreas en tu perfil:
          </p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="ledger-card p-6">
            <div className="bg-[var(--accent-tint)] text-[var(--accent-primary)] w-10 h-10 rounded-[var(--r-sm)] flex items-center justify-center font-mono font-medium text-[15px] mb-4">
              01
            </div>
            <h4 className="text-base font-medium text-[var(--text-primary)] mb-2">Portfolio de GitHub Sólido</h4>
            <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed">
              En remoto tu código habla por ti. Mantén tus repositorios limpios, escribe buenos archivos `README.md` y documenta la arquitectura de tus proyectos personales.
            </p>
          </div>
          <div className="ledger-card p-6">
            <div className="bg-[var(--accent-tint)] text-[var(--accent-primary)] w-10 h-10 rounded-[var(--r-sm)] flex items-center justify-center font-mono font-medium text-[15px] mb-4">
              02
            </div>
            <h4 className="text-base font-medium text-[var(--text-primary)] mb-2">Comunicación Asíncrona Eficiente</h4>
            <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed">
              La comunicación escrita es la columna vertebral de los equipos remotos. Demuestra que eres capaz de estructurar tus reportes, crear issues descriptivos y redactar de forma clara.
            </p>
          </div>
          <div className="ledger-card p-6">
            <div className="bg-[var(--accent-tint)] text-[var(--accent-primary)] w-10 h-10 rounded-[var(--r-sm)] flex items-center justify-center font-mono font-medium text-[15px] mb-4">
              03
            </div>
            <h4 className="text-base font-medium text-[var(--text-primary)] mb-2">Herramientas de Colaboración</h4>
            <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed">
              Familiarízate con herramientas de gestión ágil (Jira, Trello, Linear) y control de versiones. Las empresas valoran mucho que sepas organizarte de forma autónoma.
            </p>
          </div>
        </div>
      </section>

      {/* Main Content Layout */}
      <div className="wrap py-8 border-t border-[var(--border-subtle)]">
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-8">

          {/* Resultados de Ofertas */}
          <div className="lg:col-span-3 space-y-4">
            <h3 className="text-xl font-medium text-[var(--text-primary)] mb-6">
              Ofertas de Teletrabajo IT Recientes
            </h3>

            {jobs && jobs.length > 0 ? (
              <>
                <div className="space-y-4">
                  {jobs.map((job: any, index: number) => (
                    <JobCard key={job.id} job={job} prefetch={index < 5} />
                  ))}
                </div>

                {/* Controles de Paginación */}
                <div className="flex justify-between items-center pt-8">
                  {validPage > 1 ? (
                    <Link
                      href={`/trabajo-remoto?page=${validPage - 1}`}
                      className="btn-secondary min-h-[44px] px-4 flex items-center text-[14px]"
                    >
                      ← Anterior
                    </Link>
                  ) : (
                    <div />
                  )}
                  <span className="text-[14px] text-[var(--text-muted)] font-mono tabular-nums">Página {validPage}</span>
                  {jobs.length === 30 ? (
                    <Link
                      href={`/trabajo-remoto?page=${validPage + 1}`}
                      className="btn-secondary min-h-[44px] px-4 flex items-center text-[14px]"
                    >
                      Siguiente →
                    </Link>
                  ) : (
                    <div />
                  )}
                </div>
              </>
            ) : (
              <div className="ledger-card text-center py-16 px-6">
                <h3 className="text-lg font-medium text-[var(--text-primary)]">No hay más ofertas remotas</h3>
                <p className="text-[14px] text-[var(--text-secondary)] mt-1">Vuelve más tarde para ver nuevas actualizaciones.</p>
                <Link href="/" className="link-arrow inline-block mt-6 text-[14px] font-medium">
                  Volver al buscador principal &rarr;
                </Link>
              </div>
            )}
          </div>

          {/* Sidebar */}
          <aside className="lg:col-span-1 space-y-6">
            {/* Formulario de Suscripción preconfigurado con Remoto */}
            <SubscribeForm location="Remoto" defaultLocation="remoto" />

            {/* Push Notifications */}
            <PushSubscribe />

            <div className="lg:sticky lg:top-24">
              {/* Banner de afiliado / cursos */}
              <AdBanner variant="sidebar" />
            </div>
          </aside>

        </div>
      </div>
    </main>
  );
}
