'use client';
import React, { useState, useEffect } from 'react';
import { getJobSlug } from '@/lib/slug';
import {
  getSharedAuthState,
  mutateCachedSavedJobId,
  resetSharedAuthState,
} from '@/lib/clientAuthState';
import {
  readLocalSavedJobs,
  removeLocalSavedJob,
  setPendingAuthAction,
  toggleLocalSavedJob,
  writeLocalSavedJobs,
} from '@/lib/savedJobsStorage';
import { fetchJson } from '@/lib/fetchJson';
import { invalidateSharedSavedJobs } from '@/lib/clientSavedJobs';
import { buildAuthHref } from '@/lib/urlSafety';
import type { JobSummary } from '@/types/job';

type Job = Pick<JobSummary, 'title' | 'company' | 'location' | 'url_source'> & Partial<JobSummary>;

interface SaveJobButtonProps {
  job: Job;
  variant?: 'card' | 'detail';
}

export default function SaveJobButton({ job, variant = 'card' }: SaveJobButtonProps) {
  const [isSaved, setIsSaved] = useState(false);
  const [saveError, setSaveError] = useState('');

  useEffect(() => {
    let active = true;
    const jobIdStr = job.id ? String(job.id) : '';

    const computeSaved = async () => {
      if (!jobIdStr) return;
      const localHas = readLocalSavedJobs().some((j) => j.id === jobIdStr);
      if (active) setIsSaved(localHas);

      const state = await getSharedAuthState();
      if (!active) return;
      if (state.authenticated) {
        setIsSaved(state.savedJobIds.has(jobIdStr) || localHas);
      } else {
        setIsSaved(localHas);
      }
    };
    computeSaved();

    const handleAuthChange = () => {
      resetSharedAuthState();
      computeSaved();
    };
    const handleSavedChange = () => {
      if (!jobIdStr) return;
      const localHas = readLocalSavedJobs().some((j) => j.id === jobIdStr);
      getSharedAuthState().then((state) => {
        if (!active) return;
        setIsSaved(state.authenticated ? state.savedJobIds.has(jobIdStr) || localHas : localHas);
      });
    };

    window.addEventListener('auth_state_changed', handleAuthChange);
    window.addEventListener('saved_jobs_changed', handleSavedChange);
    window.addEventListener('storage', handleSavedChange);
    return () => {
      active = false;
      window.removeEventListener('auth_state_changed', handleAuthChange);
      window.removeEventListener('saved_jobs_changed', handleSavedChange);
      window.removeEventListener('storage', handleSavedChange);
    };
  }, [job.id]);

  const emitToast = (mode: 'cloud' | 'local' | 'error', durationMs: number) => {
    const currentTarget =
      typeof window !== 'undefined' ? window.location.pathname + window.location.search : '/';
    const nextUrl = buildAuthHref('/login', { next: currentTarget });
    window.dispatchEvent(
      new CustomEvent('portal_save_toast', {
        detail: { mode, durationMs, nextUrl },
      })
    );
  };

  const closeToast = () => {
    window.dispatchEvent(new Event('portal_save_toast_close'));
  };

  const toggleSave = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    if (!job.id) return;
    const idStr = String(job.id);

    const state = await getSharedAuthState();
    const authed = state.authenticated;

    const title = job.title_es || job.title;
    const slug = getJobSlug({ id: idStr, title, company: job.company });

    if (!authed) {
      // CAND-001: Fricción cero — guardar/quitar al instante en localStorage sin exigir login
      const { saved } = toggleLocalSavedJob({
        id: idStr,
        title,
        company: job.company,
        location: job.location,
        salary: job.salary || null,
        category: job.category || null,
        slug,
      });
      setIsSaved(saved);
      if (saved) {
        setPendingAuthAction({ type: 'save_job', jobId: idStr, createdAt: Date.now() });
        emitToast('local', 8500);
      } else {
        closeToast();
      }
      return;
    }

    const nextSaved = !isSaved;
    const prevLocalSnapshot = readLocalSavedJobs();
    setSaveError('');
    setIsSaved(nextSaved);
    mutateCachedSavedJobId(idStr, nextSaved);

    if (nextSaved) {
      if (!prevLocalSnapshot.some((j) => j.id === idStr)) {
        toggleLocalSavedJob({
          id: idStr,
          title,
          company: job.company,
          location: job.location,
          salary: job.salary || null,
          category: job.category || null,
          slug,
        });
      }
    } else {
      removeLocalSavedJob(idStr);
    }

    const res = nextSaved
      ? await fetchJson('/api/auth/saved-jobs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ jobIds: [idStr] }),
        })
      : await fetchJson(`/api/auth/saved-jobs?jobId=${encodeURIComponent(idStr)}`, {
          method: 'DELETE',
        });

    if (res.status === 401) {
      resetSharedAuthState();
      if (nextSaved) {
        setPendingAuthAction({ type: 'save_job', jobId: idStr, createdAt: Date.now() });
        emitToast('local', 8500);
      }
      return;
    }

    if (!res.ok) {
      // Revertir tanto estado React como caché compartida y localStorage ante fallo o 429
      setIsSaved(!nextSaved);
      writeLocalSavedJobs(prevLocalSnapshot);
      mutateCachedSavedJobId(idStr, !nextSaved);
      invalidateSharedSavedJobs();
      setSaveError(res.error || 'No se pudo guardar, inténtalo de nuevo.');
      emitToast('error', 5000);
      window.dispatchEvent(new Event('saved_jobs_changed'));
      return;
    }

    invalidateSharedSavedJobs();
    if (nextSaved) {
      emitToast('cloud', 3500);
    } else {
      closeToast();
    }
    window.dispatchEvent(new Event('saved_jobs_changed'));
  };

  if (variant === 'detail') {
    return (
      <div className="inline-flex flex-col gap-1">
        <button
          onClick={toggleSave}
          aria-pressed={isSaved}
          className={`ui-btn-press min-h-[44px] flex items-center justify-center gap-2 px-4 py-2 rounded-[var(--r-md)] border font-medium text-[14px] transition-colors duration-150 cursor-pointer ${
            isSaved
              ? 'bg-[var(--status-amber-tint)] text-[var(--status-amber)] border-[var(--border-featured)]'
              : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] hover:border-[var(--border-strong)]'
          }`}
          title={isSaved ? "Quitar de guardadas" : "Guardar esta oferta"}
        >
          <svg className="w-[18px] h-[18px]" fill={isSaved ? "currentColor" : "none"} stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.75" d="M11.049 2.927c.3-.9 1.603-.9 1.902 0l1.519 4.674a1 1 0 00.95.69h4.907c.961 0 1.36 1.252.583 1.812l-3.976 2.888a1 1 0 00-.363 1.118l1.518 4.674c.3.9-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 00-1.176 0l-3.976 2.888c-.783.57-1.838-.218-1.538-1.118l1.518-4.674a1 1 0 00-.363-1.118l-3.976-2.888c-.777-.56-.378-1.812.583-1.812h4.907a1 1 0 00.95-.69l1.519-4.674z" />
          </svg>
          <span>{isSaved ? "Guardada" : "Guardar oferta"}</span>
        </button>
        {saveError && (
          <span role="alert" className="text-[12px] text-[var(--status-danger)]">
            {saveError}
          </span>
        )}
      </div>
    );
  }

  return (
    <button
      onClick={toggleSave}
      aria-pressed={isSaved}
      className={`ui-btn-press w-11 h-11 rounded-[var(--r-md)] flex items-center justify-center transition-colors duration-150 border shrink-0 cursor-pointer ${
        isSaved
          ? 'bg-[var(--status-amber-tint)] text-[var(--status-amber)] border-[var(--border-featured)]'
          : 'bg-[var(--bg-surface)] text-[var(--text-muted)] border-[var(--border-subtle)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] hover:border-[var(--border-strong)]'
      }`}
      title={isSaved ? "Quitar de guardadas" : "Guardar oferta"}
      aria-label={isSaved ? "Quitar de guardadas" : "Guardar oferta"}
    >
      <svg className="w-[18px] h-[18px]" fill={isSaved ? "currentColor" : "none"} stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.75" d="M11.049 2.927c.3-.9 1.603-.9 1.902 0l1.519 4.674a1 1 0 00.95.69h4.907c.961 0 1.36 1.252.583 1.812l-3.976 2.888a1 1 0 00-.363 1.118l1.518 4.674c.3.9-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 00-1.176 0l-3.976 2.888c-.783.57-1.838-.218-1.538-1.118l1.518-4.674a1 1 0 00-.363-1.118l-3.976-2.888c-.777-.56-.378-1.812.583-1.812h4.907a1 1 0 00.95-.69l1.519-4.674z" />
      </svg>
    </button>
  );
}
