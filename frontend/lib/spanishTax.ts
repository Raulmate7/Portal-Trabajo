import { FX_TO_EUR } from './salary';

/**
 * Motor fiscal determinista Bruto -> Neto España 2026 (M05-002).
 * Calcula cotización del trabajador a la Seguridad Social (incluyendo MEI y tope base máxima)
 * y cuota IRPF por tramos (escala estatal + escalas autonómicas principales).
 */

export type SpanishTaxRegion =
  | 'madrid'
  | 'cataluna'
  | 'andalucia'
  | 'valencia'
  | 'pais_vasco'
  | 'general';

export const SPANISH_TAX_REGIONS: Array<{ id: SpanishTaxRegion; label: string }> = [
  { id: 'madrid', label: 'Comunidad de Madrid' },
  { id: 'cataluna', label: 'Cataluña' },
  { id: 'andalucia', label: 'Andalucía' },
  { id: 'valencia', label: 'Comunidad Valenciana' },
  { id: 'pais_vasco', label: 'País Vasco (orientativo)' },
  { id: 'general', label: 'Resto de España (Estándar)' },
];

export interface NetSalaryInput {
  grossAnnual: number;
  region?: SpanishTaxRegion;
  payments?: 12 | 14;
  childrenCount?: number;
}

export interface NetSalaryBreakdown {
  grossAnnual: number;
  netAnnual: number;
  netMonthly: number;
  irpfAnnual: number;
  socialSecurityAnnual: number;
  effectiveTaxRatePct: number;
  payments: 12 | 14;
}

interface TaxBracket {
  upTo: number;
  rate: number;
}

// Escala estatal base (mitad estatal del IRPF)
const STATE_BRACKETS: TaxBracket[] = [
  { upTo: 12450, rate: 0.095 },
  { upTo: 20200, rate: 0.12 },
  { upTo: 35200, rate: 0.15 },
  { upTo: 60000, rate: 0.185 },
  { upTo: 300000, rate: 0.225 },
  { upTo: Infinity, rate: 0.245 },
];

// Escalas autonómicas orientativas vigentes
const REGIONAL_BRACKETS: Record<SpanishTaxRegion, TaxBracket[]> = {
  madrid: [
    { upTo: 12960, rate: 0.085 },
    { upTo: 18433, rate: 0.107 },
    { upTo: 34350, rate: 0.128 },
    { upTo: 55601, rate: 0.174 },
    { upTo: Infinity, rate: 0.205 },
  ],
  cataluna: [
    { upTo: 12450, rate: 0.105 },
    { upTo: 17707, rate: 0.12 },
    { upTo: 21000, rate: 0.14 },
    { upTo: 33007, rate: 0.15 },
    { upTo: 53407, rate: 0.188 },
    { upTo: 90000, rate: 0.215 },
    { upTo: 120000, rate: 0.235 },
    { upTo: 175000, rate: 0.245 },
    { upTo: Infinity, rate: 0.255 },
  ],
  andalucia: [
    { upTo: 13000, rate: 0.095 },
    { upTo: 21100, rate: 0.12 },
    { upTo: 35200, rate: 0.15 },
    { upTo: 60000, rate: 0.185 },
    { upTo: Infinity, rate: 0.225 },
  ],
  valencia: [
    { upTo: 12000, rate: 0.09 },
    { upTo: 22000, rate: 0.12 },
    { upTo: 32000, rate: 0.15 },
    { upTo: 42000, rate: 0.175 },
    { upTo: 52000, rate: 0.20 },
    { upTo: 65000, rate: 0.225 },
    { upTo: 80000, rate: 0.25 },
    { upTo: 120000, rate: 0.265 },
    { upTo: 140000, rate: 0.275 },
    { upTo: 175000, rate: 0.285 },
    { upTo: Infinity, rate: 0.295 },
  ],
  pais_vasco: [
    { upTo: 16890, rate: 0.23 },
    { upTo: 33780, rate: 0.28 },
    { upTo: 50670, rate: 0.35 },
    { upTo: 72270, rate: 0.40 },
    { upTo: 100340, rate: 0.45 },
    { upTo: Infinity, rate: 0.49 },
  ],
  general: [
    { upTo: 12450, rate: 0.095 },
    { upTo: 20200, rate: 0.12 },
    { upTo: 35200, rate: 0.15 },
    { upTo: 60000, rate: 0.185 },
    { upTo: Infinity, rate: 0.225 },
  ],
};

