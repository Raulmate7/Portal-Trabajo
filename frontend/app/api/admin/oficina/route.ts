import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import pool from '@/lib/db';
import { verifyAdminSessionTokenAsync } from '@/lib/adminAuth';
import { adminActionLimiter, getClientIp } from '@/lib/rate-limit';
import { readCookieWithLegacyFallback } from '@/lib/cookieNames';

export const dynamic = 'force-dynamic';

function parseJsonSafe(raw: unknown): any {
  if (!raw) return null;
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(String(raw));
  } catch {
    return null;
  }
}

export async function GET(req: NextRequest) {
  try {
    const ipLimit = await adminActionLimiter.limitKeyAsync(`admin_oficina_get:${getClientIp(req)}`);
    if (!ipLimit.success) {
      return NextResponse.json({ error: 'Demasiadas peticiones' }, { status: 429 });
    }

    const cookieStore = await cookies();
    const sessionToken = readCookieWithLegacyFallback((n) => cookieStore.get(n)?.value, 'admin_session');
    if (!(await verifyAdminSessionTokenAsync(sessionToken))) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    const startedAt = Date.now();
    const client = await pool.connect();
    try {
      await client.query('SELECT 1');
      const dbLatencyMs = Date.now() - startedAt;

      const [
        agentsRes,
        runsRes,
        eventsRes,
        recentEventsRes,
        quarantineRes,
        budgetsRes,
        blogAggRes,
        topPostsRes,
        activeJobsRes,
        rollupStateRes,
      ] = await Promise.all([
        client.query(
          `SELECT agent_key, display_name, role_title, motor_type, status, is_enabled,
                  schedule_spec, current_task, last_run_at, last_success_at,
                  last_error_message, consecutive_failures, total_runs, total_xp,
                  level, desk_zone, sprite_key
           FROM agent_registry
           ORDER BY FIELD(agent_key, 'scout', 'enricher', 'freshness', 'seo_writer', 'quality_gate', 'blog_pruner', 'watchdog_maintainer', 'maint_inspector', 'error_sentinel', 'messenger', 'sec_perimeter', 'sec_codeguard', 'sec_threatwatch', 'legal_sources', 'legal_privacy', 'legal_content'), agent_key`
        ),
        client.query(
          `SELECT id, agent_key, trigger_type, started_at, finished_at, duration_ms,
                  status, items_processed, items_succeeded, items_failed,
                  llm_provider, llm_model, tokens_in, tokens_out, xp_gained, error_trace, metrics_json
           FROM agent_runs
           ORDER BY id DESC
           LIMIT 30`
        ),
        client.query(
          `SELECT id, agent_key, severity, event_type, title, details_json,
                  requires_human_review, review_status, telegram_delivery, created_at
           FROM agent_events
           WHERE requires_human_review = TRUE AND review_status = 'pending'
           ORDER BY FIELD(severity, 'critical_p0', 'error', 'warn', 'info'), id DESC
           LIMIT 50`
        ),
        client.query(
          `SELECT id, agent_key, severity, event_type, title, details_json,
                  requires_human_review, review_status, telegram_delivery, created_at
           FROM agent_events
           WHERE NOT (requires_human_review = TRUE AND review_status = 'pending')
           ORDER BY id DESC
           LIMIT 30`
        ),
        client.query(
          `SELECT id, title, company, location, salary, url_source, moderation_status, moderation_notes, created_at
           FROM jobs
           WHERE moderation_status IN ('pending_ai', 'flagged_ai')
           ORDER BY created_at DESC
           LIMIT 20`
        ),
        client.query(
          `SELECT scope_key, max_requests, used_requests, max_tokens, used_tokens
           FROM agent_daily_budgets
           WHERE budget_date = $1 AND scope_key LIKE 'llm:%'
           ORDER BY scope_key`,
          [new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date())]
        ),
        client.query(
          `SELECT COUNT(*) AS total_posts,
                  COALESCE(SUM(views_count), 0) AS total_views,
                  COALESCE(SUM(cta_clicks_count), 0) AS total_cta_clicks,
                  COALESCE(SUM(gsc_impressions_28d), 0) AS total_gsc_impressions,
                  COALESCE(SUM(gsc_clicks_28d), 0) AS total_gsc_clicks
           FROM blog_posts`
        ),
        client.query(
          `SELECT slug, title, post_type, quality_score, views_count, gsc_impressions_28d, gsc_clicks_28d, gsc_position_28d, is_protected
           FROM blog_posts
           ORDER BY gsc_impressions_28d DESC, views_count DESC
           LIMIT 6`
        ),
        client.query(`SELECT COUNT(*) AS active_jobs FROM jobs WHERE is_active = TRUE`),
        client
          .query(
            `SELECT state_key, state_value
             FROM metrics_ingest_state
             WHERE state_key IN ('last_rollup_at', 'last_rollup_status')`
          )
          .catch(() => ({ rows: [] })),
      ]);

      const runs = (runsRes.rows || []).map((r: any) => ({
        ...r,
        metrics: parseJsonSafe(r.metrics_json),
      }));
      const latestWatchdog = runs.find((r: any) => r.agent_key === 'watchdog_maintainer' && r.metrics) || null;
      const rollupState: Record<string, string> = {};
      for (const row of rollupStateRes.rows || []) {
        if (row?.state_key) rollupState[String(row.state_key)] = String(row.state_value ?? '');
      }

      return NextResponse.json({
        timestamp: new Date().toISOString(),
        dbLatencyMs,
        activeJobsCount: Number(activeJobsRes.rows?.[0]?.active_jobs || 0),
        lastRollupAt: rollupState.last_rollup_at || null,
        lastRollupStatus: rollupState.last_rollup_status || null,
        systemHealth: latestWatchdog?.metrics || null,
        agents: agentsRes.rows || [],
        recentRuns: runs.map(({ metrics_json: _mj, ...rest }: any) => rest),
        events: [
          ...(eventsRes.rows || []),
          ...(recentEventsRes.rows || []),
        ].map((ev: any) => ({
          ...ev,
          details: parseJsonSafe(ev.details_json),
        })),
        quarantineJobs: quarantineRes.rows || [],
        llmBudgets: budgetsRes.rows || [],
        blogSummary: {
          ...(blogAggRes.rows?.[0] || {}),
          topPosts: topPostsRes.rows || [],
        },
      });
    } finally {
      client.release();
    }
  } catch (err) {
    console.error('Error en GET /api/admin/oficina:', err);
    return NextResponse.json({ error: 'Error cargando telemetría de La Oficina' }, { status: 500 });
  }
}
