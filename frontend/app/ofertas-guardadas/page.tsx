'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Breadcrumbs from '@/components/Breadcrumbs';
import Link from 'next/link';
import AdBanner from '@/components/AdBanner';
import { getJobSlug } from '@/lib/slug';
import { getSharedAuthState, mutateCachedSavedJobId, resetSharedAuthState } from '@/lib/clientAuthState';
import { readLocalSavedJobs, removeLocalSavedJob, syncLocalCandidateActionsToCloud } from '@/lib/savedJobsStorage';
import { buildAuthHref } from '@/lib/urlSafety';

interface SavedJobRow {
  job_id: string | number;
  title: string | null;
  title_es?: string | null;
  company: string | null;
  location: string | null;
  salary?: string | null;
  isExpired?: boolean;
  daysRemaining?: number | null;
}

export default function OfertasGuardadasPage() {
  const [savedJobs, setSavedJobs] = useState<SavedJobRow[]>([]);
  const [isLoaded, setIsLoaded] = useState(false);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const loadSavedJobs = useCallback(async () => {
    setErrorMsg('');
    const localItems = readLocalSavedJobs();

    try {
      const authState = await getSharedAuthState();
      if (!authState.authenticated) {
        setIsAuthenticated(false);
        const ids = localItems.map((j) => j.id);
        let mapped: SavedJobRow[] = localItems.map((j) => ({
          job_id: j.id,
          title: j.title || 'Oferta IT guardada',
          company: j.company || 'Empresa IT',
          location: j.location || 'España',
          salary: j.salary || null,
          isExpired: false,
        }));
        if (ids.length > 0) {
          try {
            const metaRes = await fetch(`/api/jobs?ids=${encodeURIComponent(ids.join(','))}`, {
              cache: 'no-store',
            });
            if (metaRes.ok) {
              const metaList = await metaRes.json();
              if (Array.isArray(metaList) && metaList.length > 0) {
                const byId = new Map<string, any>();
                for (const r of metaList) {
                  byId.set(String(r.id), r);
                }
                mapped = localItems.map((item) => {
                  const row = byId.get(item.id);
                  if (!row) {
                    return {
                      job_id: item.id,
                      title: item.title || 'Oferta IT guardada',
                      company: item.company || 'Empresa IT',
                      location: item.location || 'España',
                      salary: item.salary || null,
                      isExpired: false,
                    };
                  }
                  return {
                    job_id: row.id,
                    title: row.title,
                    title_es: row.title_es,
                    company: row.company,
                    location: row.location,
                    salary: row.salary,
                    isExpired: !row.is_active,
                  };
                });
              }
            }
          } catch {}
        }
        setSavedJobs(mapped);
        return;
      }

      setIsAuthenticated(true);
      await syncLocalCandidateActionsToCloud();

      const res = await fetch('/api/auth/saved-jobs', { cache: 'no-store' });
      if (res.status === 401) {
        resetSharedAuthState();
        setIsAuthenticated(false);
        return;
      }
      if (!res.ok) {
        throw new Error('cloud_load_failed');
      }
      const data = await res.json();
      if (data?.success && Array.isArray(data.savedJobs)) {
        const validRows = data.savedJobs.filter((j: SavedJobRow) => j.title);
        setSavedJobs(validRows);
        try {
          const { writeLocalSavedJobs } = await import('@/lib/savedJobsStorage');
          writeLocalSavedJobs(
            validRows.map((r: SavedJobRow) => ({
              id: String(r.job_id),
              title: r.title_es || r.title || 'Oferta IT',
              company: r.company || 'Empresa IT',
              location: r.location || 'España',
              salary: r.salary || '',
            }))
          );
        } catch {}
      } else {
        throw new Error('invalid_payload');
      }
    } catch {
      setErrorMsg('No pudimos cargar tus ofertas guardadas desde el servidor. Revisa tu conexión e inténtalo de nuevo.');
      setSavedJobs(
        localItems.map((j) => ({
          job_id: j.id,
          title: j.title || 'Oferta IT guardada',
          company: j.company || 'Empresa IT',
          location: j.location || 'España',
          salary: j.salary || null,
          isExpired: false,
        }))
      );
    } finally {
      setIsLoaded(true);
    }
  }, []);

  useEffect(() => {
    loadSavedJobs();
    const handleAuthRefresh = () => {
      resetSharedAuthState();
      loadSavedJobs();
    };
    window.addEventListener('saved_jobs_changed', loadSavedJobs);
    window.addEventListener('auth_state_changed', handleAuthRefresh);
    window.addEventListener('storage', loadSavedJobs);
    return () => {
      window.removeEventListener('saved_jobs_changed', loadSavedJobs);
      window.removeEventListener('auth_state_changed', handleAuthRefresh);
      window.removeEventListener('storage', loadSavedJobs);
    };
  }, [loadSavedJobs]);

  const handleRemove = async (jobId: string | number) => {
    const idStr = String(jobId);
    const previousList = savedJobs;
    setErrorMsg('');
    setSavedJobs((prev) => prev.filter((j) => String(j.job_id) !== idStr));

    if (!isAuthenticated) {
      removeLocalSavedJob(idStr);
      return;
    }

    try {
      const res = await fetch(`/api/auth/saved-jobs?jobId=${encodeURIComponent(idStr)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        throw new Error('delete_failed');
      }
      mutateCachedSavedJobId(idStr, false);
      removeLocalSavedJob(idStr);
    } catch {
      // Revertir estado optimista si falla DELETE en nube (CAND-008)
      setSavedJobs(previousList);
      setErrorMsg('No se pudo quitar la oferta en este momento. Inténtalo de nuevo.');
    }
  };

  const breadcrumbItems = [
    { label: 'Inicio', href: '/' },
    { label: 'Ofertas Guardadas' },
  ];

  const loginSyncHref = buildAuthHref('/login', { next: '/ofertas-guardadas' });

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] py-8">
      <div className="container mx-auto px-4 max-w-5xl">
        <Breadcrumbs items={breadcrumbItems} />

        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8">
          <div>
            <h1 className="text-3xl font-medium tracking-tight text-[var(--text-primary)]">
              Mis Ofertas Guardadas
            </h1>
            <p className="text-[var(--text-secondary)] text-[14px] mt-1">
              {isAuthenticated
                ? 'Vacantes de empleo IT sincronizadas con tu cuenta. Las ofertas expiradas se conservan 40 días extra antes de eliminarse.'
                : 'Vacantes guardadas al instante en este navegador. Puedes sincronizarlas en la nube cuando quieras.'}
            </p>
          </div>
        </div>

        {errorMsg && (
          <div role="alert" className="mb-6 p-4 rounded-[var(--r-md)] bg-[var(--status-danger-tint)] border border-[var(--border-subtle)] text-[var(--status-danger)] text-[14px] flex flex-wrap items-center justify-between gap-3">
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={loadSavedJobs}
              className="btn-secondary min-h-[44px] px-4 text-[13px] cursor-pointer"
            >
              Reintentar
            </button>
          </div>
        )}

        {isLoaded && !isAuthenticated && (
          <div className="mb-6 ledger-card p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-[var(--accent-tint)] border border-[var(--border-accent)]">
            <div className="space-y-1">
              <h2 className="text-[16px] font-medium text-[var(--text-primary)] m-0">
                Sincroniza tus favoritas entre dispositivos
              </h2>
              <p className="text-[13px] text-[var(--text-secondary)] m-0">
                Guárdalas en tu cuenta gratuita para no perderlas al cambiar de navegador y conservar acceso 40 días extra si caducan.
              </p>
            </div>
            <Link
              href={loginSyncHref}
              className="btn-primary inline-flex items-center justify-center min-h-[44px] px-5 text-[14px] shrink-0"
            >
              Sincronizar con mi cuenta
            </Link>
          </div>
        )}

        {!isLoaded ? (
          <div className="flex justify-center items-center py-20">
            <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-[var(--accent-primary)]"></div>
          </div>
        ) : savedJobs.length === 0 ? (
          <div className="ledger-card p-10 text-center max-w-xl mx-auto">
            <h2 className="text-lg font-medium mb-2 text-[var(--text-primary)]">No tienes ofertas guardadas</h2>
            <p className="text-[var(--text-secondary)] text-[14px] leading-relaxed mb-6">
              Navega por nuestro catálogo de empleo técnico, haz clic en la estrella de cualquier oferta de tu interés y aparecerá aquí automáticamente.
            </p>
            <Link
              href="/trabajos/informatica-tecnologia"
              className="btn-primary inline-flex items-center justify-center min-h-[44px] px-6 text-[14px]"
            >
              Explorar Ofertas IT
            </Link>
          </div>
        ) : (
          <div className="space-y-3">
            {savedJobs.map((job) => {
              const title = job.title_es || job.title || 'Oferta IT';
              const company = job.company || 'Empresa IT';
              const slug = getJobSlug({ id: job.job_id, title, company });
              return (
                <div
                  key={String(job.job_id)}
                  className="ledger-card p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/job/${slug}`}
                        className="font-medium text-base text-[var(--text-primary)] hover:text-[var(--accent-primary)] transition-colors"
                      >
                        {title}
                      </Link>
                      {job.isExpired && (
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-[var(--r-sm)] font-mono text-[13px] font-medium bg-[var(--status-amber-tint)] text-[var(--status-amber)] border border-[var(--border-featured)]">
                          {job.daysRemaining && job.daysRemaining > 0
                            ? `Expirada · se eliminará en ${job.daysRemaining}d`
                            : 'Expirada · se eliminará hoy'}
                        </span>
                      )}
                    </div>
                    <p className="text-[13px] text-[var(--text-secondary)]">
                      {company} · {job.location || 'Remoto'}
                      {job.salary ? ` · ${job.salary}` : ''}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <Link
                      href={`/job/${slug}`}
                      className="btn-primary min-h-[44px] inline-flex items-center justify-center px-4 text-[13px] font-medium"
                    >
                      Ver oferta
                    </Link>
                    <button
                      onClick={() => handleRemove(job.job_id)}
                      className="btn-secondary min-h-[44px] px-4 text-[13px] font-medium hover:text-[var(--status-danger)] cursor-pointer"
                      title="Quitar de guardadas"
                    >
                      Quitar
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="mt-10">
          <AdBanner variant="inline" />
        </div>
      </div>
    </main>
  );
}
