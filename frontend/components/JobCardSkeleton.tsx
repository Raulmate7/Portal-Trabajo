'use client';

/**
 * JobCardSkeleton — Placeholder animado con la misma estructura que las cards
 * de LoadMoreJobs. Se muestra mientras se cargan las ofertas siguientes para
 * mejorar la percepción de velocidad y evitar Layout Shift (CLS).
 */
export default function JobCardSkeleton() {
  return (
    <div className="ledger-card p-5 sm:p-6 animate-pulse">
      <div className="flex gap-3.5 items-start">
        {/* Logo placeholder */}
        <div className="w-10 h-10 rounded-[var(--r-md)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)] shrink-0" />

        <div className="flex-1 min-w-0 flex flex-col md:flex-row justify-between md:items-start gap-4">
          <div className="w-full space-y-2.5">
            {/* Título */}
            <div className="h-5 bg-[var(--bg-subtle)] rounded-[var(--r-sm)] w-3/4" />
            {/* Empresa y ubicación */}
            <div className="h-4 bg-[var(--bg-subtle)] rounded-[var(--r-sm)] w-1/3" />

            {/* Chips de metadatos */}
            <div className="flex flex-wrap gap-2 pt-1">
              <div className="h-7 w-28 bg-[var(--bg-subtle)] rounded-[var(--r-sm)] border border-[var(--border-subtle)]" />
              <div className="h-7 w-20 bg-[var(--bg-subtle)] rounded-[var(--r-sm)] border border-[var(--border-subtle)]" />
            </div>
          </div>

          {/* Acciones placeholder (44x44px) */}
          <div className="flex items-center gap-1.5 shrink-0">
            <div className="h-11 w-11 bg-[var(--bg-subtle)] rounded-[var(--r-md)] border border-[var(--border-subtle)]" />
            <div className="h-11 w-11 bg-[var(--bg-subtle)] rounded-[var(--r-md)] border border-[var(--border-subtle)]" />
          </div>
        </div>
      </div>
    </div>
  );
}
