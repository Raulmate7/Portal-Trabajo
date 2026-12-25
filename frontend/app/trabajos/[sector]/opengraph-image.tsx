import { ImageResponse } from 'next/og';
import pool from '@/lib/db';
import { extractAnnualSalaryEur } from '@/lib/salary';
import { ACTIVE_MODERATED_JOB_SQL } from '@/lib/jobFiltersSql';
import { buildOgFontsOption } from '@/lib/ogFont';
import {
  buildSectorJobsWhereClause,
  CONTRACT_TYPES,
  EXPERIENCE_SUFFIXES,
  parseSectorSlug,
  SECTOR_DISPLAY_NAME_MAP as displayNameMap,
  type ParsedSectorSlug,
} from '@/lib/sectorParser';

export const alt = 'Ofertas de Empleo IT';
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = 'image/png';
export const revalidate = 86400; // Cache 24 horas (CDN)


type Props = {
  params: Promise<{ sector: string }>;
};

async function getJobsData(parsed: ParsedSectorSlug): Promise<{ jobs: any[]; totalCount: number }> {
  let client;
  try {
    client = await pool.connect();
    const { clauses, params } = buildSectorJobsWhereClause(parsed, 1);
    const extraWhere = clauses.length > 0 ? ` AND ${clauses.join(' AND ')}` : '';
    const sampleSql = `
      SELECT salary, salary_min, salary_max, salary_currency, location, title, description_snippet
      FROM jobs
      WHERE ${ACTIVE_MODERATED_JOB_SQL}${extraWhere}
      ORDER BY created_at DESC
      LIMIT 250
    `;
    const countSql = `SELECT COUNT(*) AS total_cnt FROM jobs WHERE ${ACTIVE_MODERATED_JOB_SQL}${extraWhere}`;
    const [sampleRes, countRes] = await Promise.all([
      client.query(sampleSql, params),
      client.query(countSql, params),
    ]);
    return {
      jobs: sampleRes.rows || [],
      totalCount: parseInt(String(countRes.rows?.[0]?.total_cnt ?? sampleRes.rows?.length ?? 0), 10) || 0,
    };
  } catch (error) {
    console.error("Error loading jobs for dynamic OG category:", error);
    return { jobs: [], totalCount: 0 };
  } finally {
    client?.release();
  }
}

export default async function Image({ params }: Props) {
  const { sector } = await params;
  const sectorSlug = sector.toLowerCase();
  
  const parsed = parseSectorSlug(sectorSlug);
  const { tec, ciudad, experiencia, contrato, dbCategory } = parsed;
  const { jobs, totalCount: totalJobs } = await getJobsData(parsed);
  const fonts = buildOgFontsOption();

  // Compute stats
  let countWithSalary = 0;
  let sumSalary = 0;

  for (const job of jobs) {
    const eur = extractAnnualSalaryEur(job, { minEur: 12000, maxEur: 180000 });
    if (eur !== null) {
      sumSalary += eur;
      countWithSalary++;
    }
  }

  const averageSalary = countWithSalary > 0 
    ? `${Math.round(sumSalary / countWithSalary).toLocaleString('es-ES')}€` 
    : 'N/D';

  const categoriaBonita = displayNameMap[tec] || dbCategory || tec.replace(/-/g, ' ');
  const expLabel = experiencia ? ` ${EXPERIENCE_SUFFIXES[experiencia]?.label || ''}` : '';
  const contractLabel = contrato ? ` ${CONTRACT_TYPES[contrato]?.label || ''}` : '';
  const locLabel = ciudad 
    ? (ciudad === 'remoto' ? 'en Remoto' : `en ${ciudad.charAt(0).toUpperCase() + ciudad.slice(1)}`) 
    : 'en España';

  const title = `Empleo de ${categoriaBonita}${expLabel}${contractLabel}`;
  const safeLocLabel = locLabel.length > 42 ? `${locLabel.slice(0, 39)}...` : locLabel;
  const safeTitle = title.length > 70 ? `${title.slice(0, 67)}...` : title;

  try {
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
            fontFamily: fonts ? '"Noto Sans", sans-serif' : 'sans-serif',
            color: 'white',
          }}
        >
          {/* Cabecera / Logo */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '12px',
            }}
          >
            <span
              style={{
                fontSize: '28px',
                fontWeight: 800,
                letterSpacing: '1px',
                color: '#a5b4fc',
              }}
            >
              PORTAL EMPLEO IT
            </span>
          </div>

          {/* Titulo y localización */}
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
                color: '#818cf8',
                letterSpacing: '2px',
                textTransform: 'uppercase',
              }}
            >
              Ofertas de Empleo {safeLocLabel}
            </span>
            <h1
              style={{
                fontSize: '56px',
                fontWeight: 900,
                lineHeight: 1.15,
                color: 'white',
                margin: 0,
                padding: 0,
              }}
            >
              {safeTitle}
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
                minWidth: '220px',
              }}
            >
              <span style={{ fontSize: '14px', color: '#94a3b8', fontWeight: 650, textTransform: 'uppercase', marginBottom: '4px' }}>
                Salario Medio
              </span>
              <span style={{ fontSize: '28px', fontWeight: 800, color: '#fbbf24' }}>
                {averageSalary}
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
                minWidth: '220px',
              }}
            >
              <span style={{ fontSize: '14px', color: '#94a3b8', fontWeight: 650, textTransform: 'uppercase', marginBottom: '4px' }}>
                Ofertas Activas
              </span>
              <span style={{ fontSize: '28px', fontWeight: 800, color: '#34d399' }}>
                {totalJobs} {totalJobs === 1 ? 'vacante' : 'vacantes'}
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
              }}
            >
              Explorar Ofertas →
            </div>
          </div>
        </div>
      ),
      {
        ...size,
        ...(fonts ? { fonts } : {}),
      }
    );
  } catch (error) {
    console.error('Error rendering OG image for sector:', sectorSlug, error);
    return new ImageResponse(
      (
        <div
          style={{
            height: '100%',
            width: '100%',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            padding: '80px',
            background: '#0f172a',
            color: 'white',
            fontFamily: 'sans-serif',
          }}
        >
          <span style={{ fontSize: '28px', color: '#818cf8', marginBottom: '16px' }}>
            PORTAL EMPLEO IT
          </span>
          <span style={{ fontSize: '52px', fontWeight: 800 }}>
            {safeTitle}
          </span>
        </div>
      ),
      { ...size }
    );
  }
}
