'use client';
// Error boundary específico para /job/[id]
// Cuando una oferta no se puede cargar (BD caída, ID inválido que pasó validación, etc.),
// muestra un fallback con ofertas similares sugeridas en vez de una pantalla rota.

import { useEffect } from 'react';
import Link from 'next/link';

export default function JobDetailError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('[JobDetailError]', error);
  }, [error]);

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] py-12 px-4">
      <div className="max-w-2xl mx-auto space-y-8 text-center">

        <div className="ledger-card p-10 space-y-5">
          <h1 className="text-2xl font-medium text-[var(--text-primary)]">
            No se pudo cargar esta oferta
          </h1>
          <p className="text-[15px] text-[var(--text-secondary)] leading-relaxed">
            Es posible que la oferta haya expirado o que haya un problema temporal.
            Prueba a recargar o explora ofertas similares.
          </p>
          {error.digest && (
            <p className="font-mono text-[12px] text-[var(--text-muted)] m-0">
              Ref.: {error.digest}
            </p>
          )}

          <div className="flex flex-col sm:flex-row gap-3 justify-center">
            <button
              onClick={reset}
              className="btn-primary min-h-[44px] px-6 text-[14px] font-medium cursor-pointer"
            >
              Reintentar
            </button>
            <Link
              href="/"
              className="btn-secondary min-h-[44px] px-6 inline-flex items-center justify-center text-[14px] font-medium"
            >
              Volver al buscador
            </Link>
            <Link
              href="/trabajos/informatica-tecnologia"
              className="btn-secondary min-h-[44px] px-6 inline-flex items-center justify-center text-[14px] font-medium"
            >
              Ver todas las ofertas
            </Link>
          </div>
        </div>

        {/* Sugerencias de búsqueda */}
        <div className="space-y-3">
          <p className="text-[14px] font-medium text-[var(--text-primary)]">
            Explora estas categorías:
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            {[
              { label: 'React', href: '/trabajos/react' },
              { label: 'Python', href: '/trabajos/python' },
              { label: 'Java', href: '/trabajos/java' },
              { label: 'Node.js', href: '/trabajos/node' },
              { label: 'TypeScript', href: '/trabajos/typescript' },
              { label: 'DevOps', href: '/trabajos/cloud' },
              { label: 'Remoto', href: '/trabajos/informatica-tecnologia-remoto' },
              { label: 'Junior', href: '/trabajos/informatica-tecnologia-junior' },
            ].map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className="px-3 py-2 min-h-[44px] inline-flex items-center text-[13px] font-medium bg-[var(--bg-surface)] text-[var(--text-secondary)] rounded-lg border border-[var(--border-subtle)] hover:border-[var(--accent-primary)] transition-colors"
              >
                {link.label}
              </Link>
            ))}
          </div>
        </div>

      </div>
    </main>
  );
}
