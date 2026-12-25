'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import CompanyLogo from '@/components/CompanyLogo';

export interface RankedCompanyClientItem {
  name: string;
  slug: string;
  openings: number;
  averageSalary: number | null;
  remoteRatio: number;
  rating: number | null;
  reviewsCount: number;
  transparencyPct: number;
  domain?: string | null;
  logoUrl?: string | null;
}

type SortMode = 'jobs' | 'salary' | 'remote' | 'rating';

export default function RankingEmpresasClient({
  companies,
  isEnglish = false,
  queryParam = '',
}: {
  companies: RankedCompanyClientItem[];
  isEnglish?: boolean;
  queryParam?: string;
}) {
  const [sortBy, setSortBy] = useState<SortMode>('jobs');

  const sorted = useMemo(() => {
    const copy = [...companies];
    copy.sort((a, b) => {
      if (sortBy === 'salary') {
        return (b.averageSalary ?? 0) - (a.averageSalary ?? 0) || b.openings - a.openings;
      }
      if (sortBy === 'remote') {
        return b.remoteRatio - a.remoteRatio || b.openings - a.openings;
      }
      if (sortBy === 'rating') {
        return (b.rating ?? 0) - (a.rating ?? 0) || b.reviewsCount - a.reviewsCount || b.openings - a.openings;
      }
      return b.openings - a.openings;
    });
    return copy;
  }, [companies, sortBy]);

  const tabs: { id: SortMode; label: string }[] = isEnglish
    ? [
        { id: 'jobs', label: 'Most openings' },
        { id: 'salary', label: 'Highest salary' },
        { id: 'remote', label: 'Most remote %' },
        { id: 'rating', label: 'Top rated' },
      ]
    : [
        { id: 'jobs', label: 'Más vacantes' },
        { id: 'salary', label: 'Mejor salario' },
        { id: 'remote', label: 'Mayor % teletrabajo' },
        { id: 'rating', label: 'Mejor valoración' },
      ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2" role="tablist" aria-label={isEnglish ? 'Sort companies' : 'Ordenar ranking de empresas'}>
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={sortBy === tab.id}
              onClick={() => setSortBy(tab.id)}
              className={`px-3 py-1.5 rounded-[var(--r-sm)] text-[13px] font-medium border transition-colors ${
                sortBy === tab.id
                  ? 'bg-[var(--accent-primary)] text-[var(--accent-ink)] border-[var(--accent-primary)]'
                  : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <Link
          href={`/empresas${queryParam}`}
          className="text-[13px] font-medium text-[var(--accent-primary)] hover:underline"
        >
          {isEnglish ? 'Full directory (/empresas) →' : 'Ver directorio completo (/empresas) →'}
        </Link>
      </div>

      <div className="space-y-4">
        {sorted.map((c, index) => (
          <div
            key={c.slug}
            className="ledger-card ledger-card-interactive p-5 sm:p-6 flex flex-col md:flex-row justify-between items-start md:items-center gap-4"
          >
            <div className="flex items-center gap-4 min-w-0">
              <span
                className={`shrink-0 w-9 h-9 rounded-[var(--r-sm)] font-mono tabular-nums font-medium text-[14px] flex items-center justify-center border ${
                  index < 3
                    ? 'bg-[var(--accent-primary)] text-[var(--accent-ink)] border-[var(--accent-primary)]'
                    : 'bg-[var(--bg-subtle)] text-[var(--text-primary)] border-[var(--border-subtle)]'
                }`}
              >
                {index + 1}
              </span>

              <div className="hidden sm:block shrink-0">
                <CompanyLogo
                  company={c.name}
                  size={10}
                  domain={c.domain}
                  logoUrl={c.logoUrl}
                />
              </div>

              <div className="space-y-1 min-w-0">
                <Link
                  href={`/empresas/${c.slug}${queryParam}`}
                  className="font-medium text-[var(--text-primary)] hover:text-[var(--accent-primary)] hover:underline text-[18px]"
                >
                  {c.name}
                </Link>

                <div className="flex flex-wrap items-center gap-2 text-[13px]">
                  {c.rating !== null && c.reviewsCount > 0 ? (
                    <div className="flex items-center text-[var(--status-amber)] font-mono tabular-nums font-medium">
                      ★ <span className="ml-1 text-[var(--text-primary)]">{c.rating}</span>
                      <span className="text-[var(--text-muted)] ml-1">({c.reviewsCount})</span>
                    </div>
                  ) : (
                    <span className="text-[var(--text-muted)]">
                      {isEnglish ? 'No reviews yet' : 'Sin opiniones aún'}
                    </span>
                  )}
                  <span className="text-[var(--text-muted)]" aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums text-[var(--accent-primary)] font-medium">
                    {c.remoteRatio}% {isEnglish ? 'Remote' : 'Teletrabajo'}
                  </span>
                  <span className="text-[var(--text-muted)]" aria-hidden="true">·</span>
                  <span
                    className={`px-2 py-0.5 rounded-[var(--r-sm)] border font-mono tabular-nums text-[12px] ${
                      c.transparencyPct >= 50
                        ? 'bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] border-[var(--status-emerald)]/25'
                        : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
                    }`}
                  >
                    {c.transparencyPct}% {isEnglish ? 'salary transparency' : 'transparencia salarial'}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between w-full md:w-auto gap-6 border-t md:border-t-0 border-[var(--border-subtle)] pt-3 md:pt-0 shrink-0">
              <div className="text-left md:text-right">
                <p className="font-mono text-[13px] text-[var(--text-muted)] m-0">
                  {isEnglish ? 'Est. salary' : 'Salario estimado'}
                </p>
                <p className="font-mono tabular-nums font-medium text-[var(--status-emerald)] text-[16px] m-0">
                  {c.averageSalary ? `${c.averageSalary.toLocaleString('es-ES')}€` : (isEnglish ? 'Consult' : 'Consultar')}
                </p>
              </div>

              <Link
                href={`/empresas/${c.slug}${queryParam}`}
                className="btn-secondary min-h-[44px] px-4 text-[14px]"
              >
                {c.openings} {isEnglish ? 'Offers' : 'Ofertas'} →
              </Link>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
