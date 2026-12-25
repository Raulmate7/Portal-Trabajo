'use client';
// Error boundary global — captura errores de cualquier ruta cuando la BD falla u ocurre un error inesperado.
// Sin este archivo, Next.js muestra un error crudo sin navegación, causando abandono total del usuario.

import { useEffect } from 'react';
import Link from 'next/link';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // En producción, aquí se podría enviar el error a un servicio de logging
    console.error('[GlobalError]', error);
  }, [error]);

  const msg = (error?.message || '').toLowerCase();
  const isProxyOrDbDown =
    msg.includes('proxy') ||
    msg.includes('econnrefused') ||
    msg.includes('etimedout') ||
    msg.includes('fetch failed') ||
    msg.includes('503');

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] flex items-center justify-center px-4 py-16">
      <div className="max-w-lg w-full text-center space-y-8">

        {/* Icono de error */}
        <div className="ledger-card p-10 space-y-5">
          <span className="font-mono text-[13px] uppercase tracking-[0.06em] text-[var(--status-danger)] block">
            {isProxyOrDbDown ? 'Servicio en mantenimiento' : 'Error de aplicación'}
          </span>
          <h1 className="text-2xl md:text-3xl font-medium text-[var(--text-primary)] tracking-[-0.025em]">
            {isProxyOrDbDown ? 'Servicio temporalmente en mantenimiento' : 'Algo ha ido mal'}
          </h1>
          <p className="text-[15px] text-[var(--text-secondary)] leading-relaxed max-w-sm mx-auto">
            {isProxyOrDbDown
              ? 'La conexión con la base de datos o el proxy de datos está temporalmente saturada. Por favor, reintenta en unos segundos.'
              : 'Ha ocurrido un error inesperado. Puede ser temporal — prueba a recargar la página o vuelve al buscador.'}
          </p>

          {/* Código de error para debugging */}
          {error?.digest && (
            <p className="text-[13px] text-[var(--text-muted)] font-mono bg-[var(--bg-canvas)] px-3 py-1.5 rounded-lg inline-block">
              Error ID: {error.digest}
            </p>
          )}

          {/* Acciones */}
          <div className="flex flex-col sm:flex-row gap-3 justify-center pt-2">
            <button
              onClick={reset}
              className="btn-primary min-h-[44px] px-6 text-[14px] font-medium cursor-pointer"
            >
              Intentar de nuevo
            </button>
            <Link
              href="/"
              className="btn-secondary min-h-[44px] px-6 inline-flex items-center justify-center text-[14px] font-medium"
            >
              Ir al buscador
            </Link>
          </div>
        </div>

        {/* Links de recuperación */}
        <div className="space-y-3">
          <p className="text-[13px] text-[var(--text-muted)] font-medium">
            Mientras tanto, puedes explorar:
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            {[
              { label: 'React', href: '/trabajos/react' },
              { label: 'Python', href: '/trabajos/python' },
              { label: 'Java', href: '/trabajos/java' },
              { label: 'Trabajo Remoto', href: '/trabajos/informatica-tecnologia-remoto' },
              { label: 'Salarios', href: '/salarios' },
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
