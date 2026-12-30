import { Metadata } from 'next';
import Link from 'next/link';
import Breadcrumbs from '@/components/Breadcrumbs';
import ContractorComparatorClient from '@/components/ContractorComparatorClient';
import { BASE_URL } from '@/lib/constants';

export const metadata: Metadata = {
  title: 'Comparador Nómina España vs Freelance / Contractor Remoto [2026]',
  description:
    'Compara cuánto te queda neto en nómina en España frente a facturar como autónomo o contractor remoto en EUR, USD o GBP con cuota RETA, IRPF y gastos editables.',
  alternates: {
    canonical: `${BASE_URL}/comparador-nomina-freelance`,
  },
  openGraph: {
    title: 'Comparador Nómina España vs Freelance Remoto [2026]',
    description:
      'Calcula tu punto de equilibrio B2B teniendo en cuenta RETA 2026, IRPF, gastos y margen de vacaciones no pagadas.',
    url: `${BASE_URL}/comparador-nomina-freelance`,
  },
};

export default function ComparadorNominaFreelancePage() {
  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] pb-16">
      <header className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] pt-[calc(var(--nav)+24px)] pb-8">
        <div className="wrap space-y-4">
          <Breadcrumbs
            items={[
              { label: 'Inicio', href: '/' },
              { label: 'Salarios', href: '/salarios' },
              { label: 'Nómina vs Freelance' },
            ]}
          />
          <div className="max-w-3xl space-y-2">
            <span className="font-mono text-[13px] font-medium text-[var(--accent-primary)] block">
              HERRAMIENTA GRATUITA · EJERCICIO 2026
            </span>
            <h1 className="text-[length:var(--t-h2)] font-medium leading-[1.08] tracking-[var(--display-tracking)] text-[var(--text-primary)] m-0">
              Comparador nómina en España vs freelance remoto
            </h1>
            <p className="text-[16px] text-[var(--text-secondary)] leading-relaxed m-0">
              Evalúa en tiempo real si compensa pasar de contrato por cuenta ajena a facturación B2B internacional en EUR, USD o GBP.
            </p>
          </div>
        </div>
      </header>

      <div className="wrap py-8 space-y-8">
        <ContractorComparatorClient />

        <section className="ledger-card p-6 text-[14px] text-[var(--text-secondary)] flex flex-wrap items-center justify-between gap-4">
          <p className="m-0">
            Revisa también la metodología de conversión salarial y las ofertas freelance activas verificadas.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link href="/metodologia" className="text-[var(--accent-primary)] font-medium hover:underline">
              Metodología de datos →
            </Link>
            <Link href="/salarios" className="text-[var(--accent-primary)] font-medium hover:underline">
              Salarios IT España →
            </Link>
          </div>
        </section>
      </div>
    </main>
  );
}
