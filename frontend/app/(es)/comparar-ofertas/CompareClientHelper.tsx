'use client';

import React, { useEffect, useState, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import SaveJobButton from '@/components/SaveJobButton';
import { getJobSlug } from '@/lib/slug';
import { extractAnnualSalaryEur, formatSalaryEur } from '@/lib/salary';
import { readComparedJobIds, readLocalSavedJobs, writeComparedJobIds } from '@/lib/savedJobsStorage';

export interface CompareJob {
  id: string | number;
  title: string;
  title_es?: string | null;
  company: string;
  location: string;
  salary: string | null;
  salary_min?: number | null;
  salary_max?: number | null;
  salary_currency?: string | null;
  description_snippet: string | null;
  description_snippet_es?: string | null;
  category: string | null;
  created_at: string;
  is_active?: boolean | number | null;
  work_mode?: string | null;
  seniority_level?: string | null;
  expired_at?: string | null;
}

interface CompareClientHelperProps {
  jobs: CompareJob[];
  queryParam: string;
}

interface QuickFillOption {
  id: string;
  title: string;
  company: string;
}

function formatDeterministicIsoDate(dateStr: string): string {
  const ms = Date.parse(dateStr);
  if (!Number.isFinite(ms)) return '—';
  return new Date(ms).toISOString().slice(0, 10);
}

function formatWorkModeLabel(j: CompareJob): string {
  const mode = (j.work_mode || '').toLowerCase();
  const text = `${j.location || ''} ${j.title || ''}`.toLowerCase();
  if (mode === 'remote' || /remoto|remote|teletrabajo/.test(text)) return 'Remoto';
  if (mode === 'hybrid' || /h[ií]brido|hybrid/.test(text)) return 'Híbrido';
  return 'Presencial';
}

export default function CompareClientHelper({ jobs, queryParam }: CompareClientHelperProps) {
  const router = useRouter();
  const [localJobs, setLocalJobs] = useState<CompareJob[]>(jobs);
  const [loadingLocal, setLoadingLocal] = useState(false);
  const [nowMs, setNowMs] = useState<number | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const [quickFillOptions, setQuickFillOptions] = useState<QuickFillOption[]>([]);
  const isEnglish = queryParam.includes('lang=en');

  const langQueryPrefix = queryParam ? `${queryParam}&` : '?';

  useEffect(() => {
    setNowMs(Date.now());
  }, []);

  useEffect(() => {
    const existingIds = new Set(localJobs.map((j) => String(j.id)));
    const poolMap = new Map<string, QuickFillOption>();
    for (const saved of readLocalSavedJobs()) {
      const idStr = String(saved.id);
      if (!existingIds.has(idStr) && saved.title) {
        poolMap.set(idStr, { id: idStr, title: saved.title, company: saved.company || 'Empresa IT' });
      }
    }
    try {
      const recentRaw = localStorage.getItem('recently-viewed-jobs');
      const recent = recentRaw ? JSON.parse(recentRaw) : [];
      if (Array.isArray(recent)) {
        for (const r of recent) {
          const idStr = r?.id ? String(r.id) : '';
          if (idStr && !existingIds.has(idStr) && !poolMap.has(idStr) && r.title) {
            poolMap.set(idStr, { id: idStr, title: r.title, company: r.company || 'Empresa IT' });
          }
        }
      }
    } catch {}
    const candidates = Array.from(poolMap.values()).slice(0, 8);
    if (candidates.length === 0) {
      setQuickFillOptions([]);
      return;
    }
    let active = true;
    // Validar contra /api/jobs?ids=... para no sugerir ofertas borradas/inactivas (p. ej. 404)
    fetch(`/api/jobs?ids=${encodeURIComponent(candidates.map((c) => c.id).join(','))}`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((rows) => {
        if (!active) return;
        if (!Array.isArray(rows)) {
          setQuickFillOptions(candidates);
          return;
        }
        const activeIds = new Set(
          rows
            .filter((r: any) => r && r.is_active !== false && r.is_active !== 0)
            .map((r: any) => String(r.id))
        );
        setQuickFillOptions(candidates.filter((c) => activeIds.has(c.id)));
      })
      .catch(() => {
        if (active) setQuickFillOptions(candidates);
      });
    return () => {
      active = false;
    };
  }, [localJobs]);

  useEffect(() => {
    if (jobs.length > 0) {
      setLocalJobs(jobs);
      return;
    }
    const storedIds = readComparedJobIds();
    if (storedIds.length === 0) {
      setLocalJobs([]);
      return;
    }
    let cancelled = false;
    setLoadingLocal(true);
    fetch(`/api/jobs?ids=${encodeURIComponent(storedIds.join(','))}`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled) return;
        const rawList = Array.isArray(data) ? (data as CompareJob[]) : [];
        const orderMap = new Map(storedIds.map((id, idx) => [id, idx]));
        const list = rawList.sort((a, b) => (orderMap.get(String(a.id)) ?? 99) - (orderMap.get(String(b.id)) ?? 99));
        // R3-M02-023: Podar IDs muertos de localStorage.compared_jobs
        if (list.length !== storedIds.length) {
          writeComparedJobIds(list.map((j) => String(j.id)));
        }
        if (list.length > 0) {
          setLocalJobs(list);
          router.replace(`/comparar-ofertas${langQueryPrefix}ids=${list.map((j) => encodeURIComponent(String(j.id))).join(',')}`);
        } else {
          setLocalJobs([]);
        }
      })
      .catch(() => {
        if (!cancelled) setLocalJobs([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingLocal(false);
      });
    return () => {
      cancelled = true;
    };
  }, [jobs, router, langQueryPrefix]);

  const maxComparableSalary = useMemo(() => {
    let best = 0;
    for (const j of localJobs) {
      const eur = extractAnnualSalaryEur(j) || 0;
      if (eur > best) best = eur;
    }
    return best;
  }, [localJobs]);

  const pushUpdatedIds = (ids: string[]) => {
    writeComparedJobIds(ids);
    if (ids.length === 0) {
      router.push(`/comparar-ofertas${queryParam}`);
    } else {
      router.push(`/comparar-ofertas${langQueryPrefix}ids=${ids.map((id) => encodeURIComponent(id)).join(',')}`);
    }
  };

  const handleRemove = (jobId: string | number) => {
    const jobIdStr = String(jobId);
    const remainingJobs = localJobs.filter((j) => String(j.id) !== jobIdStr);
    const remainingIds = remainingJobs.map((j) => String(j.id));
    setLocalJobs(remainingJobs);
    pushUpdatedIds(remainingIds);
  };

  const handleClearAll = () => {
    setLocalJobs([]);
    pushUpdatedIds([]);
  };

  const handleQuickAddId = (addId: string) => {
    if (!addId) return;
    const nextIds = Array.from(new Set([...localJobs.map((j) => String(j.id)), addId])).slice(0, 3);
    pushUpdatedIds(nextIds);
  };

  const handleCopyShareUrl = async () => {
    setCopyFailed(false);
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(window.location.href);
        setCopiedLink(true);
        setTimeout(() => setCopiedLink(false), 2500);
        return;
      }
      throw new Error('clipboard unavailable');
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = window.location.href;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(ta);
        if (ok) {
          setCopiedLink(true);
          setTimeout(() => setCopiedLink(false), 2500);
          return;
        }
      } catch {}
      setCopyFailed(true);
    }
  };

  const getDaysAgo = (dateStr: string) => {
    if (nowMs === null) return formatDeterministicIsoDate(dateStr);
    const createdMs = Date.parse(dateStr);
    if (!Number.isFinite(createdMs)) return '—';
    const diffDays = Math.max(0, Math.floor(Math.abs(nowMs - createdMs) / (1000 * 60 * 60 * 24)));
    return diffDays <= 1 ? 'Hoy / Ayer' : `Hace ${diffDays} días`;
  };

  if (loadingLocal) {
    return (
      <div className="ledger-card p-12 text-center space-y-3">
        <div className="w-8 h-8 border-2 border-[var(--border-subtle)] border-t-[var(--accent-primary)] rounded-full animate-spin mx-auto" />
        <p className="text-[14px] text-[var(--text-secondary)] font-mono">
          Cargando ofertas seleccionadas para comparar...
        </p>
      </div>
    );
  }

  if (localJobs.length === 0) {
    return (
      <div className="ledger-card p-12 text-center space-y-4">
        <span className="font-mono text-[13px] text-[var(--text-muted)] block">
          {isEnglish ? '0 jobs selected' : '0 ofertas seleccionadas'}
        </span>
        <h2 className="text-xl font-medium text-[var(--text-primary)]">
          {isEnglish ? 'Your comparator is empty' : 'Tu comparador está vacío'}
        </h2>
        <p className="text-[var(--text-secondary)] text-[14px] max-w-md mx-auto leading-relaxed">
          {isEnglish
            ? 'Click "Compare" on any job listing to add up to 3 roles side by side.'
            : 'Para comparar ofertas, pulsa el botón "Comparar" disponible en cada ficha de empleo (puedes elegir hasta 3 ofertas simultáneamente).'}
        </p>
        {quickFillOptions.length > 0 && (
          <div className="max-w-sm mx-auto pt-2">
            <select
              aria-label={isEnglish ? 'Add a saved or recent job' : 'Añadir oferta guardada o reciente al comparador'}
              defaultValue=""
              onChange={(e) => handleQuickAddId(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[14px] text-[var(--text-primary)]"
            >
              <option value="">{isEnglish ? '+ Pick from saved / recent...' : '+ Elegir desde tus guardadas / recientes...'}</option>
              {quickFillOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.title} · {opt.company}
                </option>
              ))}
            </select>
          </div>
        )}
        <Link href={`/${queryParam}`} className="btn-primary px-6 min-h-[44px] inline-flex items-center text-[14px]">
          {isEnglish ? 'Browse IT jobs →' : 'Explorar ofertas IT →'}
        </Link>
        {copyFailed && (
          <p role="status" className="text-[12px] text-[var(--status-danger)] m-0">
            {isEnglish ? 'Could not copy link automatically.' : 'No se pudo copiar el enlace automáticamente.'}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--border-subtle)]">
        <span className="font-mono text-[13px] text-[var(--text-secondary)]">
          Comparando {localJobs.length} de 3 vacantes
        </span>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleCopyShareUrl}
            className="btn-secondary min-h-[44px] px-3.5 text-[13px] cursor-pointer"
          >
            {copiedLink ? '¡Enlace copiado!' : 'Copiar enlace comparativo'}
          </button>
          <button
            type="button"
            onClick={handleClearAll}
            className="btn-secondary min-h-[44px] px-3.5 text-[13px] hover:text-[var(--status-danger)] cursor-pointer"
          >
            Vaciar comparador
          </button>
        </div>
      </div>

      {/* Vista móvil en tarjetas sin overflow horizontal forzado (M02-036) */}
      <div className="md:hidden space-y-4">
        {localJobs.map((j) => {
          const jobSlug = getJobSlug({ ...j, id: j.id });
          const salaryInfo = formatSalaryEur(j);
          const eur = extractAnnualSalaryEur(j) || 0;
          const isBestSalary = maxComparableSalary > 0 && eur === maxComparableSalary;
          const isClosed = j.is_active === false || j.is_active === 0;
          return (
            <div key={j.id} className="ledger-card p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[12px] text-[var(--text-secondary)]">{j.company}</span>
                    {isClosed && (
                      <span className="px-2 py-0.5 rounded-[var(--r-sm)] text-[11px] font-mono bg-[var(--status-danger-tint)] text-[var(--status-danger)]">
                        Oferta cerrada
                      </span>
                    )}
                    {isBestSalary && (
                      <span className="px-2 py-0.5 rounded-[var(--r-sm)] text-[11px] font-mono bg-[var(--status-emerald-tint)] text-[var(--status-emerald)]">
                        Mejor salario
                      </span>
                    )}
                  </div>
                  <h3 className="text-[16px] font-medium text-[var(--text-primary)] mt-1 m-0">
                    {j.title_es || j.title}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => handleRemove(j.id)}
                  className="w-11 h-11 flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--status-danger)] cursor-pointer shrink-0"
                  aria-label={`Quitar ${j.company} de la comparación`}
                >
                  ✕
                </button>
              </div>
              <dl className="grid grid-cols-2 gap-2 text-[13px] m-0">
                <div>
                  <dt className="font-mono text-[11px] text-[var(--text-muted)]">Salario</dt>
                  <dd className="font-mono font-medium text-[var(--status-emerald)] m-0">{salaryInfo.text}</dd>
                </div>
                <div>
                  <dt className="font-mono text-[11px] text-[var(--text-muted)]">Modalidad / Nivel</dt>
                  <dd className="text-[var(--text-secondary)] m-0">
                    {formatWorkModeLabel(j)}{j.seniority_level ? ` · ${j.seniority_level}` : ''}
                  </dd>
                </div>
                <div>
                  <dt className="font-mono text-[11px] text-[var(--text-muted)]">Ubicación</dt>
                  <dd className="text-[var(--text-secondary)] m-0">{j.location}</dd>
                </div>
                <div>
                  <dt className="font-mono text-[11px] text-[var(--text-muted)]">Publicación</dt>
                  <dd className="text-[var(--text-secondary)] m-0">{getDaysAgo(j.created_at)}</dd>
                </div>
              </dl>
              <div className="flex flex-wrap items-center gap-2 pt-2">
                <Link href={`/job/${jobSlug}${queryParam}`} className="btn-primary flex-1 min-h-[44px] inline-flex items-center justify-center text-[13px]">
                  Ver oferta →
                </Link>
                <SaveJobButton
                  job={{
                    id: j.id,
                    title: j.title_es || j.title,
                    company: j.company,
                    location: j.location,
                    salary: j.salary,
                    category: j.category,
                    url_source: `/job/${jobSlug}`,
                  }}
                />
              </div>
            </div>
          );
        })}

        {localJobs.length < 3 && quickFillOptions.length > 0 && (
          <div className="ledger-card p-4 space-y-2">
            <select
              aria-label="Añadir otra oferta desde tus guardadas o recientes"
              defaultValue=""
              onChange={(e) => handleQuickAddId(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[14px] text-[var(--text-primary)]"
            >
              <option value="">+ Añadir desde tus guardadas / recientes...</option>
              {quickFillOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.title} · {opt.company}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Vista tabla desktop con columna de etiquetas sticky */}
      <div className="hidden md:block w-full overflow-x-auto">
        <div className="min-w-[800px] divide-y divide-[var(--border-subtle)]">
          {/* Encabezado con Botón eliminar y Quick-fill */}
          <div className="grid grid-cols-4 gap-4 py-4 font-medium text-[var(--text-primary)] items-center bg-[var(--bg-subtle)] px-4 rounded-[var(--r-md)] mb-2">
            <div className="sticky left-0 bg-[var(--bg-subtle)] z-10 font-mono text-[13px] text-[var(--text-secondary)]">
              Característica
            </div>
            {localJobs.map((j) => {
              const isClosed = j.is_active === false || j.is_active === 0;
              return (
                <div key={j.id} className="relative pr-12 flex flex-col justify-center min-h-[44px]">
                  <span className="font-medium text-[15px] block truncate max-w-[180px]" title={j.company}>{j.company}</span>
                  {isClosed && (
                    <span className="inline-block w-max mt-0.5 px-2 py-0.5 rounded-[var(--r-sm)] text-[11px] font-mono bg-[var(--status-danger-tint)] text-[var(--status-danger)]">
                      Oferta cerrada
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => handleRemove(j.id)}
                    className="absolute right-0 top-1/2 -translate-y-1/2 w-11 h-11 flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--status-danger)] font-medium text-[14px] rounded-[var(--r-sm)] cursor-pointer"
                    title="Quitar de la comparación"
                    aria-label={`Quitar ${j.company} de la comparación`}
                  >
                    ✕
                  </button>
                </div>
              );
            })}
            {Array.from({ length: Math.max(0, 3 - localJobs.length) }).map((_, idx) => (
              <div key={`empty-header-${idx}`} className="font-mono text-[13px] text-[var(--text-muted)] border border-dashed border-[var(--border-strong)] p-2 text-center rounded-[var(--r-sm)]">
                {idx === 0 && quickFillOptions.length > 0 ? (
                  <select
                    aria-label="Añadir oferta desde tus guardadas o recientes"
                    defaultValue=""
                    onChange={(e) => handleQuickAddId(e.target.value)}
                    className="w-full min-w-0 min-h-[44px] px-2 bg-[var(--bg-surface)] text-[12px] text-[var(--text-primary)] rounded-[var(--r-sm)]"
                  >
                    <option value="">+ Añadir oferta</option>
                    {quickFillOptions.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.title} · {opt.company}
                      </option>
                    ))}
                  </select>
                ) : (
                  'Vacío'
                )}
              </div>
            ))}
          </div>

          {/* Fila Título */}
          <div className="grid grid-cols-4 gap-4 py-5 px-4 items-center">
            <div className="sticky left-0 bg-[var(--bg-surface)] z-10 font-mono text-[13px] text-[var(--text-muted)]">Puesto</div>
            {localJobs.map((j) => (
              <div key={j.id} className="font-medium text-[15px] text-[var(--text-primary)] leading-snug">
                {j.title_es || j.title}
              </div>
            ))}
            {Array.from({ length: Math.max(0, 3 - localJobs.length) }).map((_, idx) => (
              <div key={`empty-title-${idx}`} className="text-[var(--text-muted)]">-</div>
            ))}
          </div>

          {/* Fila Salario */}
          <div className="grid grid-cols-4 gap-4 py-5 px-4 items-center">
            <div className="sticky left-0 bg-[var(--bg-surface)] z-10 font-mono text-[13px] text-[var(--text-muted)]">Salario</div>
            {localJobs.map((j) => {
              const salaryInfo = formatSalaryEur(j);
              const eur = extractAnnualSalaryEur(j) || 0;
              const isBestSalary = maxComparableSalary > 0 && eur === maxComparableSalary;
              return (
                <div key={j.id} className="space-y-1">
                  <div className="font-mono tabular-nums text-[14px] text-[var(--status-emerald)] font-medium">
                    {salaryInfo.text}
                  </div>
                  {isBestSalary && (
                    <span className="inline-block px-2 py-0.5 rounded-[var(--r-sm)] font-mono text-[11px] bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] border border-[var(--status-emerald)]/30">
                      Mejor salario
                    </span>
                  )}
                </div>
              );
            })}
            {Array.from({ length: Math.max(0, 3 - localJobs.length) }).map((_, idx) => (
              <div key={`empty-sal-${idx}`} className="text-[var(--text-muted)]">-</div>
            ))}
          </div>

          {/* Fila Modalidad y Nivel */}
          <div className="grid grid-cols-4 gap-4 py-5 px-4 items-center">
            <div className="sticky left-0 bg-[var(--bg-surface)] z-10 font-mono text-[13px] text-[var(--text-muted)]">Modalidad / Nivel</div>
            {localJobs.map((j) => (
              <div key={j.id} className="text-[14px] text-[var(--text-secondary)] font-medium">
                {formatWorkModeLabel(j)}{j.seniority_level ? ` · ${j.seniority_level}` : ''}
              </div>
            ))}
            {Array.from({ length: Math.max(0, 3 - localJobs.length) }).map((_, idx) => (
              <div key={`empty-mode-${idx}`} className="text-[var(--text-muted)]">-</div>
            ))}
          </div>

          {/* Fila Ubicación */}
          <div className="grid grid-cols-4 gap-4 py-5 px-4 items-center">
            <div className="sticky left-0 bg-[var(--bg-surface)] z-10 font-mono text-[13px] text-[var(--text-muted)]">Ubicación</div>
            {localJobs.map((j) => (
              <div key={j.id} className="text-[14px] text-[var(--text-secondary)] font-medium">
                {j.location}
              </div>
            ))}
            {Array.from({ length: Math.max(0, 3 - localJobs.length) }).map((_, idx) => (
              <div key={`empty-loc-${idx}`} className="text-[var(--text-muted)]">-</div>
            ))}
          </div>

          {/* Fila Categoría */}
          <div className="grid grid-cols-4 gap-4 py-5 px-4 items-center">
            <div className="sticky left-0 bg-[var(--bg-surface)] z-10 font-mono text-[13px] text-[var(--text-muted)]">Categoría</div>
            {localJobs.map((j) => (
              <div key={j.id} className="font-mono text-[13px] font-medium text-[var(--text-secondary)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)] px-2.5 py-1 rounded-[var(--r-sm)] w-max">
                {j.category || 'General'}
              </div>
            ))}
            {Array.from({ length: Math.max(0, 3 - localJobs.length) }).map((_, idx) => (
              <div key={`empty-cat-${idx}`} className="text-[var(--text-muted)]">-</div>
            ))}
          </div>

          {/* Fila Publicación */}
          <div className="grid grid-cols-4 gap-4 py-5 px-4 items-center">
            <div className="sticky left-0 bg-[var(--bg-surface)] z-10 font-mono text-[13px] text-[var(--text-muted)]">Publicación</div>
            {localJobs.map((j) => (
              <div key={j.id} className="font-mono tabular-nums text-[13px] text-[var(--text-secondary)]">
                {getDaysAgo(j.created_at)}
              </div>
            ))}
            {Array.from({ length: Math.max(0, 3 - localJobs.length) }).map((_, idx) => (
              <div key={`empty-date-${idx}`} className="text-[var(--text-muted)]">-</div>
            ))}
          </div>

          {/* Fila Descripción */}
          <div className="grid grid-cols-4 gap-4 py-5 px-4 items-start">
            <div className="sticky left-0 bg-[var(--bg-surface)] z-10 font-mono text-[13px] text-[var(--text-muted)]">Detalles</div>
            {localJobs.map((j) => (
              <div key={j.id} className="text-[13px] text-[var(--text-secondary)] leading-relaxed line-clamp-4">
                {j.description_snippet_es || j.description_snippet || 'Sin descripción detallada.'}
              </div>
            ))}
            {Array.from({ length: Math.max(0, 3 - localJobs.length) }).map((_, idx) => (
              <div key={`empty-desc-${idx}`} className="text-[var(--text-muted)]">-</div>
            ))}
          </div>

          {/* Fila Acciones */}
          <div className="grid grid-cols-4 gap-4 py-5 px-4 items-center">
            <div className="sticky left-0 bg-[var(--bg-surface)] z-10 font-mono text-[13px] text-[var(--text-muted)]">Acción</div>
            {localJobs.map((j) => {
              const jobSlug = getJobSlug({ ...j, id: j.id });
              return (
                <div key={j.id} className="flex items-center gap-2">
                  <Link
                    href={`/job/${jobSlug}${queryParam}`}
                    className="btn-primary flex-1 text-[13px]"
                  >
                    Ver oferta →
                  </Link>
                  <SaveJobButton
                    job={{
                      id: j.id,
                      title: j.title_es || j.title,
                      company: j.company,
                      location: j.location,
                      salary: j.salary,
                      category: j.category,
                      url_source: `/job/${jobSlug}`,
                    }}
                  />
                </div>
              );
            })}
            {Array.from({ length: Math.max(0, 3 - localJobs.length) }).map((_, idx) => (
              <div key={`empty-act-${idx}`} className="text-[var(--text-muted)]">-</div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
