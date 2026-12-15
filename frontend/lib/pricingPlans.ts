/**
 * Definición canónica centralizada de planes y tarifas para ofertas de empleo B2B.
 * Fuente única de verdad para prevenir desajustes entre la UI pública y la pasarela de pagos (VULN-14).
 */
export interface JobPlanConfig {
  id: 'destacado_basico' | 'destacado_pro' | 'destacado_enterprise';
  name: string;
  priceEur: number;
  unitAmountCents: number;
  durationDays: number;
  description: string;
  badge: string;
}

export const JOB_PRICING_PLANS: Record<string, JobPlanConfig> = {
  destacado_basico: {
    id: 'destacado_basico',
    name: 'Destacado Básico',
    priceEur: 9,
    unitAmountCents: 900,
    durationDays: 15,
    description: 'Fijada arriba en el buscador por 15 días con diseño premium dorado.',
    badge: '⭐ Destacada (15 días)',
  },
  destacado_pro: {
    id: 'destacado_pro',
    name: 'Destacado Pro',
    priceEur: 19,
    unitAmountCents: 1900,
    durationDays: 30,
    description: 'Fijada arriba 30 días + Inclusión destacada en la Newsletter semanal para programadores.',
    badge: '⭐ Destacada Pro (30 días)',
  },
  destacado_enterprise: {
    id: 'destacado_enterprise',
    name: 'Destacado Enterprise',
    priceEur: 49,
    unitAmountCents: 4900,
    durationDays: 30,
    description: 'Cobertura total 30 días: Newsletter exclusiva + Difusión multicanal en Telegram y Redes Sociales.',
    badge: '🚀 Enterprise (30 días)',
  },
};

export const VALID_JOB_PLAN_IDS = new Set(Object.keys(JOB_PRICING_PLANS));

export const NEWSLETTER_SPONSOR_AMOUNT_CENTS = 4900;
export const PREMIUM_CANDIDATE_AMOUNT_CENTS = 499;
export const DISPLAY_BANNER_MONTHLY_AMOUNT_CENTS = 7900;

export const PREMIUM_CANDIDATE_PLANS = {
  monthly: {
    id: 'monthly',
    unitAmountCents: 499,
    interval: 'month' as const,
    label: 'Mensual (4,99 €/mes)',
  },
  yearly: {
    id: 'yearly',
    unitAmountCents: 3990,
    interval: 'year' as const,
    label: 'Anual (39,90 €/año · Ahorra 33%)',
  },
} as const;

export type PremiumCandidateInterval = keyof typeof PREMIUM_CANDIDATE_PLANS;

export function getExpectedPremiumCandidateAmountCents(rawInterval?: string | null): number {
  return (rawInterval || '').toString().trim().toLowerCase() === 'yearly'
    ? PREMIUM_CANDIDATE_PLANS.yearly.unitAmountCents
    : PREMIUM_CANDIDATE_PLANS.monthly.unitAmountCents;
}

export const MARKET_REPORT_PLANS = {
  full: { id: 'full', unitAmountCents: 999 },
  enterprise: { id: 'enterprise', unitAmountCents: 4900 },
} as const;

export function getExpectedJobPlanAmountCents(plan?: string | null): number {
  const normalized = (plan || 'destacado_pro').toString().trim().toLowerCase();
  const canonical = normalized === 'destacado_30d' ? 'destacado_pro' : normalized;
  return JOB_PRICING_PLANS[canonical]?.unitAmountCents ?? JOB_PRICING_PLANS.destacado_pro.unitAmountCents;
}

export function getExpectedMarketReportAmountCents(plan?: string | null): number {
  const normalized = (plan || 'full').toString().trim().toLowerCase();
  return normalized === 'enterprise'
    ? MARKET_REPORT_PLANS.enterprise.unitAmountCents
    : MARKET_REPORT_PLANS.full.unitAmountCents;
}

/**
 * SEC-2026-029: Validación estricta de importe pagado (bloquea amount_total === 0, null o NaN).
 */
export function isValidPaidAmount(amountTotal: unknown, expectedMinCents: number): boolean {
  return (
    typeof amountTotal === 'number' &&
    Number.isFinite(amountTotal) &&
    Number.isFinite(expectedMinCents) &&
    expectedMinCents > 0 &&
    amountTotal >= expectedMinCents
  );
}

/**
 * M03-009: Valida importe en Stripe Checkout considerando cupones aplicados (`amount_discount > 0`).
 * Exige que el subtotal previo al cupón cubra el precio esperado y que el pago final sea >= 100 céntimos (1 €).
 */
export function isValidCheckoutPaidAmount(params: {
  amountTotal: unknown;
  amountSubtotal?: unknown;
  amountDiscount?: unknown;
  expectedMinCents: number;
}): boolean {
  const { amountTotal, amountSubtotal, amountDiscount, expectedMinCents } = params;
  if (typeof amountDiscount === 'number' && Number.isFinite(amountDiscount) && amountDiscount > 0) {
    return isValidPaidAmount(amountSubtotal, expectedMinCents) && isValidPaidAmount(amountTotal, 100);
  }
  return isValidPaidAmount(amountTotal, expectedMinCents);
}

