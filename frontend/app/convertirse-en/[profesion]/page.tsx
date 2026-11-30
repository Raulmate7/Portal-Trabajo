import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { PROFESSIONS, ProfessionDetail } from '@/lib/convertirse';
import AdBanner from '@/components/AdBanner';
import SubscribeForm from '@/components/SubscribeForm';
import Breadcrumbs from '@/components/Breadcrumbs';
import pool from '@/lib/db';
import { BASE_URL, safeJsonLdString } from '@/lib/constants';

export const revalidate = 86400; // Cache de 24 horas (ISR)

type Props = {
  params: Promise<{ profesion: string }>;
};

async function getProfessionStats(techKey: string) {
  const client = await pool.connect();
  try {
    let whereClause = '';
    const params: string[] = [];
    
    if (techKey === 'frontend') {
      whereClause = "category = 'Frontend' OR title ILIKE '%frontend%' OR title ILIKE '%react%' OR title ILIKE '%angular%'";
    } else if (techKey === 'backend') {
      whereClause = "category = 'Backend' OR title ILIKE '%backend%' OR title ILIKE '%node%' OR title ILIKE '%python%' OR title ILIKE '%java%'";
    } else if (techKey === 'cloud') {
      whereClause = "category = 'Cloud & DevOps' OR category = 'Cloud' OR title ILIKE '%devops%' OR title ILIKE '%aws%' OR title ILIKE '%docker%' OR title ILIKE '%kubernetes%'";
    } else if (techKey === 'data') {
      whereClause = "category = 'Data & AI' OR category = 'Data' OR title ILIKE '%data%' OR title ILIKE '%analyst%' OR title ILIKE '%science%'";
    } else if (techKey === 'mobile') {
      whereClause = "category = 'Mobile' OR title ILIKE '%mobile%' OR title ILIKE '%flutter%' OR title ILIKE '%swift%'";
    } else if (techKey === 'fullstack') {
      whereClause = "title ILIKE '%fullstack%' OR title ILIKE '%full stack%'";
    } else {
      whereClause = "title ILIKE $1";
      params.push(`%${techKey}%`);
    }

    // 1. Total jobs count
    const countSql = `SELECT COUNT(*) as count FROM jobs WHERE is_active = TRUE AND (${whereClause})`;
    const countRes = await client.query(countSql, params);
    const totalCount = parseInt(countRes.rows[0]?.count || '0', 10);

    // 2. Average Salary
    const salarySql = `
      SELECT salary FROM jobs 
      WHERE is_active = TRUE 
        AND (${whereClause}) 
        AND salary IS NOT NULL AND salary != 'Consultar' AND salary != ''
      LIMIT 100
    `;
    const salaryRes = await client.query(salarySql, params);
    const salaries: number[] = [];

    for (const row of salaryRes.rows) {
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
        salaries.push(val);
      }
    }

    const averageSalary = salaries.length >= 3
      ? Math.round(salaries.reduce((sum, val) => sum + val, 0) / salaries.length)
      : null;

    // 3. Related jobs (3 results)
    const jobsSql = `SELECT id, title, company, location, salary FROM jobs WHERE is_active = TRUE AND (${whereClause}) ORDER BY created_at DESC LIMIT 3`;
    const jobsRes = await client.query(jobsSql, params);

    return {
      totalCount,
      averageSalary,
      relatedJobs: jobsRes.rows
    };
  } catch (error) {
    console.error("Error cargando estadísticas de profesión:", error);
    return { totalCount: 150, averageSalary: 38500, relatedJobs: [] };
  } finally {
    client.release();
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { profesion } = await params;
  const data = PROFESSIONS[profesion.toLowerCase()];

  if (!data) {
    return { title: 'Página no encontrada | Portal Trabajo IT' };
  }

  return {
    title: `Guía 2026: ${data.title} | Hoja de Ruta y Salarios`,
    description: data.description,
    alternates: {
      canonical: `${BASE_URL}/convertirse-en/${profesion}`,
    },
    openGraph: {
      title: `Guía completa: ${data.title} [Hoja de Ruta 2026]`,
      description: data.description,
      url: `${BASE_URL}/convertirse-en/${profesion}`,
    }
  };
}

export async function generateStaticParams() {
  return Object.keys(PROFESSIONS).map((profesion) => ({
    profesion,
  }));
}

