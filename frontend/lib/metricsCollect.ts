import crypto from 'crypto';

import { execLocalRedisCommands } from './rate-limit';

export type MetricEventType =
  | 'pageview'
  | 'apply_click'
  | 'cta_click'
  | 'search'
  | 'checkout_start'
  | 'ad_impression';

export const METRICS_ROUTE_GROUPS = [
  'all',
  'home',
  'job',
  'companies',
  'pseo_jobs',
  'editorial',
  'salaries',
  'glossary',
  'resources',
  'monetization',
  'other',
] as const;

export type MetricDeviceType = 'mobile' | 'tablet' | 'desktop' | 'unknown';

const EXCLUDED_PREFIXES = ['/admin', '/api/', '/_next/', '/redirect/'];
const EXCLUDED_EXACT = new Set([
  '/robots.txt',
  '/sitemap.xml',
  '/manifest.webmanifest',
  '/feed.xml',
  '/favicon.ico',
]);
const STATIC_EXT_RE = /\.(?:css|js|mjs|map|png|jpe?g|webp|gif|svg|ico|woff2?|ttf|eot|xml|txt|json|pdf)$/i;
const BOT_UA_RE =
  /bot|crawl|spider|slurp|bingpreview|headless|playwright|puppeteer|selenium|webdriver|phantomjs|curl|wget|python-requests|python-urllib|python\/|httpx|aiohttp|go-http-client|node-fetch|undici|axios|got\/|okhttp|java\/|libwww-perl|scrapy|lighthouse|pagespeed|semrush|ahrefs|mj12bot|dotbot|yandex|baiduspider|facebookexternalhit|facebook|meta-externalagent|twitterbot|discordbot|telegrambot|slackbot|whatsapp|applebot|amazonbot|gptbot|claudebot|oai-searchbot|perplexity|bytespider|petalbot|redditbot|linkedinbot|pinterest|uptimerobot|pingdom|statuscake|hetrix|datadog|newrelic|postman|insomnia/i;

const MONETIZATION_PATHS = new Set([
  '/publicar-oferta',
  '/precios',
  '/informe-mercado-it',
  '/talento-premium',
  '/publicidad',
  '/afiliados-empresa',
]);

// Sal aleatoria en RAM rotada por día (nunca se persiste en BD ni en disco)
const dailyEphemeralSalts = new Map<string, string>();

export function getMadridDateKey(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Madrid',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

const DAILY_SALT_CACHE_MAX = 5;

export function getMadridDayStartUtcSqlDatetime(dateKey: string = getMadridDateKey()): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!m) return `${getMadridDateKey()} 00:00:00`;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  // Aproximar medianoche UTC de ese día y medir el desfase real de Europe/Madrid (+01:00 o +02:00)
  const probeUtc = Date.UTC(year, month - 1, day, 1, 0, 0);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Europe/Madrid',
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
  }).formatToParts(new Date(probeUtc));
  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  const madridHourAt01Utc = Number(map.hour ?? '2');
  const offsetHours = madridHourAt01Utc - 1;
  const midnightUtcMs = Date.UTC(year, month - 1, day, 0, 0, 0) - offsetHours * 3600 * 1000;
  return new Date(midnightUtcMs).toISOString().slice(0, 19).replace('T', ' ');
}

let missingSaltWarned = false;

export function computeDailyVisitorHash(
  ip: string,
  userAgent: string,
  dateKey: string = getMadridDateKey()
): string {
  let salt = dailyEphemeralSalts.get(dateKey);
  if (!salt) {
    if (dailyEphemeralSalts.size >= DAILY_SALT_CACHE_MAX) dailyEphemeralSalts.clear();
    const stableSeed = (process.env.IP_HASH_SECRET || process.env.ADMIN_SESSION_SECRET || '').trim();
    if (!stableSeed && process.env.NODE_ENV === 'production' && !missingSaltWarned) {
      missingSaltWarned = true;
      console.error('CRITICAL: IP_HASH_SECRET/ADMIN_SESSION_SECRET no configurado en producción para visitor_day_hash.');
    }
    salt = stableSeed
      ? crypto.createHmac('sha256', stableSeed).update(`daily_visitor:${dateKey}`).digest('hex')
      : crypto.randomBytes(16).toString('hex');
    dailyEphemeralSalts.set(dateKey, salt);
  }
  return crypto
    .createHash('sha256')
    .update(`${ip}|${userAgent.slice(0, 200)}|${salt}`)
    .digest('hex');
}

