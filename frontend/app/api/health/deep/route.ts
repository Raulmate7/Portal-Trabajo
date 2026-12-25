import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import pool, { getDbPoolHealth } from '@/lib/db';
import { isLegalConfigComplete } from '@/lib/legalConfig';
import { adminActionLimiter, execLocalRedisCommands, getClientIp } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

function safeCompareSecret(provided: string, expected: string): boolean {
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function GET(request: NextRequest) {
  const ipLimit = await adminActionLimiter.limitKeyAsync(`health_deep:${getClientIp(request)}`);
  if (!ipLimit.success) {
    return NextResponse.json({ error: 'Too many requests' }, { status: 429 });
  }

  const expectedSecret =
    process.env.HEALTH_CHECK_SECRET ||
    (process.env.NODE_ENV === 'production' ? '' : process.env.CRON_SECRET) ||
    '';
  if (!expectedSecret) {
    return NextResponse.json({ error: 'Health check secret not configured' }, { status: 503 });
  }

  const headerSecret =
    request.headers.get('x-health-secret') ||
    (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();

  if (!headerSecret || !safeCompareSecret(headerSecret, expectedSecret)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const startedAt = Date.now();
  let client: Awaited<ReturnType<typeof pool.connect>> | null = null;

  try {
    client = await pool.connect();
    await client.query('SELECT 1');
    const dbLatencyMs = Date.now() - startedAt;

    const freshnessRes = await client.query(
      'SELECT MAX(created_at) AS latest_job_at, COUNT(*) AS active_jobs FROM jobs WHERE is_active = TRUE'
    );
    const row = freshnessRes.rows?.[0] || {};
    const latestJobAt = row.latest_job_at ? new Date(row.latest_job_at) : null;
    const activeJobs = Number(row.active_jobs || 0);

    const maxAgeHours = 48;
    const ageHours = latestJobAt ? (Date.now() - latestJobAt.getTime()) / (1000 * 60 * 60) : null;
    const isFresh = ageHours !== null && ageHours <= maxAgeHours;

    const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || '';
    const isProd = process.env.NODE_ENV === 'production' && siteUrl.startsWith('https://');

    // Comprobar conectividad y latencia de Redis si está configurado (M10-022 & R3-M10-012)
    let redisOk = !isProd;
    let redisLatencyMs: number | null = null;
    const redisUrl = (process.env.REDIS_URL || '').trim();
    if (redisUrl) {
      const rStart = Date.now();
      try {
        const [pong] = await execLocalRedisCommands(redisUrl, [['PING']]);
        redisLatencyMs = Date.now() - rStart;
        redisOk = String(pong || '').toUpperCase() === 'PONG';
      } catch {
        redisLatencyMs = Date.now() - rStart;
        redisOk = false;
      }
    }

    // Frescura de portal-agents.service desde agent_runs (M10-022 & R3-M10-012 fail-closed)
    let agentsFreshHours: number | null = null;
    const maxAgentsHours = Number(process.env.HEALTH_MAX_AGENTS_STALE_HOURS || 24);
    try {
      const agentRunRes = await client.query(
        "SELECT MAX(finished_at) AS last_agent_run FROM agent_runs WHERE status = 'success'"
      );
      const lastAgentAt = agentRunRes.rows?.[0]?.last_agent_run
        ? new Date(agentRunRes.rows[0].last_agent_run)
        : null;
      if (lastAgentAt && !Number.isNaN(lastAgentAt.getTime())) {
        agentsFreshHours = Number(((Date.now() - lastAgentAt.getTime()) / (1000 * 60 * 60)).toFixed(2));
      }
    } catch {
      agentsFreshHours = null;
    }
    const agentsUnknown = isProd && agentsFreshHours === null;
    const agentsStale = agentsFreshHours !== null && Number.isFinite(maxAgentsHours) && agentsFreshHours > maxAgentsHours;
    const nodeRssMb = Math.round(process.memoryUsage().rss / 1048576);
    const dbPool = getDbPoolHealth();

    // SEC-062: Verificación de coherencia de entorno Stripe (solo exige webhook/impuestos si Stripe está activado)
    const stripeKey = process.env.STRIPE_SECRET_KEY || '';
    const stripeWebhookSecret = process.env.STRIPE_WEBHOOK_SECRET || '';
    const stripeEnabled = Boolean(stripeKey.trim());
    const stripeConfigOk =
      Boolean(stripeKey && stripeWebhookSecret && stripeWebhookSecret.startsWith('whsec_')) &&
      (!isProd || stripeKey.startsWith('sk_live_'));

    const b2bTaxConfigOk =
      !isProd ||
      process.env.STRIPE_AUTOMATIC_TAX === 'true' ||
      Boolean((process.env.STRIPE_B2B_TAX_RATE_ID || '').trim());

    const legalConfigOk = isLegalConfigComplete();
    const degradedReasons: string[] = [];
    if (dbLatencyMs >= 2000) degradedReasons.push('db_latency');
    if (activeJobs <= 0) degradedReasons.push('no_active_jobs');
    if (!isFresh) degradedReasons.push('stale_jobs');
    if (stripeEnabled && !stripeConfigOk) degradedReasons.push('stripe_config');
    if (stripeEnabled && !b2bTaxConfigOk) degradedReasons.push('b2b_tax_config');
    if (!redisOk) degradedReasons.push(redisUrl ? 'redis_unreachable' : 'redis_unconfigured');
    if (agentsStale) degradedReasons.push('agents_stale');
    if (agentsUnknown) degradedReasons.push('agents_unknown');
    if (isProd && !legalConfigOk) degradedReasons.push('legal_config_incomplete');

    const healthy =
      dbLatencyMs < 2000 &&
      activeJobs > 0 &&
      isFresh &&
      (!stripeEnabled || (stripeConfigOk && b2bTaxConfigOk)) &&
      redisOk &&
      !agentsStale &&
      !agentsUnknown &&
      (!isProd || legalConfigOk);

    return NextResponse.json(
      {
        status: healthy ? 'ok' : 'degraded',
        degraded_reasons: degradedReasons,
        db_latency_ms: dbLatencyMs,
        db_pool: dbPool,
        redis_ok: redisOk,
        redis_latency_ms: redisLatencyMs,
        node_rss_mb: nodeRssMb,
        agents_fresh_hours: agentsFreshHours,
        active_jobs: activeJobs,
        latest_job_at: latestJobAt ? latestJobAt.toISOString() : null,
        freshness_hours: ageHours !== null ? Number(ageHours.toFixed(2)) : null,
        stripe_config_ok: stripeConfigOk,
        b2b_tax_config_ok: b2bTaxConfigOk,
        legal_config_ok: legalConfigOk,
        timestamp: new Date().toISOString(),
      },
      {
        status: healthy ? 200 : 503,
        headers: {
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        },
      }
    );
  } catch (err: any) {
    console.error('[health/deep] Error:', err?.code || err?.name || 'unknown_error');
    return NextResponse.json(
      {
        status: 'error',
        db_latency_ms: Date.now() - startedAt,
        timestamp: new Date().toISOString(),
      },
      {
        status: 503,
        headers: {
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        },
      }
    );
  } finally {
    client?.release();
  }
}
