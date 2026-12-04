import test from 'node:test';
import assert from 'node:assert/strict';
import {
  escapeCsvCell,
  estimateStripeFeeCents,
  mapStripeMetadataToProductLine,
} from '../lib/paymentsLedgerPure';

test('Mapea productos Stripe y calcula comisiones estándar EEA correctamente', () => {
  assert.equal(mapStripeMetadataToProductLine('sponsored_job'), 'sponsored_job');
  assert.equal(mapStripeMetadataToProductLine('newsletter_sponsor'), 'newsletter_sponsor');
  assert.equal(mapStripeMetadataToProductLine('market_report'), 'market_report');
  assert.equal(mapStripeMetadataToProductLine('premium_candidate'), 'premium_candidate');
  assert.equal(mapStripeMetadataToProductLine(undefined), 'sponsored_job');
  assert.equal(mapStripeMetadataToProductLine('custom_addon'), 'other');

  // 19.00 € = 1900 céntimos -> round(28.5) + 25 = 54 céntimos
  assert.equal(estimateStripeFeeCents(1900), 54);
  assert.equal(estimateStripeFeeCents(0), 0);
  assert.equal(estimateStripeFeeCents(-500), 0);
});

test('Escapa CSV contra Formula Injection y comillas RFC 4180', () => {
  assert.equal(escapeCsvCell('=CMD("calc")'), '"\'=CMD(""calc"")"');
  assert.equal(escapeCsvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(escapeCsvCell('+49.00'), "'+49.00");
  assert.equal(escapeCsvCell('@evil'), "'@evil");
  assert.equal(escapeCsvCell('Normal, texto'), '"Normal, texto"');
  assert.equal(escapeCsvCell('19.00'), '19.00');
});
