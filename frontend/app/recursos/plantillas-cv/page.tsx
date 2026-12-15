import React from 'react';
import { Metadata } from 'next';
import Link from 'next/link';
import AdBanner from '@/components/AdBanner';
import StickyDesktopAd from '@/components/StickyDesktopAd';
import Breadcrumbs from '@/components/Breadcrumbs';
import { BASE_URL , safeJsonLdString } from '@/lib/constants';

export const revalidate = 86400; // Cache 24h

type Props = {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
};

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const resolvedSearchParams = await searchParams;
  const lang = resolvedSearchParams.lang === 'en' ? 'en' : 'es';
  const isEnglish = lang === 'en';

  const title = isEnglish 
    ? 'Free ATS-Friendly Tech Resume Templates' 
    : 'Plantillas de CV para Programadores Gratis (Formato ATS)';

  const description = isEnglish
    ? 'Download free professional developer resume templates designed specifically to pass automatic recruiter ATS scanners.'
    : 'Descarga gratis plantillas profesionales de currículum para programadores e ingenieros de software, diseñadas para pasar filtros ATS.';

  const canonicalUrl = `${BASE_URL}/recursos/plantillas-cv${isEnglish ? '?lang=en' : ''}`;

  return {
    title: isEnglish ? { absolute: `${title} | IT Job Portal` } : title,
    description,
    alternates: {
      canonical: canonicalUrl,
      languages: {
        'es-ES': `${BASE_URL}/recursos/plantillas-cv`,
        'en': `${BASE_URL}/recursos/plantillas-cv?lang=en`,
        'x-default': `${BASE_URL}/recursos/plantillas-cv`,
      }
    }
  };
}

