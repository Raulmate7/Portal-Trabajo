'use client';

import { useEffect } from 'react';
import Link from 'next/link';

export default function EmpresasError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('[EmpresasError]', error);
  }, [error]);

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] pt-[calc(var(--nav)+40px)] pb-16 px-4">
      <div className="max-w-xl mx-auto ledger-card p-8 md:p-10 text-center space-y-5">
        <span className="font-mono text-[13px] uppercase tracking-[0.06em] text-[var(--status-danger)] block">
          Directorio temporalmente no disponible
        </span>
        <h1 className="text-[24px] font-medium tracking-[-0.02em] text-[var(--text-primary)] m-0">
          No pudimos cargar el directorio de empresas
        </h1>
        <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed m-0">
          Ha ocurrido un error momentáneo al consultar los empleadores tecnológicos. Puedes reintentar o volver al buscador de ofertas.
        </p>
        <div className="flex flex-col sm:flex-row gap-3 justify-center pt-2">
          <button type="button" onClick={reset} className="btn-primary min-h-[44px] text-[14px] cursor-pointer">
            Reintentar
          </button>
          <Link href="/" className="btn-secondary min-h-[44px] inline-flex items-center justify-center text-[14px]">
            Volver al buscador
          </Link>
        </div>
      </div>
    </main>
  );
}
