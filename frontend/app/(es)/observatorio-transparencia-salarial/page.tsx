import Link from 'next/link';
import { Metadata } from 'next';
import Breadcrumbs from '@/components/Breadcrumbs';
import { BASE_URL } from '@/lib/constants';
import { getRdlObservatoryStats, RDL_EFFECTIVE_DATE } from '@/lib/rdlObservatory';

export const revalidate = 3600;

export const metadata: Metadata = {
  title: 'Observatorio de Transparencia Salarial IT (RDL 39/2026)',
  description:
    'Datos en vivo sobre el porcentaje de ofertas IT en España que publican retribución inicial y convenio colectivo desde la entrada en vigor del Real Decreto-ley 39/2026.',
  alternates: {
    canonical: `${BASE_URL}/observatorio-transparencia-salarial`,
  },
  openGraph: {
    title: 'Observatorio de Transparencia Salarial IT (RDL 39/2026)',
    description:
      'Evolución real de transparencia salarial y mención de convenio colectivo en ofertas IT de España.',
    url: `${BASE_URL}/observatorio-transparencia-salarial`,
  },
};

export default async function ObservatorioTransparenciaPage() {
  const stats = await getRdlObservatoryStats();

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] pb-16">
      <header className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] pt-[calc(var(--nav)+24px)] pb-8">
        <div className="wrap space-y-4">
          <Breadcrumbs
            items={[
              { label: 'Inicio', href: '/' },
              { label: 'Salarios', href: '/salarios' },
              { label: 'Observatorio RDL 39/2026' },
            ]}
          />
          <div className="max-w-3xl space-y-2">
            <span className="font-mono text-[13px] font-medium text-[var(--accent-primary)] block">
              OBSERVATORIO DE DATOS · VIGENTE DESDE {RDL_EFFECTIVE_DATE}
            </span>
            <h1 className="text-[length:var(--t-h2)] font-medium leading-[1.08] tracking-[var(--display-tracking)] text-[var(--text-primary)] m-0">
              Observatorio de transparencia salarial IT en España
            </h1>
            <p className="text-[16px] text-[var(--text-secondary)] leading-relaxed m-0">
              Seguimiento automatizado de cuántas ofertas tecnológicas en España publican salario inicial y mencionan convenio colectivo tras la entrada en vigor del{' '}
              <strong className="font-medium text-[var(--text-primary)]">Real Decreto-ley 39/2026</strong>.
            </p>
          </div>
          <div className="flex flex-wrap gap-3 pt-1">
            <a
              href="/api/observatorio-rdl?format=csv"
              className="btn-primary inline-flex items-center min-h-[44px] px-5 text-[14px]"
            >
              Descargar resumen CSV
            </a>
            <Link
              href="/?with_salary=1"
              className="btn-secondary inline-flex items-center min-h-[44px] px-5 text-[14px]"
            >
              Ver ofertas con salario →
            </Link>
          </div>
        </div>
      </header>

      <div className="wrap py-8 space-y-8">
        <div className="p-4 rounded-[var(--r-md)] bg-[var(--accent-tint)] border border-[var(--border-accent)] text-[13px] text-[var(--text-secondary)] leading-relaxed">
          <strong className="text-[var(--text-primary)] font-medium">Aviso informativo:</strong> Estas métricas representan una{' '}
          <em>estimación automatizada informativa</em> basada en el análisis de los textos y campos estructurados recopilados por Portal Trabajo IT. No constituyen asesoramiento legal ni una certificación oficial de cumplimiento normativo. Consulta la{' '}
          <Link href="/metodologia" className="text-[var(--accent-primary)] font-medium hover:underline">
            metodología de datos
          </Link>
          .
        </div>

        {!stats.dbAvailable ? (
          <section className="ledger-card p-6 md:p-8 text-[15px] text-[var(--text-secondary)]">
            Los indicadores agregados se están actualizando en este momento. Vuelve en unos minutos o descarga el endpoint{' '}
            <code className="font-mono text-[13px]">/api/observatorio-rdl</code>.
          </section>
        ) : (
          <>
            <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="ledger-card p-5 space-y-1">
                <span className="font-mono text-[12px] text-[var(--text-muted)] uppercase">Ofertas analizadas (ES)</span>
                <p className="font-mono tabular-nums text-[28px] font-medium text-[var(--text-primary)] m-0">
                  {stats.totalJobs.toLocaleString('es-ES')}
                </p>
              </div>
              <div className="ledger-card p-5 space-y-1">
                <span className="font-mono text-[12px] text-[var(--text-muted)] uppercase">Publican salario</span>
                <p className="font-mono tabular-nums text-[28px] font-medium text-[var(--status-emerald)] m-0">
                  {stats.salaryPct}%
                </p>
                <span className="font-mono text-[12px] text-[var(--text-secondary)]">
                  n={stats.withSalaryCount.toLocaleString('es-ES')}
                </span>
              </div>
              <div className="ledger-card p-5 space-y-1">
                <span className="font-mono text-[12px] text-[var(--text-muted)] uppercase">Mencionan convenio</span>
                <p className="font-mono tabular-nums text-[28px] font-medium text-[var(--accent-primary)] m-0">
                  {stats.agreementPct}%
                </p>
                <span className="font-mono text-[12px] text-[var(--text-secondary)]">
                  n={stats.withAgreementCount.toLocaleString('es-ES')}
                </span>
              </div>
              <div className="ledger-card p-5 space-y-1">
                <span className="font-mono text-[12px] text-[var(--text-muted)] uppercase">Salario + convenio</span>
                <p className="font-mono tabular-nums text-[28px] font-medium text-[var(--text-primary)] m-0">
                  {stats.bothPct}%
                </p>
                <span className="font-mono text-[12px] text-[var(--text-secondary)]">
                  n={stats.bothCount.toLocaleString('es-ES')}
                </span>
              </div>
            </section>

            {stats.byPeriod.length > 0 && (
              <section className="ledger-card overflow-hidden">
                <div className="p-5 border-b border-[var(--border-subtle)]">
                  <h2 className="text-[20px] font-medium text-[var(--text-primary)] m-0">Evolución mensual</h2>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-[14px] border-collapse">
                    <thead>
                      <tr className="bg-[var(--bg-subtle)] font-mono text-[13px] text-[var(--text-secondary)] border-b border-[var(--border-strong)]">
                        <th className="p-4 pl-6 font-medium">Mes</th>
                        <th className="p-4 font-medium text-right">Ofertas (n=)</th>
                        <th className="p-4 font-medium text-right">Con salario</th>
                        <th className="p-4 pr-6 font-medium text-right">Con convenio</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {stats.byPeriod.map((row) => (
                        <tr key={row.period} className="hover:bg-[var(--bg-canvas)]">
                          <td className="p-4 pl-6 font-mono font-medium">{row.period}</td>
                          <td className="p-4 font-mono tabular-nums text-right text-[var(--text-secondary)]">
                            {row.total.toLocaleString('es-ES')}
                          </td>
                          <td className="p-4 font-mono tabular-nums text-right text-[var(--status-emerald)]">
                            {row.salaryPct}% ({row.withSalary})
                          </td>
                          <td className="p-4 pr-6 font-mono tabular-nums text-right text-[var(--accent-primary)]">
                            {row.agreementPct}% ({row.withAgreement})
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {stats.byCategory.length > 0 && (
              <section className="ledger-card overflow-hidden">
                <div className="p-5 border-b border-[var(--border-subtle)]">
                  <h2 className="text-[20px] font-medium text-[var(--text-primary)] m-0">Transparencia por especialidad</h2>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-[14px] border-collapse">
                    <thead>
                      <tr className="bg-[var(--bg-subtle)] font-mono text-[13px] text-[var(--text-secondary)] border-b border-[var(--border-strong)]">
                        <th className="p-4 pl-6 font-medium">Categoría</th>
                        <th className="p-4 font-medium text-right">Ofertas (n=)</th>
                        <th className="p-4 font-medium text-right">Con salario</th>
                        <th className="p-4 pr-6 font-medium text-right">Con convenio</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {stats.byCategory.map((row) => (
                        <tr key={row.category} className="hover:bg-[var(--bg-canvas)]">
                          <td className="p-4 pl-6 font-medium">{row.category}</td>
                          <td className="p-4 font-mono tabular-nums text-right text-[var(--text-secondary)]">
                            {row.total.toLocaleString('es-ES')}
                          </td>
                          <td className="p-4 font-mono tabular-nums text-right text-[var(--status-emerald)]">
                            {row.salaryPct}% ({row.withSalary})
                          </td>
                          <td className="p-4 pr-6 font-mono tabular-nums text-right text-[var(--accent-primary)]">
                            {row.agreementPct}% ({row.withAgreement})
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
          </>
        )}

        <section className="ledger-card p-6 md:p-8 space-y-3 text-[14px] text-[var(--text-secondary)] leading-relaxed">
          <h2 className="text-[18px] font-medium text-[var(--text-primary)] m-0">Herramientas relacionadas</h2>
          <div className="flex flex-wrap gap-3">
            <Link href="/calculadora-sueldo-neto" className="btn-secondary inline-flex items-center min-h-[44px] px-4 text-[14px]">
              Calculadora bruto a neto →
            </Link>
            <Link href="/comparador-nomina-freelance" className="btn-secondary inline-flex items-center min-h-[44px] px-4 text-[14px]">
              Comparador nómina vs freelance →
            </Link>
            <Link href="/publicar-oferta" className="btn-secondary inline-flex items-center min-h-[44px] px-4 text-[14px]">
              Publicar oferta transparente →
            </Link>
          </div>
        </section>
      </div>
    </main>
  );
}
