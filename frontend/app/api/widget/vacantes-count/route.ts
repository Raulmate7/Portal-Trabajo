import { NextRequest, NextResponse } from 'next/server';
import pool from '@/lib/db';
import { execLocalRedisCommands, vacantesWidgetLimiter, getClientIp } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

interface WidgetVacancyData {
  python: number;
  react: number;
  nodejs: number;
  java: number;
  devops: number;
}

const REDIS_CACHE_KEY = 'widget:vacantes_count:v1';
const CACHE_TTL_SEC = 1800; // 30 minutos
let cachedWidgetData: { data: WidgetVacancyData; expiresAt: number } | null = null;

// Soporte explícito de CORS preflight para sitios autorizados a incrustar el widget (Vector 34)
export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '86400',
    },
  });
}

async function readSharedWidgetCache(): Promise<WidgetVacancyData | null> {
  const redisUrl = process.env.REDIS_URL;
  if (redisUrl) {
    try {
      const [raw] = await execLocalRedisCommands(redisUrl, [['GET', REDIS_CACHE_KEY]]);
      if (typeof raw === 'string' && raw) {
        return JSON.parse(raw) as WidgetVacancyData;
      }
    } catch {}
  }
  const now = Date.now();
  if (cachedWidgetData && cachedWidgetData.expiresAt > now) {
    return cachedWidgetData.data;
  }
  return null;
}

async function writeSharedWidgetCache(data: WidgetVacancyData): Promise<void> {
  cachedWidgetData = { data, expiresAt: Date.now() + CACHE_TTL_SEC * 1000 };
  const redisUrl = process.env.REDIS_URL;
  if (redisUrl) {
    try {
      await execLocalRedisCommands(redisUrl, [
        ['SET', REDIS_CACHE_KEY, JSON.stringify(data), 'EX', String(CACHE_TTL_SEC)],
      ]);
    } catch {}
  }
}

export async function GET(req: NextRequest) {
  const ip = getClientIp(req as any);
  const rateLimit = await vacantesWidgetLimiter.limitAsync(ip);
  if (!rateLimit.success) {
    return NextResponse.json({ error: 'Too many requests' }, { status: 429 });
  }

  const rawReferer = req.headers.get('referer') || '';
  if (rawReferer) {
    const sanitizedReferer = rawReferer.replace(/[\r\n\x00-\x1f\x7f-\x9f]/g, '').slice(0, 150);
    console.log(`Widget cargado desde referer: ${sanitizedReferer}`);
  }

  const cached = await readSharedWidgetCache();
  if (cached) {
    return NextResponse.json(cached, {
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, OPTIONS',
        'Cache-Control': 'public, max-age=1800, s-maxage=1800, stale-while-revalidate=600',
        'X-Cache': 'HIT',
      },
    });
  }

  const client = await pool.connect();
  try {
    // Intentar leer métricas precalculadas en seo_category_metrics primero para evitar full-scan LIKE sobre jobs
    let data: WidgetVacancyData | null = null;
    try {
      const metricsRes = await client.query(`
        SELECT tech_slug, active_count
        FROM seo_category_metrics
        WHERE route_type = 'jobs_sector'
          AND tech_slug IN ('python', 'react', 'node', 'java', 'cloud', 'devops')
      `);
      const bySlug = new Map<string, number>();
      for (const r of metricsRes.rows || []) {
        bySlug.set(String(r.tech_slug || ''), Number(r.active_count || 0));
      }
      if (bySlug.size >= 3) {
        data = {
          python: bySlug.get('python') || 0,
          react: bySlug.get('react') || 0,
          nodejs: bySlug.get('node') || 0,
          java: bySlug.get('java') || 0,
          devops: bySlug.get('devops') || bySlug.get('cloud') || 0,
        };
      }
    } catch {}

    if (!data) {
      const res = await client.query(`
        SELECT
          SUM(CASE WHEN title LIKE '%python%' OR category = 'Data & AI' THEN 1 ELSE 0 END) as python,
          SUM(CASE WHEN title LIKE '%react%' OR category = 'Frontend' THEN 1 ELSE 0 END) as react,
          SUM(CASE WHEN title LIKE '%node%' OR category = 'Backend' THEN 1 ELSE 0 END) as nodejs,
          SUM(CASE WHEN title LIKE '%java%' THEN 1 ELSE 0 END) as java,
          SUM(CASE WHEN title LIKE '%devops%' OR category = 'Cloud & DevOps' THEN 1 ELSE 0 END) as devops
        FROM jobs
        WHERE is_active = TRUE
      `);

      const row = res.rows[0] || {};
      data = {
        python: parseInt(row.python || '0', 10),
        react: parseInt(row.react || '0', 10),
        nodejs: parseInt(row.nodejs || '0', 10),
        java: parseInt(row.java || '0', 10),
        devops: parseInt(row.devops || '0', 10),
      };
    }

    await writeSharedWidgetCache(data);

    return NextResponse.json(data, {
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, OPTIONS',
        'Cache-Control': 'public, max-age=1800, s-maxage=1800',
        'X-Cache': 'MISS',
      },
    });
  } catch (error) {
    console.error('Error fetching widget vacancy counts:', error);
    if (cachedWidgetData?.data) {
      return NextResponse.json(
        { ...cachedWidgetData.data, stale: true },
        {
          headers: {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'GET, OPTIONS',
            'Cache-Control': 'public, max-age=300',
            'X-Cache': 'STALE',
          },
        }
      );
    }
    return NextResponse.json({ error: 'Database error' }, { status: 500 });
  } finally {
    client.release();
  }
}
