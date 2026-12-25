import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  calculateContractorVsEmployeeComparison,
  calculateSpanishNetSalary,
} from '../lib/spanishTax';
import { resolveWidgetCity, resolveWidgetTech } from '../lib/widgetCatalog';
import { buildOpenApiSpec } from '../lib/apiSpec';
import { FEED_ELIGIBLE_JOB_SQL } from '../lib/jobFiltersSql';
import { REGION_LOCATION_ALIASES } from '../lib/sectorParser';

const ROOT = process.cwd();

test('R3-M05-001: spanishTax MEI 2026 (6.5%), Art. 20 LIRPF y gastos autónomo', () => {
  const b19k = calculateSpanishNetSalary({ grossAnnual: 19200, region: 'madrid', payments: 12 });
  assert.equal(b19k.socialSecurityAnnual, Math.round(19200 * 0.065));
  const b35k = calculateSpanishNetSalary({ grossAnnual: 35000, region: 'madrid', payments: 12 });
  assert.equal(b35k.socialSecurityAnnual, Math.round(35000 * 0.065));
  // Salario sobre tope máximo (100k) incluye cotización adicional de solidaridad
  const b100k = calculateSpanishNetSalary({ grossAnnual: 100000, region: 'madrid', payments: 12 });
  assert.ok(b100k.socialSecurityAnnual > Math.round(61214.4 * 0.065));

  // Continuidad en tramo suavizado Art. 20 LIRPF (19.200 neto trabajo sigue recibiendo reducción)
  const bLow = calculateSpanishNetSalary({ grossAnnual: 22500, region: 'general', payments: 12 });
  assert.ok(bLow.netAnnual > 17000 && bLow.netAnnual < 21000);

  // Gastos deducibles reducen neto disponible real del autónomo
  const c0 = calculateContractorVsEmployeeComparison({
    employeeGrossEur: 45000,
    contractorAmount: 65000,
    contractorCurrency: 'EUR',
    contractorPeriod: 'annual',
    deductibleExpensesAnnualEur: 0,
  });
  const c5k = calculateContractorVsEmployeeComparison({
    employeeGrossEur: 45000,
    contractorAmount: 65000,
    contractorCurrency: 'EUR',
    contractorPeriod: 'annual',
    deductibleExpensesAnnualEur: 5000,
  });
  assert.ok(c5k.contractorNetAnnualEur < c0.contractorNetAnnualEur);
  assert.ok(c5k.breakEvenBillingAnnualEur > c0.breakEvenBillingAnnualEur);
});

test('R3-M05-002: OpenAPI 3.1 y apiSpec cubren contratos y endpoints públicos', () => {
  const spec = buildOpenApiSpec();
  const paths = Object.keys(spec.paths);
  for (const p of [
    '/api/salarios',
    '/api/widget/vacantes-count',
    '/api/stats/ccaa',
    '/api/widget',
    '/api/widget/badge.svg',
    '/api/og/salarios',
  ]) {
    assert.ok(paths.includes(p), `Missing path ${p}`);
  }
  const ccaaSchema = (spec.paths['/api/stats/ccaa'].get.responses['200'] as any).content['application/json'].schema;
  assert.deepEqual(ccaaSchema.required, ['updatedAt', 'totalActiveJobs', 'stats', 'regions']);
  assert.ok(!ccaaSchema.properties.stats.items.properties.colorClass);
});

test('R3-M05-003: widgetCatalog aplica allowlist estricta (no slugs arbitrarios)', () => {
  assert.equal(resolveWidgetTech('python')?.slug, 'python');
  assert.equal(resolveWidgetTech('nodejs')?.slug, 'node');
  assert.equal(resolveWidgetTech('Gana+Crypto'), null);
  assert.equal(resolveWidgetCity('madrid')?.slug, 'madrid');
  assert.equal(resolveWidgetCity('scam.com'), null);
});

