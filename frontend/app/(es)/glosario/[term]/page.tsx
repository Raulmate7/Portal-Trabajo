import { cache } from 'react';
import { GLOSSARY_TERMS } from '@/lib/glosario';
import { ALL_COMPARE_SLUGS } from '@/lib/comparar';
import Link from 'next/link';
import AdBanner from '@/components/AdBanner';
import StickyDesktopAd from '@/components/StickyDesktopAd';
import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { BASE_URL , safeJsonLdString } from '@/lib/constants';
import Breadcrumbs from '@/components/Breadcrumbs';
import AuthorBox from '@/components/AuthorBox';
import pool from '@/lib/db';
import JobCard from '@/components/JobCard';
import { computeSalaryStatsSummary } from '@/lib/salary';
import { getTechSalaryTitleFilter } from '@/lib/salarios';
import { cacheGetJson, cacheSetJson } from '@/lib/redis';

export const revalidate = 3600; // Cache por 1 hora

type Props = {
  params: Promise<{ term: string }>;
};

const getGlossaryTechData = cache(async (tech: string, displayTerm?: string, salariesSlug?: string) => {
  const cleanTech = tech.toLowerCase().trim();
  const cacheKey = `glossary:tech:v1:${cleanTech}`;
  const cached = await cacheGetJson<{
    averageSalary: number | null;
    jobs: any[];
    lastUpdatedDate: string | null;
  }>(cacheKey).catch(() => null);
  if (cached) return cached;

  const client = await pool.connect();
  try {
    const modFilter = `(moderation_status IS NULL OR moderation_status NOT IN ('pending_ai','flagged_ai','manual_rejected'))`;
    const filterKey = (salariesSlug || cleanTech).toLowerCase().trim();
    const titleFilter = getTechSalaryTitleFilter(filterKey, displayTerm || cleanTech, 1);

    let precomputedAvg: number | null = null;
    try {
      const mRes = await client.query(
        `SELECT salary_avg, salary_sample_count
         FROM seo_category_metrics
         WHERE route_type = 'salary'
           AND city_slug IS NULL
           AND seniority_slug IS NULL
           AND LOWER(tech_slug) = $1
           AND updated_at >= DATE_SUB(NOW(), INTERVAL 6 HOUR)
         LIMIT 1`,
        [filterKey]
      );
      const m = mRes.rows?.[0];
      if (m && Number(m.salary_sample_count || 0) >= 2 && m.salary_avg !== null) {
        precomputedAvg = Number(m.salary_avg);
      }
    } catch {}

    let averageSalary = precomputedAvg;
    if (averageSalary === null) {
      const salaryRes = await client.query(
        `SELECT salary, salary_min, salary_max, salary_currency
         FROM jobs
         WHERE is_active = TRUE
           AND ${modFilter}
           AND ${titleFilter.clause}
           AND ((salary_min IS NOT NULL AND salary_min > 0) OR (salary IS NOT NULL AND salary != 'Consultar' AND salary != ''))
         LIMIT 250`,
        titleFilter.params
      );
      const summary = computeSalaryStatsSummary(salaryRes.rows, { minEur: 12000, maxEur: 180000 });
      averageSalary = summary.count >= 2 ? summary.average : null;
    }

    const jobsRes = await client.query(
      `SELECT id, title, title_es, company, location, url_source, salary, salary_min, salary_max, salary_currency, work_mode, category, created_at, description_snippet, is_featured
       FROM jobs
       WHERE is_active = TRUE
         AND ${modFilter}
         AND ${titleFilter.clause}
       ORDER BY created_at DESC
       LIMIT 5`,
      titleFilter.params
    );

    const latestCreatedAt = jobsRes.rows?.[0]?.created_at
      ? new Date(jobsRes.rows[0].created_at).toISOString().split('T')[0]
      : null;
    const payload = {
      averageSalary,
      jobs: jobsRes.rows,
      lastUpdatedDate: latestCreatedAt,
    };
    await cacheSetJson(cacheKey, payload, 3600).catch(() => {});
    return payload;
  } catch (error) {
    console.error(`Error fetching glossary tech data for ${tech}:`, error);
    return { averageSalary: null, jobs: [], lastUpdatedDate: null };
  } finally {
    client.release();
  }
});

