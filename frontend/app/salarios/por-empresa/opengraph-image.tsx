import pool from '@/lib/db';
import { computeSalaryStatsSummary, type SalaryInput } from '@/lib/salary';
import { SPAIN_NATIONAL_SALARY_FILTER } from '@/lib/salarios';
import { renderStatsHubOgImage } from '@/lib/ogTemplates';

export const alt = 'Salarios IT por Empresa en España';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';
export const revalidate = 86400;

export default async function Image() {
  let transparentCompanies = 0;
  let globalMedian: number | null = null;
  let sampleRows = 0;

  const client = await pool.connect().catch(() => null);
  if (client) {
    try {
      const res = await client.query(`
        SELECT company, salary, salary_min, salary_max, salary_currency
        FROM jobs
        WHERE is_active = TRUE
          AND (moderation_status IS NULL OR moderation_status NOT IN ('pending_ai','flagged_ai','manual_rejected'))
          AND company IS NOT NULL
          AND LOWER(TRIM(company)) NOT IN ('desconocida', 'startup', 'confidencial', 'confidential', 'n/a', 'unknown', 'empresa', '')
          AND ((salary_min IS NOT NULL AND salary_min > 0) OR (salary IS NOT NULL AND salary != 'Consultar' AND salary != ''))
          ${SPAIN_NATIONAL_SALARY_FILTER}
        ORDER BY created_at DESC
        LIMIT 2500
      `);
      const byCompany = new Map<string, SalaryInput[]>();
      for (const r of res.rows || []) {
        const name = String(r.company || '').trim();
        if (!name) continue;
        const list = byCompany.get(name) || [];
        list.push(r);
        byCompany.set(name, list);
      }
      transparentCompanies = Array.from(byCompany.values()).filter((rows) => rows.length >= 3).length;
      const summary = computeSalaryStatsSummary(res.rows || [], { minEur: 12000, maxEur: 180000 });
      sampleRows = summary.count;
      if (summary.count >= 3) globalMedian = summary.median;
    } catch {}
    finally {
      client.release();
    }
  }

  return renderStatsHubOgImage({
    eyebrow: `SALARIOS POR EMPRESA · ${new Date().getFullYear()}`,
    title: '¿Qué Empresas Pagan Mejor en España?',
    subtitle: 'Mediana P50, banda P25–P75 y % de transparencia salarial real.',
    footerRight: 'portalempleoit.com/salarios/por-empresa',
    cards: [
      { label: 'MEDIANA GLOBAL', value: globalMedian !== null ? `${globalMedian.toLocaleString('es-ES')} €` : 'En análisis', accent: '#34d399' },
      { label: 'EMPRESAS (n>=3)', value: transparentCompanies > 0 ? transparentCompanies.toLocaleString('es-ES') : 'N/D', accent: '#38bdf8' },
      { label: 'MUESTRA ANALIZADA', value: sampleRows > 0 ? `${sampleRows.toLocaleString('es-ES')} ofertas` : 'N/D', accent: '#fbbf24' },
    ],
  });
}
