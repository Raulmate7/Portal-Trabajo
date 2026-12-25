import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  getExpectedJobPackAmountCents,
  getJobPackConfig,
  JOB_PACK_PLANS,
  VALID_JOB_PACK_IDS,
} from '../lib/pricingPlans';
import { mapStripeMetadataToProductLine } from '../lib/paymentsLedgerPure';

const FRONTEND_DIR = fs.existsSync(path.join(process.cwd(), 'app'))
  ? process.cwd()
  : path.join(process.cwd(), 'frontend');
const REPO_ROOT = path.resolve(FRONTEND_DIR, '..');

test('M04-003: RootLayout no bloquea rutas públicas con await headers() y middleware separa CSP estática/dinámica', () => {
  const layoutSrc = fs.readFileSync(path.join(FRONTEND_DIR, 'components/BaseDocumentShell.tsx'), 'utf8');
  assert.doesNotMatch(layoutSrc, /next\/headers/);
  assert.doesNotMatch(layoutSrc, /await headers\(/);

  const mwSrc = fs.readFileSync(path.join(FRONTEND_DIR, 'middleware.ts'), 'utf8');
  assert.match(mwSrc, /getHeadScriptHashesEdge/);
  assert.match(mwSrc, /buildPublicStaticCsp/);
  assert.match(mwSrc, /buildStrictDynamicDefaultCsp/);
  assert.match(mwSrc, /requestHeaders\.set\('Content-Security-Policy'/);

  const widgetsSrc = fs.readFileSync(path.join(FRONTEND_DIR, 'components/ClientOnlyWidgets.tsx'), 'utf8');
  assert.match(widgetsSrc, /usePathname/);
  assert.match(widgetsSrc, /startsWith\('\/admin'\)/);
});

test('M03-019: Packs Multi-Vacante B2B y bolsa recruiter_credits', () => {
  assert.equal(VALID_JOB_PACK_IDS.has('pack_3_pro'), true);
  assert.equal(VALID_JOB_PACK_IDS.has('pack_5_pro'), true);
  assert.equal(VALID_JOB_PACK_IDS.has('pack_10_enterprise'), true);
  assert.equal(getJobPackConfig('pack_3_pro')?.creditsTotal, 3);
  assert.equal(getJobPackConfig('pack_5_pro')?.creditsTotal, 5);
  assert.equal(getJobPackConfig('pack_10_enterprise')?.creditsTotal, 10);
  assert.equal(getExpectedJobPackAmountCents('pack_3_pro'), 4900);
  assert.equal(getExpectedJobPackAmountCents('pack_5_pro'), 7500);
  assert.equal(getExpectedJobPackAmountCents('pack_10_enterprise'), 39000);
  assert.equal(Object.keys(JOB_PACK_PLANS).length, 3);
  assert.equal(mapStripeMetadataToProductLine('job_pack'), 'sponsored_job');

  assert.equal(fs.existsSync(path.join(FRONTEND_DIR, 'app/api/checkout/pack/route.ts')), true);
  assert.equal(fs.existsSync(path.join(FRONTEND_DIR, 'app/api/checkout/redeem-credit/route.ts')), true);
  assert.equal(fs.existsSync(path.join(FRONTEND_DIR, 'app/api/recruiter/credits/route.ts')), true);

  const webhookSrc = fs.readFileSync(path.join(FRONTEND_DIR, 'app/api/webhooks/stripe/route.ts'), 'utf8');
  assert.match(webhookSrc, /type === 'job_pack'/);
  assert.match(webhookSrc, /INSERT IGNORE INTO recruiter_credits/);

  const schemaPy = fs.readFileSync(path.join(REPO_ROOT, 'backend/consolidate_production_schema.py'), 'utf8');
  assert.match(schemaPy, /CREATE TABLE IF NOT EXISTS recruiter_credits/);
});

test('Prod fix: getRelatedJobsByPost y /api/og/salarios cumplen contrato pool.query y Satori', () => {
  const blogSrc = fs.readFileSync(path.join(FRONTEND_DIR, 'lib/blog.ts'), 'utf8');
  assert.doesNotMatch(blogSrc, /const\s+\[\s*(?:rows|fallbackRows)\s*\][^=]*=\s*await\s+pool\.query/);

  const ogSalariosSrc = fs.readFileSync(path.join(FRONTEND_DIR, 'app/api/og/salarios/route.tsx'), 'utf8');
  assert.match(ogSalariosSrc, /display:\s*'flex',\s*fontSize:\s*48/);
});
