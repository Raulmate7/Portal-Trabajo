'use client';

import { useState, useEffect, useRef } from 'react';
import { useSearchParams, useRouter, usePathname } from 'next/navigation';
import Link from 'next/link';
import SalaryPercentileBar from '@/components/SalaryPercentileBar';
import { getBreakUiSalary, normalizeBreakUiDataset } from '@/lib/breakUiFixtures';
import {
  SALARY_CITY_OPTIONS,
  SALARY_EXPERIENCE_OPTIONS,
  SALARY_TECH_OPTIONS,
} from '@/lib/salariosOptions';
import {
  calculateContractorVsEmployeeComparison,
  calculateSpanishNetSalary,
  SPANISH_TAX_REGIONS,
  type SpanishTaxRegion,
} from '@/lib/spanishTax';

const TECH_OPTIONS = SALARY_TECH_OPTIONS;
const LOCATION_OPTIONS = SALARY_CITY_OPTIONS;
const EXPERIENCE_OPTIONS = SALARY_EXPERIENCE_OPTIONS;

interface SalaryData {
  count: number;
  average: number | null;
  median: number | null;
  min: number | null;
  max: number | null;
  p25: number | null;
  p75: number | null;
  message?: string;
}

interface SalariosCalculatorProps {
  initialData: SalaryData | null;
  initialParams: {
    tech: string;
    location: string;
    experience: string;
  };
  fxRates?: Record<string, number>;
}

function formatEur(val: number | null): string {
  if (val === null) return 'N/D';
  return `${val.toLocaleString('es-ES')}€`;
}

