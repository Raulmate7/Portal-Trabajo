import React from 'react';

export default function Loading() {
  return (
    <main className="min-h-screen bg-[var(--bg-canvas)]">
      {/* Hero Skeleton */}
      <div className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] py-12 px-4">
        <div className="wrap space-y-4">
          <div className="h-6 w-52 bg-[var(--bg-subtle)] rounded animate-pulse" />
          <div className="h-10 w-64 bg-[var(--bg-subtle)] rounded animate-pulse" />
          <div className="h-5 w-96 bg-[var(--bg-subtle)] rounded animate-pulse" />
        </div>
      </div>

      <div className="wrap pt-6">
        <div className="flex gap-2">
          <div className="h-4 w-12 bg-[var(--bg-subtle)] rounded animate-pulse" />
          <span className="text-[var(--text-muted)]">/</span>
          <div className="h-4 w-16 bg-[var(--bg-subtle)] rounded animate-pulse" />
        </div>
      </div>

      <div className="wrap py-6 space-y-8">
        {/* Letras de navegación rápida Skeleton */}
        <div className="ledger-card p-6 space-y-4">
          <div className="h-4 w-28 bg-[var(--bg-subtle)] rounded animate-pulse" />
          <div className="flex flex-wrap gap-3">
            {Array.from({ length: 15 }).map((_, i) => (
              <div key={i} className="w-11 h-11 bg-[var(--bg-subtle)] rounded-[var(--r-sm)] animate-pulse" />
            ))}
          </div>
        </div>

        {/* Listado de términos agrupados Skeleton */}
        <div className="space-y-12">
          {Array.from({ length: 3 }).map((_, lIdx) => (
            <section key={lIdx} className="space-y-4">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 bg-[var(--bg-subtle)] rounded-[var(--r-md)] animate-pulse" />
                <div className="h-px bg-[var(--border-subtle)] flex-1" />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {Array.from({ length: 4 }).map((_, tIdx) => (
                  <div key={tIdx} className="ledger-card p-6 space-y-4">
                    <div className="h-5 w-1/3 bg-[var(--bg-subtle)] rounded animate-pulse" />
                    <div className="space-y-2">
                      <div className="h-4 w-full bg-[var(--bg-subtle)] rounded animate-pulse" />
                      <div className="h-4 w-full bg-[var(--bg-subtle)] rounded animate-pulse" />
                      <div className="h-4 w-2/3 bg-[var(--bg-subtle)] rounded animate-pulse" />
                    </div>
                    <div className="h-4 w-24 bg-[var(--accent-tint)] rounded animate-pulse" />
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      </div>
    </main>
  );
}
