import pool from "@/lib/db";
import SubscribeForm from "@/components/SubscribeForm";
import AdBanner from "@/components/AdBanner";
import Breadcrumbs from "@/components/Breadcrumbs";
import Link from "next/link";
import { Metadata } from "next";
import { cache } from "react";
import { BASE_URL, safeJsonLdString } from "@/lib/constants";
import { slugify } from "@/lib/slug";
import { ACTIVE_MODERATED_JOB_SQL, EXCLUDED_ANONYMOUS_COMPANIES_SQL } from "@/lib/jobFiltersSql";
import {
  buildSectorJobsWhereClause,
  getSectorDisplayName,
  parseSectorSlug,
  type ParsedSectorSlug,
} from "@/lib/sectorParser";

export const revalidate = 3600; // Cache de 1 hora (ISR)

interface CompanyRow {
  company: string;
  count: number;
  average_salary?: number | null;
}

type Props = {
  params: Promise<{ sector: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
};

const getCompaniesBySector = cache(async (
  parsedSector: ParsedSectorSlug
): Promise<CompanyRow[]> => {
  let client;
  try {
    client = await pool.connect();
    const { clauses, params: paramsQuery } = buildSectorJobsWhereClause(parsedSector, 1);
    const extraWhere = clauses.length > 0 ? ` AND ${clauses.join(' AND ')}` : '';
    const sql = `
      SELECT company, COUNT(*) as count, AVG(CASE WHEN salary_min >= 12000 AND salary_max <= 150000 THEN (salary_min + salary_max)/2 ELSE NULL END) as average_salary
      FROM jobs 
      WHERE ${ACTIVE_MODERATED_JOB_SQL} AND ${EXCLUDED_ANONYMOUS_COMPANIES_SQL}${extraWhere}
      GROUP BY company ORDER BY count DESC LIMIT 60
    `;

    const result = await client.query(sql, paramsQuery);
    return result.rows.map((row: any) => ({
      company: row.company,
      count: parseInt(row.count || '0', 10),
      average_salary: row.average_salary ? Math.round(parseFloat(row.average_salary)) : null
    }));
  } catch (error) {
    console.error("Error cargando empresas de la BD:", error);
    return [];
  } finally {
    client?.release();
  }
});

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { sector } = await params;
  const sectorSlug = sector.toLowerCase();
  const resolvedSearchParams = await searchParams;
  const lang = resolvedSearchParams.lang === 'en' ? 'en' : 'es';
  const isEnglish = lang === 'en';

  const parsedSector = parseSectorSlug(sectorSlug);
  const { tec, ciudad, dbCategory } = parsedSector;
  const categoriaBonita = getSectorDisplayName(tec, isEnglish, dbCategory);
  const companies = await getCompaniesBySector(parsedSector);
  const totalCompanies = companies.length;

  const locLabel = ciudad ? (ciudad.toLowerCase() === 'remoto' ? (isEnglish ? ' Remote' : ' en Remoto') : (isEnglish ? ` in ${ciudad}` : ` en ${ciudad}`)) : (isEnglish ? ' in Spain' : ' en España');

  const currentYear = new Date().getFullYear();
  const title = isEnglish
    ? `Top Companies Hiring ${categoriaBonita} Professionals${locLabel} [${currentYear}]`
    : `Empresas que Contratan ${categoriaBonita}${locLabel} [Ranking ${currentYear}]`;

  const description = isEnglish
    ? `Discover the top ${totalCompanies} companies hiring for ${categoriaBonita} positions${locLabel}. Check salaries, active openings and company details.`
    : `Descubre las mejores ${totalCompanies} empresas que buscan profesionales de ${categoriaBonita}${locLabel}. Consulta ofertas de empleo, salarios y perfiles.`;

  const queryParam = isEnglish ? '?lang=en' : '';

  return {
    title: isEnglish ? { absolute: `${title} | IT Job Portal` } : title,
    description,
    robots: {
      index: totalCompanies > 0,
      follow: true,
    },
    alternates: {
      canonical: `${BASE_URL}/trabajos/${sectorSlug}/empresas${queryParam}`,
      ...(totalCompanies > 0 ? {
        languages: {
          'es-ES': `${BASE_URL}/trabajos/${sectorSlug}/empresas`,
          'en': `${BASE_URL}/trabajos/${sectorSlug}/empresas?lang=en`,
          'x-default': `${BASE_URL}/trabajos/${sectorSlug}/empresas`,
        },
      } : {}),
    },
  };
}

