import { safeJsonLdString } from '@/lib/constants';
import Link from 'next/link';
import AdBanner from '@/components/AdBanner';
import NotFoundContextualCta from '@/components/NotFoundContextualCta';

export default function NotFound() {
  const webPageSchema = {
    "@context": "https://schema.org",
    "@type": "WebPage",
    "name": "Página no encontrada (404) | Portal Trabajo IT",
    "description": "La página solicitada no está disponible. Explora ofertas de empleo tecnológico y desarrollo de software actualizadas en España.",
    "url": "https://portalempleoit.com/404"
  };

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] py-16 px-4">
      <title>Página no encontrada (404) | Portal Trabajo IT</title>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(webPageSchema) }}
      />
      <div className="max-w-3xl mx-auto text-center space-y-10">
        
        {/* Encabezado 404 */}
        <div className="ledger-card p-8 md:p-12 space-y-4">
          <span className="font-mono text-[13px] uppercase tracking-[0.06em] text-[var(--accent-primary)] block">
            Error 404
          </span>
          <h1 className="text-3xl md:text-4xl font-medium text-[var(--text-primary)] tracking-[-0.025em]">
            Página no encontrada (404)
          </h1>
          <p className="text-[var(--text-secondary)] text-[16px] max-w-lg mx-auto leading-[1.6]">
            La página o el enlace que buscas ya no está disponible o ha cambiado de dirección.
            Puedes usar el buscador o explorar las ofertas y herramientas activas del portal.
          </p>

          {/* Búsqueda contextual desde la ruta 404 + Formulario Integrado (M01-031) */}
          <NotFoundContextualCta />
          <div className="pt-2">
            <form action="/" method="GET" className="relative max-w-md mx-auto">
              <label htmlFor="not-found-search" className="sr-only">
                Buscar ofertas IT
              </label>
              <input
                id="not-found-search"
                type="text"
                name="q"
                required
                placeholder="Busca cargos, stacks (React, Python, Java)..."
                className="w-full min-h-[48px] pl-4 pr-14 border border-[var(--border-subtle)] rounded-[var(--r-md)] focus:ring-2 focus:ring-[var(--accent-primary)] focus:border-transparent outline-none bg-[var(--bg-surface)] text-[var(--text-primary)] text-[16px]"
              />
              <button
                type="submit"
                aria-label="Buscar ofertas"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 w-11 h-11 flex items-center justify-center rounded-[var(--r-sm)] text-[var(--text-muted)] hover:text-[var(--accent-primary)] hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-4.35-4.35M10.5 18a7.5 7.5 0 100-15 7.5 7.5 0 000 15z" />
                </svg>
              </button>
            </form>
          </div>
        </div>

        {/* Categorías populares recomendadas */}
        <div className="space-y-4 text-left">
          <h2 className="text-base font-medium text-[var(--text-primary)] px-1">
            Explora ofertas por categoría popular:
          </h2>
          
          <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
            {[
              { label: 'React', slug: 'react' },
              { label: 'Node.js', slug: 'node' },
              { label: 'Python', slug: 'python' },
              { label: 'Java', slug: 'java' },
              { label: 'TypeScript', slug: 'typescript' },
              { label: 'DevOps / Cloud', slug: 'cloud' }
            ].map((tech) => (
              <Link
                key={tech.slug}
                href={`/trabajos/${tech.slug}`}
                className="ledger-card p-4 min-h-[44px] hover:border-[var(--accent-primary)] transition-colors flex items-center justify-between"
              >
                <span className="text-[14px] font-medium text-[var(--text-primary)]">
                  {tech.label}
                </span>
                <span className="text-[13px] text-[var(--accent-primary)]">→</span>
              </Link>
            ))}
          </div>
        </div>

        {/* Enlaces Rápidos y Navegación */}
        <div className="flex flex-wrap justify-center gap-3">
          <Link
            href="/"
            className="btn-primary min-h-[44px] px-5 inline-flex items-center justify-center text-[14px] font-medium cursor-pointer"
          >
            Buscador Principal
          </Link>
          <Link
            href="/salarios"
            className="btn-secondary min-h-[44px] px-5 inline-flex items-center justify-center text-[14px] font-medium cursor-pointer"
          >
            Calculadora Salarial
          </Link>
          <Link
            href="/ofertas-hoy"
            className="btn-secondary min-h-[44px] px-5 inline-flex items-center justify-center text-[14px] font-medium cursor-pointer"
          >
            Ofertas de Hoy
          </Link>
          <Link
            href="/mejores-ofertas-semana"
            className="btn-secondary min-h-[44px] px-5 inline-flex items-center justify-center text-[14px] font-medium cursor-pointer"
          >
            Mejores de la Semana
          </Link>
          <Link
            href="/trabajo-remoto"
            className="btn-secondary min-h-[44px] px-5 inline-flex items-center justify-center text-[14px] font-medium cursor-pointer"
          >
            Empleos en Remoto
          </Link>
        </div>

        {/* Anuncio AdSense para monetizar tráfico perdido */}
        <div className="border-t border-[var(--border-subtle)] pt-8 max-w-xl mx-auto">
          <AdBanner variant="inline" />
        </div>

      </div>
    </main>
  );
}
