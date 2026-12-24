import { ImageResponse } from 'next/og';
import { NextRequest, NextResponse } from 'next/server';
import { calculateSalaryStats, DISPLAY_CITIES, DISPLAY_LEVELS, TECH_DETAILS } from '@/lib/salarios';
import { getClientIp, salariosLimiter } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

/**
 * M05-006: Generador OG dinámico personalizado para comparativas y resultados de /salarios (1200x630).
 */
export async function GET(request: NextRequest) {
  const rl = await salariosLimiter.limitAsync(getClientIp(request));
  if (!rl.success) {
    return new NextResponse(null, { status: 429 });
  }

  const sp = request.nextUrl.searchParams;
  const rawTech = (sp.get('tech') || '').slice(0, 40).toLowerCase().trim();
  const rawLocation = (sp.get('location') || '').slice(0, 40).toLowerCase().trim();
  const rawExperience = (sp.get('experience') || '').slice(0, 30).toLowerCase().trim();
  const currentRaw = sp.get('current');
  const pctRaw = sp.get('pct');

  // Allowlist estricta: evita spoofing visual y claves de caché arbitrarias
  const tech = rawTech && TECH_DETAILS[rawTech] ? rawTech : '';
  const location = rawLocation && DISPLAY_CITIES[rawLocation] ? rawLocation : '';
  const experience = rawExperience && DISPLAY_LEVELS[rawExperience] ? rawExperience : '';

  const techLabel = tech ? TECH_DETAILS[tech].label : 'IT España';
  const locLabel = location ? DISPLAY_CITIES[location].label : 'Toda España';
  const expLabel = experience ? DISPLAY_LEVELS[experience].label : '';

  const stats = await calculateSalaryStats(tech, location, experience).catch(() => ({
    count: 0,
    average: 42500,
    median: 40000,
    p25: 30000,
    p75: 55000,
    min: null,
    max: null,
  }));

  const avg = stats.average || 42500;
  const med = stats.median || avg;
  let badgeDelta = '';
  if (pctRaw && /^-?\d{1,3}$/.test(pctRaw.trim())) {
    const d = Number(pctRaw.trim());
    badgeDelta = d >= 0 ? `Tu perfil está un +${d}% sobre la media` : `Tu perfil está un ${d}% respecto a la media`;
  } else if (currentRaw && /^\d{4,6}$/.test(currentRaw.trim())) {
    const cur = Number(currentRaw.trim());
    const d = Math.round(((cur - avg) / avg) * 100);
    badgeDelta = d >= 0 ? `Tu perfil está un +${d}% sobre la media` : `Tu perfil está un ${d}% respecto a la media`;
  }

  return new ImageResponse(
    (
      <div
        style={{
          height: '100%',
          width: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          background: 'linear-gradient(135deg, #0f172a 0%, #1e293b 55%, #172554 100%)',
          padding: '64px',
          fontFamily: 'sans-serif',
          color: 'white',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
          <span style={{ fontSize: 22, color: '#93c5fd', fontWeight: 700, letterSpacing: '0.06em' }}>
            PORTAL TRABAJO IT · BARÓMETRO SALARIAL 2026
          </span>
          <span style={{ fontSize: 20, color: '#94a3b8' }}>portalempleoit.com/salarios</span>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div style={{ display: 'flex', fontSize: 48, fontWeight: 700, lineHeight: 1.15 }}>
            {`${techLabel}${expLabel ? ` (${expLabel})` : ''} · ${locLabel}`}
          </div>
          {badgeDelta ? (
            <div
              style={{
                display: 'flex',
                alignSelf: 'flex-start',
                padding: '10px 22px',
                borderRadius: 12,
                background: 'rgba(16, 185, 129, 0.18)',
                border: '1px solid rgba(52, 211, 153, 0.45)',
                color: '#6ee7b7',
                fontSize: 26,
                fontWeight: 600,
              }}
            >
              {badgeDelta}
            </div>
          ) : null}
        </div>

        <div style={{ display: 'flex', gap: 40, alignItems: 'flex-end', borderTop: '1px solid rgba(148,163,184,0.25)', paddingTop: 28 }}>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <span style={{ fontSize: 18, color: '#94a3b8' }}>MEDIA ANUAL</span>
            <span style={{ fontSize: 44, fontWeight: 700, color: '#f8fafc' }}>
              {`${avg.toLocaleString('es-ES')} €`}
            </span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <span style={{ fontSize: 18, color: '#94a3b8' }}>MEDIANA (P50)</span>
            <span style={{ fontSize: 44, fontWeight: 700, color: '#34d399' }}>
              {`${med.toLocaleString('es-ES')} €`}
            </span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <span style={{ fontSize: 18, color: '#94a3b8' }}>MUESTRA ANALIZADA</span>
            <span style={{ fontSize: 36, fontWeight: 600, color: '#cbd5e1' }}>
              {stats.count > 0 ? `${stats.count} ofertas` : 'Datos 2026'}
            </span>
          </div>
        </div>
      </div>
    ),
    {
      width: 1200,
      height: 630,
      headers: {
        'Cache-Control': 'public, max-age=3600, s-maxage=3600',
      },
    }
  );
}
