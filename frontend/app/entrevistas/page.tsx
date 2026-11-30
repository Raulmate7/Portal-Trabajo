import { Metadata } from 'next';
import Link from 'next/link';
import { INTERVIEW_TECHS } from '@/lib/entrevistas';
import AdBanner from '@/components/AdBanner';
import { BASE_URL, safeJsonLdString } from '@/lib/constants';

export const metadata: Metadata = {
  title: 'Preguntas de Entrevista Técnica IT [2026] | Con Respuestas por Tecnología',
  description: 'Banco de preguntas frecuentes en entrevistas técnicas de programación: React, Python, Java, TypeScript, Node.js, AWS y más. Con respuestas detalladas para junior, mid y senior.',
  alternates: {
    canonical: `${BASE_URL}/entrevistas`,
    languages: {
      'es-ES': `${BASE_URL}/entrevistas`,
      'x-default': `${BASE_URL}/entrevistas`,
    }
  },
  openGraph: {
    title: 'Preguntas de Entrevista Técnica IT [2026] con Respuestas',
    description: 'Prepárate para tu próxima entrevista técnica. Más de 50 preguntas con respuestas para los stacks más demandados en España.',
    url: `${BASE_URL}/entrevistas`,
  }
};

const jsonLd = {
  '@context': 'https://schema.org',
  '@type': 'CollectionPage',
  name: 'Preguntas de Entrevista Técnica IT',
  description: 'Banco completo de preguntas frecuentes en entrevistas de programación con respuestas detalladas.',
  url: `${BASE_URL}/entrevistas`,
  hasPart: INTERVIEW_TECHS.map(t => ({
    '@type': 'WebPage',
    name: `Preguntas de entrevista ${t.name}`,
    url: `${BASE_URL}/entrevistas/${t.slug}`,
  }))
};

const TIPS = [
  { icon: '🎯', text: 'Practica en voz alta, no solo leyendo' },
  { icon: '📝', text: 'Explica tu razonamiento, no solo la respuesta' },
  { icon: '❓', text: 'Si no sabes, di cómo lo averiguarías' },
  { icon: '⏱️', text: 'Revisa 5 preguntas diarias la semana antes' },
];

export default function EntrevistasPage() {
  const totalQuestions = INTERVIEW_TECHS.reduce((sum, t) => sum + t.questions.length, 0);

  return (
    <main className="min-h-screen bg-gray-50">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLdString(jsonLd) }} />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: safeJsonLdString({
            '@context': 'https://schema.org',
            '@type': 'BreadcrumbList',
            itemListElement: [
              { '@type': 'ListItem', position: 1, name: 'Inicio', item: BASE_URL },
              { '@type': 'ListItem', position: 2, name: 'Entrevistas Técnicas', item: `${BASE_URL}/entrevistas` },
            ],
          }),
        }}
      />

      {/* Header */}
      <header className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] pt-10 pb-8">
        <div className="wrap">
          <span className="inline-flex items-center px-3 py-1 rounded-[var(--r-sm)] bg-[var(--accent-tint)] border border-[var(--border-subtle)] text-[var(--accent-primary)] font-mono text-[13px] font-medium uppercase tracking-wider mb-4">
            Preparación de Entrevistas Técnicas · {totalQuestions}+ preguntas con respuesta
          </span>
          <h1 className="text-3xl md:text-4xl font-medium text-[var(--text-primary)] mb-3 tracking-tight leading-tight">
            Preguntas de Entrevista Técnica IT [2026]
          </h1>
          <p className="text-[var(--text-secondary)] text-[16px] max-w-2xl leading-relaxed">
            El banco de preguntas más completo para preparar entrevistas de programación en España. Seleccionadas de procesos reales en empresas como Spotify, Cabify, Glovo, Banco Santander e Inditex.
          </p>
        </div>
      </header>

      <div className="wrap py-10">

        {/* Ad banner */}
        <div className="mb-10">
          <AdBanner variant="inline" />
        </div>

        {/* Tech grid */}
        <div className="mb-6">
          <h2 className="text-xl font-medium text-[var(--text-primary)] mb-1">Elige tu tecnología</h2>
          <p className="text-[var(--text-secondary)] text-[14px]">Selecciona el stack para el que te estás preparando y accede a las preguntas más frecuentes con respuestas detalladas.</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 mb-12">
          {INTERVIEW_TECHS.map((tech) => {
            const juniorCount = tech.questions.filter(q => q.level === 'junior').length;
            const midCount = tech.questions.filter(q => q.level === 'mid').length;
            const seniorCount = tech.questions.filter(q => q.level === 'senior').length;

            return (
              <Link
                key={tech.slug}
                href={`/entrevistas/${tech.slug}`}
                className="ledger-card ledger-card-interactive p-6 group flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between gap-3 mb-3">
                    <div>
                      <h3 className="font-medium text-lg text-[var(--text-primary)] group-hover:text-[var(--accent-primary)] transition-colors">{tech.name}</h3>
                      <span className="font-mono text-[13px] text-[var(--text-muted)]">{tech.category}</span>
                    </div>
                  </div>
                  <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed mb-4 line-clamp-2">{tech.description}</p>
                </div>

                <div>
                  <div className="flex flex-wrap gap-1.5 mb-3">
                    {juniorCount > 0 && <span className="font-mono text-[13px] font-medium px-2.5 py-0.5 bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] border border-[var(--border-featured)] rounded-[var(--r-sm)]">Junior ×{juniorCount}</span>}
                    {midCount > 0 && <span className="font-mono text-[13px] font-medium px-2.5 py-0.5 bg-[var(--accent-tint)] text-[var(--accent-primary)] border border-[var(--border-subtle)] rounded-[var(--r-sm)]">Mid ×{midCount}</span>}
                    {seniorCount > 0 && <span className="font-mono text-[13px] font-medium px-2.5 py-0.5 bg-[var(--status-amber-tint)] text-[var(--status-amber)] border border-[var(--border-subtle)] rounded-[var(--r-sm)]">Senior ×{seniorCount}</span>}
                  </div>
                  <span className="link-arrow text-[14px] font-medium">Ver preguntas →</span>
                </div>
              </Link>
            );
          })}
        </div>

        {/* Tips section */}
        <div className="ledger-card p-6 md:p-8 mb-10 bg-[var(--bg-surface)]">
          <h2 className="text-lg font-medium text-[var(--text-primary)] mb-4">Consejos para la entrevista técnica</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {TIPS.map((tip, idx) => (
              <div key={tip.text} className="flex items-start gap-3 p-4 bg-[var(--bg-canvas)] rounded-[var(--r-md)] border border-[var(--border-subtle)]">
                <span className="font-mono text-[13px] font-medium text-[var(--accent-primary)] flex-shrink-0">0{idx + 1}</span>
                <p className="text-[14px] text-[var(--text-primary)] leading-snug">{tip.text}</p>
              </div>
            ))}
          </div>
        </div>

        {/* CTA Links */}
        <div className="flex flex-wrap gap-4 items-center">
          <Link href="/salarios" className="btn-primary min-h-[44px] inline-flex items-center px-6 text-[14px]">
            Calculadora de Salarios IT →
          </Link>
          <Link href="/trabajos/informatica-tecnologia" className="btn-secondary min-h-[44px] inline-flex items-center px-6 text-[14px]">
            Buscar Ofertas de Empleo IT
          </Link>
        </div>

      </div>
    </main>
  );
}
