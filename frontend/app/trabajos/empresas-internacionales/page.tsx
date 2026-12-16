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

async function getInternationalJobs(): Promise<{ jobs: Job[]; fallbackJobs: Job[] }> {
  const client = await pool.connect();
  try {
    const sql = `
      SELECT id, title, title_es, company, location, url_source, description_snippet, category, created_at, salary 
      FROM jobs 
      WHERE ${ACTIVE_MODERATED_JOB_SQL}
        AND (
          url_source ILIKE '%weworkremotely%'
          OR url_source ILIKE '%remoteok%'
          OR url_source ILIKE '%remotive%'
          OR url_source ILIKE '%himalayas%'
          OR url_source ILIKE '%workingnomads%'
          OR url_source ILIKE '%remote.co%'
          OR url_source ILIKE '%flexjobs%'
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
          AND (location ILIKE '%remoto%' OR location ILIKE '%remote%' OR location ILIKE '%worldwide%')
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
    console.error("Error cargando empleos internacionales:", error);
    return { jobs: [], fallbackJobs: [] };
  } finally {
    client.release();
  }
}

export async function generateMetadata(): Promise<Metadata> {
  const { jobs } = await getInternationalJobs();
  const currentYear = new Date().getFullYear();
  const title = `Trabajar para Empresas Internacionales desde España (Remoto) [${currentYear}]`;
  const description = "Guía completa para trabajar en remoto para empresas de EEUU y Europa desde España. Modelos Contractor vs EOR, fiscalidad, autónomos y ofertas activas.";
  const canonicalUrl = `${BASE_URL}/trabajos/empresas-internacionales`;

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
          alt: "Trabajo internacional desde España",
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

export default async function EmpresasInternacionalesPage() {
  const { jobs, fallbackJobs } = await getInternationalJobs();

  const breadcrumbItems = [
    { label: 'Inicio', href: '/' },
    { label: 'Trabajos', href: '/trabajos/informatica-tecnologia' },
    { label: 'Empresas Internacionales' }
  ];

  const faqItems = [
    {
      question: "¿Puedo trabajar para una empresa de EE.UU. viviendo en España?",
      answer: "Sí, es perfectamente legal y común. Puedes hacerlo bajo dos modalidades principales: dándote de alta como autónomo en España para facturarles como contratista independiente (Contractor), o a través de una entidad local intermediaria llamada Employer of Record (EOR) que te contrate con un contrato de trabajo español regular."
    },
    {
      question: "¿Qué es un EOR (Employer of Record) y cómo funciona?",
      answer: "Un Employer of Record es una empresa tercera (como Deel, Remote u Oyster) con sede legal en España. La empresa internacional los contrata a ellos y el EOR te contrata a ti bajo la legislación española. Recibes una nómina mensual regular, cotizas a la Seguridad Social y tienes los mismos derechos que cualquier empleado en España."
    },
    {
      question: "¿Cómo tributan los ingresos trabajando como Contractor extranjero?",
      answer: "Como Contractor/Autónomo, debes darte de alta en el régimen de autónomos de la Seguridad Social y presentar el alta censal en Hacienda (modelo 036 o 037). Tributarás por tus ingresos netos en el IRPF mediante pagos fraccionados trimestrales (modelo 130) y la declaración anual de la renta. Si facturas fuera de la UE, tus facturas están exentas de IVA."
    },
    {
      question: "¿Qué es el formulario W-8BEN y cuándo debo firmarlo?",
      answer: "El W-8BEN es un formulario del IRS (Hacienda de EE.UU.) que los ciudadanos extranjeros firman para declarar que no son residentes fiscales en EE.UU. Evita que la empresa estadounidense te retenga impuestos en origen, permitiéndote recibir el 100% de tus facturas y tributar exclusivamente en España."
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
    name: 'Ofertas de Empleo IT de Empresas Internacionales',
    description: 'Listado de ofertas de trabajo activas para empresas internacionales desde España (remoto)',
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
          REMOTO GLOBAL · EMPRESAS INTERNACIONALES
        </span>
        <h1 className="text-[length:var(--t-h2)] font-medium leading-[1.08] tracking-[var(--display-tracking)] text-[var(--text-primary)] m-0">
          Trabajar para empresas internacionales desde España
        </h1>
        <p className="text-[16px] text-[var(--text-secondary)] leading-relaxed m-0 max-w-3xl">
          Guía de fiscalidad, modelos de contratación (Contractor / EOR) y ofertas de empleo activas en remoto global.
        </p>
      </div>

      {/* Editorial Content Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 mb-12">
        <div className="lg:col-span-2 space-y-8">
          {/* Section 1: Contratación */}
          <section className="ledger-card p-6 md:p-8 space-y-4">
            <h2 className="text-[20px] font-medium text-[var(--text-primary)] m-0">
              Opciones de contratación: Contractor vs. EOR
            </h2>
            <p className="text-[var(--text-secondary)] text-[15px] leading-relaxed m-0">
              Trabajar para un cliente extranjero desde España requiere formalizar tu relación jurídica. Las empresas de EE.UU. o de la Unión Europea sin sede legal en España utilizan principalmente dos vías:
            </p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
              <div className="p-5 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
                <h3 className="font-medium text-[var(--text-primary)] text-[16px] mb-2 mt-0">1. Modelo Contractor (Autónomo)</h3>
                <p className="text-[var(--text-secondary)] text-[14px] leading-relaxed m-0">
                  Te das de alta en el régimen de autónomos (RETA) en España y emites facturas mensuales como profesional independiente.
                </p>
                <ul className="text-[13px] text-[var(--text-secondary)] space-y-1 mt-3 list-disc list-inside m-0">
                  <li>Mayor flexibilidad de negociación.</li>
                  <li>Recibes el importe íntegro sin retención en origen.</li>
                  <li>Gestión propia de impuestos trimestrales.</li>
                </ul>
              </div>

              <div className="p-5 rounded-[var(--r-md)] bg-[var(--accent-tint)] border border-[var(--border-accent)]">
                <h3 className="font-medium text-[var(--text-primary)] text-[16px] mb-2 mt-0">2. Modelo EOR (Employer of Record)</h3>
                <p className="text-[var(--text-secondary)] text-[14px] leading-relaxed m-0">
                  La empresa extranjera utiliza plataformas como Deel, Remote u Oyster para contratarte formalmente en España.
                </p>
                <ul className="text-[13px] text-[var(--text-secondary)] space-y-1 mt-3 list-disc list-inside m-0">
                  <li>Contrato laboral indefinido español.</li>
                  <li>Nómina regular con cotización a Seguridad Social.</li>
                  <li>Cobertura por desempleo y baja médica.</li>
                </ul>
              </div>
            </div>
          </section>

          {/* Section 2: Fiscalidad */}
          <section className="ledger-card p-6 md:p-8 space-y-4">
            <h2 className="text-[20px] font-medium text-[var(--text-primary)] m-0">
              Fiscalidad: cómo tributan tus ingresos en España
            </h2>
            <p className="text-[var(--text-secondary)] text-[15px] leading-relaxed m-0">
              La forma de declarar tus ingresos dependerá de la modalidad contractual seleccionada:
            </p>
            <div className="space-y-4">
              <div className="border-l-[3px] border-[var(--accent-primary)] pl-4 py-1">
                <h3 className="font-medium text-[var(--text-primary)] text-[15px] m-0">Tributación como Empleado (EOR)</h3>
                <p className="text-[var(--text-secondary)] text-[14px] leading-relaxed mt-1 mb-0">
                  Funciona igual que cualquier empresa española: retención mensual de IRPF y cotización a la Seguridad Social en nómina.
                </p>
              </div>

              <div className="border-l-[3px] border-[var(--status-amber)] pl-4 py-1">
                <h3 className="font-medium text-[var(--text-primary)] text-[15px] m-0">Tributación como Contractor (Autónomo)</h3>
                <p className="text-[var(--text-secondary)] text-[14px] leading-relaxed mt-1 mb-0">
                  Alta censal (modelo 036/037) y pagos fraccionados trimestrales (modelo 130). Para clientes UE aplica registro VIES; para EE.UU., formulario W-8BEN.
                </p>
              </div>
            </div>
          </section>

          {/* Jobs List */}
          <section className="space-y-5">
            <div className="flex justify-between items-center">
              <h2 className="text-[20px] font-medium text-[var(--text-primary)] m-0">
                Ofertas de empleo internacional activas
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
                  <p className="text-[var(--text-secondary)] font-medium m-0">No se han encontrado vacantes internacionales directas ahora.</p>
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
          <SubscribeForm location="internacional" />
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
