import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { sanitizeMarkdownHtml } from '../lib/htmlSanitize';
import { classifyPostCluster, getRelatedPostsForCluster } from '../lib/blog-clusters';
import { BREAK_UI_JOBS_WORST } from '../lib/breakUiFixtures';

const FRONTEND_DIR = fs.existsSync(path.join(process.cwd(), 'app'))
  ? process.cwd()
  : path.join(process.cwd(), 'frontend');

test('M04-039: sanitizeMarkdownHtml fuerza rel="noopener noreferrer" en enlaces target="_blank"', () => {
  const clean = sanitizeMarkdownHtml('<a href="https://example.com" target="_blank">Visitar</a>');
  assert.match(clean, /target="_blank"/);
  assert.match(clean, /rel="[^"]*noopener[^"]*noreferrer[^"]*"/);
  const safeHtmlSrc = fs.readFileSync(path.join(FRONTEND_DIR, 'components/SafeHtml.tsx'), 'utf8');
  assert.match(safeHtmlSrc, /\[overflow-wrap:anywhere\]/);
});

test('M04-031/032/033/035/041/042/044: limpieza tailwind legacy, tokens inverse, manifest y break-ui spaceless', () => {
  assert.equal(fs.existsSync(path.join(FRONTEND_DIR, 'tailwind.config.ts')), false);
  assert.equal(fs.existsSync(path.join(FRONTEND_DIR, 'public/icon.svg')), true);

  const css = fs.readFileSync(path.join(FRONTEND_DIR, 'app/globals.css'), 'utf8');
  assert.doesNotMatch(css, /--bar:\s*0px/);
  assert.match(css, /\.btn-icon\b/);
  assert.match(css, /\.btn-ghost-inverse\b/);
  assert.match(css, /\.type-h1\b/);
  assert.match(css, /modal-backdrop-enter/);

  const manifest = JSON.parse(fs.readFileSync(path.join(FRONTEND_DIR, 'public/manifest.json'), 'utf8'));
  assert.equal(manifest.orientation, undefined);
  assert.ok(Array.isArray(manifest.shortcuts) && manifest.shortcuts.length >= 3);

  assert.ok(BREAK_UI_JOBS_WORST.some((j) => /\S{55,}/.test(j.title)));
});

test('M04-028/029/030/038/043/045/046: layout viewport, preload, Header / y un solo UserStreak', () => {
  const layoutSrc = fs.readFileSync(path.join(FRONTEND_DIR, 'components/BaseDocumentShell.tsx'), 'utf8');
  assert.match(layoutSrc, /interactiveWidget:\s*"resizes-content"/);
  assert.doesNotMatch(layoutSrc, /canonical:\s*BASE_URL/);
  assert.doesNotMatch(layoutSrc, /data-type="software"/);

  const headerSrc = fs.readFileSync(path.join(FRONTEND_DIR, 'components/Header.tsx'), 'utf8');
  assert.match(headerSrc, /e\.key === '\/'/);
  assert.match(headerSrc, /viewportSlot === 'desktop-xl'/);
  assert.match(headerSrc, /viewportSlot === 'tablet'/);
  assert.match(headerSrc, /viewportSlot === 'mobile'/);

  const welcomeSrc = fs.readFileSync(path.join(FRONTEND_DIR, 'components/WelcomeToast.tsx'), 'utf8');
  assert.doesNotMatch(welcomeSrc, /<h4\b/);
  const inAppSrc = fs.readFileSync(path.join(FRONTEND_DIR, 'components/InAppNotification.tsx'), 'utf8');
  assert.match(inAppSrc, /aria-atomic="true"/);
});

test('M06-009/010/016/029/035/036/043/050: contratos SEO, internacionalizacion y clusters dinamicos', () => {
  assert.equal(fs.existsSync(path.join(FRONTEND_DIR, 'app/(en)/en/trabajo-remoto/page.tsx')), true);
  assert.equal(fs.existsSync(path.join(FRONTEND_DIR, 'app/sitemaps/international.xml/route.ts')), true);

  const markdownSrc = fs.readFileSync(path.join(FRONTEND_DIR, 'lib/markdown.tsx'), 'utf8');
  assert.match(markdownSrc, /const prefix = isEnglish \? '\/en\/trabajos' : '\/trabajos'/);
  assert.doesNotMatch(markdownSrc, /const queryParam = isEnglish \? '\?lang=en' : ''/);

  const infoTechSrc = fs.readFileSync(path.join(FRONTEND_DIR, 'app/(es)/trabajos/informatica-tecnologia/page.tsx'), 'utf8');
  assert.match(infoTechSrc, /hasFacetFilter/);

  const c1 = classifyPostCluster('guia-terraform-gcp-2027', 'Cómo aprobar certificación AWS y Terraform');
  assert.equal(c1.id, 'formacion-cloud');
  const related = getRelatedPostsForCluster('post-actual', [
    { slug: 'post-actual', title: 'Salarios Backend en Madrid' },
    { slug: 'informe-salarios-python', title: 'Salarios Python y mercado remoto' },
    { slug: 'tendencias-junio', title: 'Tendencias junio' },
  ]);
  assert.equal(related.length, 1);
  assert.equal(related[0].slug, 'informe-salarios-python');
});
