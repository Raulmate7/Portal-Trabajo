import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getMonetizationFlags, isDisplayAdsAllowedOnPath } from '../lib/monetizationFlags';

const CWD = process.cwd();
const ROOT = fs.existsSync(path.join(CWD, 'app')) ? CWD : path.join(CWD, 'frontend');

test('Phase 7: display ads allowed only on substantial editorial/calculator/guide routes', () => {
  assert.equal(isDisplayAdsAllowedOnPath('/'), false);
  assert.equal(isDisplayAdsAllowedOnPath('/en'), false);
  assert.equal(isDisplayAdsAllowedOnPath('/job/senior-python-abc'), false);
  assert.equal(isDisplayAdsAllowedOnPath('/contacto'), false);
  assert.equal(isDisplayAdsAllowedOnPath('/alertas'), false);
  assert.equal(isDisplayAdsAllowedOnPath('/publicar-oferta'), false);

  assert.equal(isDisplayAdsAllowedOnPath('/salarios'), true);
  assert.equal(isDisplayAdsAllowedOnPath('/calculadora-sueldo-neto'), true);
  assert.equal(isDisplayAdsAllowedOnPath('/comparador-nomina-freelance'), true);
  assert.equal(isDisplayAdsAllowedOnPath('/observatorio-transparencia-salarial'), true);
  assert.equal(isDisplayAdsAllowedOnPath('/blog/guia-salarios'), true);
  assert.equal(isDisplayAdsAllowedOnPath('/metodologia'), true);
});

test('Phase 7: backfill feeds default to disabled', () => {
  const prev = process.env.ENABLE_BACKFILL_FEEDS;
  delete process.env.ENABLE_BACKFILL_FEEDS;
  try {
    const flags = getMonetizationFlags();
    assert.equal(flags.backfillEnabled, false);
  } finally {
    if (prev !== undefined) process.env.ENABLE_BACKFILL_FEEDS = prev;
  }
});

test('Phase 7: SponsorSlot uses rel="sponsored nofollow" and /patrocinar avoids fake numbers', () => {
  const slot = fs.readFileSync(path.join(ROOT, 'components/SponsorSlot.tsx'), 'utf8');
  assert.ok(slot.includes('sponsored nofollow'));
  assert.ok(slot.includes('min-h-[92px]'));

  const sponsorPage = fs.readFileSync(path.join(ROOT, 'app/(es)/patrocinar/page.tsx'), 'utf8');
  assert.ok(sponsorPage.includes('No disponible'));
  assert.ok(sponsorPage.includes('confirmed_at IS NOT NULL'));
});
