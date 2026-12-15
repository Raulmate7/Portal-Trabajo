import pool from '@/lib/db';
import { BASE_URL } from '@/lib/constants';

export const revalidate = 1800; // 30 minutos

function escapeXml(unsafe: string | null | undefined): string {
  if (!unsafe) return '';
  return String(unsafe)
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F-\x84\x86-\x9F\uFFFE\uFFFF]/g, '')
    .replace(/[<>&'"]/g, (c) => {
      switch (c) {
        case '<': return '&lt;';
        case '>': return '&gt;';
        case '&': return '&amp;';
        case '\'': return '&apos;';
        case '"': return '&quot;';
        default: return c;
      }
    });
}

interface NewsRow {
  slug: string;
  title: string;
  date: string | Date;
}

export async function GET() {
  const client = await pool.connect();
  try {
    const recentRes = await client.query(
      `SELECT bp.slug, bp.title, bp.date
       FROM blog_posts bp
       LEFT JOIN blog_tombstones bt ON bt.slug COLLATE utf8mb4_unicode_ci = bp.slug COLLATE utf8mb4_unicode_ci
       WHERE bt.slug IS NULL
         AND (bp.slug LIKE 'tendencias-%' OR bp.post_type = 'news' OR bp.author = 'Sistema de Tendencias IT')
         AND bp.date >= DATE_SUB(NOW(), INTERVAL 48 HOUR)
       ORDER BY bp.date DESC
       LIMIT 100`
    );

    const newsRows = (recentRes.rows || []) as NewsRow[];

    let newsNodes = '';
    if (newsRows.length > 0) {
      newsNodes = newsRows
        .map((post) => {
          const baseSegment = post.slug.startsWith('tendencias-') ? 'noticias' : 'blog';
          const postUrl = `${BASE_URL}/${baseSegment}/${encodeURIComponent(post.slug)}`;
          const postTitle = escapeXml(post.title);
          const d = new Date(post.date);
          const isoDate = !isNaN(d.getTime()) ? d.toISOString() : new Date().toISOString();

          return `
  <url>
    <loc>${escapeXml(postUrl)}</loc>
    <news:news>
      <news:publication>
        <news:name>Portal Trabajo IT</news:name>
        <news:language>es</news:language>
      </news:publication>
      <news:publication_date>${isoDate}</news:publication_date>
      <news:title>${postTitle}</news:title>
    </news:news>
  </url>`;
        })
        .join('');
    } else {
      // Si no hay noticias dentro de la ventana de 48h, devolver las 3 últimas sin <news:news> para evitar sitemap vacío en GSC
      const fallbackRes = await client.query(
        `SELECT bp.slug, bp.title, bp.date
         FROM blog_posts bp
         LEFT JOIN blog_tombstones bt ON bt.slug COLLATE utf8mb4_unicode_ci = bp.slug COLLATE utf8mb4_unicode_ci
         WHERE bt.slug IS NULL
           AND (bp.slug LIKE 'tendencias-%' OR bp.post_type = 'news' OR bp.author = 'Sistema de Tendencias IT')
         ORDER BY bp.date DESC
         LIMIT 3`
      );
      const latestRows = (fallbackRes.rows || []) as NewsRow[];
      newsNodes = latestRows
        .map((post) => {
          const baseSegment = post.slug.startsWith('tendencias-') ? 'noticias' : 'blog';
          const postUrl = `${BASE_URL}/${baseSegment}/${encodeURIComponent(post.slug)}`;
          const d = new Date(post.date);
          const isoDate = !isNaN(d.getTime()) ? d.toISOString() : new Date().toISOString();
          return `
  <url>
    <loc>${escapeXml(postUrl)}</loc>
    <lastmod>${isoDate}</lastmod>
  </url>`;
        })
        .join('');
    }

    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">
  ${newsNodes}
</urlset>`;

    return new Response(xml, {
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, max-age=1800, s-maxage=1800',
      },
    });
  } catch (error) {
    console.error('Error generating news sitemap:', error);
    return new Response('Error generating News Sitemap', { status: 500 });
  } finally {
    client.release();
  }
}