export async function computeDailyVisitorHashAsync(
  ip: string,
  userAgent: string,
  dateKey: string = getMadridDateKey()
): Promise<string> {
  const stableSeed = (process.env.IP_HASH_SECRET || process.env.ADMIN_SESSION_SECRET || '').trim();
  if (stableSeed) {
    return computeDailyVisitorHash(ip, userAgent, dateKey);
  }
  let salt = dailyEphemeralSalts.get(dateKey);
  const redisUrl = process.env.REDIS_URL;
  if (!salt && redisUrl) {
    const redisSaltKey = `analytics:daily_salt:${dateKey}`;
    const candidateSalt = crypto.randomBytes(16).toString('hex');
    try {
      await execLocalRedisCommands(redisUrl, [['SET', redisSaltKey, candidateSalt, 'EX', '90000', 'NX']]);
      const [shared] = await execLocalRedisCommands(redisUrl, [['GET', redisSaltKey]]);
      if (typeof shared === 'string' && shared.length >= 16) {
        salt = shared;
        if (dailyEphemeralSalts.size >= DAILY_SALT_CACHE_MAX) dailyEphemeralSalts.clear();
        dailyEphemeralSalts.set(dateKey, salt);
      }
    } catch {}
  }
  if (!salt) {
    return computeDailyVisitorHash(ip, userAgent, dateKey);
  }
  return crypto
    .createHash('sha256')
    .update(`${ip}|${userAgent.slice(0, 200)}|${salt}`)
    .digest('hex');
}

export function normalizeMetricsPath(rawPath: string | null | undefined): string {
  if (!rawPath || typeof rawPath !== 'string') return '/';
  const withoutQuery = rawPath.split('?')[0].split('#')[0].trim();
  if (!withoutQuery.startsWith('/')) return '/';
  const collapsed = withoutQuery.replace(/\/{2,}/g, '/');
  if (collapsed.length > 1 && collapsed.endsWith('/')) {
    return collapsed.slice(0, 255).replace(/\/+$/, '') || '/';
  }
  return collapsed.slice(0, 255) || '/';
}

export function isExcludedMetricsPath(rawPath: string | null | undefined): boolean {
  const path = normalizeMetricsPath(rawPath).toLowerCase();
  if (EXCLUDED_EXACT.has(path)) return true;
  if (EXCLUDED_PREFIXES.some((p) => path.startsWith(p))) return true;
  if (path.endsWith('/opengraph-image') || path.endsWith('/twitter-image')) return true;
  if (path.startsWith('/sitemaps/')) return true;
  if (STATIC_EXT_RE.test(path)) return true;
  return false;
}

const MAX_FALLBACK_ENTRIES = 10_000;
let lastFallbackWarnAt = 0;

export async function isDuplicateEphemeralKey(
  prefix: string,
  dedupKey: string,
  ttlSeconds: number,
  fallbackMap: Map<string, number>
): Promise<boolean> {
  const redisUrl = process.env.REDIS_URL;
  if (redisUrl) {
    try {
      const res = await execLocalRedisCommands(redisUrl, [
        ['SET', `${prefix}:${dedupKey}`, '1', 'EX', String(ttlSeconds), 'NX'],
      ]);
      if (res && res[0] === null) return true;
      if (res && res[0] === 'OK') return false;
    } catch {
      // Fallback en memoria si Redis falla puntualmente
    }
  }
  const now = Date.now();
  if (now - lastFallbackWarnAt > 60_000) {
    lastFallbackWarnAt = now;
    console.warn(`[metricsCollect] Fallback RAM activo para dedup (${prefix}) sin Redis.`);
  }
  const prevExp = fallbackMap.get(dedupKey);
  if (prevExp && prevExp > now) {
    return true;
  }
  if (fallbackMap.size >= 4000) {
    for (const [k, exp] of fallbackMap.entries()) {
      if (exp <= now) fallbackMap.delete(k);
    }
  }
  // R3-M10-018: Cota dura FIFO para evitar OOM kill si Redis cae durante pico de tráfico
  while (fallbackMap.size >= MAX_FALLBACK_ENTRIES) {
    const oldestKey = fallbackMap.keys().next().value;
    if (oldestKey === undefined) break;
    fallbackMap.delete(oldestKey);
  }
  fallbackMap.set(dedupKey, now + ttlSeconds * 1000);
  return false;
}

