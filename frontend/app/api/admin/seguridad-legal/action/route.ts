import { NextRequest, NextResponse } from 'next/server';
import pool from '@/lib/db';
import { requireAdminSession, recordAdminAuditLog } from '@/lib/adminAuth';
import { adminActionLimiter, getClientIp } from '@/lib/rate-limit';
import { validateFindingActionInput, type FindingStatus } from '@/lib/securityFindings';
import { cleanupResolvedTelegramMessages } from '@/lib/telegramAdmin';

export const dynamic = 'force-dynamic';

const ACTION_TO_STATUS: Record<string, FindingStatus> = {
  resolve: 'resolved',
  accept_risk: 'accepted_risk',
  false_positive: 'false_positive',
  reopen: 'open',
};

const NO_STORE_HEADERS = {
  'Cache-Control': 'private, no-store, max-age=0',
  Pragma: 'no-cache',
};

export async function POST(req: NextRequest) {
  try {
    const ip = getClientIp(req);
    const ipLimit = await adminActionLimiter.limitKeyAsync(`admin_seclegal_act:${ip}`);
    if (!ipLimit.success) {
      return NextResponse.json({ error: 'Demasiadas peticiones' }, { status: 429, headers: NO_STORE_HEADERS });
    }

    const authError = await requireAdminSession();
    if (authError) return authError;

    const body = await req.json().catch(() => ({}));
    const validated = validateFindingActionInput(body);
    if (!validated.ok) {
      return NextResponse.json({ error: validated.error }, { status: 400, headers: NO_STORE_HEADERS });
    }

    const { action, id, note } = validated.data;
    const nextStatus = ACTION_TO_STATUS[action];

    let evIds: number[] = [];
    const client = await pool.connect();
    try {
      await client.query('START TRANSACTION');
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
        await client.query('ROLLBACK');
        return NextResponse.json({ error: 'Hallazgo no encontrado' }, { status: 404, headers: NO_STORE_HEADERS });
      }

      if (nextStatus !== 'open') {
        const evIdsRes = await client.query(
          `SELECT id FROM agent_events
           WHERE finding_id = $1
             AND requires_human_review = TRUE
             AND review_status = 'pending'`,
          [id]
        );
        evIds = (evIdsRes.rows || []).map((r: Record<string, unknown>) => Number(r.id)).filter(Boolean);
        await client.query(
          `UPDATE agent_events
           SET review_status = 'approved'
           WHERE finding_id = $1
             AND requires_human_review = TRUE
             AND review_status = 'pending'`,
          [id]
        );
      }
      await client.query('COMMIT');
    } catch (txErr) {
      await client.query('ROLLBACK').catch(() => {});
      throw txErr;
    } finally {
      client.release();
    }

    // R3-M09-021: Llamar a Telegram fuera del lock/conexión del pool MySQL
    if (evIds.length > 0) {
      const cleanupClient = await pool.connect();
      try {
        await cleanupResolvedTelegramMessages(cleanupClient, evIds);
      } catch (tgErr) {
        console.warn('No se pudo limpiar mensaje Telegram resuelto:', tgErr);
      } finally {
        cleanupClient.release();
      }
    }

    await recordAdminAuditLog({
      eventType: `seclegal_${action}`,
      clientIp: ip,
      userAgent: req.headers.get('user-agent'),
      success: true,
      details: `finding_id=${id}, status=${nextStatus}`,
    });

    return NextResponse.json(
      {
        ok: true,
        message: `Hallazgo #${id} actualizado a estado '${nextStatus}'.`,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error('Error en POST /api/admin/seguridad-legal/action:', err);
    return NextResponse.json(
      { error: 'Error actualizando hallazgo' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
