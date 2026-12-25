import { ImageResponse } from 'next/og';
import { NextRequest, NextResponse } from 'next/server';
import { calculateSalaryStats, DISPLAY_CITIES, DISPLAY_LEVELS, TECH_DETAILS } from '@/lib/salarios';
import { calculateSpanishNetSalary } from '@/lib/spanishTax';
import { getClientIp, salariosLimiter } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

/**
 * R3-M05-009 & R3-M05-018: Generador OG dinámico honesto (sin cifras sintéticas)
 * con banda visual P25–P75, estimación neta mensual y delta acotado [-80, 250].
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

  let hasDbError = false;
  const stats = await calculateSalaryStats(tech, location, experience).catch(() => {
    hasDbError = true;
    return {
      count: 0,
      average: null,
      median: null,
      p25: null,
      p75: null,
      min: null,
      max: null,
    };
  });

  const hasSample = !hasDbError && stats.count >= 3 && stats.average !== null;
  const avg = hasSample ? stats.average : null;
  const med = hasSample ? (stats.median ?? avg) : null;
  const p25 = hasSample ? stats.p25 : null;
  const p75 = hasSample ? stats.p75 : null;
  const netMonthly = med !== null
    ? calculateSpanishNetSalary({ grossAnnual: med, region: 'general', payments: 12 }).netMonthly
    : null;

  const formatDelta = (rawDelta: number) => {
    const clamped = Math.max(-80, Math.min(250, Math.round(rawDelta)));
    if (clamped > 0) return `Tu perfil está un +${clamped}% por encima de la media`;
    if (clamped < 0) return `Tu perfil está un ${Math.abs(clamped)}% por debajo de la media`;
    return 'Tu perfil está en línea con la media';
  };

  let badgeDelta = '';
  if (pctRaw && /^-?\d{1,3}$/.test(pctRaw.trim())) {
    badgeDelta = formatDelta(Number(pctRaw.trim()));
  } else if (avg !== null && currentRaw && /^\d{4,6}$/.test(currentRaw.trim())) {
    const cur = Number(currentRaw.trim());
    if (cur >= 10000 && cur <= 300000) {
      badgeDelta = formatDelta(((cur - avg) / avg) * 100);
    }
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
          padding: '60px 64px',
          fontFamily: 'sans-serif',
          color: 'white',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
          <span style={{ fontSize: 22, color: '#93c5fd', fontWeight: 700, letterSpacing: '0.06em' }}>
            {`PORTAL TRABAJO IT · BARÓMETRO SALARIAL ${new Date().getFullYear()}`}
          </span>
          <span style={{ fontSize: 20, color: '#94a3b8' }}>portalempleoit.com/salarios</span>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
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
                fontSize: 25,
                fontWeight: 600,
              }}
            >
              {badgeDelta}
            </div>
          ) : null}
          {p25 !== null && med !== null && p75 !== null && p75 > p25 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, width: '100%', maxWidth: 820, marginTop: 4 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 18, color: '#cbd5e1', fontWeight: 600 }}>
                <span>{`P25: ${p25.toLocaleString('es-ES')} €`}</span>
                <span>{`P50: ${med.toLocaleString('es-ES')} €`}</span>
                <span>{`P75: ${p75.toLocaleString('es-ES')} €`}</span>
              </div>
              <div
                style={{
                  display: 'flex',
                  position: 'relative',
                  width: '100%',
                  height: 16,
                  borderRadius: 999,
                  background: 'rgba(148, 163, 184, 0.25)',
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    width: `${Math.max(8, Math.min(92, Math.round(((med - p25) / (p75 - p25)) * 100)))}%`,
                    height: '100%',
                    background: 'linear-gradient(90deg, #38bdf8 0%, #34d399 100%)',
                    borderRadius: 999,
                  }}
                />
              </div>
            </div>
          ) : null}
        </div>

        <div style={{ display: 'flex', gap: 36, alignItems: 'flex-end', borderTop: '1px solid rgba(148,163,184,0.25)', paddingTop: 26 }}>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <span style={{ fontSize: 17, color: '#94a3b8' }}>MEDIA ANUAL</span>
            <span style={{ fontSize: 42, fontWeight: 700, color: '#f8fafc' }}>
              {avg !== null ? `${avg.toLocaleString('es-ES')} €` : 'En análisis'}
            </span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <span style={{ fontSize: 17, color: '#94a3b8' }}>MEDIANA (P50)</span>
            <span style={{ fontSize: 42, fontWeight: 700, color: '#34d399' }}>
              {med !== null ? `${med.toLocaleString('es-ES')} €` : 'N/D'}
            </span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <span style={{ fontSize: 17, color: '#94a3b8' }}>NETO MENSUAL EST.</span>
            <span style={{ fontSize: 38, fontWeight: 700, color: '#38bdf8' }}>
              {netMonthly !== null ? `~${netMonthly.toLocaleString('es-ES')} €` : 'N/D'}
            </span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', marginLeft: 'auto' }}>
            <span style={{ fontSize: 17, color: '#94a3b8' }}>MUESTRA</span>
            <span style={{ fontSize: 30, fontWeight: 600, color: '#cbd5e1' }}>
              {hasSample ? `${stats.count} ofertas` : 'Muestra <3'}
            </span>
          </div>
        </div>
      </div>
    ),
    {
      width: 1200,
      height: 630,
      headers: {
        'Cache-Control': hasSample
          ? 'public, max-age=3600, s-maxage=3600'
          : 'public, max-age=60, s-maxage=60',
      },
    }
  );
}
