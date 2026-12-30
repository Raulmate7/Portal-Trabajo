import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { compactLocationForSlug, formatJobLocationForTitle } from '../lib/slug';

const CWD = process.cwd();
const ROOT = fs.existsSync(path.join(CWD, 'app')) ? CWD : path.join(CWD, 'frontend');

test('GSC Root Fix: no streaming loading.tsx wraps redirecting/404 routes under (es)', () => {
  assert.equal(fs.existsSync(path.join(ROOT, 'app/(es)/loading.tsx')), false);
  assert.equal(fs.existsSync(path.join(ROOT, 'app/(es)/job/loading.tsx')), false);
});

test('GSC Root Fix: middleware redirects /empresas/[slug]/otros with HTTP 301', () => {
  const mw = fs.readFileSync(path.join(ROOT, 'middleware.ts'), 'utf8');
  assert.ok(mw.includes('empOtrosMatch'));
  assert.ok(mw.includes('301'));
});

test('GSC Root Fix: compactLocationForSlug and formatJobLocationForTitle prevent polluted titles and slugs', () => {
  assert.equal(compactLocationForSlug('Anywhere in the World'), 'remoto');
  assert.equal(compactLocationForSlug('Work from home'), 'remoto');

  const thrive = formatJobLocationForTitle(
    'Remoto (Anguilla, Antigua and Barbuda, Argentina, Aruba)',
    'remote',
    'Ingeniero de Software',
    false
  );
  assert.equal(thrive.isRemote, true);
  assert.equal(thrive.locationPhrase, 'Remoto');
  assert.ok(!thrive.cleanCity.includes('('));

  const gitlab = formatJobLocationForTitle(
    'Anywhere in the World',
    'remote',
    'Ingeniero Backend (Go)',
    false
  );
  assert.equal(gitlab.isRemote, true);
  assert.equal(gitlab.modality, 'Remoto');
  assert.equal(gitlab.locationPhrase, 'Remoto');

  const madrid = formatJobLocationForTitle('Madrid, España', 'onsite', 'Java Dev', false);
  assert.equal(madrid.isRemote, false);
  assert.equal(madrid.locationPhrase, 'Presencial en Madrid');
});

test('GSC Root Fix: robots.ts lets Googlebot see ?lang=en 301 redirects', () => {
  const robots = fs.readFileSync(path.join(ROOT, 'app/robots.ts'), 'utf8');
  assert.equal(robots.includes("'/*?lang='"), false);
  assert.equal(robots.includes("'/*?*lang='"), false);
});

test('GSC Root Fix: expiredAnchorMs capped at created_at + 45d and filtered links carry rel=nofollow', () => {
  const jobPage = fs.readFileSync(path.join(ROOT, 'app/(es)/job/[id]/page.tsx'), 'utf8');
  assert.ok(jobPage.includes('Math.min(updatedMs, expiryByAgeMs)'));

  for (const rel of [
    'components/SalaryReportView.tsx',
    'app/(es)/salarios/por-nivel/page.tsx',
    'components/InlineSalaryBenchmark.tsx',
    'app/(es)/trabajo-freelance-it/[rol]/page.tsx',
    'app/(es)/ofertas-guardadas/page.tsx',
    'app/(es)/login/LoginClient.tsx',
    'app/(es)/registro/RegisterClient.tsx',
  ]) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.ok(src.includes('rel="nofollow"'), `${rel} debe mantener rel="nofollow" en enlaces filtrados/auth`);
  }
});
