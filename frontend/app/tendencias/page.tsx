import pool from '@/lib/db';
import AdBanner from '@/components/AdBanner';
import Link from 'next/link';
import Breadcrumbs from '@/components/Breadcrumbs';
import { Metadata } from 'next';
import { BASE_URL, safeJsonLdString } from '@/lib/constants';
import { extractAnnualSalaryEur } from '@/lib/salary';
import { TECH_DETAILS } from '@/lib/salarios';
import TendenciasViewClient from './TendenciasViewClient';

export const revalidate = 3600; // Recalcular cada hora

export const metadata: Metadata = {
  title: 'Tendencias del Mercado Laboral IT en España [2026] | Salarios y Teletrabajo',
  description: 'Estadísticas del mercado de empleo tecnológico en España en tiempo real: tecnologías más demandadas, salarios promedio, tasa de teletrabajo y hubs de contratación.',
  alternates: {
    canonical: `${BASE_URL}/tendencias`,
  },
  openGraph: {
    title: 'Tendencias del Mercado Laboral IT en España [2026]',
    description: 'Estadísticas del mercado de empleo tecnológico en España en tiempo real: tecnologías más demandadas, salarios promedio, tasa de teletrabajo y hubs de contratación.',
    url: `${BASE_URL}/tendencias`,
    images: [
      {
        url: `${BASE_URL}/tendencias/opengraph-image`,
        width: 1200,
        height: 630,
        alt: 'Tendencias del Mercado Laboral IT en España',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Tendencias del Mercado Laboral IT en España [2026]',
    description: 'Estadísticas del mercado de empleo tecnológico en España en tiempo real.',
    images: [`${BASE_URL}/tendencias/opengraph-image`],
  }
};

async function getTrendsData() {
  const client = await pool.connect();
  try {
    const activeModerationFilter = `is_active = TRUE AND (moderation_status IS NULL OR moderation_status NOT IN ('pending_ai','flagged_ai','manual_rejected'))`;

    // 1. Total jobs count
    const totalSql = `SELECT COUNT(*) as count FROM jobs WHERE ${activeModerationFilter}`;
    const totalRes = await client.query(totalSql);
    const totalJobs = parseInt(totalRes.rows[0]?.count || '0', 10);

    // 2. Work mode counts (mutually exclusive CASE so remotePct + hybridPct + onsitePct === 100)
    const remoteRes = await client.query(`
      SELECT
        SUM(CASE WHEN work_mode = 'hybrid' OR (work_mode IS NULL AND (location LIKE '%híbrido%' OR location LIKE '%hybrid%' OR title LIKE '%híbrido%' OR title LIKE '%hybrid%' OR description_snippet LIKE '%híbrido%' OR description_snippet LIKE '%hybrid%')) THEN 1 ELSE 0 END) as hybrid,
        SUM(CASE WHEN NOT (work_mode = 'hybrid' OR (work_mode IS NULL AND (location LIKE '%híbrido%' OR location LIKE '%hybrid%' OR title LIKE '%híbrido%' OR title LIKE '%hybrid%' OR description_snippet LIKE '%híbrido%' OR description_snippet LIKE '%hybrid%'))) AND (work_mode = 'remote' OR location LIKE '%remoto%' OR location LIKE '%teletrabajo%' OR location LIKE '%remote%') THEN 1 ELSE 0 END) as remote
      FROM jobs
      WHERE ${activeModerationFilter}
    `);
    const hybridCount = parseInt(remoteRes.rows[0]?.hybrid || '0', 10);
    const remoteCount = parseInt(remoteRes.rows[0]?.remote || '0', 10);
    const onsiteCount = Math.max(0, totalJobs - remoteCount - hybridCount);

    const remotePct = totalJobs > 0 ? Math.round((remoteCount / totalJobs) * 100) : 0;
    const hybridPct = totalJobs > 0 ? Math.round((hybridCount / totalJobs) * 100) : 0;
    const onsitePct = totalJobs > 0 ? Math.max(0, 100 - remotePct - hybridPct) : 0;

    // 3. Top cities counts
    const citiesRes = await client.query(`
      SELECT 
        SUM(CASE WHEN location LIKE '%madrid%' THEN 1 ELSE 0 END) as madrid,
        SUM(CASE WHEN location LIKE '%barcelona%' THEN 1 ELSE 0 END) as barcelona,
        SUM(CASE WHEN location LIKE '%valencia%' THEN 1 ELSE 0 END) as valencia,
        SUM(CASE WHEN location LIKE '%sevilla%' THEN 1 ELSE 0 END) as sevilla,
        SUM(CASE WHEN location LIKE '%málaga%' OR location LIKE '%malaga%' THEN 1 ELSE 0 END) as malaga,
        SUM(CASE WHEN location LIKE '%bilbao%' THEN 1 ELSE 0 END) as bilbao,
        SUM(CASE WHEN location LIKE '%zaragoza%' THEN 1 ELSE 0 END) as zaragoza
      FROM jobs 
      WHERE ${activeModerationFilter}
    `);
    const citiesRaw = citiesRes.rows[0] || {};
    const citiesData = [
      { name: 'Madrid', count: parseInt(citiesRaw.madrid || '0', 10), slug: 'madrid' },
      { name: 'Barcelona', count: parseInt(citiesRaw.barcelona || '0', 10), slug: 'barcelona' },
      { name: 'Valencia', count: parseInt(citiesRaw.valencia || '0', 10), slug: 'valencia' },
      { name: 'Málaga', count: parseInt(citiesRaw.malaga || '0', 10), slug: 'malaga' },
      { name: 'Sevilla', count: parseInt(citiesRaw.sevilla || '0', 10), slug: 'sevilla' },
      { name: 'Bilbao', count: parseInt(citiesRaw.bilbao || '0', 10), slug: 'bilbao' },
      { name: 'Zaragoza', count: parseInt(citiesRaw.zaragoza || '0', 10), slug: 'zaragoza' }
    ].sort((a, b) => b.count - a.count);

    // 4. Technologies demand
    const techRes = await client.query(`
      SELECT 
        SUM(CASE WHEN title LIKE '%react%' OR description_snippet LIKE '%react%' THEN 1 ELSE 0 END) as react,
        SUM(CASE WHEN title LIKE '%angular%' OR description_snippet LIKE '%angular%' THEN 1 ELSE 0 END) as angular,
        SUM(CASE WHEN title LIKE '%vue%' OR description_snippet LIKE '%vue%' THEN 1 ELSE 0 END) as vue,
        SUM(CASE WHEN title LIKE '%node%' OR description_snippet LIKE '%node%' THEN 1 ELSE 0 END) as node,
        SUM(CASE WHEN title LIKE '%python%' OR description_snippet LIKE '%python%' THEN 1 ELSE 0 END) as python,
        SUM(CASE WHEN title REGEXP '\\\\bjava\\\\b' OR description_snippet REGEXP '\\\\bjava\\\\b' THEN 1 ELSE 0 END) as java,
        SUM(CASE WHEN title LIKE '%php%' OR description_snippet LIKE '%php%' THEN 1 ELSE 0 END) as php,
        SUM(CASE WHEN title LIKE '%c#%' OR title LIKE '%csharp%' OR description_snippet LIKE '%c#%' OR description_snippet LIKE '%csharp%' THEN 1 ELSE 0 END) as csharp,
        SUM(CASE WHEN title REGEXP '\\\\b(go|golang)\\\\b' OR description_snippet REGEXP '\\\\b(go|golang)\\\\b' THEN 1 ELSE 0 END) as go,
        SUM(CASE WHEN title LIKE '%rust%' OR description_snippet LIKE '%rust%' THEN 1 ELSE 0 END) as rust,
        SUM(CASE WHEN title LIKE '%typescript%' OR description_snippet LIKE '%typescript%' THEN 1 ELSE 0 END) as typescript,
        SUM(CASE WHEN title LIKE '%javascript%' OR description_snippet LIKE '%javascript%' THEN 1 ELSE 0 END) as javascript,
        SUM(CASE WHEN title LIKE '%aws%' OR description_snippet LIKE '%aws%' THEN 1 ELSE 0 END) as aws,
        SUM(CASE WHEN title LIKE '%docker%' OR description_snippet LIKE '%docker%' THEN 1 ELSE 0 END) as docker,
        SUM(CASE WHEN title LIKE '%kubernetes%' OR description_snippet LIKE '%kubernetes%' THEN 1 ELSE 0 END) as kubernetes,
        SUM(CASE WHEN title LIKE '%flutter%' OR description_snippet LIKE '%flutter%' THEN 1 ELSE 0 END) as flutter,
        SUM(CASE WHEN title LIKE '%kotlin%' OR description_snippet LIKE '%kotlin%' THEN 1 ELSE 0 END) as kotlin,
        SUM(CASE WHEN title LIKE '%swift%' OR description_snippet LIKE '%swift%' THEN 1 ELSE 0 END) as swift
      FROM jobs 
      WHERE ${activeModerationFilter}
    `);
    const techRaw = techRes.rows[0] || {};
    const techData = [
      { name: 'React', count: parseInt(techRaw.react || '0', 10), slug: 'react' },
      { name: 'Angular', count: parseInt(techRaw.angular || '0', 10), slug: 'angular' },
      { name: 'Vue', count: parseInt(techRaw.vue || '0', 10), slug: 'vue' },
      { name: 'Node.js', count: parseInt(techRaw.node || '0', 10), slug: 'node' },
      { name: 'Python', count: parseInt(techRaw.python || '0', 10), slug: 'python' },
      { name: 'Java', count: parseInt(techRaw.java || '0', 10), slug: 'java' },
      { name: 'PHP', count: parseInt(techRaw.php || '0', 10), slug: 'php' },
      { name: 'C# / .NET', count: parseInt(techRaw.csharp || '0', 10), slug: 'csharp' },
      { name: 'Go', count: parseInt(techRaw.go || '0', 10), slug: 'go' },
      { name: 'Rust', count: parseInt(techRaw.rust || '0', 10), slug: 'rust' },
      { name: 'TypeScript', count: parseInt(techRaw.typescript || '0', 10), slug: 'typescript' },
      { name: 'JavaScript', count: parseInt(techRaw.javascript || '0', 10), slug: 'javascript' },
      { name: 'AWS', count: parseInt(techRaw.aws || '0', 10), slug: 'aws' },
      { name: 'Docker', count: parseInt(techRaw.docker || '0', 10), slug: 'docker' },
      { name: 'Kubernetes', count: parseInt(techRaw.kubernetes || '0', 10), slug: 'kubernetes' },
      { name: 'Flutter', count: parseInt(techRaw.flutter || '0', 10), slug: 'flutter' },
      { name: 'Kotlin', count: parseInt(techRaw.kotlin || '0', 10), slug: 'kotlin' },
      { name: 'Swift', count: parseInt(techRaw.swift || '0', 10), slug: 'swift' }
    ].sort((a, b) => b.count - a.count).slice(0, 10);

    // 5. Calculate average salaries for tech
    const salaryJobsRes = await client.query(`
        SELECT salary, salary_min, salary_max, salary_currency, title 
        FROM jobs 
        WHERE ${activeModerationFilter}
          AND ((salary_min IS NOT NULL AND salary_min > 0) OR (salary IS NOT NULL AND salary != 'Consultar' AND salary != ''))
        ORDER BY id DESC
        LIMIT 1500
      `);
    const salaryJobs = salaryJobsRes.rows;

    const techSalaries: Record<string, number[]> = {
      'React': [], 'Angular': [], 'Vue': [], 'Node.js': [], 'Python': [],
      'Java': [], 'PHP': [], 'C# / .NET': [], 'Go': [], 'Rust': [],
      'TypeScript': [], 'JavaScript': [], 'AWS': [], 'Docker': [], 'Kubernetes': [],
      'Flutter': [], 'Kotlin': [], 'Swift': []
    };

    for (const job of salaryJobs) {
      const eur = extractAnnualSalaryEur(job, { minEur: 15000, maxEur: 180000 });
      if (eur !== null) {
        const titleLower = (job.title || '').toLowerCase();

        if (titleLower.includes('react')) techSalaries['React'].push(eur);
        if (titleLower.includes('angular')) techSalaries['Angular'].push(eur);
        if (titleLower.includes('vue')) techSalaries['Vue'].push(eur);
        if (titleLower.includes('node')) techSalaries['Node.js'].push(eur);
        if (titleLower.includes('python')) techSalaries['Python'].push(eur);
        if (/\bjava\b/.test(titleLower)) techSalaries['Java'].push(eur);
        if (titleLower.includes('php')) techSalaries['PHP'].push(eur);
        if (titleLower.includes('c#') || titleLower.includes('csharp') || titleLower.includes('.net')) techSalaries['C# / .NET'].push(eur);
        if (/\b(go|golang)\b/.test(titleLower)) techSalaries['Go'].push(eur);
        if (titleLower.includes('rust')) techSalaries['Rust'].push(eur);
        if (titleLower.includes('typescript')) techSalaries['TypeScript'].push(eur);
        if (titleLower.includes('javascript')) techSalaries['JavaScript'].push(eur);
        if (titleLower.includes('aws')) techSalaries['AWS'].push(eur);
        if (titleLower.includes('docker')) techSalaries['Docker'].push(eur);
        if (titleLower.includes('kubernetes') || titleLower.includes('k8s')) techSalaries['Kubernetes'].push(eur);
        if (titleLower.includes('flutter')) techSalaries['Flutter'].push(eur);
        if (titleLower.includes('kotlin')) techSalaries['Kotlin'].push(eur);
        if (titleLower.includes('swift')) techSalaries['Swift'].push(eur);
      }
    }

    const avgSalaries = Object.entries(techSalaries)
      .map(([name, list]) => {
        const avg = list.length >= 3
          ? Math.round(list.reduce((sum, val) => sum + val, 0) / list.length)
          : null;
        return { name, avg };
      })
      .filter(item => item.avg !== null)
      .sort((a, b) => b.avg! - a.avg!) as { name: string; avg: number }[];

    // 6. Weekly & Monthly activity + deltas + market snapshots + seo_category_metrics
    const weeklySql = `SELECT COUNT(*) as count FROM jobs WHERE ${activeModerationFilter} AND created_at > NOW() - INTERVAL 7 DAY`;
    const prevWeeklySql = `SELECT COUNT(*) as count FROM jobs WHERE ${activeModerationFilter} AND created_at <= NOW() - INTERVAL 7 DAY AND created_at > NOW() - INTERVAL 14 DAY`;
    const monthlySql = `SELECT COUNT(*) as count FROM jobs WHERE ${activeModerationFilter} AND created_at > NOW() - INTERVAL 30 DAY`;
    const prevMonthlySql = `SELECT COUNT(*) as count FROM jobs WHERE ${activeModerationFilter} AND created_at <= NOW() - INTERVAL 30 DAY AND created_at > NOW() - INTERVAL 60 DAY`;
    const [weeklyJobsRes, prevWeeklyJobsRes, monthlyJobsRes, prevMonthlyJobsRes] = await Promise.all([
      client.query(weeklySql),
      client.query(prevWeeklySql),
      client.query(monthlySql),
      client.query(prevMonthlySql),
    ]);

    const weeklyCount = parseInt(weeklyJobsRes.rows[0]?.count || '0', 10);
    const prevWeeklyCount = parseInt(prevWeeklyJobsRes.rows[0]?.count || '0', 10);
    const weeklyDeltaPct =
      prevWeeklyCount > 0 ? Math.round(((weeklyCount - prevWeeklyCount) / prevWeeklyCount) * 100) : null;

    const monthlyCount = parseInt(monthlyJobsRes.rows[0]?.count || '0', 10);
    const prevMonthlyCount = parseInt(prevMonthlyJobsRes.rows[0]?.count || '0', 10);
    const monthlyDeltaPct =
      prevMonthlyCount > 0 ? Math.round(((monthlyCount - prevMonthlyCount) / prevMonthlyCount) * 100) : null;

    const weeklyTechRes = await client.query(`
      SELECT 
        SUM(CASE WHEN title LIKE '%react%' OR description_snippet LIKE '%react%' THEN 1 ELSE 0 END) as react,
        SUM(CASE WHEN title REGEXP '\\\\bjava\\\\b' OR description_snippet REGEXP '\\\\bjava\\\\b' THEN 1 ELSE 0 END) as java,
        SUM(CASE WHEN title LIKE '%python%' OR description_snippet LIKE '%python%' THEN 1 ELSE 0 END) as python,
        SUM(CASE WHEN title LIKE '%typescript%' OR description_snippet LIKE '%typescript%' THEN 1 ELSE 0 END) as typescript,
        SUM(CASE WHEN title LIKE '%node%' OR description_snippet LIKE '%node%' THEN 1 ELSE 0 END) as node
      FROM jobs 
      WHERE ${activeModerationFilter} AND created_at > NOW() - INTERVAL 7 DAY
    `);
    const wTechRaw = weeklyTechRes.rows[0] || {};
    const weeklyTech = [
      { name: 'React', slug: 'react', count: parseInt(wTechRaw.react || '0', 10) },
      { name: 'Java', slug: 'java', count: parseInt(wTechRaw.java || '0', 10) },
      { name: 'Python', slug: 'python', count: parseInt(wTechRaw.python || '0', 10) },
      { name: 'TypeScript', slug: 'typescript', count: parseInt(wTechRaw.typescript || '0', 10) },
      { name: 'Node.js', slug: 'node', count: parseInt(wTechRaw.node || '0', 10) }
    ].filter((item) => item.count > 0).sort((a, b) => b.count - a.count).slice(0, 4);

    const weeklyCitiesRes = await client.query(`
      SELECT 
        SUM(CASE WHEN location LIKE '%madrid%' THEN 1 ELSE 0 END) as madrid,
        SUM(CASE WHEN location LIKE '%barcelona%' THEN 1 ELSE 0 END) as barcelona,
        SUM(CASE WHEN location LIKE '%valencia%' THEN 1 ELSE 0 END) as valencia,
        SUM(CASE WHEN work_mode = 'remote' OR location LIKE '%remoto%' THEN 1 ELSE 0 END) as remoto
      FROM jobs 
      WHERE ${activeModerationFilter} AND created_at > NOW() - INTERVAL 7 DAY
    `);
    const wCitiesRaw = weeklyCitiesRes.rows[0] || {};
    const weeklyCities = [
      { name: 'Madrid', slug: 'madrid', count: parseInt(wCitiesRaw.madrid || '0', 10) },
      { name: 'Barcelona', slug: 'barcelona', count: parseInt(wCitiesRaw.barcelona || '0', 10) },
      { name: 'Remoto', slug: 'remoto', count: parseInt(wCitiesRaw.remoto || '0', 10) },
      { name: 'Valencia', slug: 'valencia', count: parseInt(wCitiesRaw.valencia || '0', 10) }
    ].filter((item) => item.count > 0).sort((a, b) => b.count - a.count).slice(0, 4);

    // Enriquecer con seo_category_metrics y snapshots históricos si están poblados
    const seoSalMap = new Map<string, number>();
    try {
      const seoRes = await client.query(
        `SELECT slug, tech_slug, salary_median, salary_avg
         FROM seo_category_metrics
         WHERE route_type IN ('jobs_sector', 'salary') AND (salary_median IS NOT NULL OR salary_avg IS NOT NULL)`
      );
      for (const row of seoRes.rows || []) {
        const key = String(row.tech_slug || row.slug || '').toLowerCase();
        const val = Number(row.salary_median || row.salary_avg || 0);
        if (key && val > 0 && !seoSalMap.has(key)) {
          seoSalMap.set(key, Math.round(val));
        }
      }
    } catch {}

    let historicalSnapshots: { snapshot_date: string; total_jobs: number; remote_pct: number; avg_salary: number | null }[] = [];
    try {
      const snapRes = await client.query(
        `SELECT DATE_FORMAT(snapshot_date, '%Y-%m-%d') AS snapshot_date,
                SUM(active_count) AS total_jobs,
                ROUND(AVG(remote_pct)) AS remote_pct,
                ROUND(AVG(salary_median)) AS avg_salary
         FROM market_trends_snapshots
         GROUP BY snapshot_date
         ORDER BY snapshot_date DESC
         LIMIT 4`
      );
      historicalSnapshots = (snapRes.rows || []).map((r: any) => ({
        snapshot_date: String(r.snapshot_date || ''),
        total_jobs: Number(r.total_jobs || 0),
        remote_pct: Number(r.remote_pct || 0),
        avg_salary: r.avg_salary ? Number(r.avg_salary) : null,
      }));
    } catch {}

    const salaryByName = new Map<string, number>(avgSalaries.map((s) => [s.name, s.avg]));
    const salaryVsVolume = techData.map((t) => ({
      name: t.name,
      slug: t.slug,
      count: t.count,
      avgSalary: seoSalMap.get(t.slug) || salaryByName.get(t.name) || null,
    }));

    return {
      totalJobs,
      remotePct,
      hybridPct,
      onsitePct,
      citiesData,
      techData,
      avgSalaries,
      weeklyJobs: {
        count: weeklyCount,
        deltaPct: weeklyDeltaPct,
        tech: weeklyTech,
        cities: weeklyCities
      },
      monthlyJobs: {
        count: monthlyCount,
        deltaPct: monthlyDeltaPct,
      },
      salaryVsVolume,
      historicalSnapshots,
    };

  } catch (error) {
    console.error("Error in getTrendsData:", error);
    return {
      totalJobs: 0,
      remotePct: 0,
      hybridPct: 0,
      onsitePct: 0,
      citiesData: [],
      techData: [],
      avgSalaries: [],
      weeklyJobs: {
        count: 0,
        deltaPct: null as number | null,
        tech: [] as { name: string; slug: string; count: number }[],
        cities: [] as { name: string; slug: string; count: number }[]
      },
      monthlyJobs: {
        count: 0,
        deltaPct: null as number | null,
      },
      salaryVsVolume: [] as { name: string; slug: string; count: number; avgSalary: number | null }[],
      historicalSnapshots: [] as { snapshot_date: string; total_jobs: number; remote_pct: number; avg_salary: number | null }[],
    };
  } finally {
    client.release();
  }
}

export default async function TrendsPage() {
  const {
    totalJobs,
    remotePct,
    hybridPct,
    onsitePct,
    citiesData,
    techData,
    avgSalaries,
    weeklyJobs,
    monthlyJobs,
    salaryVsVolume,
    historicalSnapshots,
  } = await getTrendsData();

  // Encontrar el valor máximo para calcular proporciones visuales de barras
  const maxTechCount = techData.length > 0 ? techData[0].count : 1;
  const maxCityCount = citiesData.length > 0 ? citiesData[0].count : 1;
  const maxSalary = avgSalaries.length > 0 ? avgSalaries[0].avg : 1;

  // Esquema Dataset de datos del mercado laboral IT
  const datasetSchema = {
    '@context': 'https://schema.org',
    '@type': 'Dataset',
    'name': 'Estadísticas del Mercado Laboral IT en España 2026',
    'description': `Análisis cuantitativo de ${totalJobs} ofertas de empleo activas en España. Tasa de teletrabajo del ${remotePct}%, salarios por tecnología y concentración geográfica.`,
    'url': `${BASE_URL}/tendencias`,
    'license': 'https://creativecommons.org/licenses/by/4.0/',
    'isAccessibleForFree': true,
    'keywords': ['empleo it españa', 'salarios desarrolladores', 'teletrabajo programacion', 'demanda laboral tech'],
    'creator': {
      '@type': 'Organization',
      'name': 'Portal Trabajo IT',
      'url': BASE_URL
    },
    'temporalCoverage': '2026',
    'spatialCoverage': 'ES'
  };

  // Esquema de FAQ para SEO
  const faqSchema = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    'mainEntity': [
      {
        '@type': 'Question',
        'name': '¿Cuáles son las tecnologías más demandadas en el sector IT en España?',
        'acceptedAnswer': {
          '@type': 'Answer',
          'text': `Actualmente, las tecnologías con mayor volumen de ofertas activas en España son ${techData.slice(0, 3).map(t => t.name).join(', ')}. React y Java siguen liderando el mercado corporativo y de startups.`
        }
      },
      {
        '@type': 'Question',
        'name': '¿Cuál es el porcentaje de teletrabajo en ofertas de empleo tecnológico en España?',
        'acceptedAnswer': {
          '@type': 'Answer',
          'text': `Aproximadamente el ${remotePct}% de las vacantes analizadas ofrecen modalidad 100% remota (teletrabajo), mientras que un ${hybridPct}% de las ofertas proponen un modelo de trabajo híbrido (semi-presencial).`
        }
      },
      {
        '@type': 'Question',
        'name': '¿Cuáles son los lenguajes de programación mejor pagados en España?',
        'acceptedAnswer': {
          '@type': 'Answer',
          'text': `Los lenguajes con mayor remuneración media para perfiles experimentados en España en este momento son ${avgSalaries.slice(0, 3).map(s => `${s.name} (media de ${s.avg.toLocaleString('es-ES')}€)`).join(', ')}.`
        }
      }
    ]
  };

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] pb-16">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(datasetSchema) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(faqSchema) }}
      />

      {/* Cabecera Operativa */}
      <header className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] pt-[calc(var(--nav)+24px)] pb-8">
        <div className="wrap space-y-4">
          <Breadcrumbs items={[
            { label: 'Inicio', href: '/' },
            { label: 'Tendencias' }
          ]} />
          <div className="max-w-3xl space-y-2">
            <span className="font-mono text-[13px] font-medium text-[var(--accent-primary)] block">
              ANÁLISIS DE MERCADO EN VIVO · ESPAÑA 2026
            </span>
            <h1 className="text-[length:var(--t-h2)] font-medium leading-[1.08] tracking-[var(--display-tracking)] text-[var(--text-primary)] m-0">
              Tendencias del mercado laboral IT en España
            </h1>
            <p className="text-[16px] text-[var(--text-secondary)] leading-relaxed m-0">
              Estadísticas en tiempo real calculadas sobre{' '}
              <strong className="font-mono tabular-nums font-medium text-[var(--text-primary)]">
                {totalJobs.toLocaleString('es-ES')} ofertas activas
              </strong>
              : demanda por stack, salarios y modalidad de teletrabajo.
            </p>
          </div>
        </div>
      </header>

      <div className="wrap py-8 space-y-8">
        <AdBanner variant="inline" />

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Columna principal */}
          <div className="lg:col-span-8 space-y-6">
            <TendenciasViewClient
              periods={{
                '7d': {
                  label: 'Nuevos puestos indexados en los últimos 7 días.',
                  totalJobs: weeklyJobs.count,
                  deltaPct: weeklyJobs.deltaPct,
                  topTechs: weeklyJobs.tech,
                  topCities: weeklyJobs.cities,
                },
                '30d': {
                  label: 'Vacantes publicadas durante los últimos 30 días.',
                  totalJobs: monthlyJobs.count,
                  deltaPct: monthlyJobs.deltaPct,
                  topTechs: techData.slice(0, 4),
                  topCities: citiesData.slice(0, 4),
                },
                all: {
                  label: 'Stock completo de vacantes activas verificadas hoy.',
                  totalJobs,
                  deltaPct: null,
                  topTechs: techData.slice(0, 4),
                  topCities: citiesData.slice(0, 4),
                },
              }}
              salaryVsVolume={salaryVsVolume}
              historicalSnapshots={historicalSnapshots}
            />

            {/* Top 10 Tecnologías */}
            <section className="ledger-card p-6 md:p-8 space-y-5">
              <div>
                <h2 className="text-[20px] font-medium tracking-[-0.02em] text-[var(--text-primary)] m-0">
                  Top 10 tecnologías más demandadas
                </h2>
                <p className="text-[14px] text-[var(--text-secondary)] mt-1 mb-0">
                  Porcentaje de ofertas activas que solicitan explícitamente cada tecnología.
                </p>
              </div>

              <div className="space-y-4">
                {techData.map((tech, idx) => {
                  const pct = Math.round((tech.count / totalJobs) * 100);
                  const barWidth = Math.max(8, Math.round((tech.count / maxTechCount) * 100));
                  return (
                    <div key={tech.name} className="space-y-1.5">
                      <div className="flex justify-between items-center text-[14px]">
                        <Link href={`/trabajos/${tech.slug}`} className="font-medium text-[var(--text-primary)] hover:text-[var(--accent-primary)] transition-colors">
                          <span className="font-mono text-[var(--text-muted)] mr-1.5">{idx + 1}.</span>
                          {tech.name}
                        </Link>
                        <span className="font-mono tabular-nums text-[13px] text-[var(--text-secondary)]">
                          {tech.count.toLocaleString('es-ES')} vacantes ({pct}%)
                        </span>
                      </div>
                      <div className="w-full bg-[var(--bg-subtle)] h-2 rounded-[var(--r-sm)] overflow-hidden">
                        <div className="bg-[var(--accent-primary)] h-full" style={{ width: `${barWidth}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Modalidad de trabajo */}
            <section className="ledger-card p-6 md:p-8 space-y-5">
              <div>
                <h2 className="text-[20px] font-medium tracking-[-0.02em] text-[var(--text-primary)] m-0">
                  Distribución por modalidad de trabajo
                </h2>
                <p className="text-[14px] text-[var(--text-secondary)] mt-1 mb-0">
                  Flexibilidad geográfica en las vacantes del sector tecnológico en España.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="bg-[var(--status-emerald-tint)] p-5 rounded-[var(--r-md)] border border-[var(--status-emerald)]/25 flex flex-col justify-between">
                  <div>
                    <h3 className="font-medium text-[var(--status-emerald)] text-[15px] mb-1 mt-0">100% Teletrabajo</h3>
                    <p className="text-[13px] text-[var(--text-secondary)] m-0">Remoto sin presencialidad</p>
                  </div>
                  <p className="font-mono tabular-nums text-[28px] font-medium text-[var(--status-emerald)] mt-4 mb-0">{remotePct}%</p>
                </div>

                <div className="bg-[var(--accent-tint)] p-5 rounded-[var(--r-md)] border border-[var(--border-accent)] flex flex-col justify-between">
                  <div>
                    <h3 className="font-medium text-[var(--accent-primary)] text-[15px] mb-1 mt-0">Modelo híbrido</h3>
                    <p className="text-[13px] text-[var(--text-secondary)] m-0">Combinación remoto y oficina</p>
                  </div>
                  <p className="font-mono tabular-nums text-[28px] font-medium text-[var(--accent-primary)] mt-4 mb-0">{hybridPct}%</p>
                </div>

                <div className="bg-[var(--bg-canvas)] p-5 rounded-[var(--r-md)] border border-[var(--border-subtle)] flex flex-col justify-between">
                  <div>
                    <h3 className="font-medium text-[var(--text-primary)] text-[15px] mb-1 mt-0">100% Presencial</h3>
                    <p className="text-[13px] text-[var(--text-secondary)] m-0">Asistencia en oficina</p>
                  </div>
                  <p className="font-mono tabular-nums text-[28px] font-medium text-[var(--text-primary)] mt-4 mb-0">{onsitePct}%</p>
                </div>
              </div>
            </section>

            {/* Salario medio por tecnología */}
            <section className="ledger-card p-6 md:p-8 space-y-5">
              <div>
                <h2 className="text-[20px] font-medium tracking-[-0.02em] text-[var(--text-primary)] m-0">
                  Salarios medios estimados por tecnología
                </h2>
                <p className="text-[14px] text-[var(--text-secondary)] mt-1 mb-0">
                  Calculado a partir de vacantes activas que publican banda salarial.
                </p>
              </div>

              <div className="space-y-4">
                {avgSalaries.slice(0, 8).map((salary, idx) => {
                  const barWidth = Math.max(15, Math.round((salary.avg / maxSalary) * 100));
                  const slugOverride: Record<string, string> = {
                    'Node.js': 'node',
                    'C# / .NET': 'csharp',
                  };
                  const candidateSlug = slugOverride[salary.name] || salary.name.toLowerCase().replace(/[^a-z0-9]+/g, '');
                  const targetHref = TECH_DETAILS[candidateSlug]
                    ? `/salarios/${candidateSlug}`
                    : `/trabajos/${salary.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
                  return (
                    <div key={salary.name} className="space-y-1.5">
                      <div className="flex justify-between items-center text-[14px]">
                        <Link href={targetHref} className="font-medium text-[var(--text-primary)] hover:text-[var(--accent-primary)] transition-colors">
                          <span className="font-mono text-[var(--text-muted)] mr-1.5">{idx + 1}.</span>
                          {salary.name}
                        </Link>
                        <span className="font-mono tabular-nums text-[var(--status-emerald)] font-medium">
                          {salary.avg.toLocaleString('es-ES')} € / año
                        </span>
                      </div>
                      <div className="w-full bg-[var(--bg-subtle)] h-2 rounded-[var(--r-sm)] overflow-hidden">
                        <div className="bg-[var(--status-emerald)] h-full" style={{ width: `${barWidth}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>

          {/* Sidebar */}
          <aside className="lg:col-span-4 space-y-5 lg:sticky lg:top-[88px]">
            <div className="ledger-card p-6 space-y-4">
              <h3 className="text-[17px] font-medium text-[var(--text-primary)] m-0">
                Ciudades con más ofertas
              </h3>

              <div className="space-y-3.5">
                {citiesData.map((city) => {
                  const barWidth = Math.max(5, Math.round((city.count / maxCityCount) * 100));
                  return (
                    <div key={city.name} className="space-y-1">
                      <div className="flex justify-between items-center text-[14px]">
                        <Link href={`/trabajo-${city.slug}`} className="font-medium text-[var(--text-primary)] hover:text-[var(--accent-primary)] transition-colors">
                          {city.name}
                        </Link>
                        <span className="font-mono tabular-nums text-[13px] text-[var(--text-secondary)]">
                          {city.count.toLocaleString('es-ES')} vacantes
                        </span>
                      </div>
                      <div className="w-full bg-[var(--bg-subtle)] h-1.5 rounded-[var(--r-sm)] overflow-hidden">
                        <div className="bg-[var(--accent-primary)] h-full" style={{ width: `${barWidth}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <AdBanner variant="sidebar" />
          </aside>
        </div>

        {/* Banda inversa de cierre editorial */}
        <section className="bg-[var(--bg-inverse)] text-[var(--p-inv-ink)] p-8 rounded-[var(--r-lg)] border border-[var(--border-strong)] space-y-5">
          <h2 className="text-[24px] font-medium tracking-[-0.025em] text-[var(--p-inv-ink)] m-0">
            Análisis del mercado IT en España
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8 text-[15px] leading-relaxed text-[var(--p-inv-muted)]">
            <div className="space-y-3">
              <h3 className="font-medium text-[var(--p-inv-ink)] text-[17px] m-0">¿Hacia dónde va el empleo tecnológico en España?</h3>
              <p className="m-0">
                El ecosistema tecnológico en España mantiene un crecimiento sostenido impulsado por la digitalización empresarial y la consolidación de hubs en Madrid, Barcelona y Málaga.
              </p>
              <p className="m-0">
                La adopción de arquitecturas Cloud Native ha impulsado la cotización de perfiles DevOps con certificaciones AWS y Kubernetes en la franja superior de bandas salariales.
              </p>
            </div>
            <div className="space-y-3">
              <h3 className="font-medium text-[var(--p-inv-ink)] text-[17px] m-0">La estabilización de la flexibilidad</h3>
              <p className="m-0">
                El teletrabajo se ha consolidado como un requisito clave para perfiles con alta demanda técnica como Senior Developers y Cloud Architects.
              </p>
              <p className="m-0">
                Las compañías con modelos 100% presenciales compiten ofreciendo bandas retributivas superiores a la media local para atraer talento experimentado.
              </p>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
