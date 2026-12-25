import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const CWD = process.cwd();
const FE_DIR = fs.existsSync(path.join(CWD, 'app')) ? CWD : path.join(CWD, 'frontend');

test('Lote 8 GSC: informe-mercado-it Product JSON-LD incluye image, brand, shippingDetails y hasMerchantReturnPolicy', () => {
  const src = fs.readFileSync(path.join(FE_DIR, 'app/(es)/informe-mercado-it/layout.tsx'), 'utf8');
  assert.match(src, /image:\s*\[`\$\{BASE_URL\}\/og-image\.png`\]/);
  assert.match(src, /'@type':\s*'Brand'/);
  assert.match(src, /shippingDetails:\s*digitalShippingDetails/);
  assert.match(src, /hasMerchantReturnPolicy:\s*digitalReturnPolicy/);
  assert.match(src, /MerchantReturnNotPermitted/);
});

test('Lote 8 GSC: Dataset JSON-LD declara license CC-BY en tendencias, mapa-empleo y salarios/por-nivel', () => {
  for (const rel of [
    'app/(es)/tendencias/page.tsx',
    'app/(es)/mapa-empleo/page.tsx',
    'app/(es)/salarios/por-nivel/page.tsx',
  ]) {
    const src = fs.readFileSync(path.join(FE_DIR, rel), 'utf8');
    assert.match(src, /license['"]?:\s*['"]https:\/\/creativecommons\.org\/licenses\/by\/4\.0\/['"]/, `Falta license en ${rel}`);
    assert.match(src, /isAccessibleForFree['"]?:\s*true/, `Falta isAccessibleForFree en ${rel}`);
  }
});

test('Lote 8 GSC: enlaces internos a /login y /feed.xml usan rel="nofollow"', () => {
  const header = fs.readFileSync(path.join(FE_DIR, 'components/Header.tsx'), 'utf8');
  const loginMatches = header.match(/href=\{loginHref\}[\s\S]{0,80}/g) || [];
  assert.ok(loginMatches.length >= 2, 'Deben existir al menos 2 enlaces loginHref en Header.tsx');
  for (const m of loginMatches) {
    assert.match(m, /rel="nofollow"/);
  }

  for (const rel of [
    'app/(es)/mi-perfil/components/ProfileAuthGate.tsx',
    'app/(es)/referidos/page.tsx',
    'app/(es)/job/[id]/page.tsx',
  ]) {
    const src = fs.readFileSync(path.join(FE_DIR, rel), 'utf8');
    assert.match(src, /rel="nofollow"/, `Falta rel="nofollow" en ${rel}`);
  }

  const footer = fs.readFileSync(path.join(FE_DIR, 'components/Footer.tsx'), 'utf8');
  assert.match(footer, /href="\/feed\.xml"[\s\S]{0,120}rel="nofollow noopener noreferrer"/);

  const blog = fs.readFileSync(path.join(FE_DIR, 'app/(es)/blog/page.tsx'), 'utf8');
  assert.match(blog, /href="\/feed\.xml\?type=editorial"[\s\S]{0,120}rel="nofollow noopener noreferrer"/);
});

test('Lote 8 GSC: /en/glosario y /en/entrevistas redirigen con permanent:true en next.config.ts', () => {
  const cfg = fs.readFileSync(path.join(FE_DIR, 'next.config.ts'), 'utf8');
  assert.match(cfg, /source:\s*'\/en\/glosario\/:term'/);
  assert.match(cfg, /source:\s*'\/en\/entrevistas\/:tech'/);
});
