'use client';

import { useEffect, useRef, useState } from 'react';
import { getSafeRedirectUrl } from '@/lib/urlSafety';

export interface PendingJobItem {
  id: string;
  title: string;
  company: string;
  location: string | null;
  salary: string | null;
  category?: string | null;
  moderation_status?: string | null;
  moderation_notes?: string | null;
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
  const [jobs, setJobs] = useState<PendingJobItem[]>(initialJobs);
  const [total, setTotal] = useState<number>(initialTotal ?? initialJobs.length);
  const [page, setPage] = useState<number>(1);
  const [totalPages, setTotalPages] = useState<number>(Math.max(1, Math.ceil((initialTotal ?? initialJobs.length) / 50)));
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [loadingList, setLoadingList] = useState<boolean>(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [batchBusy, setBatchBusy] = useState<boolean>(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [rejectReason, setRejectReason] = useState<string>('');
  const [error, setError] = useState<string>('');
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (page === 1 && searchQuery.trim() === '') {
      setJobs(initialJobs);
      const nextTotal = initialTotal ?? initialJobs.length;
      setTotal(nextTotal);
      setTotalPages(Math.max(1, Math.ceil(nextTotal / 50)));
    }
  }, [initialJobs, initialTotal, page, searchQuery]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const fetchPage = async (nextPage: number, q: string) => {
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setLoadingList(true);
    setError('');
    try {
      const params = new URLSearchParams({ page: String(nextPage), limit: '50' });
      if (q.trim()) params.set('q', q.trim());
      const res = await fetch(`/api/admin/jobs?${params.toString()}`, {
        signal: controller.signal,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error cargando ofertas pendientes');
      setJobs(data.jobs || []);
      setTotal(data.total ?? 0);
      setPage(data.page ?? nextPage);
      setTotalPages(data.totalPages ?? 1);
      setSelectedIds(new Set());
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
      setError(err.message || 'Error al cargar la lista');
    } finally {
      if (abortControllerRef.current === controller) {
        setLoadingList(false);
      }
    }
  };

  const handleAction = async (job: PendingJobItem, action: 'approve' | 'reject') => {
    setBusyId(job.id);
    setError('');
    try {
      const trimmedReason = rejectReason.trim();
      const res = await fetch('/api/admin/jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jobId: job.id,
          action,
          ...(action === 'reject' && trimmedReason ? { reason: trimmedReason } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo completar la acción');
      }
      const remaining = jobs.filter((item) => item.id !== job.id);
      setJobs(remaining);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(job.id);
        return next;
      });
      const nextTotal = Math.max(0, total - 1);
      setTotal(nextTotal);
      const nextTotalPages = Math.max(1, Math.ceil(nextTotal / 50));
      setTotalPages(nextTotalPages);

      const hasActiveContext = page > 1 || searchQuery.trim() !== '';
      if (hasActiveContext || (remaining.length === 0 && nextTotal > 0)) {
        const targetPage = remaining.length === 0 && page > 1 ? page - 1 : page;
        await fetchPage(targetPage, searchQuery);
      }
    } catch (err: any) {
      setError(err.message || 'Error al procesar la moderación');
    } finally {
      setBusyId(null);
    }
  };

  const handleBatchAction = async (action: 'approve' | 'reject') => {
    const ids = Array.from(selectedIds).slice(0, 25);
    if (ids.length === 0) return;
    setBatchBusy(true);
    setError('');
    try {
      const trimmedReason = rejectReason.trim();
      const res = await fetch('/api/admin/jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jobIds: ids,
          action,
          ...(action === 'reject' && trimmedReason ? { reason: trimmedReason } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo completar la acción en lote');
      }
      const processedSet = new Set<string>(Array.isArray(data.processed) ? data.processed : ids);
      const failedList = Array.isArray(data.failed) ? data.failed : [];
      const remaining = jobs.filter((item) => !processedSet.has(item.id));
      const nextTotal = Math.max(0, total - processedSet.size);
      const targetPage = remaining.length === 0 && page > 1 ? page - 1 : page;
      setJobs(remaining);
      setSelectedIds(new Set());
      setTotal(nextTotal);
      setTotalPages(Math.max(1, Math.ceil(nextTotal / 50)));
      await fetchPage(targetPage, searchQuery);
      if (failedList.length > 0) {
        const detail = failedList
          .slice(0, 5)
          .map((f: any) => (typeof f === 'string' ? f : `${f?.id ?? '?'}: ${f?.error ?? f?.reason ?? 'error'}`))
          .join('; ');
        setError(`Acción parcial: ${processedSet.size} procesadas, ${failedList.length} con error (${detail}).`);
      }
    } catch (err: any) {
      setError(err.message || 'Error al procesar el lote');
    } finally {
      setBatchBusy(false);
    }
  };

  const toggleSelect = (jobId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(jobId)) next.delete(jobId);
      else if (next.size < 25) next.add(jobId);
      return next;
    });
  };