function computeProgressiveTax(base: number, brackets: TaxBracket[]): number {
  if (base <= 0) return 0;
  let tax = 0;
  let prev = 0;
  for (const b of brackets) {
    if (base <= prev) break;
    const taxableSlice = Math.min(base, b.upTo) - prev;
    if (taxableSlice > 0) {
      tax += taxableSlice * b.rate;
    }
    prev = b.upTo;
  }
  return tax;
}

/**
 * Reducción Art. 20 LIRPF por obtención de rendimientos del trabajo (dos tramos exactos).
 */
function computeWorkReduction(netWorkIncome: number): number {
  if (netWorkIncome <= 14852) return 7302;
  if (netWorkIncome <= 17673.52) return 7302 - 1.75 * (netWorkIncome - 14852);
  if (netWorkIncome < 19747.5) return Math.max(0, 2364.34 - 1.14 * (netWorkIncome - 17673.52));
  return 0;
}

export function calculateSpanishNetSalary(input: NetSalaryInput): NetSalaryBreakdown {
  const grossAnnual = Math.max(0, Number(input.grossAnnual) || 0);
  const region: SpanishTaxRegion = input.region || 'madrid';
  const payments: 12 | 14 = input.payments === 14 ? 14 : 12;
  const childrenCount = Math.max(0, Math.min(6, Math.floor(Number(input.childrenCount) || 0)));

  if (grossAnnual <= 0) {
    return {
      grossAnnual: 0,
      netAnnual: 0,
      netMonthly: 0,
      irpfAnnual: 0,
      socialSecurityAnnual: 0,
      effectiveTaxRatePct: 0,
      payments,
    };
  }

  // Cotización trabajador 2026: 4.70% CC + 1.55% Desempleo + 0.10% FP + 0.15% MEI = 6.50%
  const SS_RATE = 0.065;
  const SS_MAX_ANNUAL_BASE = 61214.4; // Base máxima 2026 (5.101,20 €/mes x 12)
  const ssBase = Math.min(SS_MAX_ANNUAL_BASE, grossAnnual);
  let socialSecurityAnnual = ssBase * SS_RATE;

  // Cotización adicional de solidaridad 2026 (cuota obrera ~1/6 de los tipos totales sobre exceso)
  if (grossAnnual > SS_MAX_ANNUAL_BASE) {
    const excess = grossAnnual - SS_MAX_ANNUAL_BASE;
    const t1 = Math.min(excess, SS_MAX_ANNUAL_BASE * 0.1);
    const t2 = Math.min(Math.max(0, excess - SS_MAX_ANNUAL_BASE * 0.1), SS_MAX_ANNUAL_BASE * 0.4);
    const t3 = Math.max(0, excess - SS_MAX_ANNUAL_BASE * 0.5);
    socialSecurityAnnual += t1 * 0.0019 + t2 * 0.0021 + t3 * 0.0024;
  }
  socialSecurityAnnual = Math.round(socialSecurityAnnual);

  const netWorkIncome = Math.max(0, grossAnnual - socialSecurityAnnual - 2000);
  const workReduction = computeWorkReduction(netWorkIncome);
  const taxableBase = Math.max(0, netWorkIncome - workReduction);

  const personalMinimum = 5550 + (childrenCount > 0 ? 2400 + Math.max(0, childrenCount - 1) * 2700 : 0);

  let irpfRaw = 0;
  if (region === 'pais_vasco') {
    const foralBrackets = REGIONAL_BRACKETS.pais_vasco;
    const grossTax = computeProgressiveTax(taxableBase, foralBrackets);
    const minTax = computeProgressiveTax(personalMinimum, foralBrackets);
    irpfRaw = Math.max(0, grossTax - minTax);
  } else {
    const stateTax = Math.max(
      0,
      computeProgressiveTax(taxableBase, STATE_BRACKETS) - computeProgressiveTax(personalMinimum, STATE_BRACKETS)
    );
    const regBrackets = REGIONAL_BRACKETS[region] || REGIONAL_BRACKETS.general;
    const regTax = Math.max(
      0,
      computeProgressiveTax(taxableBase, regBrackets) - computeProgressiveTax(personalMinimum, regBrackets)
    );
    irpfRaw = stateTax + regTax;
  }

  const irpfAnnual = Math.round(irpfRaw);
  const netAnnual = Math.max(0, Math.round(grossAnnual - socialSecurityAnnual - irpfAnnual));
  const netMonthly = Math.round(netAnnual / payments);
  const effectiveTaxRatePct = Number((((socialSecurityAnnual + irpfAnnual) / grossAnnual) * 100).toFixed(1));

  return {
    grossAnnual: Math.round(grossAnnual),
    netAnnual,
    netMonthly,
    irpfAnnual,
    socialSecurityAnnual,
    effectiveTaxRatePct,
    payments,
  };
}

