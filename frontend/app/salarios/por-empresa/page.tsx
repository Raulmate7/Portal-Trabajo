import pool from '@/lib/db';
import Link from 'next/link';
import Breadcrumbs from '@/components/Breadcrumbs';
import AdBanner from '@/components/AdBanner';
import { Metadata } from 'next';
import { BASE_URL , safeJsonLdString } from '@/lib/constants';
import { slugify } from '@/lib/slug';

export const revalidate = 3600; // Cache 1 hora

export const metadata: Metadata = {
  title: 'Salarios IT por Empresa en España [2026] | Comparativa de Sueldos',
  description: 'Descubre los salarios medios pagados por las principales empresas tecnológicas que contratan programadores en España. Ranking por sueldo bruto estimado y teletrabajo.',
  alternates: {
    canonical: `${BASE_URL}/salarios/por-empresa`,
  },
  openGraph: {
    title: 'Salarios IT por Empresa en España [2026] | Portal Trabajo',
    description: 'Ranking y sueldos medios pagados por las empresas tech en España.',
    url: `${BASE_URL}/salarios/por-empresa`,
    images: [
      {
        url: `${BASE_URL}/og-image.png`,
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
    images: [`${BASE_URL}/og-image.png`],
  },
};

async function getCompanySalaries() {
  const client = await pool.connect();
  try {
    const sql = `
      SELECT company, COUNT(*) as job_count, GROUP_CONCAT(salary SEPARATOR '||') as salaries
      FROM jobs 
      WHERE is_active = TRUE AND company IS NOT NULL AND company != '' AND company != 'Desconocida'
      GROUP BY company
      HAVING job_count >= 2
      ORDER BY job_count DESC
      LIMIT 25
    `;
    const res = await client.query(sql);

    const companies = [];

    for (const row of res.rows) {
      const companyName = row.company;
      const slug = slugify(companyName);
      const salariesArr = Array.isArray(row.salaries)
        ? row.salaries
        : (typeof row.salaries === 'string' ? row.salaries.split('||') : []);

      let sumSalary = 0;
      let countWithSalary = 0;

      for (const salary of salariesArr) {
        if (!salary) continue;
        const cleanStr = salary.replace(/\./g, '').replace(/,/g, '.').replace(/\s/g, '');
        const numbers = cleanStr.match(/\d+(\.\d+)?/g);
        if (!numbers || numbers.length === 0) continue;

        const parsedNums = numbers.map((n: string) => parseFloat(n)).filter((n: number) => !isNaN(n));
        let val = 0;
        if (parsedNums.length >= 2) {
          val = (parsedNums[0] + parsedNums[1]) / 2;
        } else if (parsedNums.length === 1) {
          val = parsedNums[0];
        }

        if (val > 0 && val < 5000) val = val * 12;

        if (val >= 12000 && val <= 150000) {
          sumSalary += val;
          countWithSalary++;
        }
      }

      const avgSalary = countWithSalary > 0 ? Math.round(sumSalary / countWithSalary) : null;

      companies.push({
        name: companyName,
        slug,
        jobCount: Number(row.job_count),
        avgSalary
      });
    }

    return companies.sort((a, b) => (b.avgSalary || 0) - (a.avgSalary || 0));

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
            <h1 className="text-[var(--t-h2)] font-medium leading-[1.08] tracking-[var(--display-tracking)] text-[var(--text-primary)] m-0">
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

        {/* Tabla / Ranking */}
        <div className="ledger-card overflow-hidden">
          <div className="p-6 border-b border-[var(--border-subtle)]">
            <h2 className="text-[20px] font-medium tracking-[-0.02em] text-[var(--text-primary)] m-0">
              Ranking de retribución por empresa
            </h2>
            <p className="text-[14px] text-[var(--text-secondary)] mt-1 mb-0">
              Basado en análisis de ofertas de trabajo activas publicadas por cada empresa en España.
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[var(--bg-subtle)] text-[var(--text-secondary)] font-mono text-[13px] border-b border-[var(--border-strong)]">
                  <th className="py-3.5 px-6 font-medium">Posición / Empresa</th>
                  <th className="py-3.5 px-6 font-medium text-right">Ofertas activas</th>
                  <th className="py-3.5 px-6 font-medium text-right">Salario medio estimado</th>
                  <th className="py-3.5 px-6 font-medium text-right">Ficha</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)] text-[14px]">
                {companies.map((company, index) => (
                  <tr key={company.slug} className="hover:bg-[var(--bg-canvas)] transition-colors">
                    <td className="py-4 px-6 font-medium text-[var(--text-primary)]">
                      <div className="flex items-center gap-3">
                        <span className="w-7 h-7 rounded-[var(--r-sm)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-[var(--text-secondary)] font-mono tabular-nums text-[13px] flex items-center justify-center font-medium shrink-0">
                          {index + 1}
                        </span>
                        <Link href={`/empresas/${company.slug}`} className="hover:text-[var(--accent-primary)] transition-colors">
                          {company.name}
                        </Link>
                      </div>
                    </td>
                    <td className="py-4 px-6 text-right font-mono tabular-nums text-[13px] text-[var(--text-secondary)]">
                      {company.jobCount} {company.jobCount === 1 ? 'oferta' : 'ofertas'}
                    </td>
                    <td className="py-4 px-6 text-right font-mono tabular-nums font-medium text-[var(--status-emerald)] text-[15px]">
                      {company.avgSalary ? `${company.avgSalary.toLocaleString('es-ES')} € / año` : 'Consultar'}
                    </td>
                    <td className="py-4 px-6 text-right">
                      <Link
                        href={`/empresas/${company.slug}`}
                        className="link-arrow text-[14px] text-[var(--accent-primary)]"
                      >
                        Ver ficha →
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <AdBanner variant="multiplex" />
      </div>
    </main>
  );
}
