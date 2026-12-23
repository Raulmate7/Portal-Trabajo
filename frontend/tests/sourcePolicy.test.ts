import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  extractJobSource,
  getJobSourceKey,
  getJobSourcePolicy,
  isHimalayasJob,
  shouldEmitJobPostingSchema,
} from '../lib/sourcePolicy';

test('extractJobSource extrae el prefijo [Fuente: ...] de forma insensible a mayúsculas', () => {
  assert.equal(extractJobSource('[Fuente: Tecnoempleo] Backend Python'), 'Tecnoempleo');
  assert.equal(extractJobSource('[fuente: Himalayas] Senior Go Engineer'), 'Himalayas');
  assert.equal(extractJobSource('Descripción sin prefijo'), 'Internet');
  assert.equal(extractJobSource(null), 'Internet');
});

test('isHimalayasJob detecta ofertas de Himalayas por snippet o url_source', () => {
  assert.equal(
    isHimalayasJob({
      description_snippet: '[Fuente: Himalayas] Remote Backend role',
      url_source: 'https://company.example/apply',
    }),
    true
  );
  assert.equal(
    isHimalayasJob({
      description_snippet: 'Remote Backend role',
      url_source: 'https://himalayas.app/companies/acme/jobs/dev',
    }),
    true
  );
  assert.equal(
    isHimalayasJob({
      description_snippet: '[Fuente: Tecnoempleo] Desarrollador Java',
      url_source: 'https://www.tecnoempleo.com/oferta/rf-1',
    }),
    false
  );
});

test('shouldEmitJobPostingSchema suprime JobPosting JSON-LD para Himalayas (API Terms Cláusula 113)', () => {
  assert.equal(
    shouldEmitJobPostingSchema(
      { description_snippet: '[Fuente: Himalayas] Dev', url_source: 'https://himalayas.app/jobs/1' },
      { isExpired: false, hoursSinceExpired: 0 }
    ),
    false
  );
  assert.equal(
    shouldEmitJobPostingSchema(
      { description_snippet: '[Fuente: Tecnoempleo] Dev', url_source: 'https://www.tecnoempleo.com/jobs/1' },
      { isExpired: false, hoursSinceExpired: 0 }
    ),
    true
  );
  assert.equal(
    shouldEmitJobPostingSchema(
      { description_snippet: '[Fuente: Tecnoempleo] Dev', url_source: 'https://www.tecnoempleo.com/jobs/1' },
      { isExpired: true, hoursSinceExpired: 72 }
    ),
    false
  );
});

test('R3-M09-001: paridad sourcePolicy.ts con docs/legal/sources_terms.json, bloqueo workingnomads y alias Remote OK', () => {
  const termsPath = path.resolve(process.cwd(), '../docs/legal/sources_terms.json');
  const terms = JSON.parse(fs.readFileSync(termsPath, 'utf8')) as Record<
    string,
    {
      policy: {
        enabled?: boolean;
        allow_jobposting_schema: boolean;
        allow_third_party_feeds: boolean;
        allow_indexing_api: boolean;
        require_rel_nofollow: boolean;
        max_snippet_chars: number;
      };
    }
  >;

  for (const [key, meta] of Object.entries(terms)) {
    const policy = getJobSourcePolicy({ source_key: key });
    assert.equal(policy.key, key, `Falta clave ${key} en sourcePolicy.ts`);
    assert.equal(policy.allowJobPostingSchema, meta.policy.allow_jobposting_schema, `${key}.allowJobPostingSchema`);
    assert.equal(policy.allowThirdPartyFeeds, meta.policy.allow_third_party_feeds, `${key}.allowThirdPartyFeeds`);
    assert.equal(policy.allowIndexingApi, meta.policy.allow_indexing_api, `${key}.allowIndexingApi`);
    assert.equal(policy.requireRelNofollow, meta.policy.require_rel_nofollow, `${key}.requireRelNofollow`);
    assert.equal(policy.maxSnippetChars, meta.policy.max_snippet_chars, `${key}.maxSnippetChars`);
    if (meta.policy.enabled === false) {
      assert.equal(policy.enabled, false, `${key}.enabled`);
    }
  }

  // workingnomads y remotive bloqueados en JobPosting/feeds/indexing
  for (const blocked of ['workingnomads', 'remotive', 'himalayas']) {
    assert.equal(shouldEmitJobPostingSchema({ source_key: blocked }, { isExpired: false, hoursSinceExpired: 0 }), false);
    assert.equal(getJobSourcePolicy({ source_key: blocked }).allowThirdPartyFeeds, false);
    assert.equal(getJobSourcePolicy({ source_key: blocked }).allowIndexingApi, false);
  }

  // Alias "Remote OK" con espacio debe resolver a remoteok (follow contractual)
  assert.equal(getJobSourceKey({ description_snippet: '[Fuente: Remote OK] DevOps', url_source: 'https://acme.test/job' }), 'remoteok');
  assert.equal(getJobSourcePolicy({ description_snippet: '[Fuente: Remote OK] DevOps', url_source: 'https://acme.test/job' }).requireRelNofollow, false);

  // ats_boards reconocido por label o URL ATS
  assert.equal(getJobSourceKey({ description_snippet: '[Fuente: Company Careers] Engineer', url_source: 'https://acme.test/job' }), 'ats_boards');
  assert.equal(getJobSourceKey({ url_source: 'https://boards-api.greenhouse.io/v1/boards/cabify/jobs/1' }), 'ats_boards');
});
