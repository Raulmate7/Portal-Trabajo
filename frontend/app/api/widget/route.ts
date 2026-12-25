import { NextRequest, NextResponse } from 'next/server';
import pool from '@/lib/db';
import { BASE_URL } from '@/lib/constants';
import { ACTIVE_MODERATED_JOB_SQL } from '@/lib/jobFiltersSql';
import { getTechSalaryTitleFilter } from '@/lib/salarios';
import { extractAnnualSalaryEur } from '@/lib/salary';
import { escapeLikePattern } from '@/lib/sqlUtils';
import { execLocalRedisCommands, getClientIp, vacantesWidgetLimiter } from '@/lib/rate-limit';
import { getJobSlug } from '@/lib/slug';
import { resolveWidgetCity, resolveWidgetTech } from '@/lib/widgetCatalog';

export const dynamic = 'force-dynamic';

interface WidgetJobRow {
  id: string | number;
  slug: string | null;
  title: string;
  company: string;
  location: string;
  salaryText: string | null;
  isRemote: boolean;
  url: string;
}

interface WidgetPayload {
  tech: string;
  techLabel: string;
  city: string;
  cityLabel: string;
  count: number;
  jobs: WidgetJobRow[];
}

function escapeWidgetHtml(unsafe: string | null | undefined): string {
  if (!unsafe) return '';
  return String(unsafe)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildWidgetCorsHeaders(): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  };
}

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: buildWidgetCorsHeaders(),
  });
}

async function fetchWidgetData(techSlug: string, citySlug: string): Promise<WidgetPayload> {
  const techOpt = resolveWidgetTech(techSlug);
  const cityOpt = resolveWidgetCity(citySlug);
  const normalizedTech = techOpt?.slug || 'all';
  const normalizedCity = cityOpt?.slug || 'all';

  const cacheKey = `widget:embed:v1:${normalizedTech}:${normalizedCity}`;
  const localRedisUrl = process.env.REDIS_URL || process.env.LOCAL_REDIS_URL || 'redis://127.0.0.1:6379';
  try {
    const [cached] = await execLocalRedisCommands(localRedisUrl, [['GET', cacheKey]]);
    if (typeof cached === 'string' && cached) {
      return JSON.parse(cached) as WidgetPayload;
    }
  } catch {
    // fallback directo a MySQL
  }

  const conditions: string[] = [ACTIVE_MODERATED_JOB_SQL];
  const params: unknown[] = [];
  let paramIdx = 1;

  if (techOpt) {
    const techFilter = getTechSalaryTitleFilter(techOpt.slug, techOpt.label, paramIdx);
    conditions.push(techFilter.clause);
    params.push(...techFilter.params);
    paramIdx = techFilter.nextParamIndex;
  }

  if (cityOpt) {
    if (cityOpt.slug === 'remoto') {
      conditions.push(`(work_mode = 'remote' OR location ILIKE $${paramIdx} ESCAPE '\\\\')`);
      params.push('%remoto%');
      paramIdx += 1;
    } else {
      const safeCity = escapeLikePattern(cityOpt.label);
      conditions.push(`location ILIKE $${paramIdx} ESCAPE '\\\\'`);
      params.push(`%${safeCity}%`);
      paramIdx += 1;
    }
  }

  const whereClause = `WHERE ${conditions.join(' AND ')}`;
  const countSql = `SELECT COUNT(*) AS total FROM jobs ${whereClause}`;
  const jobsSql =
    `SELECT id, title, title_es, company, location, salary, salary_min, salary_max, salary_currency, work_mode
     FROM jobs
     ${whereClause}
     ORDER BY is_featured DESC, created_at DESC
     LIMIT 5`;
  const client = await pool.connect();
  try {
    const [countRes, jobsRes] = await Promise.all([
      client.query(countSql, params),
      client.query(jobsSql, params),
    ]);

    const count = Number(countRes.rows[0]?.total || 0);
    const jobs: WidgetJobRow[] = (jobsRes.rows || []).map((row: any) => {
      const annualEur = extractAnnualSalaryEur({
        salary: row.salary,
        salary_min: row.salary_min,
        salary_max: row.salary_max,
        salary_currency: row.salary_currency,
      });
      const displayTitle = String((row.title_es && String(row.title_es).trim()) || row.title || 'Oferta IT');
      const computedSlug = getJobSlug({
        id: row.id,
        title: String(row.title || 'Oferta IT'),
        title_es: row.title_es ? String(row.title_es) : null,
        company: row.company ? String(row.company) : null,
        location: row.location ? String(row.location) : null,
      });
      const jobPath = `/job/${encodeURIComponent(computedSlug)}`;
      const isRemote =
        row.work_mode === 'remote' ||
        /remoto|remote|teletrabajo/i.test(String(row.location || ''));
      return {
        id: typeof row.id === 'number' ? row.id : String(row.id),
        slug: computedSlug,
        title: displayTitle,
        company: String(row.company || 'Empresa IT'),
        location: String(row.location || (isRemote ? 'Remoto' : 'España')),
        salaryText: annualEur ? `${annualEur.toLocaleString('es-ES')}€` : null,
        isRemote,
        url: `${BASE_URL}${jobPath}?utm_source=widget&utm_medium=iframe`,
      };
    });

    const payload: WidgetPayload = {
      tech: normalizedTech,
      techLabel: techOpt?.label || 'Tech',
      city: normalizedCity,
      cityLabel: cityOpt?.label || 'España',
      count,
      jobs,
    };

    try {
      await execLocalRedisCommands(localRedisUrl, [
        ['SET', cacheKey, JSON.stringify(payload), 'EX', '1800'],
      ]);
    } catch {
      // Ignorar fallo de escritura Redis
    }

    return payload;
  } finally {
    client.release();
  }
}

