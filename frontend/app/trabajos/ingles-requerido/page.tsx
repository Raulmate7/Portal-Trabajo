import pool from "@/lib/db";
import JobCard from "@/components/JobCard";
import SubscribeForm from "@/components/SubscribeForm";
import PushSubscribe from "@/components/PushSubscribe";
import AdBanner from "@/components/AdBanner";
import Breadcrumbs from "@/components/Breadcrumbs";
import Link from "next/link";
import { Metadata } from "next";
import { BASE_URL, safeJsonLdString } from "@/lib/constants";
import { getJobSlug } from "@/lib/slug";
import { ACTIVE_MODERATED_JOB_SQL } from "@/lib/jobFiltersSql";

export const revalidate = 3600; // Cache de 1 hora

interface Job {
  id: string | number;
  title: string;
  company: string;
  location: string;
  url_source: string;
  description_snippet?: string | null;
  category?: string | null;
  created_at: string;
  salary?: string | null;
  title_es?: string | null;
}

async function getEnglishRequiredJobs(): Promise<{ jobs: Job[]; fallbackJobs: Job[] }> {
  const client = await pool.connect();
  try {
    const sql = `
      SELECT id, title, title_es, company, location, url_source, description_snippet, category, created_at, salary 
      FROM jobs 
      WHERE ${ACTIVE_MODERATED_JOB_SQL}
        AND (
          title ILIKE '%inglés%'
          OR title ILIKE '%ingles%'
          OR title ILIKE '%english%'
          OR title ILIKE '%bilingual%'
          OR title ILIKE '%bilingüe%'
          OR title ILIKE '%bilingue%'
          OR description_snippet ILIKE '%inglés%'
          OR description_snippet ILIKE '%ingles%'
          OR description_snippet ILIKE '%english%'
          OR description_snippet ILIKE '%bilingual%'
          OR description_snippet ILIKE '%bilingüe%'
          OR description_snippet ILIKE '%bilingue%'
        )
      ORDER BY created_at DESC
      LIMIT 30
    `;
    const result = await client.query(sql);
    const jobs = (result.rows || []) as Job[];
    let fallbackJobs: Job[] = [];

    if (jobs.length < 12) {
      const needed = 12 - jobs.length;
      const excludeIds = jobs.map((j: any) => j.id);

      let fallbackSql = `
        SELECT id, title, title_es, company, location, url_source, description_snippet, category, created_at, salary 
        FROM jobs 
        WHERE ${ACTIVE_MODERATED_JOB_SQL}
      `;
      const fallbackParams: any[] = [];
      if (excludeIds.length > 0) {
        fallbackSql += ` AND id NOT IN (${excludeIds.map((_: any, i: number) => `$${i + 1}`).join(',')})`;
        fallbackParams.push(...excludeIds);
      }
      fallbackSql += ` ORDER BY created_at DESC LIMIT $${fallbackParams.length + 1}`;
      fallbackParams.push(needed);

      const fallbackResult = await client.query(fallbackSql, fallbackParams);
      fallbackJobs = (fallbackResult.rows || []) as Job[];
    }

    return { jobs, fallbackJobs };
  } catch (error) {
    console.error("Error cargando ofertas de inglés requerido:", error);
    return { jobs: [], fallbackJobs: [] };
  } finally {
    client.release();
  }
}

export async function generateMetadata(): Promise<Metadata> {
  const { jobs } = await getEnglishRequiredJobs();
  const currentYear = new Date().getFullYear();
  const title = `Ofertas de Empleo IT con Inglés Requerido [${currentYear}]`;
  const description = "Encuentra ofertas de trabajo de programación y tecnología que requieren inglés en España. Guía de preparación de currículum y entrevistas en inglés.";
  const canonicalUrl = `${BASE_URL}/trabajos/ingles-requerido`;

  return {
    title,
    description,
    robots: {
      index: jobs.length >= 3,
      follow: true,
    },
    alternates: {
      canonical: canonicalUrl,
      languages: {
        'es-ES': canonicalUrl,
        'x-default': canonicalUrl,
      }
    },
    openGraph: {
      title,
      description,
      url: canonicalUrl,
      images: [
        {
          url: `${BASE_URL}/og-image.png`,
          width: 1200,
          height: 630,
          alt: "Ofertas de empleo IT con inglés requerido",
        }
      ]
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [`${BASE_URL}/og-image.png`],
    }
  };
}

