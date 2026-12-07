import { ImageResponse } from 'next/og';
import pool from '@/lib/db';
import { extractAnnualSalaryEur } from '@/lib/salary';
import {
  CONTRACT_TYPES,
  EXPERIENCE_SUFFIXES,
  parseSectorSlug,
  SECTOR_DISPLAY_NAME_MAP as displayNameMap,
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

async function getJobsData(
  tec: string,
  ciudad: string,
  dbCategory: string | undefined,
  experiencia: string,
  contrato: string,
  salaryMin: number | null,
  salaryMax: number | null
) {
  let client;
  try {
    client = await pool.connect();
    let sql = "SELECT salary, location, title, description_snippet FROM jobs WHERE is_active = TRUE";
    const paramsQuery: any[] = [];
    let paramIndex = 1;

    if (dbCategory) {
      sql += ` AND category = $${paramIndex}`;
      paramsQuery.push(dbCategory);
      paramIndex++;
    } else if (tec !== 'informatica-tecnologia') {
      if (tec === 'nextjs') {
        sql += ` AND (title ILIKE $${paramIndex} OR title ILIKE $${paramIndex + 1} OR title ILIKE $${paramIndex + 2})`;
        paramsQuery.push('%nextjs%', '%next.js%', '%next-js%');
        paramIndex += 3;
      } else if (tec === 'csharp') {
        sql += ` AND (title ILIKE $${paramIndex} OR title ILIKE $${paramIndex + 1} OR title ILIKE $${paramIndex + 2})`;
        paramsQuery.push('%c#%', '%c-sharp%', '%csharp%');
        paramIndex += 3;
      } else if (tec === 'cybersecurity' || tec === 'ciberseguridad') {
        sql += ` AND (title ILIKE $${paramIndex} OR title ILIKE $${paramIndex + 1} OR title ILIKE $${paramIndex + 2})`;
        paramsQuery.push('%cybersecurity%', '%ciberseguridad%', '%seguridad%');
        paramIndex += 3;
      } else {
        sql += ` AND title ILIKE $${paramIndex}`;
        paramsQuery.push(`%${tec}%`);
        paramIndex++;
      }
    }

    if (ciudad) {
      if (ciudad.toLowerCase() === 'remoto') {
        sql += ` AND (location ILIKE $${paramIndex} OR location ILIKE $${paramIndex + 1} OR location ILIKE $${paramIndex + 2} OR location ILIKE $${paramIndex + 3})`;
        paramsQuery.push('%remoto%', '%remote%', '%worldwide%', '%teletrabajo%');
        paramIndex += 4;
      } else {
        sql += ` AND location ILIKE $${paramIndex}`;
        paramsQuery.push(`%${ciudad}%`);
        paramIndex++;
      }
    }

    if (experiencia && EXPERIENCE_SUFFIXES[experiencia]) {
      const expKeywords = EXPERIENCE_SUFFIXES[experiencia].keywords;
      const expConditions = expKeywords.map(() => {
        const cond = `(title ILIKE $${paramIndex} OR description_snippet ILIKE $${paramIndex})`;
        paramIndex++;
        return cond;
      }).join(' OR ');
      sql += ` AND (${expConditions})`;
      paramsQuery.push(...expKeywords.map(k => `%${k}%`));
    }

    if (contrato && CONTRACT_TYPES[contrato]) {
      const contractKeywords = CONTRACT_TYPES[contrato].keywords;
      const contractConditions = contractKeywords.map(() => {
        const cond = `(title ILIKE $${paramIndex} OR description_snippet ILIKE $${paramIndex})`;
        paramIndex++;
        return cond;
      }).join(' OR ');
      sql += ` AND (${contractConditions})`;
      paramsQuery.push(...contractKeywords.map(k => `%${k}%`));
    }

    if (salaryMin !== null) {
      sql += ` AND COALESCE(salary_max, salary_min) >= $${paramIndex}`;
      paramsQuery.push(salaryMin);
      paramIndex++;
    }
    if (salaryMax !== null) {
      sql += ` AND COALESCE(salary_min, salary_max) <= $${paramIndex}`;
      paramsQuery.push(salaryMax);
      paramIndex++;
    }

    sql += ' ORDER BY created_at DESC LIMIT 250';
    const result = await client.query(sql, paramsQuery);
    return result.rows;
  } catch (error) {
    console.error("Error loading jobs for dynamic OG category:", error);
    return [];
  } finally {
    client?.release();
  }
}

export default async function Image({ params }: Props) {
  const { sector } = await params;
  const sectorSlug = sector.toLowerCase();
  
  const { tec, ciudad, experiencia, contrato, dbCategory, salaryMin, salaryMax } = parseSectorSlug(sectorSlug);
  const jobs = await getJobsData(tec, ciudad, dbCategory, experiencia, contrato, salaryMin, salaryMax);

  const totalJobs = jobs.length;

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
            fontFamily: 'sans-serif',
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