  const allVisibleSelected = jobs.length > 0 && jobs.slice(0, 25).every((j) => selectedIds.has(j.id));
  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(jobs.slice(0, 25).map((j) => j.id)));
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
            Incluye vacantes enviadas desde /publicar-oferta y ofertas detectadas en revisión IA (<code>flagged_ai</code>).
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

      {jobs.length > 0 && (
        <div className="px-5 py-3 bg-[var(--bg-canvas)] border-b border-[var(--border-subtle)] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-2 text-[13px] text-[var(--text-secondary)] cursor-pointer min-h-[44px]">
              <input
                type="checkbox"
                checked={allVisibleSelected}
                onChange={toggleSelectAllVisible}
                className="h-4 w-4 accent-[var(--accent-primary)] cursor-pointer"
              />
              <span>Seleccionar página ({selectedIds.size}/25)</span>
            </label>
            {selectedIds.size > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={batchBusy}
                  onClick={() => handleBatchAction('approve')}
                  className="min-h-[44px] px-3 rounded-[var(--r-btn)] bg-[var(--status-emerald)] text-white text-[13px] font-medium cursor-pointer disabled:opacity-50"
                >
                  {batchBusy ? 'Procesando…' : `✓ Aprobar (${selectedIds.size})`}
                </button>
                <button
                  type="button"
                  disabled={batchBusy}
                  onClick={() => handleBatchAction('reject')}
                  className="min-h-[44px] px-3 rounded-[var(--r-btn)] bg-[var(--status-danger-tint)] text-[var(--status-danger)] border border-[var(--border-subtle)] text-[13px] font-medium cursor-pointer disabled:opacity-50"
                >
                  {batchBusy ? 'Procesando…' : `✕ Rechazar (${selectedIds.size})`}
                </button>
              </div>
            )}
          </div>
          <input
            type="text"
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            maxLength={240}
            placeholder="Motivo de rechazo opcional (ej. falta banda salarial o spam)"
            aria-label="Motivo de rechazo editable"
            className="min-h-[44px] w-full lg:w-80 px-3 text-[13px] rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
          />
        </div>
      )}

      {jobs.length === 0 ? (
        <div className="p-8 text-center text-[var(--text-muted)] text-[14px] italic">
          No hay ofertas pendientes de moderación en este momento.
        </div>
      ) : (
        <div className="divide-y divide-[var(--border-subtle)]">
          {jobs.map((job) => {
            const isBusy = busyId === job.id || batchBusy;
            const isSelected = selectedIds.has(job.id);
            const isFlagged = job.moderation_status === 'flagged_ai';
            return (
              <div
                key={job.id}
                className="p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 hover:bg-[var(--bg-canvas)] transition-colors"
              >
                <div className="flex items-start gap-3 max-w-3xl">
                  <label className="min-w-[44px] min-h-[44px] -m-2 flex items-center justify-center shrink-0 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => toggleSelect(job.id)}
                      aria-label={`Seleccionar ${job.title}`}
                      className="h-4 w-4 accent-[var(--accent-primary)] cursor-pointer"
                    />
                  </label>
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`font-mono text-[11px] font-medium px-2 py-0.5 rounded-[var(--r-sm)] border ${
                        isFlagged
                          ? 'bg-[var(--status-danger-tint)] text-[var(--status-danger)] border-[var(--status-danger)]'
                          : 'bg-[var(--status-amber-tint)] text-[var(--status-amber)] border-[var(--border-subtle)]'
                      }`}>
                        {job.moderation_status || 'pending_ai'}
                      </span>
                      <span className="font-medium text-[var(--text-primary)] text-base">
                        {job.title}
                      </span>
                      <span className="font-mono text-[13px] font-medium px-2.5 py-0.5 rounded-[var(--r-sm)] bg-[var(--accent-tint)] text-[var(--accent-primary)] border border-[var(--border-subtle)]">
                        {job.company}
                      </span>
                      {job.category && (
                        <span className="font-mono text-[12px] text-[var(--text-muted)]">
                          [{job.category}]
                        </span>
                      )}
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
                    {job.moderation_notes && (
                      <p className="text-[12.5px] font-mono text-[var(--status-amber)] bg-[var(--status-amber-tint)]/30 px-2.5 py-1 rounded border border-[var(--border-subtle)] m-0">
                        Nota IA: {job.moderation_notes}
                      </p>
                    )}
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
