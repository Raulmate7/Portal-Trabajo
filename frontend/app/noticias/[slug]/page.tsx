import { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import Link from 'next/link';
import {
  getPostBySlug,
  getBlogPosts,
  getBlogTombstone,
  extractFaqsFromContent,
  detectPostTechnology,
  getRelatedJobsByPost,
} from '@/lib/blog';
import ContentMetricsTracker from '@/components/ContentMetricsTracker';
import AdBanner from '@/components/AdBanner';
import SubscribeForm from '@/components/SubscribeForm';
import PushSubscribe from '@/components/PushSubscribe';
import Breadcrumbs from '@/components/Breadcrumbs';
import AuthorBox from '@/components/AuthorBox';
import ReadingProgressBar from '@/components/ReadingProgressBar';
import { Markdown } from '@/lib/markdown';
import { BASE_URL, safeJsonLdString } from '@/lib/constants';
import { getJobSlug, slugify } from '@/lib/slug';
import { PSEO_ROLES } from '@/lib/pseoMatrix';
import { isNewsPost, isOrganizationalAuthor, stripCodeBlocks, toSafeIsoString } from '@/lib/blog-helpers';

export const revalidate = 3600; // Cache de 1 hora (ISR)

type Props = {
  params: Promise<{ slug: string }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const resolvedParams = await params;
  const post = await getPostBySlug(resolvedParams.slug);

  if (!post) {
    return {
      title: 'Noticia no encontrada',
      robots: { index: false, follow: false },
    };
  }

  const displayTitle = post.title.replace(/\[(\d{4})-(\d{2})-(\d{2})\]/g, (_m, y, mo, d) => {
    const dt = new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d)));
    if (Number.isNaN(dt.getTime())) return _m;
    return `[${dt.toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}]`;
  });

  return {
    title: displayTitle,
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
  return posts
    .filter((post) => isNewsPost(post))
    .map((post) => ({
      slug: post.slug,
    }));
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

  if (!isNewsPost(post)) {
    permanentRedirect(`/blog/${resolvedParams.slug}`);
  }

  const relatedJobs = await getRelatedJobsByPost(resolvedParams.slug, post.title, post.content);
  const detectedTech = detectPostTechnology(resolvedParams.slug, post.title, post.content);
  const roleInfo = detectedTech !== 'general' ? PSEO_ROLES[detectedTech] : undefined;
  const ctaSlug = roleInfo ? detectedTech : 'informatica-tecnologia';
  const salaryHref = roleInfo ? `/salarios/${ctaSlug}` : '/salarios';
  const isOrgAuthor = isOrganizationalAuthor(post.author);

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

  // Extraer encabezados H2 ignorando bloques de código cercados (R3-M06-017)
  const contentWithoutCode = stripCodeBlocks(post.content);
  const headings: { id: string; text: string }[] = [];
  const h2Regex = /^##\s+([^\n]+)/gm;
  let matchH2;
  while ((matchH2 = h2Regex.exec(contentWithoutCode)) !== null) {
    const text = matchH2[1].trim();
    const id = slugify(text.replace(/<[^>]*>?/gm, ''));
    if (id && text) {
      headings.push({ id, text });
    }
  }

  const safePublishedIso = toSafeIsoString(post.date);
  const safeModifiedIso = toSafeIsoString(post.updatedAt, post.date);
  const authorDisplayName = /^equipo portal empleo$/i.test(post.author || '') ? 'Raúl M.' : (post.author || 'Equipo Portal Trabajo IT');
  const authorAnchorUrl = isOrgAuthor
    ? `${BASE_URL}/sobre-nosotros#equipo-editorial`
    : `${BASE_URL}/sobre-nosotros#${slugify(authorDisplayName) || 'raul-m'}`;

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'NewsArticle',
    headline: post.title,
    description: post.excerpt,
    wordCount: post.content.trim().split(/\s+/).filter(Boolean).length,
    inLanguage: 'es-ES',
    image: [
      `${BASE_URL}/noticias/${resolvedParams.slug}/opengraph-image`
    ],
    ...(safePublishedIso ? { datePublished: safePublishedIso } : {}),
    ...(safeModifiedIso ? { dateModified: safeModifiedIso } : {}),
    author: {
      '@type': isOrgAuthor ? 'Organization' : 'Person',
      name: authorDisplayName,
      url: authorAnchorUrl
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

  const extractedFaqs = extractFaqsFromContent(post.content);
  const faqPageSchema = extractedFaqs.length > 0
    ? {
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        mainEntity: extractedFaqs.map((item) => ({
          '@type': 'Question',
          name: item.question,
          acceptedAnswer: {
            '@type': 'Answer',
            text: item.answer,
          },
        })),
      }
    : null;

  const displayTitle = post.title.replace(/\[(\d{4})-(\d{2})-(\d{2})\]/g, (_m, y, mo, d) => {
    const dt = new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d)));
    if (Number.isNaN(dt.getTime())) return _m;
    return `[${dt.toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}]`;
  });

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] py-8 md:py-10">
      <ReadingProgressBar />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLdString(jsonLd) }} />
      {faqPageSchema && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLdString(faqPageSchema) }} />
      )}

      <div className="wrap">
        <Breadcrumbs items={[
          { label: 'Inicio', href: '/' },
          { label: 'Noticias', href: '/noticias' },
          { label: displayTitle },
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
                  {displayTitle}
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

              {/* CTA contextual a empleos y salarios del stack */}
              <div className="my-8 p-5 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <span className="font-mono text-[12px] uppercase tracking-wider text-[var(--accent-primary)] block mb-1">
                    Mercado Laboral en Tiempo Real
                  </span>
                  <p className="text-[15px] font-medium text-[var(--text-primary)] m-0">
                    {roleInfo
                      ? `Explora vacantes activas y bandas salariales de ${roleInfo.label} en España`
                      : 'Explora vacantes IT activas y compara bandas salariales P25–P75'}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2.5 shrink-0">
                  <Link href={`/trabajos/${ctaSlug}`} className="btn-primary min-h-[44px] inline-flex items-center px-4 text-[13px]">
                    Ver Ofertas {roleInfo?.label || 'IT'} →
                  </Link>
                  <Link href={salaryHref} className="min-h-[44px] inline-flex items-center px-4 text-[13px] font-medium rounded-[var(--r-md)] border border-[var(--border-subtle)] text-[var(--text-primary)] hover:border-[var(--accent-primary)] transition-colors">
                    Salarios {roleInfo?.label || 'IT'} →
                  </Link>
                </div>
              </div>

              {relatedJobs.length > 0 && (
                <div className="my-8 pt-6 border-t border-[var(--border-subtle)]">
                  <h3 className="text-lg font-medium text-[var(--text-primary)] mb-4">
                    {roleInfo ? `Últimas ofertas de ${roleInfo.label}` : 'Ofertas IT destacadas'}
                  </h3>
                  <div className="space-y-3">
                    {relatedJobs.map((job: any) => {
                      const jobSlug = getJobSlug(job);
                      return (
                        <div key={job.id} className="p-4 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] hover:border-[var(--accent-primary)] transition-colors flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3">
                          <div>
                            <Link href={`/job/${jobSlug}`} className="font-medium text-[15px] text-[var(--text-primary)] hover:text-[var(--accent-primary)] hover:underline">
                              {job.title}
                            </Link>
                            <div className="text-[13px] text-[var(--text-secondary)] mt-1">{job.company} · {job.location}</div>
                          </div>
                          <Link href={`/job/${jobSlug}`} className="btn-primary min-h-[44px] inline-flex items-center justify-center text-[13px] px-4 shrink-0">
                            Ver Oferta →
                          </Link>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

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
                emitSchema={false}
                hideAiNotice={true}
                hideMetaBar={true}
              />
            </article>
          </div>
        </div>
      </div>
      <ContentMetricsTracker slug={resolvedParams.slug} />
    </main>
  );
}
