'use client';

import { useState } from 'react';

interface CertRoiCalculatorProps {
  certTitle: string;
  defaultExamCostEur?: number;
  defaultSalaryBoostEur?: number;
}

const MARGINAL_IRPF_OPTIONS = [24, 30, 37, 45] as const;

export default function CertRoiCalculator({
  certTitle,
  defaultExamCostEur = 180,
  defaultSalaryBoostEur = 5500,
}: CertRoiCalculatorProps) {
  const [examCostStr, setExamCostStr] = useState<string>(String(defaultExamCostEur));
  const [courseCostStr, setCourseCostStr] = useState<string>('25');
  const [prepHoursStr, setPrepHoursStr] = useState<string>('60');
  const [salaryBoostStr, setSalaryBoostStr] = useState<string>(String(defaultSalaryBoostEur));
  const [marginalRatePct, setMarginalRatePct] = useState<number>(30);

  const examCostEur = Math.max(0, Number(examCostStr) || 0);
  const courseCostEur = Math.max(0, Number(courseCostStr) || 0);
  const prepHours = Math.max(0, Number(prepHoursStr) || 0);
  const salaryBoostEur = Math.max(0, Number(salaryBoostStr) || 0);

  const totalCashCost = Math.max(0, examCostEur + courseCostEur);
  const netAnnualBoostEur = Math.round(salaryBoostEur * (1 - marginalRatePct / 100));
  const monthlyNetGainEur = netAnnualBoostEur / 12;
  const paybackMonths =
    totalCashCost === 0
      ? 0
      : monthlyNetGainEur > 0
      ? totalCashCost / monthlyNetGainEur
      : null;
  const firstYearNetGain = Math.round(netAnnualBoostEur - totalCashCost);
  const hourlyNetReturn = prepHours > 0 ? Math.round(firstYearNetGain / prepHours) : 0;

  return (
    <section className="ledger-card p-6 space-y-4 bg-[var(--bg-surface)]">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <span className="font-mono text-[12px] font-medium uppercase tracking-wider text-[var(--accent-primary)] block mb-1">
            Simulador de retorno neto
          </span>
          <h2 className="text-lg font-medium text-[var(--text-primary)] m-0">
            Calculadora ROI: {certTitle.split('(')[0].trim()}
          </h2>
          <p className="text-[13px] text-[var(--text-secondary)] mt-1 mb-0">
            Estima en cuántos meses amortizas el examen y los cursos tras IRPF marginal.
          </p>
        </div>

        <div className="space-y-1">
          <span className="block font-mono text-[11px] uppercase text-[var(--text-muted)]">IRPF marginal</span>
          <div className="inline-flex rounded-[var(--r-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-0.5 text-[12px] font-mono">
            {MARGINAL_IRPF_OPTIONS.map((rate) => (
              <button
                key={rate}
                type="button"
                onClick={() => setMarginalRatePct(rate)}
                aria-pressed={marginalRatePct === rate}
                className={`px-2 py-1 rounded-[var(--r-sm)] cursor-pointer ${
                  marginalRatePct === rate
                    ? 'bg-[var(--accent-primary)] text-[var(--accent-ink)]'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                {rate}%
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-[13px]">
        <label className="block">
          <span className="block font-medium text-[var(--text-secondary)] mb-1">Coste examen (€)</span>
          <input
            type="number"
            min={0}
            max={5000}
            value={examCostStr}
            onChange={(e) => setExamCostStr(e.target.value)}
            className="w-full rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 font-mono tabular-nums text-[var(--text-primary)]"
          />
        </label>
        <label className="block">
          <span className="block font-medium text-[var(--text-secondary)] mb-1">Material / curso (€)</span>
          <input
            type="number"
            min={0}
            max={3000}
            value={courseCostStr}
            onChange={(e) => setCourseCostStr(e.target.value)}
            className="w-full rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 font-mono tabular-nums text-[var(--text-primary)]"
          />
        </label>
        <label className="block">
          <span className="block font-medium text-[var(--text-secondary)] mb-1">Horas de estudio</span>
          <input
            type="number"
            min={1}
            max={1000}
            value={prepHoursStr}
            onChange={(e) => setPrepHoursStr(e.target.value)}
            className="w-full rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 font-mono tabular-nums text-[var(--text-primary)]"
          />
        </label>
        <label className="block">
          <span className="block font-medium text-[var(--text-secondary)] mb-1">Subida bruta anual (€)</span>
          <input
            type="number"
            min={0}
            max={40000}
            step={500}
            value={salaryBoostStr}
            onChange={(e) => setSalaryBoostStr(e.target.value)}
            className="w-full rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 font-mono tabular-nums text-[var(--text-primary)]"
          />
        </label>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-[var(--border-subtle)]">
        <div className="p-3 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
          <span className="block font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">Amortización neta</span>
          <strong className="text-[18px] font-mono tabular-nums text-[var(--accent-primary)]">
            {paybackMonths === 0
              ? '0 meses (inmediata)'
              : paybackMonths !== null
              ? `${paybackMonths.toFixed(1)} meses`
              : 'N/D'}
          </strong>
        </div>
        <div className="p-3 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
          <span className="block font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">Ganancia neta año 1</span>
          <strong className="text-[18px] font-mono tabular-nums text-[var(--status-emerald)]">
            {firstYearNetGain >= 0 ? '+' : ''}
            {firstYearNetGain.toLocaleString('es-ES')}€
          </strong>
          <span className="block text-[11px] text-[var(--text-muted)]">
            Bruto +{salaryBoostEur.toLocaleString('es-ES')}€ · IRPF {marginalRatePct}%
          </span>
        </div>
        <div className="p-3 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
          <span className="block font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">Retorno neto / hora</span>
          <strong className="text-[18px] font-mono tabular-nums text-[var(--text-primary)]">
            {hourlyNetReturn.toLocaleString('es-ES')}€/h
          </strong>
        </div>
      </div>
    </section>
  );
}
