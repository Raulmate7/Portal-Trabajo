'use client';

import React, { useState } from 'react';
import Link from 'next/link';

export interface TrendPeriodMetrics {
  label: string;
  totalJobs: number;
  deltaPct: number | null;
  topTechs: { name: string; count: number; slug: string }[];
  topCities: { name: string; count: number; slug: string }[];
}

export interface TechSalaryVolumeItem {
  name: string;
  slug: string;
  count: number;
  avgSalary: number | null;
}

export default function TendenciasViewClient({
  periods,
  salaryVsVolume,
  historicalSnapshots,
}: {
  periods: {
    '7d': TrendPeriodMetrics;
    '30d': TrendPeriodMetrics;
    all: TrendPeriodMetrics;
  };
  salaryVsVolume: TechSalaryVolumeItem[];
  historicalSnapshots: { snapshot_date: string; total_jobs: number; remote_pct: number; avg_salary: number | null }[];
}) {
  const [windowKey, setWindowKey] = useState<'7d' | '30d' | 'all'>('7d');
  const current = periods[windowKey];

  const maxSalary = Math.max(
    1,
    ...salaryVsVolume.map((item) => item.avgSalary || 0)
  );
  const maxVolume = Math.max(
    1,
    ...salaryVsVolume.map((item) => item.count || 0)
  );

  return (
    <div className="space-y-6">
      {/* Selector temporal interactivo */}
      <section className="ledger-card p-6 md:p-8 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[var(--border-subtle)]">
          <div>
            <h2 className="text-[20px] font-medium tracking-[-0.02em] text-[var(--text-primary)] m-0">
              Pulso de contratación por ventana temporal
            </h2>
            <p className="text-[14px] text-[var(--text-secondary)] mt-1 mb-0">
              {current.label}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-[var(--r-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-0.5">
              {(
                [
                  { id: '7d', label: '7 días' },
                  { id: '30d', label: '30 días' },
                  { id: 'all', label: 'Todas activas' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setWindowKey(tab.id)}
                  aria-pressed={windowKey === tab.id}
                  className={`px-3 py-1.5 text-[12px] font-medium rounded-[var(--r-sm)] transition-colors ${
                    windowKey === tab.id
                      ? 'bg-[var(--accent-primary)] text-[var(--accent-ink)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <span className="px-3 py-1 bg-[var(--accent-tint)] text-[var(--accent-primary)] border border-[var(--border-accent)] rounded-[var(--r-sm)] font-mono tabular-nums text-[13px] font-medium">
              {current.totalJobs.toLocaleString('es-ES')} vacantes
            </span>

            {current.deltaPct !== null && (
              <span
                className={`px-2.5 py-1 rounded-[var(--r-sm)] border font-mono tabular-nums text-[12px] font-medium ${
                  current.deltaPct >= 0
                    ? 'bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] border-[var(--status-emerald)]/25'
                    : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
                }`}
              >
                {current.deltaPct >= 0 ? `+${current.deltaPct}%` : `${current.deltaPct}%`} vs periodo anterior
              </span>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="p-5 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] space-y-3">
            <h3 className="font-mono text-[13px] font-medium text-[var(--text-muted)] m-0">
              Tecnologías con más movimiento
            </h3>
            <div className="space-y-2.5">
              {current.topTechs.map((tech) => (
                <div key={tech.name} className="flex justify-between items-center text-[14px]">
                  <Link href={`/trabajos/${tech.slug}`} className="font-medium text-[var(--text-primary)] hover:text-[var(--accent-primary)]">
                    {tech.name}
                  </Link>
                  <span className="font-mono tabular-nums font-medium text-[var(--accent-primary)]">
                    {tech.count.toLocaleString('es-ES')} vacantes
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="p-5 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] space-y-3">
            <h3 className="font-mono text-[13px] font-medium text-[var(--text-muted)] m-0">
              Principales focos geográficos
            </h3>
            <div className="space-y-2.5">
              {current.topCities.map((city) => (
                <div key={city.name} className="flex justify-between items-center text-[14px]">
                  <Link
                    href={city.slug === 'remoto' ? '/trabajo-remoto' : `/trabajo-${city.slug}`}
                    className="font-medium text-[var(--text-primary)] hover:text-[var(--accent-primary)]"
                  >
                    {city.name}
                  </Link>
                  <span className="font-mono tabular-nums font-medium text-[var(--status-emerald)]">
                    {city.count.toLocaleString('es-ES')} vacantes
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Comparativa Salario vs Volumen de Demanda */}
      {salaryVsVolume.length > 0 && (
        <section className="ledger-card p-6 md:p-8 space-y-5">
          <div>
            <h2 className="text-[20px] font-medium tracking-[-0.02em] text-[var(--text-primary)] m-0">
              Comparativa: Salario medio vs Volumen de ofertas
            </h2>
            <p className="text-[14px] text-[var(--text-secondary)] mt-1 mb-0">
              Identifica qué tecnologías combinan alta demanda de contratación con mayor banda retributiva.
            </p>
          </div>

          <div className="space-y-4">
            {salaryVsVolume.slice(0, 8).map((item) => {
              const volPct = Math.max(6, Math.round((item.count / maxVolume) * 100));
              const salPct = item.avgSalary
                ? Math.max(10, Math.round((item.avgSalary / maxSalary) * 100))
                : 0;
              return (
                <div key={item.name} className="space-y-1.5">
                  <div className="flex flex-wrap justify-between items-center gap-2 text-[13px]">
                    <Link href={`/salarios/${item.slug}`} className="font-medium text-[var(--text-primary)] hover:text-[var(--accent-primary)]">
                      {item.name}
                    </Link>
                    <div className="flex items-center gap-3 font-mono tabular-nums text-[12px]">
                      <span className="text-[var(--accent-primary)]">{item.count} vacantes</span>
                      <span className="text-[var(--status-emerald)]">
                        {item.avgSalary ? `${item.avgSalary.toLocaleString('es-ES')}€/año` : 'Sin banda'}
                      </span>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <div className="w-full h-1.5 bg-[var(--bg-subtle)] rounded-[var(--r-sm)] overflow-hidden">
                      <div className="bg-[var(--accent-primary)] h-full" style={{ width: `${volPct}%` }} />
                    </div>
                    {salPct > 0 && (
                      <div className="w-full h-1.5 bg-[var(--bg-subtle)] rounded-[var(--r-sm)] overflow-hidden">
                        <div className="bg-[var(--status-emerald)] h-full" style={{ width: `${salPct}%` }} />
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Histórica snapshots de mercado si hay datos */}
      {historicalSnapshots.length > 0 && (
        <section className="ledger-card p-6 space-y-4">
          <h2 className="text-[18px] font-medium text-[var(--text-primary)] m-0">
            Serie histórica reciente (snapshots semanales)
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {historicalSnapshots.map((snap) => (
              <div
                key={snap.snapshot_date}
                className="p-3 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] space-y-1"
              >
                <span className="font-mono text-[12px] text-[var(--text-muted)] block">{snap.snapshot_date}</span>
                <strong className="font-mono tabular-nums text-[16px] text-[var(--text-primary)] block">
                  {snap.total_jobs.toLocaleString('es-ES')} ofertas
                </strong>
                <span className="font-mono text-[12px] text-[var(--status-emerald)] block">
                  {snap.remote_pct}% remoto
                  {snap.avg_salary ? ` · ${(snap.avg_salary / 1000).toFixed(0)}k€` : ''}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
