'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { getJobSlug } from '@/lib/slug';
import { readLocalSavedJobs } from '@/lib/savedJobsStorage';
import { getSharedAuthState } from '@/lib/clientAuthState';
import { formatSalaryEur } from '@/lib/salary';

interface ViewedJob {
  id: string | number;
  title: string;
  company: string;
  location: string;
  salary?: string | null;
}

export function RecentlyViewedTracker({ job }: { job: ViewedJob }) {
  useEffect(() => {
    if (!job || !job.id) return;

    try {
      const storageKey = 'recently-viewed-jobs';
      const raw = localStorage.getItem(storageKey);
      const parsed = raw ? JSON.parse(raw) : [];
      let list: ViewedJob[] = Array.isArray(parsed) ? parsed : [];

      const currentId = String(job.id);
      if (list[0] && String(list[0].id) === currentId && list[0].title === job.title) {
        return;
      }
      list = list.filter((j) => j && j.id !== undefined && String(j.id) !== currentId);

      list.unshift({
        id: job.id,
        title: job.title,
        company: job.company,
        location: job.location,
        salary: job.salary,
      });

      if (list.length > 10) {
        list = list.slice(0, 10);
      }

      localStorage.setItem(storageKey, JSON.stringify(list));
      window.dispatchEvent(new Event('recently_viewed_updated'));
    } catch (error) {
      console.error('Error tracking recently viewed job:', error);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job.id, job.title, job.company, job.location, job.salary]);

  return null; // Componente invisible
}

export function RecentlyViewedList({ lang = 'es' }: { lang?: string }) {
  const [list, setList] = useState<ViewedJob[]>([]);
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set());
  const isEnglish = lang === 'en';

  useEffect(() => {
    let active = true;
    const readList = () => {
      try {
        const raw = localStorage.getItem('recently-viewed-jobs');
        if (!raw) {
          setList([]);
          return;
        }
        const parsed = JSON.parse(raw);
        setList(Array.isArray(parsed) ? parsed.filter((j) => j && j.id && j.title) : []);
      } catch {
        setList([]);
      }
    };
    const readSaved = () => {
      const merged = new Set(readLocalSavedJobs().map((j) => String(j.id)));
      setSavedIds(merged);
      getSharedAuthState()
        .then((auth) => {
          if (!active || !auth.authenticated) return;
          const next = new Set(merged);
          for (const id of auth.savedJobIds) next.add(String(id));
          setSavedIds(next);
        })
        .catch(() => {});
    };
    const handleStorage = () => {
      readList();
      readSaved();
    };
    readList();
    readSaved();
    window.addEventListener('recently_viewed_updated', readList);
    window.addEventListener('saved_jobs_changed', readSaved);
    window.addEventListener('auth_state_changed', readSaved);
    window.addEventListener('storage', handleStorage);
    return () => {
      active = false;
      window.removeEventListener('recently_viewed_updated', readList);
      window.removeEventListener('saved_jobs_changed', readSaved);
      window.removeEventListener('auth_state_changed', readSaved);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  if (list.length === 0) {
    return null; // Ocultar si no hay historial
  }

  const handleClear = () => {
    try {
      localStorage.removeItem('recently-viewed-jobs');
      setList([]);
      window.dispatchEvent(new Event('recently_viewed_updated'));
    } catch {}
  };

  const queryParam = isEnglish ? '?lang=en' : '';

  return (
    <div className="ledger-card p-5">
      <div className="flex items-center justify-between gap-2 mb-3">
        <h3 className="font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)] m-0">
          {isEnglish ? 'Recently Viewed' : 'Vistos recientemente'}
        </h3>
        <button
          type="button"
          onClick={handleClear}
          className="min-h-[44px] px-2 text-[12px] font-mono text-[var(--text-muted)] hover:text-[var(--status-danger)] cursor-pointer"
          aria-label={isEnglish ? 'Clear recently viewed history' : 'Limpiar historial reciente'}
        >
          {isEnglish ? 'Clear' : 'Limpiar'}
        </button>
      </div>

      <div className="space-y-3">
        {list.map((job) => {
          const jobSlug = getJobSlug({ ...job, id: job.id });
          const detailUrl = `/job/${jobSlug}${queryParam}`;
          const isSaved = savedIds.has(String(job.id));
          const salInfo = formatSalaryEur({ salary: job.salary || undefined });

          return (
            <div key={job.id} className="group border-b border-[var(--border-subtle)] pb-2.5 last:border-b-0 last:pb-0">
              <Link href={detailUrl} className="min-h-[44px] flex flex-col justify-center">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-[14px] font-medium text-[var(--text-primary)] group-hover:text-[var(--accent-primary)] transition-colors line-clamp-1">
                    {job.title}
                  </h4>
                  {isSaved && (
                    <span
                      title={isEnglish ? 'Saved job' : 'Oferta guardada'}
                      className="text-[13px] text-[var(--status-amber)] shrink-0"
                      aria-label={isEnglish ? 'Saved job' : 'Ya guardada'}
                    >
                      ★
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-x-2 text-[13px] text-[var(--text-secondary)] mt-0.5">
                  <span className="truncate">{job.company}</span>
                  <span className="text-[var(--text-muted)]">·</span>
                  <span className="truncate">{job.location}</span>
                  {salInfo.isKnown && (
                    <>
                      <span className="text-[var(--text-muted)]">·</span>
                      <span className="font-mono text-[12px] text-[var(--status-emerald)]">{salInfo.text}</span>
                    </>
                  )}
                </div>
              </Link>
            </div>
          );
        })}
      </div>
    </div>
  );
}
