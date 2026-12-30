import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  EXCLUDED_COMPANY_CATEGORIES,
  MIN_JOBS_FOR_INDEX_CATEGORY,
  MIN_JOBS_FOR_INDEX_COMPANY,
  MIN_JOBS_FOR_INDEX_ROLE,
  MIN_SALARIES_FOR_INDEX,
  pluralizeEs,
  stripSourcePrefix,
} from '../lib/seoThresholds';
import { compactLocationForSlug, getJobSlug } from '../lib/slug';
import { extractAnnualSalaryEur, formatSalaryEur, NON_SALARY_PLACEHOLDERS } from '../lib/salary';
import { autoLinkDescription } from '../lib/formatJobDescription';

const CWD = process.cwd();
const FE_DIR = fs.existsSync(path.join(CWD, 'app')) ? CWD : path.join(CWD, 'frontend');

function readFe(rel: string): string {
  return fs.readFileSync(path.join(FE_DIR, rel), 'utf8');
}

test('Fase 1: constantes de umbral unificadas y helper pluralizeEs', () => {
  assert.equal(MIN_JOBS_FOR_INDEX_ROLE, 3);
  assert.equal(MIN_JOBS_FOR_INDEX_COMPANY, 3);
  assert.equal(MIN_JOBS_FOR_INDEX_CATEGORY, 3);
  assert.equal(MIN_SALARIES_FOR_INDEX, 5);
  assert.ok(EXCLUDED_COMPANY_CATEGORIES.has('otros'));
  assert.equal(pluralizeEs(1, 'oferta', 'ofertas'), '1 oferta');
  assert.equal(pluralizeEs(0, 'oferta', 'ofertas'), '0 ofertas');
  assert.equal(pluralizeEs(2, 'oferta', 'ofertas'), '2 ofertas');
  assert.equal(pluralizeEs(1, 'vacante', 'vacantes'), '1 vacante');
  assert.equal(pluralizeEs(5, 'vacante', 'vacantes'), '5 vacantes');
});

