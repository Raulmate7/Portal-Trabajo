import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ALL_COMPARE_SLUGS, COMPARE_LABELS } from '../lib/comparar';
import { buildSectorJobsWhereClause, parseSectorSlug } from '../lib/sectorParser';
import { slugify } from '../lib/slug';

const ROOT = path.resolve(process.cwd());

test('SEO parity: ofertas-hoy y mejores-ofertas-semana usan canonical limpio y hreflang x-default sin ?lang=en', () => {
  for (const rel of ['app/(es)/ofertas-hoy/page.tsx', 'app/(es)/mejores-ofertas-semana/page.tsx']) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    const altMatch = src.match(/alternates:\s*\{[\s\S]*?\n\s*\},/);
    assert.ok(altMatch, `${rel} debe definir alternates`);
    assert.ok(!altMatch[0].includes('?lang=en'), `${rel} alternates no debe incluir ?lang=en`);
    assert.match(src, /robots:\s*isEnglish\s*\|\|\s*page\s*>\s*1\s*\|\|\s*hasFilters/);
    assert.match(altMatch[0], /'x-default':/);
  }
});

test('SEO parity: empresas-internacionales e ingles-requerido incluyen hreflang x-default', () => {
  for (const rel of [
    'app/(es)/trabajos/empresas-internacionales/page.tsx',
    'app/(es)/trabajos/ingles-requerido/page.tsx',
  ]) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.match(src, /'es-ES':\s*canonicalUrl/);
    assert.match(src, /'x-default':\s*canonicalUrl/);
  }
});

test('SEO parity: todos los pares de ALL_COMPARE_SLUGS tienen etiquetas en COMPARE_LABELS (incl. sap)', () => {
  assert.equal(COMPARE_LABELS.sap, 'SAP');
  for (const slug of ALL_COMPARE_SLUGS) {
    const parts = slug.split('-vs-');
    assert.equal(parts.length, 2, `Slug inválido en ALL_COMPARE_SLUGS: ${slug}`);
    assert.ok(COMPARE_LABELS[parts[0]], `Falta etiqueta para ${parts[0]} en ${slug}`);
    assert.ok(COMPARE_LABELS[parts[1]], `Falta etiqueta para ${parts[1]} en ${slug}`);
  }
});

test('SEO parity: buildSectorJobsWhereClause usa skillLabel en minúsculas y consulta skills_json en rama general', () => {
  const aws = buildSectorJobsWhereClause(parseSectorSlug('aws'), 1);
  assert.ok(aws.params.includes(JSON.stringify('aws')), 'AWS debe buscar "aws" en minúsculas en skills_json');

  const php = buildSectorJobsWhereClause(parseSectorSlug('php'), 1);
  assert.ok(php.params.includes(JSON.stringify('php')), 'PHP debe buscar "php" en minúsculas en skills_json');

  const sql = buildSectorJobsWhereClause(parseSectorSlug('sql'), 1);
  assert.ok(sql.params.includes(JSON.stringify('sql')), 'SQL debe buscar "sql" en minúsculas en skills_json');

  for (const tech of ['typescript', 'kubernetes', 'gcp', 'mlops']) {
    const w = buildSectorJobsWhereClause(parseSectorSlug(tech), 1);
    assert.ok(
      w.clauses.some((c) => c.includes('JSON_CONTAINS(COALESCE(skills_json')),
      `${tech} debe consultar skills_json además de title`
    );
    assert.ok(w.params.includes(JSON.stringify(tech)), `${tech} debe pasar "${tech}" a JSON_CONTAINS`);
  }
});

test('SEO parity: categories-pseo.xml valida junior/freelance/remote con countPseoMatrix y rutas de inserción fijan company_slug', () => {
  const sitemapSrc = fs.readFileSync(path.join(ROOT, 'app/sitemaps/categories-pseo.xml/route.ts'), 'utf8');
  assert.match(sitemapSrc, /countPseoMatrix\(s,\s*'junior'\)/);
  assert.match(sitemapSrc, /countPseoMatrix\(s,\s*'freelance'\)/);
  assert.match(sitemapSrc, /countPseoMatrix\(s,\s*'remote_companies'\)/);
  assert.ok(!sitemapSrc.includes('Math.ceil((activeCount * Number(r.remote_pct'));

  const pseoSrc = fs.readFileSync(path.join(ROOT, 'lib/pseoMatrix.ts'), 'utf8');
  assert.match(pseoSrc, /export function buildPseoWhere/);
  assert.match(pseoSrc, /mode:\s*'junior'\s*\|\s*'freelance'\s*\|\s*'remote_companies'/);

  for (const rel of [
    'app/api/checkout/route.ts',
    'app/api/checkout/redeem-credit/route.ts',
    'app/actions.ts',
  ]) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.match(src, /INSERT INTO jobs \([^)]*company_slug/);
    assert.match(src, /slugify\(/);
  }
});

test('SEO parity: slugify decodifica entidades HTML y sitemaps de ofertas normalizan entidades', () => {
  assert.equal(
    slugify('Senior Fullstack (Next.js &amp; Springboot)'),
    slugify('Senior Fullstack (Next.js & Springboot)')
  );
  assert.ok(!slugify('R&amp;D &amp;amp; AI').includes('amp'));
  assert.equal(slugify('Projector Creative&amp;Tech'), slugify('Projector Creative&Tech'));

  for (const rel of [
    'app/sitemaps/jobs-today.xml/route.ts',
    'app/sitemaps/jobs-active/[page]/route.ts',
  ]) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.match(src, /normalizeJobEntities\(/);
  }
});
