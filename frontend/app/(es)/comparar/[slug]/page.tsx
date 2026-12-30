import { cache } from 'react';
import pool from '@/lib/db';
import AdBanner from '@/components/AdBanner';
import Breadcrumbs from '@/components/Breadcrumbs';
import Link from 'next/link';
import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { BASE_URL, safeJsonLdString } from '@/lib/constants';
import { COMPARE_LABELS as labelMap, COMPARE_CITY_KEYS as CITY_KEYS, ALL_COMPARE_SLUGS } from '@/lib/comparar';
import { KNOWN_SECTOR_SLUGS } from '@/lib/sectorParser';
import { computeSalaryStatsSummary } from '@/lib/salary';
import { execLocalRedisCommands } from '@/lib/rate-limit';
import { getTechSalaryTitleFilter, SPAIN_NATIONAL_SALARY_FILTER, TECH_DETAILS } from '@/lib/salarios';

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
  const [s1, s2] = await Promise.all([getTechStats(parts[0]), getTechStats(parts[1])]);
  const year = new Date().getFullYear();

  const ogImageUrl = `${BASE_URL}/comparar/${slug}/opengraph-image`;
  const isCityPair = CITY_KEYS.has(parts[0]) && CITY_KEYS.has(parts[1]);
  const salBit = s1.averageSalary && s2.averageSalary
    ? `${Math.round(s1.averageSalary / 1000)}k vs ${Math.round(s2.averageSalary / 1000)}k€`
    : 'Salarios y Empleo';
  const title = isCityPair
    ? `${tech1} vs ${tech2} [${year}]: ${salBit}`
    : `${tech1} vs ${tech2} (${year}): ¿Cuál es mejor? | ${salBit}`;
  const description = s1.averageSalary && s2.averageSalary
    ? `¿${tech1} o ${tech2}? Datos reales en España (${year}): ${tech1} (${s1.averageSalary.toLocaleString('es-ES')}€, ${s1.count} vacantes, ${s1.remotePct}% remoto) vs ${tech2} (${s2.averageSalary.toLocaleString('es-ES')}€, ${s2.count} vacantes, ${s2.remotePct}% remoto).`
    : `¿${tech1} o ${tech2}? Comparativa real en España (${year}): diferencias en ${s1.count} vs ${s2.count} vacantes activas, teletrabajo (${s1.remotePct}% vs ${s2.remotePct}%) y salidas laborales.`;

  return {
    title: { absolute: title.length <= 46 ? `${title} | Portal Trabajo IT` : title },
    description,
    robots: {
      index: false,
      follow: true,
    },
    alternates: {
      canonical: `${BASE_URL}/comparar/${slug}`,
    },
    openGraph: {
      title,
      description,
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
      title,
      description,
      images: [ogImageUrl],
    }
  };
}

function buildCompareEntityFilter(techKey: string, techName: string, isCity: boolean): { clause: string; params: string[] } {
  if (isCity) {
    if (techKey === 'remoto') {
      return {
        clause: `(work_mode = 'remote' OR location ILIKE $1 OR location ILIKE $2 OR location ILIKE $3)`,
        params: ['%remoto%', '%remote%', '%teletrabajo%'],
      };
    }
    return {
      clause: `(location ILIKE $1 OR title ILIKE $2)`,
      params: [`%${techName}%`, `%${techName}%`],
    };
  }
  if (techKey === 'csharp' || techKey === 'net') {
    const f = getTechSalaryTitleFilter('csharp', 'C#', 1);
    return { clause: `(${f.clause} OR description_snippet ILIKE $2)`, params: f.params };
  }
  if (techKey === 'go' || techKey === 'java' || techKey === 'rust' || techKey === 'node' || techKey === 'nodejs') {
    const f = getTechSalaryTitleFilter(techKey, techName, 1);
    return { clause: f.clause, params: f.params };
  }
  return {
    clause: `(title ILIKE $1 OR description_snippet ILIKE $1)`,
    params: [`%${techName}%`],
  };
}

