import { NextRequest, NextResponse } from 'next/server';
import pool from '@/lib/db';
import {
  verifyAdminSessionTokenAsync,
  verifyAdminTrustedDeviceTokenAsync,
} from '@/lib/adminAuth';
import {
  computeDailyVisitorHash,
  getMadridDateKey,
  isLikelyBotUserAgent,
  isPrefetchRequest,
  isSameSiteBrowserOrigin,
} from '@/lib/metricsCollect';
import { getClientIp, metricsCollectLimiter } from '@/lib/rate-limit';
import { readCookieWithLegacyFallback } from '@/lib/cookieNames';

export const dynamic = 'force-dynamic';

const SLUG_RE = /^[a-z0-9-]{2,200}$/;
const recentContentMetrics = new Map<string, number>();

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
    (trustedDevice && (await verifyAdminTrustedDeviceTokenAsync(trustedDevice)))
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

  const visitorHash = computeDailyVisitorHash(clientIp, ua, getMadridDateKey());
  const dedupKey = `${visitorHash}:${eventType}:${slug}`;
  const now = Date.now();
  const prevExp = recentContentMetrics.get(dedupKey);
  if (prevExp && prevExp > now) {
    return NextResponse.json({ ok: true, ignored: 'duplicate_window' });
  }
  if (recentContentMetrics.size > 4000) {
    for (const [k, exp] of recentContentMetrics.entries()) {
      if (exp <= now) recentContentMetrics.delete(k);
    }
  }
  recentContentMetrics.set(dedupKey, now + (eventType === 'view' ? 1800 : 60) * 1000);

  // Sin cookies, sin IPs y sin datos personales (RGPD-by-design)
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
         VALUES ($1, CURDATE(), 1)
         ON DUPLICATE KEY UPDATE internal_views = internal_views + 1`,
        [slug]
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
         VALUES ($1, CURDATE(), 1)
         ON DUPLICATE KEY UPDATE cta_job_clicks = cta_job_clicks + 1`,
        [slug]
      );
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('Error recording blog content metrics:', err);
    return NextResponse.json({ error: 'Internal error' }, { status: 500 });
  }
}
