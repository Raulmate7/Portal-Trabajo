import React from 'react';
import { Metadata } from 'next';
import Link from 'next/link';
import AdBanner from '@/components/AdBanner';
import StickyDesktopAd from '@/components/StickyDesktopAd';
import Breadcrumbs from '@/components/Breadcrumbs';
import { BASE_URL } from '@/lib/constants';

export const revalidate = 86400; // Cache 24h

type Props = {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
};

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const resolvedSearchParams = await searchParams;
  const lang = resolvedSearchParams.lang === 'en' ? 'en' : 'es';
  const isEnglish = lang === 'en';

  const title = isEnglish 
    ? 'How to Create a Developer Portfolio' 
    : 'Cómo crear un Portafolio de Programador Profesional';

  const description = isEnglish
    ? 'Learn how to build a technical portfolio and optimize your GitHub profile to attract tech companies.'
    : 'Guía práctica para construir un portafolio web de desarrollo y optimizar tu cuenta de GitHub para destacar ante recruiters.';

  const canonicalUrl = `${BASE_URL}/recursos/portfolio${isEnglish ? '?lang=en' : ''}`;

  return {
    title: isEnglish ? { absolute: `${title} | IT Job Portal` } : title,
    description,
    alternates: {
      canonical: canonicalUrl,
      languages: {
        'es-ES': `${BASE_URL}/recursos/portfolio`,
        'en': `${BASE_URL}/recursos/portfolio?lang=en`,
        'x-default': `${BASE_URL}/recursos/portfolio`,
      }
    }
  };
}

