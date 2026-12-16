import Link from 'next/link';
import { Metadata } from 'next';
import { slugify } from '@/lib/slug';

export const metadata: Metadata = {
  title: '¡Suscripción Confirmada!',
  description: 'Gracias por suscribirte a nuestras alertas de empleo.',
  robots: { index: false, follow: false },
};

type Props = {
  searchParams?: Promise<{ [key: string]: string | string[] | undefined }>;
};

export default async function GraciasPage({ searchParams }: Props) {
  const params = (await searchParams) || {};
  const rawSource = typeof params.source === 'string' ? params.source.trim().toLowerCase() : '';
  const rawTech = typeof params.tech === 'string' ? params.tech.trim() : '';
  const techSlug = rawTech ? slugify(rawTech) : '';

  const jobsHref = techSlug ? `/trabajos/${encodeURIComponent(techSlug)}` : '/trabajos/informatica-tecnologia';
  const jobsLabel = rawTech ? `Ver ofertas de ${rawTech}` : 'Ver ofertas actuales';

  const contextCopy =
    rawSource === 'informe' || rawSource === 'report'
      ? 'Tu alta desde el Informe de Mercado IT está confirmada. Recibirás las alertas salariales y resúmenes semanales en tu correo.'
      : rawTech
      ? `Tu suscripción para recibir alertas de ${rawTech} está confirmada. Te avisaremos en cuanto entren nuevas vacantes compatibles.`
      : 'Tu suscripción se ha confirmado correctamente. A partir de ahora recibirás las mejores ofertas de empleo IT directamente en tu bandeja de entrada.';

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] flex flex-col items-center justify-center px-4 py-12">
      <div className="ledger-card w-full max-w-2xl p-8 md:p-12 text-center bg-[var(--bg-surface)]">
        <span className="inline-flex items-center px-3 py-1 rounded-[var(--r-sm)] bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] font-mono text-[13px] font-medium uppercase tracking-wider mb-4">
          Suscripción confirmada
        </span>
        <h1 className="text-3xl md:text-4xl font-medium text-[var(--text-primary)] mb-4 tracking-tight">
          Ya estás dentro
        </h1>
        <p className="text-[16px] text-[var(--text-secondary)] mb-8 max-w-xl mx-auto leading-relaxed">
          {contextCopy}
        </p>

        <div className="bg-[var(--bg-canvas)] rounded-[var(--r-lg)] p-6 mb-5 border border-[var(--border-subtle)]">
          <h2 className="text-lg font-medium text-[var(--text-primary)] mb-2">Siguiente paso recomendado</h2>
          <p className="text-[var(--text-secondary)] text-[14px] mb-5">
            Únete a nuestra comunidad privada de Telegram donde publicamos ofertas exclusivas que no llegan a la newsletter.
          </p>
          <a
            href="https://t.me/empleo_it"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-2 min-h-[44px] bg-[#0088cc] hover:bg-[#0077b3] text-white font-medium px-6 rounded-[var(--r-btn)] text-[14px] transition-colors"
          >
            <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm4.64 6.8c-.15 1.58-.8 5.42-1.13 7.19-.14.75-.42 1-.68 1.03-.58.05-1.02-.38-1.58-.75-.88-.58-1.38-.94-2.23-1.5-.99-.65-.35-1.01.22-1.59.15-.15 2.71-2.48 2.76-2.69.01-.03.01-.14-.07-.19-.08-.05-.19-.02-.27 0-.11.03-1.84 1.18-5.19 3.44-.49.33-.93.5-1.33.49-.44-.01-1.28-.25-1.91-.45-.77-.25-1.38-.38-1.33-.81.03-.22.34-.45.94-.69 3.67-1.6 6.13-2.63 7.37-3.15 3.51-1.46 4.24-1.72 4.71-1.73.1 0 .34.02.46.12.1.08.13.2.14.31-.01.07-.01.16-.02.28z" />
            </svg>
            Unirse al Canal de Telegram
          </a>
        </div>

        <div className="mb-8 p-4 rounded-[var(--r-md)] bg-[var(--accent-tint)] border border-[var(--border-accent)] text-[14px] text-[var(--text-secondary)]">
          ¿Buscas ventaja en tus postulaciones?{' '}
          <Link href="/precios#candidato-premium" className="font-medium text-[var(--accent-primary)] hover:underline">
            Activa alertas diarias prioritarias con Candidato Premium →
          </Link>
        </div>

        <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
          <Link
            href={jobsHref}
            className="btn-secondary w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center px-6 text-[14px]"
          >
            {jobsLabel}
          </Link>
          <Link
            href="/salarios"
            className="btn-primary w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center px-6 text-[14px]"
          >
            Calcular mi salario ideal
          </Link>
        </div>
      </div>
    </main>
  );
}
