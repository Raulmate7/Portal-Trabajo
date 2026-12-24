import { NextRequest } from 'next/server';
import pool from '@/lib/db';
import { BASE_URL } from '@/lib/constants';
import { getJobSlug } from '@/lib/slug';
import { getClientIp, jobsApiLimiter, rateLimitResponse, execLocalRedisCommands } from '@/lib/rate-limit';
import { getJobSourcePolicy } from '@/lib/sourcePolicy';
import { ACTIVE_MODERATED_JOB_SQL } from '@/lib/jobFiltersSql';

export const dynamic = 'force-dynamic';

const FEED_CACHE_TTL_MS = 60 * 1000;
const REDIS_FEED_KEY = 'feed:jooble:xml';
let cachedJoobleFeed: { xml: string; expiresAt: number } | null = null;

function cleanCdata(text: string | null | undefined): string {
  if (!text) return '';
  // Eliminar caracteres de control incompatibles con la especificación XML 1.0 (Vector 28)
  const clean = String(text).replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F-\x84\x86-\x9F\uFFFE\uFFFF]/g, '');
  return clean.replace(/\]\]>/g, ']]]]><![CDATA[>');
}

function escapeXmlAttr(text: string | null | undefined): string {
  if (!text) return '';
  return String(text)
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F-\x84\x86-\x9F\uFFFE\uFFFF]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export async function GET(request: NextRequest) {
  const rateLimit = await jobsApiLimiter.limitKeyAsync(`feed_jooble:${getClientIp(request)}`);
  if (!rateLimit.success) {
    return rateLimitResponse(rateLimit);
  }

  if (cachedJoobleFeed && Date.now() < cachedJoobleFeed.expiresAt) {
    return new Response(cachedJoobleFeed.xml, {
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, max-age=1800, s-maxage=1800',
      },
    });
  }

  const redisUrl = process.env.REDIS_URL;
  if (redisUrl) {
    try {
      const [cachedXml] = await execLocalRedisCommands(redisUrl, [['GET', REDIS_FEED_KEY]]);
      if (typeof cachedXml === 'string' && cachedXml.startsWith('<?xml')) {
        cachedJoobleFeed = { xml: cachedXml, expiresAt: Date.now() + FEED_CACHE_TTL_MS };
        return new Response(cachedXml, {
          headers: {
            'Content-Type': 'application/xml; charset=utf-8',
            'Cache-Control': 'public, max-age=600, s-maxage=600',
          },
        });
      }
    } catch {}
  }

  const client = await pool.connect();
  try {
    const res = await client.query(
      `SELECT id, title, title_es, company, location, description_snippet, description_snippet_es, url_source, created_at, salary, salary_min, salary_max, salary_currency, salary_min_eur, salary_max_eur, work_mode, contract_type, source_key
       FROM jobs
       WHERE ${ACTIVE_MODERATED_JOB_SQL}
         AND (source_key IS NULL OR source_key NOT IN ('himalayas', 'remotive', 'workingnomads'))
         AND COALESCE(description_snippet, '') NOT LIKE '[Fuente: Himalayas]%'
         AND COALESCE(url_source, '') NOT LIKE '%himalayas.app%'
         AND COALESCE(description_snippet, '') NOT LIKE '[Fuente: Remotive]%'
         AND COALESCE(url_source, '') NOT LIKE '%remotive.com%'
         AND COALESCE(url_source, '') NOT LIKE '%workingnomads.com%'
       ORDER BY created_at DESC LIMIT 500`
    );
    const jobs = res.rows.filter((job: any) => getJobSourcePolicy(job).allowThirdPartyFeeds);

    const joobleItems = jobs.map((job: any) => {
      // Formatear fecha a DD.MM.YYYY de forma segura contra fechas inválidas
      const date = new Date(job.created_at);
      const isValidDate = !isNaN(date.getTime());
      const safeDate = isValidDate ? date : new Date();
      const day = String(safeDate.getDate()).padStart(2, '0');
      const month = String(safeDate.getMonth() + 1).padStart(2, '0');
      const year = safeDate.getFullYear();
      const formattedDate = `${day}.${month}.${year}`;

      const displayTitle = job.title_es || job.title;
      const policy = getJobSourcePolicy(job);
      const rawDesc = job.description_snippet_es || job.description_snippet || '';
      const strippedDesc = rawDesc
        ? rawDesc.replace(/\[Fuente:.*?\]/, '').trim()
        : 'Oferta de empleo tecnológica en Portal Trabajo IT.';
      const cleanDesc =
        policy.requireSourceMention && policy.nameShort
          ? `${strippedDesc} (Fuente: ${policy.nameShort})`
          : strippedDesc;

      let salaryText = '';
      if (job.salary_min_eur || job.salary_max_eur) {
        salaryText = job.salary_min_eur && job.salary_max_eur && job.salary_min_eur !== job.salary_max_eur
          ? `${Math.round(Number(job.salary_min_eur))} - ${Math.round(Number(job.salary_max_eur))} EUR`
          : `${Math.round(Number(job.salary_min_eur || job.salary_max_eur))} EUR`;
      } else if (job.salary_min || job.salary_max) {
        const cur = job.salary_currency || 'EUR';
        salaryText = job.salary_min && job.salary_max && job.salary_min !== job.salary_max
          ? `${Math.round(Number(job.salary_min))} - ${Math.round(Number(job.salary_max))} ${cur}`
          : `${Math.round(Number(job.salary_min || job.salary_max))} ${cur}`;
      } else if (job.salary && job.salary !== 'Consultar') {
        salaryText = job.salary;
      }

      const ct = String(job.contract_type || '').toLowerCase();
      const baseType =
        ct === 'freelance'
          ? 'Contract'
          : ct === 'internship'
            ? 'Internship'
            : ct === 'part_time'
              ? 'Part-time'
              : 'Full-time';
      const jobType =
        job.work_mode === 'remote'
          ? `Remoto / ${baseType}`
          : job.work_mode === 'hybrid'
            ? `Híbrido / ${baseType}`
            : baseType;
      return `
  <job id="${escapeXmlAttr(job.id)}">
    <link><![CDATA[${cleanCdata(`${BASE_URL}/job/${getJobSlug(job)}`)}]]></link>
    <name><![CDATA[${cleanCdata(displayTitle)}]]></name>
    <region><![CDATA[${cleanCdata(job.location || 'Remoto')}]]></region>
    <company><![CDATA[${cleanCdata(job.company || 'Desconocida')}]]></company>
    <description><![CDATA[${cleanCdata(cleanDesc)}]]></description>
    <jobtype><![CDATA[${jobType}]]></jobtype>
    <pubdate>${formattedDate}</pubdate>
    <updated>${formattedDate}</updated>
    ${salaryText ? `<salary><![CDATA[${cleanCdata(salaryText)}]]></salary>` : ''}
  </job>`;
    }).join('');

    const xml = `<?xml version="1.0" encoding="utf-8"?>
<jobs>
  ${joobleItems}
</jobs>`;

    cachedJoobleFeed = { xml, expiresAt: Date.now() + FEED_CACHE_TTL_MS };
    if (redisUrl) {
      execLocalRedisCommands(redisUrl, [['SETEX', REDIS_FEED_KEY, '600', xml]]).catch(() => {});
    }

    return new Response(xml, {
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, max-age=1800, s-maxage=1800',
      },
    });
  } catch (error) {
    console.error("Error generating Jooble XML Feed:", error);
    return new Response("Error generating Feed", { status: 500 });
  } finally {
    client.release();
  }
}
