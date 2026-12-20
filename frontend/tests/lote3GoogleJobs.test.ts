import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildJobPostingJsonLd } from '../lib/schemas/jobPosting';

const CWD = process.cwd();
const FE_DIR = fs.existsSync(path.join(CWD, 'app')) ? CWD : path.join(CWD, 'frontend');

test('Lote 3 Google Jobs: TELECOMMUTE omite jobLocation y no usa SVG en hiringOrganization.logo', () => {
  const validThrough = new Date('2026-12-31T23:59:59Z');
  const remoteSvgFallback = buildJobPostingJsonLd({
    job: {
      id: 'abc-123',
      title: 'Senior React Developer',
      company: 'Acme Tech',
      location: 'Remote - Spain',
      work_mode: 'remote',
      created_at: '2026-12-10T10:00:00Z',
      description_snippet: 'Desarrollador React remoto para España.',
    },
    companyRecord: {
      canonical_name: 'Acme Tech',
      domain: 'acme.example',
      logo_url: 'https://acme.example/logo.svg',
    },
    baseSalaryObj: {
      '@type': 'MonetaryAmount',
      currency: 'EUR',
      value: { '@type': 'QuantitativeValue', minValue: 45000, maxValue: 60000, unitText: 'YEAR' },
    },
    employmentTypes: ['FULL_TIME'],
    tecLabel: 'React',
    sourceLabel: 'Tecnoempleo',
    countryCode: 'ES',
    isWorldwide: false,
    isEnglish: false,
    validThroughDate: validThrough,
  });

  assert.equal(remoteSvgFallback.jobLocationType, 'TELECOMMUTE');
  assert.equal(remoteSvgFallback.jobLocation, undefined);
  assert.ok(String(remoteSvgFallback.hiringOrganization.logo).endsWith('/logo.png'));

  const onsiteRaster = buildJobPostingJsonLd({
    job: {
      id: 'def-456',
      title: 'Java Developer',
      company: 'Beta Corp',
      location: 'Madrid, España',
      work_mode: 'onsite',
      created_at: '2026-12-10T10:00:00Z',
      description_snippet: 'Desarrollador Java presencial en Madrid.',
    },
    companyRecord: {
      canonical_name: 'Beta Corp',
      domain: 'beta.example',
      logo_url: 'https://beta.example/logo.png',
    },
    baseSalaryObj: null,
    employmentTypes: ['FULL_TIME'],
    tecLabel: 'Java',
    sourceLabel: 'Tecnoempleo',
    countryCode: 'ES',
    isWorldwide: false,
    isEnglish: false,
    validThroughDate: validThrough,
  });

  assert.equal(onsiteRaster.jobLocation.address.addressLocality, 'Madrid');
  assert.equal(onsiteRaster.hiringOrganization.logo, 'https://beta.example/logo.png');
});

test('Lote 3 Google Jobs: ruta /job-gone devuelve HTTP 410 con X-Robots-Tag noindex, follow', () => {
  const goneSrc = fs.readFileSync(path.join(FE_DIR, 'app/job-gone/route.ts'), 'utf8');
  assert.match(goneSrc, /status:\s*410/);
  assert.match(goneSrc, /'X-Robots-Tag':\s*'noindex, follow'/);
});
