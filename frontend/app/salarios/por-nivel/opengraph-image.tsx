import pool from '@/lib/db';
import { computeSalaryStatsSummary, type SalaryInput } from '@/lib/salary';
import { SPAIN_NATIONAL_SALARY_FILTER } from '@/lib/salarios';
import { renderStatsHubOgImage } from '@/lib/ogTemplates';

export const alt = 'Salarios IT por Nivel de Experiencia en España';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';
export const revalidate = 86400;

export default async function Image() {
  let jrMed: number | null = null;
  let srMed: number | null = null;
  let leadMed: number | null = null;

  const client = await pool.connect().catch(() => null);
  if (client) {
    try {
      const res = await client.query(`
        SELECT title, salary, salary_min, salary_max, salary_currency
        FROM jobs
        WHERE is_active = TRUE
          AND (moderation_status IS NULL OR moderation_status NOT IN ('pending_ai','flagged_ai','manual_rejected'))
          AND ((salary_min IS NOT NULL AND salary_min > 0) OR (salary IS NOT NULL AND salary != 'Consultar' AND salary != ''))
          ${SPAIN_NATIONAL_SALARY_FILTER}
        ORDER BY created_at DESC
        LIMIT 2500
      `);
      const junior: SalaryInput[] = [];
      const senior: SalaryInput[] = [];
      const lead: SalaryInput[] = [];
      const JUNIOR_RE = /\b(junior|jr\.?|trainee|becario|practicas|prácticas|intern|internship|graduate|entry[- ]level)\b/i;
      const LEAD_RE = /\b(tech lead|architect|arquitecto|principal|staff|head of|vp|cto|engineering manager)\b|\blead\b(?!\s+(?:gen|generation|sales|ventas))/i;
      const SENIOR_RE = /\b(senior|sr\.?)\b/i;

      for (const r of res.rows || []) {
        const t = String(r.title || '');
        if (JUNIOR_RE.test(t)) junior.push(r);
        else if (LEAD_RE.test(t)) lead.push(r);
        else if (SENIOR_RE.test(t)) senior.push(r);
      }

      const jrS = computeSalaryStatsSummary(junior, { minEur: 12000, maxEur: 180000 });
      const srS = computeSalaryStatsSummary(senior, { minEur: 12000, maxEur: 180000 });
      const ldS = computeSalaryStatsSummary(lead, { minEur: 12000, maxEur: 180000 });
      if (jrS.count >= 3) jrMed = jrS.median;
      if (srS.count >= 3) srMed = srS.median;
      if (ldS.count >= 3) leadMed = ldS.median;
    } catch {}
    finally {
      client.release();
    }
  }

  return renderStatsHubOgImage({
    eyebrow: `SALARIOS POR SENIORIDAD · ${new Date().getFullYear()}`,
    title: 'Salarios IT por Nivel en España',
    subtitle: 'Mediana P50 real de perfiles Junior, Senior y Tech Lead.',
    footerRight: 'portalempleoit.com/salarios/por-nivel',
    cards: [
      { label: 'JUNIOR (P50)', value: jrMed !== null ? `${jrMed.toLocaleString('es-ES')} €` : 'En análisis', accent: '#34d399' },
      { label: 'SENIOR (P50)', value: srMed !== null ? `${srMed.toLocaleString('es-ES')} €` : 'En análisis', accent: '#38bdf8' },
      { label: 'TECH LEAD (P50)', value: leadMed !== null ? `${leadMed.toLocaleString('es-ES')} €` : 'En análisis', accent: '#fbbf24' },
    ],
  });
}
