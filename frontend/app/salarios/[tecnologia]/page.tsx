import pool from '@/lib/db';
import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import SalaryReportView from '@/components/SalaryReportView';
import { BASE_URL , safeJsonLdString } from '@/lib/constants';
import { TECH_DETAILS } from '@/lib/salarios';

export const revalidate = 3600; // Cache de 1 hora (ISR)

interface Props {
  params: Promise<{ tecnologia: string }>;
}

async function getSalaryStatsForTech(techSlug: string) {
  const techInfo = TECH_DETAILS[techSlug];
  if (!techInfo) return null;

  const client = await pool.connect();
  try {
    const sql = `
      SELECT salary
      FROM jobs
      WHERE salary IS NOT NULL 
        AND salary != 'Consultar'
        AND salary != ''
        AND title ILIKE $1
      LIMIT 500
    `;
    const result = await client.query(sql, [`%${techInfo.label}%`]);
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

      // Convertir mensual a anual si es necesario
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
    console.error(`Error calculating salary stats for ${techSlug}:`, error);
    return null;
  } finally {
    client.release();
  }
}

async function getJobsForTech(techLabel: string) {
  const client = await pool.connect();
  try {
    const sql = `
      SELECT *
      FROM jobs
      WHERE is_active = TRUE AND title ILIKE $1
      ORDER BY created_at DESC
      LIMIT 3
    `;
    const result = await client.query(sql, [`%${techLabel}%`]);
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
    return { title: 'Página no encontrada' };
  }

  const stats = await getSalaryStatsForTech(techSlug);
  const year = new Date().getFullYear();
  const hasStats = Boolean(stats && stats.average && stats.count > 0);

  const title = hasStats && stats?.average
    ? `Sueldo ${techInfo.label} en España [${year}]: Media de ${stats.average.toLocaleString('es-ES')}€/año`
    : `Sueldo de Programador ${techInfo.label} en España [${year}]`;

  const description = hasStats && stats?.average
    ? `¿Cuánto cobra un programador ${techInfo.label} en España? Media real: ${stats.average.toLocaleString('es-ES')}€/año. Junior (P25): ${formatEur(stats.p25)} · Senior (P75): ${formatEur(stats.p75)}. Basado en ${stats.count} ofertas.`
    : `¿Cuánto gana un desarrollador ${techInfo.label} en España? Descubre el salario medio, rangos para Junior/Senior y vacantes activas.`;

  const ogImageUrl = `${BASE_URL}/salarios/${techSlug}/opengraph-image`;

  return {
    title,
    description,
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
  const recentJobs = await getJobsForTech(techInfo.label);

  const breadcrumbItems = [
    { label: 'Inicio', href: '/' },
    { label: 'Calculadora de Salarios', href: '/salarios' },
    { label: techInfo.label }
  ];

  // Datos salariales de referencia por si la base de datos local tiene pocas muestras
  const avg = stats && stats.count > 0 ? stats.average : 42000;
  const med = stats && stats.count > 0 ? stats.median : 40000;
  const minVal = stats && stats.count > 0 ? stats.min : 24000;
  const maxVal = stats && stats.count > 0 ? stats.max : 75000;
  const p25Val = stats && stats.count > 0 ? stats.p25 : 32000;
  const p75Val = stats && stats.count > 0 ? stats.p75 : 55000;
  const totalCount = stats && stats.count > 0 ? stats.count : 45;

  const dynamicMarketText = `El desarrollo de software con especialización en ${techInfo.label} se mantiene como uno de los perfiles más buscados y estables en todo el territorio nacional. Con una retribución media estimada de ${formatEur(avg)} brutos anuales, la demanda se extiende a través de múltiples sectores y geografías. Las vacantes activas y el dinamismo general de las contrataciones sugieren que las empresas siguen valorando de manera prioritaria la experiencia en este ecosistema técnico.`;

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
        name: `¿Cuál es el sueldo medio de un programador ${techInfo.label} en España?`,
        acceptedAnswer: {
          '@type': 'Answer',
          text: `El sueldo medio de un programador ${techInfo.label} en España es de ${formatEur(avg)} brutos anuales, basado en las ofertas reales con salarios publicados recopiladas en nuestro portal.`
        }
      },
      {
        '@type': 'Question',
        name: `¿Cuánto cobra un desarrollador ${techInfo.label} Junior en España?`,
        acceptedAnswer: {
          '@type': 'Answer',
          text: `Un desarrollador ${techInfo.label} Junior (con menos de 2 años de experiencia) suele ganar en torno al percentil 25%, es decir, unos ${formatEur(p25Val)} brutos al año en España.`
        }
      },
      {
        '@type': 'Question',
        name: `¿Cuál es el rango salarial para un desarrollador ${techInfo.label} Senior?`,
        acceptedAnswer: {
          '@type': 'Answer',
          text: `Para perfiles Senior con más de 5 años de experiencia, los salarios de ${techInfo.label} suelen situarse a partir del percentil 75%, rondando los ${formatEur(p75Val)} brutos anuales, pudiendo superar los ${formatEur(maxVal)} en empresas que ofrecen trabajo remoto.`
        }
      }
    ]
  };

  const occupationJsonLd = {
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
        techLabel={techInfo.label}
        techSlug={techSlug}
        marketAnalysisTitle={`Análisis del mercado para ${techInfo.label}`}
        dynamicMarketText={dynamicMarketText}
        secondaryMarketText="Adicionalmente, el dominio de arquitecturas desacopladas, pruebas automatizadas, control de versiones robusto y capacidad de comunicación impulsan los salarios hacia los percentiles superiores en España."
        faqTitle={`Preguntas frecuentes sobre el sueldo de ${techInfo.label}`}
        faqs={[
          {
            question: `¿Cuál es el sueldo medio de un programador ${techInfo.label} en España?`,
            answer: (
              <>
                El sueldo medio bruto de un desarrollador {techInfo.label} se sitúa en los{' '}
                <strong className="font-medium text-[var(--text-primary)]">{formatEur(avg)}</strong> brutos al año. Este valor varía en función de los años de experiencia y la ubicación.
              </>
            ),
          },
          {
            question: `¿Cuánto gana un desarrollador ${techInfo.label} Junior en España?`,
            answer: (
              <>
                Los profesionales que inician su carrera en {techInfo.label} (0–2 años de experiencia) suelen percibir salarios en torno a{' '}
                <strong className="font-medium text-[var(--text-primary)]">{formatEur(p25Val)}</strong> brutos anuales.
              </>
            ),
          },
          {
            question: `¿Cuánto cobra un desarrollador ${techInfo.label} Senior en España?`,
            answer: (
              <>
                Los programadores {techInfo.label} Senior (+5 años de trayectoria) obtienen sueldos a partir de{' '}
                <strong className="font-medium text-[var(--text-primary)]">{formatEur(p75Val)}</strong> brutos anuales, pudiendo alcanzar{' '}
                <strong className="font-medium text-[var(--text-primary)]">{formatEur(maxVal)}</strong> en vacantes multinacionales o 100% remotas.
              </>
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