export default async function SectorCompaniesPage({ params, searchParams }: Props) {
  const { sector } = await params;
  const sectorSlug = sector.toLowerCase();
  const resolvedSearchParams = await searchParams;
  const lang = resolvedSearchParams.lang === 'en' ? 'en' : 'es';
  const isEnglish = lang === 'en';

  const parsedSector = parseSectorSlug(sectorSlug);
  const { tec, ciudad, dbCategory } = parsedSector;
  const companies = await getCompaniesBySector(parsedSector);
  const categoriaBonita = getSectorDisplayName(tec, isEnglish, dbCategory);
  const locLabel = ciudad ? (ciudad.toLowerCase() === 'remoto' ? (isEnglish ? 'Remote' : 'en Remoto') : (isEnglish ? `in ${ciudad}` : `en ${ciudad}`)) : (isEnglish ? 'in Spain' : 'en España');

  const breadcrumbItems = [
    { label: isEnglish ? 'Home' : 'Inicio', href: isEnglish ? '/?lang=en' : '/' },
    { label: isEnglish ? 'Jobs' : 'Ofertas', href: isEnglish ? `/trabajos/${sectorSlug}?lang=en` : `/trabajos/${sectorSlug}` },
    { label: isEnglish ? 'Companies' : 'Empresas' }
  ];

  const itemListJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: isEnglish ? `Companies hiring ${categoriaBonita} ${locLabel}` : `Empresas que contratan ${categoriaBonita} ${locLabel}`,
    numberOfItems: companies.length,
    itemListElement: companies.map((c, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      url: `${BASE_URL}/empresas/${slugify(c.company)}`,
      name: c.company
    }))
  };

  return (
    <main className="container mx-auto px-4 py-8 font-sans">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(itemListJsonLd) }}
      />

      <Breadcrumbs items={breadcrumbItems} />

      <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-4 mb-8">
        <div>
          <h1 className="text-3xl font-extrabold text-gray-900 tracking-tight leading-tight">
            {isEnglish ? `Companies hiring ${categoriaBonita} ${locLabel}` : `Empresas que contratan ${categoriaBonita} ${locLabel}`}
          </h1>
          <p className="text-sm text-gray-500 mt-2">
            {isEnglish
              ? `List of top companies offering ${categoriaBonita} openings sorted by active job count.`
              : `Ranking de las principales empresas con vacantes activas de ${categoriaBonita} ordenadas por volumen.`}
          </p>
        </div>
        <Link href={`/trabajos/${sectorSlug}${isEnglish ? '?lang=en' : ''}`} className="link-arrow text-[var(--accent-primary)] text-[14px] whitespace-nowrap">
          {isEnglish ? '← View active jobs list' : '← Ver listado de ofertas'}
        </Link>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-8">
        {/* Main ranking list */}
        <div className="lg:col-span-3 space-y-4">
          <div className="ledger-card overflow-hidden">
            <div className="bg-[var(--bg-subtle)] p-4 border-b border-[var(--border-subtle)] flex justify-between font-mono text-[13px] font-medium text-[var(--text-secondary)]">
              <span>{isEnglish ? 'Company name' : 'Nombre empresa'}</span>
              <div className="flex gap-16 mr-4">
                <span>{isEnglish ? 'Estimated salary' : 'Sueldo medio'}</span>
                <span>{isEnglish ? 'Openings' : 'Vacantes'}</span>
              </div>
            </div>

            {companies.length === 0 ? (
              <div className="p-12 text-center text-[var(--text-muted)] text-[14px]">
                {isEnglish ? 'No companies found with these filters.' : 'No se encontraron empresas con estos filtros.'}
              </div>
            ) : (
              <div className="divide-y divide-[var(--border-subtle)]">
                {companies.map((companyRow, index) => {
                  const companySlug = slugify(companyRow.company);
                  return (
                    <div key={companyRow.company} className="p-4 flex justify-between items-center hover:bg-[var(--bg-canvas)] transition-colors">
                      <div className="flex items-center gap-3.5">
                        <span className="w-7 h-7 rounded-[var(--r-sm)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-[var(--text-secondary)] font-mono tabular-nums font-medium flex items-center justify-center text-[13px] shrink-0">
                          {index + 1}
                        </span>
                        <Link
                          href={`/empresas/${companySlug}${isEnglish ? '?lang=en' : ''}`}
                          className="font-medium text-[var(--text-primary)] hover:text-[var(--accent-primary)] hover:underline text-[15px]"
                        >
                          {companyRow.company}
                        </Link>
                      </div>

                      <div className="flex items-center gap-8 sm:gap-16">
                        <span className="font-mono tabular-nums text-[14px] font-medium text-[var(--status-emerald)]">
                          {companyRow.average_salary ? `${companyRow.average_salary.toLocaleString('es-ES')}€` : 'N/D'}
                        </span>
                        <Link
                          href={`/empresas/${companySlug}${isEnglish ? '?lang=en' : ''}`}
                          className="btn-primary min-h-[44px] inline-flex items-center px-3.5 py-1.5 text-[13px] shrink-0"
                        >
                          {companyRow.count} {isEnglish ? 'Jobs' : 'Ofertas'}
                        </Link>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="mt-8">
            <AdBanner variant="inline" />
          </div>
        </div>

        {/* Sidebar */}
        <div className="lg:col-span-1 space-y-6">
          <SubscribeForm location={`${categoriaBonita} ${locLabel}`} />
          <div className="sticky top-24">
            <AdBanner variant="sidebar" />
          </div>
        </div>
      </div>
    </main>
  );
}