export async function generateStaticParams() {
  return GLOSSARY_TERMS.map((t) => ({
    term: t.slug,
  }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { term } = await params;
  const item = GLOSSARY_TERMS.find((t) => t.slug === term);

  if (!item) {
    return { title: 'Término no encontrado' };
  }

  const techData = item.linkedJobsSlug
    ? await getGlossaryTechData(item.linkedJobsSlug, item.term.split(' (')[0], item.linkedSalariesSlug)
    : { averageSalary: null, jobs: [], lastUpdatedDate: null };
  const shortTerm = item.term.split(' (')[0];
  const year = new Date().getFullYear();
  const salaryBit = techData.averageSalary ? ` · Salario ${Math.round(techData.averageSalary / 1000)}k€` : '';
  const title = `Qué es ${shortTerm} [${year}]: Definición y Usos${salaryBit}`;
  const description = techData.averageSalary
    ? `${item.definition.slice(0, 115).trim()}… Media en España: ${techData.averageSalary.toLocaleString('es-ES')}€/año${techData.jobs.length > 0 ? ` · ${techData.jobs.length}+ ofertas activas` : ''}.`
    : `${item.definition.slice(0, 130).trim()}… Descubre su demanda laboral y salarios en España.`;

  return {
    title: { absolute: title.length <= 46 ? `${title} | Portal Trabajo IT` : title },
    description,
    robots: {
      index: false,
      follow: true,
    },
    alternates: {
      canonical: `${BASE_URL}/glosario/${term}`,
    },
    openGraph: {
      title,
      description,
      url: `${BASE_URL}/glosario/${term}`,
    }
  };
}

export default async function GlossaryDetailPage({ params }: Props) {
  const { term } = await params;
  const item = GLOSSARY_TERMS.find((t) => t.slug === term);

  if (!item) {
    notFound();
  }

  const techData = item.linkedJobsSlug
    ? await getGlossaryTechData(item.linkedJobsSlug, item.term.split(' (')[0], item.linkedSalariesSlug)
    : { averageSalary: null, jobs: [], lastUpdatedDate: null };
  const formattedUpdatedDate =
    techData.lastUpdatedDate || new Date().toISOString().split('T')[0];

  // Schema DefinedTerm
  const definedTermSchema = {
    '@context': 'https://schema.org',
    '@type': 'DefinedTerm',
    'name': item.term,
    'description': item.definition,
    'inDefinedTermSet': {
      '@type': 'DefinedTermSet',
      'name': 'Glosario Tecnológico IT',
      'url': `${BASE_URL}/glosario`
    }
  };

  return (
    <main className="min-h-screen bg-gray-50">
      <script 
        type="application/ld+json" 
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(definedTermSchema) }} 
      />

      {/* Header */}
      <header className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] pt-[calc(var(--nav)+24px)] pb-8">
        <div className="wrap space-y-4">
          <Breadcrumbs items={[
            { label: 'Inicio', href: '/' },
            { label: 'Glosario', href: '/glosario' },
            { label: item.term }
          ]} />
          <div>
            <Link href="/glosario" className="inline-flex items-center gap-1.5 text-[var(--accent-primary)] hover:underline font-mono text-[13px] font-medium uppercase tracking-wider mb-3 min-h-[44px]">
              ← Volver al Glosario
            </Link>
            <h1 className="text-3xl md:text-4xl font-medium text-[var(--text-primary)] mb-3 tracking-tight leading-tight">
              {item.term}
            </h1>
            <p className="text-[var(--text-secondary)] text-[15px] max-w-2xl mb-4">
              Definición técnica y relevancia del concepto en el empleo de tecnología en España.
            </p>
            <div className="flex flex-wrap items-center gap-4 font-mono text-[13px] text-[var(--text-muted)]">
              <span>Actualizado: {formattedUpdatedDate}</span>
              <span>·</span>
              <span>Supervisor: <Link href="/sobre-nosotros" className="font-medium text-[var(--accent-primary)] hover:underline">Raúl M.</Link></span>
            </div>
          </div>
        </div>
      </header>

      <div className="wrap py-6 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        
        {/* Main column */}
        <div className="lg:col-span-8 space-y-6">
          
          {/* Ad unit */}
          <AdBanner variant="inline" />

          {/* Definición */}
          <div className="ledger-card p-6 md:p-8 space-y-4 bg-[var(--bg-surface)]">
            <h2 className="text-lg font-medium text-[var(--text-primary)] border-b border-[var(--border-subtle)] pb-3">
              Definición
            </h2>
            <p className="measure text-[var(--text-primary)] leading-[1.7] text-[16px] md:text-[17px]">
              {item.definition}
            </p>
            {(item.linkedJobsSlug || item.linkedSalariesSlug) && (
              <div className="pt-4 border-t border-[var(--border-subtle)] flex flex-wrap items-center gap-2.5">
                {item.linkedJobsSlug && (
                  <Link href={`/trabajos/${item.linkedJobsSlug}`} className="btn-primary text-[13px] min-h-[40px] px-4 inline-flex items-center">
                    Ofertas de {item.term.split(' (')[0]} →
                  </Link>
                )}
                {item.linkedSalariesSlug && (
                  <Link href={`/salarios/${item.linkedSalariesSlug}`} className="btn-secondary text-[13px] min-h-[40px] px-4 inline-flex items-center">
                    {techData.averageSalary
                      ? `Salario medio: ${techData.averageSalary.toLocaleString('es-ES')}€`
                      : `Salarios de ${item.term.split(' (')[0]}`}
                  </Link>
                )}
              </div>
            )}
          </div>

          {/* Relevancia en el mercado laboral */}
          <div className="ledger-card p-6 md:p-8 space-y-4 bg-[var(--bg-surface)]">
            <h2 className="text-lg font-medium text-[var(--text-primary)] border-b border-[var(--border-subtle)] pb-3">
              Relevancia en el Mercado Laboral IT
            </h2>
            <p className="measure text-[var(--text-secondary)] leading-[1.7] text-[16px]">
              {item.relevance}
            </p>
          </div>

          <AuthorBox 
            author="Equipo Portal Empleo" 
            date={formattedUpdatedDate} 
            slug={term} 
          />

          {/* Ofertas Relacionadas Dinámicas */}
          {techData.jobs.length > 0 && (
            <div className="space-y-4 pt-4">
              <h2 className="text-xl font-medium text-[var(--text-primary)] border-b border-[var(--border-subtle)] pb-3">
                Últimas Ofertas de Empleo de {item.term.split(' (')[0]}
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {techData.jobs.map((job: any) => (
                  <JobCard key={job.id} job={job} />
                ))}
              </div>
              <div className="text-center pt-2">
                <Link 
                  href={`/trabajos/${item.linkedJobsSlug}`}
                  className="link-arrow inline-flex items-center gap-1 text-[14px] font-medium min-h-[44px]"
                >
                  Ver todas las ofertas de {item.term.split(' (')[0]} →
                </Link>
              </div>
            </div>
          )}

          {/* Ad unit inferior */}
          <AdBanner variant="inline" />

        </div>

        {/* Sidebar Column */}
        <div className="lg:col-span-4 space-y-6">
          
          {/* Widget de Salario Medio Dinámico */}
          {techData.averageSalary && (
            <div className="ledger-card p-6 flex flex-col justify-center items-center text-center bg-[var(--bg-surface)]">
              <h3 className="font-mono text-[13px] font-medium text-[var(--text-muted)] uppercase tracking-wider m-0 mb-1">
                Salario Medio Estimado
              </h3>
              <p className="text-3xl font-medium font-mono tabular-nums text-[var(--accent-primary)] m-0">
                {techData.averageSalary.toLocaleString('es-ES')}€
              </p>
              <span className="text-[13px] text-[var(--text-secondary)] mt-1">
                Brutos anuales en España
              </span>
              <span className="text-[13px] text-[var(--text-muted)] mt-1">
                Calculado en base a vacantes reales de la categoría
              </span>
              {item.linkedSalariesSlug && (
                <Link
                  href={`/salarios/${item.linkedSalariesSlug}`}
                  className="link-arrow text-[13px] font-medium mt-3 min-h-[44px] inline-flex items-center"
                >
                  Ver informe completo →
                </Link>
              )}
            </div>
          )}

          {/* Enlaces rápidos a listados relacionados */}
          <div className="ledger-card p-6 space-y-4">
            <h3 className="text-base font-medium text-[var(--text-primary)]">
              Recursos Relacionados
            </h3>
            <p className="text-[13px] text-[var(--text-secondary)]">Consulta salarios y vacantes de empleo asociadas a este concepto técnico.</p>
            
            <div className="space-y-2.5 text-[13px] font-medium">
              {item.linkedJobsSlug && (
                <Link 
                  href={`/trabajos/${item.linkedJobsSlug}`}
                  className="btn-primary w-full min-h-[44px] flex items-center justify-center text-center text-[14px]"
                >
                  Ver ofertas de {item.term.split(' (')[0]} →
                </Link>
              )}
              {item.linkedSalariesSlug && (
                <Link 
                  href={`/salarios/${item.linkedSalariesSlug}`}
                  className="btn-secondary w-full min-h-[44px] flex items-center justify-center text-center text-[14px]"
                >
                  Salario medio de {item.term.split(' (')[0]}
                </Link>
              )}
              <Link href="/salarios" className="block link-arrow pt-1">
                Calculadora Salarial General →
              </Link>
              <Link href="/recursos/guia-salarios-it" className="block link-arrow">
                Guía de Salarios IT 2026 →
              </Link>
              <Link href="/empresas-remotas" className="block text-[var(--status-emerald)] hover:underline font-medium">
                Empresas que Contratan en Remoto →
              </Link>
              {(() => {
                const keyCand = (item.linkedSalariesSlug || item.slug || '').toLowerCase();
                const matchedCmp =
                  ALL_COMPARE_SLUGS.find((s) => s.startsWith(`${keyCand}-vs-`) || s.endsWith(`-vs-${keyCand}`)) ||
                  'madrid-vs-barcelona';
                return (
                  <Link href={`/comparar/${matchedCmp}`} className="block link-arrow">
                    Comparativa {matchedCmp.replace(/-vs-/g, ' vs ')} →
                  </Link>
                );
              })()}
            </div>

            {(() => {
              const relatedTerms = GLOSSARY_TERMS.filter(
                (t) =>
                  t.slug !== item.slug &&
                  ((item.linkedJobsSlug && t.linkedJobsSlug === item.linkedJobsSlug) ||
                    (item.linkedSalariesSlug && t.linkedSalariesSlug === item.linkedSalariesSlug))
              ).slice(0, 4);
              if (relatedTerms.length === 0) return null;
              return (
                <div className="pt-3 border-t border-[var(--border-subtle)] space-y-2">
                  <span className="block font-mono text-[12px] uppercase tracking-wider text-[var(--text-muted)]">
                    Términos relacionados
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {relatedTerms.map((rt) => (
                      <Link
                        key={rt.slug}
                        href={`/glosario/${rt.slug}`}
                        className="px-2.5 py-1 rounded-[var(--r-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[12px] text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
                      >
                        {rt.term.split(' (')[0]}
                      </Link>
                    ))}
                  </div>
                </div>
              );
            })()}
          </div>

          {/* Sidebar Sticky Ad */}
          <div className="sticky top-24">
            <AdBanner variant="sidebar" />
          </div>

        </div>

      </div>
      <StickyDesktopAd />
    </main>
  );
}
