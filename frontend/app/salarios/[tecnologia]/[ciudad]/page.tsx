import pool from '@/lib/db';
import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import SalaryReportView from '@/components/SalaryReportView';
import { BASE_URL , safeJsonLdString } from '@/lib/constants';
import { TECH_DETAILS, DISPLAY_CITIES } from '@/lib/salarios';

export const revalidate = 3600; // Cache 1 hora

interface Props {
  params: Promise<{ tecnologia: string; ciudad: string }>;
}

async function getSalaryStatsForTechAndCity(techSlug: string, citySlug: string) {
  const techInfo = TECH_DETAILS[techSlug];
  if (!techInfo) return null;

  const client = await pool.connect();
  try {
    let sql = `
      SELECT salary
      FROM jobs
      WHERE salary IS NOT NULL 
        AND salary != 'Consultar'
        AND salary != ''
        AND title ILIKE $1
    `;
    const params = [`%${techInfo.label}%`];

    if (citySlug === 'remoto') {
      sql += ` AND (location ILIKE $2 OR location ILIKE $3 OR location ILIKE $4 OR location ILIKE $5)`;
      params.push('%remoto%', '%remote%', '%worldwide%', '%teletrabajo%');
    } else {
      sql += ` AND location ILIKE $2`;
      params.push(`%${citySlug}%`);
    }

    const result = await client.query(sql, params);
    const rows = result.rows;

    const salaries: number[] = [];

    for (const row of rows) {
      const salaryStr = (row.salary || '').toString();
      const cleanStr = salaryStr.replace(/\./g, '').replace(/,/g, '.').replace(/\s/g, '');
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

      if (val >= 15000 && val <= 150000) {
        salaries.push(Math.round(val));
      }
    }

    if (salaries.length === 0) {
      return {
        count: 0,
        average: null,
        median: null,
        min: null,
        max: null,
        p25: null,
        p75: null,
      };
    }

    salaries.sort((a, b) => a - b);

    const average = Math.round(salaries.reduce((a, b) => a + b, 0) / salaries.length);
    const median = salaries[Math.floor(salaries.length / 2)];
    const min = salaries[0];
    const max = salaries[salaries.length - 1];
    const p25 = salaries[Math.floor(salaries.length * 0.25)];
    const p75 = salaries[Math.floor(salaries.length * 0.75)];

    return {
      count: salaries.length,
      average,
      median,
      min,
      max,
      p25,
      p75,
    };
  } catch (error) {
    console.error(`Error calculating salary stats for ${techSlug} in ${citySlug}:`, error);
    return null;
  } finally {
    client.release();
  }
}

