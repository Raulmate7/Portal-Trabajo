import { NextRequest } from 'next/server';
import pool from '@/lib/db';
import { BASE_URL } from '@/lib/constants';
import { getJobSlug } from '@/lib/slug';
import { getClientIp, jobsApiLimiter, rateLimitResponse } from '@/lib/rate-limit';
import { isHimalayasJob } from '@/lib/sourcePolicy';

export const dynamic = 'force-dynamic';

const FEED_CACHE_TTL_MS = 10 * 60 * 1000;
let cachedTalentFeed: { xml: string; expiresAt: number } | null = null;

function cleanCdata(text: string | null | undefined): string {
  if (!text) return '';
  // Eliminar caracteres de control incompatibles con la especificación XML 1.0 (Vector 28)
  const clean = String(text).replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F-\x84\x86-\x9F\uFFFE\uFFFF]/g, '');
  return clean.replace(/\]\]>/g, ']]]]><![CDATA[>');
}

export async function GET(request: NextRequest) {
  const rateLimit = await jobsApiLimiter.limitKeyAsync(`feed_talent:${getClientIp(request)}`);
  if (!rateLimit.success) {
    return rateLimitResponse(rateLimit);
  }

  if (cachedTalentFeed && Date.now() < cachedTalentFeed.expiresAt) {
    return new Response(cachedTalentFeed.xml, {
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, max-age=1800, s-maxage=1800',
      },
    });
  }

  const client = await pool.connect();
  try {
    const res = await client.query(
      "SELECT id, title, title_es, company, location, description_snippet, description_snippet_es, url_source, created_at, salary, salary_min, salary_max, salary_currency FROM jobs WHERE is_active = TRUE AND COALESCE(description_snippet, '') NOT LIKE '[Fuente: Himalayas]%' AND COALESCE(url_source, '') NOT LIKE '%himalayas.app%' ORDER BY created_at DESC LIMIT 500"
    );
    const jobs = res.rows.filter((job: any) => !isHimalayasJob(job));

    const talentItems = jobs.map((job: any) => {
      // Formatear fecha a YYYY-MM-DD de forma segura contra fechas inválidas
      let formattedDate: string;
      try {
        const date = new Date(job.created_at);
        formattedDate = !isNaN(date.getTime()) ? date.toISOString().split('T')[0] : new Date().toISOString().split('T')[0];
      } catch {
        formattedDate = new Date().toISOString().split('T')[0];
      }

      // Priorizar ubicación española antes de inferir US/Global (SEO-027)
      const locLower = (job.location || '').toLowerCase();
      let country = 'ES';
      const hasSpainSignal = /\b(españa|spain|madrid|barcelona|valencia|sevilla|málaga|malaga|bilbao|zaragoza|alicante|murcia)\b/i.test(locLower);
      if (!hasSpainSignal && /\b(usa|united states|u\.s\.|north america|us only)\b/i.test(locLower)) {
        country = 'US';
      }

      const displayTitle = job.title_es || job.title;
      const rawDesc = job.description_snippet_es || job.description_snippet || '';
      const cleanDesc = rawDesc
        ? rawDesc.replace(/\[Fuente:.*?\]/, '').trim()
        : 'Oferta de empleo tecnológica en Portal Trabajo IT.';

      let salaryText = '';
      if (job.salary_min || job.salary_max) {
        const cur = job.salary_currency || 'EUR';
        salaryText = job.salary_min && job.salary_max && job.salary_min !== job.salary_max
          ? `${Math.round(Number(job.salary_min))} - ${Math.round(Number(job.salary_max))} ${cur}`
          : `${Math.round(Number(job.salary_min || job.salary_max))} ${cur}`;
      } else if (job.salary && job.salary !== 'Consultar') {
        salaryText = job.salary;
      }

      return `
  <job>
    <title><![CDATA[${cleanCdata(displayTitle)}]]></title>
    <date><![CDATA[${formattedDate}]]></date>
    <referencenumber><![CDATA[${cleanCdata(job.id)}]]></referencenumber>
    <url><![CDATA[${cleanCdata(`${BASE_URL}/job/${getJobSlug(job)}`)}]]></url>
    <company><![CDATA[${cleanCdata(job.company || 'Desconocida')}]]></company>
    <city><![CDATA[${cleanCdata(job.location || 'Remoto')}]]></city>
    <country><![CDATA[${country}]]></country>
    <description><![CDATA[${cleanCdata(cleanDesc)}]]></description>
    ${salaryText ? `<salary><![CDATA[${cleanCdata(salaryText)}]]></salary>` : ''}
  </job>`;
    }).join('');

    const xml = `<?xml version="1.0" encoding="utf-8"?>
<publisher>
  ${talentItems}
</publisher>`;

    cachedTalentFeed = { xml, expiresAt: Date.now() + FEED_CACHE_TTL_MS };

    return new Response(xml, {
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, max-age=1800, s-maxage=1800',
      },
    });
  } catch (error) {
    console.error("Error generating Talent.com XML Feed:", error);
    return new Response("Error generating Feed", { status: 500 });
  } finally {
    client.release();
  }
}
