import pool from '@/lib/db';
import Link from 'next/link';
import Breadcrumbs from '@/components/Breadcrumbs';
import AdBanner from '@/components/AdBanner';
import CompanySalaryDirectoryClient, { type CompanySalaryRow } from './CompanySalaryDirectoryClient';
import { Metadata } from 'next';
import { BASE_URL, safeJsonLdString } from '@/lib/constants';
import { slugify } from '@/lib/slug';
import { computeSalaryStatsSummary, type SalaryInput } from '@/lib/salary';
import { execLocalRedisCommands } from '@/lib/rate-limit';
import { SPAIN_NATIONAL_SALARY_FILTER } from '@/lib/salarios';

export const revalidate = 3600; // Cache 1 hora

export const metadata: Metadata = {
  title: 'Salarios IT por Empresa en España [2026] | Comparativa de Sueldos',
  description: 'Descubre los salarios medios pagados por las principales empresas tecnológicas que contratan programadores en España. Ranking por sueldo bruto estimado y teletrabajo.',
  alternates: {
    canonical: `${BASE_URL}/salarios/por-empresa`,
  },
  openGraph: {
    title: 'Salarios IT por Empresa en España [2026]',
    description: 'Ranking y sueldos medios pagados por las empresas tech en España.',
    url: `${BASE_URL}/salarios/por-empresa`,
    images: [
      {
        url: `${BASE_URL}/salarios/por-empresa/opengraph-image`,
        width: 1200,
        height: 630,
        alt: 'Salarios IT por Empresa',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Salarios IT por Empresa en España [2026]',
    description: 'Ranking de sueldos medios por empresa tecnológica en España.',
    images: [`${BASE_URL}/salarios/por-empresa/opengraph-image`],
  },
};

async function getCompanySalaries(): Promise<CompanySalaryRow[]> {
  const redisUrl = process.env.REDIS_URL;
  const cacheKey = 'salarios:por_empresa:v1';
  if (redisUrl) {
    try {
      const [cachedRaw] = await execLocalRedisCommands(redisUrl, [['GET', cacheKey]]);
      if (typeof cachedRaw === 'string' && cachedRaw) {
        return JSON.parse(cachedRaw) as CompanySalaryRow[];
      }
    } catch {}
  }

  const client = await pool.connect();
  try {
    const sql = `
      SELECT company, salary, salary_min, salary_max, salary_currency, work_mode, location, category
      FROM jobs
      WHERE is_active = TRUE
        AND (moderation_status IS NULL OR moderation_status NOT IN ('pending_ai','flagged_ai','manual_rejected'))
        AND company IS NOT NULL
        AND LOWER(TRIM(company)) NOT IN ('desconocida', 'startup', 'confidencial', 'confidential', 'n/a', 'unknown', 'empresa', '')
        ${SPAIN_NATIONAL_SALARY_FILTER}
    `;
    const res = await client.query(sql);

    const byCompany = new Map<
      string,
      {
        name: string;
        slug: string;
        jobCount: number;
        remoteCount: number;
        categories: Set<string>;
        salaryRows: SalaryInput[];
      }
    >();

    for (const row of res.rows) {
      const companyName = String(row.company || '').trim();
      if (!companyName) continue;
      let entry = byCompany.get(companyName);
      if (!entry) {
        entry = {
          name: companyName,
          slug: slugify(companyName),
          jobCount: 0,
          remoteCount: 0,
          categories: new Set<string>(),
          salaryRows: [],
        };
        byCompany.set(companyName, entry);
      }
      entry.jobCount++;
      const locLower = `${row.work_mode || ''} ${row.location || ''}`.toLowerCase();
      if (locLower.includes('remoto') || locLower.includes('remote') || locLower.includes('teletrabajo')) {
        entry.remoteCount++;
      }
      if (row.category) entry.categories.add(String(row.category));
      entry.salaryRows.push(row);
    }

    const withStats = Array.from(byCompany.values())
      .map((c) => {
        const s = computeSalaryStatsSummary(c.salaryRows, { minEur: 12000, maxEur: 180000 });
        return {
          name: c.name,
          slug: c.slug,
          jobCount: c.jobCount,
          countWithSalary: s.count,
          transparencyPct: c.jobCount > 0 ? Math.round((s.count / c.jobCount) * 100) : 0,
          medianSalary: s.median ?? s.average,
          p25Salary: s.p25,
          p75Salary: s.p75,
          remotePct: c.jobCount > 0 ? Math.round((c.remoteCount / c.jobCount) * 100) : 0,
          categories: Array.from(c.categories).slice(0, 4),
        };
      })
      .filter((c) => c.countWithSalary >= 2)
      // R3-M05-022: Priorizar empresas con muestra estadística fiable (n >= 3) sobre outliers n=2
      .sort((a, b) => {
        const aReliable = a.countWithSalary >= 3 ? 1 : 0;
        const bReliable = b.countWithSalary >= 3 ? 1 : 0;
        if (aReliable !== bReliable) return bReliable - aReliable;
        return (b.medianSalary || 0) - (a.medianSalary || 0) || b.transparencyPct - a.transparencyPct;
      })
      .slice(0, 30);

    if (redisUrl) {
      await execLocalRedisCommands(redisUrl, [
        ['SET', cacheKey, JSON.stringify(withStats), 'EX', '3600'],
      ]).catch(() => {});
    }

    return withStats;
  } catch (error) {
    console.error("Error cargando salarios por empresa:", error);
    return [];
  } finally {
    client.release();
  }
}

export default async function SalariosPorEmpresaPage() {
  const companies = await getCompanySalaries();

  const itemListSchema = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: 'Salarios Medios IT por Empresa en España',
    description: 'Ranking de empresas tecnológicas por salario medio bruto anual pagado a sus desarrolladores.',
    numberOfItems: companies.length,
    itemListElement: companies.map((c, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: c.name,
      url: `${BASE_URL}/empresas/${c.slug}`
    }))
  };

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] pb-16">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLdString(itemListSchema) }} />

      {/* Cabecera Operativa */}
      <header className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] pt-[calc(var(--nav)+24px)] pb-8">
        <div className="wrap space-y-4">
          <Breadcrumbs items={[
            { label: 'Inicio', href: '/' },
            { label: 'Salarios', href: '/salarios' },
            { label: 'Por empresa' }
          ]} />
          <div className="max-w-3xl space-y-2">
            <span className="font-mono text-[13px] font-medium text-[var(--accent-primary)] block">
              RANKING RETRIBUTIVO · EMPRESAS IT 2026
            </span>
            <h1 className="text-[length:var(--t-h2)] font-medium leading-[1.08] tracking-[var(--display-tracking)] text-[var(--text-primary)] m-0">
              Salarios IT por empresa
            </h1>
            <p className="text-[16px] text-[var(--text-secondary)] leading-relaxed m-0">
              Compara la retribución bruta media estimada ofertada por las principales empresas tecnológicas en España.
            </p>
          </div>
        </div>
      </header>

      <div className="wrap py-8 space-y-8">
        <AdBanner variant="inline" />

        {/* Tabla / Ranking M05-009 */}
        <CompanySalaryDirectoryClient companies={companies} />

        <AdBanner variant="multiplex" />
      </div>
    </main>
  );
}