function renderWidgetHtml(
  payload: WidgetPayload,
  theme: 'light' | 'dark',
  mode: 'full' | 'compact'
): string {
  const isDark = theme === 'dark';
  const isCompact = mode === 'compact';
  const bg = isDark ? '#0f172a' : '#ffffff';
  const cardBg = isDark ? '#1e293b' : '#f8fafc';
  const border = isDark ? '#334155' : '#e2e8f0';
  const textPrimary = isDark ? '#f8fafc' : '#0f172a';
  const textMuted = isDark ? '#94a3b8' : '#475569';
  const accent = isDark ? '#38bdf8' : '#0369a1';
  const accentBg = isDark ? 'rgba(56, 189, 248, 0.14)' : '#e0f2fe';

  const heading = `Empleos ${escapeWidgetHtml(payload.techLabel)} · ${escapeWidgetHtml(payload.cityLabel)}`;
  const visibleJobs = isCompact ? payload.jobs.slice(0, 2) : payload.jobs.slice(0, 5);

  const itemsHtml =
    visibleJobs.length > 0
      ? visibleJobs
          .map((job) => {
            const safeTitle = escapeWidgetHtml(job.title);
            const safeCompany = escapeWidgetHtml(job.company);
            const safeLocation = escapeWidgetHtml(job.location);
            const safeSalary = job.salaryText ? escapeWidgetHtml(job.salaryText) : '';
            const safeUrl = escapeWidgetHtml(job.url);
            return `<li class="job-item">
  <a href="${safeUrl}" target="_blank" rel="noopener noreferrer" class="job-link">
    <div class="job-main">
      <span class="job-title">${safeTitle}</span>
      <span class="job-meta">${safeCompany} · ${safeLocation}</span>
    </div>
    ${safeSalary ? `<span class="job-salary">${safeSalary}</span>` : '<span class="job-arrow">→</span>'}
  </a>
</li>`;
          })
          .join('\n')
      : `<li class="empty">No hay vacantes recientes para este filtro en este momento.</li>`;

  const portalLink = escapeWidgetHtml(
    payload.tech === 'all'
      ? `${BASE_URL}/?utm_source=widget&utm_medium=iframe`
      : `${BASE_URL}/?q=${encodeURIComponent(payload.tech)}&utm_source=widget&utm_medium=iframe`
  );

  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${heading}</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    background: ${bg};
    color: ${textPrimary};
    padding: ${isCompact ? '12px' : '16px'};
    line-height: 1.4;
  }
  .header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding-bottom: 10px;
    margin-bottom: 10px;
    border-bottom: 1px solid ${border};
  }
  .title { font-size: ${isCompact ? '14px' : '15px'}; font-weight: 700; color: ${textPrimary}; }
  .badge {
    font-size: 11px;
    font-weight: 700;
    padding: 3px 8px;
    border-radius: 999px;
    background: ${accentBg};
    color: ${accent};
    white-space: nowrap;
  }
  .job-list { list-style: none; display: flex; flex-direction: column; gap: 8px; }
  .job-link {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    text-decoration: none;
    color: inherit;
    background: ${cardBg};
    border: 1px solid ${border};
    border-radius: 10px;
    padding: ${isCompact ? '8px 10px' : '10px 12px'};
    transition: border-color 0.15s ease;
  }
  .job-link:hover { border-color: ${accent}; }
  .job-main { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
  .job-title {
    font-size: 13px;
    font-weight: 600;
    color: ${textPrimary};
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .job-meta {
    font-size: 11px;
    color: ${textMuted};
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .job-salary {
    font-size: 11px;
    font-weight: 700;
    color: ${accent};
    white-space: nowrap;
  }
  .job-arrow { font-size: 13px; font-weight: 700; color: ${accent}; }
  .empty { font-size: 12px; color: ${textMuted}; padding: 14px 4px; text-align: center; }
  .footer {
    margin-top: 10px;
    padding-top: 8px;
    border-top: 1px solid ${border};
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-size: 11px;
    color: ${textMuted};
  }
  .footer a { color: ${accent}; font-weight: 600; text-decoration: none; }
  .footer a:hover { text-decoration: underline; }
</style>
</head>
<body>
  <header class="header">
    <h1 class="title">${heading}</h1>
    <span class="badge">${payload.count.toLocaleString('es-ES')} activas</span>
  </header>
  <ul class="job-list">
    ${itemsHtml}
  </ul>
  <footer class="footer">
    <span>Portal Trabajo IT</span>
    <a href="${portalLink}" target="_blank" rel="noopener noreferrer">Ver todas en portalempleoit.com →</a>
  </footer>
</body>
</html>`;
}

export async function GET(request: NextRequest) {
  const clientIp = getClientIp(request);
  const rateLimit = await vacantesWidgetLimiter.limitAsync(clientIp);
  if (!rateLimit.success) {
    return NextResponse.json(
      { error: 'Demasiadas peticiones al widget' },
      { status: 429, headers: buildWidgetCorsHeaders() }
    );
  }

  const rawReferer = request.headers.get('referer') || '';
  if (rawReferer) {
    try {
      const refHost = new URL(rawReferer).hostname.toLowerCase().slice(0, 120);
      const redisUrl = process.env.REDIS_URL || process.env.LOCAL_REDIS_URL;
      if (redisUrl && refHost) {
        const dayKey = `widget:iframe_ref:${new Date().toISOString().slice(0, 10)}`;
        await execLocalRedisCommands(redisUrl, [
          ['HINCRBY', dayKey, refHost, '1'],
          ['EXPIRE', dayKey, '2592000'],
        ]).catch(() => {});
      }
    } catch {}
  }

  const { searchParams } = new URL(request.url);
  const tech = (searchParams.get('tech') || '').slice(0, 50).trim();
  const city = (searchParams.get('city') || '').slice(0, 50).trim();
  const theme = searchParams.get('theme') === 'dark' ? 'dark' : 'light';
  const mode = searchParams.get('mode') === 'compact' ? 'compact' : 'full';
  const format = searchParams.get('format') === 'json' ? 'json' : 'html';

  try {
    const payload = await fetchWidgetData(tech, city);
    const cacheHeaders = {
      'Cache-Control': 'public, max-age=900, s-maxage=1800, stale-while-revalidate=3600',
      'Cross-Origin-Resource-Policy': 'cross-origin',
      'X-Content-Type-Options': 'nosniff',
      ...buildWidgetCorsHeaders(),
    };

    if (format === 'json') {
      return NextResponse.json(payload, { status: 200, headers: cacheHeaders });
    }

    const html = renderWidgetHtml(payload, theme, mode);
    return new NextResponse(html, {
      status: 200,
      headers: {
        ...cacheHeaders,
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy':
          "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors *;",
      },
    });
  } catch (error) {
    console.error('Error serving /api/widget:', error);
    if (format === 'json') {
      return NextResponse.json(
        { error: 'Error cargando el widget' },
        { status: 500, headers: buildWidgetCorsHeaders() }
      );
    }
    return new NextResponse('<!doctype html><html lang="es"><body><p>Widget temporalmente no disponible.</p></body></html>', {
      status: 500,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': "default-src 'none'; frame-ancestors *;",
      },
    });
  }
}
