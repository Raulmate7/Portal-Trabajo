import { Metadata } from 'next';
import Link from 'next/link';
import { BASE_URL , safeJsonLdString } from '@/lib/constants';
import Breadcrumbs from '@/components/Breadcrumbs';
import AdBanner from '@/components/AdBanner';
import { PROFESSIONS } from '@/lib/convertirse';

export const revalidate = 86400; // Cache 24h

export const metadata: Metadata = {
  title: 'Guías de Carrera IT [2026] | Hojas de Ruta para Programadores',
  description: 'Descubre las guías de carrera para convertirte en desarrollador Frontend, Backend, Fullstack, Cloud DevOps, Data Analyst o desarrollador Mobile en España.',
  alternates: {
    canonical: `${BASE_URL}/convertirse-en`,
  },
  openGraph: {
    title: 'Guías de Carrera IT [2026] | Hojas de Ruta para Programadores',
    description: 'Hojas de ruta paso a paso, salarios medios estimados y habilidades necesarias para los perfiles tech más buscados.',
    url: `${BASE_URL}/convertirse-en`,
    images: [
      {
        url: `${BASE_URL}/og-image.png`,
        width: 1200,
        height: 630,
        alt: 'Guías de Carrera IT',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Guías de Carrera IT [2026] | Hojas de Ruta',
    description: 'Hojas de ruta paso a paso para ser programador en España.',
    images: [`${BASE_URL}/og-image.png`],
  },
};

export default function ConvertirseEnIndexPage() {
  const professionEntries = Object.entries(PROFESSIONS);

  const collectionJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: 'Guías de Carrera IT y Hojas de Ruta para Programadores',
    description: 'Directorio de guías paso a paso para perfiles de desarrollo y tecnología en España.',
    url: `${BASE_URL}/convertirse-en`,
    mainEntity: {
      '@type': 'ItemList',
      numberOfItems: professionEntries.length,
      itemListElement: professionEntries.map(([key, data], idx) => ({
        '@type': 'ListItem',
        position: idx + 1,
        url: `${BASE_URL}/convertirse-en/${key}`,
        name: data.title
      }))
    }
  };

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] pb-16">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(collectionJsonLd) }}
      />

      {/* Header */}
      <header className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] pt-10 pb-8">
        <div className="wrap">
          <span className="inline-flex items-center px-3 py-1 rounded-[var(--r-sm)] bg-[var(--accent-tint)] border border-[var(--border-subtle)] text-[var(--accent-primary)] font-mono text-[13px] font-medium uppercase tracking-wider mb-4">
            Hojas de Ruta Profesionales 2026
          </span>
          <h1 className="text-3xl md:text-4xl font-medium text-[var(--text-primary)] mb-3 tracking-tight leading-tight">
            Guías de Carrera IT
          </h1>
          <p className="text-[var(--text-secondary)] text-[15px] max-w-2xl leading-relaxed">
            Hojas de ruta detalladas con los pasos, habilidades técnicas, salarios de referencia y vacantes activas en España.
          </p>
        </div>
      </header>

      <div className="wrap pt-6">
        <Breadcrumbs items={[
          { label: 'Inicio', href: '/' },
          { label: 'Guías de Carrera' }
        ]} />
      </div>

      <div className="wrap py-8 space-y-10">
        <AdBanner variant="inline" />

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {professionEntries.map(([key, data], idx) => (
            <Link 
              key={key} 
              href={`/convertirse-en/${key}`}
              className="ledger-card ledger-card-interactive p-6 flex flex-col justify-between group"
            >
              <div className="space-y-3">
                <span className="font-mono text-[13px] font-medium text-[var(--accent-primary)] block">
                  0{idx + 1} · HOJA DE RUTA
                </span>
                <h3 className="text-xl font-medium text-[var(--text-primary)] group-hover:text-[var(--accent-primary)] transition-colors">
                  {data.title}
                </h3>
                <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed">
                  {data.description}
                </p>
              </div>

              <div className="pt-6">
                <span className="link-arrow text-[14px] font-medium inline-flex items-center gap-1">
                  Ver Hoja de Ruta Completa →
                </span>
              </div>
            </Link>
          ))}
        </div>

        <AdBanner variant="multiplex" />
      </div>
    </main>
  );
}
