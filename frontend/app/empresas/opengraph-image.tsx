import pool from '@/lib/db';
import { renderStatsHubOgImage } from '@/lib/ogTemplates';

export const alt = 'Directorio de Empresas IT en España';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';
export const revalidate = 86400;

export default async function Image() {
  let companyCount = 0;
  let activeJobs = 0;
  let topNames: string[] = [];

  const client = await pool.connect().catch(() => null);
  if (client) {
    try {
      const [aggRes, topRes] = await Promise.all([
        client.query(`
          SELECT COUNT(DISTINCT company) AS companies, COUNT(*) AS jobs
          FROM jobs
          WHERE is_active = TRUE
            AND (moderation_status IS NULL OR moderation_status NOT IN ('pending_ai','flagged_ai','manual_rejected'))
            AND company IS NOT NULL
            AND LOWER(TRIM(company)) NOT IN ('desconocida', 'startup', 'confidencial', 'confidential', 'n/a', 'unknown', 'empresa', '')
        `),
        client.query(`
          SELECT company, COUNT(*) AS cnt
          FROM jobs
          WHERE is_active = TRUE
            AND (moderation_status IS NULL OR moderation_status NOT IN ('pending_ai','flagged_ai','manual_rejected'))
            AND company IS NOT NULL
            AND LOWER(TRIM(company)) NOT IN ('desconocida', 'startup', 'confidencial', 'confidential', 'n/a', 'unknown', 'empresa', '')
          GROUP BY company
          ORDER BY cnt DESC
          LIMIT 3
        `),
      ]);
      companyCount = Number(aggRes.rows?.[0]?.companies || 0);
      activeJobs = Number(aggRes.rows?.[0]?.jobs || 0);
      topNames = (topRes.rows || []).map((r: { company?: unknown }) => String(r.company || '')).filter(Boolean);
    } catch {}
    finally {
      client.release();
    }
  }

  return renderStatsHubOgImage({
    eyebrow: `DIRECTORIO IT · ESPAÑA ${new Date().getFullYear()}`,
    title: 'Empresas Tecnológicas Contratando',
    subtitle: 'Compara vacantes activas, salario medio estimado y tasa de teletrabajo.',
    footerRight: 'portalempleoit.com/empresas',
    cards: [
      { label: 'EMPRESAS ACTIVAS', value: companyCount > 0 ? companyCount.toLocaleString('es-ES') : 'N/D', accent: '#38bdf8' },
      { label: 'VACANTES ABIERTAS', value: activeJobs > 0 ? activeJobs.toLocaleString('es-ES') : 'N/D', accent: '#34d399' },
      { label: 'TOP CONTRATACIÓN', value: topNames.length > 0 ? topNames[0].slice(0, 18) : 'En análisis', accent: '#fbbf24' },
    ],
  });
}
