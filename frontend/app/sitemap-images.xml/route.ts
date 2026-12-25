import { BASE_URL, escapeXml } from '@/lib/sitemaps';

export const revalidate = 86400; // 24 horas (activos estáticos verificados)

export async function GET() {
  // Evitar enumerar miles de rutas dinámicas /opengraph-image (Satori/Resvg),
  // que saturan la CPU y disparan 502/504/429 durante el rastreo de Googlebot.
  const staticAssets = [
    {
      loc: BASE_URL,
      images: [
        {
          imageLoc: `${BASE_URL}/og-image.png`,
          title: 'Portal Trabajo IT — Ofertas de Empleo Tecnológico en España',
          caption: 'Agregador especializado de ofertas IT, salarios reales y empresas tecnológicas en España.',
        },
        {
          imageLoc: `${BASE_URL}/logo.png`,
          title: 'Logotipo oficial de Portal Trabajo IT',
          caption: 'Identidad visual de Portal Trabajo IT España.',
        },
      ],
    },
    {
      loc: `${BASE_URL}/salarios`,
      images: [
        {
          imageLoc: `${BASE_URL}/og-image.png`,
          title: 'Calculadora de Salarios IT en España — Percentiles P25, P50 y P75',
          caption: 'Consulta rangos salariales reales brutos anuales por stack, ciudad y senioridad.',
        },
      ],
    },
    {
      loc: `${BASE_URL}/trabajo-remoto`,
      images: [
        {
          imageLoc: `${BASE_URL}/og-image.png`,
          title: 'Ofertas de Trabajo Remoto IT en España y Europa',
          caption: 'Vacantes 100% teletrabajo para desarrolladores, DevOps y especialistas en datos.',
        },
      ],
    },
    {
      loc: `${BASE_URL}/tendencias`,
      images: [
        {
          imageLoc: `${BASE_URL}/og-image.png`,
          title: 'Tendencias del Mercado Laboral IT en España',
          caption: 'Evolución semanal de demanda tecnológica y remuneración en el sector software.',
        },
      ],
    },
    {
      loc: `${BASE_URL}/informe-mercado-it`,
      images: [
        {
          imageLoc: `${BASE_URL}/og-image.png`,
          title: 'Informe Anual del Mercado IT y Salarios en España',
          caption: 'Análisis estadístico de ofertas verificadas, tecnologías líderes y modalidades.',
        },
      ],
    },
    {
      loc: `${BASE_URL}/mapa-empleo`,
      images: [
        {
          imageLoc: `${BASE_URL}/og-image.png`,
          title: 'Mapa de Empleo Tecnológico en España por Comunidades Autónomas',
          caption: 'Distribución geográfica de vacantes IT y salarios medios en España.',
        },
      ],
    },
    {
      loc: `${BASE_URL}/empresas-remotas`,
      images: [
        {
          imageLoc: `${BASE_URL}/og-image.png`,
          title: 'Ranking de Empresas Remotas Contratando Talento IT',
          caption: 'Compañías con posiciones en remoto abiertas para profesionales tecnológicos.',
        },
      ],
    },
    {
      loc: `${BASE_URL}/recursos`,
      images: [
        {
          imageLoc: `${BASE_URL}/og-image.png`,
          title: 'Recursos, Guías de Entrevista y Plantillas de CV para Programadores',
          caption: 'Centro editorial gratuito de carrera tecnológica en España.',
        },
      ],
    },
  ];

  const nodes = staticAssets
    .map(
      (entry) => `
  <url>
    <loc>${escapeXml(entry.loc)}</loc>${entry.images
        .map(
          (img) => `
    <image:image>
      <image:loc>${escapeXml(img.imageLoc)}</image:loc>
      <image:title>${escapeXml(img.title)}</image:title>
      <image:caption>${escapeXml(img.caption)}</image:caption>
    </image:image>`
        )
        .join('')}
  </url>`
    )
    .join('');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">${nodes}
</urlset>`;

  return new Response(xml, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=86400, s-maxage=86400, stale-while-revalidate=604800',
    },
  });
}
