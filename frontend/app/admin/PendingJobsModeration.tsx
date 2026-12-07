'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { getSafeRedirectUrl } from '@/lib/urlSafety';

export interface PendingJobItem {
  id: string;
  title: string;
  company: string;
  location: string | null;
  salary: string | null;
  url_source: string | null;
  description_snippet: string | null;
  created_at: string;
}

export default function PendingJobsModeration({
  initialJobs,
  initialTotal,
}: {
  initialJobs: PendingJobItem[];
  initialTotal?: number;
}) {
  const router = useRouter();
  const [jobs, setJobs] = useState<PendingJobItem[]>(initialJobs);
  const [total, setTotal] = useState<number>(initialTotal ?? initialJobs.length);
  const [page, setPage] = useState<number>(1);
  const [totalPages, setTotalPages] = useState<number>(Math.max(1, Math.ceil((initialTotal ?? initialJobs.length) / 50)));

  useEffect(() => {
    setJobs(initialJobs);
  }, [initialJobs]);

  useEffect(() => {
    const nextTotal = initialTotal ?? initialJobs.length;
    setTotal(nextTotal);
    setTotalPages(Math.max(1, Math.ceil(nextTotal / 50)));
  }, [initialTotal, initialJobs.length]);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [loadingList, setLoadingList] = useState<boolean>(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string>('');

  const fetchPage = async (nextPage: number, q: string) => {
    setLoadingList(true);
    setError('');
    try {
      const params = new URLSearchParams({ page: String(nextPage), limit: '50' });
      if (q.trim()) params.set('q', q.trim());
      const res = await fetch(`/api/admin/jobs?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error cargando ofertas pendientes');
      setJobs(data.jobs || []);
      setTotal(data.total ?? 0);
      setPage(data.page ?? nextPage);
      setTotalPages(data.totalPages ?? 1);
    } catch (err: any) {
      setError(err.message || 'Error al cargar la lista');
    } finally {
      setLoadingList(false);
    }
  };

  const handleAction = async (job: PendingJobItem, action: 'approve' | 'reject') => {
    setBusyId(job.id);
    setError('');
    try {
      const res = await fetch('/api/admin/jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jobId: job.id,
          action,
          title: job.title,
          company: job.company,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo completar la acción');
      }
      const remaining = jobs.filter((item) => item.id !== job.id);
      setJobs(remaining);
      const nextTotal = Math.max(0, total - 1);
      setTotal(nextTotal);
      setTotalPages(Math.max(1, Math.ceil(nextTotal / 50)));
      if (remaining.length === 0 && nextTotal > 0) {
        const targetPage = page > 1 ? page - 1 : 1;
        await fetchPage(targetPage, searchQuery);
      }
      router.refresh();
    } catch (err: any) {
      setError(err.message || 'Error al procesar la moderación');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="ledger-card border-[var(--border-featured)] overflow-hidden">
      <div className="p-5 border-b border-[var(--border-subtle)] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-lg font-medium text-[var(--text-primary)]">
            Ofertas Pendientes de Validación ({total})
          </h2>
          <p className="text-[13px] text-[var(--text-secondary)] mt-0.5">
            Las ofertas enviadas desde /publicar-oferta permanecen ocultas hasta que las apruebes.
          </p>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            fetchPage(1, searchQuery);
          }}
          className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto"
        >
          <input
            type="search"
            enterKeyHint="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar título o empresa..."
            className="min-h-[44px] w-full sm:w-64 px-3.5 text-[16px] rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
          />
          <button
            type="submit"
            disabled={loadingList}
            className="btn-primary min-h-[44px] px-4 text-[14px] disabled:opacity-50 cursor-pointer shrink-0"
          >
            {loadingList ? '...' : 'Buscar'}
          </button>
        </form>
      </div>

      {error && (
        <div role="alert" className="m-4 p-3.5 rounded-[var(--r-md)] bg-[var(--status-danger-tint)] border border-[var(--border-subtle)] text-[var(--status-danger)] text-[13px] font-medium">
          {error}
        </div>
      )}

      {jobs.length === 0 ? (
        <div className="p-8 text-center text-[var(--text-muted)] text-[14px] italic">
          No hay ofertas pendientes de moderación en este momento.
        </div>
      ) : (
        <div className="divide-y divide-[var(--border-subtle)]">
          {jobs.map((job) => {
            const isBusy = busyId === job.id;
            return (
              <div
                key={job.id}
                className="p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 hover:bg-[var(--bg-canvas)] transition-colors"
              >
                <div className="space-y-1.5 max-w-3xl">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-[var(--text-primary)] text-base">
                      {job.title}
                    </span>
                    <span className="font-mono text-[13px] font-medium px-2.5 py-0.5 rounded-[var(--r-sm)] bg-[var(--accent-tint)] text-[var(--accent-primary)] border border-[var(--border-subtle)]">
                      {job.company}
                    </span>
                    {job.location && (
                      <span className="text-[13px] text-[var(--text-secondary)]">
                        {job.location}
                      </span>
                    )}
                    {job.salary && (
                      <span className="font-mono tabular-nums text-[13px] font-medium text-[var(--status-emerald)]">
                        {job.salary}
                      </span>
                    )}
                  </div>
                  {job.description_snippet && (
                    <p className="text-[13px] text-[var(--text-secondary)] line-clamp-2">
                      {job.description_snippet}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-4 text-[13px] text-[var(--text-muted)] font-mono">
                    <span>
                      Enviada: {new Date(job.created_at).toLocaleString('es-ES')}
                    </span>
                    {job.url_source && getSafeRedirectUrl(job.url_source, '') !== '' && (
                      <a
                        href={getSafeRedirectUrl(job.url_source, '#')}
                        target="_blank"
                        rel="noopener noreferrer"
                        referrerPolicy="no-referrer"
                        className="text-[var(--accent-primary)] hover:underline font-medium truncate max-w-xs"
                      >
                        Ver enlace de candidatura ↗
                      </a>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex items-center gap-2.5 w-full lg:w-auto shrink-0">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleAction(job, 'approve')}
                    className="min-h-[44px] w-full lg:w-auto px-4 rounded-[var(--r-btn)] bg-[var(--status-emerald)] hover:opacity-90 text-white text-[13px] font-medium transition-opacity disabled:opacity-50 cursor-pointer"
                  >
                    {isBusy ? 'Procesando...' : '✓ Aprobar y Publicar'}
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleAction(job, 'reject')}
                    className="min-h-[44px] w-full lg:w-auto px-4 rounded-[var(--r-btn)] bg-[var(--status-danger-tint)] hover:opacity-90 text-[var(--status-danger)] border border-[var(--border-subtle)] text-[13px] font-medium transition-opacity disabled:opacity-50 cursor-pointer"
                  >
                    ✕ Rechazar
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
      {totalPages > 1 && (
        <div className="p-4 border-t border-[var(--border-subtle)] flex items-center justify-between text-[13px]">
          <span className="font-mono tabular-nums text-[var(--text-muted)]">
            Página {page} de {totalPages} ({total} resultados)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={loadingList || page <= 1}
              onClick={() => fetchPage(page - 1, searchQuery)}
              className="btn-secondary min-h-[44px] px-3.5 text-[13px] disabled:opacity-40 cursor-pointer"
            >
              ← Anterior
            </button>
            <button
              type="button"
              disabled={loadingList || page >= totalPages}
              onClick={() => fetchPage(page + 1, searchQuery)}
              className="btn-secondary min-h-[44px] px-3.5 text-[13px] disabled:opacity-40 cursor-pointer"
            >
              Siguiente →
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
