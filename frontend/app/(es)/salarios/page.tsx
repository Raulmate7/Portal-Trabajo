import { cache } from 'react';
import Link from 'next/link';
import AdBanner from '@/components/AdBanner';
import SalariosCalculator from '@/components/SalariosCalculator';
import Breadcrumbs from '@/components/Breadcrumbs';
import { calculateSalaryStats, getPrecomputedTechSalaryMap, TECH_DETAILS } from '@/lib/salarios';
import { getServerEcbRates } from '@/lib/fxServer';
import { Metadata } from 'next';
import { BASE_URL , safeJsonLdString } from '@/lib/constants';

const getCachedSalaryStats = cache((t: string, l: string, e: string) =>
  calculateSalaryStats(t, l, e)
);

type Props = {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
};

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const sp = await searchParams;
  const tech = typeof sp.tech === 'string' ? sp.tech.trim() : '';
  const location = typeof sp.location === 'string' ? sp.location.trim() : '';
  const experience = typeof sp.experience === 'string' ? sp.experience.trim() : '';
  const pct = typeof sp.pct === 'string' ? sp.pct.trim() : '';
  const hasFilter = Boolean(tech || location || experience || pct);
  const ogQs = new URLSearchParams();
  if (tech) ogQs.set('tech', tech);
  if (location) ogQs.set('location', location);
  if (experience) ogQs.set('experience', experience);
  if (pct) ogQs.set('pct', pct);
  const ogImageUrl = hasFilter ? `${BASE_URL}/api/og/salarios?${ogQs.toString()}` : `${BASE_URL}/salarios/opengraph-image`;

  const year = new Date().getFullYear();
  const baseStats = !hasFilter ? await getCachedSalaryStats('', '', '') : null;
  const avgK = baseStats?.average ? `${Math.round(baseStats.average / 1000)}k€` : null;
  const sampleCnt = baseStats?.count || 0;
  const title = avgK
    ? `Salarios IT España [${year}]: Media ${avgK} · Calculadora`
    : `Calculadora de Salarios IT en España [${year}]`;
  const description = baseStats && baseStats.average && sampleCnt > 0
    ? `¿Cuánto gana un programador en España (${year})? Media real: ${baseStats.average.toLocaleString('es-ES')}€/año (P25 ${Math.round((baseStats.p25 || 0) / 1000)}k–P75 ${Math.round((baseStats.p75 || 0) / 1000)}k€) en ${sampleCnt} ofertas verificadas.`
    : `Descubre cuánto cobra un desarrollador en España (${year}). Salarios reales de React, Python, Java, Node.js, AWS y DevOps por ciudad y senioridad.`;

  return {
    title: { absolute: title },
    description,
    alternates: {
      canonical: `${BASE_URL}/salarios`,
    },
    openGraph: {
      title,
      description,
      url: `${BASE_URL}/salarios`,
      images: [
        {
          url: ogImageUrl,
          width: 1200,
          height: 630,
          alt: 'Calculadora de Salarios IT en España',
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [ogImageUrl],
    },
  };
}

const formatTableEur = (val: number | null | undefined, fallback: number, count?: number) => {
  if (val && (!count || count >= 3)) {
    return `${val.toLocaleString('es-ES')}€`;
  }
  return `${(val || fallback).toLocaleString('es-ES')}€*`;
};

export default async function SalariosPage({ searchParams }: Props) {
  const resolvedSearchParams = await searchParams;
  const tech = typeof resolvedSearchParams.tech === 'string' ? resolvedSearchParams.tech : '';
  const location = typeof resolvedSearchParams.location === 'string' ? resolvedSearchParams.location : '';
  const experience = typeof resolvedSearchParams.experience === 'string' ? resolvedSearchParams.experience : '';

  // Pre-calcular estadísticas y tasas FX BCE cacheadas en Redis en el servidor
  const [initialData, fxRates] = await Promise.all([
    getCachedSalaryStats(tech, location, experience),
    getServerEcbRates(),
  ]);

  const initialParams = {
    tech,
    location,
    experience
  };

  // M05-004: Leer la tabla comparativa desde seo_category_metrics en 1 sola query y caer a calculateSalaryStats solo para ausentes
  const TABLE_TECHS = ['react', 'node', 'python', 'java', 'typescript', 'docker', 'php', 'sql'] as const;
  const cachedMetricsMap = await getPrecomputedTechSalaryMap([...TABLE_TECHS]);
  const [
    reactStats,
    nodeStats,
    pythonStats,
    javaStats,
    typescriptStats,
    devopsStats,
    phpStats,
    sqlStats
  ] = await Promise.all(
    TABLE_TECHS.map((slug) =>
      cachedMetricsMap[slug] ? Promise.resolve(cachedMetricsMap[slug]) : calculateSalaryStats(slug, '', '')
    )
  );

  const breadcrumbItems = [
    { label: 'Inicio', href: '/' },
    { label: 'Calculadora de Salarios' }
  ];

  const datasetSchema = {
    "@context": "https://schema.org",
    "@type": "Dataset",
    "name": "Estadísticas de Salarios IT en España - Portal Trabajo IT",
    "description": "Estadísticas agregadas de salarios medios, percentil 25 (Junior) y percentil 75 (Senior) para desarrolladores de software y perfiles tecnológicos en España.",
    "url": `${BASE_URL}/salarios`,
    "sameAs": `${BASE_URL}/salarios`,
    "keywords": ["salarios programadores españa", "sueldo react", "sueldo python", "sueldo java", "sueldo devops"],
    "license": "https://creativecommons.org/licenses/by/4.0/",
    "isAccessibleForFree": true,
    "spatialCoverage": {
      "@type": "Place",
      "name": "España"
    },
    "temporalCoverage": "2026",
    "variableMeasured": [
      "Salario Medio Bruto Anual (EUR)",
      "Percentil 25 (Junior / Entrada)",
      "Percentil 75 (Senior / Alta Experiencia)"
    ],
    "creator": {
      "@type": "Organization",
      "name": "Portal Trabajo IT",
      "url": BASE_URL
    },
    "distribution": [
      {
        "@type": "DataDownload",
        "encodingFormat": "application/json",
        "contentUrl": `${BASE_URL}/api/salarios?summary=all`
      },
      {
        "@type": "DataDownload",
        "encodingFormat": "text/csv",
        "contentUrl": `${BASE_URL}/api/salarios?summary=all&format=csv`
      }
    ]
  };

  const webApplicationSchema = {
    "@context": "https://schema.org",
    "@type": "WebApplication",
    "name": "Calculadora de Salarios IT España",
    "url": `${BASE_URL}/salarios`,
    "applicationCategory": "BusinessApplication",
    "operatingSystem": "All",
    "browserRequirements": "Requires JavaScript. Requires HTML5.",
    "isAccessibleForFree": true,
    "description": "Calculadora interactiva de salarios tecnológicos en España. Permite analizar sueldos por tecnología, región y nivel de experiencia basada en datos reales de ofertas de trabajo activas.",
    "featureList": [
      "Cálculo de salario medio bruto anual por tecnología",
      "Distribución de percentiles Junior (P25) y Senior (P75)",
      "Filtros interactivos por ciudad (Madrid, Barcelona, Valencia, Remoto)",
      "Comparativa salarial en tiempo real"
    ],
    "offers": {
      "@type": "Offer",
      "price": "0",
      "priceCurrency": "EUR"
    },
    "creator": {
      "@type": "Organization",
      "name": "Portal Trabajo IT",
      "url": BASE_URL
    }
  };

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(datasetSchema) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(webApplicationSchema) }}
      />

      {/* Cabecera Operativa Limpia */}
      <header className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] pt-[calc(var(--nav)+24px)] pb-8">
        <div className="wrap space-y-4">
          <Breadcrumbs items={breadcrumbItems} />
          <div className="max-w-3xl space-y-2">
            <span className="font-mono text-[13px] font-medium text-[var(--accent-primary)] block">
              ESTADÍSTICAS RETRIBUTIVAS · ESPAÑA 2026
            </span>
            <h1 className="text-[length:var(--t-h2)] font-medium leading-[1.08] tracking-[var(--display-tracking)] text-[var(--text-primary)] m-0">
              Calculadora de salarios IT en España
            </h1>
            <p className="text-[16px] text-[var(--text-secondary)] leading-relaxed m-0">
              Descubre cuánto cobran los desarrolladores en España con datos extraídos de ofertas activas verificadas.
            </p>
          </div>
        </div>
      </header>

      <div className="wrap py-8 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 space-y-6">
          {/* Calculadora de Salarios con Datos Iniciales pre-cargados por SSR */}
          <SalariosCalculator initialData={initialData} initialParams={initialParams} fxRates={fxRates} />

          <AdBanner variant="inline" />

          {/* Tabla de Salarios Medios por Tecnología */}
          <section className="ledger-card p-6 md:p-8 space-y-5">
            <div>
              <h2 className="text-[20px] font-medium tracking-[-0.02em] text-[var(--text-primary)] m-0">
                Salarios de referencia por stack tecnológico (España)
              </h2>
              <p className="text-[14px] text-[var(--text-secondary)] mt-1.5 mb-0">
                Tabla comparativa actualizada con datos de contratación: salario medio bruto anual y percentiles Junior (P25) y Senior (P75).
              </p>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-[14px] border-collapse">
                <thead>
                  <tr className="border-b border-[var(--border-strong)] bg-[var(--bg-subtle)] font-mono text-[13px] text-[var(--text-secondary)]">
                    <th className="py-3 px-4 font-medium">Tecnología</th>
                    <th className="py-3 px-4 font-medium text-right">Junior (P25)</th>
                    <th className="py-3 px-4 font-medium text-right">Salario medio</th>
                    <th className="py-3 px-4 font-medium text-right">Senior (P75)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)] text-[var(--text-primary)]">
                  {[
                    { label: 'React / Frontend', stats: reactStats, fallback: { p25: 25000, avg: 38000, p75: 55000 } },
                    { label: 'Node.js / Backend', stats: nodeStats, fallback: { p25: 28000, avg: 42000, p75: 60000 } },
                    { label: 'Python / Data', stats: pythonStats, fallback: { p25: 28000, avg: 43000, p75: 62000 } },
                    { label: 'Java Enterprise', stats: javaStats, fallback: { p25: 26000, avg: 40000, p75: 58000 } },
                    { label: 'TypeScript', stats: typescriptStats, fallback: { p25: 28000, avg: 42000, p75: 60000 } },
                    { label: 'Docker / DevOps', stats: devopsStats, fallback: { p25: 35000, avg: 48000, p75: 70000 } },
                    { label: 'PHP / Laravel', stats: phpStats, fallback: { p25: 22000, avg: 34000, p75: 48000 } },
                    { label: 'SQL / Bases de Datos', stats: sqlStats, fallback: { p25: 24000, avg: 36000, p75: 50000 } },
                  ].map((row, index) => {
                    const avg = row.stats?.average;
                    const p25 = row.stats?.p25;
                    const p75 = row.stats?.p75;
                    const count = row.stats?.count ?? 0;
                    return (
                      <tr key={index} className="hover:bg-[var(--bg-canvas)] transition-colors">
                        <td className="py-3.5 px-4 font-medium text-[var(--text-primary)]">{row.label}</td>
                        <td className="py-3.5 px-4 font-mono tabular-nums text-right text-[var(--text-secondary)]">{formatTableEur(p25, row.fallback.p25, count)}</td>
                        <td className="py-3.5 px-4 font-mono tabular-nums text-right font-medium text-[var(--status-emerald)]">{formatTableEur(avg, row.fallback.avg, count)}</td>
                        <td className="py-3.5 px-4 font-mono tabular-nums text-right font-medium text-[var(--text-primary)]">{formatTableEur(p75, row.fallback.p75, count)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="p-4 bg-[var(--bg-canvas)] rounded-[var(--r-md)] border border-[var(--border-subtle)] text-[13px] text-[var(--text-secondary)] leading-relaxed space-y-2">
              <p className="m-0">
                * <strong className="font-medium text-[var(--text-primary)]">Junior (P25)</strong> representa el 25% inferior de la muestra, <strong className="font-medium text-[var(--text-primary)]">Salario medio</strong> el promedio ponderado y <strong className="font-medium text-[var(--text-primary)]">Senior (P75)</strong> el 75% superior.
              </p>
              <p className="border-t border-[var(--border-subtle)] pt-2 m-0 text-[var(--text-muted)]">
                <strong className="font-medium text-[var(--text-secondary)]">Transparencia Retributiva (Directiva UE 2023/970 y Ley 15/2022):</strong> Métricas estadísticas agregadas del mercado IT en España con finalidad estrictamente orientativa.
              </p>
            </div>
          <section className="mt-6 pt-5 border-t border-[var(--border-subtle)] space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <Link
                href="/salarios/por-empresa"
                className="flex items-center justify-between p-3.5 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-[var(--r-md)] hover:border-[var(--accent-primary)] transition-colors text-[13px] font-medium text-[var(--text-primary)]"
              >
                <span>Salarios por empresa</span>
                <span aria-hidden="true">→</span>
              </Link>
              <Link
                href="/salarios/por-nivel"
                className="flex items-center justify-between p-3.5 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-[var(--r-md)] hover:border-[var(--accent-primary)] transition-colors text-[13px] font-medium text-[var(--text-primary)]"
              >
                <span>Salarios por nivel</span>
                <span aria-hidden="true">→</span>
              </Link>
              <Link
                href="/mapa-empleo"
                className="flex items-center justify-between p-3.5 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-[var(--r-md)] hover:border-[var(--accent-primary)] transition-colors text-[13px] font-medium text-[var(--text-primary)]"
              >
                <span>Mapa del empleo IT</span>
                <span aria-hidden="true">→</span>
              </Link>
              <Link
                href="/tendencias"
                className="flex items-center justify-between p-3.5 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-[var(--r-md)] hover:border-[var(--accent-primary)] transition-colors text-[13px] font-medium text-[var(--text-primary)]"
              >
                <span>Tendencias de mercado</span>
                <span aria-hidden="true">→</span>
              </Link>
            </div>

            <div>
              <h3 className="text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-2.5 mt-0">
                Todas las tecnologías monitorizadas ({Object.keys(TECH_DETAILS).length})
              </h3>
              <div className="flex flex-wrap gap-2">
                {Object.entries(TECH_DETAILS).map(([slug, info]) => (
                  <Link
                    key={slug}
                    href={`/salarios/${slug}`}
                    className="px-2.5 py-1 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-[var(--r-sm)] text-[13px] font-medium text-[var(--text-secondary)] hover:text-[var(--accent-primary)] hover:border-[var(--accent-primary)] transition-colors"
                  >
                    {info.label}
                  </Link>
                ))}
              </div>
            </div>

            <div>
              <h3 className="text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-2.5 mt-0">
                Guías rápidas por rol
              </h3>
              <div className="flex flex-wrap gap-2">
                {[
                  { slug: 'desarrollador-python', label: 'Desarrollador Python' },
                  { slug: 'desarrollador-react', label: 'Desarrollador React' },
                  { slug: 'ingeniero-devops', label: 'Ingeniero DevOps' },
                  { slug: 'desarrollador-java', label: 'Desarrollador Java' },
                  { slug: 'data-engineer', label: 'Data Engineer' },
                  { slug: 'ciberseguridad', label: 'Especialista Ciberseguridad' },
                ].map((role) => (
                  <Link
                    key={role.slug}
                    href={`/cuanto-gana-un-${role.slug}-en-espana`}
                    className="px-2.5 py-1 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-[var(--r-sm)] text-[13px] font-medium text-[var(--text-secondary)] hover:text-[var(--accent-primary)] hover:border-[var(--accent-primary)] transition-colors"
                  >
                    {role.label}
                  </Link>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--border-subtle)] text-[13px] text-[var(--text-secondary)]">
              <div className="flex flex-wrap gap-3">
                <Link href="/calculadora-sueldo-neto" className="text-[var(--accent-primary)] font-medium hover:underline">
                  Calculadora Sueldo Neto IRPF →
                </Link>
                <span>·</span>
                <Link href="/mejores-empresas-espana" className="text-[var(--accent-primary)] font-medium hover:underline">
                  Ranking empresas IT →
                </Link>
                <span>·</span>
                <Link href="/glosario" className="text-[var(--accent-primary)] font-medium hover:underline">
                  Glosario técnico IT →
                </Link>
              </div>
              <a
                href="/api/salarios?summary=all&format=csv"
                className="text-[var(--accent-primary)] font-medium hover:underline"
              >
                Descargar Dataset CSV →
              </a>
            </div>
          </section>
          </section>

          {/* Metodología Editorial E-E-A-T */}
          <section className="ledger-card p-6 md:p-8 space-y-4">
            <h2 className="text-[20px] font-medium tracking-[-0.02em] text-[var(--text-primary)] border-b border-[var(--border-subtle)] pb-3 m-0">
              Metodología y uso de datos salariales
            </h2>
            <div className="measure text-[15px] text-[var(--text-secondary)] leading-relaxed space-y-4">
              <p className="m-0">
                Las estadísticas de Portal Trabajo IT se calculan a partir de <strong className="font-medium text-[var(--text-primary)]">ofertas de empleo reales indexadas diariamente</strong>, normalizando retribuciones mensuales a anuales y filtrando valores atípicos.
              </p>
              <ul className="list-disc pl-5 space-y-1.5 m-0">
                <li><strong className="font-medium text-[var(--text-primary)]">Preparación de entrevistas:</strong> Define tu horquilla objetivo antes de la primera llamada técnica.</li>
                <li><strong className="font-medium text-[var(--text-primary)]">Negociación salarial:</strong> Utiliza el percentil P75 si aportas experiencia senior demostrable.</li>
                <li><strong className="font-medium text-[var(--text-primary)]">Comparativa por stack:</strong> Evalúa qué especialidades ofrecen mejores bandas en tu ciudad o en remoto.</li>
              </ul>
            </div>
          <section className="mt-6 pt-5 border-t border-[var(--border-subtle)] space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <Link
                href="/salarios/por-empresa"
                className="flex items-center justify-between p-3.5 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-[var(--r-md)] hover:border-[var(--accent-primary)] transition-colors text-[13px] font-medium text-[var(--text-primary)]"
              >
                <span>Salarios por empresa</span>
                <span aria-hidden="true">→</span>
              </Link>
              <Link
                href="/salarios/por-nivel"
                className="flex items-center justify-between p-3.5 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-[var(--r-md)] hover:border-[var(--accent-primary)] transition-colors text-[13px] font-medium text-[var(--text-primary)]"
              >
                <span>Salarios por nivel</span>
                <span aria-hidden="true">→</span>
              </Link>
              <Link
                href="/mapa-empleo"
                className="flex items-center justify-between p-3.5 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-[var(--r-md)] hover:border-[var(--accent-primary)] transition-colors text-[13px] font-medium text-[var(--text-primary)]"
              >
                <span>Mapa del empleo IT</span>
                <span aria-hidden="true">→</span>
              </Link>
              <Link
                href="/tendencias"
                className="flex items-center justify-between p-3.5 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-[var(--r-md)] hover:border-[var(--accent-primary)] transition-colors text-[13px] font-medium text-[var(--text-primary)]"
              >
                <span>Tendencias de mercado</span>
                <span aria-hidden="true">→</span>
              </Link>
            </div>

            <div>
              <h3 className="text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-2.5 mt-0">
                Todas las tecnologías monitorizadas ({Object.keys(TECH_DETAILS).length})
              </h3>
              <div className="flex flex-wrap gap-2">
                {Object.entries(TECH_DETAILS).map(([slug, info]) => (
                  <Link
                    key={slug}
                    href={`/salarios/${slug}`}
                    className="px-2.5 py-1 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-[var(--r-sm)] text-[13px] font-medium text-[var(--text-secondary)] hover:text-[var(--accent-primary)] hover:border-[var(--accent-primary)] transition-colors"
                  >
                    {info.label}
                  </Link>
                ))}
              </div>
            </div>

            <div>
              <h3 className="text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-2.5 mt-0">
                Guías rápidas por rol
              </h3>
              <div className="flex flex-wrap gap-2">
                {[
                  { slug: 'desarrollador-python', label: 'Desarrollador Python' },
                  { slug: 'desarrollador-react', label: 'Desarrollador React' },
                  { slug: 'ingeniero-devops', label: 'Ingeniero DevOps' },
                  { slug: 'desarrollador-java', label: 'Desarrollador Java' },
                  { slug: 'data-engineer', label: 'Data Engineer' },
                  { slug: 'ciberseguridad', label: 'Especialista Ciberseguridad' },
                ].map((role) => (
                  <Link
                    key={role.slug}
                    href={`/cuanto-gana-un-${role.slug}-en-espana`}
                    className="px-2.5 py-1 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-[var(--r-sm)] text-[13px] font-medium text-[var(--text-secondary)] hover:text-[var(--accent-primary)] hover:border-[var(--accent-primary)] transition-colors"
                  >
                    {role.label}
                  </Link>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--border-subtle)] text-[13px] text-[var(--text-secondary)]">
              <div className="flex flex-wrap gap-3">
                <Link href="/calculadora-sueldo-neto" className="text-[var(--accent-primary)] font-medium hover:underline">
                  Calculadora Sueldo Neto IRPF →
                </Link>
                <span>·</span>
                <Link href="/mejores-empresas-espana" className="text-[var(--accent-primary)] font-medium hover:underline">
                  Ranking empresas IT →
                </Link>
                <span>·</span>
                <Link href="/glosario" className="text-[var(--accent-primary)] font-medium hover:underline">
                  Glosario técnico IT →
                </Link>
              </div>
              <a
                href="/api/salarios?summary=all&format=csv"
                className="text-[var(--accent-primary)] font-medium hover:underline"
              >
                Descargar Dataset CSV →
              </a>
            </div>
          </section>
          </section>

          {/* Sección de Interlinking de Informes Salariales */}
          <section className="ledger-card p-6 md:p-8 space-y-5">
            <h2 className="text-[20px] font-medium tracking-[-0.02em] text-[var(--text-primary)] m-0">
              Informes salariales IT por tecnología, ciudad y nivel
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 text-[14px]">
              <div>
                <h3 className="font-medium text-[var(--text-primary)] text-[15px] mb-2.5 border-b border-[var(--border-subtle)] pb-1.5 mt-0">Por tecnología</h3>
                <ul className="space-y-2 list-none p-0 m-0 text-[var(--accent-primary)] font-medium">
                  <li><Link href="/salarios/react" className="hover:underline">React Developer</Link></li>
                  <li><Link href="/salarios/node" className="hover:underline">Node.js Developer</Link></li>
                  <li><Link href="/salarios/python" className="hover:underline">Python Developer</Link></li>
                  <li><Link href="/salarios/java" className="hover:underline">Java Developer</Link></li>
                  <li><Link href="/salarios/typescript" className="hover:underline">TypeScript Developer</Link></li>
                </ul>
              </div>

              <div>
                <h3 className="font-medium text-[var(--text-primary)] text-[15px] mb-2.5 border-b border-[var(--border-subtle)] pb-1.5 mt-0">Por ciudad</h3>
                <ul className="space-y-2 list-none p-0 m-0 text-[var(--accent-primary)] font-medium">
                  <li><Link href="/salarios/react/madrid" className="hover:underline">React en Madrid</Link></li>
                  <li><Link href="/salarios/node/remoto" className="hover:underline">Node.js en Remoto</Link></li>
                  <li><Link href="/salarios/python/barcelona" className="hover:underline">Python en Barcelona</Link></li>
                  <li><Link href="/salarios/java/madrid" className="hover:underline">Java en Madrid</Link></li>
                  <li><Link href="/salarios/typescript/remoto" className="hover:underline">TypeScript en Remoto</Link></li>
                </ul>
              </div>

              <div>
                <h3 className="font-medium text-[var(--text-primary)] text-[15px] mb-2.5 border-b border-[var(--border-subtle)] pb-1.5 mt-0">Por experiencia</h3>
                <ul className="space-y-2 list-none p-0 m-0 text-[var(--accent-primary)] font-medium">
                  <li><Link href="/salarios/react/remoto/senior" className="hover:underline">React Senior en Remoto</Link></li>
                  <li><Link href="/salarios/java/madrid/junior" className="hover:underline">Java Junior en Madrid</Link></li>
                  <li><Link href="/salarios/node/remoto/senior" className="hover:underline">Node.js Senior en Remoto</Link></li>
                  <li><Link href="/salarios/python/madrid/senior" className="hover:underline">Python Senior en Madrid</Link></li>
                  <li><Link href="/salarios/typescript/barcelona/junior" className="hover:underline">TypeScript Junior en BCN</Link></li>
                </ul>
              </div>
            </div>
          <section className="mt-6 pt-5 border-t border-[var(--border-subtle)] space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <Link
                href="/salarios/por-empresa"
                className="flex items-center justify-between p-3.5 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-[var(--r-md)] hover:border-[var(--accent-primary)] transition-colors text-[13px] font-medium text-[var(--text-primary)]"
              >
                <span>Salarios por empresa</span>
                <span aria-hidden="true">→</span>
              </Link>
              <Link
                href="/salarios/por-nivel"
                className="flex items-center justify-between p-3.5 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-[var(--r-md)] hover:border-[var(--accent-primary)] transition-colors text-[13px] font-medium text-[var(--text-primary)]"
              >
                <span>Salarios por nivel</span>
                <span aria-hidden="true">→</span>
              </Link>
              <Link
                href="/mapa-empleo"
                className="flex items-center justify-between p-3.5 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-[var(--r-md)] hover:border-[var(--accent-primary)] transition-colors text-[13px] font-medium text-[var(--text-primary)]"
              >
                <span>Mapa del empleo IT</span>
                <span aria-hidden="true">→</span>
              </Link>
              <Link
                href="/tendencias"
                className="flex items-center justify-between p-3.5 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-[var(--r-md)] hover:border-[var(--accent-primary)] transition-colors text-[13px] font-medium text-[var(--text-primary)]"
              >
                <span>Tendencias de mercado</span>
                <span aria-hidden="true">→</span>
              </Link>
            </div>

            <div>
              <h3 className="text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-2.5 mt-0">
                Todas las tecnologías monitorizadas ({Object.keys(TECH_DETAILS).length})
              </h3>
              <div className="flex flex-wrap gap-2">
                {Object.entries(TECH_DETAILS).map(([slug, info]) => (
                  <Link
                    key={slug}
                    href={`/salarios/${slug}`}
                    className="px-2.5 py-1 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-[var(--r-sm)] text-[13px] font-medium text-[var(--text-secondary)] hover:text-[var(--accent-primary)] hover:border-[var(--accent-primary)] transition-colors"
                  >
                    {info.label}
                  </Link>
                ))}
              </div>
            </div>

            <div>
              <h3 className="text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-2.5 mt-0">
                Guías rápidas por rol
              </h3>
              <div className="flex flex-wrap gap-2">
                {[
                  { slug: 'desarrollador-python', label: 'Desarrollador Python' },
                  { slug: 'desarrollador-react', label: 'Desarrollador React' },
                  { slug: 'ingeniero-devops', label: 'Ingeniero DevOps' },
                  { slug: 'desarrollador-java', label: 'Desarrollador Java' },
                  { slug: 'data-engineer', label: 'Data Engineer' },
                  { slug: 'ciberseguridad', label: 'Especialista Ciberseguridad' },
                ].map((role) => (
                  <Link
                    key={role.slug}
                    href={`/cuanto-gana-un-${role.slug}-en-espana`}
                    className="px-2.5 py-1 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-[var(--r-sm)] text-[13px] font-medium text-[var(--text-secondary)] hover:text-[var(--accent-primary)] hover:border-[var(--accent-primary)] transition-colors"
                  >
                    {role.label}
                  </Link>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--border-subtle)] text-[13px] text-[var(--text-secondary)]">
              <div className="flex flex-wrap gap-3">
                <Link href="/calculadora-sueldo-neto" className="text-[var(--accent-primary)] font-medium hover:underline">
                  Calculadora Sueldo Neto IRPF →
                </Link>
                <span>·</span>
                <Link href="/mejores-empresas-espana" className="text-[var(--accent-primary)] font-medium hover:underline">
                  Ranking empresas IT →
                </Link>
                <span>·</span>
                <Link href="/glosario" className="text-[var(--accent-primary)] font-medium hover:underline">
                  Glosario técnico IT →
                </Link>
              </div>
              <a
                href="/api/salarios?summary=all&format=csv"
                className="text-[var(--accent-primary)] font-medium hover:underline"
              >
                Descargar Dataset CSV →
              </a>
            </div>
          </section>
          </section>

          <AdBanner variant="inline" />
        </div>

        {/* Barra lateral */}
        <aside className="lg:col-span-4 space-y-6 lg:sticky lg:top-[88px]">
          <AdBanner variant="sidebar" enableRefresh={true} />
        </aside>
      </div>
    </main>
  );
}
