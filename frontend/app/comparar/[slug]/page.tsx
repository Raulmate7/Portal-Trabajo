import pool from '@/lib/db';
import AdBanner from '@/components/AdBanner';
import Link from 'next/link';
import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { BASE_URL, safeJsonLdString } from '@/lib/constants';
import { COMPARE_LABELS as labelMap, COMPARE_CITY_KEYS as CITY_KEYS, ALL_COMPARE_SLUGS } from '@/lib/comparar';
import { KNOWN_SECTOR_SLUGS } from '@/lib/sectorParser';
import { extractAnnualSalaryEur } from '@/lib/salary';

export const revalidate = 86400; // Cache 24h (ISR)

type Props = {
  params: Promise<{ slug: string }>;
};

export async function generateStaticParams() {
  return ALL_COMPARE_SLUGS.map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const parts = slug.split('-vs-');
  if (parts.length !== 2 || !labelMap[parts[0]] || !labelMap[parts[1]]) {
    return {
      title: 'Comparativa no encontrada',
      robots: { index: false, follow: false },
    };
  }

  const tech1 = labelMap[parts[0]] || (parts[0].charAt(0).toUpperCase() + parts[0].slice(1));
  const tech2 = labelMap[parts[1]] || (parts[1].charAt(0).toUpperCase() + parts[1].slice(1));

  const ogImageUrl = `${BASE_URL}/comparar/${slug}/opengraph-image`;

  return {
    title: `Comparativa ${tech1} vs ${tech2} [2026] | ¿Cuál elegir para trabajar?`,
    description: `Comparamos ${tech1} vs ${tech2} en el mercado laboral tecnológico de España. Analizamos salarios medios, ofertas activas, porcentaje de teletrabajo y empresas destacadas.`,
    alternates: {
      canonical: `${BASE_URL}/comparar/${slug}`,
    },
    openGraph: {
      title: `Comparativa ${tech1} vs ${tech2} [2026] | ¿Cuál tiene mejor sueldo?`,
      description: `Comparamos ${tech1} vs ${tech2} en el mercado laboral de España: salarios medios, ofertas de empleo, empresas y teletrabajo.`,
      url: `${BASE_URL}/comparar/${slug}`,
      images: [
        {
          url: ogImageUrl,
          width: 1200,
          height: 630,
          alt: `Comparativa ${tech1} vs ${tech2} — Portal Trabajo IT`,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: `Comparativa ${tech1} vs ${tech2} [2026] | Salarios y Empleo`,
      description: `Comparamos sueldos y vacantes de ${tech1} vs ${tech2} en España.`,
      images: [ogImageUrl],
    }
  };
}

async function getTechStats(techKey: string) {
  const techName = labelMap[techKey] || techKey;
  const isCity = CITY_KEYS.has(techKey);
  const client = await pool.connect();
  try {
    const modFilter = `(moderation_status IS NULL OR moderation_status NOT IN ('pending_ai','flagged_ai','manual_rejected'))`;
    let filterCondition = '';
    let filterParams: string[] = [];

    if (isCity) {
      filterCondition = `(location ILIKE $1 OR title ILIKE $2 OR description_snippet ILIKE $2)`;
      filterParams = [`%${techName}%`, `%${techName}%`];
    } else if (techKey === 'go') {
      filterCondition = `(title REGEXP $1 OR description_snippet REGEXP $2)`;
      filterParams = ['(^|[^a-zA-Z0-9])(go|golang)([^a-zA-Z0-9]|$)', '(^|[^a-zA-Z0-9])(go|golang)([^a-zA-Z0-9]|$)'];
    } else if (techKey === 'java') {
      filterCondition = `(title REGEXP $1 OR description_snippet REGEXP $2)`;
      filterParams = ['(^|[^a-zA-Z0-9])java([^a-zA-Z0-9]|$)', '(^|[^a-zA-Z0-9])java([^a-zA-Z0-9]|$)'];
    } else {
      filterCondition = `(title ILIKE $1 OR description_snippet ILIKE $2)`;
      filterParams = [`%${techName}%`, `%${techName}%`];
    }

    // 1. Total active jobs
    const countRes = await client.query(
      `SELECT COUNT(*) as count FROM jobs WHERE is_active = TRUE AND ${modFilter} AND ${filterCondition}`,
      filterParams
    );
    const count = parseInt(countRes.rows[0]?.count || '0', 10);

    // 2. Remote count
    const remoteRes = await client.query(
      `SELECT COUNT(*) as count FROM jobs 
       WHERE is_active = TRUE
         AND ${modFilter}
         AND ${filterCondition}
         AND (location ILIKE '%remoto%' OR location ILIKE '%teletrabajo%' OR location ILIKE '%remote%')`,
      filterParams
    );
    const remoteCount = parseInt(remoteRes.rows[0]?.count || '0', 10);
    const remotePct = count > 0 ? Math.round((remoteCount / count) * 100) : 0;

    // 3. Average salary (fetch jobs with salary)
    const salaryRes = await client.query(
      `SELECT salary, salary_min, salary_max, salary_currency FROM jobs 
       WHERE is_active = TRUE
         AND ${modFilter}
         AND ${filterCondition}
         AND ((salary_min IS NOT NULL AND salary_min > 0) OR (salary IS NOT NULL AND salary != 'Consultar' AND salary != ''))
       LIMIT 150`,
      filterParams
    );

    const salaries: number[] = [];
    for (const row of salaryRes.rows) {
      const eur = extractAnnualSalaryEur(row, { minEur: 15000, maxEur: 180000 });
      if (eur !== null) salaries.push(eur);
    }

    const averageSalary = salaries.length >= 3
      ? Math.round(salaries.reduce((sum, val) => sum + val, 0) / salaries.length)
      : null;

    // 4. Highlighted companies
    const companiesRes = await client.query(
      `SELECT DISTINCT company FROM jobs 
       WHERE is_active = TRUE
         AND ${modFilter}
         AND ${filterCondition}
         AND company IS NOT NULL
         AND LOWER(TRIM(company)) NOT IN ('desconocida', 'startup', 'confidencial', 'confidential', 'n/a', 'unknown', 'empresa', '')
       LIMIT 4`,
      filterParams
    );
    const companies = companiesRes.rows.map((row: any) => row.company);

    return {
      name: techName,
      key: techKey,
      count,
      remotePct,
      averageSalary,
      companies
    };

  } catch (error) {
    console.error(`Error in getTechStats for ${techName}:`, error);
    return {
      name: techName,
      key: techKey,
      count: 0,
      remotePct: 0,
      averageSalary: null,
      companies: []
    };
  } finally {
    client.release();
  }
}

export default async function ComparisonPage({ params }: Props) {
  const { slug } = await params;
  const parts = slug.split('-vs-');

  if (parts.length !== 2 || !labelMap[parts[0]] || !labelMap[parts[1]]) {
    notFound();
  }

  const [techKey1, techKey2] = parts;
  const stats1 = await getTechStats(techKey1);
  const stats2 = await getTechStats(techKey2);

  const name1 = stats1.name;
  const name2 = stats2.name;

  // Determinar ganadores para resaltar visualmente
  const salaryWinner = stats1.averageSalary && stats2.averageSalary
    ? (stats1.averageSalary > stats2.averageSalary ? name1 : name2)
    : null;
  const demandWinner = stats1.count > stats2.count ? name1 : name2;
  const remoteWinner = stats1.remotePct > stats2.remotePct ? name1 : name2;

  const getJobsHref = (key: string) => {
    if (key === 'remoto') return '/trabajos/informatica-tecnologia-remoto';
    if (CITY_KEYS.has(key)) return `/trabajos/informatica-tecnologia-en-${key}`;
    if (key === 'net') return '/trabajos/csharp';
    if (KNOWN_SECTOR_SLUGS.has(key)) return `/trabajos/${key}`;
    return `/?q=${encodeURIComponent(labelMap[key] || key)}`;
  };

  const faqSchema = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    'mainEntity': [
      {
        '@type': 'Question',
        'name': `¿Qué tecnología tiene más ofertas de empleo en España, ${name1} o ${name2}?`,
        'acceptedAnswer': {
          '@type': 'Answer',
          'text': `Actualmente, ${demandWinner} tiene un mayor número de vacantes en el mercado laboral con ${Math.max(stats1.count, stats2.count).toLocaleString('es-ES')} ofertas de empleo activas, superando a ${demandWinner === name1 ? name2 : name1}.`
        }
      },
      {
        '@type': 'Question',
        'name': `¿Cuál tiene mejor salario medio, ${name1} o ${name2}?`,
        'acceptedAnswer': {
          '@type': 'Answer',
          'text': stats1.averageSalary && stats2.averageSalary
            ? `El salario medio estimado para profesionales expertos en ${name1} es de ${stats1.averageSalary.toLocaleString('es-ES')}€ brutos anuales, mientras que para ${name2} es de ${stats2.averageSalary.toLocaleString('es-ES')}€, siendo ${salaryWinner} la opción con mayor retribución media.`
            : `Ambas tecnologías ofrecen excelentes bandas de retribución en España, situando a los profesionales senior por encima de los 45.000€ brutos anuales.`
        }
      },
      {
        '@type': 'Question',
        'name': `¿Cuál ofrece mayor tasa de teletrabajo, ${name1} o ${name2}?`,
        'acceptedAnswer': {
          '@type': 'Answer',
          'text': `La tasa de ofertas en remoto puro o teletrabajo es del ${stats1.remotePct}% para ${name1} y del ${stats2.remotePct}% para ${name2}, siendo ${remoteWinner} la opción que ofrece mayor flexibilidad.`
        }
      }
    ]
  };

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] pb-16">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(faqSchema) }}
      />

      {/* Cabecera Split 6/6 */}
      <header className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] pt-[calc(var(--nav)+24px)] pb-8">
        <div className="wrap space-y-6">
          <div className="space-y-2 max-w-3xl">
            <span className="font-mono text-[13px] font-medium text-[var(--accent-primary)] block">
              COMPARATIVA TÉCNICA · ESPAÑA 2026
            </span>
            <h1 className="text-[length:var(--t-h2)] font-medium leading-[1.08] tracking-[var(--display-tracking)] text-[var(--text-primary)] m-0">
              {name1} vs {name2}
            </h1>
            <p className="text-[16px] text-[var(--text-secondary)] leading-relaxed m-0">
              Comparativa de salarios, demanda laboral y tasa de teletrabajo basada en ofertas activas en España.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-5 rounded-[var(--r-lg)] border border-[var(--border-accent)] bg-[var(--bg-canvas)] flex items-center justify-between gap-4">
              <div>
                <span className="font-mono text-[13px] text-[var(--accent-primary)] block">{name1}</span>
                <p className="font-mono tabular-nums text-[26px] font-medium text-[var(--text-primary)] m-0 mt-1">
                  {stats1.averageSalary ? `${stats1.averageSalary.toLocaleString('es-ES')}€` : 'N/D'}
                </p>
              </div>
              <div className="text-right font-mono tabular-nums text-[13px] text-[var(--text-secondary)]">
                <span className="block">{stats1.count.toLocaleString('es-ES')} vacantes</span>
                <span className="block">{stats1.remotePct}% remoto</span>
              </div>
            </div>

            <div className="p-5 rounded-[var(--r-lg)] border border-[var(--border-strong)] bg-[var(--bg-canvas)] flex items-center justify-between gap-4">
              <div>
                <span className="font-mono text-[13px] text-[var(--text-secondary)] block">{name2}</span>
                <p className="font-mono tabular-nums text-[26px] font-medium text-[var(--text-primary)] m-0 mt-1">
                  {stats2.averageSalary ? `${stats2.averageSalary.toLocaleString('es-ES')}€` : 'N/D'}
                </p>
              </div>
              <div className="text-right font-mono tabular-nums text-[13px] text-[var(--text-secondary)]">
                <span className="block">{stats2.count.toLocaleString('es-ES')} vacantes</span>
                <span className="block">{stats2.remotePct}% remoto</span>
              </div>
            </div>
          </div>
        </div>
      </header>

      <div className="wrap py-8 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Main Column */}
        <div className="lg:col-span-8 space-y-6">
          <AdBanner variant="inline" />

          {/* Tabla de Comparativa rápida */}
          <div className="ledger-card overflow-hidden">
            <div className="p-5 border-b border-[var(--border-subtle)]">
              <h2 className="text-[18px] font-medium text-[var(--text-primary)] m-0">
                Resumen de métricas clave
              </h2>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-[14px] border-collapse">
                <thead>
                  <tr className="bg-[var(--bg-subtle)] text-[var(--text-secondary)] font-mono text-[13px] border-b border-[var(--border-strong)]">
                    <th className="p-4 font-medium">Métrica</th>
                    <th className="p-4 font-medium text-[var(--accent-primary)]">{name1}</th>
                    <th className="p-4 font-medium text-[var(--text-primary)]">{name2}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  <tr>
                    <td className="p-4 font-medium text-[var(--text-secondary)]">Vacantes activas</td>
                    <td className="p-4 font-mono tabular-nums font-medium text-[var(--text-primary)]">
                      <span>{stats1.count.toLocaleString('es-ES')}</span>
                      {demandWinner === name1 && (
                        <span className="ml-2 inline-block px-2 py-0.5 rounded-[var(--r-sm)] bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] text-[13px]">
                          Líder
                        </span>
                      )}
                    </td>
                    <td className="p-4 font-mono tabular-nums font-medium text-[var(--text-primary)]">
                      <span>{stats2.count.toLocaleString('es-ES')}</span>
                      {demandWinner === name2 && (
                        <span className="ml-2 inline-block px-2 py-0.5 rounded-[var(--r-sm)] bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] text-[13px]">
                          Líder
                        </span>
                      )}
                    </td>
                  </tr>
                  <tr>
                    <td className="p-4 font-medium text-[var(--text-secondary)]">Salario medio estimado</td>
                    <td className="p-4 font-mono tabular-nums font-medium text-[var(--text-primary)]">
                      <span>{stats1.averageSalary ? `${stats1.averageSalary.toLocaleString('es-ES')}€ / año` : 'N/D'}</span>
                      {salaryWinner === name1 && (
                        <span className="ml-2 inline-block px-2 py-0.5 rounded-[var(--r-sm)] bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] text-[13px]">
                          Líder salarial
                        </span>
                      )}
                    </td>
                    <td className="p-4 font-mono tabular-nums font-medium text-[var(--text-primary)]">
                      <span>{stats2.averageSalary ? `${stats2.averageSalary.toLocaleString('es-ES')}€ / año` : 'N/D'}</span>
                      {salaryWinner === name2 && (
                        <span className="ml-2 inline-block px-2 py-0.5 rounded-[var(--r-sm)] bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] text-[13px]">
                          Líder salarial
                        </span>
                      )}
                    </td>
                  </tr>
                  <tr>
                    <td className="p-4 font-medium text-[var(--text-secondary)]">Porcentaje de teletrabajo</td>
                    <td className="p-4 font-mono tabular-nums font-medium text-[var(--text-primary)]">
                      <span>{stats1.remotePct}%</span>
                      {remoteWinner === name1 && (
                        <span className="ml-2 inline-block px-2 py-0.5 rounded-[var(--r-sm)] bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] text-[13px]">
                          Líder
                        </span>
                      )}
                    </td>
                    <td className="p-4 font-mono tabular-nums font-medium text-[var(--text-primary)]">
                      <span>{stats2.remotePct}%</span>
                      {remoteWinner === name2 && (
                        <span className="ml-2 inline-block px-2 py-0.5 rounded-[var(--r-sm)] bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] text-[13px]">
                          Líder
                        </span>
                      )}
                    </td>
                  </tr>
                  <tr>
                    <td className="p-4 font-medium text-[var(--text-secondary)]">Empresas que contratan</td>
                    <td className="p-4 text-[13px] text-[var(--text-secondary)] leading-relaxed">
                      {stats1.companies.length > 0 ? stats1.companies.join(', ') : 'Múltiples empresas'}
                    </td>
                    <td className="p-4 text-[13px] text-[var(--text-secondary)] leading-relaxed">
                      {stats2.companies.length > 0 ? stats2.companies.join(', ') : 'Múltiples empresas'}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* Gráficos / Barras duales: Cobalt Blueprint (#1f2de6) vs Slate Carbon (#383e4a) */}
          <div className="ledger-card p-6 md:p-8 space-y-6">
            <h3 className="text-[18px] font-medium text-[var(--text-primary)] m-0">Comparación gráfica</h3>

            {/* Vacantes */}
            <div className="space-y-2.5">
              <span className="font-mono text-[13px] text-[var(--text-muted)] block">Demanda de ofertas de trabajo</span>
              <div className="space-y-2 font-mono tabular-nums text-[13px]">
                <div className="flex justify-between items-center">
                  <span className="font-sans font-medium text-[var(--text-primary)]">{name1}</span>
                  <span className="font-medium text-[var(--text-primary)]">{stats1.count.toLocaleString('es-ES')}</span>
                </div>
                <div className="w-full bg-[var(--bg-subtle)] h-2.5 rounded-[var(--r-sm)] overflow-hidden">
                  <div className="bg-[var(--accent-primary)] h-full" style={{ width: `${Math.max(5, Math.round((stats1.count / (stats1.count + stats2.count || 1)) * 100))}%` }} />
                </div>

                <div className="flex justify-between items-center pt-1">
                  <span className="font-sans font-medium text-[var(--text-primary)]">{name2}</span>
                  <span className="font-medium text-[var(--text-primary)]">{stats2.count.toLocaleString('es-ES')}</span>
                </div>
                <div className="w-full bg-[var(--bg-subtle)] h-2.5 rounded-[var(--r-sm)] overflow-hidden">
                  <div className="bg-[var(--text-secondary)] h-full" style={{ width: `${Math.max(5, Math.round((stats2.count / (stats1.count + stats2.count || 1)) * 100))}%` }} />
                </div>
              </div>
            </div>

            {/* Salario */}
            {stats1.averageSalary && stats2.averageSalary && (
              <div className="space-y-2.5 border-t border-[var(--border-subtle)] pt-5">
                <span className="font-mono text-[13px] text-[var(--text-muted)] block">Salario medio bruto anual</span>
                <div className="space-y-2 font-mono tabular-nums text-[13px]">
                  <div className="flex justify-between items-center">
                    <span className="font-sans font-medium text-[var(--text-primary)]">{name1}</span>
                    <span className="font-medium text-[var(--text-primary)]">{stats1.averageSalary.toLocaleString('es-ES')} €</span>
                  </div>
                  <div className="w-full bg-[var(--bg-subtle)] h-2.5 rounded-[var(--r-sm)] overflow-hidden">
                    <div className="bg-[var(--accent-primary)] h-full" style={{ width: `${Math.max(5, Math.round((stats1.averageSalary / (stats1.averageSalary + stats2.averageSalary)) * 100))}%` }} />
                  </div>

                  <div className="flex justify-between items-center pt-1">
                    <span className="font-sans font-medium text-[var(--text-primary)]">{name2}</span>
                    <span className="font-medium text-[var(--text-primary)]">{stats2.averageSalary.toLocaleString('es-ES')} €</span>
                  </div>
                  <div className="w-full bg-[var(--bg-subtle)] h-2.5 rounded-[var(--r-sm)] overflow-hidden">
                    <div className="bg-[var(--text-secondary)] h-full" style={{ width: `${Math.max(5, Math.round((stats2.averageSalary / (stats1.averageSalary + stats2.averageSalary)) * 100))}%` }} />
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Análisis Editorial */}
          <div className="ledger-card p-6 md:p-8 space-y-4">
            <h3 className="text-[18px] font-medium text-[var(--text-primary)] m-0">
              Informe de comparación
            </h3>
            <div className="measure text-[15px] text-[var(--text-secondary)] leading-relaxed space-y-4">
              <p className="m-0">
                Analizamos a fondo las diferencias y similitudes en el mercado laboral entre{' '}
                <strong className="font-medium text-[var(--text-primary)]">{name1}</strong> y{' '}
                <strong className="font-medium text-[var(--text-primary)]">{name2}</strong> para ayudarte a decidir cuál de estas opciones encaja mejor con tu perfil en España en 2026.
              </p>
              <p className="m-0">
                En términos de volumen de vacantes activas en España, la opción con mayor demanda es{' '}
                <strong className="font-medium text-[var(--text-primary)]">{demandWinner}</strong> con{' '}
                <strong className="font-medium text-[var(--text-primary)]">{(demandWinner === name1 ? stats1.count : stats2.count).toLocaleString('es-ES')} ofertas activas</strong>, frente a las{' '}
                <strong className="font-medium text-[var(--text-primary)]">{(demandWinner === name1 ? stats2.count : stats1.count).toLocaleString('es-ES')} ofertas</strong> de su alternativa.{' '}
                {stats1.averageSalary && stats2.averageSalary ? (
                  <>
                    En cuanto a salarios, <strong className="font-medium text-[var(--text-primary)]">{salaryWinner}</strong> lidera la remuneración promedio en nuestra base de datos:{' '}
                    {name1} ofrece un salario medio de <strong className="font-medium text-[var(--text-primary)]">{stats1.averageSalary.toLocaleString('es-ES')}€</strong>, mientras que {name2} se sitúa en los{' '}
                    <strong className="font-medium text-[var(--text-primary)]">{stats2.averageSalary.toLocaleString('es-ES')}€</strong> brutos anuales.
                  </>
                ) : (
                  'Los datos salariales recopilados indican que ambas opciones ofrecen horquillas competitivas para perfiles con experiencia intermedia.'
                )}
              </p>
              <p className="m-0">
                Si buscas flexibilidad de localización, <strong className="font-medium text-[var(--text-primary)]">{remoteWinner}</strong> destaca con una tasa de teletrabajo del{' '}
                <strong className="font-medium text-[var(--text-primary)]">{remoteWinner === name1 ? stats1.remotePct : stats2.remotePct}%</strong>, frente al{' '}
                <strong className="font-medium text-[var(--text-primary)]">{remoteWinner === name1 ? stats2.remotePct : stats1.remotePct}%</strong> de puestos remotos en {remoteWinner === name1 ? name2 : name1}.
              </p>
              <p className="m-0">
                Si estás evaluando cambiar de rumbo profesional o negociar una subida salarial, consulta estadísticas por percentiles en la{' '}
                <Link href="/salarios" className="text-[var(--accent-primary)] font-medium hover:underline">
                  Calculadora de Salarios IT
                </Link>.
              </p>
            </div>
          </div>
        </div>

        {/* Sidebar Column */}
        <aside className="lg:col-span-4 space-y-5 lg:sticky lg:top-[88px]">
          <div className="ledger-card p-6 space-y-4">
            <h3 className="text-[17px] font-medium text-[var(--text-primary)] m-0">Buscar vacantes</h3>
            <p className="text-[14px] text-[var(--text-secondary)] m-0">
              Accede directamente al listado filtrado de ofertas activas en España.
            </p>

            <div className="space-y-2.5">
              <Link href={getJobsHref(techKey1)} className="btn-primary w-full text-[14px]">
                Ofertas de {name1} →
              </Link>
              <Link href={getJobsHref(techKey2)} className="btn-secondary w-full text-[14px]">
                Ofertas de {name2} →
              </Link>
            </div>
          </div>

          <AdBanner variant="sidebar" />
        </aside>
      </div>
    </main>
  );
}
