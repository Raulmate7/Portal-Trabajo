import { cache } from 'react';
import pool from '@/lib/db';
import Link from 'next/link';
import Breadcrumbs from '@/components/Breadcrumbs';
import AdBanner from '@/components/AdBanner';
import { Metadata } from 'next';
import { BASE_URL , safeJsonLdString } from '@/lib/constants';
import { computeSalaryStatsSummary, type SalaryInput } from '@/lib/salary';
import { SPAIN_NATIONAL_SALARY_FILTER } from '@/lib/salarios';

export const revalidate = 3600; // Cache 1 hora

export async function generateMetadata(): Promise<Metadata> {
  const year = new Date().getFullYear();
  const stats = await getSalaryByLevelStats();
  const jrK = `${Math.round(stats.juniorAvg / 1000)}k€`;
  const srK = `${Math.round(stats.seniorAvg / 1000)}k€`;
  const title = `Salarios IT por Nivel España [${year}]: ${jrK}–${srK}`;
  const description = stats.totalAnalyzed > 0
    ? `Sueldos reales de programadores en España (${year}) según ${stats.totalAnalyzed} vacantes: Junior ${stats.juniorAvg.toLocaleString('es-ES')}€, Mid ${stats.midAvg.toLocaleString('es-ES')}€, Senior ${stats.seniorAvg.toLocaleString('es-ES')}€ y Lead ${stats.leadAvg.toLocaleString('es-ES')}€.`
    : `Rangos salariales de programación en España (${year}): Junior (${jrK}), Mid (${Math.round(stats.midAvg / 1000)}k€), Senior (${srK}) y Tech Lead.`;
  return {
    title: { absolute: `${title} | Portal Trabajo IT` },
    description,
    alternates: {
      canonical: `${BASE_URL}/salarios/por-nivel`,
    },
    openGraph: {
      title,
      description,
      url: `${BASE_URL}/salarios/por-nivel`,
      images: [
        {
          url: `${BASE_URL}/og-image.png`,
          width: 1200,
          height: 630,
          alt: 'Salarios IT por Nivel de Experiencia',
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [`${BASE_URL}/og-image.png`],
    },
  };
}

interface LevelSummary {
  median: number;
  p25: number;
  p75: number;
  count: number;
}

const getSalaryByLevelStats = cache(async () => {
  const fallback = (med: number): LevelSummary => ({
    median: med,
    p25: Math.round(med * 0.8),
    p75: Math.round(med * 1.25),
    count: 0,
  });

  const client = await pool.connect();
  try {
    const sql = `
      SELECT salary, salary_min, salary_max, salary_currency, title
      FROM jobs
      WHERE is_active = TRUE
        AND (moderation_status IS NULL OR moderation_status NOT IN ('pending_ai','flagged_ai','manual_rejected'))
        AND ((salary_min IS NOT NULL AND salary_min > 0) OR (salary IS NOT NULL AND salary != 'Consultar' AND salary != ''))
        ${SPAIN_NATIONAL_SALARY_FILTER}
    `;
    const res = await client.query(sql);

    const levels = {
      junior: [] as SalaryInput[],
      mid: [] as SalaryInput[],
      senior: [] as SalaryInput[],
      lead: [] as SalaryInput[],
    };

    // M05-008: Clasificación explícita sin contaminar Mid con vacantes sin señal ni ejecutivos/prácticas en inglés
    const JUNIOR_RE = /\b(junior|jr\.?|trainee|becario|prácticas|practicas|intern|internship|graduate|entry[- ]level)\b/i;
    const LEAD_RE = /\b(tech lead|lead|architect|arquitecto|principal|staff|head of|vp|cto|engineering manager)\b/i;
    const SENIOR_RE = /\b(senior|sr\.?)\b/i;
    const MID_RE = /\b(mid[- ]?level|mid|semi[- ]?senior|ssr|intermediate|2[- ]?5\s*a[ñn]os|3\+?\s*a[ñn]os)\b/i;

    for (const row of res.rows) {
      const titleStr = String(row.title || '');
      if (JUNIOR_RE.test(titleStr)) {
        levels.junior.push(row);
      } else if (LEAD_RE.test(titleStr)) {
        levels.lead.push(row);
      } else if (SENIOR_RE.test(titleStr)) {
        levels.senior.push(row);
      } else if (MID_RE.test(titleStr)) {
        levels.mid.push(row);
      }
    }

    const summarize = (rows: SalaryInput[], defaultMed: number): LevelSummary => {
      const s = computeSalaryStatsSummary(rows, { minEur: 12000, maxEur: 180000 });
      if (s.count >= 3 && s.median) {
        return {
          median: s.median,
          p25: s.p25 ?? s.median,
          p75: s.p75 ?? s.median,
          count: s.count,
        };
      }
      return { ...fallback(defaultMed), count: s.count };
    };

    const junior = summarize(levels.junior, 24500);
    const mid = summarize(levels.mid, 37500);
    const senior = summarize(levels.senior, 52000);
    const lead = summarize(levels.lead, 68000);

    return {
      juniorAvg: junior.median,
      midAvg: mid.median,
      seniorAvg: senior.median,
      leadAvg: lead.median,
      junior,
      mid,
      senior,
      lead,
      totalAnalyzed: junior.count + mid.count + senior.count + lead.count,
    };
  } catch (error) {
    console.error("Error al calcular salarios por nivel:", error);
    return {
      juniorAvg: 24500,
      midAvg: 37500,
      seniorAvg: 52000,
      leadAvg: 68000,
      junior: fallback(24500),
      mid: fallback(37500),
      senior: fallback(52000),
      lead: fallback(68000),
      totalAnalyzed: 0,
    };
  } finally {
    client.release();
  }
});

export default async function SalariosPorNivelPage() {
  const stats = await getSalaryByLevelStats();

  const datasetSchema = {
    '@context': 'https://schema.org',
    '@type': 'Dataset',
    name: 'Estadísticas de Salarios IT por Senioridad en España 2026',
    description: 'Análisis retributivo en España categorizado por niveles de experiencia (Junior, Mid, Senior, Lead).',
    url: `${BASE_URL}/salarios/por-nivel`,
    license: 'https://creativecommons.org/licenses/by/4.0/',
    isAccessibleForFree: true,
    creator: {
      '@type': 'Organization',
      name: 'Portal Trabajo IT',
      url: BASE_URL
    }
  };

  const faqSchema = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: [
      {
        '@type': 'Question',
        name: '¿Cuánto cobra un programador Junior en España?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: `El salario medio estimado para un programador Junior (0 a 2 años de experiencia) en España se sitúa en aproximadamente ${stats.juniorAvg.toLocaleString('es-ES')}€ brutos al año.`
        }
      },
      {
        '@type': 'Question',
        name: '¿Cuánto cobra un desarrollador Senior en España?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: `Un desarrollador Senior (más de 5 años de experiencia) percibe un salario bruto medio anual de ${stats.seniorAvg.toLocaleString('es-ES')}€ en España, pudiendo superar los 65.000€ en posiciones de liderazgo o empresas internacionales.`
        }
      }
    ]
  };

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] pb-16">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLdString(datasetSchema) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLdString(faqSchema) }} />

      {/* Cabecera Operativa */}
      <header className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] pt-[calc(var(--nav)+24px)] pb-8">
        <div className="wrap space-y-4">
          <Breadcrumbs items={[
            { label: 'Inicio', href: '/' },
            { label: 'Salarios', href: '/salarios' },
            { label: 'Por nivel de experiencia' }
          ]} />
          <div className="max-w-3xl space-y-2">
            <span className="font-mono text-[13px] font-medium text-[var(--accent-primary)] block">
              GUÍA DE SALARIOS POR SENIORIDAD · ESPAÑA 2026
            </span>
            <h1 className="text-[length:var(--t-h2)] font-medium leading-[1.08] tracking-[var(--display-tracking)] text-[var(--text-primary)] m-0">
              Salarios IT por nivel de experiencia
            </h1>
            <p className="text-[16px] text-[var(--text-secondary)] leading-relaxed m-0">
              Rangos salariales medios en España según los años de trayectoria en desarrollo de software y tecnología.
            </p>
          </div>
        </div>
      </header>

      <div className="wrap py-8 space-y-8">
        <AdBanner variant="inline" />

        {/* Tarjetas de Niveles (M05-008: Mediana P50 + P25-P75 + muestra real + enlaces segmentados) */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {[
            {
              badge: '0 - 2 años de experiencia',
              tone: 'bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] border-[var(--status-emerald)]/25',
              title: 'Junior Developer',
              summary: stats.junior,
              desc: 'Fase inicial tras grado universitario, FP DAW/DAM o bootcamp. El enfoque principal está en la mentoría y adquisición de buenas prácticas.',
              href: '/trabajos/informatica-tecnologia-junior',
              calcHref: '/salarios?experience=junior',
              cta: 'Ver ofertas Junior →',
            },
            {
              badge: '2 - 5 años de experiencia',
              tone: 'bg-[var(--accent-tint)] text-[var(--accent-primary)] border-[var(--border-accent)]',
              title: 'Mid-Level Developer',
              summary: stats.mid,
              desc: 'Desarrolladores autónomos capaces de diseñar e implementar funcionalidades completas sin supervisión constante.',
              href: '/trabajos/informatica-tecnologia-mid',
              calcHref: '/salarios?experience=mid',
              cta: 'Ver ofertas Mid-Level →',
            },
            {
              badge: '5 - 8 años de experiencia',
              tone: 'bg-[var(--bg-subtle)] text-[var(--text-primary)] border-[var(--border-strong)]',
              title: 'Senior Developer',
              summary: stats.senior,
              desc: 'Experiencia avanzada en decisiones de arquitectura, optimización de rendimiento y tutoría de perfiles más jóvenes.',
              href: '/trabajos/informatica-tecnologia-senior',
              calcHref: '/salarios?experience=senior',
              cta: 'Ver vacantes Senior →',
            },
            {
              badge: '8+ años de experiencia',
              tone: 'bg-[var(--status-amber-tint)] text-[var(--status-amber)] border-[var(--border-featured)]',
              title: 'Tech Lead / Software Architect',
              summary: stats.lead,
              desc: 'Liderazgo técnico, diseño de sistemas escalables y alineación de la arquitectura con los objetivos de negocio.',
              href: '/recursos/guia-salarios-it',
              calcHref: '/salarios?experience=senior',
              cta: 'Consultar guía salarial completa →',
            },
          ].map((lvl) => (
            <div key={lvl.title} className="ledger-card p-6 space-y-4 flex flex-col justify-between">
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className={`inline-block font-mono text-[13px] font-medium px-2.5 py-1 rounded-[var(--r-sm)] border ${lvl.tone}`}>
                    {lvl.badge}
                  </span>
                  <span className="font-mono text-[12px] text-[var(--text-muted)]">
                    {lvl.summary.count > 0 ? `${lvl.summary.count} ofertas` : 'Referencia'}
                  </span>
                </div>
                <h2 className="text-[20px] font-medium tracking-[-0.02em] text-[var(--text-primary)] m-0">
                  {lvl.title}
                </h2>
                <p className="font-mono tabular-nums text-[28px] font-medium text-[var(--text-primary)] m-0">
                  {lvl.summary.median.toLocaleString('es-ES')} €{' '}
                  <span className="text-[14px] text-[var(--text-muted)] font-normal">/ año mediana (P50)</span>
                </p>
                <p className="font-mono tabular-nums text-[13px] text-[var(--text-secondary)] m-0">
                  Horquilla P25–P75: {lvl.summary.p25.toLocaleString('es-ES')} € – {lvl.summary.p75.toLocaleString('es-ES')} €
                </p>
                <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed m-0">
                  {lvl.desc}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <Link href={lvl.href} className="link-arrow text-[14px] text-[var(--accent-primary)]">
                  {lvl.cta}
                </Link>
                <Link href={lvl.calcHref} className="font-mono text-[12px] text-[var(--text-muted)] hover:text-[var(--accent-primary)]">
                  Calcular en calculadora →
                </Link>
              </div>
            </div>
          ))}
        </div>

        {/* Bloque de FAQ */}
        <section className="ledger-card p-6 md:p-8 space-y-5">
          <h2 className="text-[20px] font-medium tracking-[-0.02em] text-[var(--text-primary)] m-0">
            Preguntas frecuentes sobre salarios por senioridad
          </h2>
          <div className="space-y-4 divide-y divide-[var(--border-subtle)]">
            <div className="pt-2">
              <h3 className="text-[16px] font-medium text-[var(--text-primary)] mb-1.5 mt-0">¿Cómo se computan los años de experiencia?</h3>
              <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed m-0">
                Los años de experiencia laboral se cuentan habitualmente a partir del primer contrato profesional a tiempo completo. Las prácticas remuneradas y proyectos personales destacan en selecciones Junior, pero la senioridad formal empieza con experiencia demostrable en producción.
              </p>
            </div>
            <div className="pt-4">
              <h3 className="text-[16px] font-medium text-[var(--text-primary)] mb-1.5 mt-0">¿Influye el teletrabajo en los salarios por nivel?</h3>
              <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed m-0">
                Sí. Las vacantes 100% remotas ofertadas por empresas internacionales suelen pagar entre un 20% y un 40% más que las medias locales españolas para niveles Senior y Tech Lead.
              </p>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
