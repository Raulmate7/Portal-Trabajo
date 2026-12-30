'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { trackConversionEvent } from '@/lib/analytics';
import {
  calculateSpanishNetSalary,
  SPANISH_TAX_REGIONS,
  type SpanishTaxRegion,
} from '@/lib/spanishTax';

export default function NetSalaryCalculatorClient() {
  const [grossAnnual, setGrossAnnual] = useState(42000);
  const [region, setRegion] = useState<SpanishTaxRegion>('madrid');
  const [payments, setPayments] = useState<12 | 14>(12);
  const [childrenCount, setChildrenCount] = useState(0);

  const result = useMemo(
    () => calculateSpanishNetSalary({ grossAnnual, region, payments, childrenCount }),
    [grossAnnual, region, payments, childrenCount]
  );

  const trackedRef = useRef(false);
  useEffect(() => {
    if (trackedRef.current) return;
    trackedRef.current = true;
    trackConversionEvent('calculator_used', { calculator: 'bruto_a_neto' });
  }, []);

  const salaryFilterBand = Math.max(20000, Math.floor(grossAnnual / 10000) * 10000);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <section className="lg:col-span-6 ledger-card p-6 space-y-5">
        <h2 className="text-[18px] font-medium text-[var(--text-primary)] m-0">Parámetros fiscales (2026)</h2>

        <div>
          <label htmlFor="gross-annual" className="block text-[14px] font-medium text-[var(--text-primary)] mb-1.5">
            Salario bruto anual (€)
          </label>
          <input
            id="gross-annual"
            type="number"
            min={0}
            max={500000}
            step={500}
            value={grossAnnual}
            onChange={(e) => setGrossAnnual(Number(e.target.value) || 0)}
            className="w-full min-h-[48px] px-4 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-strong)] text-[16px] font-mono tabular-nums text-[var(--text-primary)]"
          />
          <div className="flex flex-wrap gap-2 mt-2">
            {[28000, 35000, 45000, 60000, 80000].map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setGrossAnnual(v)}
                className="px-2.5 py-1 rounded-[var(--r-sm)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)] font-mono text-[12px] text-[var(--text-secondary)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)] cursor-pointer"
              >
                {(v / 1000).toFixed(0)}k€
              </button>
            ))}
          </div>
        </div>

        <div>
          <label htmlFor="tax-region" className="block text-[14px] font-medium text-[var(--text-primary)] mb-1.5">
            Comunidad Autónoma
          </label>
          <select
            id="tax-region"
            value={region}
            onChange={(e) => setRegion(e.target.value as SpanishTaxRegion)}
            className="w-full min-h-[48px] px-3 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-strong)] text-[15px] text-[var(--text-primary)]"
          >
            {SPANISH_TAX_REGIONS.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label htmlFor="tax-payments" className="block text-[14px] font-medium text-[var(--text-primary)] mb-1.5">
              Pagas al año
            </label>
            <select
              id="tax-payments"
              value={payments}
              onChange={(e) => setPayments(Number(e.target.value) === 14 ? 14 : 12)}
              className="w-full min-h-[48px] px-3 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-strong)] text-[15px] text-[var(--text-primary)]"
            >
              <option value={12}>12 pagas</option>
              <option value={14}>14 pagas</option>
            </select>
          </div>
          <div>
            <label htmlFor="tax-children" className="block text-[14px] font-medium text-[var(--text-primary)] mb-1.5">
              Hijos a cargo
            </label>
            <input
              id="tax-children"
              type="number"
              min={0}
              max={6}
              value={childrenCount}
              onChange={(e) => setChildrenCount(Math.max(0, Math.min(6, Number(e.target.value) || 0)))}
              className="w-full min-h-[48px] px-4 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-strong)] text-[15px] font-mono tabular-nums text-[var(--text-primary)]"
            />
          </div>
        </div>
      </section>

      <section className="lg:col-span-6 ledger-card p-6 space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="p-4 rounded-[var(--r-md)] bg-[var(--status-emerald-tint)] border border-[var(--status-emerald)]/25">
            <span className="font-mono text-[12px] text-[var(--status-emerald)] uppercase block">Neto mensual ({payments} pagas)</span>
            <p className="font-mono tabular-nums text-[30px] font-medium text-[var(--status-emerald)] m-0 mt-1">
              {result.netMonthly.toLocaleString('es-ES')} €
            </p>
          </div>
          <div className="p-4 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
            <span className="font-mono text-[12px] text-[var(--text-muted)] uppercase block">Neto anual estimado</span>
            <p className="font-mono tabular-nums text-[30px] font-medium text-[var(--text-primary)] m-0 mt-1">
              {result.netAnnual.toLocaleString('es-ES')} €
            </p>
          </div>
        </div>

        <dl className="divide-y divide-[var(--border-subtle)] text-[14px] m-0">
          <div className="py-2.5 flex justify-between">
            <dt className="text-[var(--text-secondary)]">IRPF anual estimado</dt>
            <dd className="font-mono tabular-nums font-medium text-[var(--text-primary)] m-0">
              {result.irpfAnnual.toLocaleString('es-ES')} €
            </dd>
          </div>
          <div className="py-2.5 flex justify-between">
            <dt className="text-[var(--text-secondary)]">Seguridad Social (trabajador + MEI)</dt>
            <dd className="font-mono tabular-nums font-medium text-[var(--text-primary)] m-0">
              {result.socialSecurityAnnual.toLocaleString('es-ES')} €
            </dd>
          </div>
          <div className="py-2.5 flex justify-between">
            <dt className="text-[var(--text-secondary)]">Retención / tipo efectivo total</dt>
            <dd className="font-mono tabular-nums font-medium text-[var(--accent-primary)] m-0">
              {result.effectiveTaxRatePct}%
            </dd>
          </div>
        </dl>

        <div className="pt-2 flex flex-wrap gap-3">
          <Link
            href={`/?with_salary=1&min_salary=${salaryFilterBand}`}
            className="btn-primary inline-flex items-center min-h-[44px] px-5 text-[14px]"
          >
            Ver ofertas desde {(salaryFilterBand / 1000).toFixed(0)}k€ →
          </Link>
          <Link
            href="/comparador-nomina-freelance"
            className="btn-secondary inline-flex items-center min-h-[44px] px-5 text-[14px]"
          >
            Comparar con freelance →
          </Link>
        </div>

        <p className="text-[12px] text-[var(--text-muted)] m-0 leading-relaxed">
          Estimación orientativa basada en tramos IRPF estatales y autonómicos estándar y base máxima SS 2026 (situación general sin discapacidad ni reducciones específicas). No sustituye el asesoramiento fiscal profesional.
        </p>
      </section>
    </div>
  );
}