test('Fase 1: stripSourcePrefix elimina prefijo literal [Fuente: ...] y autoLinkDescription lo aplica', () => {
  assert.equal(stripSourcePrefix('[Fuente: Himalayas] Senior Engineer'), 'Senior Engineer');
  assert.equal(stripSourcePrefix('[Fuente: Acme Careers]   Hola mundo'), 'Hola mundo');
  assert.equal(stripSourcePrefix('Sin prefijo'), 'Sin prefijo');
  assert.equal(stripSourcePrefix(null), '');

  const html = autoLinkDescription('[Fuente: Himalayas] Buscamos desarrollador React senior', false);
  assert.ok(!html.includes('[Fuente: Himalayas]'), `No debe aparecer [Fuente: Himalayas] en HTML: ${html}`);
  assert.ok(html.includes('React'));

  const jobCard = readFe('components/JobCard.tsx');
  assert.match(jobCard, /stripSourcePrefix\(/);
});

test('Fase 1: slugs compactos <= 70 chars sin listas de paises', () => {
  const jobId = '529ce2d5-ee3e-4865-8a64-907709d68061';
  const longLoc =
    'Remoto (Anguilla, Antigua and Barbuda, Argentina, Aruba, Bahamas, Barbados, Belize, Bermuda, Bolivia, Brazil, Chile, Colombia)';
  const slug = getJobSlug({
    id: jobId,
    title: 'Ingeniero de Software Senior Fullstack React Node.js',
    location: longLoc,
    company: 'ThriveCart Technologies Inc',
  });
  assert.ok(slug.endsWith(`-${jobId}`));
  const prefix = slug.slice(0, -(jobId.length + 1));
  assert.ok(prefix.length <= 70, `Prefijo demasiado largo (${prefix.length}): ${prefix}`);
  assert.ok(!prefix.includes('anguilla'));
  assert.ok(!prefix.includes('antigua'));
  assert.ok(!prefix.includes('barbuda'));
  assert.ok(prefix.includes('remoto'));
  assert.equal(compactLocationForSlug('Remoto (Spain, France, Germany)'), 'remoto-espana');
  assert.equal(compactLocationForSlug('Remoto (Madrid, España)'), 'remoto-madrid');
  assert.equal(compactLocationForSlug('Barcelona, España (Híbrido)'), 'barcelona');
});

test('Fase 1: "Ver en oferta" y otros placeholders no se tratan como salario valido', () => {
  for (const ph of ['Ver en oferta', 'ver salario', 'No especificado', 'A convenir', 'N/A', 'Competitive']) {
    assert.ok(NON_SALARY_PLACEHOLDERS.has(ph.toLowerCase()), `Falta placeholder ${ph}`);
    const formatted = formatSalaryEur({ salary: ph });
    assert.equal(formatted.isKnown, false, `No debe ser isKnown=true para '${ph}'`);
    assert.equal(extractAnnualSalaryEur({ salary: ph }), null);
  }

  const jobPage = readFe('app/(es)/job/[id]/page.tsx');
  assert.match(jobPage, /ver en oferta/i);
  assert.match(jobPage, /if \(!isExpired && idParam !== correctSlug\)/);
  assert.match(jobPage, /permanentRedirect\(`\/job\/\$\{correctSlug\}`\)/);
});

test('Fase 1: /contacto con query params y /empresas/[slug]/otros protegidos', () => {
  const mw = readFe('middleware.ts');
  assert.match(mw, /pathname === '\/contacto' && hasAnySearchParam/);
  assert.match(mw, /noindex, nofollow/);
  assert.match(mw, /rel="canonical"/);
  assert.match(mw, /pathname\.startsWith\('\/job\/'\) &&[\s\S]{0,80}searchParams\.has\('lang'\)/);

  const contacto = readFe('app/(es)/contacto/page.tsx');
  assert.match(contacto, /index:\s*false,\s*follow:\s*false/);

  const compCat = readFe('app/(es)/empresas/[slug]/[categoria]/page.tsx');
  assert.match(compCat, /EXCLUDED_COMPANY_CATEGORIES\.has\(catKey\)/);
  assert.match(compCat, /permanentRedirect\(`\/empresas\/\$\{slug\}`\)/);
  assert.match(compCat, /pluralizeEs\(totalJobs, 'oferta', 'ofertas'\)/);
  assert.match(compCat, /MIN_JOBS_FOR_INDEX_CATEGORY/);
  assert.doesNotMatch(compCat, /'otros':\s*'Otros'/);

  const compSitemap = readFe('app/sitemaps/companies.xml/route.ts');
  assert.doesNotMatch(compSitemap, /'Otros':\s*'otros'/);
  assert.match(compSitemap, /MIN_JOBS_FOR_INDEX_COMPANY/);
});

test('Fase 1: paginas plantilla finas en noindex y editorial.xml sin new Date()', () => {
  for (const rel of [
    'app/(es)/glosario/[term]/page.tsx',
    'app/(es)/entrevistas/[tech]/page.tsx',
    'app/(es)/comparar/[slug]/page.tsx',
    'app/(es)/convertirse-en/[profesion]/page.tsx',
    'app/(es)/certificaciones/[slug]/page.tsx',
  ]) {
    const src = readFe(rel);
    assert.match(src, /robots:\s*\{\s*index:\s*false,\s*follow:\s*true,?\s*\}/, `Falta noindex, follow en ${rel}`);
  }

  const editorial = readFe('app/sitemaps/editorial.xml/route.ts');
  assert.doesNotMatch(editorial, /lastModified:\s*new Date\(\)/);
  assert.doesNotMatch(editorial, /GLOSSARY_TERMS/);
  assert.doesNotMatch(editorial, /INTERVIEW_TECHS/);
  assert.doesNotMatch(editorial, /ALL_COMPARE_SLUGS/);
  assert.doesNotMatch(editorial, /CERTIFICATIONS/);
  assert.doesNotMatch(editorial, /PROFESSIONS/);
  assert.doesNotMatch(editorial, /\/recursos\/react/);
});
