import pool from '@/lib/db';
import { BASE_URL, buildUrlSetXml, STRUCTURAL_FALLBACK_DATE, xmlResponse } from '@/lib/sitemaps';

export const revalidate = 3600;

const DEDICATED_CITIES = ['madrid', 'barcelona', 'valencia', 'malaga', 'sevilla', 'bilbao', 'zaragoza'];

function buildCityEntry(
  citySlug: string,
  lastModified: Date | string | null
): { url: string; lastModified: Date | string; changeFrequency: 'daily'; priority: number; alternates?: Record<string, string> } {
  const url = citySlug === 'remoto' ? `${BASE_URL}/trabajo-remoto` : `${BASE_URL}/trabajo-${citySlug}`;
  const alternates: Record<string, string> | undefined = citySlug === 'barcelona'
    ? {
      'es-ES': `${BASE_URL}/trabajo-barcelona`,
      ca: `${BASE_URL}/ca/trabajo-barcelona`,
      'x-default': `${BASE_URL}/trabajo-barcelona`,
    }
    : citySlug === 'bilbao'
      ? {
        'es-ES': `${BASE_URL}/trabajo-bilbao`,
        eu: `${BASE_URL}/eu/trabajo-bilbao`,
        'x-default': `${BASE_URL}/trabajo-bilbao`,
      }
      : undefined;

  return {
    url,
    lastModified: lastModified || STRUCTURAL_FALLBACK_DATE,
    changeFrequency: 'daily' as const,
    priority: 0.9,
    ...(alternates ? { alternates } : {}),
  };
}

export async function GET() {
  const client = await pool.connect();
  try {
    const metricsRes = await client.query(`
      SELECT city_slug, active_count, last_job_created_at
      FROM seo_category_metrics
      WHERE route_type = 'city_hub' AND active_count >= 3
      ORDER BY active_count DESC
    `).catch(() => ({ rows: [] as any[] }));

    const rows = metricsRes.rows || [];
    const entries = rows.length > 0
      ? rows
        .filter((r: any) => r.city_slug === 'remoto' || DEDICATED_CITIES.includes(r.city_slug))
        .flatMap((r: any) => {
          const list = [buildCityEntry(r.city_slug, r.last_job_created_at)];
          if (r.city_slug === 'barcelona') {
            list.push({
              url: `${BASE_URL}/ca/trabajo-barcelona`,
              lastModified: r.last_job_created_at || STRUCTURAL_FALLBACK_DATE,
              changeFrequency: 'daily' as const,
              priority: 0.85,
              alternates: {
                'es-ES': `${BASE_URL}/trabajo-barcelona`,
                ca: `${BASE_URL}/ca/trabajo-barcelona`,
                'x-default': `${BASE_URL}/trabajo-barcelona`,
              },
            });
          } else if (r.city_slug === 'bilbao') {
            list.push({
              url: `${BASE_URL}/eu/trabajo-bilbao`,
              lastModified: r.last_job_created_at || STRUCTURAL_FALLBACK_DATE,
              changeFrequency: 'daily' as const,
              priority: 0.85,
              alternates: {
                'es-ES': `${BASE_URL}/trabajo-bilbao`,
                eu: `${BASE_URL}/eu/trabajo-bilbao`,
                'x-default': `${BASE_URL}/trabajo-bilbao`,
              },
            });
          }
          return list;
        })
      : [
        buildCityEntry('remoto', STRUCTURAL_FALLBACK_DATE),
        ...DEDICATED_CITIES.map((c) => buildCityEntry(c, STRUCTURAL_FALLBACK_DATE)),
        {
          url: `${BASE_URL}/ca/trabajo-barcelona`,
          lastModified: STRUCTURAL_FALLBACK_DATE,
          changeFrequency: 'daily' as const,
          priority: 0.85,
          alternates: {
            'es-ES': `${BASE_URL}/trabajo-barcelona`,
            ca: `${BASE_URL}/ca/trabajo-barcelona`,
            'x-default': `${BASE_URL}/trabajo-barcelona`,
          } as Record<string, string>,
        },
        {
          url: `${BASE_URL}/eu/trabajo-bilbao`,
          lastModified: STRUCTURAL_FALLBACK_DATE,
          changeFrequency: 'daily' as const,
          priority: 0.85,
          alternates: {
            'es-ES': `${BASE_URL}/trabajo-bilbao`,
            eu: `${BASE_URL}/eu/trabajo-bilbao`,
            'x-default': `${BASE_URL}/trabajo-bilbao`,
          } as Record<string, string>,
        },
      ];

    return xmlResponse(buildUrlSetXml(entries), 3600);
  } finally {
    client.release();
  }
}
