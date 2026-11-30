'use client';
// Error boundary específico para las páginas de sector /trabajos/[sector]
// Cuando la BD falla o una página programática no se puede generar, 
// muestra alternativas útiles en vez de un error crudo.

import { useEffect } from 'react';
import Link from 'next/link';

export default function SectorError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('[SectorError]', error);
  }, [error]);

  const popularCategories = [
    { label: 'React', href: '/trabajos/react' },
    { label: 'Python', href: '/trabajos/python' },
    { label: 'Java', href: '/trabajos/java' },
    { label: 'Node.js', href: '/trabajos/node' },
    { label: 'Cloud / DevOps', href: '/trabajos/cloud' },
    { label: 'Remoto', href: '/trabajos/informatica-tecnologia-remoto' },
  ];

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] pt-[calc(var(--nav)+40px)] pb-16 px-4">
      <div className="max-w-2xl mx-auto space-y-8 text-center">
        <div className="ledger-card p-10 space-y-5">
          <h1 className="text-[24px] font-medium tracking-[-0.02em] text-[var(--text-primary)] m-0">
            No podemos cargar esta búsqueda ahora
          </h1>
          <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed m-0">
            Ha ocurrido un error al recuperar las ofertas. Puedes intentarlo de nuevo o explorar las categorías más populares mientras tanto.
          </p>

          <div className="flex flex-col sm:flex-row gap-3 justify-center pt-2">
            <button onClick={reset} className="btn-primary text-[14px]">
              Reintentar
            </button>
            <Link href="/" className="btn-secondary text-[14px]">
              Buscador principal
            </Link>
          </div>
        </div>

        <div className="space-y-3">
          <p className="text-[14px] font-medium text-[var(--text-secondary)]">
            Categorías más buscadas:
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {popularCategories.map((cat) => (
              <Link
                key={cat.href}
                href={cat.href}
                className="ledger-card ledger-card-interactive p-4 text-[14px] font-medium text-[var(--text-primary)] hover:text-[var(--accent-primary)] text-center"
              >
                {cat.label}
              </Link>
            ))}
          </div>
        </div>
      </div>
    </main>
  );
}
