/**
 * R3-M03-030: `'paypal'` se mantiene exclusivamente como `@deprecated` para lectura histórica (PayPal PDT retirado).
 */
export type LedgerProvider = 'stripe' | /** @deprecated solo lectura histórica */ 'paypal' | 'adsense' | 'affiliate' | 'manual';

export const LEDGER_PRODUCT_LINES = [
  'sponsored_job',
  'newsletter_sponsor',
  'display_sponsor',
  'market_report',
  'premium_candidate',
  'adsense',
  'affiliate',
  'other',
] as const;

export const CHECKOUT_PRODUCT_LINES = [
  'sponsored_job',
  'newsletter_sponsor',
  'display_sponsor',
  'market_report',
  'premium_candidate',
] as const;

export type LedgerProductLine = (typeof LEDGER_PRODUCT_LINES)[number];
export type LedgerStatus = 'succeeded' | 'refunded' | 'failed' | 'disputed';

export function mapStripeMetadataToProductLine(rawType: string | null | undefined): LedgerProductLine {
  switch ((rawType || '').trim()) {
    case 'sponsored_job':
    case 'job_pack':
      return 'sponsored_job';
    case 'newsletter_sponsor':
      return 'newsletter_sponsor';
    case 'display_sponsor':
      return 'display_sponsor';
    case 'market_report':
      return 'market_report';
    case 'premium_candidate':
      return 'premium_candidate';
    default:
      return 'other';
  }
}

/**
 * Estima la comisión estándar de Stripe EEA (1,5 % + 0,25 €) cuando el webhook no incluye balance_transaction.
 */
export function estimateStripeFeeCents(grossCents: number): number {
  if (!Number.isFinite(grossCents) || grossCents <= 0) return 0;
  return Math.round(grossCents * 0.015) + 25;
}

/**
 * Escapa celdas CSV contra Formula Injection (=, +, -, @, tab) según RFC 4180.
 */
export function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}
