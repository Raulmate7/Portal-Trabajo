import Link from 'next/link';
import AdBanner from '@/components/AdBanner';
import Breadcrumbs from '@/components/Breadcrumbs';
import InlineSalaryBenchmark from '@/components/InlineSalaryBenchmark';
import { getJobSlug } from '@/lib/slug';

export interface SalaryReportJob {
  id: string | number;
  title: string;
  company: string;
  location: string;
  salary?: string | null;
}

export interface SalaryReportFaqItem {
  question: string;
  answer: React.ReactNode;
}

interface SalaryReportViewProps {
  breadcrumbItems: Array<{ label: string; href?: string }>;
  eyebrow: string;
  title: string;
  subtitle: string;
  avg: number | null;
  med: number | null;
  p25: number | null;
  p75: number | null;
  minVal: number | null;
  maxVal: number | null;
  totalCount: number;
  sampleNote?: string;
  techLabel: string;
  techSlug: string;
  marketAnalysisTitle: string;
  dynamicMarketText: string;
  secondaryMarketText: string;
  faqTitle: string;
  faqs: SalaryReportFaqItem[];
  recentJobsTitle: string;
  recentJobs: SalaryReportJob[];
  allJobsHref: string;
  allJobsLabel: string;
  calculatorTitle: string;
  calculatorDesc: string;
  calculatorHref: string;
  calculatorCtaLabel: string;
  showDirectiveNotice?: boolean;
  extraSidebarTop?: React.ReactNode;
}

function formatEur(val: number | null): string {
  if (val === null) return 'N/D';
  return `${Math.round(val).toLocaleString('es-ES')}€`;
}

