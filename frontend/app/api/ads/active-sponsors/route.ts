import { NextRequest, NextResponse } from 'next/server';
import pool from '@/lib/db';
import { execLocalRedisCommands, jobsApiLimiter, getClientIp } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

export interface ActiveDisplaySponsor {
  id: number;
  companyName: string;
  headline: string;
  description: string;
  ctaText: string;
  targetUrl: string;
  slotType: string;
}

const REDIS_SPONSORS_KEY = 'cache:ads:active_sponsors:v1';

/**
 * M03-047: Lista cacheada en Redis (TTL 5 min) de patrocinadores Display directos activos (79€/mes).
 */
export async function GET(request: NextRequest) {
  const rl = await jobsApiLimiter.limitKeyAsync(`ads_sponsors:${getClientIp(request)}`);
  if (!rl.success) {
    return NextResponse.json({ sponsors: [] }, { status: 429 });
  }

  try {
    const redisUrl = process.env.REDIS_URL;
    if (redisUrl) {
      try {
        const [cachedRaw] = await execLocalRedisCommands(redisUrl, [['GET', REDIS_SPONSORS_KEY]]);
        if (typeof cachedRaw === 'string' && cachedRaw) {
          return NextResponse.json({ sponsors: JSON.parse(cachedRaw) });
        }
      } catch {}
    }

    const client = await pool.connect();
    let sponsors: ActiveDisplaySponsor[] = [];
    try {
      const res = await client
        .query(
          `SELECT id, company_name, headline, description, cta_text, target_url, slot_type
           FROM display_sponsors
           WHERE status = 'activo'
             AND (expires_at IS NULL OR expires_at > NOW())
           ORDER BY id DESC
           LIMIT 20`
        )
        .catch(() => ({ rows: [] as any[] }));

      sponsors = (res.rows || []).map((r: any) => ({
        id: Number(r.id),
        companyName: String(r.company_name || 'Marca'),
        headline: String(r.headline || ''),
        description: String(r.description || ''),
        ctaText: String(r.cta_text || 'Ver más'),
        targetUrl: String(r.target_url || ''),
        slotType: String(r.slot_type || 'all'),
      }));
    } finally {
      client.release();
    }

    if (redisUrl) {
      await execLocalRedisCommands(redisUrl, [
        ['SET', REDIS_SPONSORS_KEY, JSON.stringify(sponsors), 'EX', '300'],
      ]).catch(() => {});
    }

    return NextResponse.json({ sponsors });
  } catch {
    return NextResponse.json({ sponsors: [] });
  }
}
