'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import Breadcrumbs from '@/components/Breadcrumbs';
import Link from 'next/link';
import AdBanner from '@/components/AdBanner';
import CompareJobButton from '@/components/CompareJobButton';
import { getJobSlug } from '@/lib/slug';
import { getSharedAuthState, mutateCachedSavedJobId, resetSharedAuthState } from '@/lib/clientAuthState';
import { getSharedSavedJobs, invalidateSharedSavedJobs } from '@/lib/clientSavedJobs';
import { fetchJson } from '@/lib/fetchJson';
import {
  ApplicationStatus,
  cleanSimilarRoleKeywords,
  readLocalSavedJobs,
  removeLocalSavedJob,
  syncLocalCandidateActionsToCloud,
  updateLocalSavedJobMeta,
  writeLocalSavedJobs,
} from '@/lib/savedJobsStorage';
import { extractAnnualSalaryEur } from '@/lib/salary';
import { buildAuthHref } from '@/lib/urlSafety';

interface SavedJobRow {
  job_id: string | number;
  title: string | null;
  title_es?: string | null;
  company: string | null;
  location: string | null;
  salary?: string | null;
  salary_min?: number | null;
  salary_max?: number | null;
  salary_currency?: string | null;
  work_mode?: string | null;
  applicationStatus?: ApplicationStatus;
  personalNote?: string;
  isExpired?: boolean;
  daysRemaining?: number | null;
}

const STATUS_LABELS: Record<ApplicationStatus, string> = {
  saved: 'Guardada',
  applied: 'Aplicada',
  interview: 'Entrevista',
  offer: 'Oferta',
  rejected: 'Descartada',
};