export default function SalariosCalculator({ initialData, initialParams, fxRates }: SalariosCalculatorProps) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();

  const [tech, setTech] = useState(initialParams.tech);
  const [location, setLocation] = useState(initialParams.location);
  const [experience, setExperience] = useState(initialParams.experience);
  const [currentSalary, setCurrentSalary] = useState(() => {
    const raw = searchParams.get('current');
    if (raw && /^\d{4,6}$/.test(raw.trim())) {
      const n = Number(raw.trim());
      if (n >= 10000 && n <= 300000) return String(Math.round(n));
    }
    return '';
  });
  const [data, setData] = useState<SalaryData | null>(initialData);
  const [loading, setLoading] = useState(false);
  const [queried, setQueried] = useState(true); // Siempre activo al iniciar con datos pre-cargados
  const [copiedShare, setCopiedShare] = useState(false);
  const [taxRegion, setTaxRegion] = useState<SpanishTaxRegion>('madrid');
  const [taxPayments, setTaxPayments] = useState<12 | 14>(12);
  const [calcMode, setCalcMode] = useState<'employee' | 'contractor'>('employee');
  const [contractorAmount, setContractorAmount] = useState('75000');
  const [contractorCurrency, setContractorCurrency] = useState<'EUR' | 'USD' | 'GBP'>('USD');
  const [contractorPeriod, setContractorPeriod] = useState<'annual' | 'daily' | 'hourly'>('annual');
  const [contractorExpenses, setContractorExpenses] = useState('2400');
  const [childrenCount, setChildrenCount] = useState('0');
  const [firstYearFlatReta, setFirstYearFlatReta] = useState(true);
  const [hideExactSalaryInShare, setHideExactSalaryInShare] = useState(true);
  const initialSsrSigRef = useRef(
    `${initialParams.tech}|${initialParams.location}|${initialParams.experience}`
  );
  const hasSkippedSsrFetchRef = useRef(false);
  const abortControllerRef = useRef<AbortController | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const techLabel = TECH_OPTIONS.find(t => t.value === tech)?.label || 'IT';
  const locLabel = LOCATION_OPTIONS.find(l => l.value === location)?.label || 'España';
  const expLabel = EXPERIENCE_OPTIONS.find(e => e.value === experience)?.label || '';

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  // Efecto para responder a cambios en los parámetros de la URL evitando doble fetch inicial y carreras (M05-004 / R3-M05-005)
  useEffect(() => {
    if (process.env.NODE_ENV === 'development' && searchParams.get('debug') === 'break-ui') {
      const breakKey = normalizeBreakUiDataset(searchParams.get('data'));
      if (breakKey !== 'demo') {
        setData(getBreakUiSalary(breakKey, initialData));
        return;
      }
    }

    const pTech = searchParams.get('tech') || '';
    const pLoc = searchParams.get('location') || '';
    const pExp = searchParams.get('experience') || '';
    const pCur = searchParams.get('current');
    if (pCur && /^\d{4,6}$/.test(pCur.trim())) {
      const curNum = Number(pCur.trim());
      if (curNum >= 10000 && curNum <= 300000) {
        setCurrentSalary(String(Math.round(curNum)));
      }
    }
    const curSig = `${pTech}|${pLoc}|${pExp}`;

    setTech(pTech);
    setLocation(pLoc);
    setExperience(pExp);

    if (!hasSkippedSsrFetchRef.current && curSig === initialSsrSigRef.current) {
      hasSkippedSsrFetchRef.current = true;
      setData(initialData);
      return;
    }

    if (pTech || pLoc || pExp) {
      void triggerCalculate(pTech, pLoc, pExp);
    } else {
      abortControllerRef.current?.abort();
      setLoading(false);
      setData(initialData);
    }
  }, [searchParams, initialData]);

  async function triggerCalculate(t: string, l: string, e: string) {
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setLoading(true);
    setQueried(true);
    try {
      const params = new URLSearchParams();
      if (t) params.set('tech', t);
      if (l) params.set('location', l);
      if (e) params.set('experience', e);
      const res = await fetch(`/api/salarios?${params.toString()}`, { signal: controller.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      if (!controller.signal.aborted) {
        setData(json);
      }
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return;
      setData(null);
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }

  function calculate() {
    const params = new URLSearchParams();
    if (tech) params.set('tech', tech);
    if (location) params.set('location', location);
    if (experience) params.set('experience', experience);
    const curVal = Number(currentSalary);
    if (currentSalary.trim() !== '' && Number.isFinite(curVal) && curVal >= 10000 && curVal <= 300000) {
      params.set('current', String(Math.round(curVal)));
    }
    const qs = params.toString();
    // R3-M05-005: Único origen de fetch reactivo vía searchParams (sin doble petición)
    router.push(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }

  return (
    <div className="ledger-card p-6 md:p-8 space-y-6">
      <h2 className="text-[20px] font-medium tracking-[-0.02em] text-[var(--text-primary)] m-0">
        Personaliza tu consulta salarial
      </h2>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div>
          <label htmlFor="sal-tech" className="block text-[14px] font-medium text-[var(--text-primary)] mb-1.5">Tecnología</label>
          <select
            id="sal-tech"
            value={tech}
            onChange={e => setTech(e.target.value)}
            className="w-full min-h-[48px] px-3 py-2 rounded-[var(--r-md)] border border-[var(--border-strong)] text-[16px] text-[var(--text-primary)] bg-[var(--bg-surface)] focus:border-[var(--accent-primary)] outline-none cursor-pointer"
          >
            {TECH_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="sal-location" className="block text-[14px] font-medium text-[var(--text-primary)] mb-1.5">Ubicación</label>
          <select
            id="sal-location"
            value={location}
            onChange={e => setLocation(e.target.value)}
            className="w-full min-h-[48px] px-3 py-2 rounded-[var(--r-md)] border border-[var(--border-strong)] text-[16px] text-[var(--text-primary)] bg-[var(--bg-surface)] focus:border-[var(--accent-primary)] outline-none cursor-pointer"
          >
            {LOCATION_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="sal-experience" className="block text-[14px] font-medium text-[var(--text-primary)] mb-1.5">Experiencia</label>
          <select
            id="sal-experience"
            value={experience}
            onChange={e => setExperience(e.target.value)}
            className="w-full min-h-[48px] px-3 py-2 rounded-[var(--r-md)] border border-[var(--border-strong)] text-[16px] text-[var(--text-primary)] bg-[var(--bg-surface)] focus:border-[var(--accent-primary)] outline-none cursor-pointer"
          >
            {EXPERIENCE_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>
      </div>

      {/* Comparativa salarial — ¿Cuánto cobro vs. cuánto debería? */}
      <div className="bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded-[var(--r-md)] p-4">
        <label htmlFor="sal-current" className="block text-[14px] font-medium text-[var(--text-primary)] mb-2">
          Tu salario bruto actual <span className="text-[var(--text-muted)] font-normal">(opcional)</span>
        </label>
        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
          <input
            id="sal-current"
            type="number"
            min="10000"
            max="300000"
            step="1000"
            placeholder="Ej: 38000"
            value={currentSalary}
            onChange={e => setCurrentSalary(e.target.value)}
            className="flex-1 min-h-[48px] px-3.5 py-2 rounded-[var(--r-md)] border border-[var(--border-strong)] text-[16px] font-mono tabular-nums text-[var(--text-primary)] bg-[var(--bg-surface)] focus:border-[var(--accent-primary)] outline-none"
          />
          <span className="font-mono text-[14px] text-[var(--text-secondary)] shrink-0">€ brutos/año</span>
        </div>
        {currentSalary.trim() !== '' && (() => {
          const val = Number(currentSalary);
          if (Number.isNaN(val) || val < 10000 || val > 300000) {
            return (
              <p role="alert" className="text-[13px] text-[var(--status-danger)] font-medium mt-1.5 mb-0">
                Introduce un salario bruto anual realista entre 10.000 € y 300.000 € para comparar con el mercado.
              </p>
            );
          }
          return null;
        })()}
        <p className="text-[13px] text-[var(--text-muted)] mt-1.5 mb-0">
          Comparamos tu retribución actual con la media de mercado para tu perfil.
        </p>
      </div>

      <button
        id="sal-calculate-btn"
        onClick={calculate}
        disabled={loading}
        className="btn-primary w-full min-h-[48px] disabled:opacity-60"
      >
        {loading ? 'Calculando...' : 'Calcular salario →'}
      </button>

      {/* Resultados */}
      {queried && (
        <div className="pt-2">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-14 gap-3">
              <div className="w-8 h-8 border-2 border-[var(--border-strong)] border-t-[var(--accent-primary)] rounded-full animate-spin" />
              <p className="text-[var(--text-muted)] font-mono text-[14px]">Calculando percentiles...</p>
            </div>
          ) : !data || data.count === 0 ? (
            <div className="text-center py-12 bg-[var(--bg-canvas)] rounded-[var(--r-lg)] border border-[var(--border-subtle)] px-6">
              <p className="text-[16px] text-[var(--text-primary)] font-medium m-0">
                {data?.message || 'No hay suficientes datos para este filtro.'}
              </p>
              <p className="text-[14px] text-[var(--text-muted)] mt-2 mb-0">
                Prueba una tecnología diferente o amplía los filtros.
              </p>
            </div>
          ) : (
            <div className="space-y-6">
              {/* Ficha estadística principal */}
              <div className="bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded-[var(--r-lg)] p-6 md:p-8 space-y-6">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 items-end pb-5 border-b border-[var(--border-subtle)]">
                  <div>
                    <span className="block font-mono text-[13px] text-[var(--text-muted)] mb-1">
                      Salario medio · {techLabel}{expLabel ? ` (${expLabel})` : ''} · {locLabel}
                    </span>
                    <p className="font-mono tabular-nums text-[length:var(--t-stat)] font-medium text-[var(--text-primary)] leading-none m-0">
                      {formatEur(data.average)}
                    </p>
                    <span className="block font-mono tabular-nums text-[13px] text-[var(--text-secondary)] mt-2">
                      Bruto anual estimado · Muestra: {data.count.toLocaleString('es-ES')} {data.count === 1 ? 'oferta' : 'ofertas'}
                    </span>
                  </div>
                  <div className="sm:text-right">
                    <span className="block font-mono text-[13px] text-[var(--text-muted)] mb-1">
                      Mediana (P50)
                    </span>
                    <p className="font-mono tabular-nums text-[28px] font-medium text-[var(--status-emerald)] leading-none m-0">
                      {formatEur(data.median)}
                    </p>
                  </div>
                </div>

                {data.p25 && data.median && data.p75 && (() => {
                  const parsedCurrent = currentSalary.trim() ? Number(currentSalary) : NaN;
                  const validCurrent = !Number.isNaN(parsedCurrent) && parsedCurrent >= 10000 && parsedCurrent <= 300000 ? Math.round(parsedCurrent) : null;
                  return (
                    <SalaryPercentileBar
                      p25={data.p25}
                      p50={data.median}
                      p75={data.p75}
                      min={data.min ?? undefined}
                      max={data.max ?? undefined}
                      jobSalary={validCurrent}
                    />
                  );
                })()}

                {/* Simulador Bruto a Neto (IRPF + SS) */}
                {(() => {
                  const grossInput = Number(currentSalary);
                  const hasValidCurrent =
                    currentSalary.trim() !== '' &&
                    Number.isFinite(grossInput) &&
                    grossInput >= 10000 &&
                    grossInput <= 300000;
                  const grossForTax = hasValidCurrent
                    ? grossInput
                    : (data.median ?? data.average ?? 0);
                  if (!grossForTax || grossForTax <= 0) return null;
                  const parsedChildren = Math.max(0, Math.min(6, Math.floor(Number(childrenCount) || 0)));
                  const net = calculateSpanishNetSalary({
                    grossAnnual: grossForTax,
                    region: taxRegion,
                    payments: taxPayments,
                    childrenCount: parsedChildren,
                  });
                  return (
                    <div className="mt-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-secondary)]/70 p-4 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="inline-flex rounded-lg border border-[var(--border-default)] bg-[var(--surface-1)] p-0.5 text-xs">
                          <button
                            type="button"
                            onClick={() => setCalcMode('employee')}
                            className={`px-3 py-1.5 rounded-md font-medium transition-colors cursor-pointer ${
                              calcMode === 'employee'
                                ? 'bg-[var(--accent-primary)] text-[var(--accent-ink)]'
                                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                            }`}
                          >
                            Cuenta Ajena (IRPF + SS)
                          </button>
                          <button
                            type="button"
                            onClick={() => setCalcMode('contractor')}
                            className={`px-3 py-1.5 rounded-md font-medium transition-colors cursor-pointer ${
                              calcMode === 'contractor'
                                ? 'bg-[var(--accent-primary)] text-[var(--accent-ink)]'
                                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                            }`}
                          >
                            Autónomo / Contractor (USD/GBP/EUR)
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            aria-label="Comunidad autónoma fiscal"
                            value={taxRegion}
                            onChange={(e) => setTaxRegion(e.target.value as SpanishTaxRegion)}
                            className="rounded-lg border border-[var(--border-default)] bg-[var(--surface-1)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                          >
                            {SPANISH_TAX_REGIONS.map((r) => (
                              <option key={r.id} value={r.id}>
                                {r.label}
                              </option>
                            ))}
                          </select>
                          {calcMode === 'employee' && (
                            <div className="inline-flex rounded-lg border border-[var(--border-default)] bg-[var(--surface-1)] p-0.5 text-xs">
                              {([12, 14] as const).map((p) => (
                                <button
                                  key={p}
                                  type="button"
                                  onClick={() => setTaxPayments(p)}
                                  className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer ${
                                    taxPayments === p
                                      ? 'bg-[var(--accent-primary)] text-[var(--accent-ink)]'
                                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                                  }`}
                                >
                                  {p} pagas
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>

                      {calcMode === 'employee' ? (
                        <>
                          <p className="text-xs text-[var(--text-muted)] m-0">
                            Estimación sueldo neto basada en {hasValidCurrent ? 'tu salario indicado' : 'la mediana del mercado'} ({grossForTax.toLocaleString('es-ES')}€/año brutos)
                          </p>
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center">
                            <div className="rounded-lg bg-[var(--surface-1)] p-2.5 border border-[var(--border-subtle)]">
                              <div className="text-[11px] text-[var(--text-muted)]">Neto / mes ({taxPayments}x)</div>
                              <div className="text-base font-bold text-[var(--text-primary)]">
                                {net.netMonthly.toLocaleString('es-ES')}€
                              </div>
                            </div>
                            <div className="rounded-lg bg-[var(--surface-1)] p-2.5 border border-[var(--border-subtle)]">
                              <div className="text-[11px] text-[var(--text-muted)]">Neto anual</div>
                              <div className="text-base font-bold text-[var(--text-primary)]">
                                {net.netAnnual.toLocaleString('es-ES')}€
                              </div>
                            </div>
                            <div className="rounded-lg bg-[var(--surface-1)] p-2.5 border border-[var(--border-subtle)]">
                              <div className="text-[11px] text-[var(--text-muted)]">Retención efectiva</div>
                              <div className="text-base font-bold text-[var(--text-primary)]">
                                {net.effectiveTaxRatePct.toFixed(1)}%
                              </div>
                            </div>
                            <div className="rounded-lg bg-[var(--surface-1)] p-2.5 border border-[var(--border-subtle)]">
                              <div className="text-[11px] text-[var(--text-muted)]">IRPF + SS</div>
                              <div className="text-xs font-semibold text-[var(--text-secondary)] mt-0.5">
                                {net.irpfAnnual.toLocaleString('es-ES')}€ + {net.socialSecurityAnnual.toLocaleString('es-ES')}€
                              </div>
                            </div>
                          </div>
                        </>
                      ) : (() => {
                        const cmp = calculateContractorVsEmployeeComparison({
                          employeeGrossEur: grossForTax,
                          contractorAmount: Number(contractorAmount) || 0,
                          contractorCurrency,
                          contractorPeriod,
                          region: taxRegion,
                          firstYearFlatReta,
                          deductibleExpensesAnnualEur: Math.max(0, Number(contractorExpenses) || 0),
                          childrenCount: parsedChildren,
                          fxRates: fxRates
                            ? {
                                EUR: 1.0,
                                USD: fxRates.USD,
                                GBP: fxRates.GBP,
                              }
                            : undefined,
                        });
                        return (
                          <div className="space-y-3">
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                              <label htmlFor="contractor-amount" className="block space-y-1">
                                <span className="text-[11px] font-medium text-[var(--text-secondary)] block">Importe facturación</span>
                                <input
                                  id="contractor-amount"
                                  type="number"
                                  min="0"
                                  value={contractorAmount}
                                  onChange={(e) => setContractorAmount(e.target.value)}
                                  className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--surface-1)] px-3 py-1.5 text-sm font-mono text-[var(--text-primary)]"
                                />
                              </label>
                              <label htmlFor="contractor-currency" className="block space-y-1">
                                <span className="text-[11px] font-medium text-[var(--text-secondary)] block">Divisa</span>
                                <select
                                  id="contractor-currency"
                                  value={contractorCurrency}
                                  onChange={(e) => setContractorCurrency(e.target.value as 'EUR' | 'USD' | 'GBP')}
                                  className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--surface-1)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] min-h-[34px]"
                                >
                                  <option value="USD">USD ($)</option>
                                  <option value="GBP">GBP (£)</option>
                                  <option value="EUR">EUR (€)</option>
                                </select>
                              </label>
                              <label htmlFor="contractor-period" className="block space-y-1">
                                <span className="text-[11px] font-medium text-[var(--text-secondary)] block">Periodicidad</span>
                                <select
                                  id="contractor-period"
                                  value={contractorPeriod}
                                  onChange={(e) => setContractorPeriod(e.target.value as 'annual' | 'daily' | 'hourly')}
                                  className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--surface-1)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] min-h-[34px]"
                                >
                                  <option value="annual">Anual</option>
                                  <option value="daily">Tarifa / día (x220d)</option>
                                  <option value="hourly">Tarifa / hora (x1760h)</option>
                                </select>
                              </label>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end">
                              <label htmlFor="contractor-expenses" className="block space-y-1">
                                <span className="text-[11px] font-medium text-[var(--text-secondary)] block">Gastos deducibles/año (€)</span>
                                <input
                                  id="contractor-expenses"
                                  type="number"
                                  min="0"
                                  step="100"
                                  value={contractorExpenses}
                                  onChange={(e) => setContractorExpenses(e.target.value)}
                                  className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--surface-1)] px-3 py-1.5 text-sm font-mono text-[var(--text-primary)]"
                                />
                              </label>
                              <label htmlFor="contractor-children" className="block space-y-1">
                                <span className="text-[11px] font-medium text-[var(--text-secondary)] block">Hijos a cargo</span>
                                <input
                                  id="contractor-children"
                                  type="number"
                                  min="0"
                                  max="6"
                                  value={childrenCount}
                                  onChange={(e) => setChildrenCount(e.target.value)}
                                  className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--surface-1)] px-3 py-1.5 text-sm font-mono text-[var(--text-primary)]"
                                />
                              </label>
                              <label htmlFor="contractor-flat-reta" className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)] cursor-pointer pb-2">
                                <input
                                  id="contractor-flat-reta"
                                  type="checkbox"
                                  checked={firstYearFlatReta}
                                  onChange={(e) => setFirstYearFlatReta(e.target.checked)}
                                />
                                Tarifa plana 80€/mes (año 1)
                              </label>
                            </div>
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center">
                              <div className="rounded-lg bg-[var(--surface-1)] p-2.5 border border-[var(--border-subtle)]">
                                <div className="text-[11px] text-[var(--text-muted)]">Facturación B2B (EUR)</div>
                                <div className="text-base font-bold text-[var(--text-primary)]">
                                  {cmp.contractorBillingAnnualEur.toLocaleString('es-ES')}€
                                </div>
                              </div>
                              <div className="rounded-lg bg-[var(--surface-1)] p-2.5 border border-[var(--border-subtle)]">
                                <div className="text-[11px] text-[var(--text-muted)]">Neto Autónomo / año</div>
                                <div className="text-base font-bold text-[var(--status-emerald)]">
                                  {cmp.contractorNetAnnualEur.toLocaleString('es-ES')}€
                                </div>
                              </div>
                              <div className="rounded-lg bg-[var(--surface-1)] p-2.5 border border-[var(--border-subtle)]">
                                <div className="text-[11px] text-[var(--text-muted)]">
                                  {`Neto / mes (RETA ${cmp.contractorRetaAnnualEur.toLocaleString('es-ES')}€)`}
                                </div>
                                <div className="text-base font-bold text-[var(--text-primary)]">
                                  {cmp.contractorNetMonthlyEur.toLocaleString('es-ES')}€
                                </div>
                              </div>
                              <div className="rounded-lg bg-[var(--surface-1)] p-2.5 border border-[var(--border-subtle)]">
                                <div className="text-[11px] text-[var(--text-muted)]">Equivalente a {grossForTax.toLocaleString('es-ES')}€ c.a.</div>
                                <div className="text-sm font-bold text-[var(--accent-primary)]">
                                  {cmp.breakEvenBillingAnnualEur.toLocaleString('es-ES')}€/año
                                </div>
                              </div>
                            </div>
                            <div className="rounded-lg bg-[var(--surface-1)] p-3 border border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2 text-xs">
                              <span className="text-[var(--text-secondary)]">
                                Cuenta Ajena ({cmp.employeeNetAnnualEur.toLocaleString('es-ES')}€ netos · coste empresa {cmp.employeeCompanyCostEur.toLocaleString('es-ES')}€) vs Autónomo:
                              </span>
                              <strong className={cmp.netDiffAnnualEur >= 0 ? 'text-[var(--status-emerald)] font-mono' : 'text-[var(--status-danger)] font-mono'}>
                                {cmp.netDiffAnnualEur >= 0 ? '+' : ''}
                                {cmp.netDiffAnnualEur.toLocaleString('es-ES')}€/año netos
                              </strong>
                            </div>
                            <p className="text-[11px] text-[var(--text-muted)] leading-relaxed m-0">
                              Cálculo orientativo con tasas FX BCE cacheadas ({fxRates?.USD ? `USD ${fxRates.USD}` : 'USD 0.92'} / {fxRates?.GBP ? `GBP ${fxRates.GBP}` : 'GBP 1.17'}). Para facturación intracomunitaria B2B aplica normalmente Inversión del Sujeto Pasivo (IVA 0% · Modelo 349); consulta Modelos 303/130 con tu asesoría fiscal.
                            </p>
                          </div>
                        );
                      })()}
                    </div>
                  );
                })()}

                {/* Enlace contextual pSEO salarial (M05-005) + Compartibilidad viral OG (M05-006) */}
                {tech && (
                  <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 rounded-[var(--r-md)] bg-[var(--accent-tint)] border border-[var(--border-subtle)] text-[13px]">
                    <span className="text-[var(--text-secondary)]">
                      Explora el informe editorial completo de {techLabel}{location ? ` en ${locLabel}` : ''}
                    </span>
                    <Link
                      href={location ? `/salarios/${tech}/${location}` : `/salarios/${tech}`}
                      className="font-mono font-medium text-[var(--accent-primary)] hover:underline"
                    >
                      Ver informe pSEO completo →
                    </Link>
                  </div>
                )}

                <div className="pt-4 border-t border-[var(--border-subtle)] space-y-3">
                  {currentSalary && Number(currentSalary) >= 10000 && (
                    <label className="inline-flex items-center gap-2 text-[12px] text-[var(--text-muted)] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={hideExactSalaryInShare}
                        onChange={(e) => setHideExactSalaryInShare(e.target.checked)}
                      />
                      Ocultar mi salario exacto al compartir tarjeta (mostrar solo % diferencial)
                    </label>
                  )}
                  <div className="flex flex-wrap items-center gap-2.5">
                    {(() => {
                      const shareQs = new URLSearchParams();
                      if (tech) shareQs.set('tech', tech);
                      if (location) shareQs.set('location', location);
                      if (experience) shareQs.set('experience', experience);
                      const curVal = Number(currentSalary);
                      if (Number.isFinite(curVal) && curVal >= 10000 && curVal <= 300000 && data?.average) {
                        if (hideExactSalaryInShare) {
                          const pctDelta = Math.round(((curVal - data.average) / data.average) * 100);
                          shareQs.set('pct', String(pctDelta));
                        } else {
                          shareQs.set('current', String(Math.round(curVal)));
                        }
                      }
                      const shareUrl = `${typeof window !== 'undefined' ? window.location.origin : ''}/salarios?${shareQs.toString()}`;
                      const ogUrl = `/api/og/salarios?${shareQs.toString()}`;
                      const shareText = `El salario medio para ${techLabel}${expLabel ? ` ${expLabel}` : ''} en ${locLabel} es de ${formatEur(data.average)} según Portal Trabajo IT.`;
                      return (
                        <>
                          <button
                            type="button"
                            onClick={async () => {
                              if (navigator.share) {
                                try {
                                  await navigator.share({ title: 'Calculadora de Salarios IT', text: shareText, url: shareUrl });
                                } catch {}
                              } else {
                                try {
                                  await navigator.clipboard.writeText(shareUrl);
                                  setCopiedShare(true);
                                  if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
                                  copyTimerRef.current = setTimeout(() => setCopiedShare(false), 2000);
                                } catch {}
                              }
                            }}
                            className="btn-secondary min-h-[44px] text-[14px]"
                          >
                            {copiedShare ? 'Enlace copiado' : 'Compartir resultado'}
                          </button>
                          <a
                            href={`https://wa.me/?text=${encodeURIComponent(`${shareText} ${shareUrl}`)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn-secondary min-h-[44px] text-[14px]"
                          >
                            WhatsApp
                          </a>
                          <a
                            href={`https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(shareUrl)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn-secondary min-h-[44px] text-[14px]"
                          >
                            LinkedIn
                          </a>
                          <a
                            href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(shareUrl)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn-secondary min-h-[44px] text-[14px]"
                          >
                            X / Twitter
                          </a>
                          <a
                            href={ogUrl}
                            download={`salario-${tech || 'it'}-${location || 'espana'}.png`}
                            className="btn-secondary min-h-[44px] text-[14px]"
                          >
                            Descargar PNG
                          </a>
                        </>
                      );
                    })()}
                  </div>
                </div>
              </div>

              {/* Grid 2x2 de percentiles (1 borde, >=13px) */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                {[
                  { label: 'Percentil 25', value: data.p25, desc: 'Entrada / Junior' },
                  { label: 'Mediana (P50)', value: data.median, desc: 'Referencia mercado' },
                  { label: 'Percentil 75', value: data.p75, desc: 'Senior / Lead' },
                  { label: 'Máximo detectado', value: data.max, desc: 'Techo salarial' },
                ].map(card => (
                  <div key={card.label} className="bg-[var(--bg-surface)] rounded-[var(--r-md)] p-4 border border-[var(--border-subtle)]">
                    <p className="font-mono text-[13px] text-[var(--text-muted)] m-0">{card.label}</p>
                    <p className="font-mono tabular-nums text-[20px] font-medium text-[var(--text-primary)] mt-1 mb-0.5">
                      {formatEur(card.value)}
                    </p>
                    <p className="text-[13px] text-[var(--text-secondary)] m-0">{card.desc}</p>
                  </div>
                ))}
              </div>

              {/* Comparativa cuánto cobro vs cuánto debería */}
              {currentSalary && data?.average && (() => {
                const current = Number(currentSalary);
                if (Number.isNaN(current) || current < 10000 || current > 300000) return null;
                const market = data.average;
                const diff = market - current;
                const pct = Math.round((diff / market) * 100);
                const isUnder = diff > 0;
                const currentBar = Math.min(100, Math.round((current / Math.max(current, market)) * 100));
                const marketBar = Math.min(100, Math.round((market / Math.max(current, market)) * 100));
                return (
                  <div className={`rounded-[var(--r-lg)] p-6 border ${isUnder ? 'bg-[var(--status-danger-tint)] border-[var(--status-danger)]/30' : 'bg-[var(--status-emerald-tint)] border-[var(--status-emerald)]/30'}`}>
                    <h3 className={`font-medium text-[17px] mb-1 m-0 ${isUnder ? 'text-[var(--status-danger)]' : 'text-[var(--status-emerald)]'}`}>
                      {isUnder ? `Por debajo de mercado (${Math.abs(pct)}%)` : `Por encima de la media (+${Math.abs(pct)}%)`}
                    </h3>
                    <p className="text-[14px] text-[var(--text-primary)] mb-4 m-0">
                      {isUnder
                        ? `Tu salario actual (${current.toLocaleString('es-ES')}€) está ${Math.abs(diff).toLocaleString('es-ES')}€ por debajo de la media de mercado (${market.toLocaleString('es-ES')}€).`
                        : `Tu salario actual (${current.toLocaleString('es-ES')}€) supera la media de mercado (${market.toLocaleString('es-ES')}€).`
                      }
                    </p>
                    <div className="space-y-3 font-mono tabular-nums text-[13px]">
                      <div>
                        <div className="flex justify-between mb-1">
                          <span className="text-[var(--text-secondary)]">Tu salario actual</span>
                          <span className="font-medium text-[var(--text-primary)]">{current.toLocaleString('es-ES')}€</span>
                        </div>
                        <div className="h-2.5 bg-[var(--bg-surface)] rounded-[var(--r-sm)] overflow-hidden border border-[var(--border-subtle)]">
                          <div className="h-full bg-[var(--text-secondary)]" style={{ width: `${currentBar}%` }} />
                        </div>
                      </div>
                      <div>
                        <div className="flex justify-between mb-1">
                          <span className="text-[var(--text-secondary)]">Media del mercado</span>
                          <span className="font-medium text-[var(--text-primary)]">{market.toLocaleString('es-ES')}€</span>
                        </div>
                        <div className="h-2.5 bg-[var(--bg-surface)] rounded-[var(--r-sm)] overflow-hidden border border-[var(--border-subtle)]">
                          <div className={`h-full ${isUnder ? 'bg-[var(--status-danger)]' : 'bg-[var(--status-emerald)]'}`} style={{ width: `${marketBar}%` }} />
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Recurso formativo integrado */}
              <div className="relative bg-[var(--bg-canvas)] border border-[var(--border-featured)] rounded-[var(--r-lg)] p-5 pl-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-4 overflow-hidden">
                <span aria-hidden="true" className="absolute inset-y-0 left-0 w-[3px] bg-[var(--status-amber)]" />
                <div className="flex-1">
                  <span className="font-mono text-[13px] text-[var(--status-amber)] block mb-1">Patrocinado · Formación</span>
                  <h3 className="font-medium text-[var(--text-primary)] text-[16px] mb-1 m-0">¿Quieres acercarte al percentil P75?</h3>
                  <p className="text-[14px] text-[var(--text-secondary)] m-0">
                    Los perfiles senior con certificaciones cloud obtienen bandas salariales superiores.
                  </p>
                </div>
                <a
                  href="https://trk.udemy.com/9VMAEj"
                  target="_blank"
                  rel="noopener noreferrer sponsored"
                  className="btn-secondary shrink-0 text-[14px]"
                >
                  Ver cursos →
                </a>
              </div>

              <p className="text-center text-[13px] text-[var(--text-muted)] m-0">
                * Datos calculados a partir de las ofertas publicadas en{' '}
                <Link href="/" className="text-[var(--accent-primary)] hover:underline">Portal Trabajo IT</Link>{' '}
                con salario visible.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
