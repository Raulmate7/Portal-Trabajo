import pool from "@/lib/db";
import Breadcrumbs from "@/components/Breadcrumbs";
import { Metadata } from "next";
import Link from "next/link";
import { BASE_URL } from "@/lib/constants";

export const revalidate = 86400; // Recalcular cada 24 horas

interface Stats {
  totalJobs: number | null;
  totalCompanies: number | null;
}

async function getPortalStats(): Promise<Stats> {
  const client = await pool.connect();
  try {
    const totalJobsRes = await client.query("SELECT COUNT(*) AS total_jobs FROM jobs WHERE is_active = TRUE");
    const totalCompaniesRes = await client.query(
      "SELECT COUNT(DISTINCT company) AS total_companies FROM jobs WHERE is_active = TRUE AND company IS NOT NULL AND company != 'Desconocida'"
    );

    const totalJobsRaw = Number(totalJobsRes.rows[0]?.total_jobs);
    const totalCompaniesRaw = Number(totalCompaniesRes.rows[0]?.total_companies);

    if (!Number.isFinite(totalJobsRaw) || !Number.isFinite(totalCompaniesRaw)) {
      throw new Error("No se obtuvieron resultados válidos de la base de datos");
    }

    return {
      totalJobs: totalJobsRaw,
      totalCompanies: totalCompaniesRaw,
    };
  } catch (error) {
    console.error("Error cargando estadísticas sobre-nosotros:", error);
    return { totalJobs: null, totalCompanies: null };
  } finally {
    client.release();
  }
}

export async function generateMetadata(): Promise<Metadata> {
  const title = "Sobre Nosotros y Cómo Funciona";
  const description = "Conoce al creador de Portal Trabajo IT, nuestro flujo técnico de datos automatizado y nuestro compromiso E-E-A-T con la transparencia y calidad del empleo tecnológico.";
  const canonicalUrl = `${BASE_URL}/sobre-nosotros`;

  return {
    title,
    description,
    alternates: {
      canonical: canonicalUrl,
    },
    openGraph: {
      title,
      description,
      url: canonicalUrl,
    }
  };
}

