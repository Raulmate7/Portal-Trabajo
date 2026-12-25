import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildJobPostingJsonLd } from '../lib/schemas/jobPosting';
import { buildSectorJobsWhereClause, KNOWN_SECTOR_SLUGS, parseSectorSlug } from '../lib/sectorParser';

const CWD = process.cwd();
const FE_DIR = fs.existsSync(path.join(CWD, 'app')) ? CWD : path.join(CWD, 'frontend');

test('Lote 7 GSC: credentialCategory usa enums válidos de Google Jobs en inglés', () => {
  const baseParams = {
    companyRecord: null,
    companyRating: null,
    baseSalaryObj: null,
    employmentTypes: ['FULL_TIME'],
    tecLabel: 'Python',
    sourceLabel: 'Portal',
    countryCode: 'ES',
    isWorldwide: false,
    isEnglish: false,
    validThroughDate: new Date('2027-01-30T00:00:00Z'),
  };

  const bachelor = buildJobPostingJsonLd({
    ...baseParams,
    job: {
      id: '11111111-1111-4111-8111-111111111111',
      title: 'Backend Developer',
      description_snippet: 'Se requiere grado universitario en informática.',
      location: 'Madrid',
      created_at: '2026-12-20T10:00:00Z',
    },
  });
  assert.equal(bachelor.educationRequirements?.credentialCategory, 'bachelor degree');

  const fp = buildJobPostingJsonLd({
    ...baseParams,
    job: {
      id: '22222222-2222-4222-8222-222222222222',
      title: 'Técnico de Sistemas',
      description_snippet: 'Imprescindible FP Superior en ASIR o DAW.',
      location: 'Valencia',
      created_at: '2026-12-20T10:00:00Z',
    },
  });
  assert.equal(fp.educationRequirements?.credentialCategory, 'associate degree');

  const master = buildJobPostingJsonLd({
    ...baseParams,
    job: {
      id: '33333333-3333-4333-8333-333333333333',
      title: 'ML Engineer',
      description_snippet: 'Valorable máster en inteligencia artificial.',
      location: 'Barcelona',
      created_at: '2026-12-20T10:00:00Z',
    },
  });
  assert.equal(master.educationRequirements?.credentialCategory, 'postgraduate degree');
});

test('Lote 7 GSC: next.config.ts no secuestra /trabajo-freelance-it/:tech con /trabajo-:ciudad/:tech', () => {
  const cfg = fs.readFileSync(path.join(FE_DIR, 'next.config.ts'), 'utf8');
  assert.doesNotMatch(cfg, /source:\s*'\/trabajo-:ciudad\/:tech'/);
  assert.match(cfg, /source:\s*'\/trabajo-:ciudad\(madrid\|barcelona\|/);
});

test('Lote 7 GSC: sectorParser reconoce tecnologías del clasificador y slugs con guiones', () => {
  for (const slug of ['llm', 'android', 'spring-boot', 'react-native', 'power-bi', 'pytorch', 'tensorflow', 'mlops', 'linux']) {
    assert.ok(KNOWN_SECTOR_SLUGS.has(slug), `Falta ${slug} en KNOWN_SECTOR_SLUGS`);
  }

  const sb = buildSectorJobsWhereClause(parseSectorSlug('spring-boot'), 1);
  assert.ok(sb.params.includes('%spring boot%'));
  assert.ok(sb.params.includes('%spring-boot%'));

  const rn = buildSectorJobsWhereClause(parseSectorSlug('react-native'), 1);
  assert.ok(rn.params.includes('%react native%'));

  const pb = buildSectorJobsWhereClause(parseSectorSlug('power-bi'), 1);
  assert.ok(pb.params.includes('%power bi%'));

  const cyb = buildSectorJobsWhereClause(parseSectorSlug('cybersecurity'), 1);
  assert.ok(cyb.clauses.join(' ').includes('JSON_CONTAINS'));
});

test('Lote 7 GSC: sitemaps filtran URLs noindex y sectores desconocidos', () => {
  const catSm = fs.readFileSync(path.join(FE_DIR, 'app/sitemaps/categories-pseo.xml/route.ts'), 'utf8');
  assert.match(catSm, /route_type = 'junior_tech'/);
  assert.match(catSm, /route_type = 'freelance_tech'/);
  assert.match(catSm, /salary_sample_count >= 5/);
  assert.match(catSm, /KNOWN_SECTOR_SLUGS\.has\(parsed\.tec\)/);

  const salSm = fs.readFileSync(path.join(FE_DIR, 'app/sitemaps/salaries.xml/route.ts'), 'utf8');
  // R3-M06-003: elimina loop N+1 sobre jobs y lee directamente de seo_category_metrics con caché Redis
  assert.match(salSm, /seo_category_metrics/);
  assert.match(salSm, /salary_sample_count >= 5/);
  assert.match(salSm, /sitemap:v1:salaries/);

  const intlSm = fs.readFileSync(path.join(FE_DIR, 'app/sitemaps/international.xml/route.ts'), 'utf8');
  assert.match(intlSm, /KNOWN_SECTOR_SLUGS\.has\(s\)/);

  const edSm = fs.readFileSync(path.join(FE_DIR, 'app/sitemaps/editorial.xml/route.ts'), 'utf8');
  const staticBlock = edSm.match(/const STATIC_EDITORIAL_PATHS = \[([\s\S]*?)\];/)?.[1] || '';
  assert.doesNotMatch(staticBlock, /trabajo-remoto-latinoamerica/);
  assert.match(edSm, /REMOTE_COUNTRY_CHECKS/);

  const empPage = fs.readFileSync(path.join(FE_DIR, 'app/(es)/trabajos/[sector]/empresas/page.tsx'), 'utf8');
  assert.doesNotMatch(empPage, /\?lang=en/);
});
