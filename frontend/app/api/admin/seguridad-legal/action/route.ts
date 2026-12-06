import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import pool from '@/lib/db';
import { verifyAdminSessionTokenAsync, recordAdminAuditLog } from '@/lib/adminAuth';
import { adminActionLimiter, getClientIp } from '@/lib/rate-limit';
import { readCookieWithLegacyFallback } from '@/lib/cookieNames';
import { validateFindingActionInput, type FindingStatus } from '@/lib/securityFindings';
import { cleanupResolvedTelegramMessages } from '@/lib/telegramAdmin';

export const dynamic = 'force-dynamic';

const ACTION_TO_STATUS: Record<string, FindingStatus> = {
  resolve: 'resolved',
  accept_risk: 'accepted_risk',
  false_positive: 'false_positive',
  reopen: 'open',
};

export async function POST(req: NextRequest) {
  try {
    const ip = getClientIp(req);
    const ipLimit = await adminActionLimiter.limitKeyAsync(`admin_seclegal_act:${ip}`);
    if (!ipLimit.success) {
      return NextResponse.json({ error: 'Demasiadas peticiones' }, { status: 429 });
    }

    const cookieStore = await cookies();
    const sessionToken = readCookieWithLegacyFallback((n) => cookieStore.get(n)?.value, 'admin_session');
    if (!(await verifyAdminSessionTokenAsync(sessionToken))) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const validated = validateFindingActionInput(body);
    if (!validated.ok) {
      return NextResponse.json({ error: validated.error }, { status: 400 });
    }

    const { action, id, note } = validated.data;
    const nextStatus = ACTION_TO_STATUS[action];

    const client = await pool.connect();
    try {
      const upd =
        nextStatus === 'open'
          ? await client.query(
              `UPDATE security_legal_findings
               SET status = 'open',
                   resolved_at = NULL,
                   resolution_note = $1
               WHERE id = $2`,
              [note, id]
            )
          : await client.query(
              `UPDATE security_legal_findings
               SET status = $1,
                   resolved_at = NOW(),
                   resolution_note = $2
               WHERE id = $3`,
              [nextStatus, note, id]
            );

      if (!upd.rowCount || upd.rowCount < 1) {
        return NextResponse.json({ error: 'Hallazgo no encontrado' }, { status: 404 });
      }

      if (nextStatus !== 'open') {
        const evIdsRes = await client.query(
          `SELECT id FROM agent_events
           WHERE requires_human_review = TRUE
             AND review_status = 'pending'
             AND CAST(JSON_UNQUOTE(JSON_EXTRACT(details_json, '$.finding_id')) AS UNSIGNED) = $1`,
          [id]
        );
        const evIds = (evIdsRes.rows || []).map((r: Record<string, unknown>) => Number(r.id)).filter(Boolean);
        await client.query(
          `UPDATE agent_events
           SET review_status = 'approved'
           WHERE requires_human_review = TRUE
             AND review_status = 'pending'
             AND CAST(JSON_UNQUOTE(JSON_EXTRACT(details_json, '$.finding_id')) AS UNSIGNED) = $1`,
          [id]
        );
        await cleanupResolvedTelegramMessages(client, evIds);
      }

      await recordAdminAuditLog({
        eventType: `seclegal_${action}`,
        clientIp: ip,
        userAgent: req.headers.get('user-agent'),
        success: true,
        details: `finding_id=${id}, status=${nextStatus}`,
      });

      return NextResponse.json({
        ok: true,
        message: `Hallazgo #${id} actualizado a estado '${nextStatus}'.`,
      });
    } finally {
      client.release();
    }
  } catch (err) {
    console.error('Error en POST /api/admin/seguridad-legal/action:', err);
    return NextResponse.json({ error: 'Error actualizando hallazgo' }, { status: 500 });
  }
}
