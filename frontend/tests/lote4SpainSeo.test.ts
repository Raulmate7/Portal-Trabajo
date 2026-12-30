import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const CWD = process.cwd();
const FE_DIR = fs.existsSync(path.join(CWD, 'app')) ? CWD : path.join(CWD, 'frontend');

test('Lote 4 SEO España: metadatos dinámicos con datos reales en landings transaccionales', () => {
  const practicas = fs.readFileSync(path.join(FE_DIR, 'app/(es)/practicas-informatica/page.tsx'), 'utf8');
  assert.match(practicas, /jobs\.length[\s\S]{0,120}Prácticas y Becas Informática en España/);
  assert.match(practicas, /remuneradas/);

  const empRem = fs.readFileSync(path.join(FE_DIR, 'app/(es)/empresas-remotas/page.tsx'), 'utf8');
  assert.match(empRem, /companies\.length[\s\S]{0,120}Empresas Remotas IT en España/);
  assert.match(empRem, /totalRemoteOffers/);

  const trabRem = fs.readFileSync(path.join(FE_DIR, 'app/(es)/trabajo-remoto/page.tsx'), 'utf8');
  assert.match(trabRem, /Empleos Remotos IT España/);
  assert.match(trabRem, /stats\.avgSalary/);

  const salarios = fs.readFileSync(path.join(FE_DIR, 'app/(es)/salarios/page.tsx'), 'utf8');
  assert.match(salarios, /(?:calculateSalaryStats|getCachedSalaryStats)\('', '', ''(?:, 'spain_all')?\)/);
  assert.match(salarios, /Salarios IT España/);

  const porNivel = fs.readFileSync(path.join(FE_DIR, 'app/(es)/salarios/por-nivel/page.tsx'), 'utf8');
  assert.match(porNivel, /export async function generateMetadata/);
  assert.match(porNivel, /stats\.totalAnalyzed/);

  const cuantoGana = fs.readFileSync(path.join(FE_DIR, 'app/(es)/cuanto-gana/[rol]/page.tsx'), 'utf8');
  assert.doesNotMatch(cuantoGana, /:\s*'42\.000€\/año'/);

  const sector = fs.readFileSync(path.join(FE_DIR, 'app/(es)/trabajos/[sector]/page.tsx'), 'utf8');
  assert.match(sector, /remotePct/);
  assert.match(sector, /tituloSeo\.length <= 44/);
});
