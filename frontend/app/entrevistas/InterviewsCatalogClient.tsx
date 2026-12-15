'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import type { InterviewTech } from '@/lib/entrevistas';

const CATEGORY_BUCKETS = [
  { id: 'all', label: 'Todas' },
  { id: 'frontend', label: 'Frontend & Fullstack' },
  { id: 'backend', label: 'Backend & API' },
  { id: 'cloud', label: 'Cloud & DevOps' },
  { id: 'data', label: 'Data, IA & BD' },
  { id: 'mobile', label: 'Mobile' },
] as const;

function matchesBucket(category: string, bucketId: string): boolean {
  if (bucketId === 'all') return true;
  const c = category.toLowerCase();
  if (bucketId === 'frontend') return c.includes('frontend') || c.includes('fullstack');
  if (bucketId === 'backend') return c.includes('backend') || c.includes('api');
  if (bucketId === 'cloud') return c.includes('cloud') || c.includes('devops') || c.includes('ci/cd') || c.includes('sistemas') || c.includes('sre');
  if (bucketId === 'data') return c.includes('data') || c.includes('ia') || c.includes('ml') || c.includes('datos') || c.includes('search') || c.includes('streaming');
  if (bucketId === 'mobile') return c.includes('mobile') || c.includes('ios');
  return true;
}

export default function InterviewsCatalogClient({
  techs,
}: {
  techs: InterviewTech[];
}) {
  const [bucket, setBucket] = useState<string>('all');
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return techs.filter((t) => {
      if (!matchesBucket(t.category, bucket)) return false;
      if (q && !t.name.toLowerCase().includes(q) && !t.category.toLowerCase().includes(q) && !t.slug.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [techs, bucket, query]);

  return (
    <div className="space-y-6 mb-12">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {CATEGORY_BUCKETS.map((b) => (
            <button
              key={b.id}
              type="button"
              onClick={() => setBucket(b.id)}
              className={`px-3 py-1.5 rounded-[var(--r-sm)] font-mono text-[12px] border cursor-pointer transition-colors ${
                bucket === b.id
                  ? 'bg-[var(--accent-primary)] border-[var(--accent-primary)] text-white'
                  : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--accent-primary)]'
              }`}
            >
              {b.label}
            </button>
          ))}
        </div>

        <input
          type="search"
          aria-label="Filtrar tecnologías de entrevista"
          placeholder="Buscar tecnología (ej. FastAPI, Kafka, Go)..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="min-w-[240px] min-h-[40px] px-3 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[14px] text-[var(--text-primary)]"
        />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {filtered.map((tech) => {
          const juniorCount = tech.questions.filter((q) => q.level === 'junior').length;
          const midCount = tech.questions.filter((q) => q.level === 'mid').length;
          const seniorCount = tech.questions.filter((q) => q.level === 'senior').length;

          return (
            <Link
              key={tech.slug}
              href={`/entrevistas/${tech.slug}`}
              className="ledger-card ledger-card-interactive p-6 group flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center justify-between gap-3 mb-3">
                  <div>
                    <h3 className="font-medium text-lg text-[var(--text-primary)] group-hover:text-[var(--accent-primary)] transition-colors">
                      {tech.name}
                    </h3>
                    <span className="font-mono text-[13px] text-[var(--text-muted)]">{tech.category}</span>
                  </div>
                </div>
                <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed mb-4 line-clamp-2">
                  {tech.description}
                </p>
              </div>

              <div>
                <div className="flex flex-wrap gap-1.5 mb-3">
                  {juniorCount > 0 && (
                    <span className="font-mono text-[13px] font-medium px-2.5 py-0.5 bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] border border-[var(--border-featured)] rounded-[var(--r-sm)]">
                      Junior ×{juniorCount}
                    </span>
                  )}
                  {midCount > 0 && (
                    <span className="font-mono text-[13px] font-medium px-2.5 py-0.5 bg-[var(--accent-tint)] text-[var(--accent-primary)] border border-[var(--border-subtle)] rounded-[var(--r-sm)]">
                      Mid ×{midCount}
                    </span>
                  )}
                  {seniorCount > 0 && (
                    <span className="font-mono text-[13px] font-medium px-2.5 py-0.5 bg-[var(--status-amber-tint)] text-[var(--status-amber)] border border-[var(--border-subtle)] rounded-[var(--r-sm)]">
                      Senior ×{seniorCount}
                    </span>
                  )}
                </div>
                <span className="link-arrow text-[14px] font-medium">Ver preguntas →</span>
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
