'use client';

import { useState } from 'react';

interface CertRoiCalculatorProps {
  certTitle: string;
  defaultExamCostEur?: number;
  defaultSalaryBoostEur?: number;
}

export default function CertRoiCalculator({
  certTitle,
  defaultExamCostEur = 180,
  defaultSalaryBoostEur = 5500,
}: CertRoiCalculatorProps) {
  const [examCostEur, setExamCostEur] = useState<number>(defaultExamCostEur);
  const [prepHours, setPrepHours] = useState<number>(60);
  const [courseCostEur, setCourseCostEur] = useState<number>(25);
  const [salaryBoostEur, setSalaryBoostEur] = useState<number>(defaultSalaryBoostEur);

  const totalCashCost = Math.max(0, examCostEur + courseCostEur);
  const monthlyGainEur = salaryBoostEur / 12;
  const paybackMonths =
    monthlyGainEur > 0 ? Math.max(0.5, totalCashCost / monthlyGainEur) : null;
  const firstYearNetGain = Math.round(salaryBoostEur - totalCashCost);
  const hourlyReturn = prepHours > 0 ? Math.round(firstYearNetGain / prepHours) : 0;

  return (
    <section className="ledger-card p-6 space-y-4 bg-[var(--bg-surface)]">
      <div>
        <span className="font-mono text-[12px] font-medium uppercase tracking-wider text-[var(--accent-primary)] block mb-1">
          Simulador de retorno
        </span>
        <h2 className="text-lg font-medium text-[var(--text-primary)] m-0">
          Calculadora ROI: {certTitle.split('(')[0].trim()}
        </h2>
        <p className="text-[13px] text-[var(--text-secondary)] mt-1 mb-0">
          Estima en cuántos meses amortizas el examen y los cursos con tu siguiente revisión o cambio salarial.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-[13px]">
        <label className="block">
          <span className="block font-medium text-[var(--text-secondary)] mb-1">Coste examen (€)</span>
          <input
            type="number"
            min={0}
            max={5000}
            value={examCostEur}
            onChange={(e) => setExamCostEur(Math.max(0, Number(e.target.value) || 0))}
            className="w-full rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 font-mono tabular-nums text-[var(--text-primary)]"
          />
        </label>
        <label className="block">
          <span className="block font-medium text-[var(--text-secondary)] mb-1">Material / curso (€)</span>
          <input
            type="number"
            min={0}
            max={3000}
            value={courseCostEur}
            onChange={(e) => setCourseCostEur(Math.max(0, Number(e.target.value) || 0))}
            className="w-full rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 font-mono tabular-nums text-[var(--text-primary)]"
          />
        </label>
        <label className="block">
          <span className="block font-medium text-[var(--text-secondary)] mb-1">Horas de estudio</span>
          <input
            type="number"
            min={5}
            max={1000}
            value={prepHours}
            onChange={(e) => setPrepHours(Math.max(1, Number(e.target.value) || 1))}
            className="w-full rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 font-mono tabular-nums text-[var(--text-primary)]"
          />
        </label>
        <label className="block">
          <span className="block font-medium text-[var(--text-secondary)] mb-1">Subida bruta anual (€)</span>
          <input
            type="number"
            min={500}
            max={40000}
            step={500}
            value={salaryBoostEur}
            onChange={(e) => setSalaryBoostEur(Math.max(0, Number(e.target.value) || 0))}
            className="w-full rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 font-mono tabular-nums text-[var(--text-primary)]"
          />
        </label>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-[var(--border-subtle)]">
        <div className="p-3 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
          <span className="block font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">Amortización</span>
          <strong className="text-[18px] font-mono tabular-nums text-[var(--accent-primary)]">
            {paybackMonths !== null ? `${paybackMonths.toFixed(1)} meses` : 'N/D'}
          </strong>
        </div>
        <div className="p-3 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
          <span className="block font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">Balance año 1</span>
          <strong className="text-[18px] font-mono tabular-nums text-[var(--status-emerald)]">
            {firstYearNetGain >= 0 ? '+' : ''}
            {firstYearNetGain.toLocaleString('es-ES')}€
          </strong>
        </div>
        <div className="p-3 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
          <span className="block font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">Retorno por hora</span>
          <strong className="text-[18px] font-mono tabular-nums text-[var(--text-primary)]">
            {hourlyReturn.toLocaleString('es-ES')}€/h
          </strong>
        </div>
      </div>
    </section>
  );
}
