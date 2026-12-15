'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { SAVED_JOBS_CACHE_KEY } from '@/lib/savedJobsStorage';

interface CachedJob {
  id: string;
  title?: string;
  company?: string;
  location?: string;
  slug?: string;
}

export default function OfflinePage() {
  const [savedJobs, setSavedJobs] = useState<CachedJob[]>([]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(SAVED_JOBS_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          setSavedJobs(parsed.slice(0, 8));
        }
      }
    } catch {
      // Sin acceso a storage o caché vacía
    }
  }, []);

  return (
    <main className="min-h-[calc(100dvh-var(--nav-total))] bg-[var(--bg-canvas)] text-[var(--text-primary)] py-12 px-4 sm:px-6">
      <div className="max-w-xl mx-auto ledger-card p-6 sm:p-8 space-y-6">
        <div className="space-y-2">
          <span className="inline-block font-mono text-[13px] uppercase tracking-wider px-2.5 py-1 rounded-[var(--r-sm)] bg-[var(--accent-tint)] text-[var(--accent-primary)]">
            Modo sin conexión
          </span>
          <h1 className="text-2xl font-semibold tracking-tight">
            Sin conexión a internet en este momento
          </h1>
          <p className="text-[15px] text-[var(--text-secondary)] leading-relaxed">
            No pudimos conectar con los servidores de Portal Trabajo IT. Comprueba tu cobertura Wi-Fi o datos móviles e inténtalo de nuevo.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="min-h-[44px] px-5 py-2.5 rounded-[var(--r-md)] bg-[var(--accent-primary)] text-[var(--accent-ink)] font-medium text-[15px] cursor-pointer"
          >
            Reintentar conexión
          </button>
          <Link
            href="/"
            className="min-h-[44px] px-5 py-2.5 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium text-[15px] inline-flex items-center justify-center no-underline"
          >
            Volver al inicio
          </Link>
        </div>

        {savedJobs.length > 0 && (
          <section className="pt-4 border-t border-[var(--border-subtle)] space-y-3">
            <h2 className="text-[14px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
              Últimas ofertas guardadas localmente
            </h2>
            <ul className="space-y-2">
              {savedJobs.map((job) => (
                <li
                  key={job.id}
                  className="p-3 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
                >
                  <div className="font-medium text-[15px] text-[var(--text-primary)]">
                    {job.title || 'Oferta IT guardada'}
                  </div>
                  <div className="text-[13px] text-[var(--text-secondary)] mt-0.5">
                    {[job.company, job.location].filter(Boolean).join(' · ') || 'Disponible al recuperar conexión'}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </main>
  );
}
