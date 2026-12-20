import { ImageResponse } from 'next/og';
import { getQuiz } from '@/lib/test-nivel';

export const alt = 'Test de Nivel Técnico IT — Portal Trabajo IT';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';
export const revalidate = 86400;

export default async function Image({
  params,
}: {
  params: Promise<{ tech: string }>;
}) {
  const { tech } = await params;
  const quiz = getQuiz(tech.toLowerCase());
  const title = quiz ? quiz.name : 'Tests de Nivel Técnico IT';
  const count = quiz ? quiz.questions.length : 8;
  const mins = quiz ? quiz.timeMinutes : 6;

  return new ImageResponse(
    (
      <div
        style={{
          height: '100%',
          width: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          background: 'linear-gradient(135deg, #0f172a 0%, #1e1b4b 60%, #1e293b 100%)',
          padding: '64px',
          fontFamily: 'sans-serif',
          color: 'white',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
          <span style={{ fontSize: 22, color: '#a5b4fc', fontWeight: 700, letterSpacing: '0.06em' }}>
            PORTAL TRABAJO IT · EVALUACIÓN TÉCNICA
          </span>
          <span style={{ fontSize: 20, color: '#94a3b8' }}>portalempleoit.com/test-nivel</span>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <span
            style={{
              alignSelf: 'flex-start',
              padding: '8px 18px',
              borderRadius: 10,
              background: 'rgba(99, 102, 241, 0.22)',
              border: '1px solid rgba(165, 180, 252, 0.45)',
              color: '#c7d2fe',
              fontSize: 22,
              fontWeight: 600,
              textTransform: 'uppercase',
            }}
          >
            {(quiz?.slug || tech).toUpperCase()}
          </span>
          <div style={{ fontSize: 54, fontWeight: 700, lineHeight: 1.1 }}>{title}</div>
          <div style={{ display: 'flex', fontSize: 26, color: '#cbd5e1', maxWidth: '900px' }}>
            {`Mide tu nivel Junior, Mid o Senior con dificultad ponderada en ${mins} minutos.`}
          </div>
        </div>

        <div style={{ display: 'flex', gap: 36, borderTop: '1px solid rgba(148,163,184,0.25)', paddingTop: 24, fontSize: 22, color: '#93c5fd', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
              <path d="M5 13l4 4L19 7" stroke="#93c5fd" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span>{`${count} preguntas técnicas`}</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
              <path d="M5 13l4 4L19 7" stroke="#93c5fd" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span>Dificultad ponderada 1x–3x</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
              <path d="M5 13l4 4L19 7" stroke="#93c5fd" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span>Ofertas adaptadas a tu nivel</span>
          </div>
        </div>
      </div>
    ),
    { width: 1200, height: 630 }
  );
}
