import { ImageResponse } from 'next/og';
import pool from '@/lib/db';

// SEC-2026-070: Runtime Node.js conectado directamente a MySQL local (sin proxy HTTP legado)
export const runtime = 'nodejs';
export const revalidate = 86400; // Cache 24 horas (CDN)


export const alt = 'Oferta de Empleo IT';
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = 'image/png';

/** Extrae de forma robusta el ID (numérico o UUID) de un slug o identificador */
function extractJobId(slugOrId: string): string {
  if (!slugOrId) return '';
  const trimmed = slugOrId.trim();

  // 1. Si contiene un UUID v4 (ej. titulo-empresa-550e8400-e29b-41d4-a716-446655440000 o directo)
  const uuidMatch = trimmed.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
  if (uuidMatch) return uuidMatch[0];

  // 2. Si tiene formato con sufijo numérico (ej. developer-react-acme-123 → 123)
  const numericSuffixMatch = trimmed.match(/-(\d+)$/);
  if (numericSuffixMatch) return numericSuffixMatch[1];

  // 3. Si es un entero directo o ID simple
  if (/^\d+$/.test(trimmed)) return trimmed;

  return trimmed;
}

import { formatSalaryEur } from '@/lib/salary';

async function getJobById(id: string) {
  if (!id) return null;
  try {
    const res = await pool.query(
      "SELECT title, title_es, company, location, salary, salary_min, salary_max, salary_currency, is_active, work_mode FROM jobs WHERE id = $1 AND COALESCE(moderation_status, 'auto_scraper') NOT IN ('pending_ai', 'flagged_ai', 'manual_rejected') LIMIT 1",
      [id]
    );
    return res.rows?.[0] ?? null;
  } catch {
    return null;
  }
}

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const resolvedId = extractJobId(id);

  let job = resolvedId ? await getJobById(resolvedId) : null;
  // Fallback si el ID guardado en BD era el slug completo
  if (!job && resolvedId !== id) {
    job = await getJobById(id);
  }

  const safeText = (v: unknown, fallback: string, maxLen: number) => {
    const cleaned = String(v ?? '').replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim();
    return (cleaned || fallback).slice(0, maxLen);
  };

  if (!job) {
    return new ImageResponse(
      (
        <div
          style={{
            height: '100%',
            width: '100%',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            alignItems: 'center',
            background: '#0f172a',
            color: '#ffffff',
            fontFamily: 'sans-serif',
            padding: '60px',
          }}
        >
          <div style={{ fontSize: '36px', fontWeight: 700, color: '#a5b4fc' }}>PORTAL EMPLEO IT</div>
          <div style={{ fontSize: '28px', marginTop: '20px', textAlign: 'center' }}>Ofertas de Empleo Tecnológico en España</div>
        </div>
      ),
      { ...size }
    );
  }

  const isClosed = job.is_active === false || job.is_active === 0;
  const rawTitle = safeText(job.title_es || job.title, 'Oferta de Empleo IT', 80);
  const title = isClosed ? `[Oferta cerrada] ${rawTitle}` : rawTitle;
  const titleFontSize = title.length <= 45 ? '56px' : title.length <= 75 ? '44px' : '36px';
  const company = safeText(job.company, 'Portal Empleo IT', 60);
  const location = safeText(job.location, 'España', 50);
  const salaryInfo = formatSalaryEur(job);
  const salary = salaryInfo.isKnown ? safeText(salaryInfo.text, 'Sueldo Competitivo', 40) : 'Sueldo Competitivo';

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
            background: 'linear-gradient(135deg, #0f172a 0%, #1e1b4b 50%, #311042 100%)',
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
                fontWeight: 700,
                letterSpacing: '1px',
                color: '#a5b4fc',
              }}
            >
              PORTAL EMPLEO IT
            </span>
          </div>

          {/* Cuerpo principal (Detalle del Puesto) */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '16px',
              maxWidth: '1000px',
              margin: '40px 0',
            }}
          >
            <span
              style={{
                fontSize: '22px',
                fontWeight: 600,
                color: '#fbbf24',
                textTransform: 'uppercase',
                letterSpacing: '2px',
              }}
            >
              {company}
            </span>
            <h1
              style={{
                fontSize: titleFontSize,
                fontWeight: 900,
                lineHeight: 1.15,
                color: 'white',
                margin: 0,
                padding: 0,
              }}
            >
              {title}
            </h1>
          </div>

          {/* Fila inferior con metadatos */}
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
                alignItems: 'center',
                background: 'rgba(255, 255, 255, 0.08)',
                border: '1px solid rgba(255, 255, 255, 0.1)',
                borderRadius: '12px',
                padding: '12px 24px',
                fontSize: '20px',
                fontWeight: 600,
                color: '#e2e8f0',
              }}
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="#e2e8f0"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                style={{ marginRight: '8px' }}
              >
                <path d="M12 21s-6-5.686-6-10a6 6 0 1112 0c0 4.314-6 10-6 10z" />
                <circle cx="12" cy="11" r="2.25" />
              </svg>
              {location}
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                background: 'rgba(251, 191, 36, 0.1)',
                border: '1px solid rgba(251, 191, 36, 0.2)',
                borderRadius: '12px',
                padding: '12px 24px',
                fontSize: '20px',
                fontWeight: 700,
                color: '#fbbf24',
              }}
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="#fbbf24"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                style={{ marginRight: '8px' }}
              >
                <circle cx="12" cy="12" r="9" />
                <path d="M15 9.5a3.5 3.5 0 00-5 2.5 3.5 3.5 0 005 2.5" />
                <line x1="7" y1="11" x2="12" y2="11" />
                <line x1="7" y1="13" x2="12" y2="13" />
              </svg>
              {salary}
            </div>

            <div
              style={{
                marginLeft: 'auto',
                display: 'flex',
                alignItems: 'center',
                background: 'linear-gradient(to right, #4f46e5, #7c3aed)',
                borderRadius: '12px',
                padding: '12px 28px',
                fontSize: '20px',
                fontWeight: 700,
                boxShadow: '0 4px 12px rgba(79, 70, 229, 0.3)',
              }}
            >
              Postularse
            </div>
          </div>
        </div>
      ),
      {
        ...size,
      }
    );
  } catch {
    return new ImageResponse(
      (
        <div
          style={{
            height: '100%',
            width: '100%',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            alignItems: 'center',
            background: '#0f172a',
            color: '#ffffff',
            fontFamily: 'sans-serif',
            padding: '60px',
          }}
        >
          <div style={{ fontSize: '36px', fontWeight: 800, color: '#a5b4fc' }}>PORTAL TRABAJO IT</div>
          <div style={{ fontSize: '28px', marginTop: '20px', textAlign: 'center' }}>Ofertas de Empleo Tecnológico en España</div>
        </div>
      ),
      { ...size }
    );
  }
}
