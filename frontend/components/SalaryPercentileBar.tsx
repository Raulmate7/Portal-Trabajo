import React from 'react';

interface SalaryPercentileBarProps {
  p25: number;
  p50: number;
  p75: number;
  min?: number;
  max?: number;
  jobSalary?: number | null;
  label?: string;
  isEnglish?: boolean;
}

function formatShortEur(value: number): string {
  return `${Math.round(value).toLocaleString('es-ES')}€`;
}

export default function SalaryPercentileBar({
  p25,
  p50,
  p75,
  min,
  max,
  jobSalary,
  label,
  isEnglish = false,
}: SalaryPercentileBarProps) {
  const effectiveMin = min ?? Math.round(p25 * 0.78);
  const effectiveMax = max ?? Math.round(p75 * 1.25);
  const span = Math.max(1, effectiveMax - effectiveMin);

  const clampPct = (val: number) => Math.max(2, Math.min(98, ((val - effectiveMin) / span) * 100));

  const leftPct = clampPct(p25);
  const rightPct = clampPct(p75);
  const widthPct = Math.max(8, rightPct - leftPct);
  const medianPct = clampPct(p50);
  const jobPct = jobSalary && jobSalary > 0 ? clampPct(jobSalary) : null;

  const deltaPct =
    jobSalary && p50 > 0 ? Math.round(((jobSalary - p50) / p50) * 100) : null;

  const clampedJobPct = jobPct;
  const roleLabel = isEnglish ? 'This role' : 'Tu salario / Esta oferta';

  return (
    <div className="space-y-3">
      {label && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-mono text-[13px] font-medium text-[var(--text-primary)]">
            {label}
          </span>
          {deltaPct !== null && (
            <span
              className={`font-mono tabular-nums text-[13px] font-medium px-2 py-0.5 rounded-[var(--r-sm)] border ${
                deltaPct >= 0
                  ? 'bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] border-[var(--status-emerald)]/25'
                  : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
              }`}
            >
              {deltaPct >= 0 ? `+${deltaPct}%` : `${deltaPct}%`}{' '}
              {isEnglish ? 'vs national median' : 'vs mediana nacional'}
            </span>
          )}
        </div>
      )}

      {/* Track plano de 8px con banda P25-P75 y marcador P50 / oferta */}
      <div
        className="relative h-2 w-full rounded-[var(--r-sm)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)]"
        role="img"
        aria-label={
          isEnglish
            ? `Salary distribution: P25 ${formatShortEur(p25)}, Median ${formatShortEur(p50)}, P75 ${formatShortEur(p75)}${
                jobSalary
                  ? `. ${roleLabel} at ${formatShortEur(jobSalary)}${
                      deltaPct !== null ? ` (${deltaPct >= 0 ? '+' : ''}${deltaPct}% vs median)` : ''
                    }`
                  : ''
              }`
            : `Distribución salarial: P25 ${formatShortEur(p25)}, Mediana ${formatShortEur(p50)}, P75 ${formatShortEur(p75)}${
                jobSalary
                  ? `. ${roleLabel}: ${formatShortEur(jobSalary)}${
                      deltaPct !== null ? ` (${deltaPct >= 0 ? '+' : ''}${deltaPct}% vs mediana)` : ''
                    }`
                  : ''
              }`
        }
      >
        {/* Banda intercuartil P25 - P75 */}
        <div
          className="absolute inset-y-0 rounded-[var(--r-sm)] bg-[var(--status-emerald)]/35 border-x border-[var(--status-emerald)]"
          style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
        />

        {/* Marcador vertical P50 (Mediana) */}
        <div
          className="absolute -top-1 -bottom-1 w-[2px] bg-[var(--text-primary)]"
          style={{ left: `${medianPct}%` }}
          title={`${isEnglish ? 'Median P50' : 'Mediana P50'}: ${formatShortEur(p50)}`}
        />

        {/* Marcador de la oferta actual o salario introducido */}
        {clampedJobPct !== null && (
          <div
            className="absolute -top-1.5 -bottom-1.5 z-10 w-[3px] rounded-full bg-[var(--accent-primary)]"
            style={{ left: `${clampedJobPct}%` }}
            title={`${roleLabel}: ${formatShortEur(jobSalary!)}`}
          >
            <span className="absolute -top-1.5 left-1/2 -translate-x-1/2 w-3 h-3 rounded-full bg-[var(--accent-primary)] ring-2 ring-[var(--bg-surface)]" />
          </div>
        )}
      </div>

      {typeof jobSalary === 'number' && jobSalary > 0 && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[var(--text-secondary)]">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block w-2 h-2 bg-[var(--text-primary)]" aria-hidden="true" />
            {isEnglish ? 'Market median (P50)' : 'Mediana mercado (P50)'}: {formatShortEur(p50)}
          </span>
          <span className="inline-flex items-center gap-1.5 font-medium text-[var(--accent-primary)]">
            <span className="inline-block w-2.5 h-2.5 rounded-full bg-[var(--accent-primary)]" aria-hidden="true" />
            {roleLabel}: {formatShortEur(jobSalary)}
            {deltaPct !== null && (
              <span className="font-mono tabular-nums">
                ({deltaPct >= 0 ? '+' : ''}
                {deltaPct}%)
              </span>
            )}
          </span>
        </div>
      )}

      {/* Ticks tabulares en Geist Mono 13px */}
      <div className="grid grid-cols-3 sm:grid-cols-5 gap-2 pt-0.5 font-mono tabular-nums text-[13px]">
        <div className="hidden sm:block">
          <span className="block text-[var(--text-muted)]">{isEnglish ? 'Min' : 'Mín'}</span>
          <span className="font-medium text-[var(--text-secondary)]">{formatShortEur(effectiveMin)}</span>
        </div>
        <div>
          <span className="block text-[var(--text-muted)]">P25</span>
          <span className="font-medium text-[var(--text-primary)]">{formatShortEur(p25)}</span>
        </div>
        <div className="text-center">
          <span className="block text-[var(--text-muted)]">{isEnglish ? 'Median (P50)' : 'Mediana (P50)'}</span>
          <span className="font-medium text-[var(--status-emerald)]">{formatShortEur(p50)}</span>
        </div>
        <div className="text-right sm:text-left">
          <span className="block text-[var(--text-muted)]">P75</span>
          <span className="font-medium text-[var(--text-primary)]">{formatShortEur(p75)}</span>
        </div>
        <div className="hidden sm:block text-right">
          <span className="block text-[var(--text-muted)]">{isEnglish ? 'Max' : 'Máx'}</span>
          <span className="font-medium text-[var(--text-secondary)]">{formatShortEur(effectiveMax)}</span>
        </div>
      </div>
    </div>
  );
}
