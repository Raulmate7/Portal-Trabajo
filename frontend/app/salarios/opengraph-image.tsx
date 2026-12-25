import { ImageResponse } from 'next/og';
import pool from '@/lib/db';
import { computeSalaryStatsSummary } from '@/lib/salary';
import { SPAIN_NATIONAL_SALARY_FILTER } from '@/lib/salarios';

export const alt = 'Calculadora de Salarios IT';
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = 'image/png';
export const revalidate = 86400; // Cache 24 horas (CDN)


async function getAverageITSalary() {
  const client = await pool.connect();
  try {
    const res = await client.query(
      `SELECT salary, salary_min, salary_max, salary_currency
       FROM jobs
       WHERE is_active = TRUE
         AND (moderation_status IS NULL OR moderation_status NOT IN ('pending_ai','flagged_ai','manual_rejected'))
         AND ((salary_min IS NOT NULL AND salary_min > 0) OR (salary IS NOT NULL AND salary != 'Consultar' AND salary != ''))
         ${SPAIN_NATIONAL_SALARY_FILTER}
       ORDER BY created_at DESC
       LIMIT 2500`
    );
    const summary = computeSalaryStatsSummary(res.rows, { minEur: 12000, maxEur: 180000 });
    return {
      averageSalary: summary.count >= 3 ? summary.average : null,
      totalCount: summary.count,
    };
  } catch (error) {
    console.error("Error calculating average salary for OG:", error);
    return { averageSalary: null as number | null, totalCount: 0 };
  } finally {
    client.release();
  }
}

export default async function Image() {
  const { averageSalary, totalCount } = await getAverageITSalary();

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
          background: 'linear-gradient(135deg, #0f172a 0%, #1e1b4b 50%, #2e1065 100%)',
          padding: '80px',
          fontFamily: 'sans-serif',
          color: 'white',
        }}
      >
        {/* Decoraciones de fondo (radial-gradient en lugar de filter:blur para Satori/CPU) */}
        <div
          style={{
            position: 'absolute',
            top: '-150px',
            right: '-150px',
            width: '450px',
            height: '450px',
            borderRadius: '50%',
            background: 'radial-gradient(circle, rgba(251, 191, 36, 0.24) 0%, rgba(251, 191, 36, 0) 70%)',
          }}
        />
        <div
          style={{
            position: 'absolute',
            bottom: '-100px',
            left: '-100px',
            width: '350px',
            height: '350px',
            borderRadius: '50%',
            background: 'radial-gradient(circle, rgba(99, 102, 241, 0.28) 0%, rgba(99, 102, 241, 0) 70%)',
          }}
        />

        {/* Cabecera / Logo */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
          }}
        >
          <span style={{ fontSize: '32px' }}>💰</span>
          <span
            style={{
              fontSize: '28px',
              fontWeight: 800,
              letterSpacing: '1px',
              backgroundColor: '#818cf8',
              background: 'linear-gradient(to right, #818cf8, #c084fc)',
              backgroundClip: 'text',
              color: 'transparent',
            }}
          >
            PORTAL TRABAJO IT · SALARIOS
          </span>
        </div>

        {/* Titulo */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
            maxWidth: '1000px',
            margin: '20px 0',
          }}
        >
          <span
            style={{
              fontSize: '20px',
              fontWeight: 700,
              color: '#fbbf24',
              letterSpacing: '2.5px',
              textTransform: 'uppercase',
            }}
          >
            Calculadora de Salarios IT
          </span>
          <h1
            style={{
              fontSize: '54px',
              fontWeight: 900,
              lineHeight: 1.2,
              color: 'white',
              margin: 0,
              padding: 0,
            }}
          >
            ¿Cuánto cobran los programadores en España?
          </h1>
        </div>

        {/* Fila inferior con info */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '24px',
            width: '100%',
          }}
        >
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              background: 'rgba(255, 255, 255, 0.06)',
              border: '1px solid rgba(255, 255, 255, 0.1)',
              borderRadius: '16px',
              padding: '16px 28px',
              minWidth: '240px',
            }}
          >
            <span style={{ fontSize: '14px', color: '#94a3b8', fontWeight: 600, textTransform: 'uppercase', marginBottom: '4px' }}>
              📊 Salario Medio IT España
            </span>
            <span style={{ fontSize: '30px', fontWeight: 800, color: '#fbbf24' }}>
              {averageSalary !== null ? `${averageSalary.toLocaleString('es-ES')}€/año` : 'En análisis'}
            </span>
          </div>

          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              background: 'rgba(255, 255, 255, 0.06)',
              border: '1px solid rgba(255, 255, 255, 0.1)',
              borderRadius: '16px',
              padding: '16px 28px',
              minWidth: '240px',
            }}
          >
            <span style={{ fontSize: '14px', color: '#94a3b8', fontWeight: 600, textTransform: 'uppercase', marginBottom: '4px' }}>
              🔎 Muestra de Estudio
            </span>
            <span style={{ fontSize: '30px', fontWeight: 800, color: '#818cf8' }}>
              {totalCount > 0 ? `${totalCount.toLocaleString('es-ES')} ofertas` : 'Miles de ofertas'}
            </span>
          </div>

          <div
            style={{
              marginLeft: 'auto',
              display: 'flex',
              alignItems: 'center',
              background: 'linear-gradient(to right, #4f46e5, #7c3aed)',
              borderRadius: '12px',
              padding: '16px 32px',
              fontSize: '20px',
              fontWeight: 700,
              boxShadow: '0 4px 12px rgba(79, 70, 229, 0.3)',
            }}
          >
            Calcular mi Sueldo →
          </div>
        </div>
      </div>
    ),
    {
      ...size,
    }
  );
}
