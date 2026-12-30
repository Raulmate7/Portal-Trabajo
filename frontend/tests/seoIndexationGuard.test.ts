import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const CWD = process.cwd();
const FE_DIR = fs.existsSync(path.join(CWD, 'app')) ? CWD : path.join(CWD, 'frontend');
const REPO_ROOT = path.resolve(FE_DIR, '..');

function readFe(rel: string): string {
  return fs.readFileSync(path.join(FE_DIR, rel), 'utf8');
}

test('GSC Guard: robots.ts bloquea /cdn-cgi/ y no bloquea /contacto para permitir desindexación por noindex', () => {
  const robots = readFe('app/robots.ts');
  assert.match(robots, /'\/cdn-cgi\/'/);
  assert.doesNotMatch(robots, /'\/contacto\?/);
});

test('GSC Guard: /contacto?motivo=retirada-dsa tiene rel=nofollow y noindex con query params', () => {
  const jobPage = readFe('app/(es)/job/[id]/page.tsx');
  assert.match(jobPage, /href=\{`\/contacto\?motivo=retirada-dsa&job_id=\$\{job\.id\}[^`]*`\}[\s\S]{0,80}rel="nofollow"/);

  const contacto = readFe('app/(es)/contacto/page.tsx');
  assert.match(contacto, /export async function generateMetadata/);
  assert.match(contacto, /index:\s*false,\s*follow:\s*false/);
  assert.match(contacto, /canonical:\s*`\$\{BASE_URL\}\/contacto`/);
});

test('GSC Guard: catch de generateMetadata en job/[id] siempre emite canonical y robots noindex', () => {
  const jobPage = readFe('app/(es)/job/[id]/page.tsx');
  const catchMatch = jobPage.match(/\}\s*catch\s*\(_e\)\s*\{([\s\S]{0,300}?)\n  \}/);
  assert.ok(catchMatch, 'Debe existir bloque catch (_e) en generateMetadata de job/[id]');
  assert.match(catchMatch[1], /canonical:/);
  assert.match(catchMatch[1], /index:\s*false,\s*follow:\s*true/);
});

test('GSC Guard: sin RSS parametrizados bloqueados por robots.txt en sector ni ciudades', () => {
  const sectorPage = readFe('app/(es)/trabajos/[sector]/page.tsx');
  assert.doesNotMatch(sectorPage, /\/feed\.xml\?\$\{rssQueryString\}/);
  assert.match(sectorPage, /const rssUrl = `\$\{BASE_URL\}\/feed\.xml`;/);

  const cityPage = readFe('components/CityLandingPage.tsx');
  assert.doesNotMatch(cityPage, /\/feed\.xml\?location=/);
});

test('GSC Guard: sin canonical/hreflang con ?lang=en en rutas de contenido', () => {
  const checked = [
    'app/(es)/faq/page.tsx',
    'app/(es)/comparar-ofertas/page.tsx',
    'app/(es)/herramientas/page.tsx',
    'app/(es)/ranking-empresas-it/page.tsx',
    'app/(es)/mejores-ofertas-semana/page.tsx',
    'app/(es)/ofertas-hoy/page.tsx',
    'app/(es)/empresas/[slug]/[categoria]/page.tsx',
    'app/(es)/recursos/page.tsx',
    'app/(es)/recursos/[tech]/page.tsx',
    'app/(es)/recursos/guia-salarios-it/page.tsx',
    'app/(es)/recursos/guia-entrevistas/page.tsx',
    'app/(es)/recursos/portfolio/page.tsx',
    'components/RemoteCountryLandingPage.tsx',
    'components/CityLandingPage.tsx',
  ];
  for (const rel of checked) {
    const src = readFe(rel);
    assert.doesNotMatch(src, /href=\{?[^}\n]*\?lang=en/, `Enlace interno con ?lang=en en ${rel}`);
    assert.doesNotMatch(src, /canonical:\s*[^,\n]*\?lang=en/, `Canonical con ?lang=en en ${rel}`);
    assert.doesNotMatch(src, /['"]en['"]\s*:\s*`[^`]*\?lang=en/, `hreflang en con ?lang=en en ${rel}`);
  }
});

test('GSC Guard: /salarios alinea enlazado interno con seo_category_metrics y sin duplicados ni enlaces 404', () => {
  const salariosPage = readFe('app/(es)/salarios/page.tsx');
  assert.match(salariosPage, /getIndexableSalaryPathsSet/);
  assert.doesNotMatch(salariosPage, /\/mejores-empresas-espana/);
  assert.doesNotMatch(salariosPage, /\/calculadora-sueldo-neto/);
  const occurrences = salariosPage.match(/Salarios por empresa/g) || [];
  assert.equal(occurrences.length, 1, 'No debe duplicarse la sección de interlinking en salarios/page.tsx');

  const jobCard = readFe('components/JobCard.tsx');
  assert.match(jobCard, /href=\{`\/salarios\/\$\{salaryTech\}`\}[\s\S]{0,80}rel="nofollow"/);

  for (const rel of [
    'app/(es)/salarios/[tecnologia]/page.tsx',
    'app/(es)/salarios/[tecnologia]/[ciudad]/page.tsx',
    'app/(es)/salarios/[tecnologia]/[ciudad]/[nivel]/page.tsx',
  ]) {
    const src = readFe(rel);
    const metaBlock = src.match(/export async function generateMetadata[\s\S]{0,600}/)?.[0] || '';
    assert.match(metaBlock, /notFound\(\)/, `generateMetadata en ${rel} debe lanzar notFound() para evitar Soft 404 (200)`);
  }

  const sectorSrc = readFe('app/(es)/trabajos/[sector]/page.tsx');
  const sectorMetaBlock = sectorSrc.match(/export async function generateMetadata[\s\S]{0,1200}/)?.[0] || '';
  assert.match(sectorMetaBlock, /notFound\(\)/, 'generateMetadata en trabajos/[sector] debe lanzar notFound() para evitar Soft 404');

  const nextCfg = readFe('next.config.ts');
  assert.match(nextCfg, /source:\s*'\/trabajos\/data-ai-en-:ciudad'/);
  assert.match(nextCfg, /source:\s*'\/trabajos\/cloud-devops-en-:ciudad'/);
});

test('GSC Guard: /empresas/[slug] lanza notFound en metadata si no existe y degrada a noindex (200) si existe sin ofertas', () => {
  const emp = readFe('app/(es)/empresas/[slug]/page.tsx');
  const empMetaBlock = emp.match(/export async function generateMetadata[\s\S]{0,900}/)?.[0] || '';
  assert.match(empMetaBlock, /notFound\(\)/);
  assert.match(emp, /if \(!matchedCompany\)\s*\{\s*notFound\(\);/);
  assert.match(emp, /if \(!allJobs \|\| allJobs\.length === 0\)/);
  assert.match(emp, /robots:\s*\{\s*index:\s*false,\s*follow:\s*true\s*\}/);
});

test('GSC Guard: /opengraph-image y /api/og/* emiten X-Robots-Tag noindex, noarchive en middleware y Nginx', () => {
  const mw = readFe('middleware.ts');
  assert.match(mw, /'X-Robots-Tag',\s*'noindex, noarchive'/);
  assert.match(mw, /pathname\.startsWith\('\/api\/og\/'\)/);

  const nginx = fs.readFileSync(path.join(REPO_ROOT, 'deploy/nginx/proyecto_empleo.conf'), 'utf8');
  const matches = nginx.match(/add_header X-Robots-Tag "noindex, noarchive" always;/g) || [];
  assert.ok(matches.length >= 2, 'Nginx debe emitir X-Robots-Tag noindex, noarchive en /api/og/ y /opengraph-image');
});

test('GSC Guard: /login en Registro y Recuperar Password incluye rel="nofollow"', () => {
  const reg = readFe('app/(es)/registro/RegisterClient.tsx');
  const rec = readFe('app/(es)/recuperar-password/page.tsx');
  for (const [name, src] of [['RegisterClient.tsx', reg], ['recuperar-password/page.tsx', rec]] as const) {
    const loginLinks = src.match(/href=\{loginHref\}[\s\S]{0,60}/g) || [];
    assert.ok(loginLinks.length >= 2, `Deben existir enlaces loginHref en ${name}`);
    for (const m of loginLinks) {
      assert.match(m, /rel="nofollow"/, `Falta rel="nofollow" en ${name}: ${m}`);
    }
  }
});
