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
            ? `Salary distribution: P25 ${formatShortEur(p25)}, Median ${formatShortEur(p50)}, P75 ${formatShortEur(p75)}`
            : `Distribución salarial: P25 ${formatShortEur(p25)}, Mediana ${formatShortEur(p50)}, P75 ${formatShortEur(p75)}`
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
          title={`Mediana P50: ${formatShortEur(p50)}`}
        />

        {/* Marcador de la oferta actual si existe */}
        {jobPct !== null && (
          <div
            className="absolute -top-1.5 -bottom-1.5 w-[3px] rounded-full bg-[var(--accent-primary)]"
            style={{ left: `${jobPct}%` }}
            title={`${isEnglish ? 'This role' : 'Esta oferta'}: ${formatShortEur(jobSalary!)}`}
          />
        )}
      </div>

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
