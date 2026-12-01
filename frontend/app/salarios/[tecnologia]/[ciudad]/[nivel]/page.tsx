import pool from '@/lib/db';
import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import SalaryReportView from '@/components/SalaryReportView';
import StickyDesktopAd from '@/components/StickyDesktopAd';
import { BASE_URL , safeJsonLdString } from '@/lib/constants';
import { getJobSlug } from '@/lib/slug';
import { TECH_DETAILS, DISPLAY_CITIES, DISPLAY_LEVELS } from '@/lib/salarios';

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
    let sql = `
      SELECT salary
      FROM jobs
      WHERE salary IS NOT NULL 
        AND salary != 'Consultar'
        AND salary != ''
        AND title ILIKE $1
    `;
    const params = [`%${techInfo.label}%`];
    let paramIndex = 2;

    if (citySlug === 'remoto') {
      sql += ` AND (location ILIKE $${paramIndex} OR location ILIKE $${paramIndex + 1} OR location ILIKE $${paramIndex + 2} OR location ILIKE $${paramIndex + 3})`;
      params.push('%remoto%', '%remote%', '%worldwide%', '%teletrabajo%');
      paramIndex += 4;
    } else {
      sql += ` AND location ILIKE $${paramIndex}`;
      params.push(`%${citySlug}%`);
      paramIndex++;
    }

    const levelConditions = levelInfo.keywords.map(() => {
      const cond = `(title ILIKE $${paramIndex} OR description_snippet ILIKE $${paramIndex})`;
      paramIndex++;
      return cond;
    }).join(' OR ');
    
    sql += ` AND (${levelConditions})`;
    params.push(...levelInfo.keywords.map(k => `%${k}%`));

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
    console.error(`Error calculating salary stats for ${techSlug} in ${citySlug} for level ${levelSlug}:`, error);
    return null;
  } finally {
    client?.release();
  }
}

