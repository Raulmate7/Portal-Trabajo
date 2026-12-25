import { cache } from 'react';
import pool from '@/lib/db';
import Link from 'next/link';
import { Metadata } from 'next';
import AdBanner from '@/components/AdBanner';
import Breadcrumbs from '@/components/Breadcrumbs';
import { BASE_URL , safeJsonLdString } from '@/lib/constants';
import { slugify } from '@/lib/slug';
import StickyDesktopAd from '@/components/StickyDesktopAd';
import { extractAnnualSalaryEur } from '@/lib/salary';

export const revalidate = 3600; // ISR cada 1 hora

export async function generateMetadata(): Promise<Metadata> {
  const currentYear = new Date().getFullYear();
  const companies = await getRemoteCompanies();
  const totalRemoteOffers = companies.reduce((acc, c) => acc + c.remoteCount, 0);
  const title = companies.length > 0
    ? `${companies.length} Empresas Remotas IT en España [${currentYear}]`
    : `Empresas Remotas IT en España [${currentYear}]`;
  const description = totalRemoteOffers > 0
    ? `Ranking ${currentYear} de ${companies.length} empresas con ${totalRemoteOffers} vacantes 100% remoto en España. Consulta salarios medios reales, stacks y aplica hoy.`
    : 'Descubre las empresas tecnológicas que ofrecen vacantes 100% remoto en España con salarios medios reales, stacks técnicos y ofertas activas.';
  return {
    title: { absolute: `${title} | Portal Trabajo IT` },
    description,
    alternates: {
      canonical: `${BASE_URL}/empresas-remotas`,
    },
    openGraph: {
      title,
      description,
      url: `${BASE_URL}/empresas-remotas`,
      images: [
        {
          url: `${BASE_URL}/og-image.png`,
          width: 1200,
          height: 630,
          alt: 'Empresas que contratan en remoto — Portal Trabajo IT',
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [`${BASE_URL}/og-image.png`],
    },
  };
}

interface RemoteCompany {
  name: string;
  slug: string;
  remoteCount: number;
  averageSalary: number | null;
  topTechs: string[];
}

const getRemoteCompanies = cache(async (): Promise<RemoteCompany[]> => {
  const client = await pool.connect();
  try {
    const res = await client.query(`
      SELECT company, title, description_snippet, salary, salary_min, salary_max, salary_currency 
      FROM jobs 
      WHERE is_active = TRUE
        AND (moderation_status IS NULL OR moderation_status NOT IN ('pending_ai','flagged_ai','manual_rejected'))
        AND company IS NOT NULL
        AND LOWER(TRIM(company)) NOT IN ('desconocida', 'startup', 'confidencial', 'confidential', 'n/a', 'unknown', 'empresa', '')
        AND (location LIKE '%remoto%' OR location LIKE '%teletrabajo%' OR location LIKE '%remote%')
    `);

    const companyData: Record<string, { count: number; salaries: number[]; textConcat: string }> = {};

    for (const row of res.rows) {
      const company = row.company.trim();
      if (!companyData[company]) {
        companyData[company] = { count: 0, salaries: [], textConcat: '' };
      }
      companyData[company].count++;
      companyData[company].textConcat += ` ${row.title} ${row.description_snippet || ''}`;

      const eur = extractAnnualSalaryEur(row, { minEur: 15000, maxEur: 180000 });
      if (eur !== null) {
        companyData[company].salaries.push(eur);
      }
    }

    const techMatchers: Array<{ label: string; re: RegExp }> = [
      { label: 'React', re: /(?:^|[^a-z0-9])react(?:js)?(?:[^a-z0-9]|$)/i },
      { label: 'Angular', re: /(?:^|[^a-z0-9])angular(?:[^a-z0-9]|$)/i },
      { label: 'Vue', re: /(?:^|[^a-z0-9])vue(?:js)?(?:[^a-z0-9]|$)/i },
      { label: 'Node.js', re: /(?:^|[^a-z0-9])node(?:\.?js)?(?:[^a-z0-9]|$)/i },
      { label: 'Python', re: /(?:^|[^a-z0-9])python(?:[^a-z0-9]|$)/i },
      { label: 'Java', re: /(?:^|[^a-z0-9])java(?!script)(?:[^a-z0-9]|$)/i },
      { label: 'TypeScript', re: /(?:^|[^a-z0-9])typescript(?:[^a-z0-9]|$)/i },
      { label: 'AWS', re: /(?:^|[^a-z0-9])aws(?:[^a-z0-9]|$)/i },
      { label: 'Docker', re: /(?:^|[^a-z0-9])docker(?:[^a-z0-9]|$)/i },
      { label: 'Kubernetes', re: /(?:^|[^a-z0-9])(?:kubernetes|k8s)(?:[^a-z0-9]|$)/i },
      { label: 'Go', re: /(?:^|[^a-z0-9])(?:golang|go)(?:[^a-z0-9]|$)/i },
      { label: 'PHP', re: /(?:^|[^a-z0-9])php(?:[^a-z0-9]|$)/i },
      { label: 'Flutter', re: /(?:^|[^a-z0-9])flutter(?:[^a-z0-9]|$)/i },
    ];

    const sortedCompanies = Object.entries(companyData)
      .map(([name, data]) => {
        const slug = slugify(name);
        const averageSalary = data.salaries.length >= 2
          ? Math.round(data.salaries.reduce((sum, s) => sum + s, 0) / data.salaries.length)
          : null;

        const topTechs = techMatchers
          .filter((m) => m.re.test(data.textConcat))
          .map((m) => m.label)
          .slice(0, 3);

        return {
          name,
          slug,
          remoteCount: data.count,
          averageSalary,
          topTechs,
        };
      })
      .sort((a, b) => b.remoteCount - a.remoteCount)
      .slice(0, 30);

    return sortedCompanies;
  } catch (error) {
    console.error('Error fetching remote companies:', error);
    return [];
  } finally {
    client.release();
  }
});

export default async function RemoteCompaniesPage() {
  const companies = await getRemoteCompanies();
  const totalRemoteOffers = companies.reduce((acc, c) => acc + c.remoteCount, 0);

  const breadcrumbs = [
    { label: 'Inicio', href: '/' },
    { label: 'Empresas', href: '/empresas' },
    { label: 'Empresas en Remoto' }
  ];

  const itemListJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: 'Ranking de Empresas que Contratan en Remoto en España',
    description: 'Directorio de empresas de desarrollo de software con vacantes 100% en remoto.',
    numberOfItems: companies.length,
    itemListElement: companies.map((c, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: c.name,
      url: `${BASE_URL}/empresas/${c.slug}`
    }))
  };

  const faqJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    'mainEntity': [
      {
        '@type': 'Question',
        'name': '¿Qué empresas ofrecen más trabajo en remoto en el sector IT en España?',
        'acceptedAnswer': {
          '@type': 'Answer',
          'text': `Actualmente, empresas como ${companies.slice(0, 4).map(c => c.name).join(', ')} lideran la publicación de ofertas 100% teletrabajo en nuestro portal.`
        }
      },
      {
        '@type': 'Question',
        'name': '¿Cuál es el salario medio de los puestos en remoto?',
        'acceptedAnswer': {
          '@type': 'Answer',
          'text': 'El salario medio para vacantes de desarrollo de software en remoto en España oscila entre los 38.000€ y 65.000€ brutos anuales según la experiencia y stack técnico.'
        }
      }
    ]
  };

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] pb-16">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(itemListJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(faqJsonLd) }}
      />

      {/* Cabecera Operativa */}
      <header className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] pt-[calc(var(--nav)+24px)] pb-8">
        <div className="wrap space-y-4">
          <Breadcrumbs items={breadcrumbs} />
          <div className="max-w-3xl space-y-2">
            <span className="font-mono text-[13px] font-medium text-[var(--accent-primary)] block">
              100% TELETRABAJO &amp; REMOTO
            </span>
            <h1 className="text-[length:var(--t-h2)] font-medium leading-[1.08] tracking-[var(--display-tracking)] text-[var(--text-primary)] m-0">
              {companies.length > 0 ? `${companies.length} ` : ''}Empresas que contratan en remoto en España
            </h1>
            <p className="text-[16px] text-[var(--text-secondary)] leading-relaxed m-0">
              Directorio con las organizaciones tecnológicas que ofrecen puestos 100% remotos en España.
            </p>
          </div>
        </div>
      </header>

      <div className="wrap py-8 space-y-8">
        <AdBanner variant="inline" />

        {/* Resumen de Métricas */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="ledger-card p-6 text-center">
            <span className="font-mono text-[13px] text-[var(--text-muted)] block mb-1">Empresas en remoto</span>
            <p className="font-mono tabular-nums text-[28px] font-medium text-[var(--text-primary)] m-0">{companies.length}</p>
            <span className="text-[13px] text-[var(--text-secondary)] mt-1 block">Empresas analizadas activas</span>
          </div>
          <div className="ledger-card p-6 text-center">
            <span className="font-mono text-[13px] text-[var(--text-muted)] block mb-1">Ofertas 100% remoto</span>
            <p className="font-mono tabular-nums text-[28px] font-medium text-[var(--status-emerald)] m-0">{totalRemoteOffers}</p>
            <span className="text-[13px] text-[var(--text-secondary)] mt-1 block">Vacantes disponibles en tiempo real</span>
          </div>
          <div className="ledger-card p-6 text-center">
            <span className="font-mono text-[13px] text-[var(--text-muted)] block mb-1">Salario medio estimado</span>
            {(() => {
              const companiesWithSalary = companies.filter((c) => typeof c.averageSalary === 'number' && c.averageSalary > 0);
              const totalWeighted = companiesWithSalary.reduce((s, c) => s + (c.averageSalary || 0) * c.remoteCount, 0);
              const weightSum = companiesWithSalary.reduce((s, c) => s + c.remoteCount, 0);
              const realAvg = companiesWithSalary.length >= 3 && weightSum > 0
                ? Math.round(totalWeighted / weightSum)
                : null;
              return realAvg ? (
                <p className="font-mono tabular-nums text-[28px] font-medium text-[var(--accent-primary)] m-0">
                  {realAvg.toLocaleString('es-ES')} €
                </p>
              ) : (
                <div className="space-y-1">
                  <p className="font-mono tabular-nums text-[28px] font-medium text-[var(--text-primary)] m-0">N/D</p>
                  <Link href="/salarios" className="text-[12px] text-[var(--accent-primary)] hover:underline">
                    Consultar Calculadora Salarial →
                  </Link>
                </div>
              );
            })()}
            <span className="text-[13px] text-[var(--text-secondary)] mt-1 block">Promedio ponderado en ofertas con sueldo público</span>
          </div>
        </div>

        {/* Lista de Empresas */}
        <div className="space-y-4">
          <h2 className="text-[22px] font-medium tracking-[-0.02em] text-[var(--text-primary)] m-0">
            Ranking de contratación en teletrabajo
          </h2>

          <div className="grid grid-cols-1 gap-4">
            {companies.map((company, index) => (
              <div
                key={company.slug}
                className="ledger-card ledger-card-interactive p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4"
              >
                <div className="flex items-center gap-4">
                  <span className="w-10 h-10 rounded-[var(--r-md)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)] flex items-center justify-center font-mono tabular-nums font-medium text-[var(--text-primary)] text-[14px] shrink-0">
                    #{index + 1}
                  </span>
                  <div>
                    <h3 className="text-[18px] font-medium text-[var(--text-primary)] m-0">
                      <Link href={`/empresas/${company.slug}`} className="hover:text-[var(--accent-primary)] transition-colors">
                        {company.name}
                      </Link>
                    </h3>
                    <div className="flex flex-wrap gap-2 items-center mt-2">
                      <span className="font-mono tabular-nums text-[13px] font-medium text-[var(--status-emerald)] bg-[var(--status-emerald-tint)] px-2.5 py-0.5 rounded-[var(--r-sm)] border border-[var(--status-emerald)]/25">
                        {company.remoteCount} {company.remoteCount === 1 ? 'oferta en remoto' : 'ofertas en remoto'}
                      </span>
                      {company.averageSalary && (
                        <span className="font-mono tabular-nums text-[13px] font-medium text-[var(--text-secondary)] bg-[var(--bg-subtle)] px-2.5 py-0.5 rounded-[var(--r-sm)] border border-[var(--border-subtle)]">
                          ~{company.averageSalary.toLocaleString('es-ES')} €/año
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4 border-t md:border-t-0 pt-4 md:pt-0 border-[var(--border-subtle)]">
                  {company.topTechs.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {company.topTechs.map(tech => (
                        <span key={tech} className="font-mono text-[13px] font-medium bg-[var(--bg-subtle)] text-[var(--text-secondary)] px-2.5 py-0.5 rounded-[var(--r-sm)] border border-[var(--border-subtle)]">
                          {tech}
                        </span>
                      ))}
                    </div>
                  )}

                  <Link
                    href={`/empresas/${company.slug}`}
                    className="btn-primary text-[14px] shrink-0 w-full sm:w-auto"
                  >
                    Ver ofertas →
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </div>

        <AdBanner variant="inline" />
      </div>
      <StickyDesktopAd />
    </main>
  );
}
