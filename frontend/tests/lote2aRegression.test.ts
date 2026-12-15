import test from 'node:test';
import assert from 'node:assert/strict';

import {
  extractJobTechs,
  matchesKeywordToken,
  computeMatchedSubscriberKeywords,
  SALARY_TECH_SLUGS,
} from '../lib/techExtract';
import {
  parseSearchIntent,
  resolveKnownTechSlug,
  resolveKnownCitySlug,
} from '../lib/searchIntent';
import { normalizeCitySearchTerms } from '../lib/constants';
import { buildBooleanQueryParts, buildJobFiltersWhere } from '../lib/jobFiltersSql';
import {
  cleanupRevokedMagicTokens,
  _setRevokedMagicTokenForTest,
  _getRevokedMagicTokensSizeForTest,
  _hasRevokedMagicTokenForTest,
  _clearRevokedMagicTokensForTest,
} from '../lib/magicTokens';
import { syncReferrerRewards } from '../lib/referral';
import { sanitizeCustomTechKeyword } from '../lib/techOptions';
import { inferEmploymentTypes, inferJobCountryCode } from '../lib/schemas/jobPosting';
import { computeNextStreak } from '../lib/streakPure';

test('M01-033: matchesKeywordToken evita falsos positivos con "go" y "java"', () => {
  assert.equal(matchesKeywordToken('Desarrollador Backend código fuente algo luego', 'go'), false);
  assert.equal(matchesKeywordToken('Backend Engineer Go (Golang) / Microservicios', 'go'), true);
  assert.equal(matchesKeywordToken('Frontend JavaScript developer React', 'java'), false);
  assert.equal(matchesKeywordToken('Senior Java / Spring Boot Developer', 'java'), true);
  assert.equal(matchesKeywordToken('Desarrollador C# .NET Core Azure', 'c#'), true);
  assert.equal(matchesKeywordToken('Embedded C++ Systems Engineer', 'c++'), true);

  const matched = computeMatchedSubscriberKeywords(
    { title: 'JavaScript React Engineer', description_snippet: 'Código limpio en frontend' },
    ['go', 'java', 'react']
  );
  assert.deepEqual(matched.matchedKeywords, ['react']);
});

test('M01-034: extractJobTechs prioriza skills_json y detecta Go/C++/C#/Terraform sin generar slugs inválidos de salarios', () => {
  const techs = extractJobTechs({
    title: 'Senior Go & Terraform Platform Engineer',
    description_snippet: 'Despliegue Kubernetes y AWS',
    skills_json: JSON.stringify(['Go', 'Terraform', 'Docker']),
  }).map((t) => t.query);
  assert.ok(techs.includes('go'));
  assert.ok(techs.includes('terraform'));
  assert.ok(techs.includes('docker'));
  assert.equal(SALARY_TECH_SLUGS.has('nextjs'), false);
  assert.equal(SALARY_TECH_SLUGS.has('devops'), false);
  assert.equal(SALARY_TECH_SLUGS.has('react'), true);
});

test('M01-022: parseSearchIntent enruta correctamente combinaciones simples y complejas', () => {
  assert.equal(parseSearchIntent('React 60k Madrid').targetPath, '/?q=react&location=madrid&min_salary=60000');
  assert.equal(parseSearchIntent('DevOps remoto').targetPath, '/trabajos/cloud-remoto');
  assert.equal(parseSearchIntent('C# .NET Barcelona').targetPath, '/trabajos/csharp-en-barcelona');
  const juniorPy = parseSearchIntent('Junior Python híbrido');
  assert.ok(juniorPy.targetPath.includes('experience=junior'));
  assert.ok(juniorPy.targetPath.includes('modality=hibrido'));

  assert.equal(resolveKnownTechSlug('Rust'), 'rust');
  assert.equal(resolveKnownTechSlug('Terraform'), 'terraform');
  assert.equal(resolveKnownTechSlug('GraphQL'), 'graphql');
  assert.equal(resolveKnownTechSlug('C++'), 'cpp');
  assert.equal(resolveKnownCitySlug('Málaga'), 'malaga');
});

