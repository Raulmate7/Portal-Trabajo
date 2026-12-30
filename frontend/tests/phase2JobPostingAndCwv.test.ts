import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildJobPostingJsonLd } from '../lib/schemas/jobPosting';
import { getPacificDateString } from '../lib/googleIndexing';
import { shouldEmitJobPostingSchema } from '../lib/sourcePolicy';

const CWD = process.cwd();
const FE_DIR = fs.existsSync(path.join(CWD, 'app')) ? CWD : path.join(CWD, 'frontend');

function readFe(rel: string): string {
  return fs.readFileSync(path.join(FE_DIR, rel), 'utf8');
}

test('Fase 2: JobPosting no cuela "Ver en oferta" y exige texto remoto visible para TELECOMMUTE', () => {
  const validThrough = new Date('2027-02-15T10:00:00Z');
  const jobWithPlaceholder = buildJobPostingJsonLd({
    job: {
      id: 'abc-1',
      title: 'Senior Python Developer',
      company: 'Acme Tech',
      location: 'Madrid, España',
      work_mode: 'remote', // inconsistente con texto visible presencial
      salary: 'Ver en oferta',
      description_snippet: 'Puesto presencial en nuestras oficinas de Madrid centro.',
      created_at: '2026-12-28T10:00:00Z',
    },
    baseSalaryObj: null,
    employmentTypes: ['FULL_TIME'],
    tecLabel: 'Python',
    sourceLabel: 'Direct',
    countryCode: 'ES',
    isWorldwide: false,
    isEnglish: false,
    validThroughDate: validThrough,
  });

  assert.ok(!String(jobWithPlaceholder.description).toLowerCase().includes('ver en oferta'));
  assert.equal(jobWithPlaceholder.jobLocationType, undefined);
  assert.ok(jobWithPlaceholder.jobLocation?.address?.addressLocality);

  const remoteOk = buildJobPostingJsonLd({
    job: {
      id: 'abc-2',
      title: 'Backend Engineer (Remoto)',
      company: 'Acme Tech',
      location: 'Remoto (España)',
      work_mode: 'remote',
      salary: 'Consultar',
      description_snippet: 'Trabajo 100% remoto desde España.',
      created_at: '2026-12-28T10:00:00Z',
    },
    baseSalaryObj: null,
    employmentTypes: ['FULL_TIME'],
    tecLabel: 'Node.js',
    sourceLabel: 'Direct',
    countryCode: 'ES',
    isWorldwide: false,
    isEnglish: false,
    validThroughDate: validThrough,
  });

  assert.equal(remoteOk.jobLocationType, 'TELECOMMUTE');
  assert.equal(remoteOk.jobLocation, undefined);
  assert.equal(remoteOk.applicantLocationRequirements?.name, 'ES');

  assert.equal(
    shouldEmitJobPostingSchema({ source_key: 'direct' }, { isExpired: true, hoursSinceExpired: 72 }),
    false
  );
  assert.equal(
    shouldEmitJobPostingSchema({ source_key: 'himalayas' }, { isExpired: false, hoursSinceExpired: 0 }),
    false
  );
});

test('Fase 2: sin FAQPage mecanico en /job/[id] ni /empresas/[slug], y con soporte alt_sources_json', () => {
  const jobPage = readFe('app/(es)/job/[id]/page.tsx');
  assert.doesNotMatch(jobPage, /faqJsonLd/);
  assert.match(jobPage, /alt_sources_json/);
  assert.match(jobPage, /CompanyLogo company=\{job\.company\} size=\{16\} priority/);

  const empPage = readFe('app/(es)/empresas/[slug]/page.tsx');
  assert.doesNotMatch(empPage, /faqJsonLd/);
});

test('Fase 2: Google Indexing API usa fecha America/Los_Angeles y elimina cola Redis huerfana', () => {
  // 2026-12-31 02:00 UTC sigue siendo 2026-12-30 en Pacífico
  assert.equal(getPacificDateString(new Date('2026-12-31T02:00:00Z')), '2026-12-30');
  const idxSrc = readFe('lib/googleIndexing.ts');
  assert.doesNotMatch(idxSrc, /REDIS_QUEUE_KEY/);
  assert.doesNotMatch(idxSrc, /indexing:google:queue:v1/);
  assert.match(idxSrc, /google_indexing_log/);
  assert.match(idxSrc, /export async function getGoogleIndexingMetadata/);
});

test('Fase 2: AdBanner reserva alturas fijas anti-CLS y CompanyLogo soporta priority', () => {
  const adSrc = readFe('components/AdBanner.tsx');
  assert.match(adSrc, /min-h-\[92px\]/);
  assert.match(adSrc, /min-h-\[250px\]/);
  assert.match(adSrc, /min-h-\[220px\]/);

  const logoSrc = readFe('components/CompanyLogo.tsx');
  assert.match(logoSrc, /priority\?: boolean/);
  assert.match(logoSrc, /priority=\{priority\}/);
});
