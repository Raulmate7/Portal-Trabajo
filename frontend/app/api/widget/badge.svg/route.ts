import { NextRequest, NextResponse } from 'next/server';
import pool from '@/lib/db';
import { getTechSalaryTitleFilter, TECH_DETAILS } from '@/lib/salarios';
import { cacheGetJson, cacheSetJson } from '@/lib/redis';
import { getClientIp, vacantesWidgetLimiter } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

const SVG_SANDBOX_CSP = "default-src 'none'; style-src 'unsafe-inline'; sandbox";

function escapeXml(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export async function GET(request: NextRequest) {
  const rl = await vacantesWidgetLimiter.limitAsync(getClientIp(request));
  if (!rl.success) {
    return new NextResponse(null, { status: 429 });
  }

  const { searchParams } = new URL(request.url);
  const rawTech = (searchParams.get('tech') || 'python').toLowerCase().trim().slice(0, 40);
  const safeTech = /^[a-z0-9-]+$/.test(rawTech) ? rawTech : 'python';
  const techInfo = TECH_DETAILS[safeTech];
  const labelText = `Empleo ${techInfo?.label || safeTech.toUpperCase()}`;

  const cacheKey = `widget:badge:v1:${safeTech}`;
  let count = 0;

  try {
    const cached = await cacheGetJson<{ count: number }>(cacheKey).catch(() => null);
    if (cached && typeof cached.count === 'number') {
      count = cached.count;
    } else {
      const client = await pool.connect();
      try {
        const mRes = await client.query(
          `SELECT active_count
           FROM seo_category_metrics
           WHERE route_type IN ('jobs_sector', 'salary')
             AND LOWER(tech_slug) = $1
             AND updated_at >= DATE_SUB(NOW(), INTERVAL 6 HOUR)
           ORDER BY active_count DESC
           LIMIT 1`,
          [safeTech]
        );
        if (mRes.rows?.[0]?.active_count !== undefined) {
          count = Number(mRes.rows[0].active_count || 0);
        } else {
          const titleFilter = getTechSalaryTitleFilter(safeTech, techInfo?.label || safeTech, 1);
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
        await cacheSetJson(cacheKey, { count }, 1800).catch(() => {});
      } finally {
        client.release();
      }
    }
  } catch {
    count = 0;
  }

  const valueText = `${count.toLocaleString('es-ES')} ofertas`;
  const leftWidth = Math.max(88, labelText.length * 7 + 16);
  const rightWidth = Math.max(76, valueText.length * 7 + 18);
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
    <rect x="${leftWidth}" width="${rightWidth}" height="20" fill="#059669"/>
    <rect width="${totalWidth}" height="20" fill="url(#s)"/>
  </g>
  <g fill="#fff" text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" text-rendering="geometricPrecision" font-size="11">
    <text x="${Math.round(leftWidth / 2)}" y="14">${escapeXml(labelText)}</text>
    <text x="${Math.round(leftWidth + rightWidth / 2)}" y="14" font-weight="bold">${escapeXml(valueText)}</text>
  </g>
</svg>`;

  return new NextResponse(svg, {
    status: 200,
    headers: {
      'Content-Type': 'image/svg+xml; charset=utf-8',
      'Cache-Control': 'public, max-age=1800, s-maxage=1800, stale-while-revalidate=600',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': SVG_SANDBOX_CSP,
    },
  });
}
