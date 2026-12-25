import { resolveDomainSecret } from '@/lib/secrets';
import { logSecurityEvent } from '@/lib/securityLogger';
import { sendTelegramAdminMessage } from '@/lib/telegramAdmin';
import crypto from 'crypto';
import pool from '@/lib/db';
import {
  escapeCsvCell,
  estimateStripeFeeCents,
  LedgerProductLine,
  LedgerProvider,
  LedgerStatus,
  mapStripeMetadataToProductLine,
} from './paymentsLedgerPure';

export {
  escapeCsvCell,
  estimateStripeFeeCents,
  mapStripeMetadataToProductLine,
  type LedgerProductLine,
  type LedgerProvider,
  type LedgerStatus,
};

export function hashCustomerRef(rawRef: string | null | undefined): string | null {
  if (!rawRef || typeof rawRef !== 'string') return null;
  const normalized = rawRef.trim().toLowerCase();
  if (!normalized) return null;
  const salt = resolveDomainSecret('ledger_ref', ['ADMIN_SESSION_SECRET']);
  return crypto.createHash('sha256').update(`${normalized}:${salt}`).digest('hex');
}

export interface RecordLedgerParams {
  provider: LedgerProvider;
  providerEventId: string;
  productLine: LedgerProductLine;
  amountGrossCents: number;
  feeCents?: number | null;
  currency?: string;
  status: LedgerStatus;
  customerRef?: string | null;
  metadata?: Record<string, unknown>;
  occurredAt?: Date | string;
}

export async function recordPaymentLedgerEntry(params: RecordLedgerParams): Promise<boolean> {
  // R3-M03-030: Bloquear nuevas escrituras accidentales de proveedor 'paypal' retirado
  if (params.provider === 'paypal' && params.metadata?.historicalMigration !== true) {
    console.warn('[paymentsLedger] Rechazada escritura nueva con proveedor paypal deprecado:', params.providerEventId);
    return false;
  }
  const gross = Math.round(params.amountGrossCents);
  const fee =
    typeof params.feeCents === 'number' && Number.isFinite(params.feeCents)
      ? Math.round(params.feeCents)
      : params.provider === 'stripe' && params.status === 'succeeded'
      ? estimateStripeFeeCents(gross)
      : 0;
  const net = gross - fee;
  const currency = (params.currency || 'EUR').toUpperCase().slice(0, 3);
  const customerHash = hashCustomerRef(params.customerRef);
  const occurredIso =
    params.occurredAt instanceof Date
      ? params.occurredAt.toISOString().slice(0, 19).replace('T', ' ')
      : typeof params.occurredAt === 'string' && params.occurredAt
      ? params.occurredAt.slice(0, 19).replace('T', ' ')
      : null;

  const metaJson = params.metadata ? JSON.stringify(params.metadata) : null;

  try {
    await pool.query(
      `INSERT INTO payments_ledger (
         provider, provider_event_id, product_line,
         amount_gross_cents, fee_cents, amount_net_cents,
         currency, status, customer_hash, metadata_json, occurred_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, COALESCE($11, NOW()))
       ON DUPLICATE KEY UPDATE
         product_line = VALUES(product_line),
         status = VALUES(status),
         amount_gross_cents = VALUES(amount_gross_cents),
         fee_cents = VALUES(fee_cents),
         amount_net_cents = VALUES(amount_net_cents),
         metadata_json = COALESCE(VALUES(metadata_json), metadata_json)`,
      [
        params.provider,
        params.providerEventId.slice(0, 128),
        params.productLine,
        gross,
        fee,
        net,
        currency,
        params.status,
        customerHash,
        metaJson,
        occurredIso,
      ]
    );
    return true;
  } catch (err) {
    console.error('Error registrando apunte en payments_ledger:', err);
    await logSecurityEvent('SECURITY_WARN', 'ledger_write_failed', {
      provider: params.provider,
      providerEventId: params.providerEventId,
      productLine: params.productLine,
      status: params.status,
    }).catch(() => {});
    await sendTelegramAdminMessage(
      `⚠️ <b>Fallo contable en payments_ledger</b>\nProvider: ${params.provider} · Línea: ${params.productLine} · Estado: ${params.status}\nEvent: <code>${params.providerEventId.slice(0, 48)}</code>`,
      { topic: 'security', parseMode: 'HTML' }
    ).catch(() => {});
    return false;
  }
}
