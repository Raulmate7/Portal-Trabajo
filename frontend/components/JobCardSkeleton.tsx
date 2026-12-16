'use client';

/**
 * JobCardSkeleton — Placeholder animado alineado verticalmente con JobCard (variant="feed")
 * para evitar Layout Shift (CLS ~ 0) al reemplazar skeletons por ofertas reales (M01-037).
 */
export default function JobCardSkeleton() {
  return (
    <div className="ledger-card p-5 sm:p-6 animate-pulse" aria-hidden="true">
      <div className="flex justify-between items-start gap-4">
        <div className="flex items-start gap-3.5 min-w-0 flex-1">
          {/* Logo placeholder */}
          <div className="w-10 h-10 rounded-[var(--r-md)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)] shrink-0 mt-0.5" />

          <div className="w-full space-y-2">
            {/* Título */}
            <div className="h-[22px] bg-[var(--bg-subtle)] rounded-[var(--r-sm)] w-3/4" />
            {/* Empresa · ubicación · fecha */}
            <div className="h-[18px] bg-[var(--bg-subtle)] rounded-[var(--r-sm)] w-1/2" />
          </div>
        </div>

        {/* Acciones placeholder (44x44px) */}
        <div className="flex items-center gap-1.5 shrink-0">
          <div className="h-11 w-11 bg-[var(--bg-subtle)] rounded-[var(--r-md)] border border-[var(--border-subtle)]" />
          <div className="h-11 w-11 bg-[var(--bg-subtle)] rounded-[var(--r-md)] border border-[var(--border-subtle)]" />
        </div>
      </div>

      {/* Chips de metadatos: salario + modalidad */}
      <div className="flex flex-wrap gap-2 mt-3">
        <div className="h-7 w-28 bg-[var(--bg-subtle)] rounded-[var(--r-sm)] border border-[var(--border-subtle)]" />
        <div className="h-7 w-20 bg-[var(--bg-subtle)] rounded-[var(--r-sm)] border border-[var(--border-subtle)]" />
      </div>

      {/* Resumen de 2 líneas equivalente a line-clamp-2 de JobCard */}
      <div className="space-y-2 mt-3">
        <div className="h-4 bg-[var(--bg-subtle)] rounded-[var(--r-sm)] w-full" />
        <div className="h-4 bg-[var(--bg-subtle)] rounded-[var(--r-sm)] w-5/6" />
      </div>

      {/* Pie de tarjeta: píldoras de stack + CTA "Ver oferta →" */}
      <div className="mt-4 pt-3 border-t border-[var(--border-subtle)] flex items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          <div className="h-7 w-16 bg-[var(--bg-subtle)] rounded-[var(--r-sm)] border border-[var(--border-subtle)]" />
          <div className="h-7 w-20 bg-[var(--bg-subtle)] rounded-[var(--r-sm)] border border-[var(--border-subtle)]" />
          <div className="h-7 w-14 bg-[var(--bg-subtle)] rounded-[var(--r-sm)] border border-[var(--border-subtle)]" />
        </div>
        <div className="h-4 w-24 bg-[var(--bg-subtle)] rounded-[var(--r-sm)] shrink-0" />
      </div>
    </div>
  );
}
