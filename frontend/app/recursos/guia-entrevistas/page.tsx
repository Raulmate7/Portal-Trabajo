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
    ? 'Technical Interview Preparation Guide' 
    : 'Guía de Preparación para Entrevistas Técnicas IT';

  const description = isEnglish
    ? 'Comprehensive roadmap to prepare for live coding, system design, and behavioral tech interviews in Spain.'
    : 'Guía completa con trucos, fases de reclutamiento y simulacros para superar con éxito entrevistas de programación y sistemas en España.';

  const canonicalUrl = `${BASE_URL}/recursos/guia-entrevistas${isEnglish ? '?lang=en' : ''}`;

  return {
    title: isEnglish ? { absolute: `${title} | IT Job Portal` } : title,
    description,
    alternates: {
      canonical: canonicalUrl,
      languages: {
        'es-ES': `${BASE_URL}/recursos/guia-entrevistas`,
        'en': `${BASE_URL}/recursos/guia-entrevistas?lang=en`,
        'x-default': `${BASE_URL}/recursos/guia-entrevistas`,
      }
    }
  };
}

export default async function GuiaEntrevistasPage({ searchParams }: Props) {
  const resolvedSearchParams = await searchParams;
  const lang = resolvedSearchParams.lang === 'en' ? 'en' : 'es';
  const isEnglish = lang === 'en';

  const howToSchema = {
    "@context": "https://schema.org",
    "@type": "HowTo",
    "name": isEnglish ? "How to Prepare for a Technical Software Interview" : "Cómo Preparar una Entrevista Técnica de Software",
    "description": isEnglish 
      ? "Step-by-step roadmap to successfully pass developer recruitment phases."
      : "Fases y pasos recomendados para superar con éxito las entrevistas de empleo tecnológico en España.",
    "step": [
      {
        "@type": "HowToStep",
        "name": "Screening Call",
        "text": isEnglish 
          ? "Initial HR call to validate CV alignment, cultural fit, and salary range expectations."
          : "Filtro inicial de recursos humanos de 15-20 minutos para validar encaje cultural básico y expectativas de sueldo.",
        "url": `${BASE_URL}/recursos/guia-entrevistas#step1`
      },
      {
        "@type": "HowToStep",
        "name": isEnglish ? "Technical Test" : "Prueba Técnica",
        "text": isEnglish 
          ? "Practical developer skill assessment, either live coding (algorithms) or take-home project."
          : "Evaluación práctica de habilidades de desarrollo mediante ejercicios de algoritmos en vivo o un proyecto para hacer en casa.",
        "url": `${BASE_URL}/recursos/guia-entrevistas#step2`
      },
      {
        "@type": "HowToStep",
        "name": "System Design",
        "text": isEnglish 
          ? "Architecture interview focused on scaling systems (e.g. databases, caches, queues)."
          : "Entrevista de arquitectura y escalabilidad de sistemas (bases de datos, cachés, colas) para perfiles mid/senior.",
        "url": `${BASE_URL}/recursos/guia-entrevistas#step3`
      },
      {
        "@type": "HowToStep",
        "name": isEnglish ? "Behavioral Interview" : "Entrevista Conductual",
        "text": isEnglish 
          ? "HR interview evaluating conflict resolution and team fit using the STAR method."
          : "Evaluación final de habilidades blandas y resolución de conflictos utilizando la metodología STAR.",
        "url": `${BASE_URL}/recursos/guia-entrevistas#step4`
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
            {isEnglish ? 'Master the Hiring Process' : 'Domina el Proceso de Selección'}
          </span>
          <h1 className="text-3xl md:text-4xl font-medium mb-3 tracking-[-0.025em] leading-tight text-[var(--text-primary)]">
            {isEnglish ? 'Technical Interview Guide' : 'Guía de Entrevistas Técnicas IT'}
          </h1>
          <p className="text-[var(--text-secondary)] text-[17px] max-w-2xl leading-[1.6]">
            {isEnglish 
              ? 'Learn the step-by-step process of engineering recruitment in Spain and how to ace every evaluation.'
              : 'Descubre las fases habituales de contratación en el sector tecnológico y cómo superar cada evaluación.'}
          </p>
        </div>
      </div>

      <div className="wrap pt-6">
        <Breadcrumbs items={[
          { label: isEnglish ? 'Home' : 'Inicio', href: isEnglish ? '/en' : '/' },
          { label: isEnglish ? 'Resources' : 'Recursos', href: '/recursos' },
          { label: isEnglish ? 'Interview Guide' : 'Guía de Entrevistas' }
        ]} />
      </div>

      <div className="wrap py-8 grid grid-cols-1 lg:grid-cols-3 gap-8">
        
        {/* Columna Principal */}
        <div className="lg:col-span-2 space-y-8">
          
          <AdBanner variant="inline" />

          {/* Fases del Proceso */}
          <div className="ledger-card p-6 md:p-8 space-y-4">
            <h2 className="text-xl font-medium text-[var(--text-primary)] border-b border-[var(--border-subtle)] pb-3">
              {isEnglish ? 'The 4 Stages of a Software Engineering Interview' : 'Las 4 Fases de una Entrevista de Ingeniería de Software'}
            </h2>
            
            <div className="space-y-6 text-[16px] leading-[1.7] text-[var(--text-secondary)]">
              <div id="step1">
                <h3 className="font-medium text-[var(--text-primary)] text-base">
                  {isEnglish ? '1. Screening Call (Initial HR Filter)' : '1. Screening Call (Filtro Inicial de RRHH)'}
                </h3>
                <p className="mt-1">
                  {isEnglish
                    ? 'A short 15–20 minute phone or video call to validate your resume, basic team fit, and salary expectations. Tip: ask for the budgeted salary band instead of sharing an exact anchor figure first.'
                    : 'Una llamada telefónica o videollamada corta (15-20 min) para validar tu currículum, encaje cultural básico y tus expectativas salariales. Consejo: no facilites un número exacto en esta fase; desvía la pregunta hacia la banda presupuestada.'}
                </p>
              </div>
              
              <div id="step2">
                <h3 className="font-medium text-[var(--text-primary)] text-base">
                  {isEnglish ? '2. Technical Assessment (Live Coding / Take-home)' : '2. Prueba Técnica (Live Coding / Take-home Assignment)'}
                </h3>
                <p className="mt-1">
                  {isEnglish
                    ? 'Practical evaluation of coding, testing, and debugging skills via live pair-programming or a bounded take-home assignment with clear acceptance criteria.'
                    : 'Evaluación de tus habilidades de desarrollo prácticos. Puede ser una prueba interactiva en vivo (tipo HackerRank o LeetCode con algoritmos) o un pequeño proyecto para resolver en casa en un par de días (Take-home).'}
                </p>
              </div>

              <div id="step3">
                <h3 className="font-medium text-[var(--text-primary)] text-base">
                  {isEnglish ? '3. System Design Interview' : '3. Entrevista de System Design (Diseño de Sistemas)'}
                </h3>
                <p className="mt-1">
                  {isEnglish
                    ? 'Standard for Mid and Senior roles. Expect to architect scalable services—covering data modeling, caching, message queues, observability, and trade-offs.'
                    : 'Común para puestos Mid y Senior. Te pedirán diseñar la arquitectura de un sistema a gran escala (ej: "diseña un clon de Twitter o una pasarela de reservas"). Se evalúa tu capacidad de abstracción, uso de bases de datos, cachés y colas.'}
                </p>
              </div>

              <div id="step4">
                <h3 className="font-medium text-[var(--text-primary)] text-base">
                  {isEnglish ? '4. Behavioral & Culture Interview' : '4. Entrevista Conductual (Behavioral Interview)'}
                </h3>
                <p className="mt-1">
                  {isEnglish
                    ? 'Evaluates collaboration, ownership, and conflict resolution. Structure real examples from past projects using the STAR framework (Situation, Task, Action, Result).'
                    : 'Para evaluar tu encaje en el equipo y cómo resuelves conflictos interpersonales. Utiliza la metodología STAR (Situación, Tarea, Acción, Resultado) para estructurar tus respuestas y anécdotas profesionales del pasado.'}
                </p>
              </div>
            </div>
          </div>

          {/* CTA al Banco de Preguntas */}
          <div className="ledger-card border-l-2 border-l-[var(--accent-primary)] p-6 md:p-8 text-center space-y-4">
            <h3 className="text-xl font-medium text-[var(--text-primary)]">
              {isEnglish ? 'Practice with our Technical Question Bank' : 'Practica hoy mismo con nuestro banco de preguntas'}
            </h3>
            <p className="text-[15px] text-[var(--text-secondary)] max-w-xl mx-auto leading-relaxed">
              {isEnglish
                ? 'Explore curated interview questions and step-by-step senior engineer answers across the main stacks.'
                : 'Hemos preparado listados de preguntas frecuentes con respuestas completas redactadas paso a paso por ingenieros senior para las principales tecnologías.'}
            </p>
            <div className="pt-2">
              <Link 
                href="/entrevistas"
                className="btn-primary inline-flex items-center justify-center min-h-[44px] px-6 text-[14px] font-medium"
              >
                {isEnglish ? 'Open Question Bank →' : 'Ver Banco de Preguntas y Respuestas →'}
              </Link>
            </div>
          </div>

          <AdBanner variant="multiplex" />

        </div>

        {/* Barra Lateral */}
        <div className="lg:col-span-1 space-y-6">
          
          <div className="ledger-card p-6 space-y-4">
            <h3 className="font-medium text-[var(--text-primary)] text-[15px]">
              {isEnglish ? 'Recommended Resources' : 'Recursos recomendados'}
            </h3>
            <div className="flex flex-col gap-2 text-[14px] font-medium">
              <Link href={isEnglish ? '/recursos/plantillas-cv?lang=en' : '/recursos/plantillas-cv'} className="link-arrow min-h-[44px] flex items-center">
                {isEnglish ? 'Download ATS Resume Templates' : 'Descargar Plantilla de CV (ATS)'}
              </Link>
              <Link href={isEnglish ? '/recursos/portfolio?lang=en' : '/recursos/portfolio'} className="link-arrow min-h-[44px] flex items-center">
                {isEnglish ? 'GitHub Portfolio Guide' : 'Guía de Portfolio en GitHub'}
              </Link>
              <Link href={isEnglish ? '/salarios?lang=en' : '/salarios'} className="link-arrow min-h-[44px] flex items-center">
                {isEnglish ? 'Check IT Salary Benchmarks' : 'Consultar Banda Salarial IT'}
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
