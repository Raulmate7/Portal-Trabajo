import pool from '@/lib/db';
import { BASE_URL } from '@/lib/constants';
import { getBlogPosts } from '@/lib/blog';
import { ALL_INTERVIEW_TECHS } from '@/lib/entrevistas';
import { getJobSlug, slugify } from '@/lib/slug';
import { ACTIVE_MODERATED_JOB_SQL, EXCLUDED_ANONYMOUS_COMPANIES_SQL } from '@/lib/jobFiltersSql';

export const revalidate = 14400; // 4 horas (ISR)

function escapeXml(unsafe: string | null | undefined): string {
  if (!unsafe) return '';
  // Eliminar caracteres de control incompatibles con la especificación XML 1.0 (Vector 28)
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

export async function GET() {
  const client = await pool.connect();
  try {
    // 1. Obtener las últimas 5000 ofertas activas moderadas
    const res = await client.query(`
      SELECT id, title, title_es, company, location 
      FROM jobs 
      WHERE ${ACTIVE_MODERATED_JOB_SQL}
      ORDER BY created_at DESC 
      LIMIT 5000
    `);
    const jobs = res.rows;

    // 2. Obtener empresas activas reales (excluyendo anónimas/genéricas)
    const compRes = await client.query(`
      SELECT DISTINCT company 
      FROM jobs 
      WHERE ${ACTIVE_MODERATED_JOB_SQL}
        AND ${EXCLUDED_ANONYMOUS_COMPANIES_SQL}
      LIMIT 1000
    `);
    const companies = compRes.rows;

    // 2b. Tecnologías indexables desde seo_category_metrics
    const metricsTechRes = await client
      .query(
        `SELECT slug FROM seo_category_metrics
         WHERE route_type = 'jobs_sector' AND city_slug IS NULL AND active_count >= 5
         ORDER BY active_count DESC
         LIMIT 30`
      )
      .catch(() => ({ rows: [] as Array<{ slug: string }> }));

    // 3. Construir nodos con Open Graph específico por oferta
    const urlNodes = jobs.map((job: any) => {
      const jobSlug = getJobSlug(job);
      const jobUrl = escapeXml(`${BASE_URL}/job/${jobSlug}`);
      const imageUrl = escapeXml(`${BASE_URL}/job/${jobSlug}/opengraph-image`);
      const titleText = escapeXml(`${job.title_es || job.title} en ${job.company}`);

      return `
  <url>
    <loc>${jobUrl}</loc>
    <image:image>
      <image:loc>${imageUrl}</image:loc>
      <image:title>${titleText}</image:title>
    </image:image>
  </url>`;
    }).join('');

    // 4. Construir nodos para tecnologías populares (desde seo_category_metrics con fallback)
    const TECNOLOGIAS =
      metricsTechRes.rows.length > 0
        ? metricsTechRes.rows.map((r: { slug: string }) => r.slug)
        : ['react', 'node', 'python', 'java', 'typescript', 'aws', 'docker', 'flutter', 'csharp', 'php', 'sql'];
    const sectorNodes = TECNOLOGIAS.map((tech: string) => {
      const sectorUrl = escapeXml(`${BASE_URL}/trabajos/${tech}`);
      const imageUrl = escapeXml(`${BASE_URL}/trabajos/${tech}/opengraph-image`);
      const titleText = escapeXml(`Empleo de ${tech.toUpperCase()}`);

      return `
  <url>
    <loc>${sectorUrl}</loc>
    <image:image>
      <image:loc>${imageUrl}</image:loc>
      <image:title>${titleText}</image:title>
    </image:image>
  </url>`;
    }).join('');

    // 5. Construir nodos para empresas
    const companyNodes = companies.map((c: any) => {
      const companySlug = slugify(c.company);
      if (!companySlug) return '';
      const companyUrl = escapeXml(`${BASE_URL}/empresas/${companySlug}`);
      const imageUrl = escapeXml(`${BASE_URL}/empresas/${companySlug}/opengraph-image`);
      const titleText = escapeXml(`Ofertas de empleo de tecnología en ${c.company}`);

      return `
  <url>
    <loc>${companyUrl}</loc>
    <image:image>
      <image:loc>${imageUrl}</image:loc>
      <image:title>${titleText}</image:title>
    </image:image>
  </url>`;
    }).join('');

    // 6. Construir nodos para posts del blog y noticias (desde MySQL + estáticos, excluyendo tombstones)
    const allPosts = await getBlogPosts();
    const blogNodes = allPosts.map((post) => {
      const isNews = post.slug.startsWith('tendencias-') || post.postType === 'news';
      const basePath = isNews ? `${BASE_URL}/noticias/${post.slug}` : `${BASE_URL}/blog/${post.slug}`;
      const blogUrl = escapeXml(basePath);
      const imageUrl = escapeXml(`${basePath}/opengraph-image`);
      const titleText = escapeXml(post.title);

      return `
  <url>
    <loc>${blogUrl}</loc>
    <image:image>
      <image:loc>${imageUrl}</image:loc>
      <image:title>${titleText}</image:title>
    </image:image>
  </url>`;
    }).join('');

    // 7. Construir nodos para entrevistas
    const interviewNodes = ALL_INTERVIEW_TECHS.map((t) => `
  <url>
    <loc>${escapeXml(`${BASE_URL}/entrevistas/${t.slug}`)}</loc>
    <image:image>
      <image:loc>${escapeXml(`${BASE_URL}/entrevistas/${t.slug}/opengraph-image`)}</image:loc>
      <image:title>${escapeXml(`Preguntas de Entrevista ${t.name}`)}</image:title>
    </image:image>
  </url>`).join('');

    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
  <url>
    <loc>${escapeXml(BASE_URL)}</loc>
    <image:image>
      <image:loc>${escapeXml(`${BASE_URL}/og-image.png`)}</image:loc>
      <image:title>Portal Trabajo IT — Ofertas de Empleo Tecnológico</image:title>
    </image:image>
  </url>${sectorNodes}${urlNodes}${companyNodes}${blogNodes}${interviewNodes}
</urlset>`;

    return new Response(xml, {
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, max-age=14400, s-maxage=14400', // 4 horas
      },
    });
  } catch (error) {
    console.error("Error generating image sitemap:", error);
    return new Response("Error generating Image Sitemap", { status: 500 });
  } finally {
    client.release();
  }
}
