import pool from '@/lib/db';
import { getBlogPosts } from '@/lib/blog';
import { GLOSSARY_TERMS } from '@/lib/glosario';
import { PROFESSIONS } from '@/lib/convertirse';
import { CERTIFICATIONS } from '@/lib/certificaciones';
import { INTERVIEW_TECHS } from '@/lib/entrevistas';
import { ALL_COMPARE_SLUGS } from '@/lib/comparar';
import { BASE_URL, buildUrlSetXml, SitemapUrlEntry, STRUCTURAL_FALLBACK_DATE, xmlResponse } from '@/lib/sitemaps';
import { NEWSLETTER_EDITIONS } from '@/lib/newsletter-archive';
import { ACTIVE_MODERATED_JOB_SQL } from '@/lib/jobFiltersSql';

export const revalidate = 14400; // 4h

const STATIC_EDITORIAL_PATHS = [
  '/empresas',
  '/empresas-remotas',
  '/ranking-empresas-it',
  '/tendencias',
  '/informe-mercado-it',
  '/noticias',
  '/blog',
  '/glosario',
  '/entrevistas',
  '/comparar',
  '/convertirse-en',
  '/certificaciones',
  '/recursos',
  '/recursos/plantillas-cv',
  '/recursos/guia-entrevistas',
  '/recursos/guia-salarios-it',
  '/recursos/portfolio',
  '/recursos/react',
  '/recursos/python',
  '/recursos/java',
  '/recursos/node',
  '/recursos/aws',
  '/recursos/docker',
  '/recursos/typescript',
  '/recursos/frontend',
  '/recursos/backend',
  '/recursos/data',
  '/trabajos/empresas-internacionales',
  '/trabajos/ingles-requerido',
  '/orientacion-profesional',
  '/trabajo-freelance-it',
  '/practicas-informatica',
  '/trabajo-media-jornada-it',
  '/mejores-ofertas-semana',
  '/ofertas-hoy',
  '/empleo-del-dia',
  '/eventos-it',
  '/alertas-mercado',
  '/test-nivel',
  '/mapa-empleo',
  '/sobre-nosotros',
  '/faq',
  '/publicar-oferta',
  '/precios',
  '/publicidad',
  '/newsletter',
  '/newsletter/archivo',
  '/herramientas/widget-empleo',
  '/api-docs',
];

const REMOTE_COUNTRY_CHECKS: Array<{ path: string; filter: string; params: string[] }> = [
  { path: '/trabajo-remoto-usa', filter: 'location ILIKE $1 OR location ILIKE $2 OR location ILIKE $3 OR location ILIKE $4', params: ['%usa%', '%united states%', '%eeuu%', '%ee.uu.%'] },
  { path: '/trabajo-remoto-uk', filter: 'location ILIKE $1 OR location ILIKE $2 OR location ILIKE $3 OR location ILIKE $4', params: ['%uk%', '%united kingdom%', '%reino unido%', '%london%'] },
  { path: '/trabajo-remoto-alemania', filter: 'location ILIKE $1 OR location ILIKE $2 OR location ILIKE $3', params: ['%germany%', '%alemania%', '%berlin%'] },
  { path: '/trabajo-remoto-europa', filter: 'location ILIKE $1 OR location ILIKE $2 OR location ILIKE $3', params: ['%europe%', '%europa%', '%eu%'] },
  { path: '/trabajo-remoto-mexico', filter: 'location ILIKE $1 OR location ILIKE $2 OR location ILIKE $3', params: ['%mexico%', '%méxico%', '%cdmx%'] },
  { path: '/trabajo-remoto-argentina', filter: 'location ILIKE $1 OR location ILIKE $2 OR location ILIKE $3', params: ['%argentina%', '%buenos aires%', '%latam%'] },
  { path: '/trabajo-remoto-colombia', filter: 'location ILIKE $1 OR location ILIKE $2 OR location ILIKE $3', params: ['%colombia%', '%bogota%', '%bogotá%'] },
  { path: '/trabajo-remoto-latinoamerica', filter: 'location ILIKE $1 OR location ILIKE $2 OR location ILIKE $3 OR location ILIKE $4 OR location ILIKE $5', params: ['%latam%', '%latinoamerica%', '%latinoamérica%', '%south america%', '%latin america%'] },
];

const ALL_COMPARATIVAS = ALL_COMPARE_SLUGS;

