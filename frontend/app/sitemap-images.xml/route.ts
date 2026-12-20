import { BASE_URL } from '@/lib/constants';

export const revalidate = 86400; // 24 horas (activos estáticos verificados)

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
  // Evitar enumerar miles de rutas dinámicas /opengraph-image (Satori/Resvg),
  // que saturan la CPU y disparan 502/504/429 durante el rastreo de Googlebot.
  const staticAssets = [
    {
      loc: BASE_URL,
      images: [
        {
          imageLoc: `${BASE_URL}/og-image.png`,
          title: 'Portal Trabajo IT — Ofertas de Empleo Tecnológico',
        },
        {
          imageLoc: `${BASE_URL}/logo.png`,
          title: 'Logo Portal Trabajo IT',
        },
      ],
    },
    {
      loc: `${BASE_URL}/salarios`,
      images: [
        {
          imageLoc: `${BASE_URL}/og-image.png`,
          title: 'Calculadora de Salarios IT en España',
        },
      ],
    },
    {
      loc: `${BASE_URL}/trabajo-remoto`,
      images: [
        {
          imageLoc: `${BASE_URL}/og-image.png`,
          title: 'Ofertas de Trabajo Remoto IT en España',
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