async function getRecentJobs(techLabel: string, citySlug: string, levelSlug: string) {
  const levelInfo = DISPLAY_LEVELS[levelSlug];
  if (!levelInfo) return [];

  let client;
  try {
    client = await pool.connect();
    let sql = "SELECT id, title, title_es, company, location, salary, salary_min, salary_max FROM jobs WHERE is_active = TRUE AND title ILIKE $1";
    const params = [`%${techLabel}%`];
    let paramIndex = 2;
    
    if (citySlug === 'remoto') {
      sql += " AND (location ILIKE $2 OR location ILIKE $3 OR location ILIKE $4 OR location ILIKE $5)";
      params.push('%remoto%', '%remote%', '%worldwide%', '%teletrabajo%');
      paramIndex += 4;
    } else {
      sql += " AND location ILIKE $2";
      params.push(`%${citySlug}%`);
      paramIndex++;
    }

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
    return { title: 'Página no encontrada' };
  }

  const locText = citySlug === 'remoto' ? 'en Remoto' : `en ${cityInfo.label}`;
  const title = `Sueldo de Programador ${techInfo.label} ${levelInfo.label} ${locText} [2026]`;
  const description = `¿Cuánto cobra un desarrollador ${techInfo.label} de nivel ${levelInfo.label.toLowerCase()} ${locText}? Rangos de sueldo, percentiles y vacantes activas.`;

  return {
    title,
    description,
    alternates: {
      canonical: `${BASE_URL}/salarios/${techSlug}/${citySlug}/${levelSlug}`,
    },
    openGraph: {
      title,
      description,
      url: `${BASE_URL}/salarios/${techSlug}/${citySlug}/${levelSlug}`,
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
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

  const stats = await getSalaryStatsForTechCityAndLevel(techSlug, citySlug, levelSlug);
  const recentJobs = await getRecentJobs(techInfo.label, citySlug, levelSlug);

  const locText = citySlug === 'remoto' ? 'en Remoto' : `en ${cityInfo.label}`;

  const breadcrumbItems = [
    { label: 'Inicio', href: '/' },
    { label: 'Calculadora de Salarios', href: '/salarios' },
    { label: techInfo.label, href: `/salarios/${techSlug}` },
    { label: cityInfo.label, href: `/salarios/${techSlug}/${citySlug}` },
    { label: levelInfo.label }
  ];

  // Cálculo de percentiles con fallback escalado por tecnología, ubicación y nivel
  const factor = cityInfo.factor;
  const levelFactor = levelInfo.factor;
  const baseAvg = techInfo.baseAvg * levelFactor;
  
  const avg = stats && stats.count >= 3 ? stats.average : Math.round(baseAvg * factor);
  const med = stats && stats.count >= 3 ? stats.median : Math.round(baseAvg * 0.96 * factor);
  const minVal = stats && stats.count >= 3 ? stats.min : Math.round(baseAvg * 0.75 * factor);
  const maxVal = stats && stats.count >= 3 ? stats.max : Math.round(baseAvg * 1.35 * factor);
  const p25Val = stats && stats.count >= 3 ? stats.p25 : Math.round(baseAvg * 0.88 * factor);
  const p75Val = stats && stats.count >= 3 ? stats.p75 : Math.round(baseAvg * 1.15 * factor);
  const totalCount = stats && stats.count > 0 ? stats.count : 0;

  const dynamicMarketText = `El mercado de trabajo para desarrolladores de ${techInfo.label} ${locText} se encuentra en una fase de ${
    citySlug === 'remoto' 
      ? 'alta expansión nacional con excelente flexibilidad para conciliar'
      : `crecimiento constante en la región de ${cityInfo.label}, impulsado por empresas de producto y consultorías`
  }. Un perfil de experiencia ${levelInfo.label.toLowerCase()} en esta tecnología suele enfrentarse a un mercado con ${
    levelSlug === 'junior' 
      ? 'oportunidades enfocadas en formación inicial, requiriendo conocimiento de bases y proactividad.' 
      : levelSlug === 'mid' 
        ? 'buena demanda de autonomía técnica, donde el dominio de frameworks secundarios y buenas prácticas de desarrollo es clave.'
        : 'alta competencia y salarios muy atractivos, donde la capacidad de arquitectura, liderazgo técnico y comunicación directa de valor marca la diferencia.'
  }`;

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
        name: `¿Cuál es el salario medio de un programador ${techInfo.label} ${levelInfo.label} ${locText}?`,
        acceptedAnswer: {
          '@type': 'Answer',
          text: `El salario medio de un programador ${techInfo.label} ${levelInfo.label} ${locText} es de aproximadamente ${formatEur(avg)} brutos anuales.`
        }
      },
      {
        '@type': 'Question',
        name: `¿Cuánto puede ganar como mínimo y máximo un perfil ${levelInfo.label} de ${techInfo.label} ${locText}?`,
        acceptedAnswer: {
          '@type': 'Answer',
          text: `El rango salarial estimado va desde un mínimo de ${formatEur(minVal)} hasta los ${formatEur(maxVal)} brutos al año.`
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

  const levelSidebarNav = (
    <>
      <div className="ledger-card p-6 space-y-3">
        <h3 className="font-mono text-[13px] font-medium text-[var(--text-muted)] m-0">
          Cambiar nivel de experiencia
        </h3>
        <div className="flex flex-col gap-2">
          {Object.entries(DISPLAY_LEVELS).map(([lKey, lVal]) => {
            const isActive = lKey === levelSlug;
            return (
              <Link
                key={lKey}
                href={`/salarios/${techSlug}/${citySlug}/${lKey}`}
                className={`min-h-[44px] px-4 py-2 rounded-[var(--r-md)] text-[14px] font-medium flex items-center transition-colors border ${
                  isActive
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

      <div className="ledger-card p-6 space-y-3">
        <h3 className="font-mono text-[13px] font-medium text-[var(--text-muted)] m-0">
          Otras localidades
        </h3>
        <div className="flex flex-wrap gap-2">
          {Object.entries(DISPLAY_CITIES).map(([cKey, cVal]) => {
            const isActive = cKey === citySlug;
            return (
              <Link
                key={cKey}
                href={`/salarios/${techSlug}/${cKey}/${levelSlug}`}
                className={`min-h-[36px] px-3 py-1 rounded-[var(--r-sm)] text-[13px] font-medium inline-flex items-center transition-colors border ${
                  isActive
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
    </>
  );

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
      <SalaryReportView
        breadcrumbItems={breadcrumbItems}
        eyebrow={`SALARIO ${levelInfo.label.toUpperCase()} · ${cityInfo.label.toUpperCase()}`}
        title={`Sueldo ${techInfo.label} ${levelInfo.label} ${locText}`}
        subtitle={`Retribución salarial específica para ${techInfo.label} ${levelInfo.label} ${locText}: rangos estimados, percentiles y vacantes activas.`}
        avg={avg}
        med={med}
        p25={p25Val}
        p75={p75Val}
        minVal={minVal}
        maxVal={maxVal}
        totalCount={totalCount}
        sampleNote={
          totalCount > 0
            ? `Calculado sobre ${totalCount} ofertas de nivel ${levelInfo.label.toLowerCase()} localizadas`
            : `Estimación basada en el factor ${levelInfo.label} y coste de vida local`
        }
        techLabel={techInfo.label}
        techSlug={techSlug}
        marketAnalysisTitle={`Qué define a un perfil ${techInfo.label} ${levelInfo.label}`}
        dynamicMarketText={`${levelInfo.desc} ${dynamicMarketText}`}
        secondaryMarketText={`El sueldo de un programador ${techInfo.label} ${levelInfo.label} ${locText} varía según la experiencia práctica en producción, comprensión del negocio y desempeño técnico.`}
        faqTitle={`Preguntas frecuentes sobre el sueldo ${techInfo.label} ${levelInfo.label}`}
        faqs={[
          {
            question: `¿Es ${formatEur(avg)} un salario competitivo para ${techInfo.label} ${levelInfo.label} ${locText}?`,
            answer: `Sí, se sitúa dentro del rango habitual del sector IT en España para profesionales con esta experiencia en ${cityInfo.label}.`,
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
