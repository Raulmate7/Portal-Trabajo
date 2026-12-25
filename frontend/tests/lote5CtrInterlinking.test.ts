import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const CWD = process.cwd();
const FE_DIR = fs.existsSync(path.join(CWD, 'app')) ? CWD : path.join(CWD, 'frontend');

test('Lote 5 CTR & interlinking: entrevistas, glosario y comparar transfieren autoridad y usan datos reales', () => {
  const ent = fs.readFileSync(path.join(FE_DIR, 'app/(es)/entrevistas/[tech]/page.tsx'), 'utf8');
  assert.match(ent, /Siguiente paso en España/);
  assert.match(ent, /href=\{`\/salarios\/\$\{item\.salariesSlug\}`\}/);
  assert.doesNotMatch(ent, /dateModified:\s*new Date\(\)/);

  const glo = fs.readFileSync(path.join(FE_DIR, 'app/(es)/glosario/[term]/page.tsx'), 'utf8');
  assert.doesNotMatch(glo, /\|\s*Glosario IT/);
  assert.match(glo, /Salario medio:/);
  assert.match(glo, /const getGlossaryTechData = cache\(/);

  const cmp = fs.readFileSync(path.join(FE_DIR, 'app/(es)/comparar/[slug]/page.tsx'), 'utf8');
  assert.match(cmp, /<Breadcrumbs/);
  assert.match(cmp, /TECH_DETAILS\[salKey1\]/);
  assert.match(cmp, /getTechStats\(parts\[0\]\)/);
  assert.match(cmp, /const getTechStats = cache\(/);
});
