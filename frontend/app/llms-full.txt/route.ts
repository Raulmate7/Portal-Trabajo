import pool from '@/lib/db';
import { BASE_URL } from '@/lib/constants';
import { PSEO_ROLES } from '@/lib/pseoMatrix';

export const revalidate = 3600;

export async function GET() {
  const rowsBySlug = new Map<
    string,
    {
      activeCount: number;
      p25: number | null;
      median: number | null;
      p75: number | null;
      remotePct: number;
    }
  >();

  const client = await pool.connect();
  try {
    const res = await client
      .query(`
        SELECT slug, route_type, active_count, salary_p25, salary_median, salary_p75, remote_pct
        FROM seo_category_metrics
        WHERE route_type IN ('jobs_sector', 'salary')
          AND city_slug IS NULL
          AND seniority_slug IS NULL
        ORDER BY CASE route_type WHEN 'salary' THEN 0 ELSE 1 END
      `)
      .catch(() => ({ rows: [] as any[] }));

    for (const r of res.rows || []) {
      const slug = String(r.slug || '').toLowerCase();
      if (!slug) continue;
      const existing = rowsBySlug.get(slug);
      rowsBySlug.set(slug, {
        activeCount: Math.max(existing?.activeCount || 0, Number(r.active_count || 0)),
        p25: existing?.p25 ?? (r.salary_p25 ? Number(r.salary_p25) : null),
        median: existing?.median ?? (r.salary_median ? Number(r.salary_median) : null),
        p75: existing?.p75 ?? (r.salary_p75 ? Number(r.salary_p75) : null),
        remotePct: Math.max(existing?.remotePct || 0, Number(r.remote_pct || 0)),
      });
    }
  } catch {
  } finally {
    client.release();
  }

  const fmtEur = (n: number | null) => (n && n > 0 ? `${n.toLocaleString('es-ES')}€` : 'N/D');

  const tableRows = Object.entries(PSEO_ROLES).map(([slug, info]) => {
    const m = rowsBySlug.get(slug);
    return `| ${info.label} | ${info.roleTitle} | ${m ? m.activeCount : 0} | ${fmtEur(m?.p25 ?? null)} | ${fmtEur(m?.median ?? null)} | ${fmtEur(m?.p75 ?? null)} | ${m ? `${m.remotePct}%` : 'N/D'} | ${BASE_URL}/salarios/${slug} |`;
  });

  const roleCount = Object.keys(PSEO_ROLES).length;
  const body = `# Portal Trabajo IT España — Resumen Estructurado Completo (${roleCount} Roles)

> Versión extendida para motores de respuesta e investigación técnica (GEO). Datos calculados en EUR brutos anuales sobre ofertas IT activas y moderadas en España.

## Matriz Completa de Roles IT (${roleCount} stacks)

| Stack | Rol principal | Vacantes activas | P25 (EUR/año) | Mediana P50 (EUR/año) | P75 (EUR/año) | % Remoto | Guía Salarial |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :--- |
${tableRows.join('\n')}

## Metodología Estadística
1. **Filtrado de calidad**: Exclusión automática de ofertas pendientes de revisión IA, en cuarentena (\`flagged_ai\`), rechazadas manualmente o fuera del espectro IT.
2. **Normalización monetaria**: Conversión de divisas (USD/GBP/CHF/CAD) y tasas horarias/diarias o pagas mensuales (12/14 pagas) a salario bruto anual en EUR (\`12.000€–180.000€\`).
3. **Actualización**: Sincronización continua de ofertas cada 6 horas y métricas agregadas diarias en \`seo_category_metrics\`.

## Licencia y Atribución
- **Licencia de citas y reutilización**: Creative Commons Attribution 4.0 International (**CC-BY-4.0**) citando explícitamente a [Portal Trabajo IT](${BASE_URL}).
- **Índice resumido**: ${BASE_URL}/llms.txt
`;

  return new Response(body, {
    status: 200,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
    },
  });
}
