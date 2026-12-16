import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { NEWSLETTER_EDITIONS, getNewsletterEdition, getNewsletterEditions } from '@/lib/newsletter-archive';
import { getIndexableSectorSlugsSet } from '@/lib/seoInsights';
import AdBanner from '@/components/AdBanner';
import SubscribeForm from '@/components/SubscribeForm';
import Breadcrumbs from '@/components/Breadcrumbs';
import StickyDesktopAd from '@/components/StickyDesktopAd';
import { BASE_URL , safeJsonLdString } from '@/lib/constants';

export const revalidate = 86400; // 24h

type Props = {
  params: Promise<{ slug: string }>;
};

export async function generateStaticParams() {
  return NEWSLETTER_EDITIONS.map((e) => ({
    slug: e.slug,
  }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const edition = getNewsletterEdition(slug);

  if (!edition) {
    return { title: 'Edición de Newsletter no encontrada' };
  }

  const cleanTitle = edition.title.trim();
  const pageTitle = cleanTitle.length > 48 ? cleanTitle : `${cleanTitle} · Archivo Newsletter`;

  return {
    title: pageTitle,
    description: edition.summary,
    alternates: {
      canonical: `${BASE_URL}/newsletter/archivo/${slug}`,
    },
    openGraph: {
      title: cleanTitle,
      description: edition.summary,
      url: `${BASE_URL}/newsletter/archivo/${slug}`,
      type: 'article',
      images: [
        {
          url: `${BASE_URL}/og-image.png`,
          width: 1200,
          height: 630,
          alt: cleanTitle,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: cleanTitle,
      description: edition.summary,
      images: [`${BASE_URL}/og-image.png`],
    },
  };
}

export default async function NewsletterEditionPage({ params }: Props) {
  const { slug } = await params;
  const allEditions = await getNewsletterEditions().catch(() => NEWSLETTER_EDITIONS);
  const edition = allEditions.find((e) => e.slug === slug) || getNewsletterEdition(slug);

  if (!edition) {
    notFound();
  }

  const indexableTechSet = await getIndexableSectorSlugsSet(edition.featuredTechs);
  const safeTechs = edition.featuredTechs.map((tech) => {
    const slugKey = tech.toLowerCase();
    const isOk = !indexableTechSet || indexableTechSet.has(slugKey);
    return {
      label: tech,
      href: isOk ? `/trabajos/${slugKey}` : '/trabajos/informatica-tecnologia',
    };
  });

  const articleJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: edition.title,
    description: edition.summary,
    image: [`${BASE_URL}/og-image.png`],
    mainEntityOfPage: {
      '@type': 'WebPage',
      '@id': `${BASE_URL}/newsletter/archivo/${slug}`,
    },
    inLanguage: 'es-ES',
    datePublished: edition.date,
    dateModified: edition.date,
    url: `${BASE_URL}/newsletter/archivo/${slug}`,
    author: {
      '@type': 'Organization',
      name: 'Portal Trabajo IT',
      url: BASE_URL,
    },
    publisher: {
      '@type': 'Organization',
      name: 'Portal Trabajo IT',
      logo: {
        '@type': 'ImageObject',
        url: `${BASE_URL}/logo.png`,
      }
    }
  };

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] pb-16">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(articleJsonLd) }}
      />

      {/* Header */}
      <header className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] pt-[calc(var(--nav)+24px)] pb-8">
        <div className="wrap">
          <div className="mb-4">
            <Breadcrumbs items={[
              { label: 'Inicio', href: '/' },
              { label: 'Newsletter', href: '/newsletter' },
              { label: 'Archivo', href: '/newsletter/archivo' },
              { label: edition.slug }
            ]} />
          </div>
          <span className="inline-flex items-center px-3 py-1 rounded-[var(--r-sm)] bg-[var(--accent-tint)] border border-[var(--border-subtle)] text-[var(--accent-primary)] font-mono text-[13px] font-medium mb-4">
            Boletín Semanal · {new Date(edition.date).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' })}
          </span>
          <h1 className="text-3xl md:text-4xl font-medium text-[var(--text-primary)] mb-3 tracking-tight leading-tight max-w-3xl">
            {edition.title}
          </h1>
          <p className="text-[var(--text-secondary)] text-[15px] max-w-2xl leading-relaxed">
            {edition.summary}
          </p>
        </div>
      </header>

      <div className="wrap py-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        
        {/* Main Column */}
        <div className="lg:col-span-8 space-y-8">
          <AdBanner variant="inline" />

          {/* Highlights */}
          <div className="ledger-card p-6 space-y-4">
            <h2 className="text-lg font-medium text-[var(--text-primary)]">
              Puntos Clave de esta Edición
            </h2>
            <ul className="space-y-2.5">
              {edition.highlights.map((item, idx) => (
                <li key={idx} className="flex items-start gap-2.5 text-[15px] text-[var(--text-secondary)]">
                  <span className="text-[var(--accent-primary)] font-medium">•</span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* Editorial Content */}
          <div className="ledger-card p-6 md:p-8 space-y-6 bg-[var(--bg-surface)]">
            <h2 className="text-xl font-medium text-[var(--text-primary)] border-b border-[var(--border-subtle)] pb-3">
              Nota Editorial y Análisis
            </h2>
            <p className="measure text-[var(--text-primary)] text-[17px] leading-[1.7]">
              {edition.content.editorial}
            </p>

            <div className="bg-[var(--accent-tint)] p-5 rounded-[var(--r-md)] border border-[var(--border-subtle)] space-y-2">
              <h3 className="text-[14px] font-medium text-[var(--accent-primary)]">Tendencias Salariales Observadas</h3>
              <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed">
                {edition.content.salaryTrends}
              </p>
            </div>

            {edition.content.sponsoredNote && (
              <div className="text-[13px] text-[var(--text-muted)] italic bg-[var(--bg-canvas)] p-3.5 rounded-[var(--r-md)] border border-[var(--border-subtle)]">
                {edition.content.sponsoredNote}
              </div>
            )}
          </div>

          <AdBanner variant="multiplex" />
        </div>

        {/* Sidebar */}
        <aside className="lg:col-span-4 space-y-6">
          <SubscribeForm location="Archivo Newsletter" />
          
          <div className="ledger-card p-5 space-y-3">
            <h3 className="font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)]">Tecnologías Tratadas</h3>
            <div className="flex flex-wrap gap-2">
              {safeTechs.map((item) => (
                <Link key={item.label} href={item.href} className="min-h-[44px] inline-flex items-center font-mono text-[13px] bg-[var(--accent-tint)] text-[var(--accent-primary)] px-3 py-1 rounded-[var(--r-sm)] font-medium hover:underline">
                  {item.label} →
                </Link>
              ))}
            </div>
          </div>

          <div className="sticky top-24">
            <AdBanner variant="sidebar" />
          </div>
        </aside>

      </div>
      <StickyDesktopAd />
    </main>
  );
}
