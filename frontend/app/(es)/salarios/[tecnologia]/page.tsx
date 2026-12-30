import pool from '@/lib/db';
import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import SalaryReportView from '@/components/SalaryReportView';
import { BASE_URL, safeJsonLdString } from '@/lib/constants';
import { TECH_DETAILS, getTechSalaryTitleFilter, SPAIN_NATIONAL_SALARY_FILTER } from '@/lib/salarios';
import { computeSalaryStatsSummary } from '@/lib/salary';
import { MIN_SALARIES_FOR_INDEX } from '@/lib/seoThresholds';

export const revalidate = 3600; // Cache de 1 hora (ISR)

interface Props {
  params: Promise<{ tecnologia: string }>;
}

async function getSalaryStatsForTech(techSlug: string) {
  const techInfo = TECH_DETAILS[techSlug];
  if (!techInfo) return null;

  const client = await pool.connect();
  try {
    // M05-007: Consultar primero seo_category_metrics (<6h), fallback a jobs con SPAIN_NATIONAL_SALARY_FILTER
    try {
      const mRes = await client.query(
        `SELECT salary_sample_count, salary_avg, salary_median, salary_p25, salary_p75, salary_min_observed, salary_max_observed
         FROM seo_category_metrics
         WHERE route_type = 'salary'
           AND tech_slug = $1
           AND city_slug IS NULL
           AND seniority_slug IS NULL
           AND updated_at >= DATE_SUB(NOW(), INTERVAL 6 HOUR)
         LIMIT 1`,
        [techSlug]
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
    } catch { }

    const titleFilter = getTechSalaryTitleFilter(techSlug, techInfo.label, 1);
    const sql = `
      SELECT salary, salary_min, salary_max, salary_currency
      FROM jobs
      WHERE is_active = TRUE
        AND (moderation_status IS NULL OR moderation_status NOT IN ('pending_ai','flagged_ai','manual_rejected'))
        AND ((salary_min IS NOT NULL AND salary_min > 0) OR (salary IS NOT NULL AND salary != 'Consultar' AND salary != ''))
        AND ${titleFilter.clause}
        ${SPAIN_NATIONAL_SALARY_FILTER}
      LIMIT 500
    `;
    const result = await client.query(sql, titleFilter.params);
    return computeSalaryStatsSummary(result.rows, { minEur: 15000, maxEur: 180000 });
  } catch (error) {
    console.error(`Error calculating salary stats for ${techSlug}:`, error);
    return null;
  } finally {
    client.release();
  }
}

async function getJobsForTech(techSlug: string, techLabel: string) {
  const client = await pool.connect();
  try {
    const titleFilter = getTechSalaryTitleFilter(techSlug, techLabel, 1);
    const sql = `
      SELECT *
      FROM jobs
      WHERE is_active = TRUE
        AND (moderation_status IS NULL OR moderation_status NOT IN ('pending_ai','flagged_ai','manual_rejected'))
        AND ${titleFilter.clause}
      ORDER BY created_at DESC
      LIMIT 3
    `;
    const result = await client.query(sql, titleFilter.params);
    return result.rows;
  } catch (error) {
    console.error("Error fetching jobs for salary tech page:", error);
    return [];
  } finally {
    client.release();
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { tecnologia } = await params;
  const techSlug = tecnologia.toLowerCase();
  const techInfo = TECH_DETAILS[techSlug];

  if (!techInfo) {
    notFound();
  }

  const stats = await getSalaryStatsForTech(techSlug);
  const year = new Date().getFullYear();
  const hasStats = Boolean(stats && stats.median && stats.count >= MIN_SALARIES_FOR_INDEX);

  const title = hasStats && stats?.median
    ? `Sueldo ${techInfo.label} España ${year}: ${stats.median.toLocaleString('es-ES')}€ (P50)`
    : `Sueldo ${techInfo.label} en España [${year}]`;

  const description = hasStats && stats?.median
    ? `¿Cuánto cobra un dev ${techInfo.label} en España? Mediana real: ${stats.median.toLocaleString('es-ES')}€/año (P25 ${formatEur(stats.p25)} · P75 ${formatEur(stats.p75)}) en ${stats.count} ofertas verificadas.`
    : `¿Cuánto gana un desarrollador ${techInfo.label} en España? Consulta rangos salariales Junior/Senior y vacantes activas.`;

  const ogImageUrl = `${BASE_URL}/salarios/${techSlug}/opengraph-image`;

  return {
    title: { absolute: `${title} | Portal Trabajo IT` },
    description,
    robots: {
      index: Boolean(stats && stats.count >= 5),
      follow: true,
    },
    alternates: {
      canonical: `${BASE_URL}/salarios/${techSlug}`,
    },
    openGraph: {
      title,
      description,
      url: `${BASE_URL}/salarios/${techSlug}`,
      images: [
        {
          url: ogImageUrl,
          width: 1200,
          height: 630,
          alt: `Sueldo de Programador ${techInfo.label} en España`,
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
  return Object.keys(TECH_DETAILS).map((key) => ({
    tecnologia: key,
  }));
}

function formatEur(val: number | null): string {
  if (val === null) return 'N/D';
  return `${val.toLocaleString('es-ES')}€`;
}

export default async function SalarioTechPage({ params }: Props) {
  const { tecnologia } = await params;
  const techSlug = tecnologia.toLowerCase();
  const techInfo = TECH_DETAILS[techSlug];

  if (!techInfo) {
    notFound();
  }

  const stats = await getSalaryStatsForTech(techSlug);
  const recentJobs = await getJobsForTech(techSlug, techInfo.label);

  const breadcrumbItems = [
    { label: 'Inicio', href: '/' },
    { label: 'Calculadora de Salarios', href: '/salarios' },
    { label: techInfo.label }
  ];

  const hasSample = Boolean(stats && stats.count >= MIN_SALARIES_FOR_INDEX && stats.average !== null);
  const avg = hasSample && stats ? stats.average : null;
  const med = hasSample && stats ? stats.median : null;
  const minVal = hasSample && stats ? stats.min : null;
  const maxVal = hasSample && stats ? stats.max : null;
  const p25Val = hasSample && stats ? stats.p25 : null;
  const p75Val = hasSample && stats ? stats.p75 : null;
  const totalCount = stats?.count ?? 0;

  const dynamicMarketText = hasSample && med !== null
    ? `Sobre ${totalCount} ofertas activas depuradas en España (incluyendo remoto elegible desde España/UE), la mediana salarial de ${techInfo.label} se sitúa en ${formatEur(med)} brutos anuales (rango P25–P75: ${formatEur(p25Val)}–${formatEur(p75Val)}).`
    : `Actualmente registramos ${totalCount} oferta${totalCount === 1 ? '' : 's'} activa${totalCount === 1 ? '' : 's'} con salario publicado en España para ${techInfo.label}. Se requieren al menos ${MIN_SALARIES_FOR_INDEX} muestras depuradas para publicar percentiles estadísticos.`;

  const faqJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: [
      {
        '@type': 'Question',
        name: `¿Cuál es el sueldo medio de un programador ${techInfo.label} en España?`,
        acceptedAnswer: {
          '@type': 'Answer',
          text: hasSample && avg !== null
            ? `El sueldo medio de un programador ${techInfo.label} en España es de ${formatEur(avg)} brutos anuales (mediana ${formatEur(med)}), basado en ${totalCount} ofertas reales activas con salarios publicados.`
            : `Actualmente no hay muestra suficiente (${totalCount} ofertas activas con salario público; mínimo ${MIN_SALARIES_FOR_INDEX}) para calcular una media verificada de ${techInfo.label} en España.`
        }
      },
      {
        '@type': 'Question',
        name: `¿Cuánto cobra un desarrollador ${techInfo.label} Junior en España?`,
        acceptedAnswer: {
          '@type': 'Answer',
          text: hasSample && p25Val !== null
            ? `Un desarrollador ${techInfo.label} Junior (con menos de 2 años de experiencia) suele ganar en torno al percentil 25%, es decir, unos ${formatEur(p25Val)} brutos al año en España.`
            : `La banda Junior (percentil 25%) se calcula automáticamente en cuanto existan al menos ${MIN_SALARIES_FOR_INDEX} ofertas activas con salario publicado para ${techInfo.label}.`
        }
      },
      {
        '@type': 'Question',
        name: `¿Cuál es el rango salarial para un desarrollador ${techInfo.label} Senior?`,
        acceptedAnswer: {
          '@type': 'Answer',
          text: hasSample && p75Val !== null && maxVal !== null
            ? `Para perfiles Senior con más de 5 años de experiencia, los salarios de ${techInfo.label} suelen situarse a partir del percentil 75%, rondando los ${formatEur(p75Val)} brutos anuales, pudiendo superar los ${formatEur(maxVal)} en empresas que ofrecen trabajo remoto.`
            : `La referencia Senior (percentil 75%) se publica cuando la muestra alcanza al menos ${MIN_SALARIES_FOR_INDEX} ofertas activas con retribución declarada.`
        }
      }
    ]
  };

  const occupationJsonLd = hasSample && avg !== null ? {
    '@context': 'https://schema.org',
    '@type': 'Occupation',
    name: `Programador ${techInfo.label}`,
    description: techInfo.desc,
    occupationLocation: {
      '@type': 'Country',
      name: 'Spain',
    },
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
        eyebrow={`ESTADÍSTICAS SALARIALES · ${techInfo.label.toUpperCase()}`}
        title={`¿Cuánto cobra un desarrollador ${techInfo.label} en España?`}
        subtitle={`${techInfo.desc} Analizamos rangos salariales, percentiles y vacantes activas recopiladas en España.`}
        avg={avg}
        med={med}
        p25={p25Val}
        p75={p75Val}
        minVal={minVal}
        maxVal={maxVal}
        totalCount={totalCount}
        sampleNote={
          hasSample
            ? `Calculado sobre n=${totalCount} ofertas activas en España/UE`
            : `Datos insuficientes (n=${totalCount}; mínimo ${MIN_SALARIES_FOR_INDEX} requeridas para calcular estadísticas)`
        }
        techLabel={techInfo.label}
        techSlug={techSlug}
        marketAnalysisTitle={`Análisis del mercado para ${techInfo.label}`}
        dynamicMarketText={dynamicMarketText}
        secondaryMarketText="Adicionalmente, el dominio de arquitecturas desacopladas, pruebas automatizadas, control de versiones robusto y capacidad de comunicación impulsan los salarios hacia los percentiles superiores en España."
        faqTitle={`Preguntas frecuentes sobre el sueldo de ${techInfo.label}`}
        faqs={[
          {
            question: `¿Cuál es el sueldo medio de un programador ${techInfo.label} en España?`,
            answer: hasSample && avg !== null ? (
              <>
                El sueldo medio bruto de un desarrollador {techInfo.label} se sitúa en los{' '}
                <strong className="font-medium text-[var(--text-primary)]">{formatEur(avg)}</strong> brutos al año. Este valor varía en función de los años de experiencia y la ubicación.
              </>
            ) : (
              `Actualmente no hay suficientes ofertas activas con salario declarado (n=${totalCount}; mínimo ${MIN_SALARIES_FOR_INDEX}) para mostrar una media verificada.`
            ),
          },
          {
            question: `¿Cuánto gana un desarrollador ${techInfo.label} Junior en España?`,
            answer: hasSample && p25Val !== null ? (
              <>
                Los profesionales que inician su carrera en {techInfo.label} (0–2 años de experiencia) suelen percibir salarios en torno a{' '}
                <strong className="font-medium text-[var(--text-primary)]">{formatEur(p25Val)}</strong> brutos anuales.
              </>
            ) : (
              `El percentil 25% estará disponible en cuanto existan al menos ${MIN_SALARIES_FOR_INDEX} ofertas activas con salario publicado para ${techInfo.label}.`
            ),
          },
          {
            question: `¿Cuánto cobra un desarrollador ${techInfo.label} Senior en España?`,
            answer: hasSample && p75Val !== null && maxVal !== null ? (
              <>
                Los programadores {techInfo.label} Senior (+5 años de trayectoria) obtienen sueldos a partir de{' '}
                <strong className="font-medium text-[var(--text-primary)]">{formatEur(p75Val)}</strong> brutos anuales, pudiendo alcanzar{' '}
                <strong className="font-medium text-[var(--text-primary)]">{formatEur(maxVal)}</strong> en vacantes multinacionales o 100% remotas.
              </>
            ) : (
              `El percentil 75% estará disponible en cuanto la muestra alcance al menos ${MIN_SALARIES_FOR_INDEX} ofertas activas con salario publicado.`
            ),
          },
        ]}
        recentJobsTitle={`Ofertas de ${techInfo.label} recientes`}
        recentJobs={recentJobs}
        allJobsHref={`/trabajos/${techSlug}`}
        allJobsLabel={`Ver todas las ofertas de ${techInfo.label} →`}
        calculatorTitle="Calculadora interactiva"
        calculatorDesc="Filtra salarios por ciudad exacta, nivel de experiencia y compara tu retribución actual con el mercado."
        calculatorHref={`/salarios?tech=${techSlug}`}
        calculatorCtaLabel="Abrir calculadora →"
      />
    </>
  );
}