export function classifyRouteGroup(rawPath: string): {
  routeGroup: string;
  entitySlug: string | null;
} {
  const rawNormalized = normalizeMetricsPath(rawPath).toLowerCase();
  if (rawNormalized === '/' || rawNormalized === '/en' || rawNormalized === '/ca' || rawNormalized === '/eu') {
    return { routeGroup: 'home', entitySlug: null };
  }

  const path = rawNormalized.replace(/^\/(en|ca|eu)(?=\/|$)/, '') || '/';

  if (path === '/') {
    return { routeGroup: 'home', entitySlug: null };
  }
  if (path.startsWith('/job/') || path.startsWith('/ofertas/')) {
    const slug = path.split('/').filter(Boolean).pop() || null;
    return { routeGroup: 'job', entitySlug: slug ? slug.slice(0, 180) : null };
  }
  if (path.startsWith('/blog/') || path.startsWith('/noticias/')) {
    const slug = path.split('/').filter(Boolean).pop() || null;
    return { routeGroup: 'editorial', entitySlug: slug ? slug.slice(0, 180) : null };
  }
  if (path === '/blog' || path === '/noticias' || path === '/tendencias') {
    return { routeGroup: 'editorial', entitySlug: path.slice(1) };
  }
  if (path === '/empresas' || path.startsWith('/empresas/')) {
    const slug = path.split('/').filter(Boolean).slice(1).join(':') || 'index';
    return { routeGroup: 'companies', entitySlug: slug.slice(0, 180) };
  }
  if (
    path.startsWith('/trabajo/') ||
    path.startsWith('/trabajo-') ||
    path.startsWith('/trabajos/') ||
    path.startsWith('/empleo-tech/') ||
    path.startsWith('/empresas-remotas') ||
    path.startsWith('/empleadores') ||
    path.startsWith('/primer-empleo-it') ||
    path.startsWith('/practicas-informatica') ||
    path.startsWith('/ciudades') ||
    path === '/ofertas-hoy' ||
    path === '/mejores-ofertas-semana' ||
    path === '/empleo-del-dia'
  ) {
    const slug = path.slice(1).replace(/\//g, ':').slice(0, 180) || null;
    return { routeGroup: 'pseo_jobs', entitySlug: slug };
  }
  if (path === '/salarios' || path.startsWith('/salarios/')) {
    const slug = path.split('/').filter(Boolean).slice(1).join(':') || 'index';
    return { routeGroup: 'salaries', entitySlug: slug.slice(0, 180) };
  }
  if (path === '/glosario' || path.startsWith('/glosario/')) {
    const slug = path.split('/').filter(Boolean).slice(1).join(':') || 'index';
    return { routeGroup: 'glossary', entitySlug: slug.slice(0, 180) };
  }
  if (
    path.startsWith('/comparar') ||
    path.startsWith('/convertirse') ||
    path.startsWith('/entrevistas') ||
    path.startsWith('/certificaciones') ||
    path.startsWith('/test-nivel') ||
    path.startsWith('/herramientas') ||
    path.startsWith('/recursos') ||
    path.startsWith('/eventos-it')
  ) {
    const slug = path.slice(1).replace(/\//g, ':').slice(0, 180) || null;
    return { routeGroup: 'resources', entitySlug: slug };
  }
  if (MONETIZATION_PATHS.has(path)) {
    return { routeGroup: 'monetization', entitySlug: path.slice(1) };
  }
  return { routeGroup: 'other', entitySlug: null };
}

export function isPrefetchRequest(headers: { get(name: string): string | null | undefined }): boolean {
  const purpose = (headers.get('purpose') || headers.get('sec-purpose') || '').toLowerCase();
  if (purpose.includes('prefetch') || purpose.includes('preview') || purpose.includes('prerender')) {
    return true;
  }
  if (headers.get('x-middleware-prefetch') === '1' || headers.get('next-router-prefetch') === '1') {
    return true;
  }
  return false;
}

export function isSameSiteBrowserOrigin(request: Request): boolean {
  const secFetchSite = (request.headers.get('sec-fetch-site') || '').toLowerCase();
  if (secFetchSite && secFetchSite !== 'same-origin' && secFetchSite !== 'same-site' && secFetchSite !== 'none') {
    return false;
  }
  const origin = request.headers.get('origin');
  if (origin) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      // R3-M10-010: Priorizar Host (sobrescrito por Nginx) sobre X-Forwarded-Host para evitar spoofing
      const hostHeader = request.headers.get('host')?.split(',')[0]?.trim().toLowerCase();
      const forwardedHost = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim().toLowerCase();
      const reqHost = (hostHeader || forwardedHost || new URL(request.url).host).toLowerCase();
      const reqIsProdDomain = reqHost === 'portalempleoit.com' || reqHost.endsWith('.portalempleoit.com');
      const originIsProdDomain = originHost === 'portalempleoit.com' || originHost.endsWith('.portalempleoit.com');
      if (originHost !== reqHost && !(reqIsProdDomain && originIsProdDomain)) {
        return false;
      }
    } catch {
      return false;
    }
  }
  return true;
}

