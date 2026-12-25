import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import Breadcrumbs from '@/components/Breadcrumbs';
import JobCard from '@/components/JobCard';
import AdBanner from '@/components/AdBanner';
import { BASE_URL, safeJsonLdString } from '@/lib/constants';
import { PSEO_ROLES, queryPseoMatrix } from '@/lib/pseoMatrix';
import { getIndexableSectorSlugsSet } from '@/lib/seoInsights';

export const revalidate = 3600;

interface Props {
  params: Promise<{ tech: string }>;
}

export async function generateStaticParams() {
  return Object.keys(PSEO_ROLES).map((tech) => ({ tech }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { tech } = await params;
  const data = await queryPseoMatrix(tech, 'junior');
  if (!data) return { title: 'Página no encontrada' };

  const now = new Date();
  const mes = now.toLocaleDateString('es-ES', { month: 'long' });
  const mesCap = mes.charAt(0).toUpperCase() + mes.slice(1);
  const year = now.getFullYear();
  const salPart = data.avgSalary ? ` · Media: ${data.avgSalary.toLocaleString('es-ES')}€` : '';
  const countPrefix = data.totalCount > 0 ? `${data.totalCount} ` : '';

  const title = `${countPrefix}Ofertas Primer Empleo IT ${data.role.label} [${mesCap} ${year}${salPart}]`;
  const description = `Encuentra ${data.totalCount} vacantes Junior, Trainee y sin experiencia en ${data.role.label} en España. ${data.remotePct}% en remoto${data.avgSalary ? `, sueldo medio estimado de ${data.avgSalary.toLocaleString('es-ES')}€/año` : ''}.`;
  const canonicalUrl = `${BASE_URL}/primer-empleo-it/${data.slug}`;

  return {
    title,
    description,
    alternates: { canonical: canonicalUrl },
    robots: { index: data.isIndexable, follow: true },
    openGraph: { title, description, url: canonicalUrl, type: 'website' },
  };
}

export default async function PrimerEmpleoTechPage({ params }: Props) {
  const { tech } = await params;
  const data = await queryPseoMatrix(tech, 'junior');
  if (!data) notFound();

  const breadcrumbItems = [
    { label: 'Inicio', href: '/' },
    { label: 'Empleos IT', href: `/trabajos/${data.slug}` },
    { label: `Primer Empleo ${data.role.label}`, href: `/primer-empleo-it/${data.slug}` },
  ];

  const faqSchema = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: [
      {
        '@type': 'Question',
        name: `¿Cuántas ofertas Junior o de primer empleo en ${data.role.label} hay activas?`,
        acceptedAnswer: {
          '@type': 'Answer',
          text: `Actualmente hay ${data.totalCount} vacantes activas orientadas a perfiles Junior, Trainee o primer empleo en ${data.role.label} en España, con un ${data.remotePct}% de posiciones en modalidad remota.`,
        },
      },
      {
        '@type': 'Question',
        name: `¿Cuál es el salario inicial de un ${data.role.roleTitle} Junior en España?`,
        acceptedAnswer: {
          '@type': 'Answer',
          text: data.avgSalary
            ? `El salario medio detectado en ofertas Junior de ${data.role.label} se sitúa alrededor de ${data.avgSalary.toLocaleString('es-ES')}€ brutos anuales${data.p25 ? ` (banda de entrada desde ${data.p25.toLocaleString('es-ES')}€)` : ''}.`
            : `Actualmente no hay muestra suficiente con salario publicado para ${data.role.label} Junior; puedes consultar las bandas reales actualizadas en nuestra Calculadora Salarial IT.`,
        },
      },
    ],
  };

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] py-10 px-4 sm:px-6 lg:px-8">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLdString(faqSchema) }} />
      <div className="max-w-5xl mx-auto space-y-8">
        <Breadcrumbs items={breadcrumbItems} />

        <header className="ledger-card p-6 sm:p-8 space-y-4">
          <span className="font-mono text-[13px] font-medium text-[var(--accent-primary)] block">
            PRIMER EMPLEO IT &amp; JUNIOR
          </span>
          <h1 className="text-[length:var(--t-h2)] font-medium leading-[1.08] tracking-[var(--display-tracking)] text-[var(--text-primary)] m-0">
            Primer empleo en {data.role.label} en España
          </h1>
          <p className="text-[16px] text-[var(--text-secondary)] m-0">
            Vacantes activas para perfiles Junior, Trainee, prácticas y sin experiencia en{' '}
            <strong className="font-medium text-[var(--text-primary)]">{data.role.label}</strong>.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
            <div className="bg-[var(--bg-canvas)] rounded-[var(--r-md)] p-4 border border-[var(--border-subtle)]">
              <div className="font-mono text-[13px] text-[var(--text-muted)]">Ofertas Junior activas</div>
              <div className="font-mono tabular-nums text-[24px] font-medium text-[var(--text-primary)] mt-1">{data.totalCount}</div>
            </div>
            <div className="bg-[var(--bg-canvas)] rounded-[var(--r-md)] p-4 border border-[var(--border-subtle)]">
              <div className="font-mono text-[13px] text-[var(--text-muted)]">Salario medio Junior</div>
              <div className="font-mono tabular-nums text-[24px] font-medium text-[var(--accent-primary)] mt-1">
                {data.avgSalary ? `${data.avgSalary.toLocaleString('es-ES')}€/año` : 'N/D'}
              </div>
              {!data.avgSalary && (
                <Link href="/salarios" className="text-[11px] text-[var(--accent-primary)] hover:underline mt-0.5 inline-block">
                  Ver bandas en /salarios →
                </Link>
              )}
            </div>
            <div className="bg-[var(--bg-canvas)] rounded-[var(--r-md)] p-4 border border-[var(--border-subtle)]">
              <div className="font-mono text-[13px] text-[var(--text-muted)]">Teletrabajo</div>
              <div className="font-mono tabular-nums text-[24px] font-medium text-[var(--status-emerald)] mt-1">{data.remotePct}%</div>
            </div>
          </div>
        </header>

        <AdBanner slot="primer-empleo-top" />

        <section className="space-y-4">
          <h2 className="text-[20px] font-medium text-[var(--text-primary)] m-0">
            Vacantes Junior de {data.role.label} disponibles ahora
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
                    href={`/trabajos/${data.slug}-junior`}
                    className="btn-secondary min-h-[44px] inline-flex items-center px-5 text-[14px]"
                  >
                    Ver todas las {data.totalCount} vacantes Junior de {data.role.label} →
                  </Link>
                </div>
              )}
            </div>
          ) : (
            <div className="ledger-card p-6 text-[var(--text-secondary)] text-[14px]">
              No hay vacantes etiquetadas explícitamente como Junior hoy. Explora todas las ofertas de{' '}
              <Link href={`/trabajos/${data.slug}`} className="text-[var(--accent-primary)] font-medium underline">
                {data.role.label} en España
              </Link>
              .
            </div>
          )}
        </section>

        <section className="ledger-card p-6 space-y-4">
          <h2 className="text-[20px] font-medium text-[var(--text-primary)] m-0">Recursos relacionados para {data.role.label}</h2>
          {await (async () => {
            const indexableSet = await getIndexableSectorSlugsSet([data.slug, `${data.slug}-remoto`]);
            const showRemote = !indexableSet || indexableSet.has(`${data.slug}-remoto`);
            const showMain = !indexableSet || indexableSet.has(data.slug);
            return (
              <div className="flex flex-wrap gap-3">
                {showMain && (
                  <Link href={`/trabajos/${data.slug}`} className="btn-secondary text-[13px]">
                    Todas las ofertas {data.role.label}
                  </Link>
                )}
                {Boolean(data.insights?.isIndexable) && (
                  <>
                    <Link href={`/salarios/${data.slug}`} className="btn-secondary text-[13px]">
                      Salarios {data.role.label}
                    </Link>
                    <Link href={`/cuanto-gana-un-${data.slug}-en-espana`} className="btn-secondary text-[13px]">
                      Guía salarial {data.role.roleTitle}
                    </Link>
                  </>
                )}
                {showRemote && (
                  <Link href={`/empresas-remotas/${data.slug}`} className="btn-secondary text-[13px]">
                    Empresas remotas {data.role.label}
                  </Link>
                )}
              </div>
            );
          })()}
        </section>
      </div>
    </main>
  );
}
