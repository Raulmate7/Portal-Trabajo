'use client';

import { useState, useEffect } from 'react';
import { sendSafeGAEvent, hasAnalyticsConsent, trackPortalMetric } from '@/lib/analytics';
import { getUdemyUrl } from '@/lib/affiliates';

const udemyLink = (targetUrl: string, techKey: string) =>
  getUdemyUrl(targetUrl, `course_card_${techKey}`, `course_card_${techKey}`);

const TECH_COURSES: Record<string, { title: string; desc: string; url: string }> = {
  'react': {
    title: 'React - La Guía Completa (Hooks, Next.js, Redux)',
    desc: 'Domina la librería de frontend más popular del mundo de cero a experto con proyectos reales.',
    url: udemyLink('https://www.udemy.com/courses/search/?q=react%20completo', 'react')
  },
  'node': {
    title: 'Node: De cero a experto (Backend y APIs REST/GraphQL)',
    desc: 'Aprende a construir backends escalables, seguros y rápidos usando Node.js, Express y bases de datos.',
    url: udemyLink('https://www.udemy.com/courses/search/?q=node%20de%20cero%20a%20experto', 'node')
  },
  'python': {
    title: 'Python Total - Programación Avanzada y Data Science',
    desc: 'Aprende Python desde las bases hasta Inteligencia Artificial, análisis de datos y web scraping.',
    url: udemyLink('https://www.udemy.com/courses/search/?q=python%20total', 'python')
  },
  'java': {
    title: 'Universidad Java - De Cero a Master (JDK, Spring Boot)',
    desc: 'Conviértete en desarrollador Java e ingresa en el mercado enterprise dominando Spring Boot y microservicios.',
    url: udemyLink('https://www.udemy.com/courses/search/?q=java%20spring%20boot', 'java')
  },
  'typescript': {
    title: 'TypeScript Guía Completa - Tipado Seguro para JavaScript',
    desc: 'Aprende TypeScript a fondo e intégralo en tus proyectos de Angular, React o Node para escribir código profesional.',
    url: udemyLink('https://www.udemy.com/courses/search/?q=typescript%20completo', 'typescript')
  },
  'aws': {
    title: 'AWS Certified Solutions Architect - Prep. Examen Oficial',
    desc: 'Certifícate y aprende a diseñar arquitecturas tolerantes a fallos y altamente escalables en AWS.',
    url: udemyLink('https://www.udemy.com/courses/search/?q=aws%20architect', 'aws')
  },
  'docker': {
    title: 'Docker y Kubernetes de cero a experto en DevOps',
    desc: 'Domina los contenedores y su orquestación a nivel profesional en producción.',
    url: udemyLink('https://www.udemy.com/courses/search/?q=docker%20kubernetes', 'docker')
  }
};

function pickDeterministicVariant(key: string): 'A' | 'B' {
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash + key.charCodeAt(i)) % 2;
  }
  return hash === 0 ? 'A' : 'B';
}

export default function AffiliateCourseCard({ technology }: { technology: string }) {
  const techLower = technology.toLowerCase().trim();
  const [ctaVariant, setCtaVariant] = useState<'A' | 'B'>(() => pickDeterministicVariant(techLower));
  
  // Buscar coincidencia de curso o fallback genérico
  const course = TECH_COURSES[techLower] || {
    title: `Curso de ${technology} Profesional y Certificaciones`,
    desc: `Actualiza tu stack de programación y certifícate en ${technology} con los mejores instructores calificados.`,
    url: udemyLink(`https://www.udemy.com/courses/search/?q=${encodeURIComponent(techLower)}`, techLower || 'tech')
  };

  useEffect(() => {
    const syncVariant = () => {
      try {
        if (hasAnalyticsConsent()) {
          const savedVariant = localStorage.getItem('affiliate_cta_variant');
          if (savedVariant === 'A' || savedVariant === 'B') {
            setCtaVariant(savedVariant);
          } else {
            const chosenVariant = pickDeterministicVariant(techLower);
            localStorage.setItem('affiliate_cta_variant', chosenVariant);
            setCtaVariant(chosenVariant);
          }
        } else {
          setCtaVariant(pickDeterministicVariant(techLower));
        }
      } catch {
        setCtaVariant(pickDeterministicVariant(techLower));
      }
    };

    syncVariant();
    window.addEventListener('cookie_consent_updated', syncVariant);
    return () => window.removeEventListener('cookie_consent_updated', syncVariant);
  }, [techLower]);

  const handleCtaClick = () => {
    trackPortalMetric({
      eventType: 'cta_click',
      entitySlug: `affiliate:udemy:${techLower || 'general'}_${ctaVariant}`.slice(0, 180),
    });
    sendSafeGAEvent({ 
      event: 'affiliate_click', 
      value: `Udemy_${techLower}_variant_${ctaVariant}`
    });
  };

  // Textos y copys del Test A/B
  const buttonText = ctaVariant === 'A'
    ? 'Ver curso recomendado →'
    : 'Certificar mi stack (Udemy) →';

  return (
    <div className="relative ledger-card p-5 sm:p-6 my-8 overflow-hidden">
      <span aria-hidden="true" className="absolute inset-y-0 left-0 w-0.5 bg-[var(--status-amber)]" />

      <div className="flex items-center gap-2 mb-2.5">
        <span className="font-mono text-[13px] font-medium uppercase tracking-wider px-2.5 py-0.5 rounded-[var(--r-sm)] bg-[var(--status-amber-tint)] border border-[var(--border-subtle)] text-[var(--status-amber)]">
          [CURSO] · Patrocinado · Udemy
        </span>
      </div>

      <h3 className="font-medium text-base sm:text-lg tracking-tight text-[var(--text-primary)] mb-1.5 leading-snug">
        {course.title}
      </h3>

      <p className="text-[var(--text-secondary)] text-[14px] mb-4 leading-relaxed">
        {course.desc}
      </p>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3.5 border-t border-[var(--border-subtle)]">
        <div className="flex items-center gap-2 font-mono tabular-nums text-[13px] text-[var(--text-muted)]">
          <span className="text-[var(--status-amber)] font-medium">4.7/5</span>
          <span aria-hidden="true">·</span>
          <span>Garantía 30 días (Udemy)</span>
        </div>

        <a
          href={course.url}
          target="_blank"
          rel="noopener noreferrer sponsored nofollow"
          onClick={handleCtaClick}
          className="btn-secondary min-h-[44px] px-4 flex items-center justify-center w-full sm:w-auto text-[14px] font-medium"
        >
          {buttonText}
        </a>
      </div>
    </div>
  );
}
