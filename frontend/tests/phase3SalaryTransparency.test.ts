import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { classifyCcaaSegment, isSpainNationalSalaryRow } from '../lib/ccaaPure';
import { SPAIN_NATIONAL_SALARY_FILTER, canonicalizeSalaryQuery } from '../lib/salarios';

const CWD = process.cwd();
const ROOT = fs.existsSync(path.join(CWD, 'app')) ? CWD : path.join(CWD, 'frontend');

test('Phase 3: isSpainNationalSalaryRow excludes global remote, internships and foreign currency text', () => {
  assert.equal(isSpainNationalSalaryRow({ location: 'Madrid', salary_currency: 'EUR', salary: '45.000 €' }), true);
  assert.equal(isSpainNationalSalaryRow({ location: 'Madrid', salary_currency: null, salary: '$90,000' }), false);
  assert.equal(isSpainNationalSalaryRow({ location: 'Madrid', salary_currency: null, salary: '£75,000' }), false);
  assert.equal(isSpainNationalSalaryRow({ location: 'Remoto (Mundial)', salary_currency: 'EUR' }), false);
  assert.equal(isSpainNationalSalaryRow({ location: 'LATAM / Americas', salary_currency: 'EUR' }), false);
  assert.equal(isSpainNationalSalaryRow({ location: 'Madrid', contract_type: 'internship', salary_currency: 'EUR' }), false);
  assert.equal(isSpainNationalSalaryRow({ location: 'Remoto', geo_scope: 'global_remote', salary_currency: 'EUR' }), false);
});

test('Phase 3: classifyCcaaSegment separates Remoto (España / UE) from Remoto Global', () => {
  assert.equal(classifyCcaaSegment({ location: 'Madrid (Remoto)', source_key: 'tecnoempleo' }), 'Madrid');
  assert.equal(classifyCcaaSegment({ location: 'Remoto (España)', source_key: 'tecnoempleo' }), 'Remoto (España / UE)');
  assert.equal(classifyCcaaSegment({ location: 'Remoto (Mundial)', source_key: 'remotive' }), 'Remoto Global');
  assert.equal(classifyCcaaSegment({ location: 'Remote', source_key: 'himalayas' }), 'Remoto Global');
  assert.equal(classifyCcaaSegment({ location: 'Remote - Spain', source_key: 'himalayas' }), 'Remoto (España / UE)');
  assert.equal(classifyCcaaSegment({ location: 'Remoto', geo_scope: 'global_remote' }), 'Remoto Global');
  assert.equal(classifyCcaaSegment({ location: 'Remoto', geo_scope: 'spain_eu_remote' }), 'Remoto (España / UE)');
});

test('Phase 3: SPAIN_NATIONAL_SALARY_FILTER and canonicalizeSalaryQuery handle geoScope', () => {
  assert.ok(SPAIN_NATIONAL_SALARY_FILTER.includes("!= 'internship'"));
  assert.ok(SPAIN_NATIONAL_SALARY_FILTER.includes('LATAM'));
  assert.ok(SPAIN_NATIONAL_SALARY_FILTER.includes('Remoto (Mundial'));
  assert.ok(SPAIN_NATIONAL_SALARY_FILTER.includes('USD'));

  const sp = canonicalizeSalaryQuery('React', '', '', 'spain_all');
  const gl = canonicalizeSalaryQuery('React', '', '', 'global_remote');
  assert.notEqual(sp.cacheKey, gl.cacheKey);
  assert.ok(gl.cacheKey.endsWith(':global_remote'));
});

test('Phase 3: /salarios removes hardcoded fallbacks and /salarios/por-empresa enforces MIN_SALARIES_FOR_INDEX', () => {
  const salariosPage = fs.readFileSync(path.join(ROOT, 'app/(es)/salarios/page.tsx'), 'utf8');
  assert.ok(!salariosPage.includes('formatTableEur'));
  assert.ok(!salariosPage.includes('fallback:'));
  assert.ok(salariosPage.includes('Datos insuficientes'));
  assert.ok(salariosPage.includes('/metodologia'));

  const byCompanyPage = fs.readFileSync(path.join(ROOT, 'app/(es)/salarios/por-empresa/page.tsx'), 'utf8');
  assert.ok(byCompanyPage.includes('MIN_SALARIES_FOR_INDEX'));
  assert.ok(!byCompanyPage.includes('countWithSalary >= 2'));

  const byCompanyClient = fs.readFileSync(path.join(ROOT, 'app/(es)/salarios/por-empresa/CompanySalaryDirectoryClient.tsx'), 'utf8');
  assert.ok(!byCompanyClient.includes('Muestra baja (n=2)'));
});

test('Phase 3: pSEO hubs use live snapshot and factual company summary instead of boilerplate prose', () => {
  const sectorPage = fs.readFileSync(path.join(ROOT, 'app/(es)/trabajos/[sector]/page.tsx'), 'utf8');
  assert.ok(!sectorPage.includes('function getEditorialIntro'));
  assert.ok(sectorPage.includes('renderMarketLiveSnapshot'));
  assert.ok(sectorPage.includes('MIN_SALARIES_FOR_INDEX'));

  const companyPage = fs.readFileSync(path.join(ROOT, 'app/(es)/empresas/[slug]/page.tsx'), 'utf8');
  assert.ok(!companyPage.includes('function generateCompanyEditorial'));
  assert.ok(companyPage.includes('generateCompanyFactSummary'));
  assert.ok(companyPage.includes('stats.countWithSalary >= MIN_SALARIES_FOR_INDEX'));
});