export default async function SobreNosotrosPage() {
  const stats = await getPortalStats();

  const breadcrumbItems = [
    { label: 'Inicio', href: '/' },
    { label: 'Sobre Nosotros' }
  ];

  return (
    <div className="wrap py-8 max-w-4xl">
      <Breadcrumbs items={breadcrumbItems} />

      {/* Hero Header */}
      <div className="text-center md:text-left mb-10 mt-4">
        <h1 className="text-3xl md:text-4xl font-medium text-[var(--text-primary)] mb-4 tracking-[-0.025em]">
          Sobre Nosotros y Cómo Funciona
        </h1>
        <p className="text-[17px] text-[var(--text-secondary)] max-w-2xl leading-[1.6]">
          Descubre el propósito detrás de Portal Trabajo IT, las tecnologías que lo sustentan y el proceso técnico diario para mantener la información más limpia y transparente del sector.
        </p>
      </div>

      {/* Stats Dashboard */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 mb-10">
        <div className="ledger-card p-6">
          <span className="text-3xl font-medium text-[var(--text-primary)] tabular-nums block mb-1">
            {stats.totalJobs !== null ? stats.totalJobs.toLocaleString('es-ES') : 'En actualización'}
          </span>
          <span className="font-mono text-[13px] text-[var(--accent-primary)] font-medium uppercase tracking-[0.04em]">Ofertas Activas</span>
        </div>
        <div className="ledger-card p-6">
          <span className="text-3xl font-medium text-[var(--text-primary)] tabular-nums block mb-1">
            {stats.totalCompanies !== null ? stats.totalCompanies.toLocaleString('es-ES') : 'En actualización'}
          </span>
          <span className="font-mono text-[13px] text-[var(--accent-primary)] font-medium uppercase tracking-[0.04em]">Empresas Indexadas</span>
        </div>
        <div className="ledger-card p-6">
          <span className="text-3xl font-medium text-[var(--text-primary)] tabular-nums block mb-1">Cada 4 Horas</span>
          <span className="font-mono text-[13px] text-[var(--accent-primary)] font-medium uppercase tracking-[0.04em]">Ciclo de Actualización</span>
        </div>
      </div>

      {/* Main Content Layout */}
      <div className="ledger-card p-6 md:p-10 space-y-10 text-[var(--text-secondary)]">

        {/* Section 1: Mission */}
        <section className="space-y-4">
          <h2 className="text-2xl font-medium text-[var(--text-primary)]">Nuestra Misión: Transparencia y Eficiencia</h2>
          <p className="text-[16px] leading-[1.7]">
            Portal Trabajo IT nació con la vocación de mitigar la fragmentación extrema y la falta de claridad en el mercado del empleo tecnológico en España. Los profesionales de software pierden valiosas horas diarias navegando por portales saturados de spam, ofertas de empleo obsoletas o descripciones salariales ambiguas.
          </p>
          <p className="text-[16px] leading-[1.7]">
            Nuestra meta es consolidar un agregador especializado, deduplicado y enriquecido con métricas de mercado reales, de forma que buscar tu siguiente oportunidad en tecnología sea un proceso directo, limpio y eficiente.
          </p>
        </section>

        {/* Section 2: Creator E-E-A-T */}
        <section id="raul-m" className="space-y-4 border-t border-[var(--border-subtle)] pt-8 scroll-mt-24">
          <h2 className="text-2xl font-medium text-[var(--text-primary)]">Creador y Fundador: Raúl M.</h2>
          <p className="text-[16px] leading-[1.7]">
            Detrás de Portal Trabajo IT se encuentra <strong>Raúl M.</strong>, estudiante de Ingeniería Informática y desarrollador de software. Apasionado por la automatización de procesos, el desarrollo web y el análisis de datos, Raúl diseñó e implementó este portal como un proyecto independiente para aplicar sus conocimientos prácticos en un entorno real.
          </p>
          <p className="text-[16px] leading-[1.7]">
            Frustrado al buscar sus primeras ofertas y prácticas por la fragmentación del mercado y la falta de transparencia en los salarios de las vacantes en España, decidió crear una herramienta que limpiara el spam, unificara las fuentes y aportara estadísticas salariales fiables para toda la comunidad tecnológica.
          </p>
          <div className="bg-[var(--bg-canvas)] p-5 rounded-lg border border-[var(--border-featured)] text-[14px] text-[var(--text-primary)] space-y-2">
            <p className="font-medium">Compromiso Técnico y de Calidad Editorial:</p>
            <ul className="list-disc pl-4 space-y-1 text-[var(--text-secondary)]">
              <li>Toda guía y artículo sobre carreras, entrevistas y lenguajes es supervisado y redactado por profesionales de software activos.</li>
              <li>Las guías fiscales y laborales son revisadas periódicamente contra las directivas vigentes de la Agencia Tributaria en España.</li>
              <li>Las estadísticas salariales que mostramos son 100% transparentes, calculadas mediante percentiles reales sobre la base de datos de ofertas recopiladas.</li>
            </ul>
          </div>
          <div id="equipo-editorial" className="pt-4 grid grid-cols-1 md:grid-cols-2 gap-4 scroll-mt-24">
            <div id="ana-garcia" className="p-4 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] scroll-mt-24 space-y-1">
              <p className="font-medium text-[var(--text-primary)] m-0">Ana García</p>
              <p className="text-[13px] text-[var(--accent-primary)] font-medium m-0">Analista de Mercado Laboral IT</p>
              <p className="text-[13px] text-[var(--text-secondary)] m-0">Revisión editorial de estudios salariales y tendencias de contratación tecnológica en España.</p>
            </div>
            <div id="carlos-ruiz" className="p-4 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] scroll-mt-24 space-y-1">
              <p className="font-medium text-[var(--text-primary)] m-0">Carlos Ruiz</p>
              <p className="text-[13px] text-[var(--accent-primary)] font-medium m-0">Especialista en DevOps y Cloud</p>
              <p className="text-[13px] text-[var(--text-secondary)] m-0">Colaborador técnico en guías de infraestructura, Kubernetes, CI/CD y arquitectura backend.</p>
            </div>
          </div>
        </section>

        {/* Section 3: Data flow */}
        <section className="space-y-6 border-t border-[var(--border-subtle)] pt-8">
          <h2 className="text-2xl font-medium text-[var(--text-primary)]">¿Cómo funciona nuestro flujo de datos?</h2>
          <p className="text-[16px] leading-[1.7]">
            Para garantizar que el portal muestre información fresca y libre de redundancias, ejecutamos una secuencia técnica automatizada cada 4 horas:
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mt-4">
            <div className="p-5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] space-y-2">
              <div className="flex items-center gap-2.5">
                <span className="flex items-center justify-center w-6 h-6 rounded-full bg-[var(--bg-subtle)] text-[var(--accent-primary)] font-mono font-medium text-[13px]">1</span>
                <h4 className="font-medium text-[var(--text-primary)] text-[15px]">Ingesta de Fuentes</h4>
              </div>
              <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed">
                Rastreamos más de una decena de fuentes y bolsas de empleo nacionales e internacionales filtrando únicamente vacantes del sector informático y tecnológico.
              </p>
            </div>

            <div className="p-5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] space-y-2">
              <div className="flex items-center gap-2.5">
                <span className="flex items-center justify-center w-6 h-6 rounded-full bg-[var(--bg-subtle)] text-[var(--accent-primary)] font-mono font-medium text-[13px]">2</span>
                <h4 className="font-medium text-[var(--text-primary)] text-[15px]">Deduplicación Estricta</h4>
              </div>
              <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed">
                Filtramos ofertas repetidas comparando de forma semántica y estructural el contenido de las vacantes. De este modo, solo visualizas la oferta original de la empresa.
              </p>
            </div>

            <div className="p-5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] space-y-2">
              <div className="flex items-center gap-2.5">
                <span className="flex items-center justify-center w-6 h-6 rounded-full bg-[var(--bg-subtle)] text-[var(--accent-primary)] font-mono font-medium text-[13px]">3</span>
                <h4 className="font-medium text-[var(--text-primary)] text-[15px]">Categorización por IA y Regex</h4>
              </div>
              <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed">
                Clasificamos las ofertas por stack (React, Node, Python, Cloud...) y seniority (Junior, Mid, Senior, Lead), permitiéndote realizar búsquedas granulares y precisas.
              </p>
            </div>

            <div className="p-5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] space-y-2">
              <div className="flex items-center gap-2.5">
                <span className="flex items-center justify-center w-6 h-6 rounded-full bg-[var(--bg-subtle)] text-[var(--accent-primary)] font-mono font-medium text-[13px]">4</span>
                <h4 className="font-medium text-[var(--text-primary)] text-[15px]">Extracción Salarial</h4>
              </div>
              <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed">
                Normalizamos los salarios expresados en la oferta para actualizar la Calculadora de Salarios, ofreciendo referencias reales de percentiles del mercado de trabajo.
              </p>
            </div>
          </div>
        </section>

        {/* Section 4: Contact/CTA */}
        <section className="bg-[var(--bg-canvas)] p-6 md:p-8 rounded-lg border border-[var(--border-featured)] flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-1">
            <h4 className="font-medium text-[var(--text-primary)] text-base">¿Tienes dudas o sugerencias?</h4>
            <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed">
              Si quieres que indexemos tu bolsa de empleo, si organizas una comunidad técnica o si tienes dudas sobre nuestra política de datos, escríbenos directamente.
            </p>
          </div>
          <Link
            href="/contacto"
            className="btn-primary shrink-0 inline-flex items-center justify-center min-h-[44px] px-6 text-[14px] font-medium"
          >
            Ponte en Contacto
          </Link>
        </section>

      </div>
    </div>
  );
}
