import { ImageResponse } from 'next/og';
import { NextRequest, NextResponse } from 'next/server';
import { getQuiz } from '@/lib/test-nivel';
import { getClientIp, salariosLimiter } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

const ALLOWED_LEVELS: Record<string, { label: string; color: string }> = {
  junior: { label: 'Junior', color: '#34d399' },
  mid: { label: 'Mid-Level', color: '#fbbf24' },
  senior: { label: 'Senior', color: '#60a5fa' },
};

/**
 * R3-M05-018: Insignia OG PNG dinámica de resultado de /test-nivel/[tech] con allowlist estricta.
 */
export async function GET(request: NextRequest) {
  const rl = await salariosLimiter.limitAsync(getClientIp(request));
  if (!rl.success) {
    return new NextResponse(null, { status: 429 });
  }

  const sp = request.nextUrl.searchParams;
  const rawTech = (sp.get('tech') || '').slice(0, 40).toLowerCase().trim();
  const rawLevel = (sp.get('level') || '').slice(0, 20).toLowerCase().trim();
  const rawPct = (sp.get('pct') || '').trim();

  const quiz = rawTech ? getQuiz(rawTech) : null;
  const levelInfo = ALLOWED_LEVELS[rawLevel];
  const pct = /^\d{1,3}$/.test(rawPct) ? Math.max(0, Math.min(100, Number(rawPct))) : null;

  if (!quiz || !levelInfo || pct === null) {
    return NextResponse.json(
      { error: 'Parámetros inválidos (requiere tech válido, level=junior|mid|senior y pct=0..100)' },
      { status: 400 }
    );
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
          background: 'linear-gradient(135deg, #0f172a 0%, #1e1b4b 55%, #172554 100%)',
          padding: '64px 72px',
          fontFamily: 'sans-serif',
          color: '#ffffff',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
          <span style={{ fontSize: 22, color: '#93c5fd', fontWeight: 700, letterSpacing: '0.06em' }}>
            PORTAL TRABAJO IT · INSIGNIA DE NIVEL
          </span>
          <span style={{ fontSize: 20, color: '#94a3b8' }}>
            {`portalempleoit.com/test-nivel/${quiz.slug}`}
          </span>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <span style={{ fontSize: 24, color: '#cbd5e1', fontWeight: 600 }}>
            {quiz.name}
          </span>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 24 }}>
            <span style={{ fontSize: 78, fontWeight: 800, color: levelInfo.color, lineHeight: 1 }}>
              {levelInfo.label}
            </span>
            <span style={{ fontSize: 54, fontWeight: 700, color: '#f8fafc', lineHeight: 1 }}>
              {`${pct}%`}
            </span>
          </div>
          <div
            style={{
              display: 'flex',
              width: 760,
              height: 18,
              borderRadius: 999,
              background: 'rgba(148, 163, 184, 0.25)',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                display: 'flex',
                width: `${Math.max(5, pct)}%`,
                height: '100%',
                borderRadius: 999,
                background: levelInfo.color,
              }}
            />
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid rgba(148,163,184,0.25)', paddingTop: 22 }}>
          <span style={{ fontSize: 22, color: '#cbd5e1', fontWeight: 600 }}>
            Evaluación técnica ponderada (1x–3x)
          </span>
          <span style={{ fontSize: 22, color: '#38bdf8', fontWeight: 700 }}>
            {`${new Date().getFullYear()} · España`}
          </span>
        </div>
      </div>
    ),
    {
      width: 1200,
      height: 630,
      headers: {
        'Cache-Control': 'public, max-age=86400, s-maxage=86400',
      },
    }
  );
}
