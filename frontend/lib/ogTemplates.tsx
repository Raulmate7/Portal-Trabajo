import { ImageResponse } from 'next/og';

export interface OgHubMetricCard {
  label: string;
  value: string;
  accent?: string;
}

export interface OgHubTemplateProps {
  eyebrow: string;
  title: string;
  subtitle: string;
  cards: OgHubMetricCard[];
  footerRight?: string;
}

/**
 * R3-M05-030: Plantilla Satori compartida rápida (sin filter: blur, pesos estándar, display: flex estricto).
 */
export function renderStatsHubOgImage({
  eyebrow,
  title,
  subtitle,
  cards,
  footerRight = 'portalempleoit.com',
}: OgHubTemplateProps) {
  return new ImageResponse(
    (
      <div
        style={{
          height: '100%',
          width: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          background: 'linear-gradient(135deg, #0f172a 0%, #172554 55%, #1e1b4b 100%)',
          padding: '64px 72px',
          fontFamily: 'sans-serif',
          color: '#ffffff',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              background: 'rgba(56, 189, 248, 0.14)',
              border: '1px solid rgba(56, 189, 248, 0.45)',
              borderRadius: '999px',
              padding: '10px 22px',
              color: '#38bdf8',
              fontSize: '20px',
              fontWeight: 700,
              letterSpacing: '0.06em',
            }}
          >
            {eyebrow}
          </div>
          <div style={{ display: 'flex', color: '#cbd5e1', fontSize: '22px', fontWeight: 600 }}>
            {footerRight}
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', maxWidth: '1020px' }}>
          <div style={{ display: 'flex', fontSize: '54px', fontWeight: 800, lineHeight: 1.12, color: '#ffffff' }}>
            {title}
          </div>
          <div style={{ display: 'flex', fontSize: '26px', fontWeight: 600, color: '#94a3b8' }}>
            {subtitle}
          </div>
        </div>

        <div style={{ display: 'flex', gap: '24px', width: '100%' }}>
          {cards.slice(0, 3).map((card) => (
            <div
              key={card.label}
              style={{
                flex: 1,
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
                background: 'rgba(255, 255, 255, 0.06)',
                border: '1px solid rgba(255, 255, 255, 0.14)',
                borderRadius: '18px',
                padding: '22px 26px',
              }}
            >
              <span
                style={{
                  fontSize: '17px',
                  fontWeight: 700,
                  color: card.accent || '#93c5fd',
                  letterSpacing: '0.06em',
                }}
              >
                {card.label}
              </span>
              <span style={{ fontSize: '34px', fontWeight: 800, color: '#ffffff' }}>
                {card.value}
              </span>
            </div>
          ))}
        </div>
      </div>
    ),
    { width: 1200, height: 630 }
  );
}