export async function GET() {
  const entries: SitemapUrlEntry[] = [
    {
      url: BASE_URL,
      lastModified: new Date(),
      changeFrequency: 'daily',
      priority: 1.0,
      alternates: {
        'es-ES': BASE_URL,
        'en': `${BASE_URL}/en`,
        'x-default': BASE_URL,
      },
    },
    ...STATIC_EDITORIAL_PATHS.map((p) => ({
      url: `${BASE_URL}${p}`,
      lastModified: STRUCTURAL_FALLBACK_DATE,
      changeFrequency: 'weekly' as const,
      priority: 0.8,
    })),
    ...GLOSSARY_TERMS.map((term) => ({
      url: `${BASE_URL}/glosario/${term.slug}`,
      lastModified: STRUCTURAL_FALLBACK_DATE,
      changeFrequency: 'monthly' as const,
      priority: 0.65,
    })),
    ...INTERVIEW_TECHS.map((t) => ({
      url: `${BASE_URL}/entrevistas/${t.slug}`,
      lastModified: STRUCTURAL_FALLBACK_DATE,
      changeFrequency: 'monthly' as const,
      priority: 0.75,
    })),
    ...ALL_COMPARATIVAS.map((slug) => ({
      url: `${BASE_URL}/comparar/${slug}`,
      lastModified: STRUCTURAL_FALLBACK_DATE,
      changeFrequency: 'monthly' as const,
      priority: 0.75,
    })),
    ...Object.keys(PROFESSIONS).map((prof) => ({
      url: `${BASE_URL}/convertirse-en/${prof}`,
      lastModified: STRUCTURAL_FALLBACK_DATE,
      changeFrequency: 'monthly' as const,
      priority: 0.75,
    })),
    ...Object.keys(CERTIFICATIONS).map((slug) => ({
      url: `${BASE_URL}/certificaciones/${slug}`,
      lastModified: STRUCTURAL_FALLBACK_DATE,
      changeFrequency: 'monthly' as const,
      priority: 0.7,
    })),
    ...NEWSLETTER_EDITIONS.map((ed) => ({
      url: `${BASE_URL}/newsletter/archivo/${ed.slug}`,
      lastModified: ed.date ? new Date(ed.date) : STRUCTURAL_FALLBACK_DATE,
      changeFrequency: 'monthly' as const,
      priority: 0.65,
    })),
  ];

  const seen = new Set(entries.map((e) => e.url));
  const posts = await getBlogPosts();
  for (const post of posts) {
    const seg = post.slug.startsWith('tendencias-') ? 'noticias' : 'blog';
    const postUrl = `${BASE_URL}/${seg}/${post.slug}`;
    if (!seen.has(postUrl)) {
      seen.add(postUrl);
      entries.push({
        url: postUrl,
        lastModified: post.date ? new Date(post.date) : STRUCTURAL_FALLBACK_DATE,
        changeFrequency: 'monthly',
        priority: 0.7,
      });
    }
  }

  // Incluir landings remotas por país solo si cumplen el umbral de indexación (>=5 ofertas activas)
  const client = await pool.connect();
  try {
    for (const country of REMOTE_COUNTRY_CHECKS) {
      const cntRes = await client.query(
        `SELECT COUNT(*) AS count
         FROM jobs
         WHERE ${ACTIVE_MODERATED_JOB_SQL}
           AND (location ILIKE '%remoto%' OR location ILIKE '%remote%' OR location ILIKE '%teletrabajo%' OR location ILIKE '%anywhere%' OR location ILIKE '%worldwide%')
           AND (${country.filter})`,
        country.params
      ).catch(() => ({ rows: [{ count: 0 }] }));
      if (Number(cntRes.rows?.[0]?.count || 0) >= 5) {
        const url = `${BASE_URL}${country.path}`;
        if (!seen.has(url)) {
          seen.add(url);
          entries.push({
            url,
            lastModified: STRUCTURAL_FALLBACK_DATE,
            changeFrequency: 'weekly',
            priority: 0.8,
          });
        }
      }
    }

    // Asegurar noticias en BD si las hay fuera de getBlogPosts (excluyendo tombstones)
    const newsRes = await client.query(
      `SELECT bp.slug, bp.date
       FROM blog_posts bp
       LEFT JOIN blog_tombstones bt ON bt.slug COLLATE utf8mb4_unicode_ci = bp.slug COLLATE utf8mb4_unicode_ci
       WHERE bt.slug IS NULL
         AND (bp.slug LIKE 'tendencias-%' OR bp.post_type = 'news' OR bp.author = 'Sistema de Tendencias IT')
       ORDER BY bp.date DESC
       LIMIT 500`
    );
    for (const row of newsRes.rows || []) {
      const url = `${BASE_URL}/noticias/${row.slug}`;
      if (!seen.has(url)) {
        seen.add(url);
        entries.push({
          url,
          lastModified: row.date ? new Date(row.date) : STRUCTURAL_FALLBACK_DATE,
          changeFrequency: 'weekly',
          priority: 0.7,
        });
      }
    }
  } catch {
    // fallback silencioso
  } finally {
    client.release();
  }

  return xmlResponse(buildUrlSetXml(entries), 14400);
}
