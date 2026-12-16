import { ImageResponse } from 'next/og';
import { getPostBySlug } from '@/lib/blog';
import { buildOgFontsOption } from '@/lib/ogFont';

export const alt = 'Tendencias IT y Actualidad Tech | Portal Trabajo IT';
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = 'image/png';
export const revalidate = 86400;

type Props = {
  params: Promise<{ slug: string }>;
};

export default async function Image({ params }: Props) {
  const { slug } = await params;
  const post = await getPostBySlug(slug);

  const rawTitle = post ? post.title : 'Actualidad y Tendencias del Empleo IT';
  const title = rawTitle.length > 90 ? `${rawTitle.slice(0, 87).trimEnd()}...` : rawTitle;
  const titleFontSize = title.length > 65 ? '46px' : '54px';
  const author = post ? post.author : 'Equipo Editorial Portal Trabajo IT';
  const parsedDate = post?.date ? new Date(post.date) : null;
  const dateLabel =
    parsedDate && !Number.isNaN(parsedDate.getTime())
      ? parsedDate.toLocaleDateString('es-ES', { month: 'short', year: 'numeric' }).toUpperCase()
      : 'ACTUALIDAD IT';
  const fonts = buildOgFontsOption();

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
          background: 'linear-gradient(135deg, #0b0c0e 0%, #131824 60%, #101f3d 100%)',
          padding: '72px 80px',
          fontFamily: fonts ? '"Noto Sans", sans-serif' : 'sans-serif',
          color: '#eef0f3',
        }}
      >
        {/* Cabecera diferencial de Tendencias & Noticias */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            width: '100%',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none">
              <rect x="3" y="13" width="4" height="8" rx="1" fill="#5ab9fc" />
              <rect x="10" y="9" width="4" height="12" rx="1" fill="#34d399" />
              <rect x="17" y="4" width="4" height="17" rx="1" fill="#5ab9fc" />
            </svg>
            <span
              style={{
                fontSize: '22px',
                fontWeight: 700,
                letterSpacing: '2px',
                color: '#5ab9fc',
              }}
            >
              INFORME DE MERCADO &amp; TENDENCIAS IT
            </span>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              background: 'rgba(52, 211, 153, 0.14)',
              border: '1px solid rgba(52, 211, 153, 0.35)',
              borderRadius: '8px',
              padding: '8px 18px',
              fontSize: '18px',
              fontWeight: 600,
              color: '#34d399',
            }}
          >
            {dateLabel}
          </div>
        </div>

        {/* Titular principal */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '16px',
            maxWidth: '1020px',
          }}
        >
          <h1
            style={{
              fontSize: titleFontSize,
              fontWeight: 700,
              lineHeight: 1.18,
              color: '#ffffff',
              margin: 0,
              padding: 0,
            }}
          >
            {title}
          </h1>
        </div>

        {/* Fila inferior */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '20px',
            width: '100%',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              background: 'rgba(255, 255, 255, 0.07)',
              border: '1px solid rgba(255, 255, 255, 0.14)',
              borderRadius: '8px',
              padding: '12px 22px',
              fontSize: '20px',
              color: '#e2e8f0',
            }}
          >
            Redacción · {author}
          </div>

          <div
            style={{
              marginLeft: 'auto',
              display: 'flex',
              alignItems: 'center',
              background: '#1f2de6',
              borderRadius: '8px',
              padding: '14px 28px',
              fontSize: '20px',
              fontWeight: 600,
              color: '#ffffff',
            }}
          >
            Ver Informe →
          </div>
        </div>
      </div>
    ),
    {
      ...size,
      ...(fonts ? { fonts } : {}),
    }
  );
}
