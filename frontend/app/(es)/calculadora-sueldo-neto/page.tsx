import { Metadata } from 'next';
import Link from 'next/link';
import Breadcrumbs from '@/components/Breadcrumbs';
import NetSalaryCalculatorClient from '@/components/NetSalaryCalculatorClient';
import { BASE_URL } from '@/lib/constants';

export const metadata: Metadata = {
  title: 'Calculadora de Sueldo Bruto a Neto IT en España [2026]',
  description:
    'Calcula tu sueldo neto mensual y anual en España (12 o 14 pagas, IRPF por Comunidad Autónoma y Seguridad Social 2026) y explora ofertas IT activas en tu banda salarial.',
  alternates: {
    canonical: `${BASE_URL}/calculadora-sueldo-neto`,
  },
  openGraph: {
    title: 'Calculadora de Sueldo Bruto a Neto IT en España [2026]',
    description:
      'Estimación instantánea en navegador con tramos IRPF 2026 y Seguridad Social.',
    url: `${BASE_URL}/calculadora-sueldo-neto`,
  },
};

export default function CalculadoraSueldoNetoPage() {
  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] pb-16">
      <header className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] pt-[calc(var(--nav)+24px)] pb-8">
        <div className="wrap space-y-4">
          <Breadcrumbs
            items={[
              { label: 'Inicio', href: '/' },
              { label: 'Salarios', href: '/salarios' },
              { label: 'Calculadora bruto a neto' },
            ]}
          />
          <div className="max-w-3xl space-y-2">
            <span className="font-mono text-[13px] font-medium text-[var(--accent-primary)] block">
              HERRAMIENTA GRATUITA · EJERCICIO 2026
            </span>
            <h1 className="text-[length:var(--t-h2)] font-medium leading-[1.08] tracking-[var(--display-tracking)] text-[var(--text-primary)] m-0">
              Calculadora de sueldo bruto a neto IT en España
            </h1>
            <p className="text-[16px] text-[var(--text-secondary)] leading-relaxed m-0">
              Cálculo instantáneo en tu navegador con selector de CCAA, 12/14 pagas y enlace directo a vacantes reales con salario publicado.
            </p>
          </div>
        </div>
      </header>

      <div className="wrap py-8 space-y-8">
        <NetSalaryCalculatorClient />

        <section className="ledger-card p-6 text-[14px] text-[var(--text-secondary)] flex flex-wrap items-center justify-between gap-4">
          <p className="m-0">
            ¿Quieres comprobar si los rangos de tu oferta están en mercado? Consulta las medianas depuradas o el observatorio de transparencia.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link href="/salarios" className="text-[var(--accent-primary)] font-medium hover:underline">
              Salarios IT España →
            </Link>
            <Link href="/observatorio-transparencia-salarial" className="text-[var(--accent-primary)] font-medium hover:underline">
              Observatorio RDL 39/2026 →
            </Link>
          </div>
        </section>
      </div>
    </main>
  );
}