/**
 * M05-003: Comparador Cuenta Ajena (España) vs Autónomo / Contractor Remoto Internacional.
 */
export interface ContractorComparisonInput {
  employeeGrossEur: number;
  contractorAmount: number;
  contractorCurrency: 'EUR' | 'USD' | 'GBP';
  contractorPeriod: 'annual' | 'daily' | 'hourly';
  region?: SpanishTaxRegion;
  firstYearFlatReta?: boolean;
  deductibleExpensesAnnualEur?: number;
  childrenCount?: number;
  fxRates?: Partial<Record<'EUR' | 'USD' | 'GBP', number>>;
}

export interface ContractorComparisonResult {
  employeeGrossEur: number;
  employeeNetAnnualEur: number;
  employeeCompanyCostEur: number;
  contractorBillingAnnualEur: number;
  contractorRetaAnnualEur: number;
  contractorIrpfAnnualEur: number;
  contractorNetAnnualEur: number;
  contractorNetMonthlyEur: number;
  breakEvenBillingAnnualEur: number;
  netDiffAnnualEur: number;
}

function computeRetaAnnual2026(monthlyNetYieldEur: number, firstYearFlatReta: boolean): number {
  if (firstYearFlatReta) return 80 * 12;
  if (monthlyNetYieldEur <= 1166) return 260 * 12;
  if (monthlyNetYieldEur <= 1700) return 294 * 12;
  if (monthlyNetYieldEur <= 2330) return 350 * 12;
  if (monthlyNetYieldEur <= 3190) return 420 * 12;
  if (monthlyNetYieldEur <= 4050) return 500 * 12;
  return 590 * 12;
}

function computeContractorNetForBilling(
  billingAnnualEur: number,
  expenses: number,
  region: SpanishTaxRegion,
  firstYearFlatReta: boolean,
  childrenCount: number
): { retaAnnual: number; irpfAnnual: number; netAnnual: number } {
  // Descontar 7% de gastos de difícil justificación al determinar rendimiento neto mensual computable para RETA
  const prelimYieldMonthly = Math.max(0, ((billingAnnualEur - expenses) * 0.93) / 12);
  const retaAnnual = computeRetaAnnual2026(prelimYieldMonthly, firstYearFlatReta);

  // Estimación directa simplificada: -RETA - gastos - 7% gastos de difícil justificación (tope 2000€)
  const netBeforeHard = Math.max(0, billingAnnualEur - retaAnnual - expenses);
  const hardDeduction = Math.min(2000, Math.round(netBeforeHard * 0.07));
  const taxableBase = Math.max(0, netBeforeHard - hardDeduction);
  const personalMinimum = 5550 + (childrenCount > 0 ? 2400 + Math.max(0, childrenCount - 1) * 2700 : 0);

  let irpfRaw = 0;
  if (region === 'pais_vasco') {
    irpfRaw = Math.max(
      0,
      computeProgressiveTax(taxableBase, REGIONAL_BRACKETS.pais_vasco) -
        computeProgressiveTax(personalMinimum, REGIONAL_BRACKETS.pais_vasco)
    );
  } else {
    const stateTax = Math.max(
      0,
      computeProgressiveTax(taxableBase, STATE_BRACKETS) -
        computeProgressiveTax(personalMinimum, STATE_BRACKETS)
    );
    const regBrackets = REGIONAL_BRACKETS[region] || REGIONAL_BRACKETS.general;
    const regTax = Math.max(
      0,
      computeProgressiveTax(taxableBase, regBrackets) - computeProgressiveTax(personalMinimum, regBrackets)
    );
    irpfRaw = stateTax + regTax;
  }

  const irpfAnnual = Math.round(irpfRaw);
  const netAnnual = Math.max(0, Math.round(billingAnnualEur - expenses - retaAnnual - irpfAnnual));
  return { retaAnnual, irpfAnnual, netAnnual };
}

