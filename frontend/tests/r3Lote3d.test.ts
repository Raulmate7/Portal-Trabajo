import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  extractAnnualSalaryEur,
  formatSalaryEur,
  parseEcbRatesFromXml,
  FX_TO_EUR,
} from '../lib/salary';
import { mapLocationToCcaa, isSpainNationalSalaryRow, CCAA_CODES } from '../lib/ccaaPure';
import { calculateContractorVsEmployeeComparison } from '../lib/spanishTax';

const CWD = process.cwd();
const FE_DIR = fs.existsSync(path.join(CWD, 'app')) ? CWD : path.join(CWD, 'frontend');

function read(relPath: string): string {
  return fs.readFileSync(path.join(FE_DIR, relPath), 'utf8');
}

test('R3-M05-007: extractAnnualSalaryEur ignores bonus %, hours and years noise; formatSalaryEur converts CHF/CAD', () => {
  assert.equal(
    extractAnnualSalaryEur({ salary: 'Hasta 60.000 € + 10% bonus' }),
    60000
  );
  assert.equal(
    extractAnnualSalaryEur({ salary: '45.000 € / 40h semana' }),
    45000
  );
  assert.equal(
    extractAnnualSalaryEur({ salary: '45.000€ · 14 pagas · 3 años exp' }),
    45000
  );
  const chf = formatSalaryEur({ salary: 'CHF 120k' });
  assert.equal(chf.isKnown, true);
  assert.match(chf.text, /^~\d+k €$/);
  const cad = formatSalaryEur({ salary: '100k CAD' });
  assert.equal(cad.isKnown, true);
  assert.match(cad.text, /^~\d+k €$/);
});

test('R3-M05-006: ECB XML parser and contractor fxRates override share single FX source', () => {
  const xml = `
    <Cube currency='USD' rate='1.10'/>
    <Cube currency='GBP' rate='0.85'/>
    <Cube currency='CHF' rate='0.95'/>
    <Cube currency='CAD' rate='1.45'/>
  `;
  const rates = parseEcbRatesFromXml(xml);
  assert.equal(rates.USD, Number((1 / 1.1).toFixed(4)));
  assert.equal(rates.GBP, Number((1 / 0.85).toFixed(4)));

  const cmpBase = calculateContractorVsEmployeeComparison({
    employeeGrossEur: 50000,
    contractorAmount: 100000,
    contractorCurrency: 'USD',
    contractorPeriod: 'annual',
    fxRates: { USD: 0.90 },
  });
  const cmpAlt = calculateContractorVsEmployeeComparison({
    employeeGrossEur: 50000,
    contractorAmount: 100000,
    contractorCurrency: 'USD',
    contractorPeriod: 'annual',
    fxRates: { USD: 1.0 },
  });
  assert.ok(cmpAlt.contractorBillingAnnualEur > cmpBase.contractorBillingAnnualEur);
  assert.equal(cmpBase.contractorBillingAnnualEur, 90000);
  assert.equal(cmpAlt.contractorBillingAnnualEur, 100000);
  assert.ok(FX_TO_EUR.USD > 0.5);

  const spanishTaxSrc = read('lib/spanishTax.ts');
  assert.doesNotMatch(spanishTaxSrc, /FX_STATIC_EUR/);
  assert.ok(fs.existsSync(path.join(FE_DIR, 'lib/fxServer.ts')));
});

test('R3-M05-011: mapLocationToCcaa prioritizes Spanish cities over Remoto and handles boundaries/Ceuta/Melilla', () => {
  assert.equal(mapLocationToCcaa('Madrid (Remoto)'), 'Madrid');
  assert.equal(mapLocationToCcaa('Barcelona - Remote'), 'Cataluña');
  assert.equal(mapLocationToCcaa('Málaga (Remote-friendly)'), 'Andalucía');
  assert.equal(mapLocationToCcaa('Marbella'), 'Andalucía');
  assert.equal(mapLocationToCcaa('Hospitalet de Llobregat'), 'Cataluña');
  assert.equal(mapLocationToCcaa('Paterna'), 'Comunidad Valenciana');
  assert.equal(mapLocationToCcaa('Barakaldo'), 'País Vasco');
  assert.equal(mapLocationToCcaa('Ceuta'), 'Ceuta');
  assert.equal(mapLocationToCcaa('Melilla'), 'Melilla');
  assert.equal(CCAA_CODES.Ceuta, 'CE');
  assert.equal(CCAA_CODES.Melilla, 'ML');
  assert.equal(mapLocationToCcaa('100% Remoto'), 'Remoto');
  assert.notEqual(mapLocationToCcaa('Napoleon'), 'Castilla y León');
  assert.equal(mapLocationToCcaa('León'), 'Castilla y León');

  assert.equal(isSpainNationalSalaryRow({ salary_currency: 'EUR', location: 'Madrid' }), true);
  assert.equal(isSpainNationalSalaryRow({ salary_currency: 'USD', location: 'Madrid' }), false);
  assert.equal(isSpainNationalSalaryRow({ salary_currency: 'EUR', location: 'London, United Kingdom' }), false);

  const ccaaStatsSrc = read('lib/ccaaStats.ts');
  assert.doesNotMatch(ccaaStatsSrc, /!SPAIN_NATIONAL_SALARY_FILTER/);
  assert.match(ccaaStatsSrc, /ORDER BY created_at DESC/);
  assert.match(ccaaStatsSrc, /resolveTechTaxonomy/);
  assert.match(read('app/api/stats/ccaa/route.ts'), /status:\s*503/);
});

