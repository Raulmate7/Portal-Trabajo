import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import pool from '@/lib/db';
import { verifyAdminSessionTokenAsync } from '@/lib/adminAuth';
import { escapeCsvCell } from '@/lib/paymentsLedger';
import { adminActionLimiter, getClientIp } from '@/lib/rate-limit';
import { readCookieWithLegacyFallback } from '@/lib/cookieNames';

export const dynamic = 'force-dynamic';

const RANGE_DAYS: Record<string, number> = {
  today: 0,
  '7d': 7,
  '14d': 14,
  '30d': 30,
  '90d': 90,
};

const VALID_GROUPS = new Set([
  'all',
  'home',
  'job',
  'pseo_jobs',
  'editorial',
  'salaries',
  'glossary',
  'resources',
  'monetization',
  'other',
]);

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

    const client = await pool.connect();
    try {
      // Exportaciones CSV seguras
      if (exportType === 'csv_ledger') {
        const ledgerRes = await client.query(
          `SELECT id, occurred_at, provider, product_line, status, currency,
                  amount_gross_cents, fee_cents, amount_net_cents, provider_event_id
           FROM payments_ledger
           ORDER BY occurred_at DESC
           LIMIT 2000`
        );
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
        ].join(',');
        const lines = (ledgerRes.rows || []).map((r: any) =>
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
          ].join(',')
        );
        return new NextResponse([header, ...lines].join('\n'), {
          status: 200,
          headers: {
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': 'attachment; filename="portalempleoit_pagos_ledger.csv"',
            'Cache-Control': 'no-store',
          },
        });
      }

      if (exportType === 'csv_pages') {
        const expDays = Math.max(days, 1);
        const pagesCsvRes = await client.query(
          `SELECT route_group, path, SUM(views) AS views, SUM(unique_visitors) AS uniques, SUM(apply_clicks) AS apply_clicks
           FROM analytics_daily_pages
           WHERE metric_date >= DATE_SUB(CURDATE(), INTERVAL $1 DAY)
           GROUP BY route_group, path
           ORDER BY views DESC
           LIMIT 1000`,
          [expDays]
        );
        const header = 'seccion,ruta,vistas,unicos_diarios,clics_aplicar';
        const lines = (pagesCsvRes.rows || []).map((r: any) =>
          [
            escapeCsvCell(r.route_group),
            escapeCsvCell(r.path),
            escapeCsvCell(r.views),
            escapeCsvCell(r.uniques),
            escapeCsvCell(r.apply_clicks),
          ].join(',')
        );
        return new NextResponse([header, ...lines].join('\n'), {
          status: 200,
          headers: {
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': `attachment; filename="portalempleoit_paginas_${rangeKey}.csv"`,
            'Cache-Control': 'no-store',
          },
        });
      }

      const lookbackDays = days === 0 ? 0 : days;
      const groupFilterClause = routeGroup === 'all' ? '' : ' AND route_group = $2';
      const groupParams = routeGroup === 'all' ? [lookbackDays] : [lookbackDays, routeGroup];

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
               WHERE metric_date >= DATE_SUB(CURDATE(), INTERVAL $1 DAY)
                 AND metric_date < CURDATE()
                 ${groupFilterClause}
               GROUP BY metric_date
               ORDER BY metric_date ASC`,
              groupParams
            ),
        client.query(
          `SELECT DATE_FORMAT(CURDATE(), '%Y-%m-%d') AS d,
                  SUM(CASE WHEN event_type = 'pageview' THEN 1 ELSE 0 END) AS views,
                  COUNT(DISTINCT CASE WHEN event_type = 'pageview' THEN visitor_day_hash END) AS uniques,
                  SUM(CASE WHEN event_type = 'apply_click' THEN 1 ELSE 0 END) AS apply_clicks
           FROM analytics_events_raw
           WHERE created_at >= CURDATE()
             ${routeGroup === 'all' ? '' : ' AND route_group = $1'}`,
          routeGroup === 'all' ? [] : [routeGroup]
        ),
        days === 0
          ? Promise.resolve({ rows: [] })
          : client.query(
              `SELECT path, MAX(route_group) AS route_group,
                      COALESCE(SUM(views), 0) AS views,
                      COALESCE(SUM(unique_visitors), 0) AS uniques,
                      COALESCE(SUM(apply_clicks), 0) AS apply_clicks
               FROM analytics_daily_pages
               WHERE metric_date >= DATE_SUB(CURDATE(), INTERVAL $1 DAY)
                 AND metric_date < CURDATE()
                 ${groupFilterClause}
               GROUP BY path
               ORDER BY views DESC
               LIMIT 40`,
              groupParams
            ),
        client.query(
          `SELECT path, MAX(route_group) AS route_group,
                  SUM(CASE WHEN event_type = 'pageview' THEN 1 ELSE 0 END) AS views,
                  COUNT(DISTINCT CASE WHEN event_type = 'pageview' THEN visitor_day_hash END) AS uniques,
                  SUM(CASE WHEN event_type = 'apply_click' THEN 1 ELSE 0 END) AS apply_clicks
           FROM analytics_events_raw
           WHERE created_at >= CURDATE()
             ${routeGroup === 'all' ? '' : ' AND route_group = $1'}
           GROUP BY path
           ORDER BY views DESC
           LIMIT 40`,
          routeGroup === 'all' ? [] : [routeGroup]
        ),
        days === 0
          ? client.query(
              `SELECT COALESCE(SUM(views), 0) AS views
               FROM analytics_daily_pages
               WHERE metric_date = DATE_SUB(CURDATE(), INTERVAL 1 DAY)`
            )
          : client.query(
              `SELECT COALESCE(SUM(views), 0) AS views
               FROM analytics_daily_pages
               WHERE metric_date >= DATE_SUB(CURDATE(), INTERVAL $1 DAY)
                 AND metric_date < DATE_SUB(CURDATE(), INTERVAL $2 DAY)`,
              [lookbackDays * 2, lookbackDays]
            ),
        days === 0
          ? Promise.resolve({ rows: [] })
          : client.query(
              `SELECT source, COALESCE(SUM(views), 0) AS views, COALESCE(SUM(unique_visitors), 0) AS uniques
               FROM analytics_daily_sources
               WHERE metric_date >= DATE_SUB(CURDATE(), INTERVAL $1 DAY)
                 AND metric_date < CURDATE()
               GROUP BY source
               ORDER BY views DESC
               LIMIT 12`,
              [lookbackDays]
            ),
        client.query(
          `SELECT CASE WHEN utm_source != '' THEN utm_source ELSE referrer_host END AS source,
                  COUNT(*) AS views,
                  COUNT(DISTINCT visitor_day_hash) AS uniques
           FROM analytics_events_raw
           WHERE event_type = 'pageview' AND created_at >= CURDATE()
           GROUP BY source`
        ),
        days === 0
          ? Promise.resolve({ rows: [] })
          : client.query(
              `SELECT device_type, COALESCE(SUM(views), 0) AS views
               FROM analytics_daily_sources
               WHERE metric_date >= DATE_SUB(CURDATE(), INTERVAL $1 DAY)
                 AND metric_date < CURDATE()
               GROUP BY device_type`,
              [lookbackDays]
            ),
        client.query(
          `SELECT device_type, COUNT(*) AS views
           FROM analytics_events_raw
           WHERE event_type = 'pageview' AND created_at >= CURDATE()
           GROUP BY device_type`
        ),
        days === 0
          ? Promise.resolve({ rows: [] })
          : client.query(
              `SELECT query_norm, COALESCE(SUM(searches_count), 0) AS searches, COALESCE(SUM(zero_results_count), 0) AS zero_res
               FROM analytics_daily_searches
               WHERE metric_date >= DATE_SUB(CURDATE(), INTERVAL $1 DAY)
                 AND metric_date < CURDATE()
               GROUP BY query_norm
               ORDER BY searches DESC
               LIMIT 30`,
              [lookbackDays]
            ),
        client.query(
          `SELECT LEFT(COALESCE(entity_slug, ''), 160) AS query_norm,
                  COUNT(*) AS searches,
                  SUM(CASE WHEN search_zero_results THEN 1 ELSE 0 END) AS zero_res
           FROM analytics_events_raw
           WHERE event_type = 'search' AND created_at >= CURDATE()
             AND entity_slug IS NOT NULL AND entity_slug != ''
           GROUP BY query_norm`
        ),
        client.query(
          `SELECT
             SUM(CASE WHEN event_type = 'pageview' AND route_group = 'job' THEN 1 ELSE 0 END) AS job_views,
             SUM(CASE WHEN event_type = 'apply_click' THEN 1 ELSE 0 END) AS apply_clicks,
             SUM(CASE WHEN event_type = 'pageview' AND route_group = 'monetization' THEN 1 ELSE 0 END) AS monetization_views
           FROM analytics_events_raw
           WHERE created_at >= CURDATE()`
        ),
        days === 0
          ? Promise.resolve({ rows: [{ job_views: 0, monetization_views: 0 }] })
          : client.query(
              `SELECT
                 COALESCE(SUM(CASE WHEN route_group = 'job' THEN views ELSE 0 END), 0) AS job_views,
                 COALESCE(SUM(CASE WHEN route_group = 'monetization' THEN views ELSE 0 END), 0) AS monetization_views
               FROM analytics_daily_pages
               WHERE metric_date >= DATE_SUB(CURDATE(), INTERVAL $1 DAY)
                 AND metric_date < CURDATE()`,
              [lookbackDays]
            ),
        client.query(
          `SELECT COUNT(*) AS checkout_starts
           FROM analytics_events_raw
           WHERE event_type = 'checkout_start'
             AND created_at >= DATE_SUB(CURDATE(), INTERVAL $1 DAY)`,
          [lookbackDays]
        ),
        client.query(
          `SELECT
             COALESCE(SUM(CASE WHEN status = 'succeeded' THEN amount_gross_cents ELSE 0 END), 0) AS gross_cents,
             COALESCE(SUM(CASE WHEN status = 'succeeded' THEN fee_cents ELSE 0 END), 0) AS fees_cents,
             COALESCE(SUM(CASE WHEN status IN ('succeeded', 'refunded', 'disputed') THEN amount_net_cents ELSE 0 END), 0) AS net_cents,
             SUM(CASE WHEN status = 'succeeded' THEN 1 ELSE 0 END) AS succeeded_count,
             SUM(CASE WHEN status IN ('refunded', 'disputed') THEN 1 ELSE 0 END) AS refunds_count
           FROM payments_ledger
           WHERE occurred_at >= DATE_SUB(CURDATE(), INTERVAL $1 DAY)`,
          [Math.max(lookbackDays, 1)]
        ),
        client.query(
          `SELECT provider, product_line,
                  COUNT(*) AS tx_count,
                  COALESCE(SUM(amount_gross_cents), 0) AS gross_cents,
                  COALESCE(SUM(amount_net_cents), 0) AS net_cents
           FROM payments_ledger
           WHERE occurred_at >= DATE_SUB(CURDATE(), INTERVAL $1 DAY)
           GROUP BY provider, product_line
           ORDER BY net_cents DESC`,
          [Math.max(lookbackDays, 1)]
        ),
        client.query(
          `SELECT id, provider, product_line, amount_gross_cents, fee_cents, amount_net_cents,
                  currency, status, metadata_json, occurred_at
           FROM payments_ledger
           ORDER BY occurred_at DESC
           LIMIT 40`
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
             (SELECT COUNT(*) FROM subscribers WHERE created_at >= DATE_SUB(CURDATE(), INTERVAL $1 DAY)) AS new_subscribers`,
          [Math.max(lookbackDays, 1)]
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
      const monetizationViews =
        Number(funnelHistRes.rows?.[0]?.monetization_views || 0) +
        Number(funnelTodayRes.rows?.[0]?.monetization_views || 0);
      const checkoutStarts = Number(checkoutRangeRes.rows?.[0]?.checkout_starts || 0);

      const lSum = ledgerSummaryRes.rows?.[0] || {};
      const cat = catalogStatsRes.rows?.[0] || {};

      return NextResponse.json(
        {
          range: rangeKey,
          routeGroup,
          kpis: {
            views: totalViews,
            prevViews,
            uniques: totalUniques,
            applyClicks: totalApplyClicks,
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
            applyClicks: totalApplyClicks,
            applyRatePct: jobViews > 0 ? Number(((totalApplyClicks / jobViews) * 100).toFixed(2)) : 0,
            monetizationViews,
            checkoutStarts,
            paidOrders: Number(lSum.succeeded_count || 0),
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
            occurredAt: r.occurred_at,
          })),
        },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    } finally {
      client.release();
    }
  } catch (err) {
    console.error('Error en GET /api/admin/metricas:', err);
    return NextResponse.json({ error: 'Error consultando métricas' }, { status: 500 });
  }
}
