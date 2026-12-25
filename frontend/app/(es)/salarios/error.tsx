'use client';

import { useEffect } from 'react';
import Link from 'next/link';

export default function SalariosError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('[SalariosError]', error);
  }, [error]);

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] pt-[calc(var(--nav)+40px)] pb-16 px-4">
      <div className="max-w-xl mx-auto ledger-card p-8 md:p-10 text-center space-y-5">
        <span className="font-mono text-[13px] uppercase tracking-[0.06em] text-[var(--status-danger)] block">
          Datos salariales no disponibles
        </span>
        <h1 className="text-[24px] font-medium tracking-[-0.02em] text-[var(--text-primary)] m-0">
          No pudimos calcular los salarios en este momento
        </h1>
        <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed m-0">
          Ocurrió una incidencia puntual al procesar las estadísticas salariales. Puedes volver a intentarlo o explorar las ofertas activas.
        </p>
        <div className="flex flex-col sm:flex-row gap-3 justify-center pt-2">
          <button type="button" onClick={reset} className="btn-primary min-h-[44px] text-[14px] cursor-pointer">
            Reintentar
          </button>
          <Link href="/" className="btn-secondary min-h-[44px] inline-flex items-center justify-center text-[14px]">
            Ver ofertas activas
          </Link>
        </div>
      </div>
    </main>
  );
}
