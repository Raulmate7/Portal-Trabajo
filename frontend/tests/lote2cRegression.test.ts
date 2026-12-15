import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

import { CONSENT_MODE_INIT_SCRIPT, THEME_INITIALIZER_SCRIPT } from '../lib/headScripts';
import { parseSectorSlug, buildSectorJobsWhereClause } from '../lib/sectorParser';
import { buildJobPostingJsonLd } from '../lib/schemas/jobPosting';
import { isEligibleGoogleIndexingUrl } from '../lib/googleIndexing';
import { filterCanonicalIndexNowUrls } from '../lib/indexNow';
import { BASE_URL } from '../lib/constants';
import { slugify } from '../lib/slug';

const FE_DIR = process.cwd();

test('M04-019: CONSENT_MODE_INIT_SCRIPT expires consent older than 365 days and grants valid fresh consent', () => {
  const runConsentScript = (savedJson: string | null) => {
    const calls: any[] = [];
    const ctx: any = {
      Date,
      JSON,
      localStorage: {
        getItem: (k: string) => (k === 'cookies_consent' ? savedJson : null),
      },
      window: {},
    };
    ctx.window = ctx;
    ctx.dataLayer = {
      push: (arg: any) => calls.push(Array.from(arg)),
    };
    vm.runInNewContext(CONSENT_MODE_INIT_SCRIPT, ctx);
    const consentCall = calls.find((c) => c[0] === 'consent' && c[1] === 'default');
    return consentCall?.[2];
  };

  const fresh = JSON.stringify({ analytics: true, advertising: true, updatedAt: Date.now() - 1000 });
  const freshResult = runConsentScript(fresh);
  assert.equal(freshResult.analytics_storage, 'granted');
  assert.equal(freshResult.ad_storage, 'granted');

  const expired = JSON.stringify({
    analytics: true,
    advertising: true,
    updatedAt: Date.now() - 366 * 24 * 60 * 60 * 1000,
  });
  const expiredResult = runConsentScript(expired);
  assert.equal(expiredResult.analytics_storage, 'denied');
  assert.equal(expiredResult.ad_storage, 'denied');

  const legacyMissingTimestamp = JSON.stringify({ analytics: true, advertising: true });
  const legacyResult = runConsentScript(legacyMissingTimestamp);
  assert.equal(legacyResult.analytics_storage, 'denied');
  assert.equal(legacyResult.ad_storage, 'denied');
});

test('M04-013: THEME_INITIALIZER_SCRIPT toggles dark class and meta[name=theme-color]', () => {
  const runThemeScript = (storedTheme: string | null, prefersDark: boolean) => {
    const classes = new Set<string>();
    const metaAttrs: Record<string, string> = { content: '' };
    const ctx: any = {
      localStorage: { getItem: () => storedTheme },
      document: {
        documentElement: {
          classList: {
            add: (c: string) => classes.add(c),
            remove: (c: string) => classes.delete(c),
          },
        },
        querySelectorAll: () => [
          {
            setAttribute: (k: string, v: string) => {
              metaAttrs[k] = v;
            },
          },
        ],
      },
      window: {
        matchMedia: () => ({
          matches: prefersDark,
          addEventListener: () => {},
        }),
      },
    };
    vm.runInNewContext(THEME_INITIALIZER_SCRIPT, ctx);
    return { isDark: classes.has('dark'), themeColor: metaAttrs.content };
  };

  assert.deepEqual(runThemeScript('dark', false), { isDark: true, themeColor: '#0a0d14' });
  assert.deepEqual(runThemeScript('light', true), { isDark: false, themeColor: '#ffffff' });
  assert.deepEqual(runThemeScript(null, true), { isDark: true, themeColor: '#0a0d14' });
});

test('M06-020: buildSectorJobsWhereClause uses word-boundary REGEXP for short ambiguous tokens (go/java/rust)', () => {
  const goParsed = parseSectorSlug('go');
  const goWhere = buildSectorJobsWhereClause(goParsed);
  assert.ok(goWhere.clauses.some((c) => c.includes('REGEXP')));
  assert.ok(goWhere.params.some((p) => String(p).includes('golang')));

  const rustParsed = parseSectorSlug('rust-en-madrid');
  const rustWhere = buildSectorJobsWhereClause(rustParsed);
  assert.ok(rustWhere.clauses.some((c) => c.includes('REGEXP')));
  assert.ok(rustWhere.clauses.some((c) => c.includes('location')));
});

