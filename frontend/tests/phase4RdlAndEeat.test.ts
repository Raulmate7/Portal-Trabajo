import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  formatRdlObservatoryCsv,
  isSpainScopedRow,
  rowHasCollectiveAgreement,
  rowHasInitialSalary,
} from '../lib/rdlObservatory';

const CWD = process.cwd();
const ROOT = fs.existsSync(path.join(CWD, 'app')) ? CWD : path.join(CWD, 'frontend');

test('Phase 4: RDL 39/2026 observatory helpers detect salary, agreement and Spain scope', () => {
  assert.equal(rowHasInitialSalary({ salary: '40.000€ - 50.000€' }), true);
  assert.equal(rowHasInitialSalary({ salary: 'Consultar', salary_min: 35000 }), true);
  assert.equal(rowHasInitialSalary({ salary: 'Consultar' }), false);
  assert.equal(rowHasInitialSalary({ salary: 'A convenir' }), false);

  assert.equal(rowHasCollectiveAgreement({ description_snippet: 'Según convenio colectivo TIC' }), true);
  assert.equal(rowHasCollectiveAgreement({ description_snippet: 'Remoto y horario flexible' }), false);

  assert.equal(isSpainScopedRow({ source_key: 'tecnoempleo', location: 'Madrid' }), true);
  assert.equal(isSpainScopedRow({ source_key: 'himalayas', location: 'Worldwide' }), false);
  assert.equal(isSpainScopedRow({ source_key: 'himalayas', location: 'Remote - Spain' }), true);

  const csv = formatRdlObservatoryCsv({
    updatedAt: '2026-12-30T00:00:00.000Z',
    totalJobs: 10,
    withSalaryCount: 6,
    salaryPct: 60,
    withAgreementCount: 2,
    agreementPct: 20,
    bothCount: 2,
    bothPct: 20,
    byCategory: [{ category: '=Formula', total: 10, withSalary: 6, salaryPct: 60, withAgreement: 2, agreementPct: 20 }],
    byPeriod: [{ period: '2026-12', total: 10, withSalary: 6, salaryPct: 60, withAgreement: 2, agreementPct: 20 }],
    dbAvailable: true,
  });
  assert.ok(csv.includes('"' + "'=Formula" + '"')); // CSV formula injection guard
  assert.ok(csv.includes('"espana_total",10,6,60,2,20'));
});

test('Phase 4: fictional authors removed from sobre-nosotros and AuthorBox', () => {
  const about = fs.readFileSync(path.join(ROOT, 'app/(es)/sobre-nosotros/page.tsx'), 'utf8');
  assert.ok(!about.includes('Ana García'));
  assert.ok(!about.includes('Carlos Ruiz'));
  assert.ok(about.includes('Raúl M.'));

  const authorBox = fs.readFileSync(path.join(ROOT, 'components/AuthorBox.tsx'), 'utf8');
  assert.ok(!authorBox.includes('Ana García'));
  assert.ok(!authorBox.includes('Carlos Ruiz'));
  assert.ok(authorBox.includes('Raúl M.'));
});

test('Phase 4: next.config drops /calculadora-sueldo-neto 301 and editorial.xml includes new evergreen pages', () => {
  const nextCfg = fs.readFileSync(path.join(ROOT, 'next.config.ts'), 'utf8');
  assert.ok(!nextCfg.includes("source: '/calculadora-sueldo-neto'"));

  const editorial = fs.readFileSync(path.join(ROOT, 'app/sitemaps/editorial.xml/route.ts'), 'utf8');
  assert.ok(editorial.includes("'/observatorio-transparencia-salarial'"));
  assert.ok(editorial.includes("'/metodologia'"));
  assert.ok(editorial.includes("'/calculadora-sueldo-neto'"));
  assert.ok(editorial.includes("'/comparador-nomina-freelance'"));
  assert.ok(editorial.includes('sitemap:v3:editorial'));
});

test('Phase 4: PublishForm and SearchFilters highlight RDL 39/2026', () => {
  const publishForm = fs.readFileSync(path.join(ROOT, 'app/(es)/publicar-oferta/PublishForm.tsx'), 'utf8');
  assert.ok(publishForm.includes('Real Decreto-ley 39/2026'));
  assert.ok(publishForm.includes('convenio colectivo aplicable'));

  const filters = fs.readFileSync(path.join(ROOT, 'app/components/SearchFilters.tsx'), 'utf8');
  assert.ok(filters.includes('RDL 39/2026'));
});
