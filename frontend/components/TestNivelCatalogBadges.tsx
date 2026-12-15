'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';

export interface StoredQuizResult {
  slug: string;
  levelText: string;
  levelSlug: 'junior' | 'mid' | 'senior';
  percentage: number;
  completedAt: string;
}

export const QUIZ_STORAGE_KEY = 'portal_quiz_results_v1';

export default function TestNivelCatalogBadges({
  allSlugs,
}: {
  allSlugs: string[];
}) {
  const [results, setResults] = useState<Record<string, StoredQuizResult>>({});

  useEffect(() => {
    try {
      const raw = localStorage.getItem(QUIZ_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          setResults(parsed);
        }
      }
    } catch {}
  }, []);

  const completedSlugs = Object.keys(results).filter((s) => allSlugs.includes(s));
  if (completedSlugs.length === 0) return null;

  const nextSlug = allSlugs.find((s) => !results[s]);

  return (
    <div className="ledger-card p-5 bg-[var(--bg-surface)] border-[var(--border-featured)] space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--status-emerald)]">
          Tu progreso local ({completedSlugs.length}/{allSlugs.length} completados)
        </span>
        {nextSlug && (
          <Link
            href={`/test-nivel/${nextSlug}`}
            className="font-mono text-[13px] font-medium text-[var(--accent-primary)] hover:underline"
          >
            Siguiente recomendado: {nextSlug.toUpperCase()} →
          </Link>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {completedSlugs.map((slug) => {
          const r = results[slug];
          return (
            <Link
              key={slug}
              href={`/test-nivel/${slug}`}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-[var(--r-sm)] bg-[var(--status-emerald-tint)] border border-[var(--status-emerald)]/25 font-mono text-[12px] text-[var(--status-emerald)]"
            >
              <span>✓ {slug.toUpperCase()}:</span>
              <strong>{r.levelText} ({r.percentage}%)</strong>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
