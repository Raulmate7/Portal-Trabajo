'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import CompanyLogo from '@/components/CompanyLogo';
import VerifiedBadge from '@/components/VerifiedBadge';

export interface DirectoryCompanyItem {
  name: string;
  slug: string;
  jobCount: number;
  averageSalary: number | null;
  remoteRatio: number;
  transparencyPct?: number;
  avgRating?: number | null;
  reviewsCount?: number;
  verified?: boolean;
  industry?: string | null;
  domain?: string | null;
  logoUrl?: string | null;
}

type SortKey = 'jobs' | 'salary' | 'transparency' | 'remote' | 'rating';

const PAGE_SIZE = 24;

export default function CompanyDirectoryClient({
  companies,
}: {
  companies: DirectoryCompanyItem[];
}) {
  const [query, setQuery] = useState('');
  const [onlyWithSalary, setOnlyWithSalary] = useState(false);
  const [onlyMostlyRemote, setOnlyMostlyRemote] = useState(false);
  const [sortBy, setSortBy] = useState<SortKey>('jobs');
  const [page, setPage] = useState(1);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = companies.filter((c) => {
      if (q && !c.name.toLowerCase().includes(q) && !(c.industry || '').toLowerCase().includes(q)) {
        return false;
      }
      if (onlyWithSalary && (c.averageSalary === null || c.averageSalary <= 0)) {
        return false;
      }
      if (onlyMostlyRemote && c.remoteRatio <= 50) {
        return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (sortBy === 'salary') {
        return (b.averageSalary ?? 0) - (a.averageSalary ?? 0) || b.jobCount - a.jobCount;
      }
      if (sortBy === 'transparency') {
        return (b.transparencyPct ?? 0) - (a.transparencyPct ?? 0) || b.jobCount - a.jobCount;
      }
      if (sortBy === 'remote') {
        return b.remoteRatio - a.remoteRatio || b.jobCount - a.jobCount;
      }
      if (sortBy === 'rating') {
        return (b.avgRating ?? 0) - (a.avgRating ?? 0) || (b.reviewsCount ?? 0) - (a.reviewsCount ?? 0) || b.jobCount - a.jobCount;
      }
      return b.jobCount - a.jobCount;
    });
    return list;
  }, [companies, query, onlyWithSalary, onlyMostlyRemote, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const handleFilterChange = (fn: () => void) => {
    fn();
    setPage(1);
  };

  return (
    <div className="space-y-5">
      {/* Controles de filtrado y ordenación */}
      <div className="ledger-card p-4 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
          <div className="md:col-span-6">
            <label htmlFor="company-search-input" className="sr-only">
              Buscar empresa tecnológica
            </label>
            <input
              id="company-search-input"
              type="search"
              value={query}
              onChange={(e) => handleFilterChange(() => setQuery(e.target.value))}
              placeholder="Buscar empresa o sector (ej: Mercadona Tech, Banca...)"
              className="w-full px-3.5 py-2.5 text-[14px] rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)]"
            />
          </div>
          <div className="md:col-span-6 flex flex-wrap items-center gap-2 justify-start md:justify-end">
            <label htmlFor="company-sort-select" className="font-mono text-[12px] text-[var(--text-muted)]">
              Orden:
            </label>
            <select
              id="company-sort-select"
              value={sortBy}
              onChange={(e) => handleFilterChange(() => setSortBy(e.target.value as SortKey))}
              className="px-3 py-2 text-[13px] rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
            >
              <option value="jobs">Más ofertas</option>
              <option value="salary">Mayor salario</option>
              <option value="transparency">Mayor transparencia salarial</option>
              <option value="remote">Más teletrabajo</option>
              <option value="rating">Mejor valoradas</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => handleFilterChange(() => setOnlyWithSalary((v) => !v))}
              aria-pressed={onlyWithSalary}
              className={`px-3 py-1.5 rounded-[var(--r-sm)] text-[13px] font-medium border transition-colors ${
                onlyWithSalary
                  ? 'bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] border-[var(--status-emerald)]/40'
                  : 'bg-[var(--bg-canvas)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
              }`}
            >
              Salario visible
            </button>
            <button
              type="button"
              onClick={() => handleFilterChange(() => setOnlyMostlyRemote((v) => !v))}
              aria-pressed={onlyMostlyRemote}
              className={`px-3 py-1.5 rounded-[var(--r-sm)] text-[13px] font-medium border transition-colors ${
                onlyMostlyRemote
                  ? 'bg-[var(--accent-tint)] text-[var(--accent-primary)] border-[var(--border-accent)]'
                  : 'bg-[var(--bg-canvas)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
              }`}
            >
              &gt;50% remoto
            </button>
          </div>
          <span className="font-mono tabular-nums text-[12px] text-[var(--text-muted)]">
            {filtered.length.toLocaleString('es-ES')} empresas
          </span>
        </div>
      </div>

      {pageItems.length === 0 ? (
        <div className="ledger-card p-10 text-center text-[var(--text-secondary)] space-y-3">
          <p className="m-0">No se encontraron empresas con los filtros seleccionados.</p>
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setOnlyWithSalary(false);
              setOnlyMostlyRemote(false);
              setSortBy('jobs');
              setPage(1);
            }}
            className="btn-secondary text-[13px]"
          >
            Restablecer filtros
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {pageItems.map((company) => (
            <div
              key={company.slug}
              className="ledger-card p-6 flex flex-col justify-between hover:border-[var(--border-strong)] transition-colors"
            >
              <div>
                <div className="flex justify-between items-start gap-3 mb-4">
                  <div className="flex items-start gap-3 min-w-0">
                    <CompanyLogo
                      company={company.name}
                      size={10}
                      domain={company.domain}
                      logoUrl={company.logoUrl}
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <Link
                          href={`/empresas/${company.slug}`}
                          className="text-[18px] font-medium tracking-[-0.015em] text-[var(--text-primary)] hover:text-[var(--accent-primary)] transition-colors truncate"
                        >
                          {company.name}
                        </Link>
                        {company.verified && <VerifiedBadge size="sm" />}
                      </div>
                      {company.avgRating !== null && company.avgRating !== undefined && (company.reviewsCount ?? 0) > 0 && (
                        <div className="text-[12px] font-mono text-[var(--text-secondary)] mt-0.5">
                          <span className="text-amber-500">★ {company.avgRating.toFixed(1)}</span>{' '}
                          <span className="text-[var(--text-muted)]">({company.reviewsCount})</span>
                        </div>
                      )}
                    </div>
                  </div>
                  <span className="shrink-0 px-2.5 py-1 bg-[var(--accent-tint)] text-[var(--accent-primary)] border border-[var(--border-accent)] rounded-[var(--r-sm)] font-mono tabular-nums text-[12px] font-medium">
                    {company.jobCount} {company.jobCount === 1 ? 'vacante' : 'vacantes'}
                  </span>
                </div>

                <div className="space-y-2.5 text-[14px] text-[var(--text-secondary)] mb-5">
                  <div className="flex justify-between items-center py-1 border-b border-[var(--border-subtle)]">
                    <span>Salario medio</span>
                    <span className="font-mono tabular-nums font-medium text-[var(--text-primary)]">
                      {company.averageSalary
                        ? `${company.averageSalary.toLocaleString('es-ES')} € / año`
                        : 'No especificado'}
                    </span>
                  </div>

                  <div className="flex justify-between items-center py-1 border-b border-[var(--border-subtle)]">
                    <span>Transparencia salarial</span>
                    <span
                      className={`px-2 py-0.5 rounded-[var(--r-sm)] font-mono tabular-nums text-[12px] border ${
                        (company.transparencyPct ?? 0) >= 50
                          ? 'bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] border-[var(--status-emerald)]/25'
                          : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
                      }`}
                    >
                      {company.transparencyPct ?? 0}%
                    </span>
                  </div>

                  <div className="flex justify-between items-center">
                    <span>Teletrabajo / Remoto</span>
                    <span className="font-mono tabular-nums font-medium text-[var(--text-primary)]">
                      {company.remoteRatio}%
                    </span>
                  </div>

                  <div className="w-full h-1.5 bg-[var(--bg-subtle)] rounded-[var(--r-sm)] overflow-hidden">
                    <div
                      className="h-full bg-[var(--accent-primary)]"
                      style={{ width: `${company.remoteRatio}%` }}
                    />
                  </div>
                </div>
              </div>

              <Link href={`/empresas/${company.slug}`} className="btn-secondary w-full text-[14px]">
                Ver empleos →
              </Link>
            </div>
          ))}
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-between pt-2">
          <button
            type="button"
            disabled={safePage <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="btn-secondary text-[13px] disabled:opacity-40"
          >
            ← Anterior
          </button>
          <span className="font-mono tabular-nums text-[13px] text-[var(--text-secondary)]">
            Página {safePage} de {totalPages}
          </span>
          <button
            type="button"
            disabled={safePage >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="btn-secondary text-[13px] disabled:opacity-40"
          >
            Siguiente →
          </button>
        </div>
      )}
    </div>
  );
}
