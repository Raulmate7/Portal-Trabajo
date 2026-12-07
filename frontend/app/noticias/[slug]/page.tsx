import { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import Link from 'next/link';
import { getPostBySlug, getBlogPosts, getBlogTombstone } from '@/lib/blog';
import ContentMetricsTracker from '@/components/ContentMetricsTracker';
import AdBanner from '@/components/AdBanner';
import SubscribeForm from '@/components/SubscribeForm';
import PushSubscribe from '@/components/PushSubscribe';
import Breadcrumbs from '@/components/Breadcrumbs';
import AuthorBox from '@/components/AuthorBox';
import { Markdown } from '@/lib/markdown';
import { BASE_URL, safeJsonLdString } from '@/lib/constants';

export const revalidate = 3600; // Cache de 1 hora (ISR)

type Props = {
  params: Promise<{ slug: string }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const resolvedParams = await params;
  const post = await getPostBySlug(resolvedParams.slug);

  if (!post) {
    return { title: 'Noticia no encontrada' };
  }

  const queryParam = ''; // Para canonical

  return {
    title: post.title,
    description: post.excerpt,
    robots: {
      index: true,
      follow: true,
      googleBot: {
        index: true,
        follow: true,
        'max-image-preview': 'large',
        'max-snippet': -1,
      },
    },
    alternates: {
      canonical: `${BASE_URL}/noticias/${resolvedParams.slug}`,
      languages: {
        'es-ES': `${BASE_URL}/noticias/${resolvedParams.slug}`,
        'x-default': `${BASE_URL}/noticias/${resolvedParams.slug}`,
      }
    },
    openGraph: {
      title: post.title,
      description: post.excerpt,
      type: 'article',
      publishedTime: post.date,
      authors: [post.author],
      images: [
        {
          url: `${BASE_URL}/noticias/${resolvedParams.slug}/opengraph-image`,
          width: 1200,
          height: 630,
          alt: post.title,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: post.title,
      description: post.excerpt,
      images: [`${BASE_URL}/noticias/${resolvedParams.slug}/opengraph-image`],
    },
  };
}

export async function generateStaticParams() {
  const posts = await getBlogPosts();
  // Solo pre-compilamos las noticias (slug comience con tendencias-)
  return posts
    .filter(post => post.slug.startsWith('tendencias-'))
    .map((post) => ({
      slug: post.slug,
    }));
}

function extractFaqsFromContent(content: string): any {
  const headingRegex = /\n(?:##|###)\s+([^\n]+\?)/g;
  const faqs = [];
  let match;
  
  while ((match = headingRegex.exec(content)) !== null) {
    const question = match[1].trim();
    const startIndex = match.index + match[0].length;
    const nextHeadingMatch = content.slice(startIndex).match(/\n(?:##|###)\s+/);
    const endPosition = nextHeadingMatch && nextHeadingMatch.index !== undefined
      ? startIndex + nextHeadingMatch.index
      : content.length;
      
    const answerMarkdown = content.substring(startIndex, endPosition).trim();
    const rawClean = answerMarkdown
      .replace(/\[([^\]]+)\]\([^\)]+\)/g, '$1')
      .replace(/(\*\*|__|~~|`|^#{1,6}\s*)/gm, '')
      .replace(/\n+/g, ' ')
      .trim();
    const cleanAnswer = rawClean.length > 300
      ? rawClean.slice(0, 300).replace(/\s+\S*$/, '') + '...'
      : rawClean;
      
    faqs.push({
      '@type': 'Question',
      'name': question,
      'acceptedAnswer': {
        '@type': 'Answer',
        'text': cleanAnswer
      }
    });
  }

  if (faqs.length === 0) return null;

  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    'mainEntity': faqs
  };
}

export default async function NewsDetailPage({ params }: Props) {
  const resolvedParams = await params;
  const post = await getPostBySlug(resolvedParams.slug);

  if (!post) {
    const tomb = await getBlogTombstone(resolvedParams.slug);
    if (tomb?.httpAction === '301' && tomb.redirectTo) {
      permanentRedirect(tomb.redirectTo);
    }
    notFound();
  }

  // Dividir el contenido del post en el primer encabezado H2 para insertar publicidad contextual en medio del artículo
  let intro = post.content;
  let restFirst = '';
  let restSecond = '';
  const match = post.content.match(/\n##\s+/);
  if (match && match.index !== undefined) {
    intro = post.content.substring(0, match.index);
    const rest = post.content.substring(match.index);
    
    // Buscar el segundo H2 (descartando el primero que está al inicio de `rest`)
    const secondMatch = rest.slice(1).match(/\n##\s+/);
    if (secondMatch && secondMatch.index !== undefined) {
      const splitIndex = secondMatch.index + 1; // Ajuste por slice(1)
      restFirst = rest.substring(0, splitIndex);
      restSecond = rest.substring(splitIndex);
    } else {
      restFirst = rest;
    }
  }

  // Extraer encabezados H2 para la tabla de contenidos (TOC)
  const headings: { id: string; text: string }[] = [];
  const h2Regex = /\n##\s+([^\n]+)/g;
  let matchH2;
  while ((matchH2 = h2Regex.exec(post.content)) !== null) {
    const text = matchH2[1].trim();
    const id = text
      .toLowerCase()
      .trim()
      .replace(/\s+/g, '-')
      .replace(/[^\w\-]+/g, '')
      .replace(/\-\-+/g, '-')
      .replace(/^-+/, '')
      .replace(/-+$/, '');
    headings.push({ id, text });
  }

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'NewsArticle',
    headline: post.title,
    description: post.excerpt,
    image: [
      `${BASE_URL}/noticias/${resolvedParams.slug}/opengraph-image`
    ],
    datePublished: new Date(post.date).toISOString(),
    dateModified: post.updatedAt ? new Date(post.updatedAt).toISOString() : new Date().toISOString(),
    author: {
      '@type': /sistema|equipo|redacci[oó]n|podcast|editorial/i.test(post.author || '') ? 'Organization' : 'Person',
      name: post.author,
      url: `${BASE_URL}/sobre-nosotros`
    },
    publisher: {
      '@type': 'Organization',
      name: 'Portal Trabajo IT',
      logo: {
        '@type': 'ImageObject',
        url: `${BASE_URL}/logo.png`
      }
    }
  };

  const faqPageSchema = extractFaqsFromContent(post.content);

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] py-8 md:py-10">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLdString(jsonLd) }} />
      {faqPageSchema && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLdString(faqPageSchema) }} />
      )}

      <div className="wrap">
        <Breadcrumbs items={[
          { label: 'Inicio', href: '/' },
          { label: 'Noticias', href: '/noticias' },
          { label: post.title },
        ]} />

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start mt-4">
          {/* Rail TOC Sticky */}
          <aside className="lg:col-span-3 space-y-6 lg:sticky lg:top-24 order-2 lg:order-1">
            {headings.length > 0 && (
              <nav aria-label="Tabla de contenidos" className="ledger-card p-5">
                <h2 className="font-mono text-[13px] font-medium text-[var(--text-muted)] uppercase tracking-wider mb-3">
                  Secciones
                </h2>
                <ul className="space-y-2 text-[13px] border-l border-[var(--border-subtle)] pl-3">
                  {headings.map((h) => (
                    <li key={h.id}>
                      <a href={`#${h.id}`} className="text-[var(--text-secondary)] hover:text-[var(--accent-primary)] font-medium transition-colors block py-0.5 leading-snug">
                        {h.text}
                      </a>
                    </li>
                  ))}
                </ul>
              </nav>
            )}
            <SubscribeForm location="España" />
            <PushSubscribe />
            <AdBanner variant="sidebar" />
          </aside>

          {/* Hoja Documental Modo Read */}
          <div className="lg:col-span-9 order-1 lg:order-2">
            <article className="ledger-card bg-[var(--bg-surface)] p-6 md:p-12">
              <header className="mb-8 measure">
                <span className="font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--accent-primary)] bg-[var(--accent-tint)] border border-[var(--border-subtle)] px-2.5 py-0.5 rounded-[var(--r-sm)] mb-3 inline-block">
                  Tendencias y Mercado IT
                </span>
                <h1 className="text-3xl md:text-[42px] font-medium text-[var(--text-primary)] mb-4 leading-[1.1] tracking-[-0.035em]">
                  {post.title}
                </h1>
                <div className="flex flex-wrap items-center font-mono text-[13px] text-[var(--text-muted)] gap-x-4 gap-y-1 mt-3">
                  <time dateTime={post.date}>
                    Publicado: {new Date(post.date).toLocaleDateString('es-ES', { year: 'numeric', month: 'long', day: 'numeric' })}
                  </time>
                  <span>·</span>
                  <span>{post.author}</span>
                  <span>·</span>
                  <span className="tabular-nums">{Math.max(1, Math.ceil(post.content.split(/\s+/).length / 220))} min de lectura</span>
                </div>
                <p className="mt-4 text-[13px] font-medium text-[var(--accent-primary)] bg-[var(--accent-tint)] border border-[var(--border-subtle)] px-3 py-2 rounded-[var(--r-md)] leading-snug">
                  Transparencia IA (Reglamento UE 2024/1689 Art. 50): Contenido elaborado con asistencia de IA bajo supervisión editorial y datos agregados del portal.
                </p>
              </header>

              <div className="measure prose max-w-none text-[var(--text-primary)] leading-[1.7] text-[17px] mb-8">
                <Markdown content={intro} autoLink={true} isEnglish={false} />
                
                {/* Primer banner de AdSense */}
                {restFirst && (
                  <>
                    <div className="my-8">
                      <AdBanner variant="inline" />
                    </div>
                    <Markdown content={restFirst} autoLink={true} isEnglish={false} />
                  </>
                )}
                
                {/* Segundo banner de AdSense */}
                {restSecond && (
                  <>
                    <div className="my-8">
                      <AdBanner variant="inline" />
                    </div>
                    <Markdown content={restSecond} autoLink={true} isEnglish={false} />
                  </>
                )}
              </div>

              {/* Banner al final */}
              <div className="my-8 border-t border-b border-[var(--border-subtle)] py-6">
                <AdBanner variant="multiplex" />
              </div>

              {/* Caja de Autor y Transparencia Editorial */}
              <AuthorBox
                author={post.author}
                date={post.date}
                updatedAt={post.updatedAt}
                slug={resolvedParams.slug}
                readingTimeMinutes={Math.max(1, Math.ceil(post.content.split(/\s+/).length / 220))}
              />
            </article>
          </div>
        </div>
      </div>
      <ContentMetricsTracker slug={resolvedParams.slug} />
    </main>
  );
}
