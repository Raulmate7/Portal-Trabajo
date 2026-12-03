import { NextRequest, NextResponse } from 'next/server';
import pool from '@/lib/db';
import {
  verifyAdminSessionTokenAsync,
  verifyAdminTrustedDeviceTokenAsync,
} from '@/lib/adminAuth';
import {
  classifyDeviceType,
  classifyRouteGroup,
  computeDailyVisitorHash,
  getMadridDateKey,
  isExcludedMetricsPath,
  isLikelyBotUserAgent,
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

export async function POST(request: NextRequest) {
  const ua = request.headers.get('user-agent') || '';
  if (isLikelyBotUserAgent(ua)) {
    return NextResponse.json({ ok: true, ignored: 'bot' });
  }

  const clientIp = getClientIp(request);
  const rateLimit = await metricsCollectLimiter.limitAsync(clientIp);
  if (!rateLimit.success) {
    return NextResponse.json({ ok: false, error: 'rate_limited' }, { status: 429 });
  }

  // Excluir tus propias sesiones de administrador y dispositivos confiables 30d
  const adminSession = request.cookies.get('admin_session')?.value;
  const trustedDevice = request.cookies.get('admin_trusted_device')?.value;
  if (
    (adminSession && (await verifyAdminSessionTokenAsync(adminSession))) ||
    (trustedDevice && (await verifyAdminTrustedDeviceTokenAsync(trustedDevice)))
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

  const referrerHost = normalizeReferrerHost(
    typeof body.referrer === 'string' ? body.referrer : request.headers.get('referer')
  );
  const utmSource = sanitizeUtmTag(body.utmSource);
  const utmMedium = sanitizeUtmTag(body.utmMedium);
  const deviceType = classifyDeviceType(ua);
  const countryCode = sanitizeCountryCode(request.headers.get('cf-ipcountry'));
  const dateKey = getMadridDateKey();
  const visitorDayHash = computeDailyVisitorHash(clientIp, ua, dateKey);
  const zeroResults = eventType === 'search' ? Boolean(body.zeroResults) : false;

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

    const redisUrl = process.env.REDIS_URL;
    if (redisUrl) {
      const rtKey = `analytics:rt:${dateKey}`;
      await execLocalRedisCommands(redisUrl, [
        ['HINCRBY', rtKey, eventType, '1'],
        ['EXPIRE', rtKey, '172800'],
      ]).catch(() => {});
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('Error recording metric event:', err);
    return NextResponse.json({ ok: false, error: 'db_error' }, { status: 500 });
  }
}
