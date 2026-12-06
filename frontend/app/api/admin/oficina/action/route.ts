import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { revalidatePath, revalidateTag } from 'next/cache';
import pool from '@/lib/db';
import { verifyAdminSessionTokenAsync, recordAdminAuditLog } from '@/lib/adminAuth';
import { adminActionLimiter, getClientIp } from '@/lib/rate-limit';
import { readCookieWithLegacyFallback } from '@/lib/cookieNames';
import { cleanupResolvedTelegramMessages } from '@/lib/telegramAdmin';

export const dynamic = 'force-dynamic';

const ALLOWED_AGENT_KEYS = new Set([
  'scout',
  'enricher',
  'freshness',
  'seo_writer',
  'quality_gate',
  'blog_pruner',
  'watchdog_maintainer',
  'maint_inspector',
  'messenger',
  'sec_perimeter',
  'sec_codeguard',
  'sec_threatwatch',
  'legal_sources',
  'legal_privacy',
  'legal_content',
]);

export async function POST(req: NextRequest) {
  try {
    const ip = getClientIp(req);
    const ipLimit = await adminActionLimiter.limitKeyAsync(`admin_oficina_act:${ip}`);
    if (!ipLimit.success) {
      return NextResponse.json({ error: 'Demasiadas peticiones' }, { status: 429 });
    }

    const cookieStore = await cookies();
    const sessionToken = readCookieWithLegacyFallback((n) => cookieStore.get(n)?.value, 'admin_session');
    if (!(await verifyAdminSessionTokenAsync(sessionToken))) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const action = typeof body.action === 'string' ? body.action : '';

    const client = await pool.connect();
    try {
      if (action === 'toggle_enabled') {
        const agentKey = String(body.agentKey || '');
        const isEnabled = Boolean(body.isEnabled);
        if (!ALLOWED_AGENT_KEYS.has(agentKey)) {
          return NextResponse.json({ error: 'Agente desconocido' }, { status: 400 });
        }
        await client.query(
          isEnabled
            ? `UPDATE agent_registry SET is_enabled = TRUE, status = 'idle', consecutive_failures = 0 WHERE agent_key = $1`
            : `UPDATE agent_registry SET is_enabled = FALSE, status = 'paused' WHERE agent_key = $1`,
          [agentKey]
        );
        if (isEnabled) {
          await client.query(
            `UPDATE agent_events
             SET review_status = 'approved'
             WHERE requires_human_review = TRUE
               AND review_status = 'pending'
               AND (
                 (agent_key = $1 AND event_type = 'circuit_breaker_tripped')
                 OR (
                   agent_key = 'watchdog_maintainer'
                   AND event_type IN ('mode_a_pr_opened', 'mode_a_postmortem_ready')
                   AND (
                     JSON_UNQUOTE(JSON_EXTRACT(details_json, '$.component')) = $1
                     OR JSON_UNQUOTE(JSON_EXTRACT(details_json, '$.source')) = $1
                   )
                 )
               )`,
            [agentKey]
          );
        }
        await recordAdminAuditLog({
          eventType: `oficina_${action}`,
          clientIp: ip,
          userAgent: req.headers.get('user-agent'),
          success: true,
          details: `agent=${agentKey}, isEnabled=${isEnabled}`,
        });
        return NextResponse.json({ ok: true, message: `Agente ${agentKey} ${isEnabled ? 'reactivado' : 'pausado'}.` });
      }

      if (action === 'run_now') {
        const agentKey = String(body.agentKey || '');
        if (!ALLOWED_AGENT_KEYS.has(agentKey)) {
          return NextResponse.json({ error: 'Agente desconocido' }, { status: 400 });
        }
        await client.query(
          `INSERT INTO agent_events (agent_key, severity, event_type, title, requires_human_review, review_status, telegram_delivery)
           VALUES ($1, 'info', 'manual_run_requested', $2, FALSE, 'pending', 'not_needed')`,
          [agentKey, `Ejecución manual encolada desde /admin/oficina para ${agentKey}`]
        );
        await recordAdminAuditLog({
          eventType: `oficina_${action}`,
          clientIp: ip,
          userAgent: req.headers.get('user-agent'),
          success: true,
          details: `manual_run_requested agent=${agentKey}`,
        });
        return NextResponse.json({ ok: true, message: `Ejecución encolada para ${agentKey} (en <= 15s).` });
      }

      if (action === 'approve_job' || action === 'reject_job') {
        const jobId = String(body.jobId || '').trim();
        if (!/^[a-zA-Z0-9_-]{1,255}$/.test(jobId)) {
          return NextResponse.json({ error: 'jobId inválido' }, { status: 400 });
        }
        if (action === 'approve_job') {
          const upd = await client.query(
            `UPDATE jobs
             SET is_active = TRUE,
                 moderation_status = 'manual_approved',
                 moderation_notes = 'Aprobada desde /admin/oficina'
             WHERE id = $1 AND moderation_status IN ('pending_ai', 'flagged_ai')`,
            [jobId]
          );
          if (!upd.rowCount || upd.rowCount < 1) {
            return NextResponse.json({ error: 'La oferta no existe o ya fue moderada.' }, { status: 409 });
          }
          const evIdsRes = await client.query(
            `SELECT id FROM agent_events
             WHERE event_type = 'offer_flagged_ai' AND JSON_UNQUOTE(JSON_EXTRACT(details_json, '$.job_id')) = $1`,
            [jobId]
          );
          const evIds = (evIdsRes.rows || []).map((r: Record<string, unknown>) => Number(r.id)).filter(Boolean);
          await client.query(
            `UPDATE agent_events SET review_status = 'approved'
             WHERE event_type = 'offer_flagged_ai' AND JSON_UNQUOTE(JSON_EXTRACT(details_json, '$.job_id')) = $1`,
            [jobId]
          );
          await cleanupResolvedTelegramMessages(client, evIds);
          revalidatePath('/');
          revalidatePath('/trabajos/informatica-tecnologia');
          revalidatePath('/sitemaps/jobs-today.xml');
          try {
            revalidateTag('jobs:list');
          } catch {}
        } else {
          const upd = await client.query(
            `UPDATE jobs
             SET is_active = FALSE,
                 moderation_status = 'manual_rejected',
                 moderation_notes = 'Descartada desde /admin/oficina'
             WHERE id = $1 AND moderation_status IN ('pending_ai', 'flagged_ai')`,
            [jobId]
          );
          if (!upd.rowCount || upd.rowCount < 1) {
            return NextResponse.json({ error: 'La oferta no existe o ya fue moderada.' }, { status: 409 });
          }
          const evIdsRes = await client.query(
            `SELECT id FROM agent_events
             WHERE event_type = 'offer_flagged_ai' AND JSON_UNQUOTE(JSON_EXTRACT(details_json, '$.job_id')) = $1`,
            [jobId]
          );
          const evIds = (evIdsRes.rows || []).map((r: Record<string, unknown>) => Number(r.id)).filter(Boolean);
          await client.query(
            `UPDATE agent_events SET review_status = 'rejected'
             WHERE event_type = 'offer_flagged_ai' AND JSON_UNQUOTE(JSON_EXTRACT(details_json, '$.job_id')) = $1`,
            [jobId]
          );
          await cleanupResolvedTelegramMessages(client, evIds);
        }
        await recordAdminAuditLog({
          eventType: action === 'approve_job' ? 'job_approved' : 'job_rejected',
          clientIp: ip,
          userAgent: req.headers.get('user-agent'),
          success: true,
          details: `oficina ${action} job_id=${jobId}`,
        });
        return NextResponse.json({
          ok: true,
          message: action === 'approve_job' ? 'Oferta aprobada y publicada.' : 'Oferta descartada.',
        });
      }

      if (action === 'resolve_event') {
        const eventId = Number(body.eventId);
        const decision = body.decision === 'approved' ? 'approved' : 'rejected';
        if (!Number.isInteger(eventId) || eventId <= 0) {
          return NextResponse.json({ error: 'eventId inválido' }, { status: 400 });
        }
        const targetRes = await client.query(
          `SELECT agent_key, event_type, title FROM agent_events WHERE id = $1 LIMIT 1`,
          [eventId]
        );
        const targetRow = targetRes.rows?.[0];
        if (targetRow) {
          const evIdsRes = await client.query(
            `SELECT id FROM agent_events
             WHERE id = $1
                OR (
                  requires_human_review = TRUE
                  AND review_status = 'pending'
                  AND agent_key = $2
                  AND event_type = $3
                  AND title = $4
                )`,
            [eventId, targetRow.agent_key, targetRow.event_type, targetRow.title]
          );
          const evIds = (evIdsRes.rows || []).map((r: Record<string, unknown>) => Number(r.id)).filter(Boolean);
          await client.query(
            `UPDATE agent_events
             SET review_status = $1
             WHERE id = $2
                OR (
                  requires_human_review = TRUE
                  AND review_status = 'pending'
                  AND agent_key = $3
                  AND event_type = $4
                  AND title = $5
                )`,
            [decision, eventId, targetRow.agent_key, targetRow.event_type, targetRow.title]
          );
          await cleanupResolvedTelegramMessages(client, evIds);
        } else {
          await client.query(`UPDATE agent_events SET review_status = $1 WHERE id = $2`, [decision, eventId]);
          await cleanupResolvedTelegramMessages(client, [eventId]);
        }
        await recordAdminAuditLog({
          eventType: 'oficina_resolve_event',
          clientIp: ip,
          userAgent: req.headers.get('user-agent'),
          success: true,
          details: `eventId=${eventId} decision=${decision}`,
        });
        return NextResponse.json({ ok: true, message: 'Incidencia marcada como revisada.' });
      }

      return NextResponse.json({ error: 'Acción no soportada' }, { status: 400 });
    } finally {
      client.release();
    }
  } catch (err) {
    console.error('Error en POST /api/admin/oficina/action:', err);
    return NextResponse.json({ error: 'Error aplicando acción en La Oficina' }, { status: 500 });
  }
}
