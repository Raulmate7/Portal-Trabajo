import { NextRequest } from 'next/server';
import pool from '@/lib/db';
import { BASE_URL } from '@/lib/constants';
import { getJobSlug } from '@/lib/slug';
import { getClientIp, jobsApiLimiter, rateLimitResponse } from '@/lib/rate-limit';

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
      "SELECT id, title, company, location, description_snippet, created_at, salary FROM jobs WHERE is_active = TRUE ORDER BY created_at DESC LIMIT 500"
    );
    const jobs = res.rows;

    const talentItems = jobs.map((job: any) => {
      // Formatear fecha a YYYY-MM-DD de forma segura contra fechas inválidas
      let formattedDate: string;
      try {
        const date = new Date(job.created_at);
        formattedDate = !isNaN(date.getTime()) ? date.toISOString().split('T')[0] : new Date().toISOString().split('T')[0];
      } catch {
        formattedDate = new Date().toISOString().split('T')[0];
      }

      // Detectar país básico
      const locLower = (job.location || '').toLowerCase();
      let country = 'ES';
      if (locLower.includes('usa') || locLower.includes('united states') || locLower.includes('remote') || locLower.includes('worldwide')) {
        country = 'US'; // USA / Global
      }

      const cleanDesc = job.description_snippet
        ? job.description_snippet.replace(/\[Fuente:.*?\]/, '').trim()
        : 'Oferta de empleo tecnológica en Portal Trabajo IT.';

      const salaryText = job.salary && job.salary !== 'Consultar' ? job.salary : '';

      return `
  <job>
    <title><![CDATA[${cleanCdata(job.title)}]]></title>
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
