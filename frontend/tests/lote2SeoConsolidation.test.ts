import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const CWD = process.cwd();
const FE_DIR = fs.existsSync(path.join(CWD, 'app')) ? CWD : path.join(CWD, 'frontend');
const REPO_ROOT = path.resolve(FE_DIR, '..');

test('Lote 2 SEO: Nginx redirige www.portalempleoit.com 301 en bloque dedicado', () => {
  const nginxSrc = fs.readFileSync(path.join(REPO_ROOT, 'deploy/nginx/proyecto_empleo.conf'), 'utf8');
  assert.match(nginxSrc, /server_name\s+www\.portalempleoit\.com;\s*server_tokens off;\s*return 301 https:\/\/portalempleoit\.com\$request_uri;/);
  assert.match(nginxSrc, /server_name\s+portalempleoit\.com;/);
});

test('Lote 2 SEO: middleware consolida ?lang=en (/, /trabajo-remoto, /trabajos/*) y /cuanto-gana/:rol', () => {
  const mwSrc = fs.readFileSync(path.join(FE_DIR, 'middleware.ts'), 'utf8');
  assert.match(mwSrc, /if \(pathname === '\/'\)/);
  assert.match(mwSrc, /\/en\/trabajo-remoto/);
  assert.match(mwSrc, /cuanto-gana\\\/\(\[a-z0-9-\]\+\)/);
  assert.match(mwSrc, /cuanto-gana-un-\$\{canonicalRol\}-en-espana/);
});

test('Lote 2 SEO: sitemaps sin 308 (/empleadores), sin noindex (/comparar-ofertas), sin duplicados ni empresas 1 oferta', () => {
  const pseoSrc = fs.readFileSync(path.join(FE_DIR, 'app/sitemaps/categories-pseo.xml/route.ts'), 'utf8');
  const intlSrc = fs.readFileSync(path.join(FE_DIR, 'app/sitemaps/international.xml/route.ts'), 'utf8');
  const editorialSrc = fs.readFileSync(path.join(FE_DIR, 'app/sitemaps/editorial.xml/route.ts'), 'utf8');
  const companiesSrc = fs.readFileSync(path.join(FE_DIR, 'app/sitemaps/companies.xml/route.ts'), 'utf8');
  const companyPageSrc = fs.readFileSync(path.join(FE_DIR, 'app/(es)/empresas/[slug]/page.tsx'), 'utf8');

  assert.doesNotMatch(pseoSrc, /\/empleadores\//);
  assert.doesNotMatch(pseoSrc, /url:\s*enSectorUrl/);
  assert.match(intlSrc, /city_slug IS NULL/);
  assert.doesNotMatch(intlSrc, /\/ca\/trabajo-barcelona|\/eu\/trabajo-bilbao/);
  assert.doesNotMatch(editorialSrc, /'\/comparar-ofertas'/);
  assert.doesNotMatch(editorialSrc, /'\/salarios\/por-nivel'|'\/salarios\/por-empresa'/);
  assert.match(companiesSrc, /info\.totalCount >= MIN_JOBS_FOR_INDEX_COMPANY/);
  assert.match(companyPageSrc, /totalJobs < MIN_JOBS_FOR_INDEX_COMPANY && realReviewsCount === 0/);
});

test('Lote 2 SEO: JobCard, FeaturedJobCard, ApplyButton y comparar no filtran crawl budget a robots.txt', () => {
  const jobCardSrc = fs.readFileSync(path.join(FE_DIR, 'components/JobCard.tsx'), 'utf8');
  const featuredSrc = fs.readFileSync(path.join(FE_DIR, 'components/FeaturedJobCard.tsx'), 'utf8');
  const applySrc = fs.readFileSync(path.join(FE_DIR, 'components/ApplyButton.tsx'), 'utf8');
  const compareSrc = fs.readFileSync(path.join(FE_DIR, 'app/(es)/comparar/[slug]/page.tsx'), 'utf8');

  assert.doesNotMatch(jobCardSrc, /href=\{`\/\?q=/);
  assert.doesNotMatch(featuredSrc, /href=\{`\/\?q=/);
  assert.match(applySrc, /href=\{fastTargetHref\}[\s\S]{0,120}rel="nofollow noopener noreferrer"/);
  assert.doesNotMatch(applySrc, /href=\{targetHref\}/);
  assert.doesNotMatch(compareSrc, /\/trabajos\/informatica-tecnologia-en-/);
  assert.doesNotMatch(compareSrc, /return `\/\?q=/);
});

test('Lote 2 SEO: plantillas principales no declaran canonical ni hreflang con ?lang=en', () => {
  for (const rel of [
    'app/(es)/job/[id]/page.tsx',
    'app/(es)/empresas/[slug]/page.tsx',
    'app/(es)/empresas/[slug]/[categoria]/page.tsx',
    'components/RemoteCountryLandingPage.tsx',
    'app/(es)/trabajo-madrid/page.tsx',
    'app/(es)/trabajo-barcelona/page.tsx',
    'app/(es)/trabajo-bilbao/page.tsx',
    'app/(es)/trabajo-valencia/page.tsx',
    'app/(es)/trabajo-sevilla/page.tsx',
    'app/(es)/trabajo-malaga/page.tsx',
    'app/(es)/trabajo-zaragoza/page.tsx',
    'app/(ca)/ca/trabajo-barcelona/page.tsx',
    'app/(eu)/eu/trabajo-bilbao/page.tsx',
  ]) {
    const src = fs.readFileSync(path.join(FE_DIR, rel), 'utf8');
    assert.doesNotMatch(src, /['"]en['"]\s*:\s*`[^`]*\?lang=en/, `hreflang en con ?lang=en en ${rel}`);
    assert.doesNotMatch(src, /en:\s*`[^`]*\?lang=en/, `hreflang en con ?lang=en en ${rel}`);
  }
});
