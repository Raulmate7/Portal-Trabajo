import { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import PublishForm from './PublishForm';

export const metadata: Metadata = {
  title: 'Publicar Oferta de Empleo IT — Llega a miles de desarrolladores',
  description:
    'Publica tu oferta de trabajo en Portal Trabajo IT y llega a miles de programadores activos en España. Planes desde 0€. Ofertas destacadas con máxima visibilidad.',
  alternates: {
    canonical: '/publicar-oferta',
  },
  openGraph: {
    title: 'Publicar Oferta de Empleo IT — Portal Trabajo IT',
    description:
      'Llega a miles de desarrolladores activos. Publica tu oferta y recibe candidatos cualificados.',
  },
};

export default function PublicarOfertaPage() {
  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] pb-16">
      {/* Operate / Persuade Header */}
      <header className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] pt-10 pb-12">
        <div className="wrap">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors mb-6 text-[14px] min-h-[44px]"
          >
            ← Volver al buscador
          </Link>

          <h1 className="text-3xl md:text-5xl font-medium tracking-tight text-[var(--text-primary)] mb-4 leading-tight max-w-3xl">
            Publica tu oferta y llega a miles de desarrolladores
          </h1>
          <p className="text-[16px] text-[var(--text-secondary)] max-w-2xl mb-8 leading-relaxed">
            Portal Trabajo IT recibe tráfico diario de programadores activos en España.
            Tu oferta aparecerá en nuestra web, canal de Telegram y newsletter.
          </p>

          <a
            href="#formulario"
            className="btn-primary inline-flex items-center justify-center min-h-[48px] px-7 text-[15px] font-medium"
          >
            Publicar oferta gratis ↓
          </a>
        </div>
      </header>

      {/* Ventajas */}
      <section className="wrap py-12">
        <h2 className="text-2xl font-medium text-[var(--text-primary)] mb-6">
          ¿Por qué publicar aquí?
        </h2>
        <div className="grid md:grid-cols-3 gap-6">
          {[
            {
              tag: '01 · AUDIENCIA',
              title: 'Audiencia cualificada',
              desc: 'Solo profesionales IT: React, Python, Java, DevOps, Data Science...',
            },
            {
              tag: '02 · DIFUSIÓN',
              title: 'Distribución multicanal',
              desc: 'Tu oferta se publica en la web, se envía al canal de Telegram y a nuestra newsletter.',
            },
            {
              tag: '03 · VELOCIDAD',
              title: 'Publicación en 24h',
              desc: 'Revisamos y publicamos tu oferta en menos de un día laborable.',
            },
          ].map((item) => (
            <div
              key={item.title}
              className="ledger-card p-6"
            >
              <span className="font-mono text-[13px] text-[var(--accent-primary)] font-medium block mb-3">
                {item.tag}
              </span>
              <h3 className="text-lg font-medium text-[var(--text-primary)] mb-2">{item.title}</h3>
              <p className="text-[var(--text-secondary)] text-[14px] leading-relaxed">{item.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Plan único gratuito de lanzamiento */}
      <section id="planes" className="wrap py-6">
        <div className="ledger-card p-8 border-[var(--border-featured)] bg-[var(--bg-surface)]">
          <span className="inline-block px-3 py-1 rounded-[var(--r-sm)] bg-[var(--status-emerald-tint)] border border-[var(--border-featured)] text-[var(--status-emerald)] font-mono text-[13px] font-medium uppercase tracking-wider mb-4">
            Fase de Lanzamiento · 100% Gratuito
          </span>
          <h2 className="text-2xl font-medium text-[var(--text-primary)] mb-3">
            Publica tu vacante sin coste
          </h2>
          <p className="text-[var(--text-secondary)] text-[15px] max-w-2xl mb-6 leading-relaxed">
            Actualmente todas las publicaciones de empleo son <strong className="text-[var(--text-primary)] font-medium">totalmente gratuitas</strong> para priorizar el crecimiento de ofertas de calidad.
            Cada envío pasa por una breve supervisión manual de nuestro equipo antes de activarse en el buscador.
          </p>
          <div className="flex flex-wrap gap-3 text-[13px] text-[var(--text-primary)] font-mono">
            <span className="px-3 py-1.5 rounded-[var(--r-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">✓ Listado completo 30 días</span>
            <span className="px-3 py-1.5 rounded-[var(--r-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">✓ Revisión anti-spam &lt;24h</span>
            <span className="px-3 py-1.5 rounded-[var(--r-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">✓ Sin tarjeta ni compromisos</span>
          </div>
        </div>
      </section>

      {/* Formulario */}
      <section id="formulario" className="wrap py-10 max-w-3xl">
        <Suspense fallback={<div className="text-center py-12 text-[var(--text-muted)] text-[14px]">Cargando formulario...</div>}>
          <PublishForm />
        </Suspense>
      </section>
    </main>
  );
}
