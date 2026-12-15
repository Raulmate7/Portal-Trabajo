'use client';
import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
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
} from '@/lib/savedJobsStorage';
import { buildAuthHref } from '@/lib/urlSafety';

interface Job {
  id?: string | number;
  title: string;
  company: string;
  location: string;
  url_source: string;
  description_snippet?: string | null;
  category?: string | null;
  created_at?: string;
  title_es?: string | null;
  salary?: string | null;
}

interface SaveJobButtonProps {
  job: Job;
  variant?: 'card' | 'detail';
}

export default function SaveJobButton({ job, variant = 'card' }: SaveJobButtonProps) {
  const router = useRouter();
  const [isSaved, setIsSaved] = useState(false);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [showSavedToast, setShowSavedToast] = useState(false);
  const [toastMode, setToastMode] = useState<'cloud' | 'local' | 'error'>('local');
  const [cookieBannerOpen, setCookieBannerOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setMounted(true);
    setCookieBannerOpen(document.documentElement.dataset.cookieBannerOpen === '1');
    let active = true;
    const jobIdStr = job.id ? String(job.id) : '';

    const computeSaved = async () => {
      if (!jobIdStr) return;
      const localHas = readLocalSavedJobs().some((j) => j.id === jobIdStr);
      if (active) setIsSaved(localHas);

      const state = await getSharedAuthState();
      if (!active) return;
      setIsAuthenticated(state.authenticated);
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
        setIsAuthenticated(state.authenticated);
        setIsSaved(state.authenticated ? state.savedJobIds.has(jobIdStr) || localHas : localHas);
      });
    };
    const handleBannerVis = (e: Event) => {
      const detail = (e as CustomEvent<{ visible?: boolean; open?: boolean }>).detail;
      setCookieBannerOpen(Boolean(detail?.visible ?? detail?.open));
    };

    window.addEventListener('auth_state_changed', handleAuthChange);
    window.addEventListener('saved_jobs_changed', handleSavedChange);
    window.addEventListener('storage', handleSavedChange);
    window.addEventListener('cookie_banner_visibility', handleBannerVis);
    return () => {
      active = false;
      if (timerRef.current) clearTimeout(timerRef.current);
      window.removeEventListener('auth_state_changed', handleAuthChange);
      window.removeEventListener('saved_jobs_changed', handleSavedChange);
      window.removeEventListener('storage', handleSavedChange);
      window.removeEventListener('cookie_banner_visibility', handleBannerVis);
    };
  }, [job.id]);

  const showToast = (mode: 'cloud' | 'local' | 'error', durationMs: number) => {
    setToastMode(mode);
    setShowSavedToast(true);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setShowSavedToast(false), durationMs);
  };

  const toggleSave = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    if (!job.id) return;
    const idStr = String(job.id);

    const state = await getSharedAuthState();
    const authed = state.authenticated;
    setIsAuthenticated(authed);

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
        showToast('local', 8500);
      } else {
        setShowSavedToast(false);
      }
      return;
    }

    const nextSaved = !isSaved;
    setIsSaved(nextSaved);
    mutateCachedSavedJobId(idStr, nextSaved);

    if (nextSaved) {
      const localList = readLocalSavedJobs();
      if (!localList.some((j) => j.id === idStr)) {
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

    try {
      const res = nextSaved
        ? await fetch('/api/auth/saved-jobs', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ jobIds: [idStr] }),
          })
        : await fetch(`/api/auth/saved-jobs?jobId=${encodeURIComponent(idStr)}`, {
            method: 'DELETE',
          });

      if (res.status === 401) {
        resetSharedAuthState();
        setIsAuthenticated(false);
        if (nextSaved) {
          setPendingAuthAction({ type: 'save_job', jobId: idStr, createdAt: Date.now() });
          showToast('local', 8500);
        }
        return;
      }

      if (!res.ok) {
        throw new Error('save_failed');
      }

      if (nextSaved) {
        showToast('cloud', 3500);
      } else {
        setShowSavedToast(false);
      }
      window.dispatchEvent(new Event('saved_jobs_changed'));
    } catch {
      // Revert optimistic update on network error
      setIsSaved(!nextSaved);
      mutateCachedSavedJobId(idStr, !nextSaved);
      showToast('error', 5000);
    }
  };

  const renderToast = () => {
    if (!showSavedToast || cookieBannerOpen) return null;

    if (toastMode === 'local') {
      const currentTarget =
        typeof window !== 'undefined' ? window.location.pathname + window.location.search : '/';
      const nextUrl = buildAuthHref('/login', { next: currentTarget });
      return (
        <div
          role="status"
          aria-live="polite"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
          style={{
            bottom: 'calc(1rem + var(--safe-bottom, 0px) + var(--bottom-sticky-offset, 0px))',
          }}
          className="fixed right-4 left-4 sm:left-auto sm:max-w-md z-[88] bg-[var(--bg-inverse)] text-[var(--p-inv-ink)] border border-[var(--border-strong)] px-4 py-3 rounded-[var(--r-lg)] shadow-[var(--shadow-overlay)] flex items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <svg className="w-5 h-5 text-[var(--status-emerald)] shrink-0 mt-0.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
            </svg>
            <div className="flex flex-col min-w-0">
              <span className="font-medium text-[14px]">Guardada en este navegador</span>
              <span className="text-[var(--p-inv-muted)] text-[13px]">
                Inicia sesión opcionalmente para sincronizarla en la nube.
              </span>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setShowSavedToast(false);
                router.push(nextUrl);
              }}
              className="min-h-[44px] px-3 rounded-[var(--r-md)] bg-[var(--accent-primary)] text-[var(--accent-ink)] text-[13px] font-medium hover:opacity-90 transition-opacity cursor-pointer"
            >
              Sincronizar
            </button>
            <button
              type="button"
              onClick={() => setShowSavedToast(false)}
              aria-label="Cerrar aviso"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center text-[var(--p-inv-muted)] hover:text-[var(--p-inv-ink)] cursor-pointer rounded-[var(--r-md)]"
            >
              ✕
            </button>
          </div>
        </div>
      );
    }

    if (toastMode === 'error') {
      return (
        <div
          role="alert"
          style={{
            bottom: 'calc(1rem + var(--safe-bottom, 0px) + var(--bottom-sticky-offset, 0px))',
          }}
          className="fixed right-4 z-[88] bg-[var(--bg-inverse)] text-[var(--p-inv-ink)] border border-[var(--status-danger)] px-4 py-3 rounded-[var(--r-lg)] shadow-[var(--shadow-overlay)] flex items-center gap-3"
        >
          <span className="text-[13px] font-medium">No se pudo sincronizar con tu cuenta. Inténtalo de nuevo.</span>
        </div>
      );
    }

    return (
      <div
        role="status"
        aria-live="polite"
        style={{
          bottom: 'calc(1rem + var(--safe-bottom, 0px) + var(--bottom-sticky-offset, 0px))',
        }}
        className="fixed right-4 z-[88] bg-[var(--bg-inverse)] text-[var(--p-inv-ink)] border border-[var(--border-strong)] px-4 py-3 rounded-[var(--r-lg)] shadow-[var(--shadow-overlay)] flex items-center gap-3"
      >
        <svg className="w-5 h-5 text-[var(--status-emerald)] shrink-0" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
        </svg>
        <div className="flex flex-col">
          <span className="font-medium text-[14px]">Oferta guardada</span>
          <span className="text-[var(--p-inv-muted)] text-[13px]">Sincronizada con tu cuenta</span>
        </div>
      </div>
    );
  };

  if (variant === 'detail') {
    return (
      <>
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
        {mounted && typeof document !== 'undefined' && createPortal(renderToast(), document.body)}
      </>
    );
  }

  return (
    <>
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
      {mounted && typeof document !== 'undefined' && createPortal(renderToast(), document.body)}
    </>
  );
}
