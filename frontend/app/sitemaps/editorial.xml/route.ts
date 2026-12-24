import pool from '@/lib/db';
import { cacheGetJson, cacheSetJson } from '@/lib/redis';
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

const REMOTE_COUNTRY_CHECKS: Array<{ key: string; path: string; regex: string }> = [
  { key: 'usa', path: '/trabajo-remoto-usa', regex: '(^|[^a-z])(usa|united states|ee\\.?uu\\.)([^a-z]|$)' },
  { key: 'uk', path: '/trabajo-remoto-uk', regex: '(^|[^a-z])(uk|u\\.k\\.|united kingdom|reino unido|london|londres)([^a-z]|$)' },
  { key: 'alemania', path: '/trabajo-remoto-alemania', regex: '(^|[^a-z])(germany|alemania|berlin|berl[íi]n)([^a-z]|$)' },
  { key: 'europa', path: '/trabajo-remoto-europa', regex: '(^|[^a-z])(europe|europa|eu|eea|emea)([^a-z]|$)' },
  { key: 'mexico', path: '/trabajo-remoto-mexico', regex: '(^|[^a-z])(mexico|m[ée]xico|cdmx)([^a-z]|$)' },
  { key: 'argentina', path: '/trabajo-remoto-argentina', regex: '(^|[^a-z])(argentina|buenos aires)([^a-z]|$)' },
  { key: 'colombia', path: '/trabajo-remoto-colombia', regex: '(^|[^a-z])(colombia|bogot[áa]|medell[íi]n)([^a-z]|$)' },
  { key: 'latam', path: '/trabajo-remoto-latinoamerica', regex: '(^|[^a-z])(latam|latinoam[ée]rica|south america|latin america)([^a-z]|$)' },
];

const SITEMAP_EDITORIAL_CACHE_KEY = 'sitemap:v1:editorial';
const ALL_COMPARATIVAS = ALL_COMPARE_SLUGS;

export async function GET() {
  const cached = await cacheGetJson<{ xml: string }>(SITEMAP_EDITORIAL_CACHE_KEY).catch(() => null);
  if (cached?.xml) {
    return xmlResponse(cached.xml, 14400);
  }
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

  // Incluir landings remotas por país en una sola consulta agregada (>=5 ofertas activas)
  const client = await pool.connect();
  try {
    const sumCols = REMOTE_COUNTRY_CHECKS.map(
      (c, i) => `SUM(CASE WHEN LOWER(location) REGEXP $${i + 1} THEN 1 ELSE 0 END) AS ${c.key}`
    ).join(', ');
    const cntRes = await client.query(
      `SELECT ${sumCols}
       FROM jobs
       WHERE ${ACTIVE_MODERATED_JOB_SQL}
         AND (location ILIKE '%remoto%' OR location ILIKE '%remote%' OR location ILIKE '%teletrabajo%' OR location ILIKE '%anywhere%' OR location ILIKE '%worldwide%')`,
      REMOTE_COUNTRY_CHECKS.map((c) => c.regex)
    ).catch(() => ({ rows: [] as any[] }));
    const aggRow = cntRes.rows?.[0] || {};
    for (const country of REMOTE_COUNTRY_CHECKS) {
      if (Number(aggRow[country.key] || 0) >= 5) {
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

  const xml = buildUrlSetXml(entries);
  await cacheSetJson(SITEMAP_EDITORIAL_CACHE_KEY, { xml }, 14400).catch(() => {});
  return xmlResponse(xml, 14400);
}