test('R3-M05-005 & 008 & 009: calculator, salarios API CSV/cache, and honest OG fallbacks', () => {
  const calcSrc = read('components/SalariosCalculator.tsx');
  assert.match(calcSrc, /AbortController/);
  assert.match(calcSrc, /searchParams\.get\('current'\)/);
  assert.doesNotMatch(calcSrc, /await triggerCalculate\(tech, location, experience\)/);
  assert.doesNotMatch(calcSrc, /rangePercent/);
  assert.match(calcSrc, /Modelo 349/);
  assert.match(calcSrc, /contractor-expenses/);
  assert.match(calcSrc, /contractor-children/);

  assert.match(read('components/InlineSalaryBenchmark.tsx'), /useId\(\)/);

  const salLibSrc = read('lib/salarios.ts');
  assert.match(salLibSrc, /export function canonicalizeSalaryQuery/);
  assert.match(salLibSrc, /export function isRemoteJobRow/);

  const salApiSrc = read('app/api/salarios/route.ts');
  assert.match(salApiSrc, /canonicalizeSalaryQuery/);
  assert.match(salApiSrc, /formatMode === 'csv'/);

  const ogSalSrc = read('app/api/og/salarios/route.tsx');
  assert.doesNotMatch(ogSalSrc, /42500/);
  assert.match(ogSalSrc, /max-age=60/);
  assert.match(ogSalSrc, /calculateSpanishNetSalary/);

  assert.doesNotMatch(read('app/salarios/opengraph-image.tsx'), /38500/);
  assert.doesNotMatch(read('app/tendencias/opengraph-image.tsx'), /remotePct:\s*35/);
  assert.doesNotMatch(read('app/(es)/salarios/resultado/page.tsx'), /rangePercent/);
  assert.match(read('app/(es)/salarios/resultado/page.tsx'), /data-assumed=/);
  assert.match(read('app/(es)/salarios/resultado/page.tsx'), /\/salarios\$\{/);
  assert.doesNotMatch(read('app/(es)/cuanto-gana/[rol]/page.tsx'), /data\.avgSalary \|\| 42000/);
  assert.match(read('app/(es)/cuanto-gana/[rol]/page.tsx'), /Neto mensual est\. \(12p\)/);
  assert.doesNotMatch(read('app/(es)/salarios/por-nivel/page.tsx'), /fallback\(24500\)/);
});

test('R3-M05-010..030: compare Go filter, companies, reviews, widgets, quiz, a11y, OG hubs', () => {
  const cmpSrc = read('app/(es)/comparar/[slug]/page.tsx');
  assert.doesNotMatch(cmpSrc, /%go %/);
  assert.match(cmpSrc, /city_slug IS NULL AND seniority_slug IS NULL/);
  assert.match(cmpSrc, /work_mode = 'remote'/);
  assert.match(cmpSrc, /ORDER BY created_at DESC/);

  const cmpOgSrc = read('app/comparar/[slug]/opengraph-image.tsx');
  assert.doesNotMatch(cmpOgSrc, /%go %/);
  assert.match(cmpOgSrc, /city_slug IS NULL AND seniority_slug IS NULL/);

  assert.match(read('app/entrevistas/[tech]/opengraph-image.tsx'), /city_slug IS NULL/);

  const empSrc = read('app/(es)/empresas/page.tsx');
  assert.match(empSrc, /LIMIT 6000/);
  assert.match(empSrc, /\/empresas\/opengraph-image/);
  assert.match(read('app/(es)/ranking-empresas-it/page.tsx'), /work_mode/);
  assert.match(read('app/(es)/ranking-empresas-it/page.tsx'), /\/ranking-empresas-it\/opengraph-image/);

  const empSlugSrc = read('app/(es)/empresas/[slug]/page.tsx');
  assert.match(empSlugSrc, /escapeLikePattern\(cityFilter\.toLowerCase\(\)\)/);
  assert.doesNotMatch(empSlugSrc, /SELECT DISTINCT company FROM jobs/);
  assert.doesNotMatch(read('app/empresas/[slug]/opengraph-image.tsx'), /SELECT DISTINCT company/);

  const reviewSrc = read('components/CompanyReviewForm.tsx');
  assert.match(reviewSrc, /!turnstileToken/);
  assert.match(reviewSrc, /minLength=\{20\}/);
  assert.match(reviewSrc, /maxLength=\{2000\}/);
  assert.match(reviewSrc, /role="radiogroup"/);

  const reportSrc = read('components/ReportReviewModal.tsx');
  assert.match(reportSrc, /autoComplete="email"/);
  assert.match(reportSrc, /maxLength=\{2000\}/);
  assert.match(reportSrc, /htmlFor=\{`report-reason-\$\{reviewId\}`\}/);

  const vcSrc = read('app/api/widget/vacantes-count/route.ts');
  assert.match(vcSrc, /ACTIVE_MODERATED_JOB_SQL/);
  assert.match(vcSrc, /NOT LIKE '%javascript%'/);
  assert.match(vcSrc, /city_slug IS NULL/);

  const badgeSrc = read('app/api/widget/badge.svg/route.ts');
  assert.match(badgeSrc, /max-age=60/);
  assert.match(badgeSrc, /estimateVerdanaWidthPx/);
  assert.match(badgeSrc, /widget:badge_ref:/);

  const widgetSrc = read('app/api/widget/route.ts');
  assert.match(widgetSrc, /X-Content-Type-Options/);
  assert.match(widgetSrc, /widget:iframe_ref:/);

  const orientSrc = read('app/(es)/orientacion-profesional/OrientacionQuizClient.tsx');
  assert.match(orientSrc, /points: \{ frontend: 0, backend: 0, devops: 0, data: 0 \}, workModePref: 'enterprise'/);
  assert.match(orientSrc, /pt-\[calc\(var\(--nav\)\+24px\)\]/);
  assert.match(read('app/(es)/api-docs/page.tsx'), /pt-\[calc\(var\(--nav\)\+24px\)\]/);
  assert.match(read('app/(es)/herramientas/widget-empleo/page.tsx'), /pt-\[calc\(var\(--nav\)\+24px\)\]/);
  assert.match(read('app/(es)/herramientas/widget-empleo/page.tsx'), /resolveCanonicalJobsSlug/);
  assert.match(read('app/(es)/herramientas/widget-empleo/page.tsx'), /sandbox="allow-popups allow-popups-to-escape-sandbox"/);

  assert.match(read('components/ApiPlayground.tsx'), /min-h-\[44px\]/);
  assert.match(read('components/SpainEmploymentMap.tsx'), /focus-visible:/);
  assert.doesNotMatch(read('components/SpainEmploymentMap.tsx'), /\.slice\(0, 14\)/);
  assert.match(read('components/CertRoiCalculator.tsx'), /MARGINAL_IRPF_OPTIONS/);
  assert.match(read('components/GlossaryFilterClient.tsx'), /normalize\('NFD'\)/);
  assert.match(read('app/(es)/comparar/CompareBuilder.tsx'), /ALL_COMPARE_SLUGS/);
  assert.match(read('app/(es)/test-nivel/[tech]/page.tsx'), /notFound\(\)/);
  assert.match(read('app/(es)/test-nivel/[tech]/page.tsx'), /dynamicParams\s*=\s*false/);
  assert.match(read('app/(es)/test-nivel/[tech]/TestRunnerClient.tsx'), /\/api\/og\/test-nivel/);
  assert.ok(fs.existsSync(path.join(FE_DIR, 'app/api/og/test-nivel/route.tsx')));
  assert.match(read('components/TestNivelCatalogBadges.tsx'), /Limpiar progreso/);
  assert.match(read('components/RoadmapChecklist.tsx'), /Reiniciar progreso/);
  assert.match(read('components/CompanyLogo.tsx'), /\$\{textClass\}/);
  assert.ok(fs.existsSync(path.join(FE_DIR, 'lib/ogTemplates.tsx')));
  assert.ok(fs.existsSync(path.join(FE_DIR, 'app/empresas/opengraph-image.tsx')));
  assert.ok(fs.existsSync(path.join(FE_DIR, 'app/ranking-empresas-it/opengraph-image.tsx')));
  assert.ok(fs.existsSync(path.join(FE_DIR, 'app/salarios/por-empresa/opengraph-image.tsx')));
  assert.ok(fs.existsSync(path.join(FE_DIR, 'app/salarios/por-nivel/opengraph-image.tsx')));
});