test('M01-006..010: normalizeCitySearchTerms y buildBooleanQueryParts soportan tildes, tokens mixtos y divisas EUR', () => {
  assert.ok(normalizeCitySearchTerms('Málaga').likeTerms.includes('malaga'));
  assert.ok(normalizeCitySearchTerms('Coruña').likeTerms.includes('coruna'));

  const mixed = buildBooleanQueryParts('Python AI');
  assert.ok(mixed.fulltext.includes('+Python*'));
  assert.deepEqual(mixed.shortTokens, ['ai']);

  const shortOnly = buildBooleanQueryParts('Go');
  assert.equal(shortOnly.fulltext, '');
  assert.deepEqual(shortOnly.shortTokens, ['go']);

  const nodeSenior = buildBooleanQueryParts('Node.js Senior');
  assert.ok(nodeSenior.specialMultiTerms.some((p: string) => p.toLowerCase().includes('node')));

  const salFilter = buildJobFiltersWhere({ minSalary: 50000 }, 1, true);
  assert.ok(salFilter.whereSql.includes('salary_min_eur'));
});

test('M01-050: jobPosting helpers infieren employmentTypes y countryCode', () => {
  assert.ok(inferEmploymentTypes('Freelance Contractor Full Stack').includes('CONTRACTOR'));
  assert.ok(inferEmploymentTypes('Prácticas Backend').includes('INTERNSHIP'));
  assert.equal(inferJobCountryCode('London, United Kingdom'), 'GB');
  assert.equal(inferJobCountryCode('Madrid, España'), 'ES');
});

test('M02-018: cleanupRevokedMagicTokens purga expirados primero y ordena evicción por expiración', () => {
  _clearRevokedMagicTokensForTest();
  const now = Date.now();
  _setRevokedMagicTokenForTest('expired-1', now - 10_000);
  _setRevokedMagicTokenForTest('expiring-soon', now + 5_000);
  _setRevokedMagicTokenForTest('valid-long', now + 600_000);

  cleanupRevokedMagicTokens(2);
  assert.equal(_hasRevokedMagicTokenForTest('expired-1'), false);
  assert.equal(_hasRevokedMagicTokenForTest('expiring-soon'), true);
  assert.equal(_hasRevokedMagicTokenForTest('valid-long'), true);

  // Al bajar maxSize a 1, debe evictar primero 'expiring-soon' y conservar 'valid-long'
  cleanupRevokedMagicTokens(1);
  assert.equal(_getRevokedMagicTokensSizeForTest(), 1);
  assert.equal(_hasRevokedMagicTokenForTest('expiring-soon'), false);
  assert.equal(_hasRevokedMagicTokenForTest('valid-long'), true);
  _clearRevokedMagicTokensForTest();
});

test('M02-023: computeNextStreak preserva racha con escudo semanal ante 1 día de salto si count >= 5', () => {
  const saved = computeNextStreak({ lastVisitDate: '2026-04-01', count: 6 }, '2026-04-03');
  assert.equal(saved.freezeUsed, true);
  assert.equal(saved.nextState.count, 7);
  assert.equal(saved.nextState.lastFreezeDate, '2026-04-03');
  assert.equal(saved.milestoneReached, true);

  // Un segundo salto dentro de los 7 días siguientes sí reinicia la racha
  const resetAfterRecentFreeze = computeNextStreak(
    { lastVisitDate: '2026-04-03', count: 7, lastFreezeDate: '2026-04-03' },
    '2026-04-05'
  );
  assert.equal(resetAfterRecentFreeze.freezeUsed, false);
  assert.equal(resetAfterRecentFreeze.nextState.count, 1);
});

test('M02-027 & M02-043: sanitizeCustomTechKeyword y syncReferrerRewards', async () => {
  assert.equal(sanitizeCustomTechKeyword('  Next.js!@# '), 'next.js#');

  const queries: Array<{ sql: string; params: unknown[] }> = [];
  const fakeClient = {
    async query(sql: string, params: unknown[] = []) {
      queries.push({ sql, params });
      if (sql.includes('SELECT COUNT')) {
        return { rows: [{ total: 3 }] };
      }
      return { rows: [] };
    },
  };
  const total = await syncReferrerRewards(fakeClient, 'ref@example.com', 'invited@example.com');
  assert.equal(total, 3);
  assert.equal(queries.length, 2);
  assert.ok(queries[1].sql.includes('is_premium = CASE WHEN $1 >= 3 THEN TRUE'));
});
