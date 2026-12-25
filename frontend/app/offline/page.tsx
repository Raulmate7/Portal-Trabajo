'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { SAVED_JOBS_CACHE_KEY } from '@/lib/savedJobsStorage';

interface CachedJob {
  id: string;
  title?: string;
  company?: string;
  location?: string;
  salary?: string | null;
  category?: string | null;
  slug?: string;
}

export default function OfflinePage() {
  const [savedJobs, setSavedJobs] = useState<CachedJob[]>([]);
  const [isOnline, setIsOnline] = useState<boolean>(false);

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

    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    setIsOnline(typeof navigator !== 'undefined' ? navigator.onLine : false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return (
    <main className="min-h-[calc(100dvh-var(--nav-total))] bg-[var(--bg-canvas)] text-[var(--text-primary)] py-12 px-4 sm:px-6">
      <div className="max-w-xl mx-auto ledger-card p-6 sm:p-8 space-y-6">
        <div className="space-y-2">
          <span
            className={`inline-block font-mono text-[13px] px-2.5 py-1 rounded-[var(--r-sm)] ${
              isOnline
                ? 'bg-[var(--status-emerald-tint)] text-[var(--status-emerald)]'
                : 'bg-[var(--accent-tint)] text-[var(--accent-primary)]'
            }`}
          >
            {isOnline ? 'Conexión restablecida' : 'Modo sin conexión'}
          </span>
          <h1 className="text-2xl font-medium tracking-[-0.025em]">
            {isOnline
              ? 'Ya vuelves a tener conexión a internet'
              : 'Sin conexión a internet en este momento'}
          </h1>
          <p className="text-[15px] text-[var(--text-secondary)] leading-relaxed">
            {isOnline
              ? 'Puedes volver al buscador de ofertas o recargar la página para ver vacantes actualizadas.'
              : 'No pudimos conectar con los servidores de Portal Trabajo IT. Comprueba tu cobertura Wi-Fi o datos móviles e inténtalo de nuevo.'}
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          {isOnline ? (
            <Link
              href="/"
              className="btn-primary min-h-[44px] text-[15px] no-underline"
            >
              Volver al buscador →
            </Link>
          ) : (
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="btn-primary min-h-[44px] text-[15px]"
            >
              Reintentar conexión
            </button>
          )}
          {isOnline ? (
            <Link
              href="/ofertas-guardadas"
              className="btn-secondary min-h-[44px] text-[15px] no-underline"
            >
              Ver ofertas guardadas ({savedJobs.length})
            </Link>
          ) : (
            <button
              type="button"
              onClick={() => {
                document.getElementById('offline-saved-jobs')?.scrollIntoView({ behavior: 'smooth' });
              }}
              className="btn-secondary min-h-[44px] text-[15px]"
            >
              Ver copia local ({savedJobs.length})
            </button>
          )}
        </div>

        {!isOnline && (
          <p className="text-[13px] text-[var(--text-muted)] m-0">
            Mientras sigas sin red, navegar a páginas remotas volverá a esta vista local. En cuanto vuelva la cobertura, aparecerá el acceso directo al buscador.
          </p>
        )}

        {savedJobs.length > 0 && (
          <section id="offline-saved-jobs" className="pt-4 border-t border-[var(--border-subtle)] space-y-3 scroll-mt-24">
            <h2 className="text-[13px] font-mono font-medium text-[var(--text-muted)]">
              Últimas ofertas guardadas localmente
            </h2>
            <ul className="space-y-2">
              {savedJobs.map((job) => (
                <li
                  key={job.id}
                  className="p-3 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="font-medium text-[15px] text-[var(--text-primary)]">
                      {isOnline && (job.slug || job.id) ? (
                        <Link href={`/job/${job.slug || job.id}`} className="hover:text-[var(--accent-primary)] hover:underline">
                          {job.title || 'Oferta IT guardada'}
                        </Link>
                      ) : (
                        job.title || 'Oferta IT guardada'
                      )}
                    </div>
                    {job.salary && (
                      <span className="shrink-0 font-mono tabular-nums text-[13px] font-medium text-[var(--status-emerald)]">
                        {job.salary}
                      </span>
                    )}
                  </div>
                  <div className="text-[13px] text-[var(--text-secondary)] mt-0.5">
                    {[job.company, job.location, job.category].filter(Boolean).join(' · ') || 'Disponible al recuperar conexión'}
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
