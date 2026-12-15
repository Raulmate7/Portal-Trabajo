import { NextRequest, NextResponse } from 'next/server';
import pool from '@/lib/db';
import { getNumericId } from '@/lib/slug';
import { readCookieWithLegacyFallback } from '@/lib/cookieNames';
import {
  verifyAdminSessionTokenAsync,
  verifyAdminTrustedDeviceTokenAsync,
} from '@/lib/adminAuth';
import {
  classifyDeviceType,
  classifyRouteGroup,
  computeDailyVisitorHashAsync,
  getMadridDateKey,
  isExcludedMetricsPath,
  isLikelyBotUserAgent,
  isPrefetchRequest,
  isSameSiteBrowserOrigin,
  MetricEventType,
  normalizeMetricsPath,
  normalizeReferrerHost,
  normalizeSearchQuery,
  sanitizeCountryCode,
  sanitizeUtmTag,
} from '@/lib/metricsCollect';
import {
  execLocalRedisCommands,
  getClientIp,
  metricsCollectLimiter,
} from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

const VALID_EVENT_TYPES = new Set<MetricEventType>([
  'pageview',
  'apply_click',
  'cta_click',
  'search',
  'checkout_start',
]);

// Deduplicación temporal en RAM (respaldada por Redis SET NX cuando está activo)
const recentEventsFallback = new Map<string, number>();

async function isDuplicateMetricEvent(
  dedupKey: string,
  ttlSeconds: number
): Promise<boolean> {
  const redisUrl = process.env.REDIS_URL;
  if (redisUrl) {
    try {
      const res = await execLocalRedisCommands(redisUrl, [
        ['SET', `analytics:dedup:${dedupKey}`, '1', 'EX', String(ttlSeconds), 'NX'],
      ]);
      // Redis devuelve "OK" si se creó la clave, null ($-1) si ya existía
      if (res && res[0] === null) return true;
      if (res && res[0] === 'OK') return false;
    } catch {
      // Caer a respaldo en memoria si Redis falla puntualmente
    }
  }
  const now = Date.now();
  const expiresAt = recentEventsFallback.get(dedupKey);
  if (expiresAt && expiresAt > now) {
    return true;
  }
  if (recentEventsFallback.size > 5000) {
    for (const [k, exp] of recentEventsFallback.entries()) {
      if (exp <= now) recentEventsFallback.delete(k);
    }
  }
  recentEventsFallback.set(dedupKey, now + ttlSeconds * 1000);
  return false;
}