export default function OfertasGuardadasPage() {
  const [savedJobs, setSavedJobs] = useState<SavedJobRow[]>([]);
  const [isLoaded, setIsLoaded] = useState(false);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // Filtros rápidos y búsqueda (M02-025)
  const [searchFilter, setSearchFilter] = useState('');
  const [hideExpired, setHideExpired] = useState(false);
  const [onlyWithSalary, setOnlyWithSalary] = useState(false);
  const [onlyRemote, setOnlyRemote] = useState(false);
  const [sortBy, setSortBy] = useState<'recent' | 'salary'>('recent');

  // Estado de notas expandidas y guardado (M02-026)
  const [openNoteIds, setOpenNoteIds] = useState<Record<string, boolean>>({});
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [savingMetaId, setSavingMetaId] = useState<string | null>(null);
  const [isEnglish, setIsEnglish] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const en = new URLSearchParams(window.location.search).get('lang') === 'en';
    setIsEnglish(en);
    if (en) {
      document.title = 'Saved Jobs | Portal Trabajo IT';
    }
  }, []);

  const loadSavedJobs = useCallback(async (forceRefresh = false) => {
    setErrorMsg('');
    const localItems = readLocalSavedJobs();

    try {
      const authState = await getSharedAuthState(forceRefresh);
      if (authState.transientError && !authState.authenticated) {
        setErrorMsg(
          authState.error ||
            'No pudimos comprobar tu sesión en el servidor. Inténtalo de nuevo en unos segundos.'
        );
        return;
      }
      if (!authState.authenticated) {
        setIsAuthenticated(false);
        const ids = localItems.map((j) => j.id);
        let mapped: SavedJobRow[] = localItems.map((j) => ({
          job_id: j.id,
          title: j.title || 'Oferta IT guardada',
          company: j.company || 'Empresa IT',
          location: j.location || 'España',
          salary: j.salary || null,
          applicationStatus: j.applicationStatus || 'saved',
          personalNote: j.personalNote || '',
          isExpired: false,
        }));
        if (ids.length > 0) {
          const metaRes = await fetchJson<any[]>(`/api/jobs?ids=${encodeURIComponent(ids.join(','))}`, {
            cache: 'no-store',
          });
          if (metaRes.ok && Array.isArray(metaRes.data) && metaRes.data.length > 0) {
            const byId = new Map<string, any>();
            for (const r of metaRes.data) {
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
                  applicationStatus: item.applicationStatus || 'saved',
                  personalNote: item.personalNote || '',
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
                salary_min: row.salary_min,
                salary_max: row.salary_max,
                salary_currency: row.salary_currency,
                work_mode: row.work_mode,
                applicationStatus: item.applicationStatus || 'saved',
                personalNote: item.personalNote || '',
                isExpired: !row.is_active,
              };
            });
          }
        }
        setSavedJobs(mapped);
        return;
      }

      setIsAuthenticated(true);
      await syncLocalCandidateActionsToCloud(authState.savedJobIds);

      const res = await getSharedSavedJobs(forceRefresh);
      if (res.status === 401) {
        resetSharedAuthState();
        setIsAuthenticated(false);
        return;
      }
      if (!res.ok) {
        setErrorMsg(
          res.error ||
            'No pudimos cargar tus ofertas guardadas desde el servidor. Revisa tu conexión e inténtalo de nuevo.'
        );
        return;
      }
      const data = res.data;
      if (data?.success && Array.isArray(data.savedJobs)) {
        const validRows: SavedJobRow[] = data.savedJobs
          .filter((j: SavedJobRow) => j.title)
          .map((j: any) => ({
            ...j,
            applicationStatus: j.applicationStatus || j.application_status || 'saved',
            personalNote: j.personalNote ?? j.personal_note ?? '',
          }));
        setSavedJobs(validRows);
        const existingLocalById = new Map(readLocalSavedJobs().map((item) => [item.id, item]));
        writeLocalSavedJobs(
          validRows.map((r: SavedJobRow) => {
            const prev = existingLocalById.get(String(r.job_id));
            return {
              id: String(r.job_id),
              title: r.title_es || r.title || prev?.title || 'Oferta IT',
              company: r.company || prev?.company || 'Empresa IT',
              location: r.location || prev?.location || 'España',
              salary: r.salary || prev?.salary || '',
              category: prev?.category ?? null,
              slug: prev?.slug,
              savedAt: prev?.savedAt,
              applicationStatus: r.applicationStatus || 'saved',
              personalNote: r.personalNote || '',
            };
          }),
          { silent: true }
        );
      } else {
        setErrorMsg('Respuesta inesperada al cargar tus ofertas guardadas.');
      }
    } catch {
      setErrorMsg('No pudimos cargar tus ofertas guardadas desde el servidor. Revisa tu conexión e inténtalo de nuevo.');
    } finally {
      setIsLoaded(true);
    }
  }, []);

  useEffect(() => {
    loadSavedJobs(false);
    const onSavedChanged = () => loadSavedJobs(true);
    const handleAuthRefresh = () => {
      resetSharedAuthState({ broadcast: false });
      loadSavedJobs(true);
    };
    window.addEventListener('saved_jobs_changed', onSavedChanged);
    window.addEventListener('auth_state_changed', handleAuthRefresh);
    window.addEventListener('storage', onSavedChanged);
    return () => {
      window.removeEventListener('saved_jobs_changed', onSavedChanged);
      window.removeEventListener('auth_state_changed', handleAuthRefresh);
      window.removeEventListener('storage', onSavedChanged);
    };
  }, [loadSavedJobs]);

  const handleRemove = async (jobId: string | number) => {
    const idStr = String(jobId);
    const previousList = savedJobs;
    const prevLocalSnapshot = readLocalSavedJobs();
    setErrorMsg('');
    setSavedJobs((prev) => prev.filter((j) => String(j.job_id) !== idStr));

    if (!isAuthenticated) {
      removeLocalSavedJob(idStr);
      return;
    }

    const res = await fetchJson(`/api/auth/saved-jobs?jobId=${encodeURIComponent(idStr)}`, {
      method: 'DELETE',
    });
    if (!res.ok) {
      setSavedJobs(previousList);
      writeLocalSavedJobs(prevLocalSnapshot);
      setErrorMsg(res.error || 'No se pudo quitar la oferta en este momento. Inténtalo de nuevo.');
      return;
    }
    invalidateSharedSavedJobs();
    mutateCachedSavedJobId(idStr, false);
    removeLocalSavedJob(idStr);
  };

  const handleUpdateJobMeta = async (
    jobId: string | number,
    meta: { applicationStatus?: ApplicationStatus; personalNote?: string }
  ) => {
    const idStr = String(jobId);
    const previousList = savedJobs;
    const prevLocalSnapshot = readLocalSavedJobs();
    setSavingMetaId(idStr);
    setErrorMsg('');
    setSavedJobs((prev) =>
      prev.map((j) =>
        String(j.job_id) === idStr
          ? {
              ...j,
              ...(meta.applicationStatus !== undefined ? { applicationStatus: meta.applicationStatus } : {}),
              ...(meta.personalNote !== undefined ? { personalNote: meta.personalNote } : {}),
            }
          : j
      )
    );
    updateLocalSavedJobMeta(idStr, meta, { silent: true });

    if (isAuthenticated) {
      const res = await fetchJson('/api/auth/saved-jobs', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jobId: idStr, ...meta }),
      });
      if (!res.ok) {
        setSavedJobs(previousList);
        writeLocalSavedJobs(prevLocalSnapshot);
        setErrorMsg(res.error || 'No se pudo guardar el cambio en el servidor. Inténtalo de nuevo.');
      } else {
        invalidateSharedSavedJobs();
      }
    }
    setSavingMetaId(null);
  };

  const filteredJobs = useMemo(() => {
    const q = searchFilter.trim().toLowerCase();
    const list = savedJobs.filter((j) => {
      if (hideExpired && j.isExpired) return false;
      if (onlyWithSalary && !extractAnnualSalaryEur(j)) return false;
      if (onlyRemote) {
        const loc = `${j.work_mode || ''} ${j.location || ''} ${j.title || ''}`.toLowerCase();
        if (!/remoto|remote|teletrabajo/.test(loc)) return false;
      }
      if (q) {
        const haystack = `${j.title_es || ''} ${j.title || ''} ${j.company || ''} ${j.location || ''}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
    if (sortBy === 'salary') {
      return [...list].sort((a, b) => (extractAnnualSalaryEur(b) || 0) - (extractAnnualSalaryEur(a) || 0));
    }
    return list;
  }, [savedJobs, searchFilter, hideExpired, onlyWithSalary, onlyRemote, sortBy]);

  const breadcrumbItems = [
    { label: isEnglish ? 'Home' : 'Inicio', href: isEnglish ? '/?lang=en' : '/' },
    { label: isEnglish ? 'Saved Jobs' : 'Ofertas Guardadas' },
  ];

  const loginSyncHref = buildAuthHref('/login', {
    lang: isEnglish ? 'en' : 'es',
    next: isEnglish ? '/ofertas-guardadas?lang=en' : '/ofertas-guardadas',
  });

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] py-8">
      <div className="container mx-auto px-4 max-w-5xl">
        <Breadcrumbs items={breadcrumbItems} />

        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8">
          <div>
            <h1 className="text-3xl font-medium tracking-tight text-[var(--text-primary)]">
              {isEnglish ? 'My Saved Jobs' : 'Mis Ofertas Guardadas'}
            </h1>
            <p className="text-[var(--text-secondary)] text-[14px] mt-1">
              {isAuthenticated
                ? isEnglish
                  ? 'IT vacancies synced with your account. Track your application pipeline and private notes.'
                  : 'Vacantes de empleo IT sincronizadas con tu cuenta. Organiza tu pipeline de candidaturas y notas privadas.'
                : isEnglish
                  ? 'Jobs saved locally in this browser. Sign in anytime to sync across devices.'
                  : 'Vacantes guardadas al instante en este navegador. Puedes sincronizarlas en la nube cuando quieras.'}
            </p>
          </div>
        </div>

        {errorMsg && (
          <div role="alert" className="mb-6 p-4 rounded-[var(--r-md)] bg-[var(--status-danger-tint)] border border-[var(--border-subtle)] text-[var(--status-danger)] text-[14px] flex flex-wrap items-center justify-between gap-3">
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => loadSavedJobs(true)}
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
              rel="nofollow"
              className="btn-primary inline-flex items-center justify-center min-h-[44px] px-5 text-[14px] shrink-0"
            >
              Sincronizar con mi cuenta
            </Link>
          </div>
        )}

        {isLoaded && savedJobs.length >= 3 && (
          <div className="ledger-card p-4 mb-5 space-y-3">
            <div className="flex flex-col sm:flex-row gap-3">
              <input
                type="search"
                value={searchFilter}
                onChange={(e) => setSearchFilter(e.target.value)}
                placeholder="Filtrar por puesto, empresa o ciudad..."
                aria-label="Filtrar ofertas guardadas"
                className="flex-1 min-h-[44px] px-3.5 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
              />
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as 'recent' | 'salary')}
                aria-label="Ordenar ofertas guardadas"
                className="min-h-[44px] px-3 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[14px] text-[var(--text-primary)]"
              >
                <option value="recent">Más recientes</option>
                <option value="salary">Mayor salario</option>
              </select>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                aria-pressed={hideExpired}
                onClick={() => setHideExpired((v) => !v)}
                className={`min-h-[44px] px-3 rounded-[var(--r-sm)] text-[13px] border cursor-pointer ${
                  hideExpired
                    ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                    : 'bg-[var(--bg-canvas)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
                }`}
              >
                {isEnglish ? 'Hide expired' : 'Ocultar expiradas'}
              </button>
              <button
                type="button"
                aria-pressed={onlyWithSalary}
                onClick={() => setOnlyWithSalary((v) => !v)}
                className={`min-h-[44px] px-3 rounded-[var(--r-sm)] text-[13px] border cursor-pointer ${
                  onlyWithSalary
                    ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                    : 'bg-[var(--bg-canvas)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
                }`}
              >
                {isEnglish ? 'With salary' : 'Con salario'}
              </button>
              <button
                type="button"
                aria-pressed={onlyRemote}
                onClick={() => setOnlyRemote((v) => !v)}
                className={`min-h-[44px] px-3 rounded-[var(--r-sm)] text-[13px] border cursor-pointer ${
                  onlyRemote
                    ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                    : 'bg-[var(--bg-canvas)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
                }`}
              >
                {isEnglish ? 'Remote only' : 'Solo remoto'}
              </button>
            </div>
          </div>
        )}

        {!isLoaded ? (
          <div className="flex justify-center items-center py-20">
            <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-[var(--accent-primary)]"></div>
          </div>
        ) : errorMsg && savedJobs.length === 0 ? null : savedJobs.length === 0 ? (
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
        ) : filteredJobs.length === 0 ? (
          <div className="ledger-card p-8 text-center space-y-3">
            <p className="text-[14px] text-[var(--text-secondary)] m-0">
              Ninguna oferta guardada coincide con los filtros actuales.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchFilter('');
                setHideExpired(false);
                setOnlyWithSalary(false);
                setOnlyRemote(false);
              }}
              className="btn-secondary min-h-[44px] px-4 text-[13px] cursor-pointer"
            >
              Limpiar filtros
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {filteredJobs.map((job) => {
              const idStr = String(job.job_id);
              const title = job.title_es || job.title || 'Oferta IT';
              const company = job.company || 'Empresa IT';
              const slug = getJobSlug({ id: job.job_id, title, company });
              const currentStatus: ApplicationStatus = job.applicationStatus || 'saved';
              const isNoteOpen = Boolean(openNoteIds[idStr]);
              const draftVal = noteDrafts[idStr] ?? job.personalNote ?? '';

              return (
                <div
                  key={idStr}
                  className="ledger-card p-4 sm:p-5 space-y-3"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          href={`/job/${slug}${isEnglish ? '?lang=en' : ''}`}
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

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <CompareJobButton
                        job={{
                          id: job.job_id,
                          title,
                          company,
                          location: job.location || 'España',
                          url_source: `/job/${slug}`,
                          salary: job.salary || null,
                        }}
                      />
                      {job.isExpired ? (
                        <>
                          <Link
                            href={`/?q=${encodeURIComponent(cleanSimilarRoleKeywords(title))}${isEnglish ? '&lang=en' : ''}`}
                            className="btn-primary min-h-[44px] inline-flex items-center justify-center px-4 text-[13px] font-medium"
                          >
                            {isEnglish ? 'Find similar →' : 'Buscar similares →'}
                          </Link>
                          <Link
                            href={`/job/${slug}${isEnglish ? '?lang=en' : ''}`}
                            className="btn-secondary min-h-[44px] inline-flex items-center justify-center px-4 text-[13px] font-medium"
                          >
                            {isEnglish ? 'View details' : 'Ver detalle'}
                          </Link>
                        </>
                      ) : (
                        <Link
                          href={`/job/${slug}${isEnglish ? '?lang=en' : ''}`}
                          className="btn-primary min-h-[44px] inline-flex items-center justify-center px-4 text-[13px] font-medium"
                        >
                          {isEnglish ? 'View offer' : 'Ver oferta'}
                        </Link>
                      )}
                      <button
                        onClick={() => handleRemove(job.job_id)}
                        className="btn-secondary min-h-[44px] px-4 text-[13px] font-medium hover:text-[var(--status-danger)] cursor-pointer"
                        title={isEnglish ? 'Remove from saved' : 'Quitar de guardadas'}
                      >
                        {isEnglish ? 'Remove' : 'Quitar'}
                      </button>
                    </div>
                  </div>

                  {/* Pipeline personal de candidatura + nota rápida (M02-026) */}
                  <div className="pt-2.5 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Estado de candidatura">
                      {(Object.keys(STATUS_LABELS) as ApplicationStatus[]).map((st) => {
                        const active = currentStatus === st;
                        return (
                          <button
                            key={st}
                            type="button"
                            onClick={() => handleUpdateJobMeta(job.job_id, { applicationStatus: st })}
                            aria-pressed={active}
                            className={`px-3 py-1.5 min-h-[44px] rounded-[var(--r-sm)] text-[12px] font-medium border cursor-pointer transition-colors ${
                              active
                                ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                                : 'bg-[var(--bg-canvas)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
                            }`}
                          >
                            {STATUS_LABELS[st]}
                          </button>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        setOpenNoteIds((prev) => ({ ...prev, [idStr]: !prev[idStr] }))
                      }
                      className="text-[12px] font-medium text-[var(--accent-primary)] hover:underline min-h-[44px] px-2 cursor-pointer"
                    >
                      {job.personalNote ? (isEnglish ? 'Edit note' : 'Editar nota') : (isEnglish ? '+ Private note' : '+ Nota privada')}
                    </button>
                  </div>

                  {isNoteOpen && (
                    <div className="flex flex-col sm:flex-row gap-2 pt-1">
                      <textarea
                        rows={2}
                        maxLength={500}
                        value={draftVal}
                        onChange={(e) =>
                          setNoteDrafts((prev) => ({ ...prev, [idStr]: e.target.value }))
                        }
                        placeholder="Ej. Banda negociada 52k, contacto RRHH..."
                        className="flex-1 p-2.5 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                      />
                      <button
                        type="button"
                        disabled={savingMetaId === idStr}
                        onClick={() => {
                          handleUpdateJobMeta(job.job_id, { personalNote: draftVal });
                          setOpenNoteIds((prev) => ({ ...prev, [idStr]: false }));
                        }}
                        className="btn-primary min-h-[44px] px-4 text-[13px] shrink-0 cursor-pointer"
                      >
                        Guardar nota
                      </button>
                    </div>
                  )}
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
