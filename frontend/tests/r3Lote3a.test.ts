import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildBooleanQueryParts, buildJobFiltersWhere } from '../lib/jobFiltersSql';
import { parseSearchIntent } from '../lib/searchIntent';
import { autoLinkDescription } from '../lib/formatJobDescription';

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

// R3-M01-006: modality=remoto exige work_mode IS NULL antes de LIKE '%remoto%' y minSalary sargable
{
  const res = buildJobFiltersWhere({ modality: 'remoto', minSalary: 50000, location: 'madrid' }, 1, true, true, true);
  assert.match(res.whereSql, /work_mode = 'remote' OR \(work_mode IS NULL AND/);
  assert.match(res.whereSql, /salary_min_eur >= \$/);
  assert.match(res.whereSql, /normalized_city = \$/);
  assert.match(res.whereSql, /normalized_city IS NULL AND LOWER\(location\) LIKE/);
}

// R3-M01-007: buildBooleanQueryParts clasifica palabra por palabra sin anular FULLTEXT
{
  const p1 = buildBooleanQueryParts('React.js Madrid');
  assert.equal(p1.fulltext, '+Madrid*');
  assert.deepEqual(p1.specialMultiTerms, ['React.js']);

  const p2 = buildBooleanQueryParts('Next.js Senior');
  assert.equal(p2.fulltext, '+Senior*');
  assert.deepEqual(p2.specialMultiTerms, ['Next.js']);

  const p3 = buildBooleanQueryParts('C# .NET');
  assert.equal(p3.fulltext, '');
  assert.deepEqual(p3.specialMultiTerms, ['C#', '.NET']);
}

// R3-M01-008: options.includeModeration / includeItScope
{
  const r = buildJobFiltersWhere({ query: 'react' }, 1, false, false, true, {
    includeModeration: false,
    includeItScope: false,
  });
  assert.doesNotMatch(r.whereSql, /moderation_status/);
  assert.doesNotMatch(r.whereSql, /united states/);

  const rWithScope = buildJobFiltersWhere({ query: 'react' }, 1, false, false, true);
  assert.match(rWithScope.whereSql, /moderation_status/);
  assert.match(rWithScope.whereSql, /united states/);
}

// R3-M01-014: parseSearchIntent compuesto y case-sensitive para Go
{
  const r1 = parseSearchIntent('React Madrid remoto 45k');
  assert.equal(r1.techSlug, 'react');
  assert.equal(r1.citySlug, 'madrid');
  assert.equal(r1.modality, 'remoto');
  assert.equal(r1.minSalary, 45000);

  const r2 = parseSearchIntent('ready to go remote');
  assert.equal(r2.techSlug, null);
  assert.equal(r2.modality, 'remoto');

  const r3 = parseSearchIntent('ciberseguridad madrid senior');
  assert.equal(r3.techSlug, 'cybersecurity');
  assert.equal(r3.citySlug, 'madrid');
  assert.equal(r3.experience, 'senior');
}

// R3-M01-025: autoLinkDescription seguro anti-XSS, listas numeradas, cabeceras y C#/.NET/C++/Go
{
  const html = autoLinkDescription(
    'Requisitos:\n- React y JavaScript\n1. C# y .NET\n2. Go y C++\n<script>alert(1)</script> go live',
    false
  );
  assert.match(html, /<h4[^>]*>Requisitos:<\/h4>/);
  assert.match(html, /<ul[^>]*>.*React.*<\/ul>/s);
  assert.match(html, /<ol[^>]*>.*C#.*<\/ol>/s);
  assert.match(html, /href="\/trabajos\/csharp"/);
  assert.match(html, /href="\/trabajos\/cpp"/);
  assert.match(html, /href="\/trabajos\/go"/);
  assert.doesNotMatch(html, /<script>/i);
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, />go<\/a>\s+live/i);
}

// R3-M01-028: NotFoundContextualCta filtra rutas técnicas y soporta /en/
{
  const notFoundCtaSrc = read('components/NotFoundContextualCta.tsx');
  assert.match(notFoundCtaSrc, /IGNORED_TECH_PATHS_RE/);
  assert.match(notFoundCtaSrc, /wp-\[\\w-\]\+/);
  assert.match(notFoundCtaSrc, /pathname\.startsWith\('\/en\/'\)/);
  assert.match(notFoundCtaSrc, /Search \$\{context\.query\} jobs/);
}

// R3-M01-029 & R3-M01-030: sin loading.tsx streaming en (es)/ o (es)/job/ (rompía HTTP 308/404) e id="search-q" único
{
  assert.equal(fs.existsSync(path.join(root, 'app/(es)/loading.tsx')), false);
  assert.equal(fs.existsSync(path.join(root, 'app/(es)/job/loading.tsx')), false);
  const searchSrc = read('components/Search.tsx');
  assert.doesNotMatch(searchSrc, /id="search-q"/);
  assert.match(searchSrc, /id="catalog-search-q"/);
}

console.log('✅ r3Lote3a.test.ts passed');
