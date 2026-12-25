import { Metadata } from 'next';
import Link from 'next/link';
import { QUIZZES } from '@/lib/test-nivel';
import AdBanner from '@/components/AdBanner';
import Breadcrumbs from '@/components/Breadcrumbs';
import TestNivelCatalogBadges from '@/components/TestNivelCatalogBadges';
import { BASE_URL } from '@/lib/constants';

export const revalidate = 86400; // 24h

export const metadata: Metadata = {
  title: 'Tests de Nivel de Programación IT [2026] | Evalúa tus Habilidades',
  description: 'Mide tu nivel en Python, JavaScript, React, SQL y AWS con nuestros tests técnicos interactivos gratuitos. Obtén una evaluación inmediata de tu perfil.',
  alternates: {
    canonical: `${BASE_URL}/test-nivel`,
  },
  openGraph: {
    title: 'Tests de Nivel Técnicos IT [2026]',
    description: 'Evalúa tus conocimientos técnicos con quizzes interactivos rápidos.',
    url: `${BASE_URL}/test-nivel`,
  }
};

export default function TestNivelIndexPage() {
  const quizzes = Object.values(QUIZZES);

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] pb-16">
      {/* Operate Header */}
      <header className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] pt-[calc(var(--nav)+24px)] pb-8">
        <div className="wrap space-y-4">
          <Breadcrumbs items={[
            { label: 'Inicio', href: '/' },
            { label: 'Tests de Nivel' }
          ]} />
          <div>
            <span className="inline-flex items-center px-3 py-1 rounded-[var(--r-sm)] bg-[var(--accent-tint)] border border-[var(--border-subtle)] text-[var(--accent-primary)] font-mono text-[13px] font-medium uppercase tracking-wider mb-4">
              Evaluación Técnica Interactiva
            </span>
            <h1 className="text-3xl md:text-4xl font-medium text-[var(--text-primary)] tracking-tight leading-tight mb-3">
              Tests de Nivel de Programación (12 Stacks)
            </h1>
            <p className="text-[var(--text-secondary)] text-[15px] max-w-2xl leading-relaxed">
              Responde 8 preguntas ponderadas por dificultad (Junior, Mid y Senior) y obtén un diagnóstico técnico con ofertas adaptadas a tu nivel real.
            </p>
          </div>
        </div>
      </header>

      <div className="wrap py-8 space-y-10">
        <TestNivelCatalogBadges
          allSlugs={quizzes.map((q) => q.slug)}
          labelsBySlug={Object.fromEntries(
            quizzes.map((q) => [q.slug, q.name.replace(/^Test de (?:Nivel )?/i, '').trim()])
          )}
        />
        <AdBanner variant="inline" />

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {quizzes.map((quiz) => (
            <Link
              key={quiz.slug}
              href={`/test-nivel/${quiz.slug}`}
              className="ledger-card ledger-card-interactive p-6 flex flex-col justify-between group"
            >
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[14px] font-medium px-3 py-1.5 bg-[var(--accent-tint)] text-[var(--accent-primary)] rounded-[var(--r-sm)] border border-[var(--border-subtle)] uppercase">
                    {quiz.slug}
                  </span>
                  <span className="font-mono text-[13px] font-medium bg-[var(--bg-subtle)] text-[var(--text-secondary)] px-2.5 py-1 rounded-[var(--r-sm)] tabular-nums">
                    {quiz.timeMinutes} min
                  </span>
                </div>

                <div>
                  <h2 className="text-lg font-medium text-[var(--text-primary)] group-hover:text-[var(--accent-primary)] transition-colors">
                    {quiz.name}
                  </h2>
                  <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed mt-1.5">
                    {quiz.description}
                  </p>
                </div>
              </div>

              <div className="pt-5 border-t border-[var(--border-subtle)] mt-5 flex items-center justify-between">
                <span className="link-arrow text-[14px] font-medium">
                  Iniciar Test ({quiz.questions.length} preguntas) →
                </span>
              </div>
            </Link>
          ))}
        </div>

        <AdBanner variant="multiplex" />
      </div>
    </main>
  );
}
