import { NextRequest, NextResponse } from 'next/server';
import {
  calculateSalaryStats,
  canonicalizeSalaryQuery,
  getPrecomputedTechSalaryMap,
  TECH_DETAILS,
  type SalaryData,
} from '@/lib/salarios';
import { escapeCsvCell } from '@/lib/paymentsLedgerPure';
import { execLocalRedisCommands, salariosLimiter, getClientIp } from '@/lib/rate-limit';
import { cacheGetJson, cacheSetJson } from '@/lib/redis';

export const dynamic = 'force-dynamic';

function buildSalariosCorsHeaders(): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  };
}

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: buildSalariosCorsHeaders(),
  });
}

export async function GET(request: NextRequest) {
  const clientIp = getClientIp(request);
  const rateLimit = await salariosLimiter.limitAsync(clientIp);
  const corsHeaders = buildSalariosCorsHeaders();

  if (!rateLimit.success) {
    return NextResponse.json(
      { error: 'Demasiadas consultas de salarios. Por favor, espera un minuto.' },
      { status: 429, headers: corsHeaders }
    );
  }

  const { searchParams } = new URL(request.url);
  const summaryMode = (searchParams.get('summary') || '').toLowerCase().trim();
  const formatMode = (searchParams.get('format') || 'json').toLowerCase().trim();
  const tech = (searchParams.get('tech') || '').slice(0, 50).trim();
  const rawLocation = searchParams.get('location') ?? searchParams.get('city') ?? '';
  const location = rawLocation.slice(0, 50).trim();
  const experience = (searchParams.get('experience') || '').slice(0, 50).trim();

  try {
    if (summaryMode === 'all') {
      const summaryCacheKey = 'salarios:summary:all:v1';
      let rows = await cacheGetJson<Array<{
        slug: string;
        label: string;
        count: number;
        average: number | null;
        median: number | null;
        p25: number | null;
        p75: number | null;
        min: number | null;
        max: number | null;
      }>>(summaryCacheKey);
      const cacheStatus: 'HIT' | 'MISS' = rows ? 'HIT' : 'MISS';

      if (!rows) {
        const slugs = Object.keys(TECH_DETAILS);
        const precomputed = await getPrecomputedTechSalaryMap(slugs);
        rows = await Promise.all(
          slugs.map(async (slug) => {
            const info = TECH_DETAILS[slug];
            const stats =
              precomputed[slug] ??
              (await calculateSalaryStats(slug, '', '').catch(() => ({
                count: 0,
                average: null,
                median: null,
                min: null,
                max: null,
                p25: null,
                p75: null,
              })));
            return {
              slug,
              label: info.label,
              count: stats.count ?? 0,
              average: stats.average ?? null,
              median: stats.median ?? null,
              p25: stats.p25 ?? null,
              p75: stats.p75 ?? null,
              min: stats.min ?? null,
              max: stats.max ?? null,
            };
          })
        );
        await cacheSetJson(summaryCacheKey, rows, 1800).catch(() => {});
      }

      if (formatMode === 'csv') {
        const header = ['tecnologia', 'slug', 'ofertas', 'media_eur', 'mediana_eur', 'p25_eur', 'p75_eur', 'min_eur', 'max_eur'];
        const csvLines = [
          header.join(','),
          ...rows.map((r) =>
            [
              escapeCsvCell(r.label),
              escapeCsvCell(r.slug),
              escapeCsvCell(r.count),
              escapeCsvCell(r.average ?? ''),
              escapeCsvCell(r.median ?? ''),
              escapeCsvCell(r.p25 ?? ''),
              escapeCsvCell(r.p75 ?? ''),
              escapeCsvCell(r.min ?? ''),
              escapeCsvCell(r.max ?? ''),
            ].join(',')
          ),
        ];
        return new NextResponse('\uFEFF' + csvLines.join('\r\n'), {
          status: 200,
          headers: {
            ...corsHeaders,
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': 'attachment; filename="salarios-it-espana-2026.csv"',
            'Cache-Control': 'public, max-age=600, s-maxage=1800',
            'X-Cache': cacheStatus,
          },
        });
      }

      return NextResponse.json(
        { count: rows.length, generatedAt: new Date().toISOString(), technologies: rows },
        {
          headers: {
            ...corsHeaders,
            'Cache-Control': 'public, max-age=600, s-maxage=1800',
            'X-Cache': cacheStatus,
          },
        }
      );
    }

    const { cleanTech, cleanLocation, cleanExperience, cacheKey } = canonicalizeSalaryQuery(
      tech,
      location,
      experience
    );
    const redisUrl = process.env.REDIS_URL;
    let cacheStatus: 'HIT' | 'MISS' = 'MISS';
    let stats: SalaryData | null = null;
    if (redisUrl) {
      try {
        const [cachedRaw] = await execLocalRedisCommands(redisUrl, [['GET', cacheKey]]);
        if (typeof cachedRaw === 'string' && cachedRaw) {
          cacheStatus = 'HIT';
          stats = JSON.parse(cachedRaw) as SalaryData;
        }
      } catch {}
    }

    if (!stats) {
      stats = await calculateSalaryStats(cleanTech, cleanLocation, cleanExperience);
    }

    if (formatMode === 'csv') {
      const header = ['tecnologia', 'ubicacion', 'experiencia', 'ofertas', 'media_eur', 'mediana_eur', 'p25_eur', 'p75_eur', 'min_eur', 'max_eur'];
      const csvLines = [
        header.join(','),
        [
          escapeCsvCell(cleanTech || 'all'),
          escapeCsvCell(cleanLocation || 'espana'),
          escapeCsvCell(cleanExperience || 'all'),
          escapeCsvCell(stats.count ?? 0),
          escapeCsvCell(stats.average ?? ''),
          escapeCsvCell(stats.median ?? ''),
          escapeCsvCell(stats.p25 ?? ''),
          escapeCsvCell(stats.p75 ?? ''),
          escapeCsvCell(stats.min ?? ''),
          escapeCsvCell(stats.max ?? ''),
        ].join(','),
      ];
      const safeName = `salarios-${cleanTech || 'it'}-${cleanLocation || 'espana'}.csv`.replace(/[^a-z0-9._-]/gi, '-');
      return new NextResponse('\uFEFF' + csvLines.join('\r\n'), {
        status: 200,
        headers: {
          ...corsHeaders,
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="${safeName}"`,
          'Cache-Control': 'public, max-age=600, s-maxage=1800',
          'X-Cache': cacheStatus,
        },
      });
    }

    return NextResponse.json(stats, {
      headers: {
        ...corsHeaders,
        'Cache-Control': 'public, max-age=600, s-maxage=1800',
        'X-Cache': cacheStatus,
      },
    });
  } catch (error) {
    console.error('Error in GET /api/salarios:', error);
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500, headers: corsHeaders });
  }
}
