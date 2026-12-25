import { Metadata } from 'next';
import Link from 'next/link';
import { getNewsletterEditions, NEWSLETTER_EDITIONS } from '@/lib/newsletter-archive';
import AdBanner from '@/components/AdBanner';
import Breadcrumbs from '@/components/Breadcrumbs';
import { BASE_URL , safeJsonLdString } from '@/lib/constants';

export const revalidate = 3600; // 1h

export const metadata: Metadata = {
  title: 'Archivo de Newsletters de Empleo IT | Boletines Semanales',
  description: 'Explora las ediciones pasadas de nuestro boletín semanal sobre el mercado laboral IT en España: ofertas destacadas, tendencias salariales y análisis técnico.',
  alternates: {
    canonical: `${BASE_URL}/newsletter/archivo`,
  },
  openGraph: {
    title: 'Archivo de Newsletters IT',
    description: 'Histórico de boletines semanales sobre el mercado tecnológico en España.',
    url: `${BASE_URL}/newsletter/archivo`,
  }
};

export default async function NewsletterArchivePage() {
  const editions = await getNewsletterEditions().catch(() => NEWSLETTER_EDITIONS);
  const collectionJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: 'Archivo de Newsletters de Empleo IT',
    description: 'Histórico de boletines informativos semanales sobre el mercado de trabajo de programación en España.',
    url: `${BASE_URL}/newsletter/archivo`,
    mainEntity: {
      '@type': 'ItemList',
      numberOfItems: editions.length,
      itemListElement: editions.map((e, idx) => ({
        '@type': 'ListItem',
        position: idx + 1,
        url: `${BASE_URL}/newsletter/archivo/${e.slug}`,
        name: e.title
      }))
    }
  };

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] pb-16">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(collectionJsonLd) }}
      />

      {/* Operate Header */}
      <header className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] pt-[calc(var(--nav)+24px)] pb-8">
        <div className="wrap space-y-4">
          <Breadcrumbs items={[
            { label: 'Inicio', href: '/' },
            { label: 'Newsletter', href: '/newsletter' },
            { label: 'Archivo' }
          ]} />
          <div>
            <span className="inline-flex items-center px-3 py-1 rounded-[var(--r-sm)] bg-[var(--accent-tint)] border border-[var(--border-subtle)] text-[var(--accent-primary)] font-mono text-[13px] font-medium uppercase tracking-wider mb-4">
              Archivo Histórico de Boletines
            </span>
            <h1 className="text-3xl md:text-4xl font-medium text-[var(--text-primary)] mb-3 tracking-tight leading-tight">
              Archivo de Newsletters IT
            </h1>
            <p className="text-[var(--text-secondary)] text-[15px] max-w-2xl leading-relaxed">
              Consulta los análisis de mercado, rankings salariales y selecciones de ofertas publicadas en nuestros envíos semanales.
            </p>
          </div>
        </div>
      </header>

      <div className="wrap py-8 space-y-8">
        <AdBanner variant="inline" />

        <div className="space-y-4">
          {editions.map((item) => (
            <article 
              key={item.slug} 
              className="ledger-card ledger-card-interactive p-6 flex flex-col md:flex-row md:items-center justify-between gap-6"
            >
              <div className="space-y-2 flex-1">
                <div className="flex items-center gap-3 font-mono text-[13px] text-[var(--text-muted)]">
                  <span>{new Date(item.date).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' })}</span>
                  <span>·</span>
                  <span className="tabular-nums">{item.readTimeMinutes} min de lectura</span>
                </div>

                <Link href={`/newsletter/archivo/${item.slug}`}>
                  <h2 className="text-xl font-medium text-[var(--text-primary)] hover:text-[var(--accent-primary)] transition-colors leading-snug">
                    {item.title}
                  </h2>
                </Link>

                <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed">
                  {item.summary}
                </p>

                <div className="flex flex-wrap gap-1.5 pt-2">
                  {item.featuredTechs.map((tech) => (
                    <span key={tech} className="font-mono text-[13px] font-medium bg-[var(--accent-tint)] text-[var(--accent-primary)] px-2.5 py-0.5 rounded-[var(--r-sm)] border border-[var(--border-subtle)] uppercase">
                      {tech}
                    </span>
                  ))}
                </div>
              </div>

              <div className="flex-shrink-0">
                <Link 
                  href={`/newsletter/archivo/${item.slug}`}
                  className="btn-secondary min-h-[44px] inline-flex items-center gap-1 text-[13px] font-medium px-4"
                >
                  Leer Edición →
                </Link>
              </div>
            </article>
          ))}
        </div>

        <AdBanner variant="multiplex" />
      </div>
    </main>
  );
}