export default async function PortfolioPage({ searchParams }: Props) {
  const resolvedSearchParams = await searchParams;
  const lang = resolvedSearchParams.lang === 'en' ? 'en' : 'es';
  const isEnglish = lang === 'en';

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] pb-16">
      {/* Hero */}
      <div className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] py-12 px-4">
        <div className="wrap">
          <span className="inline-flex items-center px-3 py-1 rounded-md bg-[var(--bg-subtle)] border border-[var(--border-subtle)] font-mono text-[13px] font-medium text-[var(--accent-primary)] uppercase tracking-[0.04em] mb-4">
            {isEnglish ? 'Personal Brand & Software Engineering' : 'Marca Personal e Ingeniería de Software'}
          </span>
          <h1 className="text-3xl md:text-4xl font-medium mb-3 tracking-[-0.025em] leading-tight text-[var(--text-primary)]">
            {isEnglish ? 'GitHub & Developer Portfolio' : 'Portfolio de Programador en GitHub'}
          </h1>
          <p className="text-[var(--text-secondary)] text-[17px] max-w-2xl leading-[1.6]">
            {isEnglish 
              ? 'Stand out by demonstrating your coding standards, documentation quality, and real projects.'
              : 'Destaca de forma masiva demostrando tu nivel de código, calidad de documentación y proyectos reales.'}
          </p>
        </div>
      </div>

      <div className="wrap pt-6">
        <Breadcrumbs items={[
          { label: isEnglish ? 'Home' : 'Inicio', href: isEnglish ? '/en' : '/' },
          { label: isEnglish ? 'Resources' : 'Recursos', href: '/recursos' },
          { label: isEnglish ? 'Developer Portfolio' : 'Portfolio de Programador' }
        ]} />
      </div>

      <div className="wrap py-8 grid grid-cols-1 lg:grid-cols-3 gap-8">
        
        {/* Columna Principal */}
        <div className="lg:col-span-2 space-y-8">
          
          <AdBanner variant="inline" />

          {/* Guía Rápida */}
          <div className="ledger-card p-6 md:p-8 space-y-4">
            <h2 className="text-xl font-medium text-[var(--text-primary)] border-b border-[var(--border-subtle)] pb-3">
              {isEnglish ? 'The 3 Key Pillars of a High-Signal Developer Portfolio' : 'Los 3 Componentes Clave de un Portfolio de Calidad'}
            </h2>
            
            <div className="space-y-6 text-[16px] leading-[1.7] text-[var(--text-secondary)]">
              <div>
                <h3 className="font-medium text-[var(--text-primary)] text-base">
                  {isEnglish ? '1. Your GitHub Profile README' : '1. El README de Perfil de GitHub'}
                </h3>
                <p className="mt-1">
                  {isEnglish
                    ? 'Create a special repository matching your GitHub username with a concise README.md summarizing your core stack, production focus, and portfolio links.'
                    : 'Crea un repositorio especial con el mismo nombre que tu usuario de GitHub. Añade un archivo README.md que resuma tu stack tecnológico principal agrupado de forma estructurada, tus metas actuales y enlaces a tus redes y portafolio web personal.'}
                </p>
              </div>
              
              <div>
                <h3 className="font-medium text-[var(--text-primary)] text-base">
                  {isEnglish ? '2. Pinned Production-Grade Repositories' : '2. Repositorios Destacados y Compilación (Pins)'}
                </h3>
                <p className="mt-1">
                  {isEnglish
                    ? 'Pin 3 or 4 standout repositories rather than dozens of tutorial clones. Two clean repositories with automated tests and clear architecture outperform ten unfinished demos.'
                    : 'Usa la función de fijar repositorios públicos de GitHub para mostrar como máximo 3 o 4 proyectos principales. Es preferible tener dos repositorios impecables con documentación, tests y arquitectura ordenada que 10 repositorios desordenados de proyectos escolares.'}
                </p>
              </div>

              <div>
                <h3 className="font-medium text-[var(--text-primary)] text-base">
                  {isEnglish ? '3. Detailed Project Documentation' : '3. Documentación del README del Proyecto'}
                </h3>
                <p className="mt-1">
                  {isEnglish
                    ? 'Every pinned project should include a live demo link, architecture overview, key trade-offs (caching, queues, auth, DB design), and single-command local setup.'
                    : 'Cada proyecto fijado debe tener un README estructurado con: enlace visible a la Demo en Vivo (producción), capturas de pantalla, listado de características técnicas complejas (ej: uso de colas de mensajes, optimización de consultas, pasarelas de pago) e instrucciones para ejecutarlo en local.'}
                </p>
              </div>
            </div>
          </div>

          {/* Enlace al Blog completo */}
          <div className="ledger-card border-l-2 border-l-[var(--accent-primary)] p-6 md:p-8 text-center space-y-4">
            <h3 className="text-xl font-medium text-[var(--text-primary)]">
              {isEnglish ? 'Read our Complete GitHub Guide on the Blog' : 'Lee nuestra guía maestra completa en el blog'}
            </h3>
            <p className="text-[15px] text-[var(--text-secondary)] max-w-xl mx-auto leading-relaxed">
              {isEnglish
                ? 'Deep dive into commit hygiene, repository structure, and architecture diagrams that convince senior engineering reviewers.'
                : 'Analizamos paso a paso cada detalle para optimizar tu cuenta de GitHub, escribir commits semánticos y estructurar diagramas de arquitectura para impresionar a evaluadores técnicos.'}
            </p>
            <div className="pt-2">
              <Link 
                href="/blog/portfolio-programador-github-2026"
                className="btn-primary inline-flex items-center justify-center min-h-[44px] px-6 text-[14px] font-medium"
              >
                {isEnglish ? 'Read Complete GitHub Guide →' : 'Ver Guía Completa de GitHub →'}
              </Link>
            </div>
          </div>

          <AdBanner variant="multiplex" />

        </div>

        {/* Barra Lateral */}
        <div className="lg:col-span-1 space-y-6">
          
          <div className="ledger-card p-6 space-y-4">
            <h3 className="font-medium text-[var(--text-primary)] text-[15px]">
              {isEnglish ? 'More Resources' : 'Más Recursos'}
            </h3>
            <div className="flex flex-col gap-2 text-[14px] font-medium">
              <Link href={isEnglish ? '/recursos/plantillas-cv?lang=en' : '/recursos/plantillas-cv'} className="link-arrow min-h-[44px] flex items-center">
                {isEnglish ? 'ATS-Friendly Resume Templates' : 'Plantillas de CV optimizadas ATS'}
              </Link>
              <Link href={isEnglish ? '/recursos/guia-entrevistas?lang=en' : '/recursos/guia-entrevistas'} className="link-arrow min-h-[44px] flex items-center">
                {isEnglish ? 'Technical Interview Guide' : 'Guía de Entrevistas Técnicas IT'}
              </Link>
              <Link href={isEnglish ? '/trabajos/informatica-tecnologia?lang=en' : '/trabajos/informatica-tecnologia'} className="link-arrow min-h-[44px] flex items-center">
                {isEnglish ? 'Browse Tech Jobs' : 'Buscar Ofertas de Empleo'}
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
