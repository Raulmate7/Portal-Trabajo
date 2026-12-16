import { NextRequest, NextResponse } from 'next/server';
import pool from '@/lib/db';
import { buildJobFiltersWhere, getJobs, getJobsByIds } from '@/lib/jobs';
import { ACTIVE_MODERATED_JOB_SQL } from '@/lib/jobFiltersSql';
import { execLocalRedisCommands, getClientIp, jobsApiLimiter, rateLimitResponse } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

const ALLOWED_MODALITIES = new Set(['remoto', 'hibrido', 'presencial']);
const ALLOWED_DATE_RANGES = new Set(['24h', 'week', 'month']);
const ALLOWED_EXPERIENCE = new Set(['junior', 'mid', 'senior']);

export async function GET(request: NextRequest) {
  const clientIp = getClientIp(request);
  const rateLimit = await jobsApiLimiter.limitAsync(clientIp);

  if (!rateLimit.success) {
    return rateLimitResponse(rateLimit, 'Demasiadas solicitudes. Por favor, espera un momento.');
  }

  const { searchParams } = new URL(request.url);
  const rawIds = searchParams.get('ids');
  if (rawIds) {
    const idList = rawIds
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length > 0 && s.length <= 64)
      .slice(0, 50);
    try {
      const jobs = await getJobsByIds(idList);
      return NextResponse.json(jobs, {
        headers: { 'Cache-Control': 'private, no-store' },
      });
    } catch (error) {
      console.error('Error in GET /api/jobs?ids=:', error);
      return NextResponse.json({ error: 'Error al consultar las ofertas' }, { status: 500 });
    }
  }

  // Modo ligero countOnly=1 para previsualización de alertas en /mi-perfil y SubscribeForm (M02-028)
  if (searchParams.get('countOnly') === '1') {
    const rawTechs = (searchParams.get('techs') || '').slice(0, 200);
    const techs = rawTechs
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
      .slice(0, 10);
    const remoteOnly = searchParams.get('remote') === '1';
    const op = searchParams.get('op') === 'AND' ? 'AND' : 'OR';
    const minSalaryPreview = Math.max(0, Math.min(250000, parseInt(searchParams.get('min_salary') || '0', 10) || 0));

    const cacheKey = `alerts:preview_count:v1:${op}:${remoteOnly ? 1 : 0}:${minSalaryPreview}:${techs.slice().sort().join(',')}`;
    const localRedisUrl = process.env.REDIS_URL || process.env.LOCAL_REDIS_URL || 'redis://127.0.0.1:6379';
    try {
      const [cached] = await execLocalRedisCommands(localRedisUrl, [['GET', cacheKey]]);
      if (typeof cached === 'string' && cached) {
        return NextResponse.json(JSON.parse(cached), {
          headers: { 'Cache-Control': 'public, max-age=120, s-maxage=300' },
        });
      }
    } catch {}

    const client = await pool.connect();
    try {
      const conds: string[] = [ACTIVE_MODERATED_JOB_SQL, 'created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY)'];
      const params: unknown[] = [];
      let pIdx = 1;

      if (remoteOnly) {
        conds.push(`(work_mode = 'remote' OR LOWER(location) LIKE '%remoto%' OR LOWER(location) LIKE '%remote%' OR LOWER(location) LIKE '%teletrabajo%')`);
      }
      if (minSalaryPreview > 0) {
        conds.push(`COALESCE(salary_min_eur, salary_min, 0) >= $${pIdx}`);
        params.push(minSalaryPreview);
        pIdx++;
      }
      if (techs.length > 0) {
        const subConds: string[] = [];
        for (const t of techs) {
          const w = buildJobFiltersWhere({ query: t }, pIdx, false, false, true);
          // Reutilizar búsqueda robusta de cada token individualmente
          const clause = w.whereSql.replace(/AND COALESCE\(moderation_status[\s\S]*$/, '').trim().replace(/^AND\s+/, '');
          if (clause) {
            subConds.push(`(${clause})`);
            params.push(...w.params);
            pIdx = w.nextIndex;
          }
        }
        if (subConds.length > 0) {
          conds.push(`(${subConds.join(op === 'AND' ? ' AND ' : ' OR ')})`);
        }
      }
      const countSql = `SELECT COUNT(*)::int AS count FROM jobs WHERE ${conds.join(' AND ')}`;
      const res = await client.query(countSql, params);
      const count = Number(res.rows?.[0]?.count || 0);
      const payload = { count, windowDays: 7, operator: op, remoteOnly };
      try {
        await execLocalRedisCommands(localRedisUrl, [['SET', cacheKey, JSON.stringify(payload), 'EX', '300']]);
      } catch {}
      return NextResponse.json(payload, {
        headers: { 'Cache-Control': 'public, max-age=120, s-maxage=300' },
      });
    } catch (error) {
      console.error('Error in GET /api/jobs?countOnly=1:', error);
      return NextResponse.json({ count: 0, windowDays: 7, operator: op, remoteOnly });
    } finally {
      client.release();
    }
  }

  const rawQ = searchParams.get('q');
  const q = rawQ ? rawQ.slice(0, 100).trim() : undefined;

  const rawLocation = searchParams.get('location') ?? searchParams.get('ubicacion');
  const location = rawLocation ? rawLocation.slice(0, 100).trim() : undefined;

  const minSalaryStr = searchParams.get('min_salary');
  const parsedSalary = minSalaryStr ? parseInt(minSalaryStr, 10) : undefined;
  const minSalary = parsedSalary && !isNaN(parsedSalary) && parsedSalary >= 0 && parsedSalary <= 1000000
    ? parsedSalary
    : undefined;

  const rawModality = (searchParams.get('modality') || '').slice(0, 50).trim().toLowerCase();
  const modality = ALLOWED_MODALITIES.has(rawModality) ? rawModality : undefined;

  const rawDateRange = (searchParams.get('date_range') || '').slice(0, 20).trim().toLowerCase();
  const dateRange = ALLOWED_DATE_RANGES.has(rawDateRange) ? rawDateRange : undefined;

  const rawExperience = (searchParams.get('experience') || '').slice(0, 50).trim().toLowerCase();
  const experience = ALLOWED_EXPERIENCE.has(rawExperience) ? rawExperience : undefined;

  const withSalary = searchParams.get('with_salary') === '1';
  const sort = searchParams.get('sort') === 'salary' ? 'salary' : 'recent';
  const lang = searchParams.get('lang') === 'en' ? 'en' : 'es';
  const withMeta = searchParams.get('meta') === '1';

  const pageStr = searchParams.get('page');
  let page = pageStr ? parseInt(pageStr, 10) : 1;
  if (isNaN(page) || page < 1) page = 1;
  if (page > 50) page = 50;

  const rawCursorDate = searchParams.get('before_created_at');
  const beforeCreatedAt = rawCursorDate && /^\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}:\d{2}/.test(rawCursorDate)
    ? rawCursorDate.slice(0, 32)
    : undefined;
  const rawCursorId = searchParams.get('before_id');
  const beforeId = rawCursorId ? rawCursorId.slice(0, 64).trim() : undefined;

  try {
    const queryLimit = withMeta ? 21 : 20;
    const rows = await getJobs({
      query: q,
      location,
      minSalary,
      withSalary,
      sort,
      modality,
      dateRange,
      experience,
      beforeCreatedAt,
      beforeId,
    }, page, queryLimit);

    if (withMeta) {
      const hasMore = rows.length > 20;
      return NextResponse.json(
        {
          jobs: rows.slice(0, 20),
          hasMore,
          nextPage: hasMore ? page + 1 : null,
          lang,
        },
        {
          headers: {
            'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=300',
          },
        }
      );
    }

    return NextResponse.json(rows, {
      headers: {
        'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=300',
      },
    });
  } catch (error) {
    console.error('Error in GET /api/jobs:', error);
    return NextResponse.json({ error: 'Error al consultar las ofertas' }, { status: 500 });
  }
}
