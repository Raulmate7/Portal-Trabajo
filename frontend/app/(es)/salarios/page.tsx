import { cache } from 'react';
import Link from 'next/link';
import AdBanner from '@/components/AdBanner';
import SalariosCalculator from '@/components/SalariosCalculator';
import Breadcrumbs from '@/components/Breadcrumbs';
import { calculateSalaryStats, getIndexableSalaryPathsSet, getPrecomputedTechSalaryMap, type SalaryGeoScope, TECH_DETAILS } from '@/lib/salarios';
import { getServerEcbRates } from '@/lib/fxServer';
import { MIN_SALARIES_FOR_INDEX } from '@/lib/seoThresholds';
import { Metadata } from 'next';
import { BASE_URL , safeJsonLdString } from '@/lib/constants';

const getCachedSalaryStats = cache((t: string, l: string, e: string, s: SalaryGeoScope = 'spain_all') =>
  calculateSalaryStats(t, l, e, s)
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
  const baseStats = !hasFilter ? await getCachedSalaryStats('', '', '', 'spain_all') : null;
  const hasBaseSample = Boolean(baseStats && baseStats.count >= MIN_SALARIES_FOR_INDEX && baseStats.median);
  const medK = hasBaseSample && baseStats?.median ? `${Math.round(baseStats.median / 1000)}k€` : null;
  const sampleCnt = baseStats?.count || 0;
  const title = medK
    ? `Salarios IT España [${year}]: Mediana ${medK} · Calculadora`
    : `Calculadora de Salarios IT en España [${year}]`;
  const description = hasBaseSample && baseStats?.median && sampleCnt >= MIN_SALARIES_FOR_INDEX
    ? `¿Cuánto gana un programador en España (${year})? Mediana real: ${baseStats.median.toLocaleString('es-ES')}€/año (P25 ${Math.round((baseStats.p25 || 0) / 1000)}k–P75 ${Math.round((baseStats.p75 || 0) / 1000)}k€) en ${sampleCnt} ofertas verificadas.`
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

const SEGMENT_LABELS: Record<SalaryGeoScope, string> = {
  spain_all: 'España (Presencial/Híbrido + Remoto ES/UE)',
  spain_onsite_hybrid: 'España (Presencial/Híbrido)',
  spain_eu_remote: 'Remoto España / UE',
  global_remote: 'Remoto Global (USD/EUR)',
};

export default async function SalariosPage({ searchParams }: Props) {
  const resolvedSearchParams = await searchParams;
  const tech = typeof resolvedSearchParams.tech === 'string' ? resolvedSearchParams.tech : '';
  const location = typeof resolvedSearchParams.location === 'string' ? resolvedSearchParams.location : '';
  const experience = typeof resolvedSearchParams.experience === 'string' ? resolvedSearchParams.experience : '';
  const rawScope = typeof resolvedSearchParams.segmento === 'string' ? resolvedSearchParams.segmento : 'spain_all';
  const geoScope: SalaryGeoScope =
    rawScope === 'spain_onsite_hybrid' || rawScope === 'spain_eu_remote' || rawScope === 'global_remote'
      ? rawScope
      : 'spain_all';

  // Pre-calcular estadísticas, rutas indexables y tasas FX BCE cacheadas en Redis en el servidor
  const [initialData, fxRates, indexableSalaryPaths] = await Promise.all([
    getCachedSalaryStats(tech, location, experience, geoScope),
    getServerEcbRates(),
    getIndexableSalaryPathsSet(),
  ]);

  const initialParams = {
    tech,
    location,
    experience
  };

  // M05-004 + Fase 3: Leer la tabla comparativa desde seo_category_metrics cuando sea spain_all y caer a calculateSalaryStats filtrado
  const TABLE_TECHS = ['react', 'node', 'python', 'java', 'typescript', 'docker', 'php', 'sql'] as const;
  const cachedMetricsMap = geoScope === 'spain_all' ? await getPrecomputedTechSalaryMap([...TABLE_TECHS]) : {};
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
      cachedMetricsMap[slug] ? Promise.resolve(cachedMetricsMap[slug]) : calculateSalaryStats(slug, '', '', geoScope)
    )
  );
  const lastUpdatedLabel = new Date().toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' });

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
            <div className="space-y-3">
              <div>
                <h2 className="text-[20px] font-medium tracking-[-0.02em] text-[var(--text-primary)] m-0">
                  Salarios de referencia por stack tecnológico
                </h2>
                <p className="text-[14px] text-[var(--text-secondary)] mt-1.5 mb-0">
                  Segmento activo: <strong className="font-medium text-[var(--text-primary)]">{SEGMENT_LABELS[geoScope]}</strong> · Actualizado: {lastUpdatedLabel}. Solo se muestran cifras con muestra mínima <span className="font-mono">n≥{MIN_SALARIES_FOR_INDEX}</span>.
                </p>
              </div>
              <nav aria-label="Filtrar segmento geográfico salarial" className="flex flex-wrap gap-2">
                {(['spain_all', 'spain_onsite_hybrid', 'spain_eu_remote', 'global_remote'] as SalaryGeoScope[]).map((seg) => {
                  const active = geoScope === seg;
                  const shortLabels: Record<SalaryGeoScope, string> = {
                    spain_all: 'España (todo)',
                    spain_onsite_hybrid: 'España Presencial/Híbrido',
                    spain_eu_remote: 'Remoto España / UE',
                    global_remote: 'Remoto Global',
                  };
                  return (
                    <Link
                      key={seg}
                      href={seg === 'spain_all' ? '/salarios' : `/salarios?segmento=${seg}`}
                      rel={seg === 'spain_all' ? undefined : 'nofollow'}
                      className={`px-3 py-1.5 rounded-[var(--r-sm)] text-[13px] font-medium border transition-colors ${
                        active
                          ? 'bg-[var(--accent-primary)] text-[var(--p-action-ink)] border-transparent'
                          : 'bg-[var(--bg-canvas)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)]'
                      }`}
                    >
                      {shortLabels[seg]}
                    </Link>
                  );
                })}
              </nav>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-[14px] border-collapse">
                <thead>
                  <tr className="border-b border-[var(--border-strong)] bg-[var(--bg-subtle)] font-mono text-[13px] text-[var(--text-secondary)]">
                    <th className="py-3 px-4 font-medium">Tecnología</th>
                    <th className="py-3 px-4 font-medium text-right">Mediana (P50)</th>
                    <th className="py-3 px-4 font-medium text-right">Rango P25–P75</th>
                    <th className="py-3 px-4 font-medium text-right">Muestra (n=)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)] text-[var(--text-primary)]">
                  {[
                    { label: 'React / Frontend', stats: reactStats },
                    { label: 'Node.js / Backend', stats: nodeStats },
                    { label: 'Python / Data', stats: pythonStats },
                    { label: 'Java Enterprise', stats: javaStats },
                    { label: 'TypeScript', stats: typescriptStats },
                    { label: 'Docker / DevOps', stats: devopsStats },
                    { label: 'PHP / Laravel', stats: phpStats },
                    { label: 'SQL / Bases de Datos', stats: sqlStats },
                  ].map((row, index) => {
                    const count = row.stats?.count ?? 0;
                    const hasSample = count >= MIN_SALARIES_FOR_INDEX && row.stats?.median !== null && row.stats?.median !== undefined;
                    const med = hasSample ? row.stats?.median : null;
                    const p25 = hasSample ? row.stats?.p25 : null;
                    const p75 = hasSample ? row.stats?.p75 : null;
                    return (
                      <tr key={index} className="hover:bg-[var(--bg-canvas)] transition-colors">
                        <td className="py-3.5 px-4 font-medium text-[var(--text-primary)]">{row.label}</td>
                        <td className="py-3.5 px-4 font-mono tabular-nums text-right font-medium text-[var(--status-emerald)]">
                          {hasSample && med ? `${med.toLocaleString('es-ES')}€` : <span className="text-[var(--text-muted)] font-normal">Datos insuficientes (n={count})</span>}
                        </td>
                        <td className="py-3.5 px-4 font-mono tabular-nums text-right text-[var(--text-secondary)]">
                          {hasSample && p25 && p75 ? `${p25.toLocaleString('es-ES')}€ – ${p75.toLocaleString('es-ES')}€` : '—'}
                        </td>
                        <td className="py-3.5 px-4 font-mono tabular-nums text-right text-[var(--text-secondary)]">
                          n={count}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="p-4 bg-[var(--bg-canvas)] rounded-[var(--r-md)] border border-[var(--border-subtle)] text-[13px] text-[var(--text-secondary)] leading-relaxed space-y-2">
              <p className="m-0">
                Mostramos exclusivamente <strong className="font-medium text-[var(--text-primary)]">mediana (P50)</strong> y <strong className="font-medium text-[var(--text-primary)]">rango intercuartílico P25–P75</strong> cuando la muestra alcanza al menos {MIN_SALARIES_FOR_INDEX} ofertas activas depuradas. Sin cifras estimadas ni valores inventados. Consulta la <Link href="/metodologia" className="text-[var(--accent-primary)] font-medium hover:underline">metodología de datos</Link>.
              </p>
              <p className="border-t border-[var(--border-subtle)] pt-2 m-0 text-[var(--text-muted)]">
                <strong className="font-medium text-[var(--text-secondary)]">Transparencia Retributiva (Directiva UE 2023/970, Ley 15/2022 y RDL 39/2026):</strong> Métricas estadísticas agregadas del mercado IT con finalidad orientativa. Se excluyen prácticas y ofertas remotas globales de los segmentos nacionales de España.
              </p>
            </div>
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
          </section>

          {/* Sección única de Interlinking de Informes Salariales (alineada con seo_category_metrics >= 5) */}
          {(() => {
            const isIdx = (p: string) => (indexableSalaryPaths === null ? true : indexableSalaryPaths.has(p));
            const techEntries = Object.entries(TECH_DETAILS).filter(([slug]) => isIdx(`/salarios/${slug}`));
            const techLinks = [
              { href: '/salarios/react', label: 'React Developer' },
              { href: '/salarios/node', label: 'Node.js Developer' },
              { href: '/salarios/python', label: 'Python Developer' },
              { href: '/salarios/java', label: 'Java Developer' },
              { href: '/salarios/typescript', label: 'TypeScript Developer' },
            ].filter((l) => isIdx(l.href));
            const cityLinks = [
              { href: '/salarios/react/madrid', label: 'React en Madrid' },
              { href: '/salarios/node/remoto', label: 'Node.js en Remoto' },
              { href: '/salarios/python/barcelona', label: 'Python en Barcelona' },
              { href: '/salarios/java/madrid', label: 'Java en Madrid' },
              { href: '/salarios/typescript/remoto', label: 'TypeScript en Remoto' },
            ].filter((l) => isIdx(l.href));
            const levelLinks = [
              { href: '/salarios/react/remoto/senior', label: 'React Senior en Remoto' },
              { href: '/salarios/java/madrid/junior', label: 'Java Junior en Madrid' },
              { href: '/salarios/node/remoto/senior', label: 'Node.js Senior en Remoto' },
              { href: '/salarios/python/madrid/senior', label: 'Python Senior en Madrid' },
              { href: '/salarios/typescript/barcelona/junior', label: 'TypeScript Junior en BCN' },
            ].filter((l) => isIdx(l.href));

            return (
              <section className="ledger-card p-6 md:p-8 space-y-5">
                <h2 className="text-[20px] font-medium tracking-[-0.02em] text-[var(--text-primary)] m-0">
                  Informes salariales IT con muestra verificada
                </h2>

                {(techLinks.length > 0 || cityLinks.length > 0 || levelLinks.length > 0) && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 text-[14px]">
                    {techLinks.length > 0 && (
                      <div>
                        <h3 className="font-medium text-[var(--text-primary)] text-[15px] mb-2.5 border-b border-[var(--border-subtle)] pb-1.5 mt-0">Por tecnología</h3>
                        <ul className="space-y-2 list-none p-0 m-0 text-[var(--accent-primary)] font-medium">
                          {techLinks.map((l) => (
                            <li key={l.href}><Link href={l.href} className="hover:underline">{l.label}</Link></li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {cityLinks.length > 0 && (
                      <div>
                        <h3 className="font-medium text-[var(--text-primary)] text-[15px] mb-2.5 border-b border-[var(--border-subtle)] pb-1.5 mt-0">Por ciudad</h3>
                        <ul className="space-y-2 list-none p-0 m-0 text-[var(--accent-primary)] font-medium">
                          {cityLinks.map((l) => (
                            <li key={l.href}><Link href={l.href} className="hover:underline">{l.label}</Link></li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {levelLinks.length > 0 && (
                      <div>
                        <h3 className="font-medium text-[var(--text-primary)] text-[15px] mb-2.5 border-b border-[var(--border-subtle)] pb-1.5 mt-0">Por experiencia</h3>
                        <ul className="space-y-2 list-none p-0 m-0 text-[var(--accent-primary)] font-medium">
                          {levelLinks.map((l) => (
                            <li key={l.href}><Link href={l.href} className="hover:underline">{l.label}</Link></li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}

                <div className="pt-5 border-t border-[var(--border-subtle)] space-y-5">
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

                  {techEntries.length > 0 && (
                    <div>
                      <h3 className="text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-2.5 mt-0">
                        Tecnologías con informe publicado ({techEntries.length})
                      </h3>
                      <div className="flex flex-wrap gap-2">
                        {techEntries.map(([slug, info]) => (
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
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--border-subtle)] text-[13px] text-[var(--text-secondary)]">
                    <div className="flex flex-wrap gap-3">
                      <Link href="/informe-mercado-it" className="text-[var(--accent-primary)] font-medium hover:underline">
                        Informe mercado IT →
                      </Link>
                      <span>·</span>
                      <Link href="/ranking-empresas-it" className="text-[var(--accent-primary)] font-medium hover:underline">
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
                </div>
              </section>
            );
          })()}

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
