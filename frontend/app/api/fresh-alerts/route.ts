import pool from '@/lib/db';
import { NextRequest, NextResponse } from 'next/server';
import { execLocalRedisCommands, freshAlertsLimiter, getClientIp } from '@/lib/rate-limit';
import { escapeLikePattern } from '@/lib/sqlUtils';

export const dynamic = 'force-dynamic';

const freshAlertsCache = new Map<string, { count: number; expiresAt: number }>();
const CACHE_TTL_SEC = 60;

async function readSharedFreshCount(cacheKey: string): Promise<number | null> {
  const redisUrl = process.env.REDIS_URL;
  if (redisUrl) {
    try {
      const [raw] = await execLocalRedisCommands(redisUrl, [
        ['GET', `fresh_alerts:count:${cacheKey}`],
      ]);
      if (raw !== null && raw !== undefined && /^\d+$/.test(String(raw))) {
        return Number(raw);
      }
    } catch {}
  }
  const cached = freshAlertsCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.count;
  }
  return null;
}

async function writeSharedFreshCount(cacheKey: string, count: number): Promise<void> {
  const now = Date.now();
  if (freshAlertsCache.size > 500) {
    for (const [k, v] of freshAlertsCache.entries()) {
      if (v.expiresAt <= now) freshAlertsCache.delete(k);
    }
  }
  freshAlertsCache.set(cacheKey, { count, expiresAt: now + CACHE_TTL_SEC * 1000 });

  const redisUrl = process.env.REDIS_URL;
  if (redisUrl) {
    try {
      await execLocalRedisCommands(redisUrl, [
        ['SET', `fresh_alerts:count:${cacheKey}`, String(count), 'EX', String(CACHE_TTL_SEC)],
      ]);
    } catch {}
  }
}

export async function GET(req: NextRequest) {
  const ip = getClientIp(req as any);
  const rateLimit = await freshAlertsLimiter.limitAsync(ip);
  if (!rateLimit.success) {
    return NextResponse.json({ error: 'Too many requests' }, { status: 429 });
  }

  const { searchParams } = new URL(req.url);
  const keywordsParam = searchParams.get('keywords') || '';

  // SEC-030: Limitar a máximo 5 keywords limpias de entre 2 y 30 caracteres
  const kws = Array.from(
    new Set(
      keywordsParam
        .split(',')
        .map((k) => k.trim().toLowerCase())
        .filter((k) => k.length >= 2 && k.length <= 30 && /^[\p{L}\p{N}.+#\s-]+$/u.test(k))
    )
  ).slice(0, 5);

  if (kws.length === 0) {
    return NextResponse.json(
      { count: 0 },
      { headers: { 'Cache-Control': 'public, max-age=60' } }
    );
  }

  const cacheKey = kws.slice().sort().join('|');
  const cachedCount = await readSharedFreshCount(cacheKey);
  if (cachedCount !== null) {
    return NextResponse.json(
      { count: cachedCount, cached: true },
      { headers: { 'Cache-Control': 'public, max-age=60' } }
    );
  }

  try {
    const keywordConditions = kws.map((_, i) => `title LIKE $${i + 1} ESCAPE '\\\\'`).join(' OR ');
    const query = `
      SELECT COUNT(*) as count
      FROM jobs
      WHERE created_at > NOW() - INTERVAL 2 HOUR
        AND is_active = TRUE
        AND (${keywordConditions})
    `;

    const res = await pool.query(
      query,
      kws.map((k) => `%${escapeLikePattern(k)}%`)
    );
    const count = parseInt(res.rows[0]?.count || '0', 10);

    await writeSharedFreshCount(cacheKey, count);

    return NextResponse.json(
      { count },
      { headers: { 'Cache-Control': 'public, max-age=60' } }
    );
  } catch (e: any) {
    console.error('Error in fresh-alerts API:', e);
    return NextResponse.json({ error: 'Error al consultar las alertas recientes' }, { status: 500 });
  }
}
