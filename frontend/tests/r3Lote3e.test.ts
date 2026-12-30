import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  formatEsDate,
  getEditorialPath,
  isNewsPost,
  isOrganizationalAuthor,
  refreshEvergreenYear,
  stripCodeBlocks,
  toSafeIsoString,
} from '../lib/blog-helpers';
import { categoryToSectorSlug } from '../lib/sectorParser';
import { isEligibleGoogleIndexingUrl } from '../lib/googleIndexing';
import { filterCanonicalIndexNowUrls } from '../lib/indexNow';

test('R3-M06-009: isNewsPost & getEditorialPath classify news uniformly', () => {
  assert.equal(isNewsPost({ slug: 'tendencias-abril-2026' }), true);
  assert.equal(isNewsPost({ slug: 'informe-q1', postType: 'news' }), true);
  assert.equal(isNewsPost({ slug: 'resumen', post_type: 'news' }), true);
  assert.equal(isNewsPost({ slug: 'boletin', author: 'Sistema de Tendencias IT' }), true);
  assert.equal(isNewsPost({ slug: 'guia-react-2026', postType: 'guide', author: 'Raúl M.' }), false);

  assert.equal(getEditorialPath({ slug: 'informe-q1', postType: 'news' }), '/noticias/informe-q1');
  assert.equal(getEditorialPath({ slug: 'guia-react-2026', postType: 'guide' }), '/blog/guia-react-2026');
});

test('R3-M06-015: categoryToSectorSlug maps DB categories to valid sector slugs', () => {
  assert.equal(categoryToSectorSlug('Data & AI'), 'data');
  assert.equal(categoryToSectorSlug('Cloud & DevOps'), 'cloud');
  assert.equal(categoryToSectorSlug('Backend'), 'backend');
  assert.equal(categoryToSectorSlug('Frontend'), 'frontend');
  assert.equal(categoryToSectorSlug('Mobile'), 'mobile');
  assert.equal(categoryToSectorSlug('Otros'), 'informatica-tecnologia');
  assert.equal(categoryToSectorSlug(''), 'informatica-tecnologia');
  assert.equal(categoryToSectorSlug('data-ai'), 'data');
  assert.equal(categoryToSectorSlug('cloud-devops'), 'cloud');
});