export function calculateContractorVsEmployeeComparison(
  input: ContractorComparisonInput
): ContractorComparisonResult {
  const region: SpanishTaxRegion = input.region || 'madrid';
  const childrenCount = Math.max(0, Math.min(6, Math.floor(Number(input.childrenCount) || 0)));
  const empGross = Math.max(0, Number(input.employeeGrossEur) || 0);
  const empBreakdown = calculateSpanishNetSalary({
    grossAnnual: empGross,
    region,
    payments: 12,
    childrenCount,
  });
  const employeeCompanyCostEur = Math.round(empGross * 1.315);

  const fx =
    input.fxRates?.[input.contractorCurrency] ??
    FX_TO_EUR[input.contractorCurrency] ??
    1.0;
  const rawAmt = Math.max(0, Number(input.contractorAmount) || 0);
  const annualOriginal =
    input.contractorPeriod === 'daily'
      ? rawAmt * 220
      : input.contractorPeriod === 'hourly'
      ? rawAmt * 1760
      : rawAmt;
  const contractorBillingAnnualEur = Math.round(annualOriginal * fx);

  const expenses = Math.max(0, Number(input.deductibleExpensesAnnualEur) || 0);
  const firstYearFlatReta = Boolean(input.firstYearFlatReta);
  const contractorCalc = computeContractorNetForBilling(
    contractorBillingAnnualEur,
    expenses,
    region,
    firstYearFlatReta,
    childrenCount
  );
  const contractorRetaAnnualEur = contractorCalc.retaAnnual;
  const contractorIrpfAnnualEur = contractorCalc.irpfAnnual;
  const contractorNetAnnualEur = contractorCalc.netAnnual;
  const contractorNetMonthlyEur = Math.round(contractorNetAnnualEur / 12);

  // Búsqueda binaria sobre la función real de neto autónomo (equivale a neto por cuenta ajena +10% buffer)
  const targetNetWithBuffer = empBreakdown.netAnnual * 1.1;
  let breakEvenBillingAnnualEur = 0;
  if (targetNetWithBuffer > 0) {
    let low = Math.max(0, targetNetWithBuffer + expenses);
    let high = Math.max(low * 2.5, empGross * 2.5 + expenses + 20000);
    for (let i = 0; i < 18; i++) {
      const mid = (low + high) / 2;
      const cand = computeContractorNetForBilling(mid, expenses, region, firstYearFlatReta, childrenCount);
      if (cand.netAnnual >= targetNetWithBuffer) {
        high = mid;
      } else {
        low = mid;
      }
    }
    breakEvenBillingAnnualEur = Math.round((low + high) / 2);
  }

  return {
    employeeGrossEur: Math.round(empGross),
    employeeNetAnnualEur: empBreakdown.netAnnual,
    employeeCompanyCostEur,
    contractorBillingAnnualEur,
    contractorRetaAnnualEur,
    contractorIrpfAnnualEur,
    contractorNetAnnualEur,
    contractorNetMonthlyEur,
    breakEvenBillingAnnualEur,
    netDiffAnnualEur: contractorNetAnnualEur - empBreakdown.netAnnual,
  };
}
