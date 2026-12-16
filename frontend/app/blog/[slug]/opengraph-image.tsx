import { ImageResponse } from 'next/og';
import { getPostBySlug } from '@/lib/blog';
import { buildOgFontsOption } from '@/lib/ogFont';

export const alt = 'Blog de Empleo IT';
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = 'image/png';
export const revalidate = 86400; // Cache 24 horas (CDN)


type Props = {
  params: Promise<{ slug: string }>;
};

export default async function Image({ params }: Props) {
  const { slug } = await params;
  const post = await getPostBySlug(slug);

  const rawTitle = post ? post.title : 'Blog de Empleo Tech';
  const title = rawTitle.length > 90 ? `${rawTitle.slice(0, 87).trimEnd()}...` : rawTitle;
  const titleFontSize = title.length > 65 ? '46px' : '54px';
  const author = post ? post.author : 'Equipo Portal Empleo';
  const date = post ? new Date(post.date).toLocaleDateString('es-ES') : '';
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
          background: 'linear-gradient(135deg, #0b0c0e 0%, #131824 65%, #17224a 100%)',
          padding: '72px 80px',
          fontFamily: fonts ? '"Noto Sans", sans-serif' : 'sans-serif',
          color: '#eef0f3',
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
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none">
            <rect x="4" y="4" width="16" height="16" rx="3" stroke="#5ab9fc" strokeWidth="2" />
            <path d="M8 9h8M8 13h8M8 17h5" stroke="#5ab9fc" strokeWidth="2" strokeLinecap="round" />
          </svg>
          <span
            style={{
              fontSize: '26px',
              fontWeight: 700,
              letterSpacing: '1px',
              color: '#5ab9fc',
            }}
          >
            PORTAL TRABAJO IT · BLOG
          </span>
        </div>

        {/* Contenido Principal */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '16px',
            maxWidth: '1020px',
            margin: '32px 0',
          }}
        >
          <h1
            style={{
              fontSize: titleFontSize,
              fontWeight: 700,
              lineHeight: 1.2,
              color: '#ffffff',
              margin: 0,
              padding: 0,
            }}
          >
            {title}
          </h1>
        </div>

        {/* Fila inferior con info */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '20px',
            width: '100%',
          }}
        >
          {date && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                background: 'rgba(255, 255, 255, 0.08)',
                border: '1px solid rgba(255, 255, 255, 0.14)',
                borderRadius: '8px',
                padding: '12px 22px',
                fontSize: '20px',
                fontWeight: 500,
                color: '#e2e8f0',
              }}
            >
              {date}
            </div>
          )}

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              background: 'rgba(90, 185, 252, 0.12)',
              border: '1px solid rgba(90, 185, 252, 0.3)',
              borderRadius: '8px',
              padding: '12px 22px',
              fontSize: '20px',
              fontWeight: 500,
              color: '#5ab9fc',
            }}
          >
            {author}
          </div>

          <div
            style={{
              marginLeft: 'auto',
              display: 'flex',
              alignItems: 'center',
              background: '#1f2de6',
              borderRadius: '8px',
              padding: '12px 28px',
              fontSize: '20px',
              fontWeight: 600,
              color: '#ffffff',
            }}
          >
            Leer Artículo →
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
