import { ImageResponse } from 'next/og';
import pool from '@/lib/db';
import { buildOgFontsOption } from '@/lib/ogFont';
import { ACTIVE_MODERATED_JOB_SQL, RELEVANT_IT_SCOPE_SQL } from '@/lib/jobFiltersSql';

export const alt = 'Portal Trabajo IT — Ofertas de Empleo Tecnológico';
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = 'image/png';
export const revalidate = 86400; // Cache 24 horas (CDN)

async function getJobsCount(): Promise<number> {
  const client = await pool.connect();
  try {
    const result = await client.query(
      `SELECT COUNT(*) AS count FROM jobs WHERE ${ACTIVE_MODERATED_JOB_SQL} AND ${RELEVANT_IT_SCOPE_SQL}`
    );
    const val = result.rows?.[0]?.count ?? 0;
    const parsed = parseInt(String(val), 10);
    return Number.isNaN(parsed) ? 0 : parsed;
  } catch (error) {
    console.error('Error loading jobs count for Home OG Image:', error);
    return 0;
  } finally {
    client.release();
  }
}

export default async function Image() {
  const totalJobs = await getJobsCount();
  const fonts = buildOgFontsOption();

  return new ImageResponse(
    (
      <div
        style={{
          height: '100%',
          width: '100%',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          background: 'linear-gradient(135deg, #0b0c0e 0%, #131824 65%, #17224a 100%)',
          padding: '72px 80px',
          fontFamily: fonts ? '"Noto Sans", sans-serif' : 'sans-serif',
          color: '#eef0f3',
        }}
      >
        {/* Cabecera / Logo SVG */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '14px',
          }}
        >
          <svg width="32" height="32" viewBox="0 0 24 24" fill="none">
            <path d="M5 17h14M5 12h14M5 7h10" stroke="#5ab9fc" strokeWidth="2.5" strokeLinecap="round" />
          </svg>
          <span
            style={{
              fontSize: '30px',
              fontWeight: 700,
              letterSpacing: '1px',
              color: '#5ab9fc',
            }}
          >
            PORTAL TRABAJO IT
          </span>
        </div>

        {/* Sección principal */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '16px',
            maxWidth: '1000px',
          }}
        >
          <span
            style={{
              fontSize: '22px',
              fontWeight: 700,
              color: '#34d399',
              textTransform: 'uppercase',
              letterSpacing: '3px',
            }}
          >
            Agregador de Empleo y Salarios IT
          </span>
          <h1
            style={{
              fontSize: '54px',
              fontWeight: 700,
              lineHeight: 1.15,
              color: '#ffffff',
              margin: 0,
              padding: 0,
            }}
          >
            Encuentra tu próximo puesto tecnológico en España
          </h1>
        </div>

        {/* Fila inferior con recuento verificado y stacks */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '20px',
            width: '100%',
          }}
        >
          {totalJobs > 0 && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                background: 'rgba(52, 211, 153, 0.14)',
                border: '1px solid rgba(52, 211, 153, 0.35)',
                borderRadius: '10px',
                padding: '14px 24px',
              }}
            >
              <span style={{ fontSize: '24px', fontWeight: 700, color: '#34d399' }}>
                {totalJobs.toLocaleString('es-ES')} vacantes activas hoy
              </span>
            </div>
          )}

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              background: 'rgba(255, 255, 255, 0.06)',
              border: '1px solid rgba(255, 255, 255, 0.14)',
              borderRadius: '10px',
              padding: '14px 24px',
              color: '#e2e8f0',
              fontSize: '20px',
              fontWeight: 500,
            }}
          >
            React · Java · Python · Node · Cloud
          </div>

          <div
            style={{
              marginLeft: 'auto',
              display: 'flex',
              alignItems: 'center',
              background: '#1f2de6',
              borderRadius: '10px',
              padding: '14px 28px',
              fontSize: '20px',
              fontWeight: 600,
              color: '#ffffff',
            }}
          >
            Buscar Trabajo →
          </div>
        </div>
      </div>
    ),
    {
      ...size,
      ...(fonts ? { fonts } : {}),
    }
  );
}