test('M06-033: buildJobPostingJsonLd handles regional eligibility, filters absurd salaries, and marks intern experience=0', () => {
  const validThrough = new Date('2026-12-31T23:59:59Z');
  const schema = buildJobPostingJsonLd({
    job: {
      id: 901,
      title: 'Becario Python / Trainee Software Engineer',
      company: 'Acme Tech',
      location: 'Remote - Europe',
      is_remote: true,
      seniority_level: 'Junior',
      created_at: '2026-10-01T10:00:00Z',
      description_snippet: 'Prácticas remuneradas para aprender Python en equipo remoto.',
      description_full: 'Buscamos estudiante para prácticas remuneradas en Python. No requiere título universitario.',
    },
    baseSalaryObj: {
      '@type': 'MonetaryAmount',
      currency: 'EUR',
      value: { '@type': 'QuantitativeValue', minValue: 50, maxValue: 80, unitText: 'YEAR' },
    },
    employmentTypes: ['INTERN'],
    tecLabel: 'Python',
    sourceLabel: 'Remotive',
    countryCode: 'ES',
    isWorldwide: true,
    isEnglish: false,
    validThroughDate: validThrough,
  });

  // 50 EUR/year debe descartarse por implausible
  assert.equal(schema.baseSalary, undefined);
  // Becario -> experiencia mínima = 0 meses
  assert.deepEqual(schema.experienceRequirements, {
    '@type': 'OccupationalExperienceRequirements',
    monthsOfExperience: 0,
  });
  // Remote Europe -> applicantLocationRequirements con European Union / Spain
  assert.equal(schema.jobLocationType, 'TELECOMMUTE');
  assert.ok(Array.isArray(schema.applicantLocationRequirements) && schema.applicantLocationRequirements.length >= 1);
});

test('M06-007 & M06-008: Indexing URL guards enforce canonical host and /job/ scope', () => {
  assert.equal(isEligibleGoogleIndexingUrl(`${BASE_URL}/job/backend-python-123`), true);
  assert.equal(isEligibleGoogleIndexingUrl(`${BASE_URL}/blog/guia-salarios`), false);
  assert.equal(isEligibleGoogleIndexingUrl('https://evil.example.com/job/123'), false);

  const filtered = filterCanonicalIndexNowUrls([
    `${BASE_URL}/job/react-madrid-1`,
    `${BASE_URL}/job/react-madrid-1`,
    'https://other-domain.com/job/2',
    'not-a-url',
  ]);
  assert.deepEqual(filtered, [`${BASE_URL}/job/react-madrid-1`]);
});

test('M04-007/009/018/022 & M06-047: Header, next.config, og-image PNG geometry, ExitIntent & Markdown integrity', () => {
  const nextConfigSrc = fs.readFileSync(path.join(FE_DIR, 'next.config.ts'), 'utf8');
  assert.equal(nextConfigSrc.includes('/public/:path*'), false);
  assert.ok(nextConfigSrc.includes("source: '/sw.js'"));

  const headerSrc = fs.readFileSync(path.join(FE_DIR, 'components/Header.tsx'), 'utf8');
  assert.equal(/[🛡️🏢📊]/.test(headerSrc), false);

  const exitIntentSrc = fs.readFileSync(path.join(FE_DIR, 'components/ExitIntentPopup.tsx'), 'utf8');
  assert.equal(exitIntentSrc.includes('backdrop-blur-sm'), false);
  assert.ok(exitIntentSrc.includes('(hover: hover) and (pointer: fine)'));

  const markdownSrc = fs.readFileSync(path.join(FE_DIR, 'lib/markdown.tsx'), 'utf8');
  assert.equal(markdownSrc.includes('as="h1"'), false);
  assert.equal(markdownSrc.includes('text-indigo-650'), false);
  assert.ok(markdownSrc.includes('inCodeBlock'));
  assert.ok(markdownSrc.includes('slugify(cleanTextStr)'));

  const ogPath = path.join(FE_DIR, 'public/og-image.png');
  const buf = fs.readFileSync(ogPath);
  assert.equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  assert.equal(width, 1200);
  assert.equal(height, 630);
  assert.equal(slugify('Salario Técnico en España'), 'salario-tecnico-en-espana');
});
