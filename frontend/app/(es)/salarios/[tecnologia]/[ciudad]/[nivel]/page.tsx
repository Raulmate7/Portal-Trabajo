import pool from '@/lib/db';
import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import SalaryReportView from '@/components/SalaryReportView';
import StickyDesktopAd from '@/components/StickyDesktopAd';
import { BASE_URL, safeJsonLdString } from '@/lib/constants';
import { TECH_DETAILS, DISPLAY_CITIES, DISPLAY_LEVELS, getIndexableSalaryPathsSet, getTechSalaryTitleFilter, SPAIN_NATIONAL_SALARY_FILTER } from '@/lib/salarios';
import { computeSalaryStatsSummary } from '@/lib/salary';
import { MIN_SALARIES_FOR_INDEX } from '@/lib/seoThresholds';

export const revalidate = 3600; // Cache 1 hora

interface Props {
  params: Promise<{ tecnologia: string; ciudad: string; nivel: string }>;
}

async function getSalaryStatsForTechCityAndLevel(techSlug: string, citySlug: string, levelSlug: string) {
  const techInfo = TECH_DETAILS[techSlug];
  const levelInfo = DISPLAY_LEVELS[levelSlug];
  if (!techInfo || !levelInfo) return null;

  let client;
  try {
    client = await pool.connect();
    const titleFilter = getTechSalaryTitleFilter(techSlug, techInfo.label, 1);
    let sql = `
      SELECT salary, salary_min, salary_max, salary_currency
      FROM jobs
      WHERE is_active = TRUE
        AND (moderation_status IS NULL OR moderation_status NOT IN ('pending_ai','flagged_ai','manual_rejected'))
        AND ((salary_min IS NOT NULL AND salary_min > 0) OR (salary IS NOT NULL AND salary != 'Consultar' AND salary != ''))
        AND ${titleFilter.clause}
    `;
    const params: string[] = [...titleFilter.params];
    let paramIndex = titleFilter.nextParamIndex;

    if (citySlug === 'remoto') {
      sql += ` AND (work_mode = 'remote' OR location ILIKE $${paramIndex} OR location ILIKE $${paramIndex + 1} OR location ILIKE $${paramIndex + 2})`;
      params.push('%remoto%', '%remote%', '%teletrabajo%');
      paramIndex += 3;
    } else {
      sql += ` AND location ILIKE $${paramIndex}`;
      params.push(`%${citySlug}%`);
      paramIndex++;
    }
    sql += SPAIN_NATIONAL_SALARY_FILTER;

    const levelConditions = levelInfo.keywords.map(() => {
      const cond = `(title ILIKE $${paramIndex} OR description_snippet ILIKE $${paramIndex})`;
      paramIndex++;
      return cond;
    }).join(' OR ');

    sql += ` AND (${levelConditions})`;
    params.push(...levelInfo.keywords.map(k => `%${k}%`));

    const result = await client.query(sql, params);
    return computeSalaryStatsSummary(result.rows, { minEur: 15000, maxEur: 180000 });
  } catch (error) {
    console.error(`Error calculating salary stats for ${techSlug} in ${citySlug} for level ${levelSlug}:`, error);
    return null;
  } finally {
    client?.release();
  }
}

