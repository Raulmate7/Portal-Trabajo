'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import CompanyLogo from '@/components/CompanyLogo';

export interface CompanySalaryRow {
  name: string;
  slug: string;
  jobCount: number;
  countWithSalary: number;
  transparencyPct: number;
  medianSalary: number | null;
  p25Salary: number | null;
  p75Salary: number | null;
  remotePct: number;
  categories: string[];
}

export default function CompanySalaryDirectoryClient({
  companies,
}: {
  companies: CompanySalaryRow[];
}) {
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState<'salary' | 'transparency' | 'jobs'>('salary');
  const [onlyRemote, setOnlyRemote] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return companies
      .filter((c) => {
        if (q && !c.name.toLowerCase().includes(q) && !c.categories.some((cat) => cat.toLowerCase().includes(q))) {
          return false;
        }
        if (onlyRemote && c.remotePct <= 0) return false;
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'transparency') {
          return b.transparencyPct - a.transparencyPct || (b.medianSalary || 0) - (a.medianSalary || 0);
        }
        if (sortBy === 'jobs') {
          return b.jobCount - a.jobCount || (b.medianSalary || 0) - (a.medianSalary || 0);
        }
        return (b.medianSalary || 0) - (a.medianSalary || 0);
      });
  }, [companies, query, sortBy, onlyRemote]);

  return (
    <div className="ledger-card overflow-hidden">
      <div className="p-6 border-b border-[var(--border-subtle)] space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h2 className="text-[20px] font-medium tracking-[-0.02em] text-[var(--text-primary)] m-0">
              Ranking de retribución y transparencia salarial por empresa
            </h2>
            <p className="text-[14px] text-[var(--text-secondary)] mt-1 mb-0">
              Mediana P50, banda P25–P75 y % de vacantes que publican salario real en España.
            </p>
          </div>
          <span className="font-mono text-[12px] text-[var(--text-muted)]">
            {filtered.length} empresas transparentes
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <input
            type="search"
            aria-label="Filtrar empresas o categoría tech"
            placeholder="Buscar empresa o stack (ej. Backend, Data)..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="flex-1 min-w-[220px] min-h-[40px] px-3 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[14px] text-[var(--text-primary)]"
          />
          <select
            aria-label="Ordenar ranking salarial"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as any)}
            className="min-h-[40px] px-3 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[13px] text-[var(--text-primary)]"
          >
            <option value="salary">Mayor mediana salarial</option>
            <option value="transparency">Mayor % transparencia</option>
            <option value="jobs">Más ofertas activas</option>
          </select>
          <label className="inline-flex items-center gap-2 text-[13px] text-[var(--text-secondary)] cursor-pointer">
            <input
              type="checkbox"
              checked={onlyRemote}
              onChange={(e) => setOnlyRemote(e.target.checked)}
            />
            Con ofertas remotas
          </label>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-[var(--bg-subtle)] text-[var(--text-secondary)] font-mono text-[13px] border-b border-[var(--border-strong)]">
              <th className="py-3.5 px-6 font-medium">Empresa</th>
              <th className="py-3.5 px-4 font-medium text-right">Vacantes</th>
              <th className="py-3.5 px-4 font-medium text-right">Transparencia</th>
              <th className="py-3.5 px-4 font-medium text-right">Mediana (P50)</th>
              <th className="py-3.5 px-4 font-medium text-right">Banda P25–P75</th>
              <th className="py-3.5 px-6 font-medium text-right">Ficha</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-subtle)] text-[14px]">
            {filtered.map((company, index) => (
              <tr key={company.slug} className="hover:bg-[var(--bg-canvas)] transition-colors">
                <td className="py-3.5 px-6 font-medium text-[var(--text-primary)]">
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-[12px] text-[var(--text-muted)] w-5 shrink-0 tabular-nums">
                      {index + 1}.
                    </span>
                    <CompanyLogo company={company.name} size={10} />
                    <div className="min-w-0">
                      <Link href={`/empresas/${company.slug}`} className="hover:text-[var(--accent-primary)] transition-colors block truncate">
                        {company.name}
                      </Link>
                      {company.remotePct > 0 && (
                        <span className="font-mono text-[11px] text-[var(--text-muted)]">
                          {company.remotePct}% remoto
                        </span>
                      )}
                    </div>
                  </div>
                </td>
                <td className="py-3.5 px-4 text-right font-mono tabular-nums text-[13px] text-[var(--text-secondary)]">
                  <span>{company.jobCount} ({company.countWithSalary} c/sueldo)</span>
                  {company.countWithSalary === 2 && (
                    <span className="block text-[11px] text-[var(--status-amber)]">
                      Muestra baja (n=2)
                    </span>
                  )}
                </td>
                <td className="py-3.5 px-4 text-right font-mono tabular-nums text-[13px]">
                  <span className="px-2 py-0.5 rounded-[var(--r-sm)] bg-[var(--status-emerald-tint)] text-[var(--status-emerald)]">
                    {company.transparencyPct}%
                  </span>
                </td>
                <td className="py-3.5 px-4 text-right font-mono tabular-nums font-medium text-[var(--status-emerald)] text-[15px]">
                  {company.medianSalary ? `${company.medianSalary.toLocaleString('es-ES')} €` : 'Consultar'}
                </td>
                <td className="py-3.5 px-4 text-right font-mono tabular-nums text-[13px] text-[var(--text-secondary)]">
                  {company.p25Salary && company.p75Salary
                    ? `${Math.round(company.p25Salary / 1000)}k – ${Math.round(company.p75Salary / 1000)}k €`
                    : '—'}
                </td>
                <td className="py-3.5 px-6 text-right">
                  <Link href={`/empresas/${company.slug}`} className="link-arrow text-[14px] text-[var(--accent-primary)]">
                    Ver ficha →
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