export async function POST(request: NextRequest) {
  const ua = request.headers.get('user-agent') || '';
  if (isLikelyBotUserAgent(ua) || isPrefetchRequest(request.headers)) {
    return NextResponse.json({ ok: true, ignored: 'bot_or_prefetch' });
  }
  if (!isSameSiteBrowserOrigin(request)) {
    return NextResponse.json({ ok: false, error: 'invalid_origin' }, { status: 403 });
  }

  const clientIp = getClientIp(request);
  const rateLimit = await metricsCollectLimiter.limitAsync(clientIp);
  if (!rateLimit.success) {
    return NextResponse.json({ ok: false, error: 'rate_limited' }, { status: 429 });
  }

  // Excluir tus propias sesiones de administrador y dispositivos confiables 30d
  const adminSession = readCookieWithLegacyFallback((n) => request.cookies.get(n)?.value, 'admin_session');
  const trustedDevice = readCookieWithLegacyFallback((n) => request.cookies.get(n)?.value, 'admin_trusted_device');
  if (
    (adminSession && (await verifyAdminSessionTokenAsync(adminSession))) ||
    (trustedDevice && (await verifyAdminTrustedDeviceTokenAsync(trustedDevice, ua)))
  ) {
    return NextResponse.json({ ok: true, ignored: 'admin' });
  }

  let body: Record<string, unknown> = {};
  try {
    const rawText = await request.text();
    if (!rawText || rawText.length > 4096) {
      return NextResponse.json({ ok: false, error: 'invalid_payload' }, { status: 400 });
    }
    body = JSON.parse(rawText);
  } catch {
    return NextResponse.json({ ok: false, error: 'invalid_json' }, { status: 400 });
  }

  const eventType = String(body.eventType || 'pageview') as MetricEventType;
  if (!VALID_EVENT_TYPES.has(eventType)) {
    return NextResponse.json({ ok: false, error: 'invalid_event_type' }, { status: 400 });
  }

  const path = normalizeMetricsPath(typeof body.path === 'string' ? body.path : '/');
  if (isExcludedMetricsPath(path)) {
    return NextResponse.json({ ok: true, ignored: 'excluded_path' });
  }

  const classified = classifyRouteGroup(path);
  let entitySlug: string | null = classified.entitySlug;

  if (eventType === 'search') {
    const normalizedQ = normalizeSearchQuery(
      typeof body.query === 'string' ? body.query : typeof body.entitySlug === 'string' ? body.entitySlug : ''
    );
    if (!normalizedQ) {
      return NextResponse.json({ ok: true, ignored: 'empty_search' });
    }
    entitySlug = normalizedQ;
  } else if (typeof body.entitySlug === 'string' && body.entitySlug.trim()) {
    entitySlug = body.entitySlug.trim().slice(0, 180);
  }

  if (eventType === 'apply_click' && !entitySlug) {
    return NextResponse.json({ ok: true, ignored: 'missing_job_id' });
  }
  if (eventType === 'checkout_start' && !entitySlug) {
    return NextResponse.json({ ok: true, ignored: 'missing_plan' });
  }

  const referrerHost = normalizeReferrerHost(
    typeof body.referrer === 'string' ? body.referrer : request.headers.get('referer')
  );
  const utmSource = sanitizeUtmTag(body.utmSource);
  const utmMedium = sanitizeUtmTag(body.utmMedium);
  const deviceType = classifyDeviceType(ua);
  const countryCode = sanitizeCountryCode(request.headers.get('cf-ipcountry'));
  const dateKey = getMadridDateKey();
  const visitorDayHash = await computeDailyVisitorHashAsync(clientIp, ua, dateKey);
  const zeroResults = eventType === 'search' ? Boolean(body.zeroResults) : false;

  // Evitar inflación por F5 repetido, navegación de ida/vuelta en segundos o doble clic
  const dedupTtlSec = eventType === 'pageview' ? 1800 : 60;
  const dedupScope = eventType === 'pageview' ? path : `${path}:${entitySlug || ''}`;
  const isDup = await isDuplicateMetricEvent(`${visitorDayHash}:${eventType}:${dedupScope}`, dedupTtlSec);
  if (isDup) {
    return NextResponse.json({ ok: true, ignored: 'duplicate_window' });
  }

  try {
    await pool.query(
      `INSERT INTO analytics_events_raw (
         event_type, route_group, path, entity_slug, referrer_host,
         utm_source, utm_medium, device_type, country_code,
         visitor_day_hash, search_zero_results
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        eventType,
        classified.routeGroup,
        path,
        entitySlug,
        referrerHost,
        utmSource,
        utmMedium,
        deviceType,
        countryCode,
        visitorDayHash,
        zeroResults,
      ]
    );

    const jobId =
      eventType === 'pageview' && classified.routeGroup === 'job' && entitySlug
        ? getNumericId(entitySlug)
        : null;

    const redisUrl = process.env.REDIS_URL;
    let impressionsQueuedInRedis = false;
    if (redisUrl) {
      const rtKey = `analytics:rt:${dateKey}`;
      const cmds: string[][] = [
        ['HINCRBY', rtKey, eventType, '1'],
        ['EXPIRE', rtKey, '172800'],
      ];
      if (jobId) {
        cmds.push(['HINCRBY', 'analytics:job_impressions', String(jobId), '1']);
      }
      try {
        await execLocalRedisCommands(redisUrl, cmds);
        impressionsQueuedInRedis = Boolean(jobId);
      } catch {
        impressionsQueuedInRedis = false;
      }
    }

    if (jobId && !impressionsQueuedInRedis) {
      await pool
        .query(
          `UPDATE jobs SET impressions_count = COALESCE(impressions_count, 0) + 1 WHERE id = $1`,
          [jobId]
        )
        .catch(() => {});
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('Error recording metric event:', err);
    return NextResponse.json({ ok: false, error: 'db_error' }, { status: 500 });
  }
}
