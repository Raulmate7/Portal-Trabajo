import pool from "@/lib/db";
import Link from "next/link";
import Breadcrumbs from "@/components/Breadcrumbs";
import AdBanner from "@/components/AdBanner";
import SubscribeForm from "@/components/SubscribeForm";
import { Metadata } from "next";
import { BASE_URL , safeJsonLdString } from "@/lib/constants";
import { slugify } from "@/lib/slug";

export const revalidate = 1800; // Cache 30 min — el directorio de empresas no cambia con alta frecuencia

export const metadata: Metadata = {
  title: 'Directorio de Empresas IT en España | Portal Trabajo',
  description: 'Explora las principales empresas que contratan programadores y profesionales de informática en España. Compara salarios medios y porcentaje de trabajo remoto.',
  alternates: {
    canonical: '/empresas',
  },
  openGraph: {
    title: 'Directorio de Empresas IT en España | Portal Trabajo',
    description: 'Explora las principales empresas que contratan programadores y profesionales de informática en España.',
    url: `${BASE_URL}/empresas`,
    images: [
      {
        url: `${BASE_URL}/og-image.png`,
        width: 1200,
        height: 630,
        alt: 'Directorio de Empresas IT en España',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Directorio de Empresas IT en España | Portal Trabajo',
    description: 'Explora las principales empresas que contratan programadores en España.',
    images: [`${BASE_URL}/og-image.png`],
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
}

function parseCompanyStats(salaries: (string | null)[], locations: (string | null)[]) {
  let countWithSalary = 0;
  let sumSalary = 0;
  let remoteCount = 0;

  for (const loc of locations) {
    if (loc) {
      const text = loc.toLowerCase();
      if (text.includes('remoto') || text.includes('teletrabajo') || text.includes('remote')) {
        remoteCount++;
      }
    }
  }

  for (const salary of salaries) {
    if (salary) {
      const cleanStr = salary.replace(/\./g, '').replace(/\s/g, '');
      const numbers = cleanStr.match(/\d+/g);
      if (numbers && numbers.length > 0) {
        const parsedNums = numbers.map((n: string) => parseInt(n));
        let val = 0;
        if (parsedNums.length >= 2) {
          val = (parsedNums[0] + parsedNums[1]) / 2;
        } else {
          val = parsedNums[0];
        }

        if (val > 0 && val < 5000) {
          val = val * 12; // mensual a anual
        }

        if (val >= 12000 && val <= 150000) {
          sumSalary += val;
          countWithSalary++;
        }
      }
    }
  }

  const averageSalary = countWithSalary > 0 ? Math.round(sumSalary / countWithSalary) : null;
  const remoteRatio = locations.length > 0 ? Math.round((remoteCount / locations.length) * 100) : 0;

  return {
    averageSalary,
    remoteRatio,
  };
}

async function getCompanies(): Promise<CompanyItem[]> {
  const client = await pool.connect();
  try {
    const sql = `
      SELECT 
        company,
        COUNT(*) as job_count,
        GROUP_CONCAT(salary SEPARATOR '||') as salaries,
        GROUP_CONCAT(location SEPARATOR '||') as locations
      FROM jobs 
      WHERE is_active = TRUE AND company IS NOT NULL AND company != 'Desconocida' AND company != ''
      GROUP BY company
      ORDER BY job_count DESC
    `;
    const res = await client.query(sql);
    
    return res.rows.map((row: any) => {
      const salariesArr = Array.isArray(row.salaries) 
        ? row.salaries 
        : (typeof row.salaries === 'string' ? row.salaries.split('||') : []);
      const locationsArr = Array.isArray(row.locations) 
        ? row.locations 
        : (typeof row.locations === 'string' ? row.locations.split('||') : []);

      const { averageSalary, remoteRatio } = parseCompanyStats(salariesArr, locationsArr);
      return {
        name: row.company,
        slug: slugify(row.company),
        jobCount: Number(row.job_count),
        averageSalary,
        remoteRatio
      };
    });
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
  
  const itemListJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: 'Directorio de empresas tecnológicas en España',
    description: 'Empresas del sector IT con ofertas de empleo activas en España.',
    numberOfItems: companies.length,
    itemListElement: companies.map((c, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      url: `${BASE_URL}/empresas/${c.slug}`,
      name: c.name
    }))
  };

  return (
    <div className="container mx-auto px-4 py-8 max-w-7xl">
      <script 
        type="application/ld+json" 
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(breadcrumbJsonLd) }} 
      />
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
        <h1 className="text-[var(--t-h2)] font-medium leading-[1.08] tracking-[var(--display-tracking)] text-[var(--text-primary)] m-0">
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
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {companies.map((company) => (
                <div key={company.slug} className="ledger-card ledger-card-interactive flex flex-col justify-between p-5 space-y-4">
                  <div>
                    <div className="flex justify-between items-start gap-2 mb-3">
                      <h3 className="text-[17px] font-medium text-[var(--text-primary)] leading-snug hover:text-[var(--accent-primary)] transition-colors m-0">
                        <Link href={`/empresas/${company.slug}`}>
                          {company.name}
                        </Link>
                      </h3>
                      <span className="font-mono tabular-nums text-[13px] font-medium px-2.5 py-0.5 rounded-[var(--r-sm)] bg-[var(--accent-tint)] text-[var(--accent-primary)] border border-[var(--border-accent)] shrink-0 whitespace-nowrap">
                        {company.jobCount} {company.jobCount === 1 ? 'oferta' : 'ofertas'}
                      </span>
                    </div>

                    <div className="space-y-2 text-[13px]">
                      <div className="flex justify-between items-center text-[var(--text-secondary)]">
                        <span>Salario medio</span>
                        <span className="font-mono tabular-nums font-medium text-[var(--status-emerald)]">
                          {company.averageSalary ? `${company.averageSalary.toLocaleString('es-ES')}€` : 'N/D'}
                        </span>
                      </div>
                      <div className="flex justify-between items-center text-[var(--text-secondary)]">
                        <span>Teletrabajo</span>
                        <span className="font-mono tabular-nums font-medium text-[var(--text-primary)]">
                          {company.remoteRatio}%
                        </span>
                      </div>

                      <div className="w-full h-1.5 bg-[var(--bg-subtle)] rounded-[var(--r-sm)] overflow-hidden">
                        <div
                          className="h-full bg-[var(--accent-primary)]"
                          style={{ width: `${company.remoteRatio}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  <Link href={`/empresas/${company.slug}`} className="btn-secondary w-full text-[14px]">
                    Ver empleos →
                  </Link>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Sidebar */}
        <aside className="lg:col-span-4 space-y-5 lg:sticky lg:top-[88px]">
          <SubscribeForm location="Empresas en España" />
          <AdBanner variant="sidebar" />
        </aside>
      </div>
    </div>
  );
}