async function getRecentJobs(techLabel: string, citySlug: string) {
  const client = await pool.connect();
  try {
    let sql = "SELECT id, title, title_es, company, location, salary, salary_min, salary_max FROM jobs WHERE is_active = TRUE AND title ILIKE $1";
    const params = [`%${techLabel}%`];
    
    if (citySlug === 'remoto') {
      sql += " AND (location ILIKE $2 OR location ILIKE $3 OR location ILIKE $4 OR location ILIKE $5)";
      params.push('%remoto%', '%remote%', '%worldwide%', '%teletrabajo%');
    } else {
      sql += " AND location ILIKE $2";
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
  const recentJobs = await getRecentJobs(techInfo.label, citySlug);

  const locText = citySlug === 'remoto' ? 'en Remoto' : `en ${cityInfo.label}`;

  const breadcrumbItems = [
    { label: 'Inicio', href: '/' },
    { label: 'Calculadora de Salarios', href: '/salarios' },
    { label: techInfo.label, href: `/salarios/${techSlug}` },
    { label: cityInfo.label }
  ];

  // Cálculo de percentiles con fallback escalado
  const factor = cityInfo.factor;
  const baseAvg = techInfo.baseAvg;
  
  const avg = stats && stats.count >= 3 ? stats.average : Math.round(baseAvg * factor);
  const med = stats && stats.count >= 3 ? stats.median : Math.round(baseAvg * 0.95 * factor);
  const minVal = stats && stats.count >= 3 ? stats.min : Math.round(baseAvg * 0.58 * factor);
  const maxVal = stats && stats.count >= 3 ? stats.max : Math.round(baseAvg * 1.8 * factor);
  const p25Val = stats && stats.count >= 3 ? stats.p25 : Math.round(baseAvg * 0.77 * factor);
  const p75Val = stats && stats.count >= 3 ? stats.p75 : Math.round(baseAvg * 1.3 * factor);
  const totalCount = stats && stats.count > 0 ? stats.count : 0;

  const dynamicMarketText = `El entorno laboral para profesionales de ${techInfo.label} ${locText} destaca por ser un sector de ${
    citySlug === 'remoto' 
      ? 'máxima flexibilidad y alta competencia, atrayendo a empresas que compiten a nivel nacional.' 
      : `fuerte dinamismo en la provincia de ${cityInfo.label}, siendo una de las especialidades más demandadas por consultoras e integradoras de sistemas locales.`
  } La retribución media de ${formatEur(avg)} brutos anuales refleja la solidez de este perfil en el mercado actual.`;

  const rangePercent = minVal && maxVal && avg
    ? Math.round(((avg - minVal) / (maxVal - minVal)) * 100)
    : 50;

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

  const faqJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: [
      {
        '@type': 'Question',
        name: `¿Cuál es el sueldo medio de un programador ${techInfo.label} ${locText}?`,
        acceptedAnswer: {
          '@type': 'Answer',
          text: `El sueldo medio de un programador ${techInfo.label} ${locText} es de ${formatEur(avg)} brutos anuales, según las ofertas del mercado IT analizadas.`
        }
      },
      {
        '@type': 'Question',
        name: `¿Cuánto cobra un desarrollador ${techInfo.label} Junior ${locText}?`,
        acceptedAnswer: {
          '@type': 'Answer',
          text: `Un desarrollador ${techInfo.label} Junior (con menos de 2 años de experiencia) ${locText} gana un promedio de ${formatEur(p25Val)} brutos anuales.`
        }
      },
      {
        '@type': 'Question',
        name: `¿Cuál es el salario de un perfil Senior para ${techInfo.label} ${locText}?`,
        acceptedAnswer: {
          '@type': 'Answer',
          text: `Para perfiles Senior con experiencia contrastada de más de 5 años, los salarios de ${techInfo.label} ${locText} rondan de media los ${formatEur(p75Val)} brutos anuales, pudiendo ascender hasta los ${formatEur(maxVal)} en empresas líderes.`
        }
      }
    ]
  };

  const occupationJsonLd = {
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
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(breadcrumbJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(faqJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(occupationJsonLd) }}
      />
      <SalaryReportView
        breadcrumbItems={breadcrumbItems}
        eyebrow={`SALARIOS ${techInfo.label.toUpperCase()} · ${cityInfo.label.toUpperCase()}`}
        title={`Sueldo de desarrollador ${techInfo.label} ${locText}`}
        subtitle={`Analizamos la retribución salarial para el perfil de ${techInfo.label} en ${cityInfo.label}. Salarios de referencia para perfiles Junior, Mid y Senior.`}
        avg={avg}
        med={med}
        p25={p25Val}
        p75={p75Val}
        minVal={minVal}
        maxVal={maxVal}
        totalCount={totalCount}
        sampleNote={
          totalCount > 0
            ? `Calculado sobre ${totalCount} ofertas de empleo localizadas`
            : 'Estimación escalada en base a la media nacional y coste de vida'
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
            answer: (
              <>
                El sueldo medio bruto de un desarrollador {techInfo.label} {locText} es de{' '}
                <strong className="font-medium text-[var(--text-primary)]">{formatEur(avg)}</strong> brutos al año, influenciado por el tipo de empresa y modalidad.
              </>
            ),
          },
          {
            question: `¿Qué factores determinan la variación salarial en ${cityInfo.label}?`,
            answer:
              'Los factores fundamentales son los años de experiencia práctica en producción, el nivel de inglés para empresas internacionales y el conocimiento de arquitecturas cloud (AWS o Docker).',
          },
          {
            question: `¿Cuánto gana un Senior ${techInfo.label} en esta localización?`,
            answer: (
              <>
                Un programador {techInfo.label} Senior (+5 años) {locText} puede esperar una remuneración estimada de entre{' '}
                <strong className="font-medium text-[var(--text-primary)]">{formatEur(p75Val)}</strong> y{' '}
                <strong className="font-medium text-[var(--text-primary)]">{formatEur(maxVal)}</strong> brutos al año.
              </>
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
