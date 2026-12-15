import { ImageResponse } from 'next/og';
import pool from '@/lib/db';
import { TECH_DETAILS, DISPLAY_CITIES, getTechSalaryTitleFilter } from '@/lib/salarios';
import { computeSalaryStatsSummary } from '@/lib/salary';

export const alt = 'Radiografía Salarial IT por Ciudad';
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = 'image/png';
export const revalidate = 86400;

type Props = {
  params: Promise<{ tecnologia: string; ciudad: string }>;
};

async function getStats(techSlug: string, citySlug: string) {
  const techInfo = TECH_DETAILS[techSlug];
  const cityInfo = DISPLAY_CITIES[citySlug];
  const techLabel = techInfo?.label || techSlug.toUpperCase();
  const locText = citySlug === 'remoto' ? 'en Remoto' : `en ${cityInfo?.label || citySlug}`;

  const titleFilter = getTechSalaryTitleFilter(techSlug, techLabel, 1);
  const pIdx = titleFilter.nextParamIndex;
  const client = await pool.connect();
  try {
    let sql = `
      SELECT salary, salary_min, salary_max, salary_currency
      FROM jobs
      WHERE is_active = TRUE
        AND (moderation_status IS NULL OR moderation_status NOT IN ('pending_ai','flagged_ai','manual_rejected'))
        AND ${titleFilter.clause}
        AND (
          (salary_min IS NOT NULL AND salary_min > 0)
          OR (salary IS NOT NULL AND salary != 'Consultar' AND salary != '')
        )
    `;
    const paramsArr = [...titleFilter.params];
    if (citySlug === 'remoto') {
      sql += ` AND (location ILIKE $${pIdx} OR location ILIKE $${pIdx + 1} OR location ILIKE $${pIdx + 2} OR location ILIKE $${pIdx + 3})`;
      paramsArr.push('%remoto%', '%remote%', '%worldwide%', '%teletrabajo%');
    } else {
      sql += ` AND location ILIKE $${pIdx}`;
      paramsArr.push(`%${citySlug}%`);
    }
    sql += ` LIMIT 400`;

    const res = await client.query(sql, paramsArr);
    const summary = computeSalaryStatsSummary(res.rows, { minEur: 15000, maxEur: 180000 });
    if (summary.count === 0 || summary.average === null) {
      return { techLabel, locText, count: 0, average: 44000, p25: 29000, median: 42000, p75: 58000 };
    }
    return {
      techLabel,
      locText,
      count: summary.count,
      average: summary.average,
      p25: summary.p25 ?? 29000,
      median: summary.median ?? 42000,
      p75: summary.p75 ?? 58000,
    };
  } catch {
    return { techLabel, locText, count: 0, average: 44000, p25: 29000, median: 42000, p75: 58000 };
  } finally {
    client.release();
  }
}

export default async function Image({ params }: Props) {
  const { tecnologia, ciudad } = await params;
  const stats = await getStats(tecnologia.toLowerCase(), ciudad.toLowerCase());
  const year = new Date().getFullYear();

  return new ImageResponse(
    (
      <div
        style={{
          height: '100%',
          width: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          background: 'linear-gradient(135deg, #0f172a 0%, #172554 55%, #1e1b4b 100%)',
          padding: '64px 72px',
          fontFamily: 'sans-serif',
          color: '#ffffff',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              background: 'rgba(56, 189, 248, 0.14)',
              border: '1px solid rgba(56, 189, 248, 0.45)',
              borderRadius: '999px',
              padding: '10px 22px',
              color: '#38bdf8',
              fontSize: '20px',
              fontWeight: 700,
              letterSpacing: '0.06em',
            }}
          >
            {`SALARIOS IT ${year} · RADIOGRAFÍA LOCAL`}
          </div>
          <div style={{ display: 'flex', color: '#cbd5e1', fontSize: '22px', fontWeight: 600 }}>
            {stats.count > 0 ? `${stats.count} ofertas analizadas` : 'Portal Empleo IT'}
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={{ display: 'flex', fontSize: '42px', fontWeight: 700, color: '#e2e8f0' }}>
            {`Sueldo ${stats.techLabel} ${stats.locText}`}
          </div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: '18px' }}>
            <span style={{ fontSize: '104px', fontWeight: 800, color: '#fbbf24', lineHeight: 1 }}>
              {`${stats.average.toLocaleString('es-ES')}€`}
            </span>
            <span style={{ fontSize: '34px', fontWeight: 600, color: '#94a3b8' }}>
              / año bruto medio
            </span>
          </div>
        </div>

        <div style={{ display: 'flex', gap: '24px', width: '100%' }}>
          {[
            { title: 'P25 · JUNIOR', value: `${stats.p25.toLocaleString('es-ES')}€`, accent: '#38bdf8' },
            { title: 'MEDIANA (P50)', value: `${stats.median.toLocaleString('es-ES')}€`, accent: '#a78bfa' },
            { title: 'P75 · SENIOR', value: `${stats.p75.toLocaleString('es-ES')}€`, accent: '#34d399' },
          ].map((item) => (
            <div
              key={item.title}
              style={{
                flex: 1,
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
                background: 'rgba(255, 255, 255, 0.06)',
                border: '1px solid rgba(255, 255, 255, 0.14)',
                borderRadius: '18px',
                padding: '22px 26px',
              }}
            >
              <span style={{ fontSize: '18px', fontWeight: 700, color: item.accent, letterSpacing: '0.06em' }}>
                {item.title}
              </span>
              <span style={{ fontSize: '38px', fontWeight: 800, color: '#ffffff' }}>
                {item.value}
              </span>
            </div>
          ))}
        </div>
      </div>
    ),
    { ...size }
  );
}
