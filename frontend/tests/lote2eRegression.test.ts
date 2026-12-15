import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { sanitizeNextUrl } from '../lib/urlSafety';
import { getJobSourcePolicy, getJobSourceKey, shouldEmitJobPostingSchema } from '../lib/sourcePolicy';
import {
  getMadridDayStartUtcSqlDatetime,
  isSameSiteBrowserOrigin,
} from '../lib/metricsCollect';
import {
  verifyOpaqueTrackingToken,
  verifyTrackingSignature,
} from '../lib/trackingAuth';

const REPO_ROOT = fs.existsSync(path.join(process.cwd(), 'app'))
  ? path.resolve(process.cwd(), '..')
  : process.cwd();

function mintV2TrackingToken(secret: string, payloadObj: Record<string, unknown>): string {
  const key = crypto.createHash('sha256').update(secret, 'utf8').digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from('tracking-v2', 'utf8'));
  const ct = Buffer.concat([cipher.update(JSON.stringify(payloadObj), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v2.${iv.toString('base64url')}.${ct.toString('base64url')}.${tag.toString('base64url')}`;
}

test('M09-024: sanitizeNextUrl bloquea redirecciones abiertas y caracteres de control', () => {
  assert.equal(sanitizeNextUrl('/perfil?tab=alertas'), '/perfil?tab=alertas');
  assert.equal(sanitizeNextUrl('https://evil.com'), '/mi-perfil');
  assert.equal(sanitizeNextUrl('//evil.com'), '/mi-perfil');
  assert.equal(sanitizeNextUrl('/%2fevil.com'), '/mi-perfil');
  assert.equal(sanitizeNextUrl('/%5cevil.com'), '/mi-perfil');
  assert.equal(sanitizeNextUrl('/ruta\r\nSet-Cookie: a=b'), '/mi-perfil');
});

test('M09-027: trackingAuth exige exp en tokens v2. y rechaza tokens expirados', () => {
  const prevSecret = process.env.TRACKING_HMAC_SECRET;
  const trackingSecret = 'tracking_test_secret_with_at_least_32_characters_long';
  process.env.TRACKING_HMAC_SECRET = trackingSecret;
  try {
    const validExp = Math.floor(Date.now() / 1000) + 3600;
    const validTok = mintV2TrackingToken(trackingSecret, {
      e: 'dev@example.com',
      c: 'newsletter_1',
      exp: validExp,
    });
    const verified = verifyOpaqueTrackingToken(validTok);
    assert.ok(verified);
    assert.equal(verified?.email, 'dev@example.com');
    assert.equal(verified?.campaign, 'newsletter_1');

    const noExpTok = mintV2TrackingToken(trackingSecret, {
      e: 'dev@example.com',
      c: 'newsletter_1',
    });
    assert.equal(verifyOpaqueTrackingToken(noExpTok), null);

    const expiredExp = String(Math.floor(Date.now() / 1000) - 60);
    const expiredSig = crypto
      .createHmac('sha256', trackingSecret)
      .update(`dev@example.com|newsletter_1|${expiredExp}`)
      .digest('hex');
    assert.equal(verifyTrackingSignature('dev@example.com', 'newsletter_1', expiredSig, '', expiredExp), false);
  } finally {
    if (prevSecret === undefined) delete process.env.TRACKING_HMAC_SECRET;
    else process.env.TRACKING_HMAC_SECRET = prevSecret;
  }
});

test('M09-039: sourcePolicy unifica reglas de remoteok, himalayas y resto de fuentes', () => {
  const remoteokPolicy = getJobSourcePolicy({ url_source: 'https://remoteok.com/remote-jobs/123' });
  assert.equal(remoteokPolicy.key, 'remoteok');
  assert.equal(remoteokPolicy.requireRelNofollow, false);
  assert.equal(remoteokPolicy.allowJobPostingSchema, true);

  const himalayasPolicy = getJobSourcePolicy({ description_snippet: '[Fuente: Himalayas] Dev' });
  assert.equal(himalayasPolicy.key, 'himalayas');
  assert.equal(himalayasPolicy.allowThirdPartyFeeds, false);
  assert.equal(himalayasPolicy.allowJobPostingSchema, false);
  assert.equal(
    shouldEmitJobPostingSchema({ source_key: 'himalayas' }, { isExpired: false, hoursSinceExpired: 0 }),
    false
  );
  assert.equal(getJobSourceKey({ url_source: 'https://weworkremotely.com/remote-jobs/x' }), 'wwr');
});

test('M10-007: getMadridDayStartUtcSqlDatetime calcula medianoche Madrid en invierno (+01) y verano (+02)', () => {
  assert.equal(getMadridDayStartUtcSqlDatetime('2026-01-15'), '2026-01-14 23:00:00');
  assert.equal(getMadridDayStartUtcSqlDatetime('2026-07-15'), '2026-07-14 22:00:00');
});

test('M10-019: isSameSiteBrowserOrigin rechaza subdominios de produccion cuando el Host es localhost', () => {
  const crossReq = new Request('http://localhost:3000/api/metrics/collect', {
    method: 'POST',
    headers: {
      host: 'localhost:3000',
      origin: 'https://sub.portalempleoit.com',
      'sec-fetch-site': 'same-site',
    },
  });
  assert.equal(isSameSiteBrowserOrigin(crossReq), false);

  const sameReq = new Request('https://portalempleoit.com/api/metrics/collect', {
    method: 'POST',
    headers: {
      host: 'portalempleoit.com',
      origin: 'https://portalempleoit.com',
      'sec-fetch-site': 'same-origin',
    },
  });
  assert.equal(isSameSiteBrowserOrigin(sameReq), true);
});

test('M09-012/015/023/026/032/034/035/036/037 y M10-004/006/008/016/017/018: contratos integrales Lote 2E', () => {
  const middlewareSrc = fs.readFileSync(path.join(REPO_ROOT, 'frontend', 'middleware.ts'), 'utf8');
  assert.ok(!middlewareSrc.includes("connect-src 'self' https: wss:"));

  const actionsSrc = fs.readFileSync(path.join(REPO_ROOT, 'frontend', 'app', 'actions.ts'), 'utf8');
  assert.match(actionsSrc, /subscribeSchema/);
  assert.match(actionsSrc, /reviewReportSchema/);
  assert.match(actionsSrc, /subscriberPreferencesSchema/);
  assert.match(actionsSrc, /salary_min, salary_max, salary_currency/);
  assert.ok(!actionsSrc.includes('safeCompanyEmail'));

  const rgpdLayer = fs.readFileSync(path.join(REPO_ROOT, 'frontend', 'components', 'RgpdFirstLayerNotice.tsx'), 'utf8');
  assert.match(rgpdLayer, /LEGAL_CONFIG\.owner/);
  assert.match(rgpdLayer, /\{purpose\}/);

  const streakRoute = fs.readFileSync(path.join(REPO_ROOT, 'frontend', 'app', 'api', 'streak', 'route.ts'), 'utf8');
  assert.match(streakRoute, /export async function DELETE/);

  const secLegalRoute = fs.readFileSync(path.join(REPO_ROOT, 'frontend', 'app', 'api', 'admin', 'seguridad-legal', 'route.ts'), 'utf8');
  assert.match(secLegalRoute, /requireAdminSession\(\)/);
  assert.match(secLegalRoute, /rr\.explanation/);
  assert.match(secLegalRoute, /private, no-store/);

  const gdprRoute = fs.readFileSync(path.join(REPO_ROOT, 'frontend', 'app', 'api', 'admin', 'gdpr', 'route.ts'), 'utf8');
  assert.match(gdprRoute, /START TRANSACTION/);

  const collectRoute = fs.readFileSync(path.join(REPO_ROOT, 'frontend', 'app', 'api', 'metrics', 'collect', 'route.ts'), 'utf8');
  assert.match(collectRoute, /analytics:job_impressions/);
});
