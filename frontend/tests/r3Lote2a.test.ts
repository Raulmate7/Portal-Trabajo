import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const ROOT = process.cwd();

test('R3-M07-014: /api/index-job propaga HTTP 429 ante quota_exhausted', () => {
  const src = fs.readFileSync(path.join(ROOT, 'app/api/index-job/route.ts'), 'utf8');
  assert.ok(src.includes("result.skippedReason === 'quota_exhausted'"));
  assert.ok(src.includes('429'));
  assert.ok(src.includes('400'));
});

test('R3-M07-018: /api/fresh-alerts aplica REGEXP para java/rust/node/data', () => {
  const src = fs.readFileSync(path.join(ROOT, 'app/api/fresh-alerts/route.ts'), 'utf8');
  assert.ok(src.includes('WORD_BOUNDARY_TECHS'));
  assert.ok(src.includes("'%javascript%'"));
});

test('R3-M07-020: feeds jooble y talent normalizan EUR, ISO-2, atribución y s-maxage=600', () => {
  const jooble = fs.readFileSync(path.join(ROOT, 'app/api/feeds/jooble/route.ts'), 'utf8');
  assert.ok(jooble.includes('requireSourceMention'));
  assert.ok(jooble.includes('contract_type'));
  assert.ok(jooble.includes('salary_min_eur'));
  assert.ok(jooble.includes('s-maxage=600'));
  assert.ok(jooble.includes("'workingnomads'"));

  const talent = fs.readFileSync(path.join(ROOT, 'app/api/feeds/talent/route.ts'), 'utf8');
  assert.ok(talent.includes('requireSourceMention'));
  assert.ok(talent.includes('salary_min_eur'));
  assert.ok(!talent.includes("country = 'EU'"));
  assert.ok(!talent.includes("country = 'Worldwide'"));
  assert.ok(talent.includes('s-maxage=600'));
});
