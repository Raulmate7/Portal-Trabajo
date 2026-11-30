"use client";
import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { getJobSlug } from '@/lib/slug';

interface Job {
  id: string | number;
  title: string;
  company: string;
  location: string;
  salary: string | null;
  description_snippet: string | null;
  category: string | null;
  created_at: string;
}

interface CompareClientHelperProps {
  jobs: Job[];
  queryParam: string;
}

export default function CompareClientHelper({ jobs, queryParam }: CompareClientHelperProps) {
  const router = useRouter();
  const [localJobs, setLocalJobs] = useState<Job[]>(jobs);

  useEffect(() => {
    setLocalJobs(jobs);
  }, [jobs]);

  const handleRemove = (jobId: string | number) => {
    const jobIdStr = String(jobId);
    let compared = JSON.parse(localStorage.getItem('compared_jobs') || '[]');
    compared = compared.filter((id: string) => id !== jobIdStr);
    localStorage.setItem('compared_jobs', JSON.stringify(compared));
    
    // Notificar al pill flotante
    window.dispatchEvent(new Event('compared_jobs_updated'));

    if (compared.length === 0) {
      router.push('/comparar-ofertas');
    } else {
      router.push(`/comparar-ofertas?ids=${compared.join(',')}`);
    }
  };

  const getDaysAgo = (dateStr: string) => {
    const createdDate = new Date(dateStr);
    const diffTime = Math.abs(new Date().getTime() - createdDate.getTime());
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    return diffDays <= 1 ? 'Hoy / Ayer' : `Hace ${diffDays} días`;
  };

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
              {j.title}
            </div>
          ))}
          {Array.from({ length: Math.max(0, 3 - localJobs.length) }).map((_, idx) => (
            <div key={`empty-title-${idx}`} className="text-[var(--text-muted)]">-</div>
          ))}
        </div>

        {/* Fila Salario */}
        <div className="grid grid-cols-4 gap-4 py-5 px-4 items-center">
          <div className="font-mono text-[13px] text-[var(--text-muted)]">Salario</div>
          {localJobs.map((j) => (
            <div key={j.id} className="font-mono tabular-nums text-[14px] text-[var(--status-emerald)] font-medium">
              {j.salary || 'Consultar'}
            </div>
          ))}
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
              {j.description_snippet || 'Sin descripción detallada.'}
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
