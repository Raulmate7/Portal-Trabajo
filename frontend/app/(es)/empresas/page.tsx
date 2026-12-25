import pool from "@/lib/db";
import Link from "next/link";
import Breadcrumbs from "@/components/Breadcrumbs";
import AdBanner from "@/components/AdBanner";
import SubscribeForm from "@/components/SubscribeForm";
import { Metadata } from "next";
import { BASE_URL , safeJsonLdString } from "@/lib/constants";
import { slugify } from "@/lib/slug";
import { extractAnnualSalaryEur } from "@/lib/salary";
import { execLocalRedisCommands } from "@/lib/rate-limit";
import CompanyDirectoryClient from "./CompanyDirectoryClient";

export const revalidate = 1800; // Cache 30 min — el directorio de empresas no cambia con alta frecuencia

export const metadata: Metadata = {
  title: 'Directorio de Empresas IT en España',
  description: 'Explora las principales empresas que contratan programadores y profesionales de informática en España. Compara salarios medios y porcentaje de trabajo remoto.',
  alternates: {
    canonical: `${BASE_URL}/empresas`,
  },
  openGraph: {
    title: 'Directorio de Empresas IT en España',
    description: 'Explora las principales empresas que contratan programadores y profesionales de informática en España.',
    url: `${BASE_URL}/empresas`,
    images: [
      {
        url: `${BASE_URL}/empresas/opengraph-image`,
        width: 1200,
        height: 630,
        alt: 'Directorio de Empresas IT en España',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Directorio de Empresas IT en España',
    description: 'Explora las principales empresas que contratan programadores en España.',
    images: [`${BASE_URL}/empresas/opengraph-image`],
  },
};

interface CompanyRow {
  company: string;
  job_count: number;
  salaries: (string | null)[];
  locations: (string | null)[];
}

interface CompanyItem {
  name: string;
  slug: string;
  jobCount: number;
  averageSalary: number | null;
  remoteRatio: number;
  transparencyPct: number;
  avgRating: number | null;
  reviewsCount: number;
  verified: boolean;
  industry: string | null;
  domain: string | null;
  logoUrl: string | null;
}

async function getCompanies(): Promise<CompanyItem[]> {
  const redisUrl = process.env.REDIS_URL;
  const cacheKey = 'empresas:directory:v2';
  if (redisUrl) {
    try {
      const [cached] = await execLocalRedisCommands(redisUrl, [['GET', cacheKey]]);
      if (typeof cached === 'string' && cached) {
        return JSON.parse(cached) as CompanyItem[];
      }
    } catch {}
  }

  const client = await pool.connect();
  try {
    // R3-M05-012: Contar filas con salario en SQL para transparencyPct exacto y ordenar por created_at DESC sin truncamiento aleatorio
    const aggSql = `
      SELECT
        company,
        COUNT(*) AS job_count,
        SUM(
          CASE
            WHEN work_mode = 'remote'
              OR ((work_mode IS NULL OR work_mode != 'hybrid') AND (
                LOWER(COALESCE(location, '')) LIKE '%remoto%'
                OR LOWER(COALESCE(location, '')) LIKE '%teletrabajo%'
                OR LOWER(COALESCE(location, '')) LIKE '%remote%'
              ))
            THEN 1 ELSE 0
          END
        ) AS remote_count,
        SUM(
          CASE
            WHEN (salary_min IS NOT NULL AND salary_min > 0)
              OR (salary_max IS NOT NULL AND salary_max > 0)
              OR (salary IS NOT NULL AND salary != '' AND salary != 'Consultar')
            THEN 1 ELSE 0
          END
        ) AS salary_row_count
      FROM jobs
      WHERE is_active = TRUE
        AND (moderation_status IS NULL OR moderation_status NOT IN ('pending_ai','flagged_ai','manual_rejected'))
        AND company IS NOT NULL
        AND LOWER(TRIM(company)) NOT IN ('desconocida', 'startup', 'confidencial', 'confidential', 'n/a', 'unknown', 'empresa', '')
      GROUP BY company
      ORDER BY job_count DESC
      LIMIT 250
    `;
    const aggRes = await client.query(aggSql);
    const aggRows = aggRes.rows || [];
    if (aggRows.length === 0) return [];

    const companyNames = aggRows.map((r: any) => String(r.company));
    const companySlugs = companyNames.map((n: string) => slugify(n));
    const placeholders = companyNames.map((_: string, i: number) => `$${i + 1}`).join(',');
    const slugPlaceholders = companySlugs.map((_: string, i: number) => `$${i + 1}`).join(',');

    const [salRes, revRes, metaRes] = await Promise.all([
      client.query(
        `SELECT company, salary, salary_min, salary_max, salary_currency
         FROM jobs
         WHERE is_active = TRUE
           AND (moderation_status IS NULL OR moderation_status NOT IN ('pending_ai','flagged_ai','manual_rejected'))
           AND company IN (${placeholders})
           AND ((salary_min IS NOT NULL AND salary_min > 0) OR salary_max IS NOT NULL OR (salary IS NOT NULL AND salary != '' AND salary != 'Consultar'))
         ORDER BY created_at DESC
         LIMIT 6000`,
        companyNames
      ),
      client
        .query(
          `SELECT company_slug, AVG(rating) AS avg_rating, COUNT(*) AS reviews_count
           FROM company_reviews
           WHERE (is_hidden IS NULL OR is_hidden = FALSE)
             AND company_slug IN (${slugPlaceholders})
           GROUP BY company_slug`,
          companySlugs
        )
        .catch(() => ({ rows: [] as any[] })),
      client
        .query(
          `SELECT slug, verified, industry, domain, logo_url
           FROM companies
           WHERE slug IN (${slugPlaceholders})`,
          companySlugs
        )
        .catch(() =>
          client
            .query(
              `SELECT slug, verified, industry
               FROM companies
               WHERE slug IN (${slugPlaceholders})`,
              companySlugs
            )
            .catch(() => ({ rows: [] as any[] }))
        ),
    ]);

    const salaryByCompany = new Map<string, { sum: number; cnt: number }>();
    for (const row of salRes.rows || []) {
      const name = String(row.company || '').trim();
      const eur = extractAnnualSalaryEur(
        {
          salary: row.salary,
          salary_min: row.salary_min,
          salary_max: row.salary_max,
          salary_currency: row.salary_currency,
        },
        { minEur: 12000, maxEur: 180000 }
      );
      if (eur !== null) {
        const entry = salaryByCompany.get(name) || { sum: 0, cnt: 0 };
        entry.sum += eur;
        entry.cnt += 1;
        salaryByCompany.set(name, entry);
      }
    }

    const reviewsBySlug = new Map<string, { rating: number | null; count: number }>();
    for (const r of revRes.rows || []) {
      const cnt = Number(r.reviews_count || 0);
      reviewsBySlug.set(String(r.company_slug || ''), {
        rating: cnt > 0 && r.avg_rating !== null ? parseFloat(Number(r.avg_rating).toFixed(1)) : null,
        count: cnt,
      });
    }

    const metaBySlug = new Map<string, { verified: boolean; industry: string | null; domain: string | null; logoUrl: string | null }>();
    for (const m of metaRes.rows || []) {
      metaBySlug.set(String(m.slug || ''), {
        verified: Boolean(m.verified),
        industry: m.industry ? String(m.industry) : null,
        domain: m.domain ? String(m.domain) : null,
        logoUrl: m.logo_url ? String(m.logo_url) : null,
      });
    }

    const items: CompanyItem[] = aggRows.map((row: any) => {
      const name = String(row.company || '').trim();
      const slug = slugify(name);
      const jobCount = Number(row.job_count || 0);
      const remoteCount = Number(row.remote_count || 0);
      const salaryRowCount = Number(row.salary_row_count || 0);
      const sal = salaryByCompany.get(name);
      const rev = reviewsBySlug.get(slug);
      const meta = metaBySlug.get(slug);
      return {
        name,
        slug,
        jobCount,
        averageSalary: sal && sal.cnt > 0 ? Math.round(sal.sum / sal.cnt) : null,
        remoteRatio: jobCount > 0 ? Math.round((remoteCount / jobCount) * 100) : 0,
        transparencyPct: jobCount > 0 ? Math.min(100, Math.round((salaryRowCount / jobCount) * 100)) : 0,
        avgRating: rev ? rev.rating : null,
        reviewsCount: rev ? rev.count : 0,
        verified: meta ? meta.verified : false,
        industry: meta ? meta.industry : null,
        domain: meta ? meta.domain : null,
        logoUrl: meta ? meta.logoUrl : null,
      };
    });

    if (redisUrl) {
      try {
        await execLocalRedisCommands(redisUrl, [
          ['SET', cacheKey, JSON.stringify(items), 'EX', '1800'],
        ]);
      } catch {}
    }
    return items;
  } catch (error) {
    console.error("Error al obtener las empresas:", error);
    return [];
  } finally {
    client.release();
  }
}

export default async function EmpresasDirectoryPage() {
  const companies = await getCompanies();

  const breadcrumbItems = [
    { label: 'Inicio', href: '/' },
    { label: 'Empresas' }
  ];

  const itemListJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: 'Directorio de empresas tecnológicas en España',
    description: 'Empresas del sector IT con ofertas de empleo activas en España.',
    numberOfItems: companies.length,
    itemListElement: companies.slice(0, 30).map((c, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      url: `${BASE_URL}/empresas/${c.slug}`,
      name: c.name
    }))
  };

  return (
    <main className="container mx-auto px-4 pt-[calc(var(--nav)+24px)] pb-12 max-w-7xl">
      <script 
        type="application/ld+json" 
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(itemListJsonLd) }} 
      />

      <Breadcrumbs items={breadcrumbItems} />

      {/* Cabecera Operativa */}
      <header className="ledger-card p-6 md:p-8 mb-8 space-y-2.5">
        <span className="font-mono text-[13px] font-medium text-[var(--accent-primary)] block">
          DIRECTORIO DE RECLUTADORES IT · ESPAÑA 2026
        </span>
        <h1 className="text-[length:var(--t-h2)] font-medium leading-[1.08] tracking-[var(--display-tracking)] text-[var(--text-primary)] m-0">
          Descubre dónde trabajar en tecnología
        </h1>
        <p className="text-[16px] text-[var(--text-secondary)] leading-relaxed m-0 max-w-3xl">
          Clasificamos las empresas activas en España según sus vacantes reales, salario medio estimado y tasa de teletrabajo.
        </p>
      </header>

      <div className="mb-8">
        <AdBanner variant="inline" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Main Content */}
        <div className="lg:col-span-8 space-y-6">
          <div className="ledger-card p-6 md:p-8 space-y-3">
            <h2 className="text-[20px] font-medium text-[var(--text-primary)] border-b border-[var(--border-subtle)] pb-3 m-0">
              Guía para evaluar empresas tecnológicas en España
            </h2>
            <div className="measure text-[var(--text-secondary)] text-[15px] leading-relaxed space-y-3">
              <p className="m-0">
                Elegir tu próximo destino profesional combina salario bruto anual, flexibilidad, stack tecnológico y transparencia organizativa. Nuestro directorio ofrece una radiografía en tiempo real basada en datos agregados.
              </p>
              <p className="m-0">
                Extraemos tres métricas por empresa activa: <strong className="font-medium text-[var(--text-primary)]">volumen de vacantes</strong>, <strong className="font-medium text-[var(--text-primary)]">salario medio estimado</strong> y <strong className="font-medium text-[var(--text-primary)]">tasa de teletrabajo</strong>.
              </p>
            </div>
          </div>

          {companies.length === 0 ? (
            <div className="ledger-card text-center py-12 px-6">
              <p className="text-[var(--text-primary)] font-medium m-0">No hay empresas registradas actualmente con ofertas activas.</p>
              <p className="text-[14px] text-[var(--text-muted)] mt-1.5 mb-0">El índice se actualizará en el próximo ciclo.</p>
            </div>
          ) : (
            <CompanyDirectoryClient companies={companies} />
          )}
        </div>

        {/* Sidebar */}
        <aside className="lg:col-span-4 space-y-5 lg:sticky lg:top-[88px]">
          <SubscribeForm location="Empresas en España" />
          <AdBanner variant="sidebar" />
        </aside>
      </div>
    </main>
  );
}
