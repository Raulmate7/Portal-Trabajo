import test from 'node:test';
import assert from 'node:assert/strict';

import {
  extractJobSource,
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
