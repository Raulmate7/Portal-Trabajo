import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import Breadcrumbs from '@/components/Breadcrumbs';
import InlineSalaryBenchmark from '@/components/InlineSalaryBenchmark';
import JobCard from '@/components/JobCard';
import AdBanner from '@/components/AdBanner';
import { BASE_URL, safeJsonLdString } from '@/lib/constants';
import { PSEO_ROLES, queryPseoMatrix } from '@/lib/pseoMatrix';
import { calculateSpanishNetSalary } from '@/lib/spanishTax';

export const revalidate = 3600;

interface Props {
  params: Promise<{ rol: string }>;
}

export async function generateStaticParams() {
  return Object.keys(PSEO_ROLES).map((rol) => ({ rol }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { rol } = await params;
  const data = await queryPseoMatrix(rol, 'salary_guide');
  if (!data) notFound();

  const year = new Date().getFullYear();
  const avgTxt = data.avgSalary ? `${data.avgSalary.toLocaleString('es-ES')}€/año` : null;
  const title = avgTxt
    ? `Cuánto gana un ${data.role.roleTitle} [${year}]: ${Math.round((data.avgSalary || 0) / 1000)}k€`
    : `Cuánto gana un ${data.role.roleTitle} en España [${year}]`;
  const description = avgTxt
    ? `Guía salarial ${year} para ${data.role.roleTitle} en España. Media real: ${avgTxt}${data.p25 && data.p75 ? ` (P25 ${Math.round(data.p25 / 1000)}k–P75 ${Math.round(data.p75 / 1000)}k€)` : ''}. ${data.totalCount} vacantes activas.`
    : `Guía salarial ${year} para ${data.role.roleTitle} en España. Consulta rangos brutos y netos y ${data.totalCount} vacantes activas.`;
  const canonicalUrl = `${BASE_URL}/cuanto-gana-un-${data.slug}-en-espana`;

  return {
    title: { absolute: `${title} | Portal Trabajo IT` },
    description,
    alternates: { canonical: canonicalUrl },
    robots: { index: data.isIndexable, follow: true },
    openGraph: { title, description, url: canonicalUrl, type: 'article' },
  };
}

export default async function CuantoGanaRolPage({ params }: Props) {
  const { rol } = await params;
  const data = await queryPseoMatrix(rol, 'salary_guide');
  if (!data) notFound();

  // R3-M05-009 & R3-M05-025: Sin cifras sintéticas cuando falta muestra real + neto mensual 12p
  const hasRealSalary = Boolean(data.avgSalary && data.avgSalary > 0);
  const avg = hasRealSalary ? data.avgSalary! : null;
  const junior = hasRealSalary ? (data.p25 || Math.round(avg! * 0.72)) : null;
  const mid = hasRealSalary ? (data.insights?.salaryMedian || avg!) : null;
  const senior = hasRealSalary ? (data.p75 || Math.round(avg! * 1.28)) : null;
  const netOf = (gross: number | null) =>
    gross !== null
      ? calculateSpanishNetSalary({ grossAnnual: gross, region: 'general', payments: 12 }).netMonthly
      : null;

  const breadcrumbItems = [
    { label: 'Inicio', href: '/' },
    { label: 'Salarios IT', href: '/salarios' },
    { label: `¿Cuánto gana un ${data.role.roleTitle}?`, href: `/cuanto-gana-un-${data.slug}-en-espana` },
  ];

  const faqSchema = hasRealSalary && avg !== null && junior !== null && senior !== null
    ? {
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        mainEntity: [
          {
            '@type': 'Question',
            name: `¿Cuánto gana un ${data.role.roleTitle} en España en ${new Date().getFullYear()}?`,
            acceptedAnswer: {
              '@type': 'Answer',
              text: `El sueldo bruto anual medio de un ${data.role.roleTitle} en España es de ${avg.toLocaleString('es-ES')}€. Los perfiles Junior (P25) parten alrededor de ${junior.toLocaleString('es-ES')}€, mientras que los perfiles Senior (P75) superan los ${senior.toLocaleString('es-ES')}€.`,
            },
          },
          {
            '@type': 'Question',
            name: `¿Cuál es el salario neto mensual aproximado de un ${data.role.roleTitle}?`,
            acceptedAnswer: {
              '@type': 'Answer',
              text: `Con un salario bruto medio de ${avg.toLocaleString('es-ES')}€ anuales en 12 pagas, la retribución neta mensual estimada ronda los ${netOf(avg)!.toLocaleString('es-ES')}€/mes tras IRPF y Seguridad Social (tarifa estatal general de referencia, sujeta a situación personal y comunidad autónoma).`,
            },
          },
        ],
      }
    : null;

  const occupationJsonLd = hasRealSalary && junior !== null && mid !== null && senior !== null
    ? {
        '@context': 'https://schema.org',
        '@type': 'Occupation',
        name: data.role.roleTitle,
        occupationLocation: { '@type': 'Country', name: 'Spain' },
        estimatedSalary: [
          {
            '@type': 'MonetaryAmountDistribution',
            name: 'Salario Bruto Anual',
            currency: 'EUR',
            duration: 'P1Y',
            percentile25: junior,
            median: mid,
            percentile75: senior,
          },
        ],
      }
    : null;

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] pt-[calc(var(--nav)+24px)] pb-16">
      {faqSchema && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLdString(faqSchema) }} />
      )}
      {occupationJsonLd && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLdString(occupationJsonLd) }} />
      )}
      <div className="wrap space-y-8">
        <Breadcrumbs items={breadcrumbItems} />

        {/* Answer-First AEO Header */}
        <header className="ledger-card p-6 sm:p-8 space-y-3">
          <span className="font-mono text-[13px] font-medium text-[var(--accent-primary)] block">
            GUÍA SALARIAL ESPAÑA {new Date().getFullYear()}
          </span>
          <h1 className="text-[length:var(--t-h2)] font-medium leading-[1.08] tracking-[var(--display-tracking)] text-[var(--text-primary)] m-0">
            ¿Cuánto gana un {data.role.roleTitle} en España?
          </h1>
          {hasRealSalary && avg !== null ? (
            <p className="text-[16px] text-[var(--text-secondary)] leading-relaxed m-0 max-w-3xl">
              Un <strong className="font-medium text-[var(--text-primary)]">{data.role.roleTitle}</strong> en España cobra de media{' '}
              <strong className="font-mono tabular-nums font-medium text-[var(--status-emerald)]">{avg.toLocaleString('es-ES')}€ brutos al año</strong>{' '}
              (unos <strong className="font-mono tabular-nums font-medium text-[var(--text-primary)]">{Math.round(avg / 12).toLocaleString('es-ES')}€ brutos/mes</strong> · ~{netOf(avg)!.toLocaleString('es-ES')}€ netos/mes en 12 pagas, tarifa general), según el análisis de{' '}
              <strong className="font-mono tabular-nums font-medium text-[var(--text-primary)]">{data.totalCount} ofertas activas</strong> en el mercado español.
            </p>
          ) : (
            <p className="text-[16px] text-[var(--text-secondary)] leading-relaxed m-0 max-w-3xl">
              Actualmente estamos recopilando una muestra suficiente de salarios públicos para <strong className="font-medium text-[var(--text-primary)]">{data.role.roleTitle}</strong> en España ({data.totalCount} ofertas activas indexadas).
            </p>
          )}
        </header>

        {/* Tabla AEO por experiencia */}
        <section className="ledger-card p-6 sm:p-8 overflow-x-auto space-y-4">
          <h2 className="text-[20px] font-medium tracking-[-0.02em] text-[var(--text-primary)] m-0">
            Desglose salarial por nivel de experiencia ({data.role.label})
          </h2>
          {hasRealSalary && junior !== null && mid !== null && senior !== null ? (
            <>
              <table className="w-full text-left border-collapse text-[14px]">
                <thead>
                  <tr className="border-b border-[var(--border-strong)] bg-[var(--bg-subtle)] font-mono text-[13px] text-[var(--text-secondary)]">
                    <th className="py-3 px-4 font-medium">Nivel</th>
                    <th className="py-3 px-4 font-medium text-right">Bruto anual</th>
                    <th className="py-3 px-4 font-medium text-right">Bruto mensual (12p)</th>
                    <th className="py-3 px-4 font-medium text-right">Neto mensual est. (12p)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)] text-[var(--text-primary)]">
                  <tr>
                    <td className="py-3.5 px-4 font-medium">Junior (0-2 años · P25)</td>
                    <td className="py-3.5 px-4 font-mono tabular-nums text-right text-[var(--text-secondary)]">{junior.toLocaleString('es-ES')}€</td>
                    <td className="py-3.5 px-4 font-mono tabular-nums text-right text-[var(--text-secondary)]">{Math.round(junior / 12).toLocaleString('es-ES')}€/mes</td>
                    <td className="py-3.5 px-4 font-mono tabular-nums text-right text-[var(--text-secondary)]">~{netOf(junior)!.toLocaleString('es-ES')}€/mes</td>
                  </tr>
                  <tr>
                    <td className="py-3.5 px-4 font-medium">Mid-Level (2-5 años · Mediana)</td>
                    <td className="py-3.5 px-4 font-mono tabular-nums text-right font-medium text-[var(--accent-primary)]">{mid.toLocaleString('es-ES')}€</td>
                    <td className="py-3.5 px-4 font-mono tabular-nums text-right">{Math.round(mid / 12).toLocaleString('es-ES')}€/mes</td>
                    <td className="py-3.5 px-4 font-mono tabular-nums text-right font-medium text-[var(--accent-primary)]">~{netOf(mid)!.toLocaleString('es-ES')}€/mes</td>
                  </tr>
                  <tr>
                    <td className="py-3.5 px-4 font-medium">Senior / Lead (+5 años · P75)</td>
                    <td className="py-3.5 px-4 font-mono tabular-nums text-right font-medium text-[var(--status-emerald)]">{senior.toLocaleString('es-ES')}€</td>
                    <td className="py-3.5 px-4 font-mono tabular-nums text-right">{Math.round(senior / 12).toLocaleString('es-ES')}€/mes</td>
                    <td className="py-3.5 px-4 font-mono tabular-nums text-right font-medium text-[var(--status-emerald)]">~{netOf(senior)!.toLocaleString('es-ES')}€/mes</td>
                  </tr>
                </tbody>
              </table>
              <p className="text-[12px] text-[var(--text-muted)] m-0">
                * Neto mensual orientativo calculado sobre tarifa estatal general (sin hijos). Ajusta tu comunidad autónoma en la calculadora interactiva.
              </p>
              <div className="p-4 sm:p-5 border-t border-[var(--border-subtle)]">
                <InlineSalaryBenchmark
                  p25={junior}
                  p50={mid}
                  p75={senior}
                  techSlug={data.slug}
                />
              </div>
            </>
          ) : (
            <p className="text-[14px] text-[var(--text-secondary)] m-0">
              No hay muestra salarial pública suficiente todavía para mostrar percentiles verificados.{' '}
              <Link href="/salarios" className="text-[var(--accent-primary)] hover:underline">
                Explora la calculadora general de salarios IT →
              </Link>
            </p>
          )}
        </section>

        <AdBanner slot="cuanto-gana-mid" />

        {data.jobs.length > 0 && (
          <section className="space-y-4">
            <div className="flex items-center justify-between gap-4">
              <h2 className="text-[20px] font-medium tracking-[-0.02em] text-[var(--text-primary)] font-mono tabular-nums m-0">
                Ofertas activas de {data.role.label} ({data.totalCount})
              </h2>
              <Link href={`/trabajos/${data.slug}`} className="link-arrow text-[14px] text-[var(--accent-primary)]">
                Ver todas →
              </Link>
            </div>
            <div className="grid grid-cols-1 gap-4">
              {data.jobs.slice(0, 6).map((job) => (
                <JobCard key={job.id} job={job} />
              ))}
            </div>
          </section>
        )}
      </div>
    </main>
  );
}
