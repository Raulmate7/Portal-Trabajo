import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const CWD = process.cwd();
const ROOT = fs.existsSync(path.join(CWD, 'app')) ? CWD : path.join(CWD, 'frontend');

test('Phase 6: DOI defaults ON in /api/subscribe and actions.ts', () => {
  const apiSub = fs.readFileSync(path.join(ROOT, 'app/api/subscribe/route.ts'), 'utf8');
  assert.ok(apiSub.includes("process.env.DOUBLE_OPT_IN_REQUIRED !== 'false'"));
  assert.ok(!apiSub.includes("process.env.DOUBLE_OPT_IN_REQUIRED === 'true'"));
  assert.ok(apiSub.includes('consent_text_snapshot'));
  assert.ok(apiSub.includes('utm_source'));
  assert.ok(apiSub.includes('modality_pref'));
  assert.ok(apiSub.includes('level_pref'));

  const actions = fs.readFileSync(path.join(ROOT, 'app/actions.ts'), 'utf8');
  assert.ok(actions.includes("process.env.DOUBLE_OPT_IN_REQUIRED !== 'false'"));
  assert.ok(!actions.includes("process.env.DOUBLE_OPT_IN_REQUIRED === 'true'"));
});
