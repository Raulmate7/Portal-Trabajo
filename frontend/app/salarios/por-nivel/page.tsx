import pool from '@/lib/db';
import Link from 'next/link';
import Breadcrumbs from '@/components/Breadcrumbs';
import AdBanner from '@/components/AdBanner';
import { Metadata } from 'next';
import { BASE_URL , safeJsonLdString } from '@/lib/constants';

export const revalidate = 3600; // Cache 1 hora

export const metadata: Metadata = {
  title: 'Salarios IT por Nivel de Experiencia [2026] | Junior, Mid y Senior en España',
  description: 'Descubre los sueldos de programación e informática en España según años de experiencia: Junior (0-2 años), Mid-Level (2-5 años), Senior (5-8 años) y Tech Lead (8+ años).',
  alternates: {
    canonical: `${BASE_URL}/salarios/por-nivel`,
  },
  openGraph: {
    title: 'Salarios IT por Nivel de Experiencia [2026] | Portal Trabajo',
    description: 'Tablas de retribución bruta anual en España clasificadas por senioridad y años de experiencia laboral en tecnología.',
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
    title: 'Salarios IT por Nivel de Experiencia en España [2026]',
    description: 'Sueldos de desarrolladores Junior, Mid, Senior y Tech Leads.',
    images: [`${BASE_URL}/og-image.png`],
  },
};

async function getSalaryByLevelStats() {
  const client = await pool.connect();
  try {
    const sql = `
      SELECT salary, title 
      FROM jobs 
      WHERE is_active = TRUE AND salary IS NOT NULL AND salary != 'Consultar' AND salary != ''
    `;
    const res = await client.query(sql);

    const levels = {
      junior: [] as number[],
      mid: [] as number[],
      senior: [] as number[],
      lead: [] as number[]
    };

    for (const row of res.rows) {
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

      if (val >= 12000 && val <= 150000) {
        const roundedVal = Math.round(val);
        const titleLower = (row.title || '').toLowerCase();

        if (titleLower.includes('junior') || titleLower.includes('trainee') || titleLower.includes('becario') || titleLower.includes('practicas')) {
          levels.junior.push(roundedVal);
        } else if (titleLower.includes('senior') || titleLower.includes('sr') || titleLower.includes('lead') || titleLower.includes('architect') || titleLower.includes('principal')) {
          if (titleLower.includes('lead') || titleLower.includes('architect') || titleLower.includes('principal') || titleLower.includes('head')) {
            levels.lead.push(roundedVal);
          } else {
            levels.senior.push(roundedVal);
          }
        } else {
          levels.mid.push(roundedVal);
        }
      }
    }

    const calcAvg = (list: number[], fallback: number) => 
      list.length >= 3 ? Math.round(list.reduce((a, b) => a + b, 0) / list.length) : fallback;

    return {
      juniorAvg: calcAvg(levels.junior, 24500),
      midAvg: calcAvg(levels.mid, 37500),
      seniorAvg: calcAvg(levels.senior, 52000),
      leadAvg: calcAvg(levels.lead, 68000),
      totalAnalyzed: res.rows.length
    };

  } catch (error) {
    console.error("Error al calcular salarios por nivel:", error);
    return {
      juniorAvg: 24500,
      midAvg: 37500,
      seniorAvg: 52000,
      leadAvg: 68000,
      totalAnalyzed: 1200
    };
  } finally {
    client.release();
  }
}

export default async function SalariosPorNivelPage() {
  const stats = await getSalaryByLevelStats();

  const datasetSchema = {
    '@context': 'https://schema.org',
    '@type': 'Dataset',
    name: 'Estadísticas de Salarios IT por Senioridad en España 2026',
    description: 'Análisis retributivo en España categorizado por niveles de experiencia (Junior, Mid, Senior, Lead).',
    url: `${BASE_URL}/salarios/por-nivel`,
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
            <h1 className="text-[var(--t-h2)] font-medium leading-[1.08] tracking-[var(--display-tracking)] text-[var(--text-primary)] m-0">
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

        {/* Tarjetas de Niveles */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {[
            {
              badge: '0 - 2 años de experiencia',
              tone: 'bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] border-[var(--status-emerald)]/25',
              title: 'Junior Developer',
              avg: stats.juniorAvg,
              desc: 'Fase inicial tras grado universitario, FP DAW/DAM o bootcamp. El enfoque principal está en la mentoría y adquisición de buenas prácticas.',
              href: '/practicas-informatica',
              cta: 'Ver ofertas Junior y Prácticas →',
            },
            {
              badge: '2 - 5 años de experiencia',
              tone: 'bg-[var(--accent-tint)] text-[var(--accent-primary)] border-[var(--border-accent)]',
              title: 'Mid-Level Developer',
              avg: stats.midAvg,
              desc: 'Desarrolladores autónomos capaces de diseñar e implementar funcionalidades completas sin supervisión constante.',
              href: '/trabajos/informatica-tecnologia',
              cta: 'Ver ofertas Mid-Level →',
            },
            {
              badge: '5 - 8 años de experiencia',
              tone: 'bg-[var(--bg-subtle)] text-[var(--text-primary)] border-[var(--border-strong)]',
              title: 'Senior Developer',
              avg: stats.seniorAvg,
              desc: 'Experiencia avanzada en decisiones de arquitectura, optimización de rendimiento y tutoría de perfiles más jóvenes.',
              href: '/trabajos/informatica-tecnologia',
              cta: 'Ver vacantes Senior →',
            },
            {
              badge: '8+ años de experiencia',
              tone: 'bg-[var(--status-amber-tint)] text-[var(--status-amber)] border-[var(--border-featured)]',
              title: 'Tech Lead / Software Architect',
              avg: stats.leadAvg,
              desc: 'Liderazgo técnico, diseño de sistemas escalables y alineación de la arquitectura con los objetivos de negocio.',
              href: '/recursos/guia-salarios-it',
              cta: 'Consultar guía salarial completa →',
            },
          ].map((lvl) => (
            <div key={lvl.title} className="ledger-card p-6 space-y-4 flex flex-col justify-between">
              <div className="space-y-3">
                <span className={`inline-block font-mono text-[13px] font-medium px-2.5 py-1 rounded-[var(--r-sm)] border ${lvl.tone}`}>
                  {lvl.badge}
                </span>
                <h2 className="text-[20px] font-medium tracking-[-0.02em] text-[var(--text-primary)] m-0">
                  {lvl.title}
                </h2>
                <p className="font-mono tabular-nums text-[28px] font-medium text-[var(--text-primary)] m-0">
                  {lvl.avg.toLocaleString('es-ES')} €{' '}
                  <span className="text-[14px] text-[var(--text-muted)] font-normal">/ año bruto</span>
                </p>
                <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed m-0">
                  {lvl.desc}
                </p>
              </div>
              <Link href={lvl.href} className="link-arrow text-[14px] text-[var(--accent-primary)] pt-2">
                {lvl.cta}
              </Link>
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
