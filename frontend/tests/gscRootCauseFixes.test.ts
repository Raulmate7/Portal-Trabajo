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
