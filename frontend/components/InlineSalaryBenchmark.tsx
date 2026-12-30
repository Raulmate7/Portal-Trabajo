'use client';

import { useId, useState } from 'react';
import Link from 'next/link';
import SalaryPercentileBar from './SalaryPercentileBar';

interface InlineSalaryBenchmarkProps {
  p25: number;
  p50: number;
  p75: number;
  min?: number;
  max?: number;
  techSlug?: string;
  label?: string;
}

export default function InlineSalaryBenchmark({
  p25,
  p50,
  p75,
  min,
  max,
  techSlug,
  label = '¿Encaja tu sueldo actual?',
}: InlineSalaryBenchmarkProps) {
  const inputId = useId();
  const [rawSalary, setRawSalary] = useState<string>('');
  const parsed = Number(rawSalary);
  const validSalary =
    rawSalary.trim() !== '' && Number.isFinite(parsed) && parsed >= 10000 && parsed <= 300000
      ? Math.round(parsed)
      : null;

  const bucketLabel = validSalary
    ? validSalary < p25
      ? 'Por debajo de P25 (tramo inicial)'
      : validSalary < p50
        ? 'Entre P25 y P50 (tramo competitivo estándar)'
        : validSalary <= p75
          ? 'Entre P50 y P75 (por encima de la mediana)'
          : 'Por encima de P75 (banda alta / senior)'
    : null;

  const calcHref = validSalary
    ? `/salarios?current=${validSalary}${techSlug ? `&tech=${encodeURIComponent(techSlug)}` : ''}`
    : `/salarios${techSlug ? `?tech=${encodeURIComponent(techSlug)}` : ''}`;

  return (
    <div className="space-y-4">
      <SalaryPercentileBar
        p25={p25}
        p50={p50}
        p75={p75}
        min={min}
        max={max}
        jobSalary={validSalary}
        label={label}
      />

      <div className="p-3.5 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <label
            htmlFor={inputId}
            className="font-mono text-[12px] text-[var(--text-secondary)] shrink-0"
          >
            Tu bruto actual (€):
          </label>
          <input
            id={inputId}
            type="number"
            min={10000}
            max={300000}
            step={1000}
            inputMode="numeric"
            placeholder={String(p50)}
            value={rawSalary}
            onChange={(e) => setRawSalary(e.target.value)}
            className="w-36 min-h-[40px] px-3 rounded-[var(--r-sm)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] font-mono tabular-nums text-[14px] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
          />
          {bucketLabel && (
            <span className="font-mono text-[12px] text-[var(--accent-primary)] font-medium">
              {bucketLabel}
            </span>
          )}
        </div>

        <Link
          href={calcHref}
          rel="nofollow"
          className="link-arrow text-[13px] font-medium text-[var(--accent-primary)] shrink-0"
        >
          Calcular neto IRPF →
        </Link>
      </div>
    </div>
  );
}
