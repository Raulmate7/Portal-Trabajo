import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CHECKOUT_PRODUCT_LINES,
  LEDGER_PRODUCT_LINES,
  mapStripeMetadataToProductLine,
} from '../lib/paymentsLedgerPure';
import { METRICS_ROUTE_GROUPS } from '../lib/metricsCollect';

const FE_DIR = process.cwd();

test('R3-M03-001 & R3-M03-003: webhook Stripe cubre ciclo completo display_sponsor y revocación job_pack', () => {
  const webhookSrc = fs.readFileSync(path.join(FE_DIR, 'app/api/webhooks/stripe/route.ts'), 'utf8');
  assert.match(webhookSrc, /resolveSubscriptionMeta/);
  assert.match(webhookSrc, /subMeta\.type === 'display_sponsor'/);
  assert.match(webhookSrc, /INTERVAL 35 DAY/);
  assert.match(webhookSrc, /productLine: 'display_sponsor'/);
  assert.match(webhookSrc, /status = 'impagado'/);
  assert.match(webhookSrc, /cache:ads:active_sponsors:v1/);

  // Revocación de job_pack en reembolsos/disputas
  assert.match(webhookSrc, /resolvedMetaType === 'job_pack'/);
  assert.match(webhookSrc, /UPDATE recruiter_credits SET credits_remaining = 0, expires_at = NOW\(\)/);
  assert.match(webhookSrc, /CONCAT\('credit:', \$1, ':%'\)/);
  assert.match(webhookSrc, /topic: 'security'/);
});

test('R3-M03-002: PublicidadClient sin IDs DOM duplicados y display_success verificado en Stripe', () => {
  const pubSrc = fs.readFileSync(path.join(FE_DIR, 'app/(es)/publicidad/PublicidadClient.tsx'), 'utf8');
  const ids = Array.from(pubSrc.matchAll(/\bid="([^"]+)"/g)).map((m) => m[1]);
  const seen = new Set<string>();
  const duplicates: string[] = [];
  for (const id of ids) {
    if (seen.has(id)) duplicates.push(id);
    seen.add(id);
  }
  assert.deepEqual(duplicates, [], `IDs DOM duplicados en PublicidadClient.tsx: ${duplicates.join(', ')}`);
  assert.match(pubSrc, /isDisplaySuccess && paymentVerified === 'paid'/);
  assert.match(pubSrc, /type=display_sponsor/);

  const verifySrc = fs.readFileSync(path.join(FE_DIR, 'app/api/checkout/newsletter/verify/route.ts'), 'utf8');
  assert.match(verifySrc, /display_sponsor/);
  assert.match(verifySrc, /newsletter_sponsor/);
});

test('R3-M03-004: tax_behavior explícito (inclusive en B2C, exclusive en B2B)', () => {
  const b2cPremium = fs.readFileSync(path.join(FE_DIR, 'app/api/checkout/premium-candidate/route.ts'), 'utf8');
  assert.match(b2cPremium, /tax_behavior: 'inclusive'/);

  const report = fs.readFileSync(path.join(FE_DIR, 'app/api/checkout/report/route.ts'), 'utf8');
  assert.match(report, /tax_behavior: selectedType === 'full' \? 'inclusive' : 'exclusive'/);

  for (const rel of [
    'app/api/checkout/route.ts',
    'app/api/checkout/pack/route.ts',
    'app/api/checkout/display-sponsor/route.ts',
    'app/api/checkout/renew/route.ts',
    'app/api/checkout/newsletter/route.ts',
  ]) {
    const src = fs.readFileSync(path.join(FE_DIR, rel), 'utf8');
    assert.match(src, /tax_behavior: 'exclusive'/, `Falta tax_behavior: 'exclusive' en ${rel}`);
  }
});

test('R3-M10-005 & R3-M10-006: paridad display_sponsor/companies y separación ad_impression', () => {
  assert.ok(LEDGER_PRODUCT_LINES.includes('display_sponsor'));
  assert.ok(CHECKOUT_PRODUCT_LINES.includes('display_sponsor'));
  assert.equal(mapStripeMetadataToProductLine('display_sponsor'), 'display_sponsor');
  assert.ok(METRICS_ROUTE_GROUPS.includes('companies'));

  const metricasSrc = fs.readFileSync(path.join(FE_DIR, 'app/api/admin/metricas/route.ts'), 'utf8');
  assert.match(metricasSrc, /CHECKOUT_PRODUCT_LINES/);
  assert.match(metricasSrc, /METRICS_ROUTE_GROUPS/);
  assert.match(metricasSrc, /ad_impression/);
  assert.match(metricasSrc, /adImpressions/);

  const ledgerSrc = fs.readFileSync(path.join(FE_DIR, 'app/api/admin/metricas/ledger/route.ts'), 'utf8');
  assert.match(ledgerSrc, /LEDGER_PRODUCT_LINES/);
  assert.match(ledgerSrc, /METRICS_ROUTE_GROUPS/);

  const clientSrc = fs.readFileSync(path.join(FE_DIR, 'app/(es)/admin/metricas/MetricasClient.tsx'), 'utf8');
  assert.match(clientSrc, /value="display_sponsor"/);

  const collectSrc = fs.readFileSync(path.join(FE_DIR, 'app/api/metrics/collect/route.ts'), 'utf8');
  assert.match(collectSrc, /'ad_impression'/);
  assert.match(collectSrc, /eventType === 'ad_impression' \? 300/);

  const adBannerSrc = fs.readFileSync(path.join(FE_DIR, 'components/AdBanner.tsx'), 'utf8');
  assert.match(adBannerSrc, /eventType: 'ad_impression'/);
  assert.doesNotMatch(adBannerSrc, /eventType: 'cta_click',\s*entitySlug: `sponsor_impression:/);
});
