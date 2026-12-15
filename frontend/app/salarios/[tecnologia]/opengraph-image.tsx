import { ImageResponse } from 'next/og';
import pool from '@/lib/db';
import { TECH_DETAILS, getTechSalaryTitleFilter } from '@/lib/salarios';
import { computeSalaryStatsSummary } from '@/lib/salary';

export const alt = 'Radiografía Salarial IT en España';
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = 'image/png';
export const revalidate = 86400;

type Props = {
  params: Promise<{ tecnologia: string }>;
};

async function getStats(techSlug: string) {
  const techInfo = TECH_DETAILS[techSlug];
  const label = techInfo?.label || techSlug.toUpperCase();
  const titleFilter = getTechSalaryTitleFilter(techSlug, label, 1);
  const client = await pool.connect();
  try {
    const res = await client.query(
      `SELECT salary, salary_min, salary_max, salary_currency
       FROM jobs
       WHERE is_active = TRUE
         AND (moderation_status IS NULL OR moderation_status NOT IN ('pending_ai','flagged_ai','manual_rejected'))
         AND ${titleFilter.clause}
         AND (
           (salary_min IS NOT NULL AND salary_min > 0)
           OR (salary IS NOT NULL AND salary != 'Consultar' AND salary != '')
         )
       LIMIT 500`,
      titleFilter.params
    );

    const summary = computeSalaryStatsSummary(res.rows, { minEur: 15000, maxEur: 180000 });
    if (summary.count === 0 || summary.average === null) {
      return { label, count: 0, average: 42000, p25: 28000, median: 40000, p75: 56000 };
    }
    return {
      label,
      count: summary.count,
      average: summary.average,
      p25: summary.p25 ?? 28000,
      median: summary.median ?? 40000,
      p75: summary.p75 ?? 56000,
    };
  } catch {
    return { label, count: 0, average: 42000, p25: 28000, median: 40000, p75: 56000 };
  } finally {
    client.release();
  }
}

export default async function Image({ params }: Props) {
  const { tecnologia } = await params;
  const stats = await getStats(tecnologia.toLowerCase());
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
          background: 'linear-gradient(135deg, #0f172a 0%, #1e1b4b 55%, #2e1065 100%)',
          padding: '64px 72px',
          fontFamily: 'sans-serif',
          color: '#ffffff',
        }}
      >
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              background: 'rgba(251, 191, 36, 0.14)',
              border: '1px solid rgba(251, 191, 36, 0.4)',
              borderRadius: '999px',
              padding: '10px 22px',
              color: '#fbbf24',
              fontSize: '20px',
              fontWeight: 700,
              letterSpacing: '0.06em',
            }}
          >
            {`PORTAL EMPLEO IT · SALARIOS ${year}`}
          </div>
          <div style={{ display: 'flex', color: '#cbd5e1', fontSize: '22px', fontWeight: 600 }}>
            {stats.count > 0 ? `Basado en ${stats.count} ofertas reales` : 'Datos del mercado español'}
          </div>
        </div>

        {/* Center */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={{ display: 'flex', fontSize: '42px', fontWeight: 700, color: '#e2e8f0' }}>
            {`Sueldo ${stats.label} en España`}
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

        {/* Percentiles */}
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
