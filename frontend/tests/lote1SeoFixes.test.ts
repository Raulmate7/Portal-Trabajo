import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const CWD = process.cwd();
const FE_DIR = fs.existsSync(path.join(CWD, 'app')) ? CWD : path.join(CWD, 'frontend');

test('Lote 1 SEO: /api/widget y /api/jobs sin sintaxis PostgreSQL ::int ni columna jobs.slug', () => {
  const widgetSrc = fs.readFileSync(path.join(FE_DIR, 'app/api/widget/route.ts'), 'utf8');
  const jobsApiSrc = fs.readFileSync(path.join(FE_DIR, 'app/api/jobs/route.ts'), 'utf8');

  assert.doesNotMatch(widgetSrc, /::int\b/i);
  assert.doesNotMatch(widgetSrc, /SELECT\s+id,\s*slug,/i);
  assert.doesNotMatch(widgetSrc, /\bis_remote\b/);
  assert.match(widgetSrc, /work_mode/);
  assert.match(widgetSrc, /getJobSlug\(/);
  assert.doesNotMatch(jobsApiSrc, /::int\b/i);
});

test('Lote 1 SEO: test-nivel opengraph-image sin glifo Unicode ✓ que provoca 502 en Satori', () => {
  const ogSrc = fs.readFileSync(path.join(FE_DIR, 'app/test-nivel/[tech]/opengraph-image.tsx'), 'utf8');

  assert.doesNotMatch(ogSrc, /✓/);
  assert.match(ogSrc, /<svg/);
  assert.match(ogSrc, /display:\s*'flex', fontSize:\s*26/);
});

test('Lote 1 SEO: sitemap-images.xml no enumera rutas dinámicas /opengraph-image', () => {
  const smSrc = fs.readFileSync(path.join(FE_DIR, 'app/sitemap-images.xml/route.ts'), 'utf8');
  const codeOnly = smSrc.replace(/\/\/.*$/gm, '');

  assert.doesNotMatch(codeOnly, /\/opengraph-image/);
  assert.match(codeOnly, /og-image\.png/);
});
