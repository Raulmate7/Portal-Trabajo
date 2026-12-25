import React from 'react';
import { Metadata } from 'next';
import Link from 'next/link';
import AdBanner from '@/components/AdBanner';
import StickyDesktopAd from '@/components/StickyDesktopAd';
import Breadcrumbs from '@/components/Breadcrumbs';
import { BASE_URL , safeJsonLdString } from '@/lib/constants';
import { getIndexableSalaryPathsSet } from '@/lib/salarios';

export const revalidate = 86400; // Cache 24h

type Props = {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
};

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const resolvedSearchParams = await searchParams;
  const lang = resolvedSearchParams.lang === 'en' ? 'en' : 'es';
  const isEnglish = lang === 'en';

  const currentYear = new Date().getFullYear();
  const title = isEnglish
    ? `IT Salary Guide Spain [${currentYear}] | Tech Compensation Roadmap`
    : `Guía de Salarios IT en España [${currentYear}] | Informe de Remuneración Tech`;

  const description = isEnglish
    ? 'Complete salary guide for software developers in Spain. Average compensation by role, experience level (Junior, Mid, Senior), and remote vs on-site.'
    : 'Guía salarial completa para desarrolladores de software en España. Retribuciones medias por rol, nivel de experiencia (Junior, Mid, Senior) y modalidad de trabajo.';

  const canonicalUrl = `${BASE_URL}/recursos/guia-salarios-it`;

  return {
    title,
    description,
    alternates: {
      canonical: canonicalUrl,
      languages: {
        'es-ES': `${BASE_URL}/recursos/guia-salarios-it`,
        'x-default': `${BASE_URL}/recursos/guia-salarios-it`,
      }
    }
  };
}

