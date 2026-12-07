import React from 'react';
import pool from "@/lib/db";
import AdBanner from "@/components/AdBanner";
import StickyDesktopAd from "@/components/StickyDesktopAd";
import Breadcrumbs from "@/components/Breadcrumbs";
import Link from "next/link";
import { Metadata } from "next";
import { BASE_URL , safeJsonLdString } from "@/lib/constants";
import { extractAnnualSalaryEur } from "@/lib/salary";
import { slugify } from "@/lib/slug";

export const revalidate = 3600; // Cache de 1 hora

type Props = {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
};

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const resolvedSearchParams = await searchParams;
  const lang = resolvedSearchParams.lang === 'en' ? 'en' : 'es';
  const isEnglish = lang === 'en';

  const title = isEnglish 
    ? { absolute: 'Top IT Companies Hiring in Spain [2026] | IT Job Portal' }
    : 'Radar de Empresas IT: Las Mejores Empresas Tecnológicas en España [2026]';

  const ogTitle = isEnglish
    ? 'Top IT Companies Hiring in Spain [2026] | IT Job Portal'
    : 'Radar de Empresas IT: Las Mejores Empresas Tecnológicas en España [2026]';

  const description = isEnglish
    ? 'Discover the top companies recruiting developers in Spain. Rank by active job openings, average salary, and remote work ratio.'
    : 'Descubre las empresas tecnológicas más activas contratando programadores en España. Clasificación en tiempo real por volumen de empleo, salario medio y teletrabajo.';

  return {
    title,
    description,
    alternates: {
      canonical: `${BASE_URL}/ranking-empresas-it`,
      languages: {
        'es-ES': `${BASE_URL}/ranking-empresas-it`,
        'en': `${BASE_URL}/ranking-empresas-it?lang=en`,
        'x-default': `${BASE_URL}/ranking-empresas-it`,
      }
    },
    openGraph: {
      title: ogTitle,
      description,
      url: `${BASE_URL}/ranking-empresas-it`,
      images: [
        {
          url: `${BASE_URL}/og-image.png`,
          width: 1200,
          height: 630,
          alt: 'Radar de Empresas IT en España',
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: ogTitle,
      description,
      images: [`${BASE_URL}/og-image.png`],
    }
  };
}

// Helper para calcular slug del empleador de forma idéntica
function getCompanySlug(companyName: string): string {
  return slugify(companyName);
}

async function getTopHiringCompanies() {
  try {
    // 1. Obtener todas las ofertas activas agrupadas por empresa
    const res = await pool.query(`
      SELECT company, COUNT(*) as count
      FROM jobs
      WHERE is_active = TRUE
        AND (moderation_status IS NULL OR moderation_status NOT IN ('pending_ai','flagged_ai','manual_rejected'))
        AND company IS NOT NULL
        AND LOWER(TRIM(company)) NOT IN ('desconocida', 'startup', 'confidencial', 'confidential', 'n/a', 'unknown', 'empresa', '')
      GROUP BY company
      ORDER BY count DESC
      LIMIT 15
    `);

    const rawCompanies = res.rows || [];
    const enrichedCompanies = [];

    for (const row of rawCompanies) {
      const companyName = row.company;
      const slug = getCompanySlug(companyName);
      
      // Obtener el detalle de ofertas de esta empresa para calcular estadísticas de salario y teletrabajo
      const detailsRes = await pool.query(`
        SELECT location, salary, salary_min, salary_max, salary_currency
        FROM jobs
        WHERE is_active = TRUE
          AND (moderation_status IS NULL OR moderation_status NOT IN ('pending_ai','flagged_ai','manual_rejected'))
          AND company = $1
      `, [companyName]);

      const jobsList = detailsRes.rows || [];
      let remoteCount = 0;
      let sumSalary = 0;
      let salaryCount = 0;

      for (const j of jobsList) {
        const loc = (j.location || '').toLowerCase();
        if (loc.includes('remoto') || loc.includes('teletrabajo') || loc.includes('remote')) {
          remoteCount++;
        }

        const eur = extractAnnualSalaryEur(j, { minEur: 12000, maxEur: 180000 });
        if (eur !== null) {
          sumSalary += eur;
          salaryCount++;
        }
      }

      const avgSalary = salaryCount > 0 ? Math.round(sumSalary / salaryCount) : null;
      const remoteRatio = jobsList.length > 0 ? Math.round((remoteCount / jobsList.length) * 100) : 0;

      // Obtener puntuación real de reseñas no ocultadas de la BD (sin valores sintéticos)
      const reviewsRes = await pool.query(`
        SELECT rating FROM company_reviews WHERE company_slug = $1 AND (is_hidden IS NULL OR is_hidden = FALSE)
      `, [slug]).catch(() => pool.query(`
        SELECT rating FROM company_reviews WHERE company_slug = $1
      `, [slug]));
      
      const realReviews = reviewsRes.rows || [];
      const realReviewsCount = realReviews.length;
      const realReviewsSum = realReviews.reduce((sum: number, r: any) => sum + Number(r.rating || 0), 0);
      const ratingValue = realReviewsCount > 0
        ? parseFloat((realReviewsSum / realReviewsCount).toFixed(1))
        : null;

      enrichedCompanies.push({
        name: companyName,
        slug,
        openings: row.count,
        averageSalary: avgSalary,
        remoteRatio,
        rating: ratingValue,
        reviewsCount: realReviewsCount
      });
    }

    return enrichedCompanies;
  } catch (error) {
    console.error("Error retrieving top hiring companies:", error);
    return [];
  }
}

export default async function RadarEmpresasPage({ searchParams }: Props) {
  const resolvedSearchParams = await searchParams;
  const lang = resolvedSearchParams.lang === 'en' ? 'en' : 'es';
  const isEnglish = lang === 'en';
  const queryParam = isEnglish ? '?lang=en' : '';

  const companies = await getTopHiringCompanies();

  // JSON-LD ItemList Schema
  const itemListSchema = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    "name": isEnglish ? "Top Hiring Tech Companies in Spain" : "Radar de las Mejores Empresas IT en España",
    "description": "Clasificación automatizada de las empresas más activas reclutando perfiles de desarrollo de software y sistemas.",
    "numberOfItems": companies.length,
    "itemListElement": companies.map((c, index) => ({
      "@type": "ListItem",
      "position": index + 1,
      "item": {
        "@type": "Organization",
        "name": c.name,
        "url": `${BASE_URL}/empresas/${c.slug}${queryParam}`,
        ...(c.rating !== null && c.reviewsCount > 0 ? {
          "aggregateRating": {
            "@type": "EmployerAggregateRating",
            "itemReviewed": {
              "@type": "Organization",
              "name": c.name,
              "url": `${BASE_URL}/empresas/${c.slug}${queryParam}`
            },
            "ratingValue": c.rating,
            "ratingCount": c.reviewsCount,
            "reviewCount": c.reviewsCount,
            "bestRating": "5",
            "worstRating": "1"
          }
        } : {})
      }
    }))
  };

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] pb-16">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(itemListSchema) }}
      />

      {/* Cabecera Operativa */}
      <header className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] pt-[calc(var(--nav)+24px)] pb-8">
        <div className="wrap space-y-4">
          <Breadcrumbs items={[
            { label: 'Inicio', href: '/' },
            { label: 'Ranking de empresas' }
          ]} />
          <div className="max-w-3xl space-y-2">
            <span className="font-mono text-[13px] font-medium text-[var(--accent-primary)] block">
              DATOS DE EMPLEO IT EN TIEMPO REAL
            </span>
            <h1 className="text-[length:var(--t-h2)] font-medium leading-[1.08] tracking-[var(--display-tracking)] text-[var(--text-primary)] m-0">
              {isEnglish ? 'Top hiring tech companies' : 'Radar de empresas IT en España'}
            </h1>
            <p className="text-[16px] text-[var(--text-secondary)] leading-relaxed m-0">
              {isEnglish
                ? 'Rankings of the most active hiring organizations in tech, categorized by open positions, estimated salary and remote rate.'
                : 'Clasificación de empresas tecnológicas con mayor volumen de contratación activa, salario medio de referencia y teletrabajo.'}
            </p>
          </div>
        </div>
      </header>

      <div className="wrap py-8 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Columna Principal */}
        <div className="lg:col-span-8 space-y-6">
          <AdBanner variant="inline" />

          <div className="space-y-4">
            <h2 className="text-[20px] font-medium tracking-[-0.02em] text-[var(--text-primary)] m-0">
              {isEnglish ? 'Top active companies' : 'Las 15 empresas más activas'}
            </h2>

            {companies.length === 0 ? (
              <div className="ledger-card p-12 text-center">
                <p className="text-[var(--text-muted)] text-[14px] m-0">No se encontraron empresas con contratación activa en este momento.</p>
              </div>
            ) : (
              <div className="space-y-4">
                {companies.map((c, index) => (
                  <div
                    key={c.slug}
                    className="ledger-card ledger-card-interactive p-5 sm:p-6 flex flex-col md:flex-row justify-between items-start md:items-center gap-4"
                  >
                    <div className="flex items-center gap-4">
                      <span className="shrink-0 w-9 h-9 rounded-[var(--r-sm)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)] font-mono tabular-nums font-medium text-[14px] flex items-center justify-center">
                        {index + 1}
                      </span>

                      <div className="space-y-1">
                        <Link
                          href={`/empresas/${c.slug}${queryParam}`}
                          className="font-medium text-[var(--text-primary)] hover:text-[var(--accent-primary)] hover:underline text-[18px]"
                        >
                          {c.name}
                        </Link>

                        <div className="flex flex-wrap items-center gap-2 text-[13px]">
                          {c.rating !== null && c.reviewsCount > 0 ? (
                            <div className="flex items-center text-[var(--status-amber)] font-mono tabular-nums font-medium">
                              ★ <span className="ml-1 text-[var(--text-primary)]">{c.rating}</span>
                              <span className="text-[var(--text-muted)] ml-1">({c.reviewsCount})</span>
                            </div>
                          ) : (
                            <span className="text-[var(--text-muted)]">
                              {isEnglish ? 'No reviews yet' : 'Sin opiniones aún'}
                            </span>
                          )}
                          <span className="text-[var(--text-muted)]" aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums text-[var(--accent-primary)] font-medium">
                            {c.remoteRatio}% Teletrabajo
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between w-full md:w-auto gap-6 border-t md:border-t-0 border-[var(--border-subtle)] pt-3 md:pt-0 shrink-0">
                      <div className="text-left md:text-right">
                        <p className="font-mono text-[13px] text-[var(--text-muted)] m-0">Salario estimado</p>
                        <p className="font-mono tabular-nums font-medium text-[var(--status-emerald)] text-[16px] m-0">
                          {c.averageSalary ? `${c.averageSalary.toLocaleString('es-ES')}€` : 'Consultar'}
                        </p>
                      </div>

                      <Link
                        href={`/empresas/${c.slug}${queryParam}`}
                        className="btn-secondary min-h-[44px] px-4 text-[14px]"
                      >
                        {c.openings} {isEnglish ? 'Offers' : 'Ofertas'} →
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <AdBanner variant="multiplex" />
        </div>

        {/* Barra Lateral */}
        <aside className="lg:col-span-4 space-y-5 lg:sticky lg:top-[88px]">
          <div className="ledger-card p-6 space-y-3">
            <h3 className="font-medium text-[var(--text-primary)] text-[17px] m-0">¿Cómo funciona el Radar IT?</h3>
            <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed m-0">
              Indexamos y actualizamos automáticamente las ofertas tecnológicas publicadas en España.
            </p>
            <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed m-0">
              La clasificación se recalcula según el número de <strong className="font-medium text-[var(--text-primary)]">vacantes activas</strong> registradas en tiempo real.
            </p>
          </div>

          <AdBanner variant="sidebar" enableRefresh={true} />
        </aside>
      </div>
      <StickyDesktopAd />
    </main>
  );
}
