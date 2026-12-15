import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import crypto from 'crypto';
import { z } from 'zod';
import {
  recordAdminAuditLog,
  verifyAdminSessionTokenAsync,
} from '@/lib/adminAuth';
import { recordPaymentLedgerEntry } from '@/lib/paymentsLedger';
import { adminActionLimiter, execLocalRedisCommands, getClientIp } from '@/lib/rate-limit';
import { readCookieWithLegacyFallback } from '@/lib/cookieNames';
import { getMadridDateKey } from '@/lib/metricsCollect';

export const dynamic = 'force-dynamic';

const METRICS_CACHE_RANGES = ['today', '7d', '14d', '30d', '90d'];
const METRICS_CACHE_GROUPS = [
  'all',
  'home',
  'job',
  'pseo_jobs',
  'editorial',
  'salaries',
  'glossary',
  'resources',
  'monetization',
  'other',
];

const manualLedgerSchema = z.object({
  provider: z.enum(['stripe', 'paypal', 'adsense', 'affiliate', 'manual']),
  productLine: z.enum([
    'sponsored_job',
    'newsletter_sponsor',
    'market_report',
    'premium_candidate',
    'adsense',
    'affiliate',
    'other',
  ]),
  amountEur: z.number().min(-100000).max(100000),
  feeEur: z.number().min(0).max(50000).default(0),
  status: z.enum(['succeeded', 'refunded']).default('succeeded'),
  note: z.string().trim().max(180).optional(),
  occurredDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

export async function POST(req: NextRequest) {
  const clientIp = getClientIp(req);
  const ipLimit = await adminActionLimiter.limitKeyAsync(`admin_ledger_post:${clientIp}`);
  if (!ipLimit.success) {
    return NextResponse.json({ error: 'Demasiadas peticiones' }, { status: 429 });
  }

  const cookieStore = await cookies();
  const sessionToken = readCookieWithLegacyFallback((n) => cookieStore.get(n)?.value, 'admin_session');
  if (!(await verifyAdminSessionTokenAsync(sessionToken))) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  const rawBody = await req.json().catch(() => null);
  const parsed = manualLedgerSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Datos inválidos para apunte contable.' }, { status: 400 });
  }

  const d = parsed.data;
  const grossCents = Math.round(d.amountEur * 100);
  const feeCents = Math.round(d.feeEur * 100);
  const eventId = `manual_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
  const occurredAt = d.occurredDate ? `${d.occurredDate} 12:00:00` : undefined;

  await recordPaymentLedgerEntry({
    provider: d.provider,
    providerEventId: eventId,
    productLine: d.productLine,
    amountGrossCents: d.status === 'refunded' ? -Math.abs(grossCents) : grossCents,
    feeCents,
    currency: 'EUR',
    status: d.status,
    metadata: { manual_entry: true, note: d.note || '' },
    occurredAt,
  });

  await recordAdminAuditLog({
    eventType: 'admin_ledger_manual_entry',
    clientIp,
    userAgent: req.headers.get('user-agent'),
    success: true,
    details: `${d.provider}/${d.productLine}: ${d.amountEur.toFixed(2)} EUR`,
  });

  const redisUrl = process.env.REDIS_URL;
  if (redisUrl) {
    const madridToday = getMadridDateKey();
    const keysToDelete: string[] = [];
    for (const r of METRICS_CACHE_RANGES) {
      for (const g of METRICS_CACHE_GROUPS) {
        keysToDelete.push(`admin:metricas:v2:${madridToday}:${r}:${g}`);
      }
    }
    await execLocalRedisCommands(redisUrl, [['DEL', ...keysToDelete]]).catch(() => {});
  }

  return NextResponse.json({ ok: true, eventId });
}
