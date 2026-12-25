import pool from '@/lib/db';
import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import SalaryReportView from '@/components/SalaryReportView';
import { BASE_URL , safeJsonLdString } from '@/lib/constants';
import { TECH_DETAILS, DISPLAY_CITIES, getTechSalaryTitleFilter } from '@/lib/salarios';
import { computeSalaryStatsSummary } from '@/lib/salary';

export const revalidate = 3600; // Cache 1 hora

interface Props {
  params: Promise<{ tecnologia: string; ciudad: string }>;
}

async function getSalaryStatsForTechAndCity(techSlug: string, citySlug: string) {
  const techInfo = TECH_DETAILS[techSlug];
  if (!techInfo) return null;

  const client = await pool.connect();
  try {
    // M05-007: Consultar primero seo_category_metrics (<6h)
    try {
      const mRes = await client.query(
        `SELECT salary_sample_count, salary_avg, salary_median, salary_p25, salary_p75, salary_min_observed, salary_max_observed
         FROM seo_category_metrics
         WHERE route_type = 'salary'
           AND tech_slug = $1
           AND city_slug = $2
           AND seniority_slug IS NULL
           AND updated_at >= DATE_SUB(NOW(), INTERVAL 6 HOUR)
         LIMIT 1`,
        [techSlug, citySlug]
      );
      const m = mRes.rows?.[0];
      if (m && Number(m.salary_sample_count || 0) > 0) {
        return {
          count: Number(m.salary_sample_count),
          average: m.salary_avg !== null ? Number(m.salary_avg) : null,
          median: m.salary_median !== null ? Number(m.salary_median) : null,
          p25: m.salary_p25 !== null ? Number(m.salary_p25) : null,
          p75: m.salary_p75 !== null ? Number(m.salary_p75) : null,
          min: m.salary_min_observed !== null ? Number(m.salary_min_observed) : null,
          max: m.salary_max_observed !== null ? Number(m.salary_max_observed) : null,
        };
      }
    } catch {}

    const titleFilter = getTechSalaryTitleFilter(techSlug, techInfo.label, 1);
    const paramIdx = titleFilter.nextParamIndex;
    let sql = `
      SELECT salary, salary_min, salary_max, salary_currency
      FROM jobs
      WHERE is_active = TRUE
        AND (moderation_status IS NULL OR moderation_status NOT IN ('pending_ai','flagged_ai','manual_rejected'))
        AND ((salary_min IS NOT NULL AND salary_min > 0) OR (salary IS NOT NULL AND salary != 'Consultar' AND salary != ''))
        AND ${titleFilter.clause}
    `;
    const params: string[] = [...titleFilter.params];

    if (citySlug === 'remoto') {
      sql += ` AND (work_mode = 'remote' OR location ILIKE $${paramIdx} OR location ILIKE $${paramIdx + 1} OR location ILIKE $${paramIdx + 2} OR location ILIKE $${paramIdx + 3})`;
      params.push('%remoto%', '%remote%', '%worldwide%', '%teletrabajo%');
    } else {
      sql += ` AND location ILIKE $${paramIdx}`;
      params.push(`%${citySlug}%`);
    }

    const result = await client.query(sql, params);
    return computeSalaryStatsSummary(result.rows, { minEur: 15000, maxEur: 180000 });
  } catch (error) {
    console.error(`Error calculating salary stats for ${techSlug} in ${citySlug}:`, error);
    return null;
  } finally {
    client.release();
  }
}

