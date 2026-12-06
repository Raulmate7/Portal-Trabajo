"use client";
import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';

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
}

interface SaveJobButtonProps {
  job: Job;
  variant?: 'card' | 'detail';
}

// Caché compartida en memoria para evitar N peticiones duplicadas cuando hay múltiples JobCards
let cachedAuthStatePromise: Promise<{ authenticated: boolean; savedIds: Set<string> }> | null = null;
let cachedSavedIds: Set<string> | null = null;
let cachedAuthenticated: boolean | null = null;

function resetAuthSavedCache() {
  cachedAuthStatePromise = null;
  cachedSavedIds = null;
  cachedAuthenticated = null;
}

async function fetchAuthSavedState(): Promise<{ authenticated: boolean; savedIds: Set<string> }> {
  if (cachedAuthenticated !== null && cachedSavedIds !== null) {
    return { authenticated: cachedAuthenticated, savedIds: cachedSavedIds };
  }
  if (!cachedAuthStatePromise) {
    cachedAuthStatePromise = (async () => {
      try {
        const res = await fetch('/api/auth/saved-jobs', { cache: 'no-store' });
        if (res.status === 401) {
          cachedAuthenticated = false;
          cachedSavedIds = new Set();
          return { authenticated: false, savedIds: cachedSavedIds };
        }
        const data = await res.json();
        if (data?.success && Array.isArray(data.savedJobs)) {
          cachedAuthenticated = true;
          cachedSavedIds = new Set(data.savedJobs.map((j: any) => String(j.job_id)));
          return { authenticated: true, savedIds: cachedSavedIds };
        }
      } catch {}
      cachedAuthenticated = false;
      cachedSavedIds = new Set();
      return { authenticated: false, savedIds: cachedSavedIds };
    })();
  }
  return cachedAuthStatePromise;
}

export default function SaveJobButton({ job, variant = 'card' }: SaveJobButtonProps) {
  const router = useRouter();
  const [isSaved, setIsSaved] = useState(false);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [showSavedToast, setShowSavedToast] = useState(false);
  const [showAuthBanner, setShowAuthBanner] = useState(false);
  const [mounted, setMounted] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setMounted(true);
    let active = true;

    const sync = async () => {
      const state = await fetchAuthSavedState();
      if (!active) return;
      setIsAuthenticated(state.authenticated);
      if (state.authenticated && job.id) {
        setIsSaved(state.savedIds.has(String(job.id)));
      } else {
        setIsSaved(false);
      }
    };
    sync();

    const handleAuthChange = () => {
      resetAuthSavedCache();
      sync();
    };
    const handleSavedChange = () => {
      if (!job.id) return;
      if (cachedAuthenticated && cachedSavedIds) {
        setIsSaved(cachedSavedIds.has(String(job.id)));
      } else {
        setIsSaved(false);
      }
    };

    window.addEventListener('auth_state_changed', handleAuthChange);
    window.addEventListener('saved_jobs_changed', handleSavedChange);
    return () => {
      active = false;
      if (timerRef.current) clearTimeout(timerRef.current);
      window.removeEventListener('auth_state_changed', handleAuthChange);
      window.removeEventListener('saved_jobs_changed', handleSavedChange);
    };
  }, [job.id]);

  const showTimedAuthBanner = () => {
    setShowSavedToast(false);
    setShowAuthBanner(true);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setShowAuthBanner(false), 5000);
  };

  const toggleSave = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    if (!job.id) return;

    let authed = isAuthenticated;
    if (cachedAuthenticated === null) {
      const state = await fetchAuthSavedState();
      authed = state.authenticated;
      setIsAuthenticated(authed);
    }

    if (!authed) {
      showTimedAuthBanner();
      return;
    }

    const idStr = String(job.id);
    const nextSaved = !isSaved;
    setIsSaved(nextSaved);
    if (cachedSavedIds) {
      if (nextSaved) cachedSavedIds.add(idStr);
      else cachedSavedIds.delete(idStr);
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
        resetAuthSavedCache();
        setIsAuthenticated(false);
        setIsSaved(false);
        showTimedAuthBanner();
        return;
      }

      if (nextSaved) {
        setShowAuthBanner(false);
        setShowSavedToast(true);
        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => setShowSavedToast(false), 3000);
      }
      window.dispatchEvent(new Event('saved_jobs_changed'));
    } catch {
      // Revert optimistic update on network error
      setIsSaved(!nextSaved);
      if (cachedSavedIds) {
        if (!nextSaved) cachedSavedIds.add(idStr);
        else cachedSavedIds.delete(idStr);
      }
    }
  };

  const renderToast = () => {
    if (showAuthBanner) {
      const nextUrl =
        typeof window !== 'undefined'
          ? `/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`
          : '/login';
      return (
        <div
          role="alert"
          aria-live="assertive"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
          className="fixed bottom-4 right-4 left-4 sm:left-auto sm:max-w-md z-[90] bg-[var(--bg-inverse)] text-[var(--p-inv-ink)] border border-[var(--border-strong)] px-4 py-3.5 rounded-[var(--r-lg)] shadow-[var(--shadow-overlay)] flex items-center justify-between gap-3"
        >
          <div className="flex items-start gap-3 min-w-0">
            <svg className="w-5 h-5 text-[var(--status-amber)] shrink-0 mt-0.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
            </svg>
            <div className="flex flex-col min-w-0">
              <span className="font-medium text-[14px]">Necesario iniciar sesión</span>
              <span className="text-[var(--p-inv-muted)] text-[13px]">
                Inicia sesión para guardar ofertas en favoritos.
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setShowAuthBanner(false);
                router.push(nextUrl);
              }}
              className="px-3 py-1.5 rounded-[var(--r-md)] bg-[var(--accent-primary)] text-white text-[13px] font-medium hover:opacity-90 transition-opacity cursor-pointer"
            >
              Iniciar sesión
            </button>
            <button
              type="button"
              onClick={() => setShowAuthBanner(false)}
              aria-label="Cerrar aviso"
              className="p-1 text-[var(--p-inv-muted)] hover:text-[var(--p-inv-ink)] cursor-pointer"
            >
              ✕
            </button>
          </div>
        </div>
      );
    }

    if (!showSavedToast) return null;
    return (
      <div
        role="status"
        aria-live="polite"
        className="fixed bottom-4 right-4 z-[90] bg-[var(--bg-inverse)] text-[var(--p-inv-ink)] border border-[var(--border-strong)] px-4 py-3 rounded-[var(--r-lg)] shadow-[var(--shadow-overlay)] flex items-center gap-3"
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
