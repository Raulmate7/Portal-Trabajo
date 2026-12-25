import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import pool from '@/lib/db';
import { verifyAdminSessionTokenAsync } from '@/lib/adminAuth';
import { escapeCsvCell } from '@/lib/paymentsLedger';
import { getMadridDateKey, getMadridDayStartUtcSqlDatetime, METRICS_ROUTE_GROUPS } from '@/lib/metricsCollect';
import { CHECKOUT_PRODUCT_LINES } from '@/lib/paymentsLedgerPure';
import { adminActionLimiter, execLocalRedisCommands, getClientIp } from '@/lib/rate-limit';
import { readCookieWithLegacyFallback } from '@/lib/cookieNames';

export const dynamic = 'force-dynamic';

const RANGE_DAYS: Record<string, number> = {
  today: 0,
  '7d': 7,
  '14d': 14,
  '30d': 30,
  '90d': 90,
};

const VALID_GROUPS = new Set<string>(METRICS_ROUTE_GROUPS);
const CHECKOUT_PRODUCT_LINES_SQL = CHECKOUT_PRODUCT_LINES.map((p) => `'${p}'`).join(', ');

export async function GET(req: NextRequest) {
  try {
    const ipLimit = await adminActionLimiter.limitKeyAsync(`admin_metricas:${getClientIp(req)}`);
    if (!ipLimit.success) {
      return NextResponse.json({ error: 'Demasiadas peticiones' }, { status: 429 });
    }

    const cookieStore = await cookies();
    const sessionToken = readCookieWithLegacyFallback((n) => cookieStore.get(n)?.value, 'admin_session');
    if (!(await verifyAdminSessionTokenAsync(sessionToken))) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    const sp = req.nextUrl.searchParams;
    const rangeKey = (sp.get('range') || '14d') in RANGE_DAYS ? (sp.get('range') || '14d') : '14d';
    const days = RANGE_DAYS[rangeKey];
    const routeGroup = VALID_GROUPS.has(sp.get('routeGroup') || '') ? (sp.get('routeGroup') || 'all') : 'all';
    const exportType = sp.get('export') || '';
    const forceFresh = sp.get('fresh') === '1';
    const madridToday = getMadridDateKey();
    const madridTodayStartUtc = getMadridDayStartUtcSqlDatetime(madridToday);

    const dateStartSql = days === 0 ? 'DATE($1)' : 'DATE_SUB($1, INTERVAL $2 DAY)';
    const dateStartParams: (string | number)[] = days === 0 ? [madridToday] : [madridToday, days];
    const utcDateStartSql = days === 0 ? '$1' : 'DATE_SUB($1, INTERVAL $2 DAY)';
    const utcDateStartParams: (string | number)[] = days === 0 ? [madridTodayStartUtc] : [madridTodayStartUtc, days];

    const client = await pool.connect();
    try {
      // Exportaciones CSV seguras respetando rango y sección activos (ADM-010 / ADM-031 / M10-012 / R3-M10-007)
      if (exportType === 'csv_ledger') {
        const ledgerRes = await client.query(
          `SELECT id, occurred_at, provider, product_line, status, currency,
                  amount_gross_cents, fee_cents, amount_net_cents, provider_event_id,
                  JSON_UNQUOTE(JSON_EXTRACT(metadata_json, '$.note')) AS note
           FROM payments_ledger
           WHERE occurred_at >= ${utcDateStartSql}
           ORDER BY occurred_at DESC
           LIMIT 2000`,
          utcDateStartParams
        );
        const rows = ledgerRes.rows || [];
        const isTruncated = rows.length >= 2000;
        const header = [
          'id',
          'fecha',
          'proveedor',
          'producto',
          'estado',
          'moneda',
          'bruto_eur',
          'comision_eur',
          'neto_eur',
          'referencia_evento',
          'nota',
        ].join(',');
        const lines = rows.map((r: any) =>
          [
            escapeCsvCell(r.id),
            escapeCsvCell(r.occurred_at ? new Date(r.occurred_at).toISOString() : ''),
            escapeCsvCell(r.provider),
            escapeCsvCell(r.product_line),
            escapeCsvCell(r.status),
            escapeCsvCell(r.currency),
            escapeCsvCell((Number(r.amount_gross_cents || 0) / 100).toFixed(2)),
            escapeCsvCell((Number(r.fee_cents || 0) / 100).toFixed(2)),
            escapeCsvCell((Number(r.amount_net_cents || 0) / 100).toFixed(2)),
            escapeCsvCell(r.provider_event_id),
            escapeCsvCell(r.note ? String(r.note).slice(0, 300) : ''),
          ].join(',')
        );
        return new NextResponse([header, ...lines].join('\n'), {
          status: 200,
          headers: {
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': `attachment; filename="portalempleoit_pagos_${rangeKey}.csv"`,
            'Cache-Control': 'no-store',
            ...(isTruncated ? { 'X-Export-Truncated': 'true' } : {}),
          },
        });
      }

      if (exportType === 'csv_pages') {
        const csvHistParams =
          routeGroup === 'all' ? [madridToday, days] : [madridToday, days, routeGroup];
        const csvTodayParams = routeGroup === 'all' ? [madridTodayStartUtc] : [madridTodayStartUtc, routeGroup];
        const [histCsvRes, todayCsvRes] = await Promise.all([
          days === 0
            ? Promise.resolve({ rows: [] as any[] })
            : client.query(
                `SELECT route_group, path, SUM(views) AS views, SUM(unique_visitors) AS uniques, SUM(apply_clicks) AS apply_clicks
                 FROM analytics_daily_pages
                 WHERE metric_date >= DATE_SUB($1, INTERVAL $2 DAY)
                   AND metric_date < $1
                   ${routeGroup === 'all' ? '' : ' AND route_group = $3'}
                 GROUP BY route_group, path
                 ORDER BY views DESC
                 LIMIT 1000`,
                csvHistParams
              ),
          client.query(
            `SELECT route_group, path,
                    SUM(CASE WHEN event_type = 'pageview' THEN 1 ELSE 0 END) AS views,
                    COUNT(DISTINCT CASE WHEN event_type = 'pageview' THEN visitor_day_hash END) AS uniques,
                    SUM(CASE WHEN event_type = 'apply_click' THEN 1 ELSE 0 END) AS apply_clicks
             FROM analytics_events_raw
             WHERE created_at >= $1
               ${routeGroup === 'all' ? '' : ' AND route_group = $2'}
             GROUP BY route_group, path
             ORDER BY views DESC
             LIMIT 1000`,
            csvTodayParams
          ),
        ]);

        const mergedPages = new Map<
          string,
          { routeGroup: string; path: string; views: number; uniques: number; applyClicks: number }
        >();
        for (const r of [...(histCsvRes.rows || []), ...(todayCsvRes.rows || [])]) {
          const p = String(r.path || '');
          const prev = mergedPages.get(p) || {
            routeGroup: String(r.route_group || 'other'),
            path: p,
            views: 0,
            uniques: 0,
            applyClicks: 0,
          };
          prev.views += Number(r.views || 0);
          prev.uniques += Number(r.uniques || 0);
          prev.applyClicks += Number(r.apply_clicks || 0);
          mergedPages.set(p, prev);
        }

        const header = 'seccion,ruta,vistas,unicos_diarios,clics_aplicar';
        const lines = Array.from(mergedPages.values())
          .sort((a, b) => b.views - a.views)
          .slice(0, 1000)
          .map((r) =>
            [
              escapeCsvCell(r.routeGroup),
              escapeCsvCell(r.path),
              escapeCsvCell(r.views),
              escapeCsvCell(r.uniques),
              escapeCsvCell(r.applyClicks),
            ].join(',')
          );
        return new NextResponse([header, ...lines].join('\n'), {
          status: 200,
          headers: {
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': `attachment; filename="portalempleoit_paginas_${rangeKey}_${routeGroup}.csv"`,
            'Cache-Control': 'no-store',
          },
        });
      }

      // Caché compartida en Redis (30s) para evitar picos de 19 consultas simultáneas (ADM-011)
      const cacheKey = `admin:metricas:v2:${madridToday}:${rangeKey}:${routeGroup}`;
      const redisUrl = process.env.REDIS_URL;
      if (redisUrl && !forceFresh) {
        try {
          const [cachedRaw] = await execLocalRedisCommands(redisUrl, [['GET', cacheKey]]);
          if (typeof cachedRaw === 'string' && cachedRaw) {
            return new NextResponse(cachedRaw, {
              status: 200,
              headers: {
                'Content-Type': 'application/json',
                'Cache-Control': 'private, no-store',
                'X-Metrics-Cache': 'HIT',
              },
            });
          }
        } catch {}
      }

      const lookbackDays = days === 0 ? 0 : days;
      const histGroupClause = routeGroup === 'all' ? '' : ' AND route_group = $3';
      const histGroupParams =
        routeGroup === 'all' ? [madridToday, lookbackDays] : [madridToday, lookbackDays, routeGroup];
      const todayGroupClause = routeGroup === 'all' ? '' : ' AND route_group = $2';
      const todayGroupParams = routeGroup === 'all' ? [madridTodayStartUtc] : [madridTodayStartUtc, routeGroup];
      const prevTodayGroupClause = routeGroup === 'all' ? '' : ' AND route_group = $2';
      const prevTodayGroupParams = routeGroup === 'all' ? [madridToday] : [madridToday, routeGroup];
      const prevHistGroupClause = routeGroup === 'all' ? '' : ' AND route_group = $4';
      const prevHistGroupParams =
        routeGroup === 'all'
          ? [madridToday, lookbackDays * 2, lookbackDays]
          : [madridToday, lookbackDays * 2, lookbackDays, routeGroup];

      const [
        histSeriesRes,
        todaySeriesRes,
        histPagesRes,
        todayPagesRes,
        prevViewsRes,
        histSourcesRes,
        todaySourcesRes,
        histDevicesRes,
        todayDevicesRes,
        histSearchesRes,
        todaySearchesRes,
        funnelTodayRes,
        funnelHistRes,
        checkoutRangeRes,
        ledgerSummaryRes,
        ledgerByProductRes,
        ledgerRowsRes,
        gscPostsRes,
        catalogStatsRes,
      ] = await Promise.all([
        days === 0
          ? Promise.resolve({ rows: [] })
          : client.query(
              `SELECT DATE_FORMAT(metric_date, '%Y-%m-%d') AS d,
                      COALESCE(SUM(views), 0) AS views,
                      COALESCE(SUM(unique_visitors), 0) AS uniques,
                      COALESCE(SUM(apply_clicks), 0) AS apply_clicks
               FROM analytics_daily_pages
               WHERE metric_date >= DATE_SUB($1, INTERVAL $2 DAY)
                 AND metric_date < $1
                 ${histGroupClause}
               GROUP BY metric_date
               ORDER BY metric_date ASC`,
              histGroupParams
            ),
        client.query(
          `SELECT $2 AS d,
                  SUM(CASE WHEN event_type = 'pageview' THEN 1 ELSE 0 END) AS views,
                  COUNT(DISTINCT CASE WHEN event_type = 'pageview' THEN visitor_day_hash END) AS uniques,
                  SUM(CASE WHEN event_type = 'apply_click' THEN 1 ELSE 0 END) AS apply_clicks
           FROM analytics_events_raw
           WHERE created_at >= $1
             ${routeGroup === 'all' ? '' : ' AND route_group = $3'}`,
          routeGroup === 'all' ? [madridTodayStartUtc, madridToday] : [madridTodayStartUtc, madridToday, routeGroup]
        ),
        days === 0
          ? Promise.resolve({ rows: [] })
          : client.query(
              `SELECT path, MAX(route_group) AS route_group,
                      COALESCE(SUM(views), 0) AS views,
                      COALESCE(SUM(unique_visitors), 0) AS uniques,
                      COALESCE(SUM(apply_clicks), 0) AS apply_clicks
               FROM analytics_daily_pages
               WHERE metric_date >= DATE_SUB($1, INTERVAL $2 DAY)
                 AND metric_date < $1
                 ${histGroupClause}
               GROUP BY path
               ORDER BY views DESC
               LIMIT 40`,
              histGroupParams
            ),
        client.query(
          `SELECT path, MAX(route_group) AS route_group,
                  SUM(CASE WHEN event_type = 'pageview' THEN 1 ELSE 0 END) AS views,
                  COUNT(DISTINCT CASE WHEN event_type = 'pageview' THEN visitor_day_hash END) AS uniques,
                  SUM(CASE WHEN event_type = 'apply_click' THEN 1 ELSE 0 END) AS apply_clicks
           FROM analytics_events_raw
           WHERE created_at >= $1
             ${todayGroupClause}
           GROUP BY path
           ORDER BY views DESC
           LIMIT 40`,
          todayGroupParams
        ),
        days === 0
          ? client.query(
              `SELECT COALESCE(SUM(views), 0) AS views
               FROM analytics_daily_pages
               WHERE metric_date = DATE_SUB($1, INTERVAL 1 DAY)
                 ${prevTodayGroupClause}`,
              prevTodayGroupParams
            )
          : client.query(
              `SELECT COALESCE(SUM(views), 0) AS views
               FROM analytics_daily_pages
               WHERE metric_date >= DATE_SUB($1, INTERVAL $2 DAY)
                 AND metric_date < DATE_SUB($1, INTERVAL $3 DAY)
                 ${prevHistGroupClause}`,
              prevHistGroupParams
            ),
        days === 0
          ? Promise.resolve({ rows: [] })
          : client.query(
              `SELECT source, COALESCE(SUM(views), 0) AS views, COALESCE(SUM(unique_visitors), 0) AS uniques
               FROM analytics_daily_sources
               WHERE metric_date >= DATE_SUB($1, INTERVAL $2 DAY)
                 AND metric_date < $1
               GROUP BY source
               ORDER BY views DESC
               LIMIT 12`,
              [madridToday, lookbackDays]
            ),
        client.query(
          `SELECT CASE WHEN utm_source != '' THEN utm_source ELSE referrer_host END AS source,
                  COUNT(*) AS views,
                  COUNT(DISTINCT visitor_day_hash) AS uniques
           FROM analytics_events_raw
           WHERE event_type = 'pageview' AND created_at >= $1
           GROUP BY source`,
          [madridTodayStartUtc]
        ),
        days === 0
          ? Promise.resolve({ rows: [] })
          : client.query(
              `SELECT device_type, COALESCE(SUM(views), 0) AS views
               FROM analytics_daily_sources
               WHERE metric_date >= DATE_SUB($1, INTERVAL $2 DAY)
                 AND metric_date < $1
               GROUP BY device_type`,
              [madridToday, lookbackDays]
            ),
        client.query(
          `SELECT device_type, COUNT(*) AS views
           FROM analytics_events_raw
           WHERE event_type = 'pageview' AND created_at >= $1
           GROUP BY device_type`,
          [madridTodayStartUtc]
        ),
        days === 0
          ? Promise.resolve({ rows: [] })
          : client.query(
              `SELECT query_norm, COALESCE(SUM(searches_count), 0) AS searches, COALESCE(SUM(zero_results_count), 0) AS zero_res
               FROM analytics_daily_searches
               WHERE metric_date >= DATE_SUB($1, INTERVAL $2 DAY)
                 AND metric_date < $1
               GROUP BY query_norm
               ORDER BY searches DESC
               LIMIT 30`,
              [madridToday, lookbackDays]
            ),
        client.query(
          `SELECT LEFT(COALESCE(entity_slug, ''), 160) AS query_norm,
                  COUNT(*) AS searches,
                  SUM(CASE WHEN search_zero_results THEN 1 ELSE 0 END) AS zero_res
           FROM analytics_events_raw
           WHERE event_type = 'search' AND created_at >= $1
             AND entity_slug IS NOT NULL AND entity_slug != ''
           GROUP BY query_norm`,
          [madridTodayStartUtc]
        ),
        client.query(
          `SELECT
             SUM(CASE WHEN event_type = 'pageview' AND route_group = 'job' THEN 1 ELSE 0 END) AS job_views,
             SUM(CASE WHEN event_type = 'apply_click' THEN 1 ELSE 0 END) AS apply_clicks,
             SUM(CASE WHEN event_type = 'apply_click' AND route_group = 'job' THEN 1 ELSE 0 END) AS job_apply_clicks,
             SUM(CASE WHEN event_type = 'ad_impression' THEN 1 ELSE 0 END) AS ad_impressions,
             SUM(CASE WHEN event_type = 'pageview' AND route_group = 'monetization' THEN 1 ELSE 0 END) AS monetization_views
           FROM analytics_events_raw
           WHERE created_at >= $1`,
          [madridTodayStartUtc]
        ),
        days === 0
          ? Promise.resolve({ rows: [{ job_views: 0, job_apply_clicks: 0, monetization_views: 0 }] })
          : client.query(
              `SELECT
                 COALESCE(SUM(CASE WHEN route_group = 'job' THEN views ELSE 0 END), 0) AS job_views,
                 COALESCE(SUM(CASE WHEN route_group = 'job' THEN apply_clicks ELSE 0 END), 0) AS job_apply_clicks,
                 COALESCE(SUM(ad_impressions), 0) AS ad_impressions,
                 COALESCE(SUM(CASE WHEN route_group = 'monetization' THEN views ELSE 0 END), 0) AS monetization_views
               FROM analytics_daily_pages
               WHERE metric_date >= DATE_SUB($1, INTERVAL $2 DAY)
                 AND metric_date < $1`,
              [madridToday, lookbackDays]
            ),
        client.query(
          `SELECT
             (SELECT COUNT(*) FROM analytics_events_raw WHERE event_type = 'checkout_start' AND created_at >= $1) +
             ${
               days === 0
                 ? '0'
                 : `(SELECT COALESCE(SUM(checkout_starts), 0) FROM analytics_daily_pages WHERE metric_date >= DATE_SUB($2, INTERVAL $3 DAY) AND metric_date < $2)`
             } AS checkout_starts`,
          days === 0 ? [madridTodayStartUtc] : [madridTodayStartUtc, madridToday, lookbackDays]
        ),
        client.query(
          `SELECT
             COALESCE(SUM(CASE WHEN status = 'succeeded' THEN amount_gross_cents ELSE 0 END), 0) AS gross_cents,
             COALESCE(SUM(CASE WHEN status = 'succeeded' THEN fee_cents ELSE 0 END), 0) AS fees_cents,
             COALESCE(SUM(CASE WHEN status IN ('succeeded', 'refunded', 'disputed') THEN amount_net_cents ELSE 0 END), 0) AS net_cents,
             SUM(CASE WHEN status = 'succeeded' THEN 1 ELSE 0 END) AS succeeded_count,
             SUM(CASE WHEN status = 'succeeded' AND product_line IN (${CHECKOUT_PRODUCT_LINES_SQL}) THEN 1 ELSE 0 END) AS checkout_paid_count,
             SUM(CASE WHEN status IN ('refunded', 'disputed') THEN 1 ELSE 0 END) AS refunds_count
           FROM payments_ledger
           WHERE occurred_at >= ${utcDateStartSql}`,
          utcDateStartParams
        ),
        client.query(
          `SELECT provider, product_line,
                  COUNT(*) AS tx_count,
                  COALESCE(SUM(CASE WHEN status IN ('succeeded', 'refunded', 'disputed') THEN amount_gross_cents ELSE 0 END), 0) AS gross_cents,
                  COALESCE(SUM(CASE WHEN status IN ('succeeded', 'refunded', 'disputed') THEN amount_net_cents ELSE 0 END), 0) AS net_cents
           FROM payments_ledger
           WHERE occurred_at >= ${utcDateStartSql}
             AND status IN ('succeeded', 'refunded', 'disputed')
           GROUP BY provider, product_line
           ORDER BY net_cents DESC`,
          utcDateStartParams
        ),
        client.query(
          `SELECT id, provider, product_line, amount_gross_cents, fee_cents, amount_net_cents,
                  currency, status, JSON_UNQUOTE(JSON_EXTRACT(metadata_json, '$.note')) AS note, occurred_at
           FROM payments_ledger
           WHERE occurred_at >= ${utcDateStartSql}
           ORDER BY occurred_at DESC
           LIMIT 40`,
          utcDateStartParams
        ),
        client.query(
          `SELECT slug, title, post_type, views_count, cta_clicks_count,
                  gsc_impressions_28d, gsc_clicks_28d, gsc_position_28d
           FROM blog_posts
           ORDER BY gsc_impressions_28d DESC, views_count DESC
           LIMIT 15`
        ),
        client.query(
          `SELECT
             (SELECT COUNT(*) FROM jobs WHERE is_active = TRUE) AS active_jobs,
             (SELECT COUNT(*) FROM subscribers WHERE status = 'active') AS active_subscribers,
             (SELECT COUNT(*) FROM subscribers WHERE created_at >= ${utcDateStartSql}) AS new_subscribers`,
          utcDateStartParams
        ),
      ]);

      // Combinar histórico + hoy en tiempo real
      const seriesMap = new Map<string, { date: string; views: number; uniques: number; applyClicks: number }>();
      for (const r of histSeriesRes.rows || []) {
        seriesMap.set(String(r.d), {
          date: String(r.d),
          views: Number(r.views || 0),
          uniques: Number(r.uniques || 0),
          applyClicks: Number(r.apply_clicks || 0),
        });
      }
      for (const r of todaySeriesRes.rows || []) {
        const d = String(r.d);
        const v = Number(r.views || 0);
        const u = Number(r.uniques || 0);
        const a = Number(r.apply_clicks || 0);
        if (days === 0 || v > 0 || a > 0) {
          seriesMap.set(d, { date: d, views: v, uniques: u, applyClicks: a });
        }
      }
      const dailySeries = Array.from(seriesMap.values()).sort((a, b) => a.date.localeCompare(b.date));

      const pageMap = new Map<string, { path: string; routeGroup: string; views: number; uniques: number; applyClicks: number }>();
      for (const r of [...(histPagesRes.rows || []), ...(todayPagesRes.rows || [])]) {
        const path = String(r.path);
        const prev = pageMap.get(path) || {
          path,
          routeGroup: String(r.route_group || 'other'),
          views: 0,
          uniques: 0,
          applyClicks: 0,
        };
        prev.views += Number(r.views || 0);
        prev.uniques += Number(r.uniques || 0);
        prev.applyClicks += Number(r.apply_clicks || 0);
        pageMap.set(path, prev);
      }
      const topPages = Array.from(pageMap.values())
        .sort((a, b) => b.views - a.views)
        .slice(0, 30);

      const sourceMap = new Map<string, { source: string; views: number; uniques: number }>();
      for (const r of [...(histSourcesRes.rows || []), ...(todaySourcesRes.rows || [])]) {
        const s = String(r.source || 'direct');
        const prev = sourceMap.get(s) || { source: s, views: 0, uniques: 0 };
        prev.views += Number(r.views || 0);
        prev.uniques += Number(r.uniques || 0);
        sourceMap.set(s, prev);
      }
      const topSources = Array.from(sourceMap.values())
        .sort((a, b) => b.views - a.views)
        .slice(0, 12);

      const deviceMap = new Map<string, number>();
      for (const r of [...(histDevicesRes.rows || []), ...(todayDevicesRes.rows || [])]) {
        const d = String(r.device_type || 'unknown');
        deviceMap.set(d, (deviceMap.get(d) || 0) + Number(r.views || 0));
      }
      const devices = Array.from(deviceMap.entries())
        .map(([device, views]) => ({ device, views }))
        .sort((a, b) => b.views - a.views);

      const searchMap = new Map<string, { query: string; searches: number; zeroResults: number }>();
      for (const r of [...(histSearchesRes.rows || []), ...(todaySearchesRes.rows || [])]) {
        const q = String(r.query_norm || '').trim();
        if (!q) continue;
        const prev = searchMap.get(q) || { query: q, searches: 0, zeroResults: 0 };
        prev.searches += Number(r.searches || 0);
        prev.zeroResults += Number(r.zero_res || 0);
        searchMap.set(q, prev);
      }
      const topSearches = Array.from(searchMap.values())
        .sort((a, b) => b.searches - a.searches)
        .slice(0, 20);
      const zeroResultGaps = Array.from(searchMap.values())
        .filter((s) => s.zeroResults > 0)
        .sort((a, b) => b.zeroResults - a.zeroResults)
        .slice(0, 15);

      const totalViews = dailySeries.reduce((acc, p) => acc + p.views, 0);
      const totalUniques = dailySeries.reduce((acc, p) => acc + p.uniques, 0);
      const totalApplyClicks = dailySeries.reduce((acc, p) => acc + p.applyClicks, 0);
      const prevViews = Number(prevViewsRes.rows?.[0]?.views || 0);

      const jobViews =
        Number(funnelHistRes.rows?.[0]?.job_views || 0) + Number(funnelTodayRes.rows?.[0]?.job_views || 0);
      // ADM-032: Alinear numerador (clics en ofertas) con denominador (vistas en ofertas)
      const jobApplyClicks =
        Number(funnelHistRes.rows?.[0]?.job_apply_clicks || 0) +
        Number(funnelTodayRes.rows?.[0]?.job_apply_clicks || 0);
      const monetizationViews =
        Number(funnelHistRes.rows?.[0]?.monetization_views || 0) +
        Number(funnelTodayRes.rows?.[0]?.monetization_views || 0);
      const adImpressions =
        Number(funnelHistRes.rows?.[0]?.ad_impressions || 0) +
        Number(funnelTodayRes.rows?.[0]?.ad_impressions || 0);
      const checkoutStarts = Number(checkoutRangeRes.rows?.[0]?.checkout_starts || 0);

      const lSum = ledgerSummaryRes.rows?.[0] || {};
      const cat = catalogStatsRes.rows?.[0] || {};

      const payload = {
        range: rangeKey,
        routeGroup,
        kpis: {
          views: totalViews,
          prevViews,
          uniques: totalUniques,
          uniquesAggregation: days === 0 ? 'distinct_today' : 'sum_daily_uniques',
          applyClicks: totalApplyClicks,
          adImpressions,
          grossEur: Number(lSum.gross_cents || 0) / 100,
          feesEur: Number(lSum.fees_cents || 0) / 100,
          netEur: Number(lSum.net_cents || 0) / 100,
          txCount: Number(lSum.succeeded_count || 0),
          refundsCount: Number(lSum.refunds_count || 0),
          activeJobs: Number(cat.active_jobs || 0),
          activeSubscribers: Number(cat.active_subscribers || 0),
          newSubscribers: Number(cat.new_subscribers || 0),
        },
        funnels: {
          jobViews,
          applyClicks: jobApplyClicks,
          applyRatePct: jobViews > 0 ? Number(((jobApplyClicks / jobViews) * 100).toFixed(2)) : 0,
          monetizationViews,
          checkoutStarts,
          paidOrders: Number(lSum.checkout_paid_count ?? lSum.succeeded_count ?? 0),
        },
        dailySeries,
        topPages,
        topSources,
        devices,
        topSearches,
        zeroResultGaps,
        gscTopPosts: gscPostsRes.rows || [],
        ledgerByProduct: (ledgerByProductRes.rows || []).map((r: any) => ({
          provider: r.provider,
          productLine: r.product_line,
          txCount: Number(r.tx_count || 0),
          grossEur: Number(r.gross_cents || 0) / 100,
          netEur: Number(r.net_cents || 0) / 100,
        })),
        ledgerRows: (ledgerRowsRes.rows || []).map((r: any) => ({
          id: Number(r.id),
          provider: r.provider,
          productLine: r.product_line,
          grossEur: Number(r.amount_gross_cents || 0) / 100,
          feeEur: Number(r.fee_cents || 0) / 100,
          netEur: Number(r.amount_net_cents || 0) / 100,
          currency: r.currency,
          status: r.status,
          note: r.note ? String(r.note).slice(0, 300) : null,
          occurredAt: r.occurred_at,
        })),
      };

      const serialized = JSON.stringify(payload);
      if (redisUrl) {
        try {
          await execLocalRedisCommands(redisUrl, [['SET', cacheKey, serialized, 'EX', '30']]);
        } catch {}
      }

      return new NextResponse(serialized, {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'private, no-store',
          'X-Metrics-Cache': 'MISS',
        },
      });
    } finally {
      client.release();
    }
  } catch (err) {
    console.error('Error en GET /api/admin/metricas:', err);
    return NextResponse.json({ error: 'Error consultando métricas' }, { status: 500 });
  }
}
