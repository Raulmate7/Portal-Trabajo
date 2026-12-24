import { ImageResponse } from 'next/og';
import pool from '@/lib/db';
import { extractAnnualSalaryEur } from '@/lib/salary';
import { slugify } from '@/lib/slug';

export const alt = 'Empleo IT y Salarios';
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = 'image/png';
export const revalidate = 86400; // Cache 24 horas (CDN)


type Props = {
  params: Promise<{ slug: string }>;
};

async function getCompanyData(slug: string) {
  const client = await pool.connect();
  try {
    let targetName: string | null = null;
    try {
      const compRes = await client.query(
        'SELECT canonical_name FROM companies WHERE slug = $1 LIMIT 1',
        [slug.toLowerCase()]
      );
      if (compRes.rows?.[0]?.canonical_name) {
        targetName = String(compRes.rows[0].canonical_name);
      }
    } catch {}

    if (!targetName) {
      try {
        const fastRes = await client.query(
          `SELECT id, title, title_es, company, salary, salary_min, salary_max, salary_currency, location
           FROM jobs
           WHERE is_active = TRUE
             AND (moderation_status IS NULL OR moderation_status NOT IN ('pending_ai','flagged_ai','manual_rejected'))
             AND company_slug = $1
           ORDER BY created_at DESC
           LIMIT 250`,
          [slug.toLowerCase()]
        );
        if (fastRes.rows && fastRes.rows.length > 0) {
          return fastRes.rows;
        }
      } catch {}
    }

    if (!targetName) {
      const distinctRes = await client.query(`
        SELECT DISTINCT company
        FROM jobs
        WHERE is_active = TRUE
          AND (moderation_status IS NULL OR moderation_status NOT IN ('pending_ai','flagged_ai','manual_rejected'))
          AND company IS NOT NULL AND company != ''
      `);
      targetName = (distinctRes.rows || []).find(
        (r: any) => slugify(String(r.company || '')) === slug.toLowerCase()
      )?.company || null;
    }

    if (!targetName) return [];

    const res = await client.query(
      `
      SELECT id, title, title_es, company, salary, salary_min, salary_max, salary_currency, location
      FROM jobs
      WHERE is_active = TRUE
        AND (moderation_status IS NULL OR moderation_status NOT IN ('pending_ai','flagged_ai','manual_rejected'))
        AND company = $1
      ORDER BY created_at DESC
      LIMIT 250
    `,
      [targetName]
    );
    return res.rows;
  } catch (error) {
    console.error("Error loading company jobs for OG Image:", error);
    return [];
  } finally {
    client.release();
  }
}

export default async function Image({ params }: Props) {
  const { slug } = await params;
  const jobs = await getCompanyData(slug);

  const companyName = jobs.length > 0 ? jobs[0].company : 'Empresa Tecnológica';
  const totalJobs = jobs.length;

  // Compute stats
  let countWithSalary = 0;
  let sumSalary = 0;
  let remoteCount = 0;

  for (const job of jobs) {
    const text = `${job.title || ''} ${job.location || ''}`.toLowerCase();
    if (text.includes('remoto') || text.includes('teletrabajo') || text.includes('remote')) {
      remoteCount++;
    }

    const eur = extractAnnualSalaryEur(job, { minEur: 12000, maxEur: 180000 });
    if (eur !== null) {
      sumSalary += eur;
      countWithSalary++;
    }
  }

  const averageSalary = countWithSalary > 0 ? `${Math.round(sumSalary / countWithSalary).toLocaleString('es-ES')}€` : 'N/D';
  const remoteRatio = totalJobs > 0 ? `${Math.round((remoteCount / totalJobs) * 100)}%` : '0%';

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
            background: 'radial-gradient(circle, rgba(99, 102, 241, 0.28) 0%, rgba(99, 102, 241, 0) 70%)',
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
            background: 'radial-gradient(circle, rgba(139, 92, 246, 0.22) 0%, rgba(139, 92, 246, 0) 70%)',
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
          <span style={{ fontSize: '32px' }}>🏢</span>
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
            PORTAL TRABAJO IT · EMPRESAS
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
              color: '#818cf8',
              letterSpacing: '2px',
              textTransform: 'uppercase',
            }}
          >
            Perfil y Estadísticas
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
            {`Trabajar en ${companyName}`}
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
            <span style={{ fontSize: '14px', color: '#94a3b8', fontWeight: 600, textTransform: 'uppercase', marginBottom: '4px' }}>
              💰 Salario Medio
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
            <span style={{ fontSize: '14px', color: '#94a3b8', fontWeight: 600, textTransform: 'uppercase', marginBottom: '4px' }}>
              🌐 Teletrabajo
            </span>
            <span style={{ fontSize: '28px', fontWeight: 800, color: '#a78bfa' }}>
              {remoteRatio}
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
            <span style={{ fontSize: '14px', color: '#94a3b8', fontWeight: 600, textTransform: 'uppercase', marginBottom: '4px' }}>
              💼 Ofertas Activas
            </span>
            <span style={{ fontSize: '28px', fontWeight: 800, color: '#34d399' }}>
              {`${totalJobs} ${totalJobs === 1 ? 'vacante' : 'vacantes'}`}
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
            Ver Ofertas →
          </div>
        </div>
      </div>
    ),
    {
      ...size,
    }
  );
}
