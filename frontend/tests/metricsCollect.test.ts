import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyDeviceType,
  classifyRouteGroup,
  computeDailyVisitorHash,
  isExcludedMetricsPath,
  isLikelyBotUserAgent,
  isPrefetchRequest,
  isSameSiteBrowserOrigin,
  normalizeMetricsPath,
  normalizeReferrerHost,
  normalizeSearchQuery,
  sanitizeCountryCode,
} from '../lib/metricsCollect';

test('Clasifica rutas y excluye admin, api, estáticos y opengraph-image', () => {
  assert.equal(isExcludedMetricsPath('/admin/oficina'), true);
  assert.equal(isExcludedMetricsPath('/api/metrics/collect'), true);
  assert.equal(isExcludedMetricsPath('/_next/static/chunk.js'), true);
  assert.equal(isExcludedMetricsPath('/job/senior-devops/opengraph-image'), true);
  assert.equal(isExcludedMetricsPath('/salarios'), false);

  assert.deepEqual(classifyRouteGroup('/'), { routeGroup: 'home', entitySlug: null });
  assert.deepEqual(classifyRouteGroup('/job/dev-python-123/?utm_source=x'), {
    routeGroup: 'job',
    entitySlug: 'dev-python-123',
  });
  assert.deepEqual(classifyRouteGroup('/trabajo/madrid/react'), {
    routeGroup: 'pseo_jobs',
    entitySlug: 'trabajo:madrid:react',
  });
  assert.deepEqual(classifyRouteGroup('/en/trabajos/react'), {
    routeGroup: 'pseo_jobs',
    entitySlug: 'trabajos:react',
  });
  assert.deepEqual(classifyRouteGroup('/en/trabajo-madrid'), {
    routeGroup: 'pseo_jobs',
    entitySlug: 'trabajo-madrid',
  });
  assert.deepEqual(classifyRouteGroup('/blog/salarios-it-2026'), {
    routeGroup: 'editorial',
    entitySlug: 'salarios-it-2026',
  });
  assert.deepEqual(classifyRouteGroup('/empresas/vercel'), {
    routeGroup: 'companies',
    entitySlug: 'vercel',
  });
  assert.deepEqual(classifyRouteGroup('/en/ofertas-hoy'), {
    routeGroup: 'pseo_jobs',
    entitySlug: 'ofertas-hoy',
  });
  assert.deepEqual(classifyRouteGroup('/herramientas/cv'), {
    routeGroup: 'resources',
    entitySlug: 'herramientas:cv',
  });
  assert.equal(normalizeMetricsPath('/salarios//python/?foo=bar'), '/salarios/python');
});

test('Filtra bots y clasifica dispositivo y referrer sin PII', () => {
  assert.equal(isLikelyBotUserAgent('Mozilla/5.0 (compatible; AhrefsBot/7.0)'), true);
  assert.equal(isLikelyBotUserAgent('curl/8.5.0'), true);
  assert.equal(
    isLikelyBotUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1'),
    false
  );

  assert.equal(classifyDeviceType('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148'), 'mobile');
  assert.equal(classifyDeviceType('Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X)'), 'tablet');
  assert.equal(classifyDeviceType('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0.0.0'), 'desktop');

  assert.equal(normalizeReferrerHost('https://www.google.es/search?q=empleo+it'), 'google');
  assert.equal(normalizeReferrerHost('https://t.me/portalempleoit'), 'telegram');
  assert.equal(normalizeReferrerHost('https://portalempleoit.com/blog'), 'direct');
  assert.equal(sanitizeCountryCode('es'), 'ES');
  assert.equal(sanitizeCountryCode('invalid'), 'XX');
});

test('Normaliza búsquedas bloqueando emails y URLs, y genera hash diario consistente sin guardar IP', () => {
  assert.equal(normalizeSearchQuery('  React   Senior '), 'react senior');
  assert.equal(normalizeSearchQuery('a'), null);
  assert.equal(normalizeSearchQuery('raul@gmail.com'), null);
  assert.equal(normalizeSearchQuery('https://evil.test/phish'), null);

  const ua = 'Mozilla/5.0 (X11; Linux x86_64)';
  const h1 = computeDailyVisitorHash('1.2.3.4', ua, '2026-12-04');
  const h2 = computeDailyVisitorHash('1.2.3.4', ua, '2026-12-04');
  const hOther = computeDailyVisitorHash('5.6.7.8', ua, '2026-12-04');
  assert.equal(h1.length, 64);
  assert.equal(h1, h2);
  assert.notEqual(h1, hOther);
  assert.equal(h1.includes('1.2.3.4'), false);
});

test('Rechaza prefetches, orígenes externos y bots modernos', () => {
  assert.equal(isLikelyBotUserAgent('meta-externalagent/1.1'), true);
  assert.equal(isLikelyBotUserAgent('axios/1.7.0'), true);
  assert.equal(isPrefetchRequest(new Headers({ purpose: 'prefetch' })), true);
  assert.equal(isPrefetchRequest(new Headers({ 'next-router-prefetch': '1' })), true);
  assert.equal(isPrefetchRequest(new Headers({ 'user-agent': 'Mozilla/5.0' })), false);

  const sameOriginReq = new Request('https://portalempleoit.com/api/metrics/collect', {
    method: 'POST',
    headers: { host: 'portalempleoit.com', origin: 'https://portalempleoit.com', 'sec-fetch-site': 'same-origin' },
  });
  const crossOriginReq = new Request('https://portalempleoit.com/api/metrics/collect', {
    method: 'POST',
    headers: { host: 'portalempleoit.com', origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' },
  });
  assert.equal(isSameSiteBrowserOrigin(sameOriginReq), true);
  assert.equal(isSameSiteBrowserOrigin(crossOriginReq), false);
});
