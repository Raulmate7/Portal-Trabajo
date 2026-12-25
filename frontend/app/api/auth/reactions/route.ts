import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import pool from '@/lib/db';
import { getCurrentUser } from '@/lib/userAuth';
import { actionsRateLimiter, getClientIp, rateLimitResponse } from '@/lib/rate-limit';
import { hashClientIp } from '@/lib/ipHash';

export const dynamic = 'force-dynamic';

const reactionsSyncSchema = z.object({
  reactions: z
    .array(
      z.object({
        jobId: z.string().trim().min(1).max(255),
        reactionType: z.enum(['like', 'dislike']),
      })
    )
    .max(100),
});

export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ success: false, error: 'No autorizado.' }, { status: 401 });
  }

  const clientIp = getClientIp(request);
  const rl = await actionsRateLimiter.limitKeyAsync(`reactions_get:${user.id}:${clientIp}`);
  if (!rl.success) {
    return rateLimitResponse(rl);
  }

  const jobIdsParam = (request.nextUrl.searchParams.get('jobIds') || '').trim();
  const requestedIds = jobIdsParam
    ? jobIdsParam
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean)
        .slice(0, 100)
    : [];

  const client = await pool.connect();
  try {
    let rows: any[] = [];
    if (requestedIds.length > 0) {
      const placeholders = requestedIds.map((_, i) => `$${i + 2}`).join(', ');
      const res = await client.query(
        `SELECT job_id, reaction_type FROM job_reactions WHERE user_id = $1 AND job_id IN (${placeholders})`,
        [user.id, ...requestedIds]
      );
      rows = res.rows || [];
    } else {
      const res = await client.query(
        'SELECT job_id, reaction_type FROM job_reactions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 200',
        [user.id]
      );
      rows = res.rows || [];
    }

    const reactions: Record<string, 'like' | 'dislike'> = {};
    for (const row of rows) {
      const type = String(row.reaction_type);
      if (type === 'like' || type === 'dislike') {
        reactions[String(row.job_id)] = type;
      }
    }
    return NextResponse.json(
      { success: true, reactions },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  } catch (err) {
    console.error('Error en GET /api/auth/reactions:', err);
    return NextResponse.json({ success: false, error: 'Error al consultar valoraciones.' }, { status: 500 });
  } finally {
    client.release();
  }
}

export async function POST(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ success: false, error: 'No autorizado.' }, { status: 401 });
  }

  const clientIp = getClientIp(request);
  const rl = await actionsRateLimiter.limitKeyAsync(`reactions_sync:${user.id}:${clientIp}`);
  if (!rl.success) {
    return rateLimitResponse(rl);
  }

  const rawBody = await request.json().catch(() => ({}));
  const parsed = reactionsSyncSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ success: false, error: 'Lista de valoraciones inválida.' }, { status: 400 });
  }

  if (parsed.data.reactions.length === 0) {
    return NextResponse.json({ success: true, synced: 0, reactions: {} });
  }

  // Deduplicar por jobId conservando la última valoración local del usuario
  const dedupedMap = new Map<string, 'like' | 'dislike'>();
  for (const item of parsed.data.reactions) {
    dedupedMap.set(item.jobId, item.reactionType);
  }
  const uniqueJobIds = Array.from(dedupedMap.keys());

  const ipHash = hashClientIp(clientIp);
  const client = await pool.connect();
  try {
    const idPlaceholders = uniqueJobIds.map((_, i) => `$${i + 1}`).join(', ');
    const existRes = await client.query(
      `SELECT id FROM jobs WHERE id IN (${idPlaceholders})`,
      uniqueJobIds
    );
    const validIds = new Set((existRes.rows || []).map((r: any) => String(r.id)));
    const validItems = uniqueJobIds
      .filter((jobId) => validIds.has(jobId))
      .map((jobId) => ({ jobId, reactionType: dedupedMap.get(jobId)! }));

    if (validItems.length > 0) {
      const valuePlaceholders: string[] = [];
      const params: unknown[] = [];
      for (const item of validItems) {
        const p1 = params.length + 1;
        const p2 = params.length + 2;
        const p3 = params.length + 3;
        const p4 = params.length + 4;
        valuePlaceholders.push(`($${p1}, $${p2}, $${p3}, $${p4}, NOW())`);
        params.push(item.jobId, item.reactionType, user.id, ipHash);
      }

      await client.query(
        `INSERT INTO job_reactions (job_id, reaction_type, user_id, client_ip_hash, created_at)
         VALUES ${valuePlaceholders.join(', ')}
         ON DUPLICATE KEY UPDATE reaction_type = VALUES(reaction_type), client_ip_hash = VALUES(client_ip_hash)`,
        params
      );
    }

    const syncedReactions: Record<string, 'like' | 'dislike'> = {};
    for (const item of validItems) {
      syncedReactions[item.jobId] = item.reactionType;
    }

    return NextResponse.json({ success: true, synced: validItems.length, reactions: syncedReactions });
  } catch (err) {
    console.error('Error en POST /api/auth/reactions:', err);
    return NextResponse.json({ success: false, error: 'Error al guardar valoraciones.' }, { status: 500 });
  } finally {
    client.release();
  }
}

export async function DELETE(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ success: false, error: 'No autorizado.' }, { status: 401 });
  }

  const clientIp = getClientIp(request);
  const rl = await actionsRateLimiter.limitKeyAsync(`reactions_del:${user.id}:${clientIp}`);
  if (!rl.success) {
    return rateLimitResponse(rl);
  }

  const jobId = (request.nextUrl.searchParams.get('jobId') || '').trim().slice(0, 255);
  if (!jobId) {
    return NextResponse.json({ success: false, error: 'Falta jobId.' }, { status: 400 });
  }

  const client = await pool.connect();
  try {
    const delRes = await client.query(
      'DELETE FROM job_reactions WHERE user_id = $1 AND job_id = $2',
      [user.id, jobId]
    );
    return NextResponse.json({ success: true, removed: Number(delRes.rowCount || 0) });
  } catch (err) {
    console.error('Error en DELETE /api/auth/reactions:', err);
    return NextResponse.json({ success: false, error: 'Error al eliminar la valoración.' }, { status: 500 });
  } finally {
    client.release();
  }
}
