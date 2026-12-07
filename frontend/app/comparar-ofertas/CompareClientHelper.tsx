'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { getJobSlug } from '@/lib/slug';
import { formatSalaryEur } from '@/lib/salary';
import { readComparedJobIds, writeComparedJobIds } from '@/lib/savedJobsStorage';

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
}

interface CompareClientHelperProps {
  jobs: CompareJob[];
  queryParam: string;
}

function formatDeterministicIsoDate(dateStr: string): string {
  const ms = Date.parse(dateStr);
  if (!Number.isFinite(ms)) return '—';
  return new Date(ms).toISOString().slice(0, 10);
}

export default function CompareClientHelper({ jobs, queryParam }: CompareClientHelperProps) {
  const router = useRouter();
  const [localJobs, setLocalJobs] = useState<CompareJob[]>(jobs);
  const [loadingLocal, setLoadingLocal] = useState(false);
  const [nowMs, setNowMs] = useState<number | null>(null);

  useEffect(() => {
    setNowMs(Date.now());
  }, []);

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
        const list = Array.isArray(data) ? (data as CompareJob[]) : [];
        if (list.length > 0) {
          setLocalJobs(list);
          // Sincronizar IDs válidos en URL sin romper historial
          router.replace(`/comparar-ofertas?ids=${list.map((j) => encodeURIComponent(String(j.id))).join(',')}`);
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
  }, [jobs, router]);

  const handleRemove = (jobId: string | number) => {
    const jobIdStr = String(jobId);
    const remainingJobs = localJobs.filter((j) => String(j.id) !== jobIdStr);
    const remainingIds = remainingJobs.map((j) => String(j.id));

    setLocalJobs(remainingJobs);
    writeComparedJobIds(remainingIds);

    if (remainingIds.length === 0) {
      router.push(`/comparar-ofertas${queryParam}`);
    } else {
      const qs = new URLSearchParams(queryParam.startsWith('?') ? queryParam.slice(1) : '');
      qs.set('ids', remainingIds.join(','));
      router.push(`/comparar-ofertas?${qs.toString()}`);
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
      <div className="ledger-card p-12 text-center">
        <span className="font-mono text-[13px] text-[var(--text-muted)] block mb-3">0 ofertas seleccionadas</span>
        <h2 className="text-xl font-medium text-[var(--text-primary)] mb-2">Tu comparador está vacío</h2>
        <p className="text-[var(--text-secondary)] text-[14px] mb-6 max-w-md mx-auto leading-relaxed">
          Para comparar ofertas, haz clic en el botón &quot;⚖️ Comparar&quot; disponible en cada ficha de empleo (puedes elegir hasta 3 ofertas simultáneamente).
        </p>
        <Link href={`/${queryParam}`} className="btn-primary px-6 min-h-[44px] inline-flex items-center text-[14px]">
          Explorar ofertas IT →
        </Link>
      </div>
    );
  }

  return (
    <div className="w-full overflow-x-auto">
      <div className="min-w-[800px] divide-y divide-[var(--border-subtle)]">
        {/* Encabezado con Botón eliminar */}
        <div className="grid grid-cols-4 gap-4 py-4 font-medium text-[var(--text-primary)] items-center bg-[var(--bg-subtle)] px-4 rounded-[var(--r-md)] mb-2">
          <div className="font-mono text-[13px] text-[var(--text-secondary)]">Característica</div>
          {localJobs.map((j) => (
            <div key={j.id} className="relative pr-12 flex items-center min-h-[44px]">
              <span className="font-medium text-[15px] block truncate max-w-[180px]" title={j.company}>{j.company}</span>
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
          ))}
          {Array.from({ length: Math.max(0, 3 - localJobs.length) }).map((_, idx) => (
            <div key={`empty-header-${idx}`} className="font-mono text-[13px] text-[var(--text-muted)] border border-dashed border-[var(--border-strong)] p-2.5 text-center rounded-[var(--r-sm)]">
              Vacío
            </div>
          ))}
        </div>

        {/* Fila Título */}
        <div className="grid grid-cols-4 gap-4 py-5 px-4 items-center">
          <div className="font-mono text-[13px] text-[var(--text-muted)]">Puesto</div>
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
          <div className="font-mono text-[13px] text-[var(--text-muted)]">Salario</div>
          {localJobs.map((j) => {
            const salaryInfo = formatSalaryEur(j);
            return (
              <div key={j.id} className="font-mono tabular-nums text-[14px] text-[var(--status-emerald)] font-medium">
                {salaryInfo.text}
              </div>
            );
          })}
          {Array.from({ length: Math.max(0, 3 - localJobs.length) }).map((_, idx) => (
            <div key={`empty-sal-${idx}`} className="text-[var(--text-muted)]">-</div>
          ))}
        </div>

        {/* Fila Ubicación */}
        <div className="grid grid-cols-4 gap-4 py-5 px-4 items-center">
          <div className="font-mono text-[13px] text-[var(--text-muted)]">Ubicación</div>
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
          <div className="font-mono text-[13px] text-[var(--text-muted)]">Categoría</div>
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
          <div className="font-mono text-[13px] text-[var(--text-muted)]">Publicación</div>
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
          <div className="font-mono text-[13px] text-[var(--text-muted)]">Detalles</div>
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
          <div className="font-mono text-[13px] text-[var(--text-muted)]">Acción</div>
          {localJobs.map((j) => {
            const jobSlug = getJobSlug({ ...j, id: j.id });
            return (
              <div key={j.id}>
                <Link
                  href={`/job/${jobSlug}${queryParam}`}
                  className="btn-primary w-full text-[14px]"
                >
                  Ver oferta →
                </Link>
              </div>
            );
          })}
          {Array.from({ length: Math.max(0, 3 - localJobs.length) }).map((_, idx) => (
            <div key={`empty-act-${idx}`} className="text-[var(--text-muted)]">-</div>
          ))}
        </div>
      </div>
    </div>
  );
}
