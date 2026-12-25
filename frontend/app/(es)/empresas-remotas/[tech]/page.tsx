import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import Breadcrumbs from '@/components/Breadcrumbs';
import JobCard from '@/components/JobCard';
import AdBanner from '@/components/AdBanner';
import { BASE_URL, safeJsonLdString } from '@/lib/constants';
import { slugify } from '@/lib/slug';
import { PSEO_ROLES, queryPseoMatrix } from '@/lib/pseoMatrix';

export const revalidate = 3600;

interface Props {
  params: Promise<{ tech: string }>;
}

export async function generateStaticParams() {
  return Object.keys(PSEO_ROLES).map((tech) => ({ tech }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { tech } = await params;
  const data = await queryPseoMatrix(tech, 'remote_companies');
  if (!data) return { title: 'Página no encontrada' };

  const year = new Date().getFullYear();
  const title = `Empresas Remotas que contratan ${data.role.label} [${year}] (${data.totalCount} vacantes)`;
  const description = `Descubre las ${data.topCompanies.length} principales empresas con teletrabajo para ${data.role.label}. ${data.totalCount} vacantes remotas activas${data.avgSalary ? ` y sueldo medio de ${data.avgSalary.toLocaleString('es-ES')}€/año` : ''}.`;
  const canonicalUrl = `${BASE_URL}/empresas-remotas/${data.slug}`;

  return {
    title,
    description,
    alternates: { canonical: canonicalUrl },
    robots: { index: data.isIndexable, follow: true },
    openGraph: { title, description, url: canonicalUrl, type: 'website' },
  };
}

export default async function EmpresasRemotasTechPage({ params }: Props) {
  const { tech } = await params;
  const data = await queryPseoMatrix(tech, 'remote_companies');
  if (!data) notFound();

  const breadcrumbItems = [
    { label: 'Inicio', href: '/' },
    { label: 'Empresas Remotas', href: '/empresas-remotas' },
    { label: data.role.label, href: `/empresas-remotas/${data.slug}` },
  ];

  const faqSchema = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: [
      {
        '@type': 'Question',
        name: `¿Qué empresas contratan ${data.role.label} en remoto?`,
        acceptedAnswer: {
          '@type': 'Answer',
          text: data.topCompanies.length > 0
            ? `Entre las empresas activas con vacantes remotas de ${data.role.label} destacan ${data.topCompanies.slice(0, 5).map((c) => c.name).join(', ')}.`
            : `Contamos con ${data.totalCount} ofertas remotas activas de ${data.role.label} en España y Europa.`,
        },
      },
    ],
  };

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] py-10 px-4 sm:px-6 lg:px-8">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLdString(faqSchema) }} />
      <div className="max-w-5xl mx-auto space-y-8">
        <Breadcrumbs items={breadcrumbItems} />

        <header className="ledger-card bg-[var(--bg-surface)] p-6 sm:p-8">
          <span className="inline-block font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--accent-primary)] bg-[var(--accent-tint)] px-3 py-1 rounded-[var(--r-sm)] mb-3">
            Teletrabajo 100% IT
          </span>
          <h1 className="text-3xl sm:text-4xl font-medium text-[var(--text-primary)] tracking-tight">
            Empresas Remotas con Empleo de {data.role.label}
          </h1>
          <p className="mt-3 text-[var(--text-secondary)] text-base sm:text-lg">
            Ranking en tiempo real de compañías que publican vacantes en remoto para perfiles <strong className="font-medium text-[var(--text-primary)]">{data.role.label}</strong>.
          </p>
        </header>

        {data.topCompanies.length > 0 && (
          <section className="ledger-card bg-[var(--bg-surface)] p-6">
            <h2 className="text-xl font-medium text-[var(--text-primary)] mb-4">Top empresas contratando en remoto</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {data.topCompanies.map((comp) =>
                comp.count >= 2 ? (
                  <Link
                    key={comp.name}
                    href={`/empresas/${slugify(comp.name)}`}
                    className="ledger-card ledger-card-interactive p-4 bg-[var(--bg-canvas)]"
                  >
                    <div className="font-medium text-[var(--text-primary)]">{comp.name}</div>
                    <div className="font-mono tabular-nums text-[14px] text-[var(--accent-primary)] font-medium mt-1">{comp.count} ofertas remotas</div>
                    {comp.avgSalary && (
                      <div className="font-mono tabular-nums text-[13px] text-[var(--text-secondary)] mt-1">Media: {comp.avgSalary.toLocaleString('es-ES')}€/año</div>
                    )}
                  </Link>
                ) : (
                  <div
                    key={comp.name}
                    className="ledger-card p-4 bg-[var(--bg-canvas)]"
                  >
                    <div className="font-medium text-[var(--text-primary)]">{comp.name}</div>
                    <div className="font-mono tabular-nums text-[14px] text-[var(--text-secondary)] font-medium mt-1">{comp.count} oferta remota</div>
                    {comp.avgSalary && (
                      <div className="font-mono tabular-nums text-[13px] text-[var(--text-secondary)] mt-1">Media: {comp.avgSalary.toLocaleString('es-ES')}€/año</div>
                    )}
                  </div>
                )
              )}
            </div>
          </section>
        )}

        <AdBanner variant="inline" />

        <section className="space-y-4">
          <h2 className="text-xl font-medium text-[var(--text-primary)]">
            Últimas vacantes remotas en {data.role.label} ({data.totalCount})
          </h2>
          <div className="grid grid-cols-1 gap-4">
            {data.jobs.map((job) => (
              <JobCard key={job.id} job={job} />
            ))}
          </div>
          {data.totalCount > data.jobs.length && (
            <div className="pt-2 flex justify-center">
              <Link
                href={`/trabajos/${data.slug}-remoto`}
                className="btn-secondary min-h-[44px] inline-flex items-center px-5 text-[14px]"
              >
                Ver todas las {data.totalCount} vacantes remotas de {data.role.label} →
              </Link>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
