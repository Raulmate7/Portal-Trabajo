import React from 'react';
import pool from "@/lib/db";
import AdBanner from "@/components/AdBanner";
import StickyDesktopAd from "@/components/StickyDesktopAd";
import Breadcrumbs from "@/components/Breadcrumbs";
import Link from "next/link";
import { Metadata } from "next";
import { BASE_URL , safeJsonLdString } from "@/lib/constants";
import { extractAnnualSalaryEur } from "@/lib/salary";
import { isRemoteJobRow } from "@/lib/salarios";
import { slugify } from "@/lib/slug";
import { execLocalRedisCommands } from "@/lib/rate-limit";
import RankingEmpresasClient from "./RankingEmpresasClient";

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
          url: `${BASE_URL}/ranking-empresas-it/opengraph-image`,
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
      images: [`${BASE_URL}/ranking-empresas-it/opengraph-image`],
    }
  };
}

// Helper para calcular slug del empleador de forma idéntica
function getCompanySlug(companyName: string): string {
  return slugify(companyName);
}

interface RankedCompany {
  name: string;
  slug: string;
  openings: number;
  averageSalary: number | null;
  remoteRatio: number;
  rating: number | null;
  reviewsCount: number;
  transparencyPct: number;
  domain: string | null;
  logoUrl: string | null;
}

async function getTopHiringCompanies(): Promise<RankedCompany[]> {
  const redisUrl = process.env.REDIS_URL;
  const cacheKey = 'ranking:empresas_it:v2';
  if (redisUrl) {
    try {
      const [cached] = await execLocalRedisCommands(redisUrl, [['GET', cacheKey]]);
      if (typeof cached === 'string' && cached) {
        return JSON.parse(cached) as RankedCompany[];
      }
    } catch {}
  }

  try {
    // 1. Obtener top 15 empresas activas agregadas en SQL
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
    if (rawCompanies.length === 0) return [];

    const companyNames = rawCompanies.map((r: any) => String(r.company));
    const companySlugs = companyNames.map((n: string) => getCompanySlug(n));
    const namePlaceholders = companyNames.map((_: string, i: number) => `$${i + 1}`).join(',');
    const slugPlaceholders = companySlugs.map((_: string, i: number) => `$${i + 1}`).join(',');

    // R3-M05-012: Incluir work_mode y logos reales desde companies en paralelo (sin N+1)
    const [detailsRes, reviewsRes, metaRes] = await Promise.all([
      pool.query(
        `SELECT company, location, work_mode, salary, salary_min, salary_max, salary_currency
         FROM jobs
         WHERE is_active = TRUE
           AND (moderation_status IS NULL OR moderation_status NOT IN ('pending_ai','flagged_ai','manual_rejected'))
           AND company IN (${namePlaceholders})`,
        companyNames
      ),
      pool
        .query(
          `SELECT company_slug, AVG(rating) AS avg_rating, COUNT(*) AS reviews_count
           FROM company_reviews
           WHERE (is_hidden IS NULL OR is_hidden = FALSE)
             AND company_slug IN (${slugPlaceholders})
           GROUP BY company_slug`,
          companySlugs
        )
        .catch(() =>
          pool.query(
            `SELECT company_slug, AVG(rating) AS avg_rating, COUNT(*) AS reviews_count
             FROM company_reviews
             WHERE company_slug IN (${slugPlaceholders})
             GROUP BY company_slug`,
            companySlugs
          )
        ),
      pool
        .query(
          `SELECT slug, domain, logo_url
           FROM companies
           WHERE slug IN (${slugPlaceholders})`,
          companySlugs
        )
        .catch(() => ({ rows: [] as any[] })),
    ]);

    const statsByCompany = new Map<string, { total: number; remote: number; sumSalary: number; salaryCount: number }>();
    for (const j of detailsRes.rows || []) {
      const cname = String(j.company || '');
      let entry = statsByCompany.get(cname);
      if (!entry) {
        entry = { total: 0, remote: 0, sumSalary: 0, salaryCount: 0 };
        statsByCompany.set(cname, entry);
      }
      entry.total += 1;
      if (isRemoteJobRow(j)) {
        entry.remote += 1;
      }
      const eur = extractAnnualSalaryEur(j, { minEur: 12000, maxEur: 180000 });
      if (eur !== null) {
        entry.sumSalary += eur;
        entry.salaryCount += 1;
      }
    }

    const reviewsBySlug = new Map<string, { rating: number | null; count: number }>();
    for (const r of reviewsRes.rows || []) {
      const cnt = Number(r.reviews_count || 0);
      const avgR = r.avg_rating !== null && r.avg_rating !== undefined ? parseFloat(Number(r.avg_rating).toFixed(1)) : null;
      reviewsBySlug.set(String(r.company_slug || ''), { rating: cnt > 0 ? avgR : null, count: cnt });
    }

    const metaBySlug = new Map<string, { domain: string | null; logoUrl: string | null }>();
    for (const m of metaRes.rows || []) {
      metaBySlug.set(String(m.slug || ''), {
        domain: m.domain ? String(m.domain) : null,
        logoUrl: m.logo_url ? String(m.logo_url) : null,
      });
    }

    const enrichedCompanies = rawCompanies.map((row: any) => {
      const companyName = String(row.company);
      const slug = getCompanySlug(companyName);
      const st = statsByCompany.get(companyName) || { total: 0, remote: 0, sumSalary: 0, salaryCount: 0 };
      const rev = reviewsBySlug.get(slug) || { rating: null, count: 0 };
      const meta = metaBySlug.get(slug) || { domain: null, logoUrl: null };
      return {
        name: companyName,
        slug,
        openings: Number(row.count || st.total),
        averageSalary: st.salaryCount > 0 ? Math.round(st.sumSalary / st.salaryCount) : null,
        remoteRatio: st.total > 0 ? Math.round((st.remote / st.total) * 100) : 0,
        rating: rev.rating,
        reviewsCount: rev.count,
        transparencyPct: st.total > 0 ? Math.min(100, Math.round((st.salaryCount / st.total) * 100)) : 0,
        domain: meta.domain,
        logoUrl: meta.logoUrl,
      };
    });

    if (redisUrl) {
      try {
        await execLocalRedisCommands(redisUrl, [
          ['SET', cacheKey, JSON.stringify(enrichedCompanies), 'EX', '1800'],
        ]);
      } catch {}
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
              <RankingEmpresasClient companies={companies} isEnglish={isEnglish} queryParam={queryParam} />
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
