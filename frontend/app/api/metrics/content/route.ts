import { NextRequest, NextResponse } from 'next/server';
import pool from '@/lib/db';
import {
  verifyAdminSessionTokenAsync,
  verifyAdminTrustedDeviceTokenAsync,
} from '@/lib/adminAuth';
import {
  classifyDeviceType,
  computeDailyVisitorHashAsync,
  getMadridDateKey,
  isLikelyBotUserAgent,
  isPrefetchRequest,
  isSameSiteBrowserOrigin,
  normalizeMetricsPath,
} from '@/lib/metricsCollect';
import { execLocalRedisCommands, getClientIp, metricsCollectLimiter } from '@/lib/rate-limit';
import { readCookieWithLegacyFallback } from '@/lib/cookieNames';

export const dynamic = 'force-dynamic';

const SLUG_RE = /^[a-z0-9-]{2,200}$/;
const recentContentMetrics = new Map<string, number>();

async function isDuplicateContentMetric(dedupKey: string, ttlSeconds: number): Promise<boolean> {
  const redisUrl = process.env.REDIS_URL;
  if (redisUrl) {
    try {
      const res = await execLocalRedisCommands(redisUrl, [
        ['SET', `content_metrics:dedup:${dedupKey}`, '1', 'EX', String(ttlSeconds), 'NX'],
      ]);
      if (res && res[0] === null) return true;
      if (res && res[0] === 'OK') return false;
    } catch {
      // Fallback en memoria si Redis no responde
    }
  }
  const now = Date.now();
  const prevExp = recentContentMetrics.get(dedupKey);
  if (prevExp && prevExp > now) {
    return true;
  }
  if (recentContentMetrics.size > 4000) {
    for (const [k, exp] of recentContentMetrics.entries()) {
      if (exp <= now) recentContentMetrics.delete(k);
    }
  }
  recentContentMetrics.set(dedupKey, now + ttlSeconds * 1000);
  return false;
}

export async function POST(request: NextRequest) {
  const ua = request.headers.get('user-agent') || '';
  if (isLikelyBotUserAgent(ua) || isPrefetchRequest(request.headers)) {
    return NextResponse.json({ ok: true, ignored: 'bot_or_prefetch' });
  }
  if (!isSameSiteBrowserOrigin(request)) {
    return NextResponse.json({ error: 'Invalid origin' }, { status: 403 });
  }

  const clientIp = getClientIp(request);
  const rateLimit = await metricsCollectLimiter.limitAsync(clientIp);
  if (!rateLimit.success) {
    return NextResponse.json({ error: 'Rate limited' }, { status: 429 });
  }

  const adminSession = readCookieWithLegacyFallback((n) => request.cookies.get(n)?.value, 'admin_session');
  const trustedDevice = readCookieWithLegacyFallback((n) => request.cookies.get(n)?.value, 'admin_trusted_device');
  if (
    (adminSession && (await verifyAdminSessionTokenAsync(adminSession))) ||
    (trustedDevice && (await verifyAdminTrustedDeviceTokenAsync(trustedDevice, ua)))
  ) {
    return NextResponse.json({ ok: true, ignored: 'admin' });
  }

  let body: { slug?: unknown; event?: unknown } = {};
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const slug = typeof body.slug === 'string' ? body.slug.trim().toLowerCase() : '';
  const eventType = body.event === 'cta_click' ? 'cta_click' : body.event === 'view' ? 'view' : null;

  if (!SLUG_RE.test(slug) || !eventType) {
    return NextResponse.json({ error: 'Invalid parameters' }, { status: 400 });
  }

  const madridDateKey = getMadridDateKey();
  const visitorHash = await computeDailyVisitorHashAsync(clientIp, ua, madridDateKey);
  const dedupKey = `${visitorHash}:${eventType}:${slug}`;
  const isDup = await isDuplicateContentMetric(dedupKey, eventType === 'view' ? 1800 : 60);
  if (isDup) {
    return NextResponse.json({ ok: true, ignored: 'duplicate_window' });
  }

  // Sin cookies, sin IPs y sin datos personales (RGPD-by-design, ADM-016 fecha Madrid explícita)
  try {
    if (eventType === 'view') {
      const upd = await pool.query(
        `UPDATE blog_posts SET views_count = views_count + 1 WHERE slug = $1`,
        [slug]
      );
      if (!upd.rowCount || upd.rowCount < 1) {
        return NextResponse.json({ error: 'Post not found' }, { status: 404 });
      }
      await pool.query(
        `INSERT INTO blog_post_metrics_daily (slug, metric_date, internal_views)
         VALUES ($1, $2, 1)
         ON DUPLICATE KEY UPDATE internal_views = internal_views + 1`,
        [slug, madridDateKey]
      );
    } else {
      const upd = await pool.query(
        `UPDATE blog_posts SET cta_clicks_count = cta_clicks_count + 1 WHERE slug = $1`,
        [slug]
      );
      if (!upd.rowCount || upd.rowCount < 1) {
        return NextResponse.json({ error: 'Post not found' }, { status: 404 });
      }
      await pool.query(
        `INSERT INTO blog_post_metrics_daily (slug, metric_date, cta_job_clicks)
         VALUES ($1, $2, 1)
         ON DUPLICATE KEY UPDATE cta_job_clicks = cta_job_clicks + 1`,
        [slug, madridDateKey]
      );
      const refHeader = request.headers.get('referer');
      let articlePath = `/blog/${slug}`;
      if (refHeader) {
        try {
          articlePath = normalizeMetricsPath(new URL(refHeader).pathname);
        } catch {}
      }
      const countryCode = (request.headers.get('cf-ipcountry') || '').trim().slice(0, 8).toUpperCase();
      await pool
        .query(
          `INSERT INTO analytics_events_raw (
             event_type, route_group, path, entity_slug, referrer_host,
             utm_source, utm_medium, device_type, country_code,
             visitor_day_hash, search_zero_results
           ) VALUES ('cta_click', 'editorial', $1, $2, '', '', '', $3, $4, $5, FALSE)`,
          [articlePath, slug.slice(0, 160), classifyDeviceType(ua), countryCode, visitorHash]
        )
        .catch(() => {});
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('Error en POST /api/metrics/content:', err);
    return NextResponse.json({ error: 'Database error' }, { status: 500 });
  }
}