export default function SalaryReportView({
  breadcrumbItems,
  eyebrow,
  title,
  subtitle,
  avg,
  med,
  p25,
  p75,
  minVal,
  maxVal,
  totalCount,
  sampleNote,
  techLabel,
  techSlug,
  marketAnalysisTitle,
  dynamicMarketText,
  secondaryMarketText,
  faqTitle,
  faqs,
  recentJobsTitle,
  recentJobs,
  allJobsHref,
  allJobsLabel,
  calculatorTitle,
  calculatorDesc,
  calculatorHref,
  calculatorCtaLabel,
  showDirectiveNotice = true,
  extraSidebarTop,
}: SalaryReportViewProps) {
  const isAssumedSample = totalCount < 3;

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Cabecera Ficha Estadística */}
      <header className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] pt-[calc(var(--nav)+24px)] pb-8">
        <div className="wrap space-y-4">
          <Breadcrumbs items={breadcrumbItems} />
          <div className="max-w-3xl space-y-2.5">
            <div className="flex flex-wrap items-center gap-2 font-mono text-[13px]">
              <span className="font-medium text-[var(--accent-primary)]">{eyebrow}</span>
              <span className="text-[var(--text-muted)]" aria-hidden="true">·</span>
              <span
                data-assumed={isAssumedSample ? 'true' : undefined}
                className="text-[var(--text-muted)] tabular-nums"
              >
                {totalCount > 0
                  ? `MUESTRA: ${totalCount} OFERTAS CON SUELDO`
                  : 'ESTIMACIÓN DE MERCADO'}
              </span>
            </div>
            <h1 className="text-[length:var(--t-h2)] font-medium leading-[1.08] tracking-[var(--display-tracking)] text-[var(--text-primary)] m-0">
              {title}
            </h1>
            <p className="text-[16px] text-[var(--text-secondary)] leading-relaxed m-0">
              {subtitle}
            </p>
          </div>
        </div>
      </header>

      <div className="wrap py-8 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Col 1–8: Ficha Salarial + Análisis + FAQ */}
        <div className="lg:col-span-8 space-y-6">
          <section className="ledger-card p-6 md:p-8 space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 items-end pb-5 border-b border-[var(--border-subtle)]">
              <div>
                <span className="block font-mono text-[13px] text-[var(--text-muted)] mb-1">
                  Sueldo medio bruto anual
                </span>
                <p className="font-mono tabular-nums text-[length:var(--t-stat)] font-medium text-[var(--text-primary)] leading-none m-0">
                  {formatEur(avg)}
                </p>
                <span className="block font-mono text-[13px] text-[var(--text-secondary)] mt-2">
                  {sampleNote || (totalCount > 0 ? `Calculado sobre ${totalCount} vacantes analizadas` : 'Estimación orientativa del mercado IT español (sin muestra suficiente en las últimas vacantes)')}
                </span>
              </div>
              <div className="sm:text-right">
                <span className="block font-mono text-[13px] text-[var(--text-muted)] mb-1">
                  Mediana (P50)
                </span>
                <p className="font-mono tabular-nums text-[28px] font-medium text-[var(--status-emerald)] leading-none m-0">
                  {formatEur(med)}
                </p>
              </div>
            </div>

            {p25 !== null && med !== null && p75 !== null && minVal !== null && maxVal !== null && (
              <InlineSalaryBenchmark
                p25={p25}
                p50={med}
                p75={p75}
                min={minVal}
                max={maxVal}
                techSlug={techSlug}
              />
            )}

            <div className="grid grid-cols-2 gap-3 pt-2">
              {[
                { label: 'Junior (P25)', val: p25, desc: 'Sueldo de entrada típico' },
                { label: 'Mediana (P50)', val: med, desc: 'Referencia de mercado' },
                { label: 'Senior (P75)', val: p75, desc: 'Perfiles con experiencia' },
                { label: 'Límite superior', val: maxVal, desc: 'Remoto global o staff' },
              ].map((item) => (
                <div key={item.label} className="p-4 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
                  <p className="font-mono text-[13px] text-[var(--text-muted)] m-0">{item.label}</p>
                  <p className="font-mono tabular-nums text-[20px] font-medium text-[var(--text-primary)] mt-1 mb-0.5">
                    {formatEur(item.val)}
                  </p>
                  <p className="text-[13px] text-[var(--text-secondary)] m-0">{item.desc}</p>
                </div>
              ))}
            </div>
          </section>

          <section className="ledger-card p-6 md:p-8 space-y-4">
            <h2 className="text-[20px] font-medium tracking-[-0.02em] text-[var(--text-primary)] m-0">
              {marketAnalysisTitle}
            </h2>
            <div className="measure text-[15px] text-[var(--text-secondary)] leading-relaxed space-y-4">
              <p className="m-0">{dynamicMarketText}</p>
              <p className="m-0">{secondaryMarketText}</p>
            </div>
          </section>

          <section className="ledger-card p-6 md:p-8 space-y-5">
            <h2 className="text-[20px] font-medium tracking-[-0.02em] text-[var(--text-primary)] m-0">
              {faqTitle}
            </h2>
            <div className="space-y-4 divide-y divide-[var(--border-subtle)]">
              {faqs.map((faq, idx) => (
                <div key={idx} className="pt-4 first:pt-0">
                  <h3 className="text-[16px] font-medium text-[var(--text-primary)] mb-1.5 mt-0">
                    {faq.question}
                  </h3>
                  <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed m-0">
                    {faq.answer}
                  </p>
                </div>
              ))}
            </div>
            {showDirectiveNotice && (
              <div className="pt-3 border-t border-[var(--border-subtle)] text-[13px] text-[var(--text-muted)] leading-relaxed">
                <strong className="font-medium text-[var(--text-secondary)]">Transparencia Retributiva (Directiva UE 2023/970 y Ley 15/2022):</strong>{' '}
                Rangos estadísticos agregados de naturaleza orientativa para promover la transparencia salarial en el sector IT.
              </div>
            )}
          </section>

          <AdBanner variant="inline" tech={techSlug} />
        </div>

        {/* Col 9–12: Calculadora + Vacantes Activas + Ad */}
        <aside className="lg:col-span-4 space-y-5 lg:sticky lg:top-[88px]">
          {extraSidebarTop}
          <div className="ledger-card p-6 space-y-2.5">
            <h3 className="text-[14px] font-medium text-[var(--text-primary)] m-0">Explora más rangos</h3>
            <div className="flex flex-col gap-2 text-[13px]">
              <Link
                href="/salarios/por-empresa"
                className="inline-flex items-center justify-between text-[var(--text-secondary)] hover:text-[var(--accent-primary)] transition-colors"
              >
                <span>Ver sueldos por empresa</span>
                <span aria-hidden="true">→</span>
              </Link>
              <Link
                href="/salarios/por-nivel"
                className="inline-flex items-center justify-between text-[var(--text-secondary)] hover:text-[var(--accent-primary)] transition-colors"
              >
                <span>Ver sueldos por nivel</span>
                <span aria-hidden="true">→</span>
              </Link>
            </div>
          </div>
          <div className="ledger-card p-6 space-y-4">
            <div>
              <span className="font-mono text-[13px] text-[var(--accent-primary)] block mb-1">Herramienta</span>
              <h3 className="text-[18px] font-medium text-[var(--text-primary)] mb-1.5 mt-0">{calculatorTitle}</h3>
              <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed m-0">
                {calculatorDesc}
              </p>
            </div>
            <Link href={calculatorHref} rel="nofollow" className="btn-primary w-full text-[14px]">
              {calculatorCtaLabel}
            </Link>
          </div>

          <div className="ledger-card p-6 space-y-4">
            <h3 className="text-[17px] font-medium text-[var(--text-primary)] m-0">
              {recentJobsTitle}
            </h3>

            {recentJobs.length === 0 ? (
              <p className="text-[var(--text-muted)] text-[14px] text-center py-6 m-0">
                No hay ofertas activas de {techLabel} en este momento.
              </p>
            ) : (
              <div className="space-y-3">
                {recentJobs.map((job) => (
                  <Link
                    key={job.id}
                    href={`/job/${getJobSlug(job)}`}
                    className="block p-3.5 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:border-[var(--border-accent)] transition-colors space-y-1.5"
                  >
                    <p className="text-[14px] font-medium text-[var(--text-primary)] line-clamp-1 m-0">
                      {job.title}
                    </p>
                    <p className="text-[13px] text-[var(--text-secondary)] m-0 truncate">
                      {job.company} · {job.location}
                    </p>
                    {job.salary && (
                      <span className="inline-block font-mono tabular-nums text-[13px] font-medium text-[var(--status-emerald)]">
                        {job.salary}
                      </span>
                    )}
                  </Link>
                ))}
                <Link
                  href={allJobsHref}
                  className="link-arrow text-[14px] text-[var(--accent-primary)] pt-1"
                >
                  {allJobsLabel}
                </Link>
              </div>
            )}
          </div>

          <div className="relative ledger-card border-[var(--border-featured)] p-5 pl-6 overflow-hidden space-y-3">
            <span aria-hidden="true" className="absolute inset-y-0 left-0 w-[3px] bg-[var(--status-amber)]" />
            <span className="font-mono text-[13px] text-[var(--status-amber)] block">Patrocinado · Formación</span>
            <h4 className="font-medium text-[var(--text-primary)] text-[16px] m-0">¿Quieres mejorar tu banda salarial?</h4>
            <p className="text-[var(--text-secondary)] text-[14px] leading-relaxed m-0">
              Especialízate en {techLabel} y arquitectura cloud con formación técnica certificada.
            </p>
            <a
              href={`https://trk.udemy.com/9VMAEj?ulp=${encodeURIComponent(`https://www.udemy.com/courses/search/?q=${techLabel}`)}`}
              target="_blank"
              rel="noopener noreferrer sponsored"
              className="btn-secondary w-full text-[14px]"
            >
              Cursos de {techLabel} →
            </a>
          </div>

          <AdBanner variant="sidebar" tech={techSlug} />
        </aside>
      </div>
    </main>
  );
}
