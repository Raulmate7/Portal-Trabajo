import pool from '@/lib/db';
import { BASE_URL } from '@/lib/constants';
import { FEED_ELIGIBLE_JOB_SQL } from '@/lib/jobFiltersSql';
import { getJobSlug } from '@/lib/slug';
import { getClientIp, jobsApiLimiter, rateLimitResponse } from '@/lib/rate-limit';
import { escapeLikePattern } from '@/lib/sqlUtils';
import { getJobSourcePolicy } from '@/lib/sourcePolicy';
import { getBlogPosts } from '@/lib/blog';
import { cacheGetJson, cacheSetJson } from '@/lib/redis';
import { escapeXml } from '@/lib/sitemaps';
import { getEditorialPath, isNewsPost } from '@/lib/blog-helpers';

export const dynamic = 'force-dynamic';

const ALLOWED_FEED_CATEGORIES = new Set([
  'backend',
  'frontend',
  'data & ai',
  'cloud & devops',
  'mobile',
  'cybersecurity',
]);

function cleanCdata(text: string | null | undefined): string {
  if (!text) return '';
  // Eliminar caracteres de control incompatibles con la especificación XML 1.0 (Vector 28)
  const clean = String(text).replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F-\x84\x86-\x9F\uFFFE\uFFFF]/g, '');
  return clean.replace(/\]\]>/g, ']]]]><![CDATA[>');
}

