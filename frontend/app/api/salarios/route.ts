import { NextRequest, NextResponse } from 'next/server';
import { calculateSalaryStats } from '@/lib/salarios';
import { execLocalRedisCommands, salariosLimiter, getClientIp } from '@/lib/rate-limit';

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
  const tech = (searchParams.get('tech') || '').slice(0, 50).trim();
  const rawLocation = searchParams.get('location') ?? searchParams.get('city') ?? '';
  const location = rawLocation.slice(0, 50).trim();
  const experience = (searchParams.get('experience') || '').slice(0, 50).trim();

  try {
    const cacheKey = `salarios:stats:v1:${tech.toLowerCase()}:${location.toLowerCase()}:${experience.toLowerCase()}`;
    const redisUrl = process.env.REDIS_URL;
    let cacheStatus: 'HIT' | 'MISS' = 'MISS';
    if (redisUrl) {
      try {
        const [cachedRaw] = await execLocalRedisCommands(redisUrl, [['GET', cacheKey]]);
        if (typeof cachedRaw === 'string' && cachedRaw) {
          cacheStatus = 'HIT';
          return NextResponse.json(JSON.parse(cachedRaw), {
            headers: {
              ...corsHeaders,
              'Cache-Control': 'public, max-age=600, s-maxage=1800',
              'X-Cache': cacheStatus,
            },
          });
        }
      } catch {}
    }

    const stats = await calculateSalaryStats(tech, location, experience);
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
