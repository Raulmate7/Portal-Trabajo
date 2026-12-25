import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { isDuplicateEphemeralKey, isSameSiteBrowserOrigin } from '../lib/metricsCollect';
import { isValidJobId } from '../lib/sqlUtils';

const ROOT = path.resolve(process.cwd());

test('R3-M10-016: isValidJobId acepta UUID bare y enteros positivos, rechaza basura/SQLi', () => {
  assert.equal(isValidJobId('12345'), true);
  assert.equal(isValidJobId('abc12345-dead-beef-1234-abcdef123456'), true);
  assert.equal(isValidJobId(''), false);
  assert.equal(isValidJobId('1; DROP TABLE jobs'), false);
  assert.equal(isValidJobId('../etc/passwd'), false);
});

test('R3-M10-016: LoadMoreJobs, report-link, clientSavedJobs y clientAuthState contratos', () => {
  const loadMore = fs.readFileSync(path.join(ROOT, 'components/LoadMoreJobs.tsx'), 'utf8');
  assert.ok(loadMore.includes('id'));
  assert.ok(loadMore.includes('Set'));

  const reportLink = fs.readFileSync(path.join(ROOT, 'app/api/jobs/report-link/route.ts'), 'utf8');
  assert.ok(reportLink.includes('VALID_JOB_ID_REGEX'));
  assert.ok(reportLink.includes('reportLinkLimiter'));

  const savedJobs = fs.readFileSync(path.join(ROOT, 'lib/clientSavedJobs.ts'), 'utf8');
  assert.ok(savedJobs.includes('/api/auth/saved-jobs'));
  assert.ok(savedJobs.includes('getSharedSavedJobs'));

  const authState = fs.readFileSync(path.join(ROOT, 'lib/clientAuthState.ts'), 'utf8');
  assert.ok(authState.includes('BroadcastChannel'));
});

test('R3-M10-018: isDuplicateEphemeralKey aplica cota dura FIFO <= 10.000 sin Redis', async () => {
  const prevRedis = process.env.REDIS_URL;
  delete process.env.REDIS_URL;
  const fallbackMap = new Map<string, number>();
  try {
    for (let i = 0; i < 12000; i += 1) {
      await isDuplicateEphemeralKey('test_cap', `k-${i}`, 1800, fallbackMap);
    }
    assert.ok(fallbackMap.size <= 10000, `Esperado <= 10000, obtenido ${fallbackMap.size}`);
    // Las claves más recientes deben seguir presentes tras el desalojo FIFO
    assert.equal(fallbackMap.has('k-11999'), true);
    assert.equal(fallbackMap.has('k-0'), false);
  } finally {
    if (prevRedis !== undefined) process.env.REDIS_URL = prevRedis;
  }
});

test('R3-M10-010: isSameSiteBrowserOrigin prioriza Host sobre X-Forwarded-Host', () => {
  const req = new Request('https://portalempleoit.com/api/metrics/collect', {
    headers: {
      host: 'portalempleoit.com',
      'x-forwarded-host': 'evil.example',
      origin: 'https://evil.example',
    },
  });
  assert.equal(isSameSiteBrowserOrigin(req), false);

  const validReq = new Request('https://portalempleoit.com/api/metrics/collect', {
    headers: {
      host: 'portalempleoit.com',
      origin: 'https://portalempleoit.com',
    },
  });
  assert.equal(isSameSiteBrowserOrigin(validReq), true);
});