export async function GET(request: Request) {
  const rl = await jobsApiLimiter.limitKeyAsync(`feed_xml:${getClientIp(request)}`);
  if (!rl.success) {
    return rateLimitResponse(rl, 'Demasiadas peticiones al feed RSS.');
  }

  const { searchParams } = new URL(request.url);
  const feedType = (searchParams.get('type') || 'jobs').toLowerCase().trim() === 'editorial' ? 'editorial' : 'jobs';
  const q = (searchParams.get('q') || '').trim().slice(0, 100);           // tecnología: react, python, etc.
  const category = (searchParams.get('category') || '').trim().slice(0, 100); // Backend, Frontend, Data & AI, etc.
  const location = (searchParams.get('location') || '').trim().slice(0, 100); // remoto, madrid, etc.

  // R3-M06-021: Solo cachear en Redis feeds sin filtros o en whitelist estricta para evitar evicción por ?q= arbitrario
  const shouldCacheInRedis =
    !q &&
    !location &&
    (!category || ALLOWED_FEED_CATEGORIES.has(category.toLowerCase()));
  const cacheKey = `rss:${feedType}:${category.toLowerCase()}`;
  const cachedRss = shouldCacheInRedis
    ? await cacheGetJson<{ xml: string }>(cacheKey).catch(() => null)
    : null;
  if (cachedRss?.xml) {
    return new Response(cachedRss.xml, {
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, max-age=900, s-maxage=900, stale-while-revalidate=3600',
        'X-Cache': 'HIT',
      },
    });
  }

  if (feedType === 'editorial') {
    const posts = (await getBlogPosts().catch(() => [])).slice(0, 30);
    const selfUrl = `${BASE_URL}/feed.xml?type=editorial`;
    let latestEditorialMs = 0;
    const editorialItems = posts
      .map((post) => {
        const isNews = isNewsPost(post);
        const postUrl = `${BASE_URL}${getEditorialPath(post)}`;
        const parsedDate = new Date(post.date);
        if (!isNaN(parsedDate.getTime()) && parsedDate.getTime() > latestEditorialMs) {
          latestEditorialMs = parsedDate.getTime();
        }
        const pubDate = !isNaN(parsedDate.getTime()) ? parsedDate.toUTCString() : new Date().toUTCString();
        return `
    <item>
      <title><![CDATA[${cleanCdata(post.title)}]]></title>
      <link>${escapeXml(postUrl)}</link>
      <guid isPermaLink="true">${escapeXml(postUrl)}</guid>
      <description><![CDATA[${cleanCdata(post.excerpt || post.title)}]]></description>
      <pubDate>${pubDate}</pubDate>
      <category><![CDATA[${cleanCdata(isNews ? 'Tendencias IT' : 'Blog IT')}]]></category>
      <source url="${escapeXml(BASE_URL)}">Portal Trabajo IT</source>
    </item>`;
      })
      .join('');
    const editorialLastBuild = latestEditorialMs > 0 ? new Date(latestEditorialMs).toUTCString() : new Date(0).toUTCString();

    const editorialRss = `<?xml version="1.0" encoding="UTF-8" ?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${escapeXml('Portal Trabajo IT | Blog, Tendencias y Guías IT')}</title>
    <link>${escapeXml(`${BASE_URL}/blog`)}</link>
    <description>${escapeXml('Artículos técnicos, informes salariales y análisis de empleo tecnológico en España.')}</description>
    <language>es-ES</language>
    <lastBuildDate>${editorialLastBuild}</lastBuildDate>
    <atom:link href="${escapeXml(selfUrl)}" rel="self" type="application/rss+xml" />
    ${editorialItems}
  </channel>
</rss>`;

    if (shouldCacheInRedis) {
      await cacheSetJson(cacheKey, { xml: editorialRss }, 900).catch(() => {});
    }
    return new Response(editorialRss, {
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, max-age=900, s-maxage=900, stale-while-revalidate=3600',
        'X-Cache': 'MISS',
      },
    });
  }

  const client = await pool.connect();
  try {
    let sql = `SELECT id, title, title_es, company, location, description_snippet, description_snippet_es, url_source, source_key, created_at, salary, salary_min, salary_max, salary_currency FROM jobs WHERE ${FEED_ELIGIBLE_JOB_SQL}`;
    const params: any[] = [];
    let paramIndex = 1;

    if (q) {
      const qPat = `%${escapeLikePattern(q)}%`;
      sql += ` AND (title ILIKE $${paramIndex} ESCAPE '\\\\' OR COALESCE(title_es, '') ILIKE $${paramIndex + 1} ESCAPE '\\\\' OR COALESCE(description_snippet, '') ILIKE $${paramIndex + 2} ESCAPE '\\\\')`;
      params.push(qPat, qPat, qPat);
      paramIndex += 3;
    }

    if (category) {
      sql += ` AND category ILIKE $${paramIndex} ESCAPE '\\\\'`;
      params.push(`%${escapeLikePattern(category)}%`);
      paramIndex++;
    }

    if (location) {
      sql += ` AND location ILIKE $${paramIndex} ESCAPE '\\\\'`;
      params.push(`%${escapeLikePattern(location)}%`);
      paramIndex++;
    }

    sql += ` ORDER BY created_at DESC LIMIT 100`;
    const res = await client.query(sql, params);
    const jobs = res.rows;

    // Construir título y descripción del feed según filtros activos
    const feedFilters = [q, category, location].filter(Boolean).join(', ');
    const feedTitle = feedFilters
      ? `Portal Trabajo IT | Ofertas de ${feedFilters}`
      : 'Portal Trabajo IT | Ofertas de Empleo Tech España';
    const feedDescription = feedFilters
      ? `Vacantes de ${feedFilters} para programadores en España. Actualizado en tiempo real.`
      : 'Agregador de ofertas de empleo para programadores en España. Vacantes de Java, Python, React, DevOps y más.';

    // Construir la URL canónica del feed con sus params
    const selfUrl = new URL('/feed.xml', BASE_URL);
    if (q) selfUrl.searchParams.set('q', q);
    if (category) selfUrl.searchParams.set('category', category);
    if (location) selfUrl.searchParams.set('location', location);

    let latestJobMs = 0;
    const feedItems = jobs.filter((job: any) => getJobSourcePolicy(job).allowThirdPartyFeeds).map((job: any) => {
      let salaryText = '';
      if (job.salary_min || job.salary_max) {
        const cur = job.salary_currency || 'EUR';
        const formatted = job.salary_min && job.salary_max && job.salary_min !== job.salary_max
          ? `${Math.round(Number(job.salary_min)).toLocaleString('es-ES')} - ${Math.round(Number(job.salary_max)).toLocaleString('es-ES')} ${cur}`
          : `${Math.round(Number(job.salary_min || job.salary_max)).toLocaleString('es-ES')} ${cur}`;
        salaryText = ` | 💰 ${formatted}`;
      } else if (job.salary && job.salary !== 'Consultar') {
        salaryText = ` | 💰 ${job.salary}`;
      }
      const rawDesc = job.description_snippet_es || job.description_snippet || '';
      const desc = rawDesc
        ? rawDesc.replace(/\[Fuente:.*?\]/, '').trim()
        : 'Ver detalles de la oferta de empleo en Portal Trabajo IT.';

      // Enriquecer la descripción
      const fullDescription = `📍 ${job.location || 'Remoto'} · ${desc}`;
      const safeTitle = `${job.title_es || job.title || 'Oferta'} — ${job.company || 'Empresa'}${salaryText}`;
      const itemDate = new Date(job.created_at);
      if (!isNaN(itemDate.getTime()) && itemDate.getTime() > latestJobMs) {
        latestJobMs = itemDate.getTime();
      }
      const pubDate = !isNaN(itemDate.getTime()) ? itemDate.toUTCString() : new Date().toUTCString();

      const jobUrl = `${BASE_URL}/job/${getJobSlug(job)}`;
      return `
    <item>
      <title><![CDATA[${cleanCdata(safeTitle)}]]></title>
      <link>${escapeXml(jobUrl)}</link>
      <guid isPermaLink="true">${escapeXml(jobUrl)}</guid>
      <description><![CDATA[${cleanCdata(fullDescription)}]]></description>
      <pubDate>${pubDate}</pubDate>
      <category><![CDATA[${cleanCdata(job.location || 'Remoto')}]]></category>
      <source url="${escapeXml(BASE_URL)}">Portal Trabajo IT</source>
    </item>`;
    }).join('');
    const jobsLastBuild = latestJobMs > 0 ? new Date(latestJobMs).toUTCString() : new Date(0).toUTCString();

    const rss = `<?xml version="1.0" encoding="UTF-8" ?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${escapeXml(feedTitle)}</title>
    <link>${escapeXml(BASE_URL)}</link>
    <description>${escapeXml(feedDescription)}</description>
    <language>es-ES</language>
    <lastBuildDate>${jobsLastBuild}</lastBuildDate>
    <atom:link href="${escapeXml(selfUrl.toString())}" rel="self" type="application/rss+xml" />
    <image>
      <url>${escapeXml(`${BASE_URL}/og-image.png`)}</url>
      <title>${escapeXml(feedTitle)}</title>
      <link>${escapeXml(BASE_URL)}</link>
    </image>
    ${feedItems}
  </channel>
</rss>`;

    if (shouldCacheInRedis) {
      await cacheSetJson(cacheKey, { xml: rss }, 900).catch(() => {});
    }
    return new Response(rss, {
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, max-age=900, s-maxage=900, stale-while-revalidate=3600',
        'X-Cache': 'MISS',
      },
    });
  } catch (error) {
    console.error("Error generating feed:", error);
    return new Response("Error generating RSS Feed", { status: 500 });
  } finally {
    client.release();
  }
}