const getTechStats = cache(async (techKey: string) => {
  const cleanKey = techKey.toLowerCase().trim();
  const techName = labelMap[cleanKey] || cleanKey;
  const isCity = CITY_KEYS.has(cleanKey);

  const redisUrl = process.env.REDIS_URL;
  const cacheKey = `compare:entity:v2:${cleanKey}`;
  if (redisUrl) {
    try {
      const [cachedRaw] = await execLocalRedisCommands(redisUrl, [['GET', cacheKey]]);
      if (typeof cachedRaw === 'string' && cachedRaw) {
        return JSON.parse(cachedRaw);
      }
    } catch {}
  }

  const client = await pool.connect();
  try {
    const modFilter = `(moderation_status IS NULL OR moderation_status NOT IN ('pending_ai','flagged_ai','manual_rejected'))`;
    const { clause: filterCondition, params: filterParams } = buildCompareEntityFilter(cleanKey, techName, isCity);

    // 1. M05-019: Consultar seo_category_metrics primero si está fresco (<6h) para evitar full-scans
    let preMetrics: {
      activeCount: number;
      remotePct: number;
      avg: number | null;
      median: number | null;
      p25: number | null;
      p75: number | null;
      companies: string[];
    } | null = null;
    try {
      const scopeCond = isCity
        ? `LOWER(city_slug) = $1 AND tech_slug IS NULL AND seniority_slug IS NULL`
        : `(LOWER(tech_slug) = $1 OR LOWER(slug) = $1) AND city_slug IS NULL AND seniority_slug IS NULL`;
      const mRes = await client.query(
        `SELECT active_count, remote_pct, salary_sample_count, salary_avg, salary_median, salary_p25, salary_p75, top_companies_json
         FROM seo_category_metrics
         WHERE ${scopeCond}
           AND updated_at >= DATE_SUB(NOW(), INTERVAL 6 HOUR)
         ORDER BY active_count DESC
         LIMIT 1`,
        [cleanKey]
      );
      const m = mRes.rows?.[0];
      if (m && Number(m.active_count || 0) > 0) {
        let topCos: string[] = [];
        try {
          const parsed = typeof m.top_companies_json === 'string' ? JSON.parse(m.top_companies_json) : m.top_companies_json;
          if (Array.isArray(parsed)) topCos = parsed.map(String).slice(0, 4);
        } catch {}
        preMetrics = {
          activeCount: Number(m.active_count || 0),
          remotePct: Number(m.remote_pct || 0),
          avg: m.salary_avg !== null ? Number(m.salary_avg) : null,
          median: m.salary_median !== null ? Number(m.salary_median) : null,
          p25: m.salary_p25 !== null ? Number(m.salary_p25) : null,
          p75: m.salary_p75 !== null ? Number(m.salary_p75) : null,
          companies: topCos,
        };
      }
    } catch {}

    let count = preMetrics?.activeCount ?? 0;
    let remotePct = preMetrics?.remotePct ?? 0;
    let averageSalary = preMetrics?.avg ?? null;
    let medianSalary = preMetrics?.median ?? null;
    let p25Salary = preMetrics?.p25 ?? null;
    let p75Salary = preMetrics?.p75 ?? null;
    let companies = preMetrics?.companies ?? [];

    if (!preMetrics) {
      // Una sola consulta agregada de volumen + remoto (en lugar de 2 separadas)
      const aggRes = await client.query(
        `SELECT COUNT(*) AS count,
                SUM(CASE WHEN work_mode = 'remote' OR ((work_mode IS NULL OR work_mode != 'hybrid') AND (location ILIKE '%remoto%' OR location ILIKE '%teletrabajo%' OR location ILIKE '%remote%')) THEN 1 ELSE 0 END) AS remote_cnt
         FROM jobs
         WHERE is_active = TRUE AND ${modFilter} AND ${filterCondition}`,
        filterParams
      );
      count = parseInt(aggRes.rows[0]?.count || '0', 10);
      const remoteCount = parseInt(aggRes.rows[0]?.remote_cnt || '0', 10);
      remotePct = count > 0 ? Math.round((remoteCount / count) * 100) : 0;

      const salaryRes = await client.query(
        `SELECT salary, salary_min, salary_max, salary_currency FROM jobs
         WHERE is_active = TRUE
           AND ${modFilter}
           AND ${filterCondition}
           ${isCity ? '' : SPAIN_NATIONAL_SALARY_FILTER}
           AND ((salary_min IS NOT NULL AND salary_min > 0) OR (salary IS NOT NULL AND salary != 'Consultar' AND salary != ''))
         ORDER BY created_at DESC
         LIMIT 250`,
        filterParams
      );
      const salSummary = computeSalaryStatsSummary(salaryRes.rows, { minEur: 15000, maxEur: 180000 });
      if (salSummary.count >= 3) {
        averageSalary = salSummary.average;
        medianSalary = salSummary.median;
        p25Salary = salSummary.p25;
        p75Salary = salSummary.p75;
      }
    }

    if (companies.length === 0) {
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
      companies = companiesRes.rows.map((row: any) => String(row.company));
    }

    const payload = {
      name: techName,
      key: cleanKey,
      count,
      remotePct,
      averageSalary,
      medianSalary,
      p25Salary,
      p75Salary,
      companies,
    };

    if (redisUrl) {
      await execLocalRedisCommands(redisUrl, [
        ['SET', cacheKey, JSON.stringify(payload), 'EX', '3600'],
      ]).catch(() => {});
    }

    return payload;
  } catch (error) {
    console.error(`Error in getTechStats for ${techName}:`, error);
    return {
      name: techName,
      key: cleanKey,
      count: 0,
      remotePct: 0,
      averageSalary: null,
      medianSalary: null,
      p25Salary: null,
      p75Salary: null,
      companies: [],
    };
  } finally {
    client.release();
  }
});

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
    if (key === 'remoto') return '/trabajo-remoto';
    if (CITY_KEYS.has(key)) return `/trabajo-${key}`;
    if (key === 'net') return '/trabajos/csharp';
    if (KNOWN_SECTOR_SLUGS.has(key)) return `/trabajos/${key}`;
    return '/trabajos/informatica-tecnologia';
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
          <Breadcrumbs items={[
            { label: 'Inicio', href: '/' },
            { label: 'Comparativas', href: '/comparar' },
            { label: `${name1} vs ${name2}` },
          ]} />
          <div className="space-y-2 max-w-3xl">
            <span className="font-mono text-[13px] font-medium text-[var(--accent-primary)] block">
              COMPARATIVA TÉCNICA · ESPAÑA {new Date().getFullYear()}
            </span>
            <h1 className="text-[length:var(--t-h2)] font-medium leading-[1.08] tracking-[var(--display-tracking)] text-[var(--text-primary)] m-0">
              {CITY_KEYS.has(techKey1) && CITY_KEYS.has(techKey2)
                ? `Empleo IT en ${name1} vs ${name2} (${new Date().getFullYear()})`
                : `${name1} vs ${name2}: ¿cuál es mejor en España (${new Date().getFullYear()})?`}
            </h1>
            <p className="text-[16px] text-[var(--text-secondary)] leading-relaxed m-0">
              Veredicto rápido con datos reales: <strong className="font-medium text-[var(--text-primary)]">{demandWinner}</strong> lidera en vacantes activas ({Math.max(stats1.count, stats2.count).toLocaleString('es-ES')} vs {Math.min(stats1.count, stats2.count).toLocaleString('es-ES')})
              {salaryWinner
                ? <>, mientras que <strong className="font-medium text-[var(--text-primary)]">{salaryWinner}</strong> paga más de media ({Math.max(stats1.averageSalary || 0, stats2.averageSalary || 0).toLocaleString('es-ES')}€/año)</>
                : null}
              {' '}y <strong className="font-medium text-[var(--text-primary)]">{remoteWinner}</strong> ofrece más teletrabajo ({Math.max(stats1.remotePct, stats2.remotePct)}%).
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
                    <td className="p-4 font-medium text-[var(--text-secondary)]">Mediana salarial (P50)</td>
                    <td className="p-4 font-mono tabular-nums font-medium text-[var(--status-emerald)]">
                      {stats1.medianSalary ? `${stats1.medianSalary.toLocaleString('es-ES')}€ / año` : 'N/D'}
                    </td>
                    <td className="p-4 font-mono tabular-nums font-medium text-[var(--status-emerald)]">
                      {stats2.medianSalary ? `${stats2.medianSalary.toLocaleString('es-ES')}€ / año` : 'N/D'}
                    </td>
                  </tr>
                  <tr>
                    <td className="p-4 font-medium text-[var(--text-secondary)]">Horquilla Junior–Senior (P25–P75)</td>
                    <td className="p-4 font-mono tabular-nums text-[13px] text-[var(--text-primary)]">
                      {stats1.p25Salary && stats1.p75Salary
                        ? `${Math.round(stats1.p25Salary / 1000)}k – ${Math.round(stats1.p75Salary / 1000)}k €`
                        : 'N/D'}
                    </td>
                    <td className="p-4 font-mono tabular-nums text-[13px] text-[var(--text-primary)]">
                      {stats2.p25Salary && stats2.p75Salary
                        ? `${Math.round(stats2.p25Salary / 1000)}k – ${Math.round(stats2.p75Salary / 1000)}k €`
                        : 'N/D'}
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
              {(() => {
                const salKey1 = techKey1 === 'net' ? 'csharp' : techKey1;
                const salKey2 = techKey2 === 'net' ? 'csharp' : techKey2;
                return (
                  <>
                    {TECH_DETAILS[salKey1] && (
                      <Link href={`/salarios/${salKey1}`} className="block link-arrow text-[13px] pt-1">
                        Salario de {name1} en España →
                      </Link>
                    )}
                    {TECH_DETAILS[salKey2] && (
                      <Link href={`/salarios/${salKey2}`} className="block link-arrow text-[13px]">
                        Salario de {name2} en España →
                      </Link>
                    )}
                  </>
                );
              })()}
            </div>
          </div>

          <AdBanner variant="sidebar" />
        </aside>
      </div>
    </main>
  );
}
