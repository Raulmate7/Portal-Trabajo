import pool from '@/lib/db';
import { renderStatsHubOgImage } from '@/lib/ogTemplates';

export const alt = 'Radar de Empresas IT en España';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';
export const revalidate = 86400;

export default async function Image() {
  let top1 = 'En análisis';
  let top2 = 'N/D';
  let top3 = 'N/D';

  const client = await pool.connect().catch(() => null);
  if (client) {
    try {
      const topRes = await client.query(`
        SELECT company, COUNT(*) AS cnt
        FROM jobs
        WHERE is_active = TRUE
          AND (moderation_status IS NULL OR moderation_status NOT IN ('pending_ai','flagged_ai','manual_rejected'))
          AND company IS NOT NULL
          AND LOWER(TRIM(company)) NOT IN ('desconocida', 'startup', 'confidencial', 'confidential', 'n/a', 'unknown', 'empresa', '')
        GROUP BY company
        ORDER BY cnt DESC
        LIMIT 3
      `);
      const rows = topRes.rows || [];
      if (rows[0]) top1 = String(rows[0].company).slice(0, 18);
      if (rows[1]) top2 = String(rows[1].company).slice(0, 18);
      if (rows[2]) top3 = String(rows[2].company).slice(0, 18);
    } catch {}
    finally {
      client.release();
    }
  }

  return renderStatsHubOgImage({
    eyebrow: `RADAR DE EMPRESAS IT · ${new Date().getFullYear()}`,
    title: 'Las 15 Empresas Más Activas en España',
    subtitle: 'Ranking real por volumen de ofertas, transparencia salarial y teletrabajo.',
    footerRight: 'portalempleoit.com/ranking-empresas-it',
    cards: [
      { label: '#1 MÁS VACANTES', value: top1, accent: '#fbbf24' },
      { label: '#2 MÁS VACANTES', value: top2, accent: '#38bdf8' },
      { label: '#3 MÁS VACANTES', value: top3, accent: '#34d399' },
    ],
  });
}