test('R3-M06-017: stripCodeBlocks removes fenced code headings before TOC/HowTo', () => {
  const md = [
    '## Paso 1 real',
    'Texto introductorio.',
    '```bash',
    '## Comentario bash falso',
    'npm install',
    '```',
    '## Paso 2 real',
  ].join('\n');

  const stripped = stripCodeBlocks(md);
  const headings = [...stripped.matchAll(/^##\s+([^\n]+)/gm)].map((m) => m[1].trim());
  assert.deepEqual(headings, ['Paso 1 real', 'Paso 2 real']);
});

test('R3-M06-017/022: isOrganizationalAuthor aligns Equipo Portal Empleo with Raúl M.', () => {
  assert.equal(isOrganizationalAuthor('Equipo Portal Empleo'), false);
  assert.equal(isOrganizationalAuthor('Raúl M.'), false);
  assert.equal(isOrganizationalAuthor('Sistema de Tendencias IT'), true);
  assert.equal(isOrganizationalAuthor('Redacción Portal'), true);
  assert.equal(isOrganizationalAuthor(''), true);
});

test('R3-M06-022: toSafeIsoString and formatEsDate handle invalid dates safely', () => {
  assert.equal(toSafeIsoString('invalid-date'), undefined);
  assert.equal(toSafeIsoString(null), undefined);
  assert.equal(toSafeIsoString('2026-07-28T00:00:00.000Z'), '2026-07-28T00:00:00.000Z');
  assert.equal(toSafeIsoString('invalid-date', '2026-01-01T00:00:00.000Z'), '2026-01-01T00:00:00.000Z');

  const formatted = formatEsDate('2026-07-28');
  assert.match(formatted, /2026/);
  assert.match(formatted.toLowerCase(), /julio/);
  assert.equal(formatEsDate(''), '');
});

test('R3-M06-029: refreshEvergreenYear updates evergreen years without touching historical ones', () => {
  assert.equal(
    refreshEvergreenYear('Guía de Salarios IT 2026 [2026]', '2027'),
    'Guía de Salarios IT 2027 [2027]'
  );
  assert.equal(
    refreshEvergreenYear('Framework lanzado en 2021 y popular en 2022', '2027'),
    'Framework lanzado en 2021 y popular en 2022'
  );
  assert.equal(
    refreshEvergreenYear('Estado del mercado {YEAR}', '2028'),
    'Estado del mercado 2028'
  );
});

test('R3-M06-012: Google Indexing rejects search/hash and IndexNow blocks private/facet URLs', () => {
  const base = 'https://portalempleoit.com';
  const prevBase = process.env.NEXT_PUBLIC_BASE_URL;
  process.env.NEXT_PUBLIC_BASE_URL = base;

  try {
    assert.equal(isEligibleGoogleIndexingUrl(`${base}/job/dev-123`), true);
    assert.equal(isEligibleGoogleIndexingUrl(`${base}/job/dev-123?utm_source=test`), false);
    assert.equal(isEligibleGoogleIndexingUrl(`${base}/job/dev-123#section`), false);
    const filtered = filterCanonicalIndexNowUrls([
      `${base}/job/dev-123`,
      `${base}/admin/dashboard`,
      `${base}/afiliados-empresa`,
      `${base}/api/jobs`,
      `${base}/login`,
      `${base}/trabajos/react?q=senior`,
      `${base}/trabajos/react?lang=en`,
      `${base}/trabajo-remoto#top`,
      `${base}/trabajos/react`,
    ]);
    assert.deepEqual(filtered, [`${base}/job/dev-123`, `${base}/trabajos/react`]);
  } finally {
    if (prevBase === undefined) delete process.env.NEXT_PUBLIC_BASE_URL;
    else process.env.NEXT_PUBLIC_BASE_URL = prevBase;
  }
});

test('R3-M06 contract checks for sitemaps, robots, markdown, ca/eu and middleware', () => {
  const root = process.cwd();
  const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

  // R3-M06-005 & 006
  const sectorPage = read('app/(es)/trabajos/[sector]/page.tsx');
  assert.equal(sectorPage.includes('getFallbackJobs'), false);
  assert.equal(sectorPage.includes('getProgrammaticMarketInsights(sectorSlug)'), true);
  assert.equal(sectorPage.includes('allowHreflang'), true);

  // R3-M06-006
  const intlSitemap = read('app/sitemaps/international.xml/route.ts');
  assert.equal(intlSitemap.includes('buildUrlSetXml'), true);
  assert.equal(intlSitemap.includes("'x-default'"), true);

  // R3-M06-007 (actualizado Fase 1 SEO: /recursos/<tech> podado del sitemap editorial)
  const editorialSitemap = read('app/sitemaps/editorial.xml/route.ts');
  assert.equal(editorialSitemap.includes("'/recursos/devops'"), false);
  assert.equal(editorialSitemap.includes('DYNAMIC_VERTICAL_CHECKS'), true);
  assert.equal(editorialSitemap.includes('getNewsletterEditions()'), true);

  const companiesSitemap = read('app/sitemaps/companies.xml/route.ts');
  assert.equal(companiesSitemap.includes('companyCatMap'), true);

  // R3-M06-010 & 028
  const newsSitemap = read('app/sitemap-news.xml/route.ts');
  assert.equal(newsSitemap.includes('fallbackRes'), false);
  assert.equal(newsSitemap.includes("from '@/lib/sitemaps'"), true);

  const sitemapIndex = read('app/sitemap.xml/route.ts');
  assert.equal(sitemapIndex.includes('latestOlderJobDate'), true);
  assert.equal(sitemapIndex.includes('latestTodayJobDate'), true);

  // R3-M06-011 (actualizado GSC: NO bloquear ?lang= en robots.txt para que Googlebot vea el HTTP 301 de middleware.ts y desindexe)
  const robotsTs = read('app/robots.ts');
  assert.equal(robotsTs.includes("'/afiliados-empresa'"), true);
  assert.equal(robotsTs.includes("'/*?lang='"), false);
  assert.equal(robotsTs.includes("'/feed.xml'"), false);

  const affiliatesLayout = read('app/(es)/afiliados-empresa/layout.tsx');
  assert.equal(affiliatesLayout.includes('index: false'), true);

  const middleware = read('middleware.ts');
  assert.equal(middleware.includes("pathname.startsWith('/afiliados-empresa')"), true);

  // R3-M06-013
  const llmsFull = read('app/llms-full.txt/route.ts');
  assert.equal(llmsFull.includes('AND seniority_slug IS NULL'), true);
  assert.equal(llmsFull.includes("WHEN 'salary' THEN 0 ELSE 1"), true);

  const llmsTxt = read('app/llms.txt/route.ts');
  assert.equal(llmsTxt.includes('DEDICATED_CITIES'), true);
  assert.equal(llmsTxt.includes('RELEVANT_IT_SCOPE_SQL'), true);

  // R3-M06-015
  const adminMod = read('lib/adminJobModeration.ts');
  assert.equal(adminMod.includes("'/sitemaps/jobs.xml'"), false);
  assert.equal(adminMod.includes('categoryToSectorSlug'), true);

  // R3-M06-019
  const sectorOg = read('app/trabajos/[sector]/opengraph-image.tsx');
  assert.equal(sectorOg.includes('COUNT(*) AS total_cnt'), true);
  assert.equal(sectorOg.includes('buildOgFontsOption'), true);

  const blogPostPage = read('app/(es)/blog/[slug]/page.tsx');
  assert.equal(blogPostPage.includes('<Image'), false);
  assert.equal(blogPostPage.includes('feed.xml?type=editorial'), true);
  assert.equal(blogPostPage.includes('hideMetaBar={true}'), true);

  // R3-M06-020
  const markdownTsx = read('lib/markdown.tsx');
  assert.equal(markdownTsx.includes('/^<(a|link)(\\s|>|$)/'), true);
  assert.equal(markdownTsx.includes('allowedSlugs?: Set<string>'), true);
  assert.equal(markdownTsx.includes('font-extrabold'), false);
  assert.equal(markdownTsx.includes('font-bold'), false);

  // R3-M06-024
  const caPage = read('app/(ca)/ca/trabajo-barcelona/page.tsx');
  assert.equal(caPage.includes('Troba les millors ofertes'), true);
  assert.equal(caPage.includes('Trobada de les millors'), false);
  assert.equal(caPage.includes('og-image.png'), true);

  const euPage = read('app/(eu)/eu/trabajo-bilbao/page.tsx');
  assert.equal(euPage.includes('og-image.png'), true);

  // R3-M06-028 & 030
  const empleadores = read('app/(es)/empleadores/[sector]/page.tsx');
  assert.equal(empleadores.includes('permanentRedirect'), true);

  const enSector = read('app/(en)/en/trabajos/[sector]/page.tsx');
  assert.equal(enSector.includes('export const revalidate = 900;'), true);
});
