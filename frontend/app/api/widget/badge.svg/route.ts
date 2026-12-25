import { NextRequest, NextResponse } from 'next/server';
import pool from '@/lib/db';
import { DISPLAY_CITIES, getTechSalaryTitleFilter, REMOTE_JOB_MATCH_SQL, TECH_DETAILS } from '@/lib/salarios';
import { resolveTechTaxonomy } from '@/lib/techTaxonomy';
import { escapeLikePattern } from '@/lib/sqlUtils';
import { cacheGetJson, cacheSetJson } from '@/lib/redis';
import { execLocalRedisCommands, getClientIp, vacantesWidgetLimiter } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

const SVG_SANDBOX_CSP = "default-src 'none'; style-src 'unsafe-inline'; sandbox";

const BADGE_COLORS: Record<string, string> = {
  emerald: '#059669',
  cobalt: '#1d4ed8',
  slate: '#475569',
};

function escapeXml(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function estimateVerdanaWidthPx(text: string): number {
  let width = 0;
  for (const ch of text) {
    if (/[WM@#%&]/.test(ch)) width += 9.5;
    else if (/[A-Z]/.test(ch)) width += 7.8;
    else if (/[ilI1!.,:;'|()\[\] ]/.test(ch)) width += 3.8;
    else if (/[mw]/.test(ch)) width += 9.0;
    else width += 6.5;
  }
  return Math.ceil(width);
}

export async function GET(request: NextRequest) {
  const rl = await vacantesWidgetLimiter.limitAsync(getClientIp(request));
  if (!rl.success) {
    return new NextResponse(null, { status: 429 });
  }

  const rawReferer = request.headers.get('referer') || '';
  if (rawReferer) {
    try {
      const refHost = new URL(rawReferer).hostname.toLowerCase().slice(0, 120);
      const redisUrl = process.env.REDIS_URL;
      if (redisUrl && refHost) {
        const dayKey = `widget:badge_ref:${new Date().toISOString().slice(0, 10)}`;
        await execLocalRedisCommands(redisUrl, [
          ['HINCRBY', dayKey, refHost, '1'],
          ['EXPIRE', dayKey, '2592000'],
        ]).catch(() => {});
      }
    } catch {}
  }

  const { searchParams } = new URL(request.url);
  const rawTechInput = (searchParams.get('tech') || 'python').toLowerCase().trim().slice(0, 40);
  const tax = resolveTechTaxonomy(rawTechInput);
  const canonicalTech = tax?.salariesSlug || tax?.canonicalSlug || rawTechInput;
  const safeTech = canonicalTech && TECH_DETAILS[canonicalTech] ? canonicalTech : 'python';

  const rawCity = (searchParams.get('city') || '').toLowerCase().trim().slice(0, 40);
  const safeCity = rawCity && DISPLAY_CITIES[rawCity] ? rawCity : '';

  const rawColor = (searchParams.get('color') || 'emerald').toLowerCase().trim();
  const rightFill = BADGE_COLORS[rawColor] || BADGE_COLORS.emerald;

  const techInfo = TECH_DETAILS[safeTech];
  const labelText = safeCity
    ? `Empleo ${techInfo.label} · ${DISPLAY_CITIES[safeCity].label}`
    : `Empleo ${techInfo.label}`;

  const cacheKey = `widget:badge:v2:${safeTech}:${safeCity || 'all'}`;
  let count: number | null = null;
  let hasError = false;

  try {
    const cached = await cacheGetJson<{ count: number }>(cacheKey).catch(() => null);
    if (cached && typeof cached.count === 'number') {
      count = cached.count;
    } else {
      const client = await pool.connect();
      try {
        if (!safeCity) {
          const mRes = await client.query(
            `SELECT active_count
             FROM seo_category_metrics
             WHERE route_type IN ('jobs_sector', 'salary')
               AND LOWER(tech_slug) = $1
               AND city_slug IS NULL
               AND seniority_slug IS NULL
               AND updated_at >= DATE_SUB(NOW(), INTERVAL 6 HOUR)
             ORDER BY active_count DESC
             LIMIT 1`,
            [safeTech]
          );
          if (mRes.rows?.[0]?.active_count !== undefined) {
            count = Number(mRes.rows[0].active_count || 0);
          }
        }
        if (count === null) {
          const titleFilter = getTechSalaryTitleFilter(safeTech, techInfo?.label || safeTech, 1);
          const params: string[] = [...titleFilter.params];
          let citySql = '';
          if (safeCity === 'remoto') {
            citySql = ` AND ${REMOTE_JOB_MATCH_SQL}`;
          } else if (safeCity) {
            citySql = ` AND location ILIKE $${titleFilter.nextParamIndex} ESCAPE '\\\\'`;
            params.push(`%${escapeLikePattern(DISPLAY_CITIES[safeCity].label)}%`);
          }
          const countRes = await client.query(
            `SELECT COUNT(*) AS total
             FROM jobs
             WHERE is_active = TRUE
               AND (moderation_status IS NULL OR moderation_status NOT IN ('pending_ai','flagged_ai','manual_rejected'))
               AND ${titleFilter.clause}
               ${citySql}`,
            params
          );
          count = Number(countRes.rows?.[0]?.total || 0);
        }
        await cacheSetJson(cacheKey, { count }, 1800).catch(() => {});
      } finally {
        client.release();
      }
    }
  } catch {
    hasError = true;
    count = null;
  }

  const valueText = hasError || count === null ? 'N/D' : `${count.toLocaleString('es-ES')} ofertas`;
  const leftWidth = Math.max(88, estimateVerdanaWidthPx(labelText) + 18);
  const rightWidth = Math.max(64, estimateVerdanaWidthPx(valueText) + 18);
  const totalWidth = leftWidth + rightWidth;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${totalWidth}" height="20" role="img" aria-label="${escapeXml(labelText)}: ${escapeXml(valueText)}">
  <linearGradient id="s" x2="0" y2="100%">
    <stop offset="0" stop-color="#bbb" stop-opacity=".1"/>
    <stop offset="1" stop-opacity=".1"/>
  </linearGradient>
  <clipPath id="r">
    <rect width="${totalWidth}" height="20" rx="3" fill="#fff"/>
  </clipPath>
  <g clip-path="url(#r)">
    <rect width="${leftWidth}" height="20" fill="#1e293b"/>
    <rect x="${leftWidth}" width="${rightWidth}" height="20" fill="${hasError ? '#64748b' : rightFill}"/>
    <rect width="${totalWidth}" height="20" fill="url(#s)"/>
  </g>
  <g fill="#fff" text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" text-rendering="geometricPrecision" font-size="11">
    <text x="${Math.round(leftWidth / 2)}" y="14">${escapeXml(labelText)}</text>
    <text x="${Math.round(leftWidth + rightWidth / 2)}" y="14" font-weight="bold">${escapeXml(valueText)}</text>
  </g>
</svg>`;

  return new NextResponse(svg, {
    status: hasError ? 503 : 200,
    headers: {
      'Content-Type': 'image/svg+xml; charset=utf-8',
      'Cache-Control': hasError
        ? 'public, max-age=60, s-maxage=60'
        : 'public, max-age=1800, s-maxage=1800, stale-while-revalidate=600',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': SVG_SANDBOX_CSP,
    },
  });
}