export default async function PlantillasCvPage({ searchParams }: Props) {
  const resolvedSearchParams = await searchParams;
  const lang = resolvedSearchParams.lang === 'en' ? 'en' : 'es';
  const isEnglish = lang === 'en';

  const howToSchema = {
    "@context": "https://schema.org",
    "@type": "HowTo",
    "name": isEnglish ? "How to Create an ATS-Friendly Tech Resume" : "Cómo Crear un CV de Programador Compatible con ATS",
    "description": isEnglish
      ? "Step-by-step instructions to design a technical resume that passes recruiter screening systems."
      : "Pasos recomendados para estructurar y formatear un currículum tecnológico que supere los filtros automáticos ATS.",
    "step": [
      {
        "@type": "HowToStep",
        "name": isEnglish ? "Use a Single-Column Layout" : "Usar Layout de Una Columna",
        "text": isEnglish 
          ? "ATS parsers read left-to-right and top-to-bottom. Avoid multiple sidebars."
          : "Diseña tu CV en una sola columna para que los robots rastreadores no mezclen el contenido de forma lateral.",
        "url": `${BASE_URL}/recursos/plantillas-cv#step1`
      },
      {
        "@type": "HowToStep",
        "name": isEnglish ? "Keep Text Plain and Standard" : "Usar Texto Plano Legible",
        "text": isEnglish 
          ? "Use standard fonts like Calibri or Arial, avoiding complex graphical text elements."
          : "Usa fuentes tipográficas estándar y evita tablas, cajas de texto cruzadas o gráficos complejos.",
        "url": `${BASE_URL}/recursos/plantillas-cv#step2`
      },
      {
        "@type": "HowToStep",
        "name": isEnglish ? "Integrate Contextual Keywords" : "Integrar Palabras Clave de la Oferta",
        "text": isEnglish 
          ? "Include the exact names of technologies mentioned in the job description."
          : "Añade las tecnologías exactas (ej. React, Python) tal y como aparecen descritas en la oferta de empleo.",
        "url": `${BASE_URL}/recursos/plantillas-cv#step3`
      },
      {
        "@type": "HowToStep",
        "name": isEnglish ? "Avoid Skill Progress Bars" : "Evitar Barras de Nivel Gráficas",
        "text": isEnglish 
          ? "Don't state skills in percentage bars like React: 80%. List years of hands-on experience instead."
          : "No uses porcentajes gráficos para puntuar tus stacks (ej. React: 80%). Especifica tus años de experiencia reales.",
        "url": `${BASE_URL}/recursos/plantillas-cv#step4`
      }
    ]
  };

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] pb-16">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(howToSchema) }}
      />
      {/* Hero */}
      <div className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] py-12 px-4">
        <div className="wrap">
          <span className="inline-flex items-center px-3 py-1 rounded-md bg-[var(--bg-subtle)] border border-[var(--border-subtle)] font-mono text-[13px] font-medium text-[var(--accent-primary)] uppercase tracking-[0.04em] mb-4">
            {isEnglish ? 'Recruiter-Approved ATS Format' : 'Formato Profesional Aprobado por Recruiters'}
          </span>
          <h1 className="text-3xl md:text-4xl font-medium mb-3 tracking-[-0.025em] leading-tight text-[var(--text-primary)]">
            {isEnglish ? 'ATS-Optimized Resume Templates' : 'Plantillas de CV para Programadores'}
          </h1>
          <p className="text-[var(--text-secondary)] text-[17px] max-w-2xl leading-[1.6]">
            {isEnglish 
              ? 'Download our free templates designed to pass automated screening filters and secure more interviews.'
              : 'Descarga nuestras plantillas profesionales gratuitas, diseñadas en base a las mejores prácticas para superar filtros ATS automáticos.'}
          </p>
        </div>
      </div>

      <div className="wrap pt-6">
        <Breadcrumbs items={[
          { label: isEnglish ? 'Home' : 'Inicio', href: isEnglish ? '/en' : '/' },
          { label: isEnglish ? 'Resources' : 'Recursos', href: '/recursos' },
          { label: isEnglish ? 'Resume Templates' : 'Plantillas de CV' }
        ]} />
      </div>

      <div className="wrap py-8 grid grid-cols-1 lg:grid-cols-3 gap-8">
        
        {/* Columna Principal */}
        <div className="lg:col-span-2 space-y-8">
          
          <AdBanner variant="inline" />

          {/* Guía ATS */}
          <div className="ledger-card p-6 md:p-8 space-y-4">
            <h2 className="text-xl font-medium text-[var(--text-primary)] border-b border-[var(--border-subtle)] pb-3">
              {isEnglish ? 'What is an ATS-Friendly Resume and Why Do You Need One?' : '¿Qué es un CV compatible con ATS y por qué lo necesitas?'}
            </h2>
            <div className="text-[var(--text-secondary)] text-[16px] leading-[1.7] space-y-3">
              <p>
                {isEnglish
                  ? 'Applicant Tracking Systems (ATS) are automated screening tools used by tech recruiters and fast-growing startups to parse and rank incoming resumes.'
                  : 'Los ATS (Applicant Tracking Systems) son sistemas informáticos que los reclutadores de las grandes empresas tecnológicas en España (y startups de rápido crecimiento) utilizan para automatizar y filtrar las candidaturas de empleo.'}
              </p>
              <p>
                {isEnglish
                  ? 'Multi-column layouts, tables, decorative graphics, and percentage skill bars frequently break automated text extraction before a human engineer reviews your application.'
                  : 'Casi el 70% de los CVs en formato PDF son descartados de forma automática por robots de cribado antes de que un ser humano llegue a leerlos, debido a layouts complejos con múltiples columnas, tablas, barras de progreso de habilidades gráficas o formatos de archivo ilegibles para el parser del sistema.'}
              </p>
              <h3 className="font-mono text-[13px] font-medium text-[var(--text-primary)] pt-2 uppercase tracking-[0.04em]">
                {isEnglish ? 'Key principles for a clean technical CV:' : 'Claves para un currículum técnico perfecto:'}
              </h3>
              <ul className="list-disc pl-5 space-y-1.5">
                <li id="step1">
                  <strong>{isEnglish ? 'Single-column layout:' : 'Layout de una sola columna:'}</strong>{' '}
                  {isEnglish
                    ? 'ATS parsers read cleanly top-to-bottom without mixing sidebar fields.'
                    : 'Los parsers leen de arriba a abajo y de izquierda a derecha. Las columnas cruzadas rompen la lógica de lectura.'}
                </li>
                <li id="step2">
                  <strong>{isEnglish ? 'Standard readable text:' : 'Texto plano legible:'}</strong>{' '}
                  {isEnglish
                    ? 'Avoid nested text boxes or tables. Stick to clean system fonts such as Inter, Arial, or Calibri.'
                    : 'Evita cajas de texto y gráficos. Usa tipografía estándar (Arial, Calibri o Inter).'}
                </li>
                <li id="step3">
                  <strong>{isEnglish ? 'Contextual stack keywords:' : 'Palabras clave contextuales:'}</strong>{' '}
                  {isEnglish
                    ? 'Include exact technology names matching the job description.'
                    : 'Integra los nombres de las tecnologías tal cual aparecen en la descripción de la oferta.'}
                </li>
                <li id="step4">
                  <strong>{isEnglish ? 'No percentage skill bars:' : 'Sin barras de nivel de habilidad:'}</strong>{' '}
                  {isEnglish
                    ? 'Avoid visual gauges like "React: 80%". State measurable impact and hands-on years instead.'
                    : 'No uses porcentajes gráficos para puntuar tus stacks (ej. React: 80%). Especifica tus años de experiencia práctica.'}
                </li>
              </ul>
            </div>
          </div>

          {/* Listado de Plantillas descargables */}
          <div className="space-y-6">
            <h2 className="text-xl font-medium text-[var(--text-primary)]">
              {isEnglish ? 'Free Downloadable Templates' : 'Plantillas Gratuitas para Descargar'}
            </h2>
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {[
                {
                  title: isEnglish ? 'Minimalist ATS Developer CV' : 'Plantilla de CV Minimalista ATS',
                  desc: isEnglish
                    ? 'Clean single-column format suited for Backend, Frontend, and Fullstack roles.'
                    : 'El diseño limpio definitivo de una sola columna recomendado por Google y Amazon. Ideal para desarrolladores de cualquier nivel.',
                  format: 'PDF / Word (.docx)',
                  href: '/descargas/plantilla_cv_minimalista_it.docx',
                },
                {
                  title: isEnglish ? 'Cloud & Data Engineering CV' : 'Plantilla para Ingenieros de Datos / Cloud',
                  desc: isEnglish
                    ? 'Structured layout highlighting cloud certifications, distributed architecture, and data stacks.'
                    : 'Estructurada para dar visibilidad clara a las certificaciones cloud, arquitecturas complejas y herramientas de datos.',
                  format: 'PDF / Word (.docx)',
                  href: '/descargas/plantilla_cv_cloud_data.docx',
                }
              ].map((tpl) => (
                <div key={tpl.title} className="ledger-card p-6 flex flex-col justify-between h-full">
                  <div className="space-y-2.5">
                    <span className="font-mono text-[13px] font-medium text-[var(--text-muted)] uppercase tracking-[0.04em] bg-[var(--bg-subtle)] px-2.5 py-0.5 rounded inline-block">
                      {tpl.format}
                    </span>
                    <h3 className="font-medium text-[var(--text-primary)] text-base">{tpl.title}</h3>
                    <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed">{tpl.desc}</p>
                  </div>
                  <div className="pt-4">
                    <a 
                      href={tpl.href} 
                      download 
                      className="btn-primary w-full min-h-[44px] flex items-center justify-center px-4 text-[14px] font-medium cursor-pointer"
                    >
                      {isEnglish ? 'Download Free Template' : 'Descargar Plantilla Gratis'}
                    </a>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <AdBanner variant="multiplex" />

        </div>

        {/* Barra Lateral */}
        <div className="lg:col-span-1 space-y-6">
          
          <div className="ledger-card border-l-2 border-l-[var(--accent-primary)] p-6 space-y-3">
            <h3 className="font-medium text-[var(--text-primary)] text-[15px]">
              {isEnglish ? 'Want tailored tech job alerts?' : '¿Quieres recibir ofertas adaptadas a tu perfil?'}
            </h3>
            <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed">
              {isEnglish
                ? 'Join our weekly newsletter for curated roles with transparent salary bands.'
                : 'Únete a nuestra newsletter semanal y recibe vacantes de empleo con salarios visibles acordes a tu currículum.'}
            </p>
            <Link 
              href="/newsletter"
              className="btn-primary flex items-center justify-center w-full min-h-[44px] px-4 text-[14px] font-medium"
            >
              {isEnglish ? 'Subscribe to Newsletter →' : 'Suscribirme al Boletín →'}
            </Link>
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