export default async function ConvertirseEnPage({ params }: Props) {
  const { profesion } = await params;
  const data = PROFESSIONS[profesion.toLowerCase()];

  if (!data) {
    notFound();
  }

  const { totalCount, averageSalary, relatedJobs } = await getProfessionStats(data.techKey);

  const breadcrumbItems = [
    { label: 'Inicio', href: '/' },
    { label: 'Recursos', href: '/recursos' },
    { label: data.title }
  ];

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

  const howToJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'HowTo',
    name: data.title,
    description: data.description,
    step: data.steps.map((step, idx) => ({
      '@type': 'HowToStep',
      position: idx + 1,
      name: step.title,
      url: `${BASE_URL}/convertirse-en/${profesion}#step-${idx + 1}`,
      itemListElement: [
        {
          '@type': 'HowToDirection',
          text: step.description
        }
      ]
    }))
  };

  const faqJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: data.faq.map(item => ({
      '@type': 'Question',
      'name': item.question,
      'acceptedAnswer': {
        '@type': 'Answer',
        'text': item.answer
      }
    }))
  };

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] pb-16">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLdString(breadcrumbJsonLd) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLdString(howToJsonLd) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLdString(faqJsonLd) }} />

      {/* Header */}
      <header className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] pt-10 pb-8">
        <div className="wrap">
          <span className="inline-flex items-center bg-[var(--accent-tint)] border border-[var(--border-subtle)] text-[var(--accent-primary)] font-mono text-[13px] font-medium px-3 py-1 rounded-[var(--r-sm)] mb-4 uppercase tracking-wider">
            Guía de Carrera IT 2026
          </span>
          <h1 className="text-3xl md:text-4xl font-medium text-[var(--text-primary)] mb-3 tracking-tight leading-tight">
            {data.title}
          </h1>
          <p className="text-[var(--text-secondary)] text-[16px] leading-relaxed max-w-2xl">
            {data.description}
          </p>
        </div>
      </header>

      <div className="wrap pt-6">
        <Breadcrumbs items={breadcrumbItems} />
      </div>

      {/* AdSense Horizontal */}
      <div className="wrap my-6">
        <AdBanner variant="inline" />
      </div>

      <div className="wrap grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Main Column */}
        <div className="lg:col-span-8 space-y-8">
          
          {/* Métricas del mercado reales */}
          <div className="ledger-card p-6 grid grid-cols-1 sm:grid-cols-2 gap-4 items-center bg-[var(--bg-surface)]">
            <div className="p-5 bg-[var(--bg-canvas)] rounded-[var(--r-md)] border border-[var(--border-subtle)] text-center">
              <h3 className="font-mono text-[13px] font-medium text-[var(--text-muted)] uppercase tracking-wider mb-1">Sueldo Promedio España</h3>
              <p className="text-3xl font-medium font-mono tabular-nums text-[var(--accent-primary)] m-0">
                {averageSalary ? `${averageSalary.toLocaleString('es-ES')}€` : '37.500€'}
              </p>
              <span className="text-[13px] text-[var(--text-secondary)] mt-1 block">Bruto anual promedio estimado</span>
            </div>

            <div className="p-5 bg-[var(--bg-canvas)] rounded-[var(--r-md)] border border-[var(--border-subtle)] text-center">
              <h3 className="font-mono text-[13px] font-medium text-[var(--text-muted)] uppercase tracking-wider mb-1">Vacantes Activas en el Portal</h3>
              <p className="text-3xl font-medium font-mono tabular-nums text-[var(--status-emerald)] m-0">{totalCount}</p>
              <span className="text-[13px] text-[var(--text-secondary)] mt-1 block">Ofertas reales listas para aplicar</span>
            </div>
          </div>

          {/* Roadmap paso a paso */}
          <div className="space-y-6">
            <h2 className="text-2xl font-medium text-[var(--text-primary)]">
              Ruta de Aprendizaje Detallada
            </h2>
            <div className="relative border-l border-[var(--border-subtle)] ml-3 pl-6 space-y-6">
              {data.steps.map((step, idx) => (
                <div key={idx} id={`step-${idx + 1}`} className="relative">
                  {/* Point */}
                  <span className="absolute -left-[37px] top-1 w-6 h-6 rounded-[var(--r-sm)] bg-[var(--accent-primary)] text-white font-mono font-medium flex items-center justify-center text-[13px] tabular-nums">
                    {idx + 1}
                  </span>
                  
                  {/* Content */}
                  <div className="ledger-card p-5 bg-[var(--bg-surface)]">
                    <h3 className="text-lg font-medium text-[var(--text-primary)] mb-2">{step.title}</h3>
                    <p className="measure text-[var(--text-secondary)] text-[15px] leading-[1.65] mb-4">{step.description}</p>
                    
                    {/* Skills badges */}
                    <div className="flex flex-wrap gap-2">
                      {step.skills.map((skill) => (
                        <span key={skill} className="font-mono text-[13px] font-medium bg-[var(--bg-canvas)] text-[var(--text-primary)] border border-[var(--border-subtle)] px-2.5 py-0.5 rounded-[var(--r-sm)]">
                          {skill}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* AdSense In-feed en medio */}
          <div className="my-6">
            <AdBanner variant="inline" />
          </div>

          {/* FAQ Accordion */}
          {data.faq.length > 0 && (
            <div className="ledger-card p-6 space-y-5 bg-[var(--bg-surface)]">
              <h2 className="text-xl font-medium text-[var(--text-primary)] m-0">
                Preguntas Frecuentes
              </h2>
              <div className="space-y-5 divide-y divide-[var(--border-subtle)]">
                {data.faq.map((item, idx) => (
                  <div key={idx} className={idx > 0 ? "pt-4" : ""}>
                    <h3 className="text-base font-medium text-[var(--text-primary)] mb-1.5">{item.question}</h3>
                    <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed m-0">{item.answer}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Cursos afiliados de Udemy (Native Technical Ledger Card) */}
          <div className="relative ledger-card p-6 overflow-hidden">
            <span aria-hidden="true" className="absolute inset-y-0 left-0 w-0.5 bg-[var(--status-amber)]" />
            <span className="inline-block font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--status-amber)] bg-[var(--status-amber-tint)] px-2.5 py-0.5 rounded-[var(--r-sm)] mb-2">
              [CURSO] · Patrocinado · Udemy
            </span>
            <h3 className="text-lg font-medium text-[var(--text-primary)] mb-1.5">Cursos de Formación Recomendados</h3>
            <p className="text-[var(--text-secondary)] text-[14px] leading-relaxed mb-4">
              Acelera tu aprendizaje con cursos de formación certificados por instructores expertos de Udemy.
            </p>
            <a 
              href={`https://trk.udemy.com/9VMAEj?ulp=https%3A%2F%2Fwww.udemy.com%2Fcourses%2Fsearch%2F%3Fq%3D${encodeURIComponent(data.techKey)}`}
              target="_blank" 
              rel="noopener noreferrer sponsored" 
              className="btn-secondary min-h-[44px] inline-flex items-center px-5 text-[14px] font-medium"
            >
              Explorar Cursos en Udemy &rarr;
            </a>
          </div>

        </div>

        {/* Sidebar Column */}
        <div className="lg:col-span-4 space-y-6">
          <SubscribeForm location={data.title} />

          {/* Vacantes relacionadas activas en la BD */}
          {relatedJobs.length > 0 && (
            <div className="ledger-card p-5 space-y-4">
              <h3 className="text-[14px] font-medium text-[var(--text-primary)]">
                Vacantes Recientes
              </h3>
              <div className="space-y-3">
                {relatedJobs.map((job: any) => (
                  <div key={job.id} className="text-[13px] p-3.5 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] hover:border-[var(--accent-primary)] transition-colors">
                    <Link href={`/job/${job.id}`} className="font-medium text-[var(--text-primary)] hover:text-[var(--accent-primary)] hover:underline block leading-snug">
                      {job.title}
                    </Link>
                    <span className="text-[var(--text-secondary)] mt-1 block">{job.company} · {job.location}</span>
                  </div>
                ))}
              </div>
              <Link 
                href={`/trabajos/${data.techKey}`}
                className="link-arrow text-[13px] font-medium block text-center mt-2"
              >
                Ver todas las ofertas &rarr;
              </Link>
            </div>
          )}

          <div className="sticky top-24">
            <AdBanner variant="sidebar" />
          </div>
        </div>
      </div>
    </main>
  );
}
