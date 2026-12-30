import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import Breadcrumbs from '@/components/Breadcrumbs';
import JobCard from '@/components/JobCard';
import AdBanner from '@/components/AdBanner';
import { BASE_URL, safeJsonLdString } from '@/lib/constants';
import { PSEO_ROLES, queryPseoMatrix } from '@/lib/pseoMatrix';

export const revalidate = 3600;

interface Props {
  params: Promise<{ rol: string }>;
}

export async function generateStaticParams() {
  return Object.keys(PSEO_ROLES).map((rol) => ({ rol }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { rol } = await params;
  const data = await queryPseoMatrix(rol, 'freelance');
  if (!data) return { title: 'Página no encontrada' };

  const now = new Date();
  const mes = now.toLocaleDateString('es-ES', { month: 'long' });
  const mesCap = mes.charAt(0).toUpperCase() + mes.slice(1);
  const year = now.getFullYear();
  const countPrefix = data.totalCount > 0 ? `${data.totalCount} ` : '';

  const title = `${countPrefix}Proyectos y Empleo Freelance ${data.role.label} [${mesCap} ${year}]`;
  const description = `Encuentra proyectos freelance y contratos B2B/Autónomo para ${data.role.roleTitle}. ${data.totalCount} oportunidades activas (${data.remotePct}% en remoto).`;
  const canonicalUrl = `${BASE_URL}/trabajo-freelance-it/${data.slug}`;

  return {
    title,
    description,
    alternates: { canonical: canonicalUrl },
    robots: { index: data.isIndexable, follow: true },
    openGraph: { title, description, url: canonicalUrl, type: 'website' },
  };
}

export default async function FreelanceRolePage({ params }: Props) {
  const { rol } = await params;
  const data = await queryPseoMatrix(rol, 'freelance');
  if (!data) notFound();

  const breadcrumbItems = [
    { label: 'Inicio', href: '/' },
    { label: 'Trabajo Freelance IT', href: '/trabajo-freelance-it' },
    { label: `Freelance ${data.role.label}`, href: `/trabajo-freelance-it/${data.slug}` },
  ];

  const faqSchema = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: [
      {
        '@type': 'Question',
        name: `¿Hay demanda de ${data.role.roleTitle} freelance en España?`,
        acceptedAnswer: {
          '@type': 'Answer',
          text: `Actualmente contamos con ${data.totalCount} proyectos freelance y contractor activos para ${data.role.label}, con un ${data.remotePct}% de modalidad 100% remota.`,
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
          <span className="inline-block font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--status-emerald)] bg-[var(--status-emerald-tint)] px-3 py-1 rounded-[var(--r-sm)] mb-3">
            Freelance &amp; Contractor B2B
          </span>
          <h1 className="text-3xl sm:text-4xl font-medium text-[var(--text-primary)] tracking-tight">
            Trabajo Freelance para {data.role.roleTitle}
          </h1>
          <p className="mt-3 text-[var(--text-secondary)] text-base sm:text-lg">
            Proyectos independientes, contratos por horas/día y colaboraciones autónomas en <strong className="font-medium text-[var(--text-primary)]">{data.role.label}</strong>.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-6">
            <div className="bg-[var(--bg-canvas)] rounded-[var(--r-md)] p-4 border border-[var(--border-subtle)]">
              <div className="font-mono text-[13px] text-[var(--text-muted)]">Proyectos activos</div>
              <div className="font-mono tabular-nums text-[24px] font-medium text-[var(--text-primary)] mt-1">{data.totalCount}</div>
            </div>
            <div className="bg-[var(--bg-canvas)] rounded-[var(--r-md)] p-4 border border-[var(--border-subtle)]">
              <div className="font-mono text-[13px] text-[var(--text-muted)]">Compensación media</div>
              <div className="font-mono tabular-nums text-[24px] font-medium text-[var(--accent-primary)] mt-1">
                {data.avgSalary ? `${data.avgSalary.toLocaleString('es-ES')}€/año eq.` : 'Según tarifa/día'}
              </div>
            </div>
            <div className="bg-[var(--bg-canvas)] rounded-[var(--r-md)] p-4 border border-[var(--border-subtle)]">
              <div className="font-mono text-[13px] text-[var(--text-muted)]">Modalidad remota</div>
              <div className="font-mono tabular-nums text-[24px] font-medium text-[var(--status-emerald)] mt-1">{data.remotePct}%</div>
            </div>
          </div>
        </header>

        <AdBanner slot="freelance-role-top" />

        <section className="space-y-4">
          <h2 className="text-[20px] font-medium text-[var(--text-primary)] m-0">
            Contratos freelance de {data.role.label} abiertos
          </h2>
          {data.jobs.length > 0 ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-4">
                {data.jobs.map((job) => (
                  <JobCard key={job.id} job={job} />
                ))}
              </div>
              {data.totalCount > data.jobs.length && (
                <div className="pt-2 flex justify-center">
                  <Link
                    href={`/?q=${encodeURIComponent(`${data.role.label} freelance`)}`}
                    rel="nofollow"
                    className="btn-secondary min-h-[44px] inline-flex items-center px-5 text-[14px]"
                  >
                    Ver los {data.totalCount} proyectos freelance de {data.role.label} →
                  </Link>
                </div>
              )}
            </div>
          ) : (
            <div className="ledger-card p-6 text-[var(--text-secondary)] text-[14px]">
              No hay contratos freelance específicos publicados hoy para {data.role.label}. Puedes consultar todas las vacantes en{' '}
              <Link href={`/trabajos/${data.slug}-remoto`} className="text-[var(--accent-primary)] font-medium underline">
                {data.role.label} en remoto
              </Link>
              .
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
