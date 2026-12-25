import pool from '@/lib/db';
import { BASE_URL, escapeXml } from '@/lib/sitemaps';
import { getEditorialPath, toSafeIsoString } from '@/lib/blog-helpers';

export const revalidate = 1800; // 30 minutos

interface NewsRow {
  slug: string;
  title: string;
  date: string | Date;
  post_type?: string | null;
  author?: string | null;
}

export async function GET() {
  const client = await pool.connect();
  try {
    const recentRes = await client.query(
      `SELECT bp.slug, bp.title, bp.date, bp.post_type, bp.author
       FROM blog_posts bp
       LEFT JOIN blog_tombstones bt ON bt.slug COLLATE utf8mb4_unicode_ci = bp.slug COLLATE utf8mb4_unicode_ci
       WHERE bt.slug IS NULL
         AND (bp.slug LIKE 'tendencias-%' OR bp.post_type = 'news' OR bp.author = 'Sistema de Tendencias IT')
         AND bp.date >= DATE_SUB(NOW(), INTERVAL 48 HOUR)
       ORDER BY bp.date DESC
       LIMIT 100`
    );

    const newsRows = (recentRes.rows || []) as NewsRow[];

    // R3-M06-010: Si no hay noticias en ventana <48h devolver <urlset> válido vacío (sin URLs carentes de <news:news>)
    const newsNodes = newsRows
      .map((post) => {
        const isoDate = toSafeIsoString(post.date);
        if (!isoDate) return '';
        const postUrl = `${BASE_URL}${getEditorialPath(post)}`;
        const postTitle = escapeXml(post.title);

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
      .filter(Boolean)
      .join('');

    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">${newsNodes}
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
