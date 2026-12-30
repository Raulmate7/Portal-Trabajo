'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { trackConversionEvent } from '@/lib/analytics';
import {
  calculateContractorVsEmployeeComparison,
  SPANISH_TAX_REGIONS,
  type SpanishTaxRegion,
} from '@/lib/spanishTax';

export default function ContractorComparatorClient() {
  const [employeeGrossEur, setEmployeeGrossEur] = useState(48000);
  const [contractorAmount, setContractorAmount] = useState(72000);
  const [contractorCurrency, setContractorCurrency] = useState<'EUR' | 'USD' | 'GBP'>('EUR');
  const [contractorPeriod, setContractorPeriod] = useState<'annual' | 'daily' | 'hourly'>('annual');
  const [region, setRegion] = useState<SpanishTaxRegion>('madrid');
  const [firstYearFlatReta, setFirstYearFlatReta] = useState(false);
  const [expenses, setExpenses] = useState(2400);

  const cmp = useMemo(
    () =>
      calculateContractorVsEmployeeComparison({
        employeeGrossEur,
        contractorAmount,
        contractorCurrency,
        contractorPeriod,
        region,
        firstYearFlatReta,
        deductibleExpensesAnnualEur: expenses,
      }),
    [employeeGrossEur, contractorAmount, contractorCurrency, contractorPeriod, region, firstYearFlatReta, expenses]
  );

  const contractorWins = cmp.netDiffAnnualEur >= 0;

  const trackedRef = useRef(false);
  useEffect(() => {
    if (trackedRef.current) return;
    trackedRef.current = true;
    trackConversionEvent('calculator_used', { calculator: 'nomina_vs_freelance' });
  }, []);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <section className="lg:col-span-6 ledger-card p-6 space-y-4">
        <h2 className="text-[18px] font-medium text-[var(--text-primary)] m-0">Configura ambos escenarios</h2>

        <div>
          <label htmlFor="emp-gross" className="block text-[14px] font-medium text-[var(--text-primary)] mb-1">
            Nómina España — Bruto anual (€)
          </label>
          <input
            id="emp-gross"
            type="number"
            min={0}
            step={1000}
            value={employeeGrossEur}
            onChange={(e) => setEmployeeGrossEur(Number(e.target.value) || 0)}
            className="w-full min-h-[46px] px-4 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-strong)] font-mono tabular-nums text-[15px] text-[var(--text-primary)]"
          />
        </div>

        <div className="grid grid-cols-3 gap-3">
          <div className="col-span-1">
            <label htmlFor="cnt-amount" className="block text-[13px] font-medium text-[var(--text-primary)] mb-1">
              Tarifa B2B
            </label>
            <input
              id="cnt-amount"
              type="number"
              min={0}
              value={contractorAmount}
              onChange={(e) => setContractorAmount(Number(e.target.value) || 0)}
              className="w-full min-h-[46px] px-3 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-strong)] font-mono tabular-nums text-[14px] text-[var(--text-primary)]"
            />
          </div>
          <div>
            <label htmlFor="cnt-curr" className="block text-[13px] font-medium text-[var(--text-primary)] mb-1">
              Divisa
            </label>
            <select
              id="cnt-curr"
              value={contractorCurrency}
              onChange={(e) => setContractorCurrency(e.target.value as 'EUR' | 'USD' | 'GBP')}
              className="w-full min-h-[46px] px-2 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-strong)] text-[14px] text-[var(--text-primary)]"
            >
              <option value="EUR">EUR (€)</option>
              <option value="USD">USD ($)</option>
              <option value="GBP">GBP (£)</option>
            </select>
          </div>
          <div>
            <label htmlFor="cnt-period" className="block text-[13px] font-medium text-[var(--text-primary)] mb-1">
              Periodo
            </label>
            <select
              id="cnt-period"
              value={contractorPeriod}
              onChange={(e) => setContractorPeriod(e.target.value as 'annual' | 'daily' | 'hourly')}
              className="w-full min-h-[46px] px-2 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-strong)] text-[14px] text-[var(--text-primary)]"
            >
              <option value="annual">Anual</option>
              <option value="daily">Diaria (×220d)</option>
              <option value="hourly">Hora (×1760h)</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor="cmp-region" className="block text-[13px] font-medium text-[var(--text-primary)] mb-1">
              Comunidad Autónoma
            </label>
            <select
              id="cmp-region"
              value={region}
              onChange={(e) => setRegion(e.target.value as SpanishTaxRegion)}
              className="w-full min-h-[46px] px-3 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-strong)] text-[14px] text-[var(--text-primary)]"
            >
              {SPANISH_TAX_REGIONS.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="cmp-expenses" className="block text-[13px] font-medium text-[var(--text-primary)] mb-1">
              Gastos deducibles / año (€)
            </label>
            <input
              id="cmp-expenses"
              type="number"
              min={0}
              step={200}
              value={expenses}
              onChange={(e) => setExpenses(Number(e.target.value) || 0)}
              className="w-full min-h-[46px] px-3 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-strong)] font-mono tabular-nums text-[14px] text-[var(--text-primary)]"
            />
          </div>
        </div>

        <label className="inline-flex items-center gap-2 text-[13px] text-[var(--text-secondary)] cursor-pointer">
          <input
            type="checkbox"
            checked={firstYearFlatReta}
            onChange={(e) => setFirstYearFlatReta(e.target.checked)}
          />
          Aplicar tarifa plana de autónomo (primer año, 80 €/mes)
        </label>
      </section>

      <section className="lg:col-span-6 ledger-card p-6 space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="p-4 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
            <span className="font-mono text-[12px] text-[var(--text-muted)] uppercase block">Neto nómina / año</span>
            <p className="font-mono tabular-nums text-[26px] font-medium text-[var(--text-primary)] m-0 mt-1">
              {cmp.employeeNetAnnualEur.toLocaleString('es-ES')} €
            </p>
            <span className="text-[12px] text-[var(--text-muted)]">
              Coste empresa ~{cmp.employeeCompanyCostEur.toLocaleString('es-ES')} €
            </span>
          </div>
          <div className="p-4 rounded-[var(--r-md)] bg-[var(--accent-tint)] border border-[var(--border-accent)]">
            <span className="font-mono text-[12px] text-[var(--accent-primary)] uppercase block">Neto freelance / año</span>
            <p className="font-mono tabular-nums text-[26px] font-medium text-[var(--accent-primary)] m-0 mt-1">
              {cmp.contractorNetAnnualEur.toLocaleString('es-ES')} €
            </p>
            <span className="text-[12px] text-[var(--text-secondary)]">
              {cmp.contractorNetMonthlyEur.toLocaleString('es-ES')} € / mes (12)
            </span>
          </div>
        </div>

        <dl className="divide-y divide-[var(--border-subtle)] text-[14px] m-0">
          <div className="py-2 flex justify-between">
            <dt className="text-[var(--text-secondary)]">Facturación anual equivalente (EUR)</dt>
            <dd className="font-mono tabular-nums font-medium m-0">{cmp.contractorBillingAnnualEur.toLocaleString('es-ES')} €</dd>
          </div>
          <div className="py-2 flex justify-between">
            <dt className="text-[var(--text-secondary)]">Cuota autónomo (RETA anual)</dt>
            <dd className="font-mono tabular-nums font-medium m-0">{cmp.contractorRetaAnnualEur.toLocaleString('es-ES')} €</dd>
          </div>
          <div className="py-2 flex justify-between">
            <dt className="text-[var(--text-secondary)]">IRPF estimado autónomo</dt>
            <dd className="font-mono tabular-nums font-medium m-0">{cmp.contractorIrpfAnnualEur.toLocaleString('es-ES')} €</dd>
          </div>
          <div className="py-2 flex justify-between">
            <dt className="text-[var(--text-secondary)]">Diferencia neta anual (B2B − Nómina)</dt>
            <dd className={`font-mono tabular-nums font-medium m-0 ${contractorWins ? 'text-[var(--status-emerald)]' : 'text-[var(--status-amber)]'}`}>
              {contractorWins ? '+' : ''}
              {cmp.netDiffAnnualEur.toLocaleString('es-ES')} €
            </dd>
          </div>
          <div className="py-2 flex justify-between">
            <dt className="text-[var(--text-secondary)]">Facturación punto equilibrio (+10% margen)</dt>
            <dd className="font-mono tabular-nums font-medium text-[var(--accent-primary)] m-0">
              {cmp.breakEvenBillingAnnualEur.toLocaleString('es-ES')} € / año
            </dd>
          </div>
        </dl>

        <div className="flex flex-wrap gap-3">
          <Link href="/trabajo-freelance-it" className="btn-primary inline-flex items-center min-h-[44px] px-5 text-[14px]">
            Ver ofertas freelance IT →
          </Link>
          <Link href="/calculadora-sueldo-neto" className="btn-secondary inline-flex items-center min-h-[44px] px-5 text-[14px]">
            Solo bruto a neto →
          </Link>
        </div>

        <p className="text-[12px] text-[var(--text-muted)] m-0 leading-relaxed">
          Estimación orientativa 2026 (estimación directa simplificada, 220 días laborables / 1.760 h anuales, tipos de cambio de referencia). El punto de equilibrio añade un margen del 10% para compensar vacaciones y baja no retribuidas. No constituye asesoramiento fiscal ni laboral.
        </p>
      </section>
    </div>
  );
}