export function isLikelyBotUserAgent(ua: string | null | undefined): boolean {
  if (!ua || typeof ua !== 'string' || ua.trim().length < 10) return true;
  return BOT_UA_RE.test(ua);
}

export function classifyDeviceType(ua: string | null | undefined): MetricDeviceType {
  if (!ua) return 'unknown';
  const lower = ua.toLowerCase();
  if (/ipad|tablet|playbook|silk/.test(lower) || (/android/.test(lower) && !/mobile/.test(lower))) {
    return 'tablet';
  }
  if (/mobi|iphone|ipod|windows phone/.test(lower)) {
    return 'mobile';
  }
  if (/windows|macintosh|linux|x11|cros/.test(lower)) {
    return 'desktop';
  }
  return 'unknown';
}

export function normalizeReferrerHost(rawReferrer: string | null | undefined): string {
  if (!rawReferrer || typeof rawReferrer !== 'string') return 'direct';
  try {
    const host = new URL(rawReferrer).hostname.toLowerCase().replace(/^www\./, '');
    if (!host || host === 'portalempleoit.com' || host.endsWith('.portalempleoit.com')) {
      return 'direct';
    }
    if (host === 'google.com' || host.startsWith('google.') || host.endsWith('.google.com')) {
      return 'google';
    }
    if (host.includes('bing.com')) return 'bing';
    if (host === 't.co' || host === 'x.com' || host.endsWith('twitter.com')) return 'x';
    if (host.includes('linkedin.com') || host === 'lnkd.in') return 'linkedin';
    if (host === 't.me' || host.includes('telegram.')) return 'telegram';
    return host.slice(0, 120);
  } catch {
    return 'direct';
  }
}

export function normalizeSearchQuery(rawQuery: string | null | undefined): string | null {
  if (!rawQuery || typeof rawQuery !== 'string') return null;
  const cleaned = rawQuery
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160);
  if (cleaned.length < 2) return null;
  // Evitar registrar emails o URLs accidentales pegadas en la caja de búsqueda
  if (cleaned.includes('@') || /^https?:\/\//i.test(cleaned)) return null;
  return cleaned;
}

export function sanitizeUtmTag(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '')
    .slice(0, 80);
}

export function sanitizeCountryCode(raw: string | null | undefined): string {
  if (!raw || typeof raw !== 'string') return 'XX';
  const upper = raw.trim().toUpperCase();
  return /^[A-Z]{2}$/.test(upper) ? upper : 'XX';
}
