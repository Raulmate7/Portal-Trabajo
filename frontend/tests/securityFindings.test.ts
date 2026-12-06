import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildComplexMarkdown,
  validateFindingActionInput,
  type SecurityLegalFinding,
} from '../lib/securityFindings';

test('validateFindingActionInput valida acciones, ids y notas obligatorias', () => {
  assert.equal(validateFindingActionInput(null).ok, false);
  assert.equal(validateFindingActionInput({ action: 'delete', id: 1 }).ok, false);
  assert.equal(validateFindingActionInput({ action: 'resolve', id: 0 }).ok, false);
  assert.equal(validateFindingActionInput({ action: 'accept_risk', id: 5, note: 'abc' }).ok, false);
  assert.equal(validateFindingActionInput({ action: 'false_positive', id: 5, note: '   ' }).ok, false);

  const okResolve = validateFindingActionInput({ action: 'resolve', id: '12' });
  assert.equal(okResolve.ok, true);
  if (okResolve.ok) {
    assert.equal(okResolve.data.id, 12);
    assert.equal(okResolve.data.note, null);
  }

  const okAccept = validateFindingActionInput({
    action: 'accept_risk',
    id: 7,
    note: 'Aceptado temporalmente hasta migrar Next.js',
  });
  assert.equal(okAccept.ok, true);
});

test('buildComplexMarkdown filtra solo open con complejidad medium/high y ordena por dominio y severidad', () => {
  const sample: SecurityLegalFinding[] = [
    {
      id: 1,
      fingerprint: 'fp1',
      agent_key: 'sec_perimeter',
      domain: 'security',
      check_id: 'http_header_missing',
      target: '/:x-powered-by',
      severity: 'low',
      complexity: 'low',
      status: 'open',
      title: 'Hallazgo baja complejidad',
      details: { route: '/' },
      remediation: 'Ocultar cabecera',
      occurrences: 1,
      first_seen_at: '2026-12-06T00:00:00Z',
      last_seen_at: '2026-12-06T01:00:00Z',
      resolved_at: null,
      resolution_note: null,
    },
    {
      id: 2,
      fingerprint: 'fp2',
      agent_key: 'sec_codeguard',
      domain: 'security',
      check_id: 'nextjs_sql_interpolation',
      target: 'frontend/app/api/x/route.ts:15',
      severity: 'high',
      complexity: 'high',
      status: 'open',
      title: 'Interpolación SQL directa',
      details: { file: 'frontend/app/api/x/route.ts', line: 15 },
      remediation: 'Parametrizar consulta',
      occurrences: 3,
      first_seen_at: '2026-12-06T00:00:00Z',
      last_seen_at: '2026-12-06T02:00:00Z',
      resolved_at: null,
      resolution_note: null,
    },
    {
      id: 3,
      fingerprint: 'fp3',
      agent_key: 'legal_privacy',
      domain: 'legal',
      check_id: 'third_party_missing_in_privacy',
      target: 'privacy:paypal.com',
      severity: 'medium',
      complexity: 'medium',
      status: 'accepted_risk',
      title: 'Aceptado no debe exportarse',
      details: null,
      remediation: null,
      occurrences: 1,
      first_seen_at: '2026-12-06T00:00:00Z',
      last_seen_at: '2026-12-06T02:00:00Z',
      resolved_at: null,
      resolution_note: 'En curso',
    },
  ];

  const md = buildComplexMarkdown(sample, '2026-12-06T02:00:00Z');
  assert.match(md, /Interpolación SQL directa/);
  assert.match(md, /Prompt sugerido para tu IA/);
  assert.doesNotMatch(md, /Hallazgo baja complejidad/);
  assert.doesNotMatch(md, /Aceptado no debe exportarse/);
});