export default async function GuiaSalariosITPage({ searchParams }: Props) {
  const resolvedSearchParams = await searchParams;
  const lang = resolvedSearchParams.lang === 'en' ? 'en' : 'es';
  const isEnglish = lang === 'en';
  const indexableSalaryPaths = await getIndexableSalaryPathsSet();
  const quickSalaryLinks = [
    { href: '/salarios/react/madrid', es: 'Salario React en Madrid', en: 'React Salary in Madrid' },
    { href: '/salarios/node/remoto', es: 'Salario Node.js en Remoto', en: 'Node.js Remote Salary' },
    { href: '/salarios/python/barcelona', es: 'Salario Python en Barcelona', en: 'Python Salary in Barcelona' },
    { href: '/salarios/java/madrid', es: 'Salario Java en Madrid', en: 'Java Salary in Madrid' },
  ].filter((l) => (indexableSalaryPaths === null ? true : indexableSalaryPaths.has(l.href)));

  const currentYear = new Date().getFullYear();
  const articleSchema = {
    "@context": "https://schema.org",
    "@type": "Article",
    "headline": isEnglish ? `Tech Salary Guide in Spain ${currentYear}` : `Guía de Salarios e Informe Retributivo IT en España ${currentYear}`,
    "description": isEnglish
      ? "Comprehensive reference for software engineering compensation in Spain."
      : "Informe de remuneración de referencia para ingenieros de software, DevOps, Data y desarrolladores móviles en España.",
    "author": {
      "@type": "Organization",
      "name": "Portal Trabajo IT",
      "url": BASE_URL
    },
    "publisher": {
      "@type": "Organization",
      "name": "Portal Trabajo IT",
      "logo": {
        "@type": "ImageObject",
        "url": `${BASE_URL}/og-image.png`
      }
    },
    "datePublished": "2026-01-15",
    "dateModified": "2026-07-01"
  };

  const howToSchema = {
    "@context": "https://schema.org",
    "@type": "HowTo",
    "name": isEnglish ? "How to Negotiate Your Tech Salary in Spain" : "Cómo Negociar tu Salario Tecnológico en España",
    "description": isEnglish 
      ? "Strategic steps to prepare and present your salary expectation during recruitment."
      : "Pasos estratégicos para preparar y defender tu horquilla salarial en procesos de selección.",
    "step": [
      {
        "@type": "HowToStep",
        "name": isEnglish ? "Market Research" : "Investigación de Mercado",
        "text": isEnglish
          ? "Check aggregated real salary data by stack and city in the IT Salary Calculator."
          : "Consulta datos agregados reales por tecnología y ciudad en la Calculadora de Salarios IT.",
        "url": `${BASE_URL}/recursos/guia-salarios-it#step1`
      },
      {
        "@type": "HowToStep",
        "name": isEnglish ? "Quantify Impact" : "Demostración de Impacto",
        "text": isEnglish
          ? "Prepare concrete metrics from past projects and core engineering competencies."
          : "Prepara métricas cuantitativas de tus proyectos pasados y competencias clave.",
        "url": `${BASE_URL}/recursos/guia-salarios-it#step2`
      },
      {
        "@type": "HowToStep",
        "name": isEnglish ? "Define Gross Range" : "Definición de Rango Bruto",
        "text": isEnglish
          ? "Set your minimum acceptable floor and target band before the screening call."
          : "Establece tu banda mínima aceptable y tu objetivo óptimo antes de la llamada de filtro.",
        "url": `${BASE_URL}/recursos/guia-salarios-it#step3`
      }
    ]
  };

  const salaryData = [
    { role: 'Backend Developer (Node / Java / Python)', junior: '24.000€ - 30.000€', mid: '38.000€ - 50.000€', senior: '55.000€ - 75.000€' },
    { role: 'Frontend Developer (React / Angular / Vue)', junior: '22.000€ - 28.000€', mid: '35.000€ - 46.000€', senior: '50.000€ - 68.000€' },
    { role: 'Fullstack Developer', junior: '25.000€ - 32.000€', mid: '40.000€ - 52.000€', senior: '58.000€ - 78.000€' },
    { role: 'DevOps & Cloud Engineer (AWS / K8s)', junior: '28.000€ - 36.000€', mid: '45.000€ - 60.000€', senior: '65.000€ - 90.000€' },
    { role: 'Data Scientist & Machine Learning', junior: '26.000€ - 34.000€', mid: '42.000€ - 58.000€', senior: '60.000€ - 85.000€' },
    { role: 'Mobile Developer (Flutter / React Native)', junior: '23.000€ - 30.000€', mid: '36.000€ - 48.000€', senior: '52.000€ - 70.000€' },
  ];

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] pb-16">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(articleSchema) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(howToSchema) }}
      />

      {/* Hero */}
      <div className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] py-12 px-4">
        <div className="wrap">
          <span className="inline-flex items-center px-3 py-1 rounded-md bg-[var(--bg-subtle)] border border-[var(--border-subtle)] font-mono text-[13px] font-medium text-[var(--accent-primary)] uppercase tracking-[0.04em] mb-4">
            {isEnglish ? 'Market Compensation Report' : 'Informe Retributivo de Mercado'}
          </span>
          <h1 className="text-3xl md:text-4xl font-medium mb-3 tracking-[-0.025em] leading-tight text-[var(--text-primary)]">
            {isEnglish ? `IT Salary Guide in Spain (${currentYear})` : 'Guía de Salarios IT en España'}
          </h1>
          <p className="text-[var(--text-secondary)] text-[17px] max-w-2xl leading-[1.6]">
            {isEnglish
              ? 'Explore real gross salary bands by engineering specialization, experience tier, and remote vs on-site modality in Spain.'
              : 'Descubre las bandas salariales reales por especialidad, nivel de experiencia y modalidad de trabajo (remoto vs presencial).'}
          </p>
        </div>
      </div>

      <div className="wrap pt-6">
        <Breadcrumbs items={[
          { label: isEnglish ? 'Home' : 'Inicio', href: isEnglish ? '/en' : '/' },
          { label: isEnglish ? 'Resources' : 'Recursos', href: '/recursos' },
          { label: isEnglish ? 'IT Salary Guide' : 'Guía de Salarios IT' }
        ]} />
      </div>

      <div className="wrap py-8 grid grid-cols-1 lg:grid-cols-3 gap-8">
        
        {/* Columna Principal */}
        <div className="lg:col-span-2 space-y-8">
          
          <AdBanner variant="inline" />

          {/* Tabla Resumen de Salarios */}
          <div className="ledger-card p-6 md:p-8 space-y-4">
            <h2 className="text-xl font-medium text-[var(--text-primary)] border-b border-[var(--border-subtle)] pb-3">
              {isEnglish ? 'Average Salary Bands in Spain (Annual Gross)' : 'Bandas Salariales Medias en España (Bruto Anual)'}
            </h2>
            <p className="text-[14px] text-[var(--text-secondary)] mb-4">
              {isEnglish
                ? 'Benchmarks derived from continuous monitoring of active tech job offers published with salary disclosure.'
                : 'Estadísticas obtenidas a partir del análisis continuado de ofertas de empleo activas en nuestro portal.'}
            </p>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-[14px] border-collapse">
                <thead>
                  <tr className="bg-[var(--bg-subtle)] text-[var(--text-primary)] font-medium border-b border-[var(--border-subtle)]">
                    <th className="p-3.5">{isEnglish ? 'Role / Specialization' : 'Especialidad'}</th>
                    <th className="p-3.5">{isEnglish ? 'Junior (0–2 yrs)' : 'Junior (0-2 años)'}</th>
                    <th className="p-3.5">{isEnglish ? 'Mid (2–5 yrs)' : 'Mid (2-5 años)'}</th>
                    <th className="p-3.5">{isEnglish ? 'Senior (5+ yrs)' : 'Senior (5+ años)'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)] text-[var(--text-secondary)] tabular-nums">
                  {salaryData.map((row, idx) => (
                    <tr key={idx} className="hover:bg-[var(--bg-canvas)] transition-colors">
                      <td className="p-3.5 font-medium text-[var(--text-primary)]">{row.role}</td>
                      <td className="p-3.5">{row.junior}</td>
                      <td className="p-3.5 font-medium text-[var(--accent-primary)]">{row.mid}</td>
                      <td className="p-3.5 font-medium text-[var(--status-emerald)]">{row.senior}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Factores que influyen en el salario */}
          <div className="ledger-card p-6 md:p-8 space-y-4 text-[16px] text-[var(--text-secondary)] leading-[1.7]">
            <h3 className="text-lg font-medium text-[var(--text-primary)] border-b border-[var(--border-subtle)] pb-3">
              {isEnglish ? 'Top 4 Factors Driving Tech Compensation in Spain' : 'Los 4 Factores que Más Incrementan tu Sueldo Tech'}
            </h3>
            
            <div className="space-y-4">
              <div id="step1">
                <h4 className="font-medium text-[var(--text-primary)] text-base">
                  {isEnglish ? '1. Remote International Hiring' : '1. Teletrabajo e Internacionalización'}
                </h4>
                <p className="mt-1">
                  {isEnglish
                    ? 'Foreign companies (US, UK, Germany) hiring remotely in Spain often pay 25% to 50% above domestic market medians.'
                    : 'Las empresas extranjeras (EEUU, Reino Unido, Alemania) que contratan en remoto en España suelen ofrecer retribuciones entre un 25% y un 50% superiores a la media local.'}
                </p>
              </div>

              <div id="step2">
                <h4 className="font-medium text-[var(--text-primary)] text-base">
                  {isEnglish ? '2. Technical English Fluency' : '2. Nivel de Inglés Técnico y Fluidez Hablada'}
                </h4>
                <p className="mt-1">
                  {isEnglish
                    ? 'Strong spoken English unlocks Staff, Principal, and distributed Engineering Lead roles with compensation exceeding 70,000€/year.'
                    : 'Poder participar con fluidez en reuniones técnicas internacionales abre la puerta a posiciones Staff y Lead con sueldos superiores a los 70.000€/año.'}
                </p>
              </div>

              <div id="step3">
                <h4 className="font-medium text-[var(--text-primary)] text-base">
                  {isEnglish ? '3. Cloud & DevOps Specialization' : '3. Especialización en Cloud & DevOps'}
                </h4>
                <p className="mt-1">
                  {isEnglish
                    ? 'Scarcity of engineers experienced in AWS, Kubernetes, and IaC keeps DevOps and SRE bands among the highest in the market.'
                    : 'La escasez de perfiles capaces de diseñar infraestructuras escalables en AWS o Kubernetes mantiene a DevOps e Ingenieros Cloud al frente del ranking salarial.'}
                </p>
              </div>

              <div>
                <h4 className="font-medium text-[var(--text-primary)] text-base">
                  {isEnglish ? '4. Distributed Architecture & System Design' : '4. Arquitectura de Sistemas y System Design'}
                </h4>
                <p className="mt-1">
                  {isEnglish
                    ? 'Hands-on mastery of high-throughput distributed architectures, caching, and fault tolerance separates Senior from Staff compensation bands.'
                    : 'Saber estructurar aplicaciones para millones de usuarios (microservicios, cachés, tolerancia a fallos) es la competencia clave solicitada para bandas Senior.'}
                </p>
              </div>
            </div>
          </div>

          {/* CTA a la Calculadora */}
          <div className="ledger-card border-l-2 border-l-[var(--accent-primary)] p-6 md:p-8 text-center space-y-4">
            <h3 className="text-xl font-medium text-[var(--text-primary)]">
              {isEnglish ? 'Benchmark Your Specific Salary' : 'Calcula tu Salario Específico'}
            </h3>
            <p className="text-[15px] text-[var(--text-secondary)] max-w-xl mx-auto leading-relaxed">
              {isEnglish
                ? 'Filter by exact tech stack, city (or remote), and experience level in our free real-time tool.'
                : 'Filtra por tu tecnología exacta, tu ciudad (o remoto) y tu nivel de experiencia en nuestra herramienta gratuita en tiempo real.'}
            </p>
            <div>
              <Link 
                href="/salarios"
                className="btn-primary inline-flex items-center justify-center min-h-[44px] px-6 text-[14px] font-medium"
              >
                {isEnglish ? 'Open Salary Calculator →' : 'Ir a la Calculadora Salarial →'}
              </Link>
            </div>
          </div>

          <AdBanner variant="multiplex" />

        </div>

        {/* Barra Lateral */}
        <div className="lg:col-span-1 space-y-6">
          <div className="ledger-card p-6 space-y-4">
            <h3 className="font-medium text-[var(--text-primary)] text-[15px]">
              {isEnglish ? 'Quick Benchmarks by City' : 'Accesos Rápidos por Ciudad'}
            </h3>
            <div className="flex flex-col gap-2 text-[14px] font-medium">
              {quickSalaryLinks.map((l) => (
                <Link key={l.href} href={l.href} className="link-arrow min-h-[44px] flex items-center">
                  {isEnglish ? l.en : l.es}
                </Link>
              ))}
              <Link href="/salarios" className="link-arrow min-h-[44px] flex items-center">
                {isEnglish ? 'Full Salary Calculator' : 'Calculadora Salarial Completa'}
              </Link>
              <Link href="/empresas-remotas" className="text-[var(--status-emerald)] hover:underline min-h-[44px] flex items-center">
                {isEnglish ? 'Top Remote Companies' : 'Ranking Empresas Remoto'}
              </Link>
            </div>
          </div>

          <div className="sticky top-24">
            <AdBanner variant="sidebar" enableRefresh={true} />
          </div>
        </div>

      </div>
      <StickyDesktopAd />
    </main>
  );
}
