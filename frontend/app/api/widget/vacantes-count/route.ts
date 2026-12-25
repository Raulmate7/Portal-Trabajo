import { NextRequest, NextResponse } from 'next/server';
import pool from '@/lib/db';
import { execLocalRedisCommands, vacantesWidgetLimiter, getClientIp } from '@/lib/rate-limit';
import { getTechSalaryTitleFilter, TECH_DETAILS } from '@/lib/salarios';
import { ACTIVE_MODERATED_JOB_SQL } from '@/lib/jobFiltersSql';
import { resolveTechTaxonomy } from '@/lib/techTaxonomy';
import { cacheGetJson, cacheSetJson } from '@/lib/redis';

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
  const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
  };
  const ip = getClientIp(req as any);
  const rateLimit = await vacantesWidgetLimiter.limitAsync(ip);
  if (!rateLimit.success) {
    return NextResponse.json({ error: 'Too many requests' }, { status: 429, headers: corsHeaders });
  }

  const rawReferer = req.headers.get('referer') || '';
  if (rawReferer) {
    try {
      const refHost = new URL(rawReferer).hostname.toLowerCase().slice(0, 120);
      const redisUrl = process.env.REDIS_URL;
      if (redisUrl && refHost) {
        const dayKey = `widget:ref:${new Date().toISOString().slice(0, 10)}`;
        await execLocalRedisCommands(redisUrl, [
          ['HINCRBY', dayKey, refHost, '1'],
          ['EXPIRE', dayKey, '2592000'],
        ]).catch(() => {});
      }
    } catch {}
  }

  const { searchParams } = new URL(req.url);
  const rawTechInput = (searchParams.get('tech') || '').toLowerCase().trim().slice(0, 40);
  if (rawTechInput) {
    const tax = resolveTechTaxonomy(rawTechInput);
    const rawTech = tax?.salariesSlug || tax?.canonicalSlug || rawTechInput;
    if (!TECH_DETAILS[rawTech]) {
      return NextResponse.json(
        { error: 'Tecnología no soportada' },
        { status: 400, headers: corsHeaders }
      );
    }
    const techCacheKey = `widget:tech_count:v1:${rawTech}`;
    const techCached = await cacheGetJson<{
      tech: string;
      count: number;
      averageSalaryEur: number | null;
      updatedAt: string;
    }>(techCacheKey).catch(() => null);
    if (techCached) {
      return NextResponse.json(techCached, {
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
      const techInfo = TECH_DETAILS[rawTech];
      let count = 0;
      let averageSalaryEur: number | null = null;
      const mRes = await client.query(
        `SELECT active_count, salary_avg
         FROM seo_category_metrics
         WHERE route_type IN ('jobs_sector', 'salary')
           AND LOWER(tech_slug) = $1
           AND city_slug IS NULL
           AND seniority_slug IS NULL
           AND updated_at >= DATE_SUB(NOW(), INTERVAL 6 HOUR)
         ORDER BY active_count DESC
         LIMIT 1`,
        [rawTech]
      );
      if (mRes.rows?.[0]) {
        count = Number(mRes.rows[0].active_count || 0);
        averageSalaryEur = mRes.rows[0].salary_avg !== null ? Number(mRes.rows[0].salary_avg) : null;
      } else {
        const titleFilter = getTechSalaryTitleFilter(rawTech, techInfo?.label || rawTech, 1);
        const countRes = await client.query(
          `SELECT COUNT(*) AS total
           FROM jobs
           WHERE is_active = TRUE
             AND (moderation_status IS NULL OR moderation_status NOT IN ('pending_ai','flagged_ai','manual_rejected'))
             AND ${titleFilter.clause}`,
          titleFilter.params
        );
        count = Number(countRes.rows?.[0]?.total || 0);
      }
      const payload = {
        tech: rawTech,
        count,
        averageSalaryEur,
        updatedAt: new Date().toISOString(),
      };
      await cacheSetJson(techCacheKey, payload, 1800).catch(() => {});
      return NextResponse.json(payload, {
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, OPTIONS',
          'Cache-Control': 'public, max-age=1800, s-maxage=1800',
          'X-Cache': 'MISS',
        },
      });
    } catch (error) {
      console.error('Error fetching widget tech count:', error);
      return NextResponse.json({ error: 'Database error' }, { status: 500, headers: corsHeaders });
    } finally {
      client.release();
    }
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
          AND city_slug IS NULL
          AND seniority_slug IS NULL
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
          SUM(CASE WHEN title LIKE '%java%' AND title NOT LIKE '%javascript%' THEN 1 ELSE 0 END) as java,
          SUM(CASE WHEN title LIKE '%devops%' OR category = 'Cloud & DevOps' THEN 1 ELSE 0 END) as devops
        FROM jobs
        WHERE ${ACTIVE_MODERATED_JOB_SQL}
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
    return NextResponse.json({ error: 'Database error' }, { status: 500, headers: corsHeaders });
  } finally {
    client.release();
  }
}