export default async function InglesRequeridoPage() {
  const { jobs, fallbackJobs } = await getEnglishRequiredJobs();

  const breadcrumbItems = [
    { label: 'Inicio', href: '/' },
    { label: 'Trabajos', href: '/trabajos/informatica-tecnologia' },
    { label: 'Inglés Requerido' }
  ];

  const faqItems = [
    {
      question: "¿Qué nivel de inglés se necesita realmente para programar?",
      answer: "Para la mayoría de puestos de desarrollo con inglés requerido se solicita un nivel B2 (intermedio alto) o C1 (avanzado). Lo fundamental no es hablar de forma perfecta, sino ser capaz de comunicarte con fluidez técnica, entender los requisitos del negocio, debatir soluciones arquitectónicas y escribir documentación clara."
    },
    {
      question: "¿Es obligatorio tener un título oficial de inglés?",
      answer: "No. En el sector tecnológico los títulos oficiales (como Cambridge, TOEFL o IELTS) rara vez se solicitan. Tu nivel se evaluará de forma práctica durante las entrevistas iniciales con recursos humanos y en las fases de entrevistas técnicas con los líderes del equipo."
    },
    {
      question: "¿Cómo preparo mi currículum en inglés?",
      answer: "Escribe tu currículum desde cero en inglés en lugar de usar un traductor automático. Utiliza verbos de acción fuertes (achieved, optimized, implemented), cuantifica tus logros (ej: 'improved page load by 30%'), adapta los términos técnicos y describe tus niveles de idioma usando el marco europeo o términos descriptivos claros."
    },
    {
      question: "¿Cómo es una entrevista técnica en inglés?",
      answer: "Suele combinar una charla para conocer tu trayectoria, una prueba de live coding o system design y preguntas de comportamiento. Durante la prueba técnica es crucial pensar en voz alta (think out loud) en inglés, explicando tus razonamientos de diseño y código a los entrevistadores."
    }
  ];

  const faqJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqItems.map(item => ({
      '@type': 'Question',
      name: item.question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: item.answer
      }
    }))
  };

  const itemListJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: 'Ofertas de Empleo IT con Inglés Requerido',
    description: 'Listado de ofertas de trabajo activas de informática y tecnología que requieren inglés en España',
    numberOfItems: jobs.length,
    itemListElement: jobs.map((job: Job, idx: number) => ({
      '@type': 'ListItem',
      position: idx + 1,
      url: `${BASE_URL}/job/${getJobSlug(job)}`,
      name: `${job.title} - ${job.company}`
    }))
  };

  return (
    <div className="container mx-auto px-4 py-8">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(itemListJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(faqJsonLd) }}
      />

      <Breadcrumbs items={breadcrumbItems} />

      {/* Hero Header */}
      <div className="ledger-card p-8 md:p-10 mb-8 space-y-3">
        <span className="font-mono text-[13px] font-medium text-[var(--accent-primary)] block">
          ENGLISH REQUIRED · PROYECTOS INTERNACIONALES
        </span>
        <h1 className="text-[length:var(--t-h2)] font-medium leading-[1.08] tracking-[var(--display-tracking)] text-[var(--text-primary)] m-0">
          Empleo IT con inglés requerido en España
        </h1>
        <p className="text-[16px] text-[var(--text-secondary)] leading-relaxed m-0 max-w-3xl">
          Accede a mejores salarios y proyectos globales. Vacantes activas y guía práctica para CV y entrevistas técnicas en inglés.
        </p>
      </div>

      {/* Main Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 mb-12">
        <div className="lg:col-span-2 space-y-8">
          {/* Section 1: CV tips */}
          <section className="ledger-card p-6 md:p-8 space-y-4">
            <h2 className="text-[20px] font-medium text-[var(--text-primary)] m-0">
              Consejos para redactar tu currículum en inglés
            </h2>
            <p className="text-[var(--text-secondary)] text-[15px] leading-relaxed m-0">
              Un currículum en inglés no es una traducción literal de tu CV en español. Para captar la atención de reclutadores internacionales:
            </p>
            <div className="space-y-3 text-[14px]">
              <div className="p-4 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
                <span className="font-mono font-medium text-[var(--accent-primary)] text-[13px] block mb-1">Evita traductores literales</span>
                <p className="text-[var(--text-secondary)] text-[14px] leading-relaxed m-0">
                  Redacta directamente en inglés usando verbos de acción específicos (*developed, migrated, architected, scaled*).
                </p>
              </div>
              <div className="p-4 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
                <span className="font-mono font-medium text-[var(--accent-primary)] text-[13px] block mb-1">Muestra logros cuantitativos</span>
                <p className="text-[var(--text-secondary)] text-[14px] leading-relaxed m-0">
                  Usa la estructura Acción + Resultado: por ejemplo, reducción de latencia, mejora de conversión o ahorro de costes cloud.
                </p>
              </div>
              <div className="p-4 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
                <span className="font-mono font-medium text-[var(--accent-primary)] text-[13px] block mb-1">Define tu nivel de forma práctica</span>
                <p className="text-[var(--text-secondary)] text-[14px] leading-relaxed m-0">
                  Utiliza términos estandarizados como *Full Professional Proficiency* o *Professional Working Proficiency*.
                </p>
              </div>
            </div>
          </section>

          {/* Section 2: Technical interview */}
          <section className="ledger-card p-6 md:p-8 space-y-4">
            <h2 className="text-[20px] font-medium text-[var(--text-primary)] m-0">
              Cómo superar una entrevista técnica en inglés
            </h2>
            <p className="text-[var(--text-secondary)] text-[15px] leading-relaxed m-0">
              La entrevista técnica evalúa tanto tu criterio de ingeniería como la claridad al comunicar decisiones en inglés:
            </p>
            <div className="space-y-3 text-[14px] text-[var(--text-secondary)]">
              <p className="m-0">
                <strong className="font-medium text-[var(--text-primary)]">1. Think out loud:</strong> Durante las pruebas de live coding o system design, explica paso a paso tu razonamiento.
              </p>
              <p className="m-0">
                <strong className="font-medium text-[var(--text-primary)]">2. Prepara tu Elevator Pitch:</strong> Ten lista una presentación de 2–3 minutos sobre tu trayectoria y proyectos recientes.
              </p>
              <p className="m-0">
                <strong className="font-medium text-[var(--text-primary)]">3. Pide aclaraciones con naturalidad:</strong> Di “Could you please rephrase that question?” si necesitas confirmar un requisito.
              </p>
            </div>
          </section>

          {/* Jobs List */}
          <section className="space-y-5">
            <div className="flex justify-between items-center">
              <h2 className="text-[20px] font-medium text-[var(--text-primary)] m-0">
                Ofertas activas con inglés requerido
              </h2>
              <span className="font-mono tabular-nums text-[13px] bg-[var(--accent-tint)] text-[var(--accent-primary)] border border-[var(--border-accent)] px-2.5 py-1 rounded-[var(--r-sm)] font-medium">
                {jobs.length} ofertas
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {jobs.length > 0 ? (
                jobs.map((job, index) => (
                  <JobCard key={job.id} job={job as any} lang="es" prefetch={index < 5} />
                ))
              ) : (
                <div className="col-span-full ledger-card text-center py-12 px-6">
                  <p className="text-[var(--text-secondary)] font-medium m-0">No se han encontrado ofertas específicas con inglés requerido ahora.</p>
                </div>
              )}
            </div>

            {fallbackJobs.length > 0 && (
              <div className="pt-6 space-y-4 border-t border-[var(--border-subtle)]">
                <h3 className="text-[17px] font-medium text-[var(--text-primary)] m-0">
                  Otras ofertas IT en remoto recomendadas
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {fallbackJobs.map((job) => (
                    <JobCard key={`fb-${job.id}`} job={job as any} lang="es" />
                  ))}
                </div>
              </div>
            )}
          </section>
        </div>

        {/* Sidebar Info & FAQ */}
        <div className="space-y-6">
          <SubscribeForm location="ingles" />
          <PushSubscribe />

          <div className="ledger-card p-6 space-y-4">
            <h3 className="font-medium text-[var(--text-primary)] text-[17px] m-0">
              Preguntas frecuentes
            </h3>
            <div className="space-y-4 divide-y divide-[var(--border-subtle)] text-[14px]">
              {faqItems.map((item, idx) => (
                <div key={idx} className="pt-3 first:pt-0">
                  <h4 className="font-medium text-[var(--text-primary)] mb-1 mt-0">{item.question}</h4>
                  <p className="text-[var(--text-secondary)] leading-relaxed m-0">{item.answer}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:sticky lg:top-24">
            <AdBanner variant="sidebar" />
          </div>
        </div>
      </div>
    </div>
  );
}