test('R3-M05-004: OG images sin filter:blur ni fontWeight 650/750', () => {
  const ogFiles = [
    'app/empresas/[slug]/opengraph-image.tsx',
    'app/salarios/opengraph-image.tsx',
    'app/entrevistas/[tech]/opengraph-image.tsx',
    'app/glosario/[term]/opengraph-image.tsx',
  ];
  for (const rel of ogFiles) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.ok(!/filter:\s*['"]blur\(/.test(src), `${rel} still uses filter: blur`);
    assert.ok(!/fontWeight:\s*(?:650|750)/.test(src), `${rel} still uses invalid fontWeight`);
  }
});

test('R3-M06-001 & R3-M06-002: CCAA aliases, redirects y FEED_ELIGIBLE_JOB_SQL', () => {
  for (const region of [
    'galicia',
    'asturias',
    'cantabria',
    'pais vasco',
    'navarra',
    'castilla y leon',
    'la rioja',
    'extremadura',
    'castilla la mancha',
    'islas baleares',
    'islas canarias',
  ]) {
    assert.ok(REGION_LOCATION_ALIASES[region], `Missing region alias ${region}`);
  }
  assert.ok(FEED_ELIGIBLE_JOB_SQL.includes("'remotive'"));
  assert.ok(FEED_ELIGIBLE_JOB_SQL.includes("'workingnomads'"));
  assert.ok(FEED_ELIGIBLE_JOB_SQL.includes("'himalayas'"));

  const empInt = fs.readFileSync(path.join(ROOT, 'app/(es)/trabajos/empresas-internacionales/page.tsx'), 'utf8');
  assert.ok(!empInt.includes("'%remotive%'"));
  assert.ok(!empInt.includes("'%workingnomads%'"));

  const feedXml = fs.readFileSync(path.join(ROOT, 'app/feed.xml/route.ts'), 'utf8');
  assert.ok(feedXml.includes('source_key'));
  assert.ok(feedXml.includes('FEED_ELIGIBLE_JOB_SQL'));

  const modSrc = fs.readFileSync(path.join(ROOT, 'lib/adminJobModeration.ts'), 'utf8');
  assert.ok(modSrc.includes('allowIndexingApi'));
  const stripeSrc = fs.readFileSync(path.join(ROOT, 'app/api/webhooks/stripe/route.ts'), 'utf8');
  assert.ok(stripeSrc.includes('allowIndexingApi'));
});

test('R3-M06-004: regex de europa/uk/pseoMatrix sin subcadenas ingenuas', () => {
  const euSrc = fs.readFileSync(path.join(ROOT, 'app/(es)/trabajo-remoto-europa/page.tsx'), 'utf8');
  assert.ok(!euSrc.includes('"%eu%"'));
  assert.ok(euSrc.includes('REGEXP'));
  const ukSrc = fs.readFileSync(path.join(ROOT, 'app/(es)/trabajo-remoto-uk/page.tsx'), 'utf8');
  assert.ok(!ukSrc.includes('"%uk%"'));
  assert.ok(ukSrc.includes('REGEXP'));
  const matrixSrc = fs.readFileSync(path.join(ROOT, 'lib/pseoMatrix.ts'), 'utf8');
  assert.ok(!matrixSrc.includes("'iac'"));
  assert.ok(!matrixSrc.includes("'%jr%'"));
});

test('R3-M01-003: tombstone-check conectado y /job-gone actualizado', () => {
  const mwSrc = fs.readFileSync(path.join(ROOT, 'middleware.ts'), 'utf8');
  assert.ok(mwSrc.includes('/api/internal/tombstone-check'));
  assert.ok(mwSrc.includes('/job-gone'));
  const goneSrc = fs.readFileSync(path.join(ROOT, 'app/job-gone/route.ts'), 'utf8');
  assert.ok(goneSrc.includes('Portal Empleo IT'));
  assert.ok(goneSrc.includes('/ofertas-hoy'));
  assert.ok(goneSrc.includes('/mejores-ofertas-semana'));
  assert.ok(goneSrc.includes('status: 410'));
});