async function getRecentJobs(techSlug: string, techLabel: string, citySlug: string) {
  const client = await pool.connect();
  try {
    const titleFilter = getTechSalaryTitleFilter(techSlug, techLabel, 1);
    const paramIdx = titleFilter.nextParamIndex;
    let sql = `SELECT id, title, title_es, company, location, salary, salary_min, salary_max, salary_currency FROM jobs WHERE is_active = TRUE AND (moderation_status IS NULL OR moderation_status NOT IN ('pending_ai','flagged_ai','manual_rejected')) AND ${titleFilter.clause}`;
    const params: string[] = [...titleFilter.params];
    
    if (citySlug === 'remoto') {
      sql += ` AND (work_mode = 'remote' OR location ILIKE $${paramIdx} OR location ILIKE $${paramIdx + 1} OR location ILIKE $${paramIdx + 2} OR location ILIKE $${paramIdx + 3})`;
      params.push('%remoto%', '%remote%', '%worldwide%', '%teletrabajo%');
    } else {
      sql += ` AND location ILIKE $${paramIdx}`;
      params.push(`%${citySlug}%`);
    }
    
    sql += " ORDER BY created_at DESC LIMIT 3";
    
    const result = await client.query(sql, params);
    return result.rows;
  } catch (error) {
    console.error("Error fetching jobs for salary tech/city page:", error);
    return [];
  } finally {
    client.release();
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { tecnologia, ciudad } = await params;
  const techSlug = tecnologia.toLowerCase();
  const citySlug = ciudad.toLowerCase();
  
  const techInfo = TECH_DETAILS[techSlug];
  const cityInfo = DISPLAY_CITIES[citySlug];
  
  if (!techInfo || !cityInfo) {
    return { title: 'Página no encontrada' };
  }

  const stats = await getSalaryStatsForTechAndCity(techSlug, citySlug);
  const year = new Date().getFullYear();
  const locText = citySlug === 'remoto' ? 'en Remoto' : `en ${cityInfo.label}`;
  const hasStats = Boolean(stats && stats.average && stats.count > 0);

  const title = hasStats && stats?.average
    ? `Sueldo ${techInfo.label} ${locText} [${year}]: Media de ${stats.average.toLocaleString('es-ES')}€/año`
    : `Sueldo de Programador ${techInfo.label} ${locText} [${year}]`;

  const description = hasStats && stats?.average
    ? `¿Cuánto cobra un ${techInfo.label} ${locText}? Media real: ${stats.average.toLocaleString('es-ES')}€/año. Junior (P25): ${formatEur(stats.p25)} · Senior (P75): ${formatEur(stats.p75)}. Basado en ${stats.count} ofertas.`
    : `¿Cuánto gana un desarrollador ${techInfo.label} ${locText}? Desglose de salarios brutos, percentiles Junior/Senior y vacantes activas.`;

  const ogImageUrl = `${BASE_URL}/salarios/${techSlug}/${citySlug}/opengraph-image`;

  return {
    title,
    description,
    robots: {
      index: Boolean(stats && stats.count >= 5),
      follow: true,
    },
    alternates: {
      canonical: `${BASE_URL}/salarios/${techSlug}/${citySlug}`,
    },
    openGraph: {
      title,
      description,
      url: `${BASE_URL}/salarios/${techSlug}/${citySlug}`,
      images: [
        {
          url: ogImageUrl,
          width: 1200,
          height: 630,
          alt: `Sueldo de Programador ${techInfo.label} ${locText}`,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [ogImageUrl],
    }
  };
}

export async function generateStaticParams() {
  const params = [];
  for (const tech in TECH_DETAILS) {
    for (const city in DISPLAY_CITIES) {
      params.push({ tecnologia: tech, ciudad: city });
    }
  }
  const LIMIT = 300;
  return params.slice(0, LIMIT);
  
}
export const dynamicParams = true;

function formatEur(val: number | null): string {
  if (val === null) return 'N/D';
  return `${val.toLocaleString('es-ES')}€`;
}

export default async function SalarioTechCityPage({ params }: Props) {
  const { tecnologia, ciudad } = await params;
  const techSlug = tecnologia.toLowerCase();
  const citySlug = ciudad.toLowerCase();
  
  const techInfo = TECH_DETAILS[techSlug];
  const cityInfo = DISPLAY_CITIES[citySlug];

  if (!techInfo || !cityInfo) {
    notFound();
  }

  const stats = await getSalaryStatsForTechAndCity(techSlug, citySlug);
  const recentJobs = await getRecentJobs(techSlug, techInfo.label, citySlug);

  const locText = citySlug === 'remoto' ? 'en Remoto' : `en ${cityInfo.label}`;

  const breadcrumbItems = [
    { label: 'Inicio', href: '/' },
    { label: 'Calculadora de Salarios', href: '/salarios' },
    { label: techInfo.label, href: `/salarios/${techSlug}` },
    { label: cityInfo.label }
  ];

  const hasSample = Boolean(stats && stats.count >= 3 && stats.average !== null);
  const avg = hasSample && stats ? stats.average : null;
  const med = hasSample && stats ? stats.median : null;
  const minVal = hasSample && stats ? stats.min : null;
  const maxVal = hasSample && stats ? stats.max : null;
  const p25Val = hasSample && stats ? stats.p25 : null;
  const p75Val = hasSample && stats ? stats.p75 : null;
  const totalCount = stats?.count ?? 0;

  const dynamicMarketText = `El entorno laboral para profesionales de ${techInfo.label} ${locText} destaca por ser un sector de ${
    citySlug === 'remoto' 
      ? 'máxima flexibilidad y alta competencia, atrayendo a empresas que compiten a nivel nacional.' 
      : `fuerte dinamismo en la provincia de ${cityInfo.label}, siendo una de las especialidades más demandadas por consultoras e integradoras de sistemas locales.`
  } ${
    hasSample && avg !== null
      ? `La retribución media verificada de ${formatEur(avg)} brutos anuales refleja la solidez de este perfil sobre ${totalCount} ofertas activas.`
      : `Actualmente registramos ${totalCount} oferta${totalCount === 1 ? '' : 's'} activa${totalCount === 1 ? '' : 's'} con salario publicado ${locText} (mínimo 3 requeridas para calcular estadísticas).`
  }`;

  const faqJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: [
      {
        '@type': 'Question',
        name: `¿Cuál es el sueldo medio de un programador ${techInfo.label} ${locText}?`,
        acceptedAnswer: {
          '@type': 'Answer',
          text: hasSample && avg !== null
            ? `El sueldo medio de un programador ${techInfo.label} ${locText} es de ${formatEur(avg)} brutos anuales, según ${totalCount} ofertas activas verificadas.`
            : `Actualmente no hay muestra suficiente (${totalCount} ofertas activas con salario público; mínimo 3) para calcular una media verificada ${locText}.`
        }
      },
      {
        '@type': 'Question',
        name: `¿Cuánto cobra un desarrollador ${techInfo.label} Junior ${locText}?`,
        acceptedAnswer: {
          '@type': 'Answer',
          text: hasSample && p25Val !== null
            ? `Un desarrollador ${techInfo.label} Junior (con menos de 2 años de experiencia) ${locText} gana un promedio de ${formatEur(p25Val)} brutos anuales.`
            : `El percentil 25% estará disponible cuando se alcancen al menos 3 ofertas activas con salario declarado ${locText}.`
        }
      },
      {
        '@type': 'Question',
        name: `¿Cuál es el salario de un perfil Senior para ${techInfo.label} ${locText}?`,
        acceptedAnswer: {
          '@type': 'Answer',
          text: hasSample && p75Val !== null && maxVal !== null
            ? `Para perfiles Senior con experiencia contrastada de más de 5 años, los salarios de ${techInfo.label} ${locText} rondan de media los ${formatEur(p75Val)} brutos anuales, pudiendo ascender hasta los ${formatEur(maxVal)} en empresas líderes.`
            : `La banda Senior estará disponible cuando haya al menos 3 ofertas activas con salario declarado ${locText}.`
        }
      }
    ]
  };

  const occupationJsonLd = hasSample && avg !== null ? {
    '@context': 'https://schema.org',
    '@type': 'Occupation',
    name: `Programador ${techInfo.label} ${locText}`,
    description: techInfo.desc,
    occupationLocation: citySlug === 'remoto'
      ? { '@type': 'Country', name: 'Spain' }
      : { '@type': 'City', name: cityInfo.label, containedInPlace: { '@type': 'Country', name: 'Spain' } },
    estimatedSalary: [
      {
        '@type': 'MonetaryAmountDistribution',
        name: 'Salario Bruto Anual',
        currency: 'EUR',
        duration: 'P1Y',
        percentile10: minVal,
        percentile25: p25Val,
        median: med,
        percentile75: p75Val,
        percentile90: maxVal,
      },
    ],
  } : null;

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(faqJsonLd) }}
      />
      {occupationJsonLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: safeJsonLdString(occupationJsonLd) }}
        />
      )}
      <SalaryReportView
        breadcrumbItems={breadcrumbItems}
        eyebrow={`SALARIOS ${techInfo.label.toUpperCase()} · ${cityInfo.label.toUpperCase()}`}
        title={`Sueldo de desarrollador ${techInfo.label} ${locText}`}
        subtitle={`Analizamos la retribución salarial para el perfil de ${techInfo.label} en ${cityInfo.label}. Salarios reales para perfiles Junior, Mid y Senior.`}
        avg={avg}
        med={med}
        p25={p25Val}
        p75={p75Val}
        minVal={minVal}
        maxVal={maxVal}
        totalCount={totalCount}
        sampleNote={
          hasSample
            ? `Calculado sobre ${totalCount} ofertas de empleo activas`
            : `Muestra insuficiente (${totalCount} ofertas activas con sueldo; mínimo 3 requeridas)`
        }
        techLabel={techInfo.label}
        techSlug={techSlug}
        marketAnalysisTitle={`Análisis del mercado para ${techInfo.label} ${locText}`}
        dynamicMarketText={dynamicMarketText}
        secondaryMarketText="Adicionalmente, factores como el dominio de metodologías ágiles, control de versiones y despliegue continuo (CI/CD) marcan diferencias notables en la oferta final."
        faqTitle={`Preguntas frecuentes sobre salarios ${locText}`}
        faqs={[
          {
            question: `¿Cuál es el sueldo medio de un programador ${techInfo.label} ${locText}?`,
            answer: hasSample && avg !== null ? (
              <>
                El sueldo medio bruto de un desarrollador {techInfo.label} {locText} es de{' '}
                <strong className="font-medium text-[var(--text-primary)]">{formatEur(avg)}</strong> brutos al año, influenciado por el tipo de empresa y modalidad.
              </>
            ) : (
              `Actualmente no hay suficientes ofertas activas con salario declarado (${totalCount}; mínimo 3) para calcular una media verificada.`
            ),
          },
          {
            question: `¿Qué factores determinan la variación salarial en ${cityInfo.label}?`,
            answer:
              'Los factores fundamentales son los años de experiencia práctica en producción, el nivel de inglés para empresas internacionales y el conocimiento de arquitecturas cloud (AWS o Docker).',
          },
          {
            question: `¿Cuánto gana un Senior ${techInfo.label} en esta localización?`,
            answer: hasSample && p75Val !== null && maxVal !== null ? (
              <>
                Un programador {techInfo.label} Senior (+5 años) {locText} puede esperar una remuneración verificada de entre{' '}
                <strong className="font-medium text-[var(--text-primary)]">{formatEur(p75Val)}</strong> y{' '}
                <strong className="font-medium text-[var(--text-primary)]">{formatEur(maxVal)}</strong> brutos al año.
              </>
            ) : (
              `La banda Senior se muestra automáticamente cuando se registran al menos 3 ofertas activas con salario declarado ${locText}.`
            ),
          },
        ]}
        recentJobsTitle={`Ofertas ${techInfo.label} ${locText}`}
        recentJobs={recentJobs}
        allJobsHref={citySlug === 'remoto' ? `/trabajos/${techSlug}-remoto` : `/trabajos/${techSlug}-en-${citySlug}`}
        allJobsLabel={`Ver ofertas de ${techInfo.label} ${locText} →`}
        calculatorTitle="Buscar otra ciudad"
        calculatorDesc="Consulta el sueldo medio nacional o explora los rangos salariales en otras capitales tecnológicas de España."
        calculatorHref={`/salarios/${techSlug}`}
        calculatorCtaLabel={`Ver comparativa ${techInfo.label} →`}
      />
    </>
  );
}
