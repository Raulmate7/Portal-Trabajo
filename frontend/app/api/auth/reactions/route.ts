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
    return NextResponse.json({ success: true, synced: 0 });
  }

  const ipHash = hashClientIp(clientIp);
  const client = await pool.connect();
  let synced = 0;
  try {
    for (const item of parsed.data.reactions) {
      const existsJob = await client.query('SELECT id FROM jobs WHERE id = $1 LIMIT 1', [item.jobId]);
      if (!existsJob.rows || existsJob.rows.length === 0) continue;

      const existing = await client.query(
        'SELECT id FROM job_reactions WHERE job_id = $1 AND user_id = $2 LIMIT 1',
        [item.jobId, user.id]
      );
      if (existing.rows && existing.rows.length > 0) continue;

      await client.query(
        'INSERT IGNORE INTO job_reactions (job_id, reaction_type, user_id, client_ip_hash, created_at) VALUES ($1, $2, $3, $4, NOW())',
        [item.jobId, item.reactionType, user.id, ipHash]
      );
      synced += 1;
    }
    return NextResponse.json({ success: true, synced });
  } finally {
    client.release();
  }
}