async function getRecentJobs(techSlug: string, techLabel: string, citySlug: string, levelSlug: string) {
  const levelInfo = DISPLAY_LEVELS[levelSlug];
  if (!levelInfo) return [];

  let client;
  try {
    client = await pool.connect();
    const titleFilter = getTechSalaryTitleFilter(techSlug, techLabel, 1);
    let sql = `SELECT id, title, title_es, company, location, salary, salary_min, salary_max, salary_currency FROM jobs WHERE is_active = TRUE AND (moderation_status IS NULL OR moderation_status NOT IN ('pending_ai','flagged_ai','manual_rejected')) AND ${titleFilter.clause}`;
    const params: string[] = [...titleFilter.params];
    let paramIndex = titleFilter.nextParamIndex;

    if (citySlug === 'remoto') {
      sql += ` AND (work_mode = 'remote' OR location ILIKE $${paramIndex} OR location ILIKE $${paramIndex + 1} OR location ILIKE $${paramIndex + 2})`;
      params.push('%remoto%', '%remote%', '%teletrabajo%');
      paramIndex += 3;
    } else {
      sql += ` AND location ILIKE $${paramIndex}`;
      params.push(`%${citySlug}%`);
      paramIndex++;
    }
    sql += SPAIN_NATIONAL_SALARY_FILTER;

    const levelConditions = levelInfo.keywords.map(() => {
      const cond = `(title ILIKE $${paramIndex} OR description_snippet ILIKE $${paramIndex})`;
      paramIndex++;
      return cond;
    }).join(' OR ');

    sql += ` AND (${levelConditions})`;
    params.push(...levelInfo.keywords.map(k => `%${k}%`));

    sql += " ORDER BY created_at DESC LIMIT 3";

    const result = await client.query(sql, params);
    return result.rows;
  } catch (error) {
    console.error("Error fetching jobs for level salary page:", error);
    return [];
  } finally {
    client?.release();
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { tecnologia, ciudad, nivel } = await params;
  const techSlug = tecnologia.toLowerCase();
  const citySlug = ciudad.toLowerCase();
  const levelSlug = nivel.toLowerCase();

  const techInfo = TECH_DETAILS[techSlug];
  const cityInfo = DISPLAY_CITIES[citySlug];
  const levelInfo = DISPLAY_LEVELS[levelSlug];

  if (!techInfo || !cityInfo || !levelInfo) {
    notFound();
  }

  const stats = await getSalaryStatsForTechCityAndLevel(techSlug, citySlug, levelSlug);
  const locText = citySlug === 'remoto' ? 'en Remoto' : `en ${cityInfo.label}`;
  const title = `Sueldo de Programador ${techInfo.label} ${levelInfo.label} ${locText} [2026]`;
  const description = `¿Cuánto cobra un desarrollador ${techInfo.label} de nivel ${levelInfo.label.toLowerCase()} ${locText}? Rangos de sueldo, percentiles y vacantes activas.`;

  return {
    title,
    description,
    robots: {
      index: Boolean(stats && stats.count >= 5),
      follow: true,
    },
    alternates: {
      canonical: `${BASE_URL}/salarios/${techSlug}/${citySlug}/${levelSlug}`,
    },
    openGraph: {
      title,
      description,
      url: `${BASE_URL}/salarios/${techSlug}/${citySlug}/${levelSlug}`,
      images: [
        {
          url: `${BASE_URL}/salarios/${techSlug}/${citySlug}/${levelSlug}/opengraph-image`,
          width: 1200,
          height: 630,
          alt: title,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [`${BASE_URL}/salarios/${techSlug}/${citySlug}/${levelSlug}/opengraph-image`],
    }
  };
}

const STATIC_TECHS = [
  'react', 'node', 'python', 'java', 'typescript', 'aws', 'docker', 'flutter', 'csharp', 'php', 'sql',
  'go', 'rust', 'ruby', 'scala', 'elixir', 'salesforce', 'cybersecurity', 'terraform', 'cobol'
];

export async function generateStaticParams() {
  const cities = ['madrid', 'barcelona', 'valencia', 'remoto'];
  const levels = ['junior', 'mid', 'senior'];
  const params = [];

  for (const tech of STATIC_TECHS) {
    for (const city of cities) {
      for (const level of levels) {
        params.push({
          tecnologia: tech,
          ciudad: city,
          nivel: level,
        });
      }
    }
  }
  return params;
}

function formatEur(val: number | null): string {
  if (val === null) return 'N/D';
  return `${val.toLocaleString('es-ES')}€`;
}

export default async function SalarioTechCityLevelPage({ params }: Props) {
  const { tecnologia, ciudad, nivel } = await params;
  const techSlug = tecnologia.toLowerCase();
  const citySlug = ciudad.toLowerCase();
  const levelSlug = nivel.toLowerCase();

  const techInfo = TECH_DETAILS[techSlug];
  const cityInfo = DISPLAY_CITIES[citySlug];
  const levelInfo = DISPLAY_LEVELS[levelSlug];

  if (!techInfo || !cityInfo || !levelInfo) {
    notFound();
  }

  const [stats, recentJobs, indexableSalaryPaths] = await Promise.all([
    getSalaryStatsForTechCityAndLevel(techSlug, citySlug, levelSlug),
    getRecentJobs(techSlug, techInfo.label, citySlug, levelSlug),
    getIndexableSalaryPathsSet(),
  ]);
  const isSalaryPathIndexable = (p: string) =>
    indexableSalaryPaths === null ? true : indexableSalaryPaths.has(p);

  const locText = citySlug === 'remoto' ? 'en Remoto' : `en ${cityInfo.label}`;

  const breadcrumbItems = [
    { label: 'Inicio', href: '/' },
    { label: 'Calculadora de Salarios', href: '/salarios' },
    { label: techInfo.label, href: `/salarios/${techSlug}` },
    { label: cityInfo.label, href: `/salarios/${techSlug}/${citySlug}` },
    { label: levelInfo.label }
  ];

  const hasSample = Boolean(stats && stats.count >= MIN_SALARIES_FOR_INDEX && stats.average !== null);
  const avg = hasSample && stats ? stats.average : null;
  const med = hasSample && stats ? stats.median : null;
  const minVal = hasSample && stats ? stats.min : null;
  const maxVal = hasSample && stats ? stats.max : null;
  const p25Val = hasSample && stats ? stats.p25 : null;
  const p75Val = hasSample && stats ? stats.p75 : null;
  const totalCount = stats?.count ?? 0;

  const dynamicMarketText = `El mercado de trabajo para desarrolladores de ${techInfo.label} ${locText} se encuentra en una fase de ${citySlug === 'remoto'
    ? 'alta expansión nacional con excelente flexibilidad para conciliar'
    : `crecimiento constante en la región de ${cityInfo.label}, impulsado por empresas de producto y consultorías`
    }. Un perfil de experiencia ${levelInfo.label.toLowerCase()} en esta tecnología suele enfrentarse a un mercado con ${levelSlug === 'junior'
      ? 'oportunidades enfocadas en formación inicial, requiriendo conocimiento de bases y proactividad.'
      : levelSlug === 'mid'
        ? 'buena demanda de autonomía técnica, donde el dominio de frameworks secundarios y buenas prácticas de desarrollo es clave.'
        : 'alta competencia y salarios muy atractivos, donde la capacidad de arquitectura, liderazgo técnico y comunicación directa de valor marca la diferencia.'
    }`;

  const faqJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: [
      {
        '@type': 'Question',
        name: `¿Cuál es el salario medio de un programador ${techInfo.label} ${levelInfo.label} ${locText}?`,
        acceptedAnswer: {
          '@type': 'Answer',
          text: hasSample && avg !== null
            ? `El salario medio de un programador ${techInfo.label} ${levelInfo.label} ${locText} es de ${formatEur(avg)} brutos anuales, según ${totalCount} ofertas activas con salario publicado.`
            : `Actualmente no hay muestra suficiente (n=${totalCount}; mínimo ${MIN_SALARIES_FOR_INDEX} requeridas) para calcular una media verificada de ${techInfo.label} ${levelInfo.label} ${locText}.`
        }
      },
      {
        '@type': 'Question',
        name: `¿Cuánto puede ganar como mínimo y máximo un perfil ${levelInfo.label} de ${techInfo.label} ${locText}?`,
        acceptedAnswer: {
          '@type': 'Answer',
          text: hasSample && minVal !== null && maxVal !== null
            ? `El rango salarial verificado va desde ${formatEur(minVal)} hasta los ${formatEur(maxVal)} brutos al año.`
            : `Los percentiles mínimo y máximo se publican automáticamente en cuanto la muestra alcance al menos ${MIN_SALARIES_FOR_INDEX} ofertas activas con sueldo declarado.`
        }
      },
      {
        '@type': 'Question',
        name: `¿Qué responsabilidades se esperan de un programador ${techInfo.label} ${levelInfo.label}?`,
        acceptedAnswer: {
          '@type': 'Answer',
          text: levelInfo.desc
        }
      }
    ]
  };

  const visibleLevelEntries = Object.entries(DISPLAY_LEVELS).filter(
    ([lKey]) => lKey === levelSlug || isSalaryPathIndexable(`/salarios/${techSlug}/${citySlug}/${lKey}`)
  );
  const visibleCityEntries = Object.entries(DISPLAY_CITIES).filter(
    ([cKey]) => cKey === citySlug || isSalaryPathIndexable(`/salarios/${techSlug}/${cKey}/${levelSlug}`)
  );

  const levelSidebarNav = (
    <>
      {visibleLevelEntries.length > 0 && (
        <div className="ledger-card p-6 space-y-3">
          <h3 className="font-mono text-[13px] font-medium text-[var(--text-muted)] m-0">
            Cambiar nivel de experiencia
          </h3>
          <div className="flex flex-col gap-2">
            {visibleLevelEntries.map(([lKey, lVal]) => {
              const isActive = lKey === levelSlug;
              return (
                <Link
                  key={lKey}
                  href={`/salarios/${techSlug}/${citySlug}/${lKey}`}
                  className={`min-h-[44px] px-4 py-2 rounded-[var(--r-md)] text-[14px] font-medium flex items-center transition-colors border ${isActive
                    ? 'bg-[var(--accent-primary)] text-[var(--p-action-ink)] border-transparent'
                    : 'bg-[var(--bg-canvas)] hover:bg-[var(--bg-subtle)] text-[var(--text-primary)] border-[var(--border-subtle)]'
                    }`}
                >
                  {techInfo.label} {lVal.label}
                </Link>
              );
            })}
          </div>
        </div>
      )}

      {visibleCityEntries.length > 0 && (
        <div className="ledger-card p-6 space-y-3">
          <h3 className="font-mono text-[13px] font-medium text-[var(--text-muted)] m-0">
            Otras localidades
          </h3>
          <div className="flex flex-wrap gap-2">
            {visibleCityEntries.map(([cKey, cVal]) => {
              const isActive = cKey === citySlug;
              return (
                <Link
                  key={cKey}
                  href={`/salarios/${techSlug}/${cKey}/${levelSlug}`}
                  className={`min-h-[44px] px-3 py-1 rounded-[var(--r-sm)] text-[13px] font-medium inline-flex items-center transition-colors border ${isActive
                    ? 'bg-[var(--accent-primary)] text-[var(--p-action-ink)] border-transparent'
                    : 'bg-[var(--bg-canvas)] hover:bg-[var(--bg-subtle)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
                    }`}
                >
                  {cVal.label}
                </Link>
              );
            })}
          </div>
        </div>
      )}
    </>
  );

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(faqJsonLd) }}
      />
      <SalaryReportView
        breadcrumbItems={breadcrumbItems}
        eyebrow={`SALARIO ${levelInfo.label.toUpperCase()} · ${cityInfo.label.toUpperCase()}`}
        title={`Sueldo ${techInfo.label} ${levelInfo.label} ${locText}`}
        subtitle={`Retribución salarial específica para ${techInfo.label} ${levelInfo.label} ${locText}: rangos verificados, percentiles y vacantes activas.`}
        avg={avg}
        med={med}
        p25={p25Val}
        p75={p75Val}
        minVal={minVal}
        maxVal={maxVal}
        totalCount={totalCount}
        sampleNote={
          hasSample
            ? `Calculado sobre n=${totalCount} ofertas activas de nivel ${levelInfo.label.toLowerCase()} en España/UE`
            : `Datos insuficientes (n=${totalCount}; mínimo ${MIN_SALARIES_FOR_INDEX} requeridas)`
        }
        techLabel={techInfo.label}
        techSlug={techSlug}
        marketAnalysisTitle={`Qué define a un perfil ${techInfo.label} ${levelInfo.label}`}
        dynamicMarketText={`${levelInfo.desc} ${dynamicMarketText}`}
        secondaryMarketText={`El sueldo de un programador ${techInfo.label} ${levelInfo.label} ${locText} varía según la experiencia práctica en producción, comprensión del negocio y desempeño técnico.`}
        faqTitle={`Preguntas frecuentes sobre el sueldo ${techInfo.label} ${levelInfo.label}`}
        faqs={[
          {
            question: hasSample && avg !== null
              ? `¿Es ${formatEur(avg)} un salario competitivo para ${techInfo.label} ${levelInfo.label} ${locText}?`
              : `¿Cómo evoluciona el sueldo de ${techInfo.label} ${levelInfo.label} ${locText}?`,
            answer: hasSample && avg !== null
              ? `Sí, se sitúa dentro del rango habitual verificado en el sector IT en España para profesionales con esta experiencia en ${cityInfo.label}.`
              : `La banda salarial depende del tipo de empresa, tamaño del equipo e inglés; publicaremos percentiles concretos en cuanto haya al menos 3 ofertas activas con salario publicado.`,
          },
          {
            question: '¿Cómo aumentar el rango salarial en este nivel?',
            answer:
              'La especialización en arquitecturas robustas, bases de datos avanzadas, liderazgo técnico, metodologías ágiles y dominio fluido de inglés impulsan la retribución hacia el P75.',
          },
        ]}
        recentJobsTitle={`Ofertas ${techInfo.label} ${levelInfo.label}`}
        recentJobs={recentJobs}
        allJobsHref={
          citySlug === 'remoto'
            ? `/trabajos/${techSlug}-${levelSlug}-remoto`
            : `/trabajos/${techSlug}-${levelSlug}-en-${citySlug}`
        }
        allJobsLabel={`Ver ofertas ${techInfo.label} ${levelInfo.label} →`}
        calculatorTitle="Calculadora interactiva"
        calculatorDesc="Ajusta ciudad, tecnología y compara tu salario actual con la mediana nacional."
        calculatorHref={`/salarios?tech=${techSlug}&location=${citySlug}&experience=${levelSlug}`}
        calculatorCtaLabel="Abrir calculadora →"
        extraSidebarTop={levelSidebarNav}
      />
      <StickyDesktopAd />
    </>
  );
}
