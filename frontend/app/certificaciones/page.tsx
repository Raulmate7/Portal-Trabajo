import { Metadata } from 'next';
import Link from 'next/link';
import { CERTIFICATIONS } from '@/lib/certificaciones';
import AdBanner from '@/components/AdBanner';
import Breadcrumbs from '@/components/Breadcrumbs';
import { BASE_URL , safeJsonLdString } from '@/lib/constants';

export const revalidate = 86400; // 24h

export const metadata: Metadata = {
  title: 'Guías de Certificaciones IT [2026] | AWS, Kubernetes, GCP, Ciberseguridad y Scrum',
  description: 'Descubre las mejores certificaciones técnicas en la nube, DevOps, Ciberseguridad y metodologías ágiles. Precios de examen, temarios, impacto salarial y cursos.',
  alternates: {
    canonical: `${BASE_URL}/certificaciones`,
  },
  openGraph: {
    title: 'Guías de Certificaciones IT [2026] | AWS, K8s, GCP, Ciberseguridad',
    description: 'Prepara tus exámenes de certificación oficial IT con nuestras guías completas.',
    url: `${BASE_URL}/certificaciones`,
  }
};

export default function CertificacionesIndexPage() {
  const items = Object.values(CERTIFICATIONS);

  const collectionJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: 'Guías de Certificaciones IT y Cloud',
    description: 'Guías completas de preparación para las certificaciones tecnológicas más demandadas en España.',
    url: `${BASE_URL}/certificaciones`,
    mainEntity: {
      '@type': 'ItemList',
      numberOfItems: items.length,
      itemListElement: items.map((cert, idx) => ({
        '@type': 'ListItem',
        position: idx + 1,
        url: `${BASE_URL}/certificaciones/${cert.slug}`,
        name: cert.title
      }))
    }
  };

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] pb-16">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(collectionJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: safeJsonLdString({
            '@context': 'https://schema.org',
            '@type': 'BreadcrumbList',
            itemListElement: [
              { '@type': 'ListItem', position: 1, name: 'Inicio', item: BASE_URL },
              { '@type': 'ListItem', position: 2, name: 'Certificaciones IT', item: `${BASE_URL}/certificaciones` },
            ],
          }),
        }}
      />

      {/* Header */}
      <header className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] pt-10 pb-8">
        <div className="wrap">
          <span className="inline-flex items-center px-3 py-1 rounded-[var(--r-sm)] bg-[var(--accent-tint)] border border-[var(--border-subtle)] text-[var(--accent-primary)] font-mono text-[13px] font-medium uppercase tracking-wider mb-4">
            Acreditaciones Oficiales IT 2026
          </span>
          <h1 className="text-3xl md:text-4xl font-medium text-[var(--text-primary)] mb-3 tracking-tight leading-tight">
            Guías de Certificaciones IT
          </h1>
          <p className="text-[var(--text-secondary)] text-[15px] max-w-2xl leading-relaxed">
            Impulsa tu carrera técnica. Consulta temarios, precios oficiales, duraciones de examen y el incremento salarial estimado para cada certificación.
          </p>
        </div>
      </header>

      <div className="wrap pt-6">
        <Breadcrumbs items={[
          { label: 'Inicio', href: '/' },
          { label: 'Certificaciones IT' }
        ]} />
      </div>

      <div className="wrap py-8 space-y-10">
        <AdBanner variant="inline" />

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {items.map((cert) => (
            <Link
              key={cert.slug}
              href={`/certificaciones/${cert.slug}`}
              className="ledger-card ledger-card-interactive p-6 flex flex-col justify-between group"
            >
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[13px] text-[var(--accent-primary)] font-medium uppercase tracking-wider">
                    {cert.provider}
                  </span>
                  <span className="font-mono text-[13px] font-medium bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] px-2.5 py-0.5 rounded-[var(--r-sm)] border border-[var(--border-featured)] tabular-nums">
                    Impacto: {cert.salaryImpact.salaryBoostPercentage}
                  </span>
                </div>

                <h2 className="text-lg font-medium text-[var(--text-primary)] group-hover:text-[var(--accent-primary)] transition-colors leading-snug">
                  {cert.title}
                </h2>

                <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed line-clamp-3">
                  {cert.description}
                </p>
              </div>

              <div className="pt-5 border-t border-[var(--border-subtle)] mt-5 space-y-2">
                <div className="flex justify-between text-[13px] text-[var(--text-secondary)]">
                  <span>Sueldo estimado:</span>
                  <strong className="font-mono tabular-nums font-medium text-[var(--text-primary)]">{cert.salaryImpact.averageSalaryWithCert}</strong>
                </div>
                <span className="link-arrow text-[14px] font-medium inline-flex items-center gap-1">
                  Ver Guía de Examen →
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
