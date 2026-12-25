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
import { getClusterBySlug, getRelatedPostsForCluster } from '@/lib/blog-clusters';
import AdBanner from '@/components/AdBanner';
import StickyDesktopAd from '@/components/StickyDesktopAd';
import SubscribeForm from '@/components/SubscribeForm';
import PushSubscribe from '@/components/PushSubscribe';
import Breadcrumbs from '@/components/Breadcrumbs';
import AuthorBox from '@/components/AuthorBox';
import { Markdown } from '@/lib/markdown';
import { BASE_URL, safeJsonLdString } from '@/lib/constants';
import { getJobSlug, slugify } from '@/lib/slug';
import { PSEO_ROLES } from '@/lib/pseoMatrix';
import AffiliateCourseCard from '@/components/AffiliateCourseCard';
import ReadingProgressBar from '@/components/ReadingProgressBar';
import { isNewsPost, isOrganizationalAuthor, stripCodeBlocks, toSafeIsoString } from '@/lib/blog-helpers';
import { getIndexableSectorSlugsSet } from '@/lib/seoInsights';

export const revalidate = 3600;

type Props = {
  params: Promise<{ slug: string }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const resolvedParams = await params;
  const post = await getPostBySlug(resolvedParams.slug);

  if (!post) {
    return {
      title: 'Artículo no encontrado',
      robots: { index: false, follow: false },
    };
  }

  const cleanTitle = post.title.trim();
  return {
    title: cleanTitle.length > 48 ? cleanTitle : `${cleanTitle} — Blog`,
    description: post.excerpt,
    alternates: {
      canonical: `${BASE_URL}/blog/${resolvedParams.slug}`,
    },
    robots: {
      index: true,
      follow: true,
      googleBot: {
        index: true,
        follow: true,
        'max-image-preview': 'large',
        'max-snippet': -1,
        'max-video-preview': -1,
      },
    },
    openGraph: {
      title: post.title,
      description: post.excerpt,
      type: 'article',
      publishedTime: post.date,
      authors: [post.author],
      images: [
        {
          url: `/blog/${resolvedParams.slug}/opengraph-image`,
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
      images: [`/blog/${resolvedParams.slug}/opengraph-image`],
    },
  };
}

export async function generateStaticParams() {
  const posts = await getBlogPosts();
  return posts.map((post) => ({
    slug: post.slug,
  }));
}

export default async function BlogPostPage({ params }: Props) {
  const resolvedParams = await params;
  const post = await getPostBySlug(resolvedParams.slug);

  if (!post) {
    if (resolvedParams.slug.startsWith('tendencias-')) {
      permanentRedirect(`/noticias/${resolvedParams.slug}`);
    }
    const tomb = await getBlogTombstone(resolvedParams.slug);
    if (tomb?.httpAction === '301' && tomb.redirectTo) {
      permanentRedirect(tomb.redirectTo);
    }
    notFound();
  }

  if (isNewsPost(post)) {
    permanentRedirect(`/noticias/${resolvedParams.slug}`);
  }

  const [relatedJobs, allPosts, allowedSlugs] = await Promise.all([
    getRelatedJobsByPost(resolvedParams.slug, post.title, post.content),
    getBlogPosts().catch(() => []),
    getIndexableSectorSlugsSet([
      'javascript', 'typescript', 'node', 'nextjs', 'kubernetes', 'flutter',
      'angular', 'react', 'python', 'docker', 'kotlin', 'swift', 'java',
      'ruby', 'aws', 'php', 'csharp', 'go', 'informatica-tecnologia',
    ]).catch(() => null),
  ]);
  const cluster = getClusterBySlug(resolvedParams.slug, post.title);
  const clusterPosts = getRelatedPostsForCluster(resolvedParams.slug, allPosts, 3);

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
  const headings: { id: string; text: string; summaryText: string }[] = [];
  const h2Regex = /^##\s+([^\n]+)/gm;
  let matchH2;
  while ((matchH2 = h2Regex.exec(contentWithoutCode)) !== null) {
    const text = matchH2[1].trim();
    const cleanText = text.replace(/<[^>]*>?/gm, '');
    const id = slugify(cleanText);
    const startIdx = matchH2.index + matchH2[0].length;
    const nextSection = contentWithoutCode.slice(startIdx).search(/\n##\s+/);
    const sectionBody = (nextSection >= 0 ? contentWithoutCode.slice(startIdx, startIdx + nextSection) : contentWithoutCode.slice(startIdx))
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/[*_`>#]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const firstSentence = sectionBody.slice(0, 240).trim();
    if (id && text) {
      headings.push({ id, text, summaryText: firstSentence });
    }
  }

  const imageUrl = `${BASE_URL}/blog/${resolvedParams.slug}/opengraph-image`;
  const wordCount = post.content.trim().split(/\s+/).filter(Boolean).length;
  const isOrgAuthor = isOrganizationalAuthor(post.author);
  const safePublishedIso = toSafeIsoString(post.date);
  const safeModifiedIso = toSafeIsoString(post.updatedAt, post.date);
  const authorDisplayName = /^equipo portal empleo$/i.test(post.author || '') ? 'Raúl M.' : (post.author || 'Equipo Portal Trabajo IT');
  const authorAnchorUrl = isOrgAuthor
    ? `${BASE_URL}/sobre-nosotros#equipo-editorial`
    : `${BASE_URL}/sobre-nosotros#${slugify(authorDisplayName) || 'raul-m'}`;

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': ['BlogPosting', 'TechArticle'],
    headline: post.title,
    description: post.excerpt,
    articleSection: 'Tecnología y Empleo IT',
    wordCount,
    inLanguage: 'es-ES',
    image: {
      '@type': 'ImageObject',
      url: imageUrl,
      width: 1200,
      height: 630
    },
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
        url: `${BASE_URL}/logo.png`,
        width: 512,
        height: 512
      }
    },
    ...(safePublishedIso ? { datePublished: safePublishedIso } : {}),
    ...(safeModifiedIso ? { dateModified: safeModifiedIso } : {}),
    mainEntityOfPage: {
      '@type': 'WebPage',
      '@id': `${BASE_URL}/blog/${resolvedParams.slug}`
    }
  };

  const isHowTo = /\b(c[oó]mo|gu[ií]a|paso a paso|tutorial)\b/i.test(post.title);
  const howToSteps = headings.filter((h) => h.summaryText.length >= 40);
  const howToJsonLd = isHowTo && howToSteps.length >= 3
    ? {
      '@context': 'https://schema.org',
      '@type': 'HowTo',
      name: post.title,
      description: post.excerpt,
      step: howToSteps.map((h, idx) => ({
        '@type': 'HowToStep',
        position: idx + 1,
        name: h.text,
        url: `${BASE_URL}/blog/${resolvedParams.slug}#${h.id}`,
        itemListElement: [
          {
            '@type': 'HowToDirection',
            text: h.summaryText
          }
        ]
      }))
    }
    : null;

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
  const detectedTech = detectPostTechnology(resolvedParams.slug, post.title, post.content);
  const roleInfo = detectedTech !== 'general' ? PSEO_ROLES[detectedTech] : undefined;
  const ctaSlug = roleInfo ? detectedTech : 'informatica-tecnologia';
  const hasLearningKeywords = /\b(aprender|curso|certificaci[oó]n|formaci[oó]n|estudiar)\b/i.test(post.content);

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] py-8 md:py-10">
      <ReadingProgressBar />
      <link
        rel="alternate"
        type="application/rss+xml"
        title="Portal Trabajo IT — Blog y Guías IT"
        href={`${BASE_URL}/feed.xml?type=editorial`}
      />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLdString(jsonLd) }} />
      {howToJsonLd && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLdString(howToJsonLd) }} />
      )}
      {faqPageSchema && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLdString(faqPageSchema) }} />
      )}

      <div className="wrap">
        <Breadcrumbs items={[
          { label: 'Inicio', href: '/' },
          { label: 'Blog', href: '/blog' },
          { label: post.title },
        ]} />

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start mt-4">
          {/* Col 1-3: Rail TOC Sticky + Suscripción */}
          <aside className="lg:col-span-3 space-y-6 lg:sticky lg:top-24 order-2 lg:order-1">
            {headings.length > 0 && (
              <nav aria-label="Tabla de contenidos" className="ledger-card p-5">
                <h2 className="font-mono text-[13px] font-medium text-[var(--text-muted)] uppercase tracking-wider mb-3">
                  Contenidos
                </h2>
                <ul className="space-y-2 text-[13px] border-l border-[var(--border-subtle)] pl-3">
                  {headings.map((h) => (
                    <li key={h.id}>
                      <a
                        href={`#${h.id}`}
                        className="text-[var(--text-secondary)] hover:text-[var(--accent-primary)] font-medium transition-colors block py-0.5 leading-snug"
                      >
                        {h.text}
                      </a>
                    </li>
                  ))}
                </ul>
              </nav>
            )}

            <div className="ledger-card p-5 bg-[var(--bg-surface)] space-y-2">
              <span className="font-mono text-[13px] text-[var(--text-muted)] uppercase tracking-wider block">
                Salarios del sector
              </span>
              <p className="text-[14px] font-medium text-[var(--text-primary)]">
                Consulta bandas reales P25–P75
              </p>
              <Link href="/salarios" className="link-arrow text-[13px] font-medium inline-block pt-1">
                Abrir calculadora →
              </Link>
            </div>

            <SubscribeForm location="España" />
            <PushSubscribe />
            <AdBanner variant="sidebar" enableRefresh={true} />
          </aside>

          {/* Col 4-12: Hoja Documental (Modo Read 65ch) */}
          <div className="lg:col-span-9 order-1 lg:order-2 space-y-8">
            <article className="ledger-card bg-[var(--bg-surface)] p-6 md:p-12">
              <header className="mb-8 measure">
                <span className="inline-block font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--accent-primary)] mb-3">
                  Guía Técnica · {Math.max(1, Math.ceil(post.content.split(/\s+/).length / 220))} min lectura
                </span>
                <h1 className="text-3xl md:text-[44px] font-medium text-[var(--text-primary)] mb-4 leading-[1.1] tracking-[-0.035em]">
                  {post.title}
                </h1>
                <div className="flex flex-wrap items-center font-mono text-[13px] text-[var(--text-muted)] gap-x-4 gap-y-1 mt-4">
                  <time dateTime={post.date}>
                    Publicado: {new Date(post.date).toLocaleDateString('es-ES', { year: 'numeric', month: 'long', day: 'numeric' })}
                  </time>
                  {post.updatedAt && (
                    <time dateTime={post.updatedAt} className="text-[var(--accent-primary)] font-medium">
                      Actualizado: {new Date(post.updatedAt).toLocaleDateString('es-ES', { year: 'numeric', month: 'long', day: 'numeric' })}
                    </time>
                  )}
                  <span>Por {post.author || 'Equipo Portal Empleo'}</span>
                </div>
              </header>

              {/* Cover image servida directamente sin doble recomposición sharp/libvips (R3-M06-019) */}
              <div className="relative w-full aspect-[1200/630] max-h-[400px] rounded-[var(--r-lg)] overflow-hidden mb-10 border border-[var(--border-subtle)] bg-[var(--bg-canvas)] flex items-center justify-center">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`/blog/${resolvedParams.slug}/opengraph-image`}
                  alt={`Imagen de portada para ${post.title}`}
                  width={1200}
                  height={630}
                  loading="eager"
                  decoding="async"
                  fetchPriority="high"
                  className="w-full h-full object-cover"
                />
              </div>

              <div className="measure prose max-w-none text-[var(--text-primary)] leading-[1.7] text-[17px] mb-8">
                <Markdown content={intro} autoLink={true} isEnglish={false} allowedSlugs={allowedSlugs ?? undefined} />
                {restFirst && (
                  <>
                    <div className="my-8">
                      <AdBanner variant="inline" />
                    </div>
                    <Markdown content={restFirst} autoLink={true} isEnglish={false} allowedSlugs={allowedSlugs ?? undefined} />
                  </>
                )}
                {restSecond && (
                  <>
                    <div className="my-8">
                      <AdBanner variant="inline" />
                    </div>
                    <div className="my-8">
                      <SubscribeForm location="España" />
                    </div>
                    <Markdown content={restSecond} autoLink={true} isEnglish={false} allowedSlugs={allowedSlugs ?? undefined} />
                  </>
                )}
              </div>

              {/* Tarjeta de afiliado de cursos contextual (Udemy) si el post habla de aprendizaje */}
              {hasLearningKeywords && (
                <div className="measure">
                  <AffiliateCourseCard technology={detectedTech} />
                </div>
              )}

              {/* Banner inline al final del artículo del blog */}
              <div className="my-8 border-t border-b border-[var(--border-subtle)] py-6">
                <AdBanner variant="inline" />
              </div>

              {relatedJobs.length > 0 && (
                <div className="mt-10 pt-8 border-t border-[var(--border-subtle)]">
                  <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                    <h3 className="text-xl font-medium text-[var(--text-primary)]">
                      {roleInfo ? `Ofertas activas de ${roleInfo.label}` : 'Ofertas de empleo relacionadas'}
                    </h3>
                    <div className="flex flex-wrap gap-3 text-[13px] font-medium">
                      <Link href={`/trabajos/${ctaSlug}`} className="link-arrow">
                        Ver todas en {roleInfo?.label || 'IT'} →
                      </Link>
                      {roleInfo && (
                        <Link href={`/salarios/${ctaSlug}`} className="link-arrow">
                          Salarios {roleInfo.label} →
                        </Link>
                      )}
                    </div>
                  </div>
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
              <AuthorBox
                author={post.author}
                date={post.date}
                updatedAt={post.updatedAt}
                slug={resolvedParams.slug}
                readingTimeMinutes={Math.max(1, Math.ceil(post.content.split(/\s+/).length / 220))}
                emitSchema={false}
                hideMetaBar={true}
              />

              {/* Bloque de artículos del mismo cluster (Pillar + Cluster linking) */}
              {clusterPosts.length > 0 && (
                <div className="mt-8 pt-6 border-t border-[var(--border-subtle)]">
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--accent-primary)]">Serie: {cluster?.topic}</p>
                      <h3 className="text-base font-medium text-[var(--text-primary)] m-0">Artículos relacionados de esta serie</h3>
                    </div>
                    {cluster && (
                      <Link href={cluster.hubHref} className="text-[13px] font-medium text-[var(--accent-primary)] hover:underline">
                        {cluster.hubLabel} →
                      </Link>
                    )}
                  </div>
                  <div className="space-y-3">
                    {clusterPosts.map((related: any) => (
                      <Link
                        key={related.slug}
                        href={`/blog/${related.slug}`}
                        className="flex items-start justify-between gap-3 p-4 rounded-[var(--r-md)] border border-[var(--border-subtle)] hover:border-[var(--accent-primary)] hover:bg-[var(--bg-canvas)] transition-colors group min-h-[44px]"
                      >
                        <div className="flex-1 min-w-0">
                          <p className="font-medium text-[var(--text-primary)] text-[14px] group-hover:text-[var(--accent-primary)] transition-colors leading-snug">{related.title}</p>
                          <p className="text-[13px] text-[var(--text-secondary)] mt-0.5 line-clamp-1">{related.excerpt}</p>
                        </div>
                        <span className="text-[var(--accent-primary)] text-[14px] flex-shrink-0 mt-0.5">→</span>
                      </Link>
                    ))}
                  </div>
                </div>
              )}
            </article>

            {/* Bloque Multiplex de Recomendados al final del artículo */}
            <AdBanner variant="multiplex" />
          </div>
        </div>
      </div>
      <StickyDesktopAd />
      <ContentMetricsTracker slug={resolvedParams.slug} />
    </main>
  );
}
