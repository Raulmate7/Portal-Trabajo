'use client';

import { useEffect, useState } from 'react';

const TOPIC_AREAS = [
  { id: 'all', label: 'Todos los términos' },
  { id: 'frontend', label: 'Frontend' },
  { id: 'backend', label: 'Backend' },
  { id: 'cloud', label: 'Cloud & DevOps' },
  { id: 'data', label: 'Datos & IA' },
] as const;

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function matchesTopic(jobsSlug: string, salariesSlug: string, text: string, topicId: string): boolean {
  if (topicId === 'all') return true;
  const hay = normalizeText(`${jobsSlug} ${salariesSlug} ${text}`);
  if (topicId === 'frontend') return /(react|vue|angular|next|nuxt|svelte|frontend|css|html|dom|ts|typescript|javascript)/.test(hay);
  if (topicId === 'backend') return /(node|java|python|php|go|rust|csharp|spring|django|fastapi|api|graphql|rest|backend)/.test(hay);
  if (topicId === 'cloud') return /(aws|azure|gcp|docker|kubernetes|terraform|devops|ci\/cd|cloud|linux|sre)/.test(hay);
  if (topicId === 'data') return /(sql|nosql|data|etl|spark|pytorch|tensorflow|ia|machine|analytics|postgresql|mysql|mongodb)/.test(hay);
  return true;
}

/**
 * M05-025 / R3-M05-024: Buscador instantáneo con normalización NFD sin tildes,
 * estado vacío accionable y sincronización URL (?q=&topic=) manteniendo el HTML SSR intacto para SEO.
 */
export default function GlossaryFilterClient({
  totalCount,
}: {
  totalCount: number;
}) {
  const [query, setQuery] = useState('');
  const [topic, setTopic] = useState('all');
  const [visibleCount, setVisibleCount] = useState(totalCount);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const q = sp.get('q') || '';
    const t = sp.get('topic') || 'all';
    if (q) setQuery(q);
    if (TOPIC_AREAS.some((a) => a.id === t)) setTopic(t);
    setHydrated(true);
  }, []);

  useEffect(() => {
    const q = normalizeText(query);
    const cards = document.querySelectorAll<HTMLElement>('[data-glossary-card]');
    let shown = 0;

    cards.forEach((el) => {
      const term = normalizeText(el.dataset.term || '');
      const jobsSlug = el.dataset.jobs || '';
      const salariesSlug = el.dataset.salaries || '';
      const matchQuery = !q || term.includes(q);
      const matchTopic = matchesTopic(jobsSlug, salariesSlug, term, topic);
      const isVisible = matchQuery && matchTopic;
      el.style.display = isVisible ? '' : 'none';
      if (isVisible) shown++;
    });

    const sections = document.querySelectorAll<HTMLElement>('[data-glossary-section]');
    sections.forEach((sec) => {
      const hasVisibleChild = Array.from(sec.querySelectorAll<HTMLElement>('[data-glossary-card]')).some(
        (c) => c.style.display !== 'none'
      );
      sec.style.display = hasVisibleChild ? '' : 'none';
    });

    setVisibleCount(shown);

    if (hydrated && typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (query.trim()) url.searchParams.set('q', query.trim());
      else url.searchParams.delete('q');
      if (topic !== 'all') url.searchParams.set('topic', topic);
      else url.searchParams.delete('topic');
      window.history.replaceState({}, '', url.toString());
    }
  }, [query, topic, hydrated]);

  const clearFilters = () => {
    setQuery('');
    setTopic('all');
  };

  return (
    <div className="space-y-4 mb-6">
      <div className="ledger-card p-5 bg-[var(--bg-surface)] space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <input
            type="search"
            aria-label="Buscar término en el glosario tech"
            placeholder="Buscar término técnico (ej. autenticacion, Kubernetes, RAG, SOLID)..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="flex-1 min-h-[44px] px-4 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[15px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)]"
          />
          <span className="font-mono text-[12px] text-[var(--text-muted)] shrink-0 tabular-nums">
            {visibleCount} / {totalCount} términos
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {TOPIC_AREAS.map((area) => (
            <button
              key={area.id}
              type="button"
              onClick={() => setTopic(area.id)}
              aria-pressed={topic === area.id}
              className={`px-3 py-1 rounded-[var(--r-sm)] font-mono text-[12px] border cursor-pointer transition-colors ${
                topic === area.id
                  ? 'bg-[var(--accent-primary)] border-[var(--accent-primary)] text-[var(--accent-ink)]'
                  : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--accent-primary)]'
              }`}
            >
              {area.label}
            </button>
          ))}
        </div>
      </div>

      {visibleCount === 0 && (
        <div className="ledger-card p-8 text-center space-y-3 bg-[var(--bg-surface)]">
          <p className="text-[15px] text-[var(--text-primary)] m-0">
            No hay términos para «<strong>{query.trim() || topic}</strong>».
          </p>
          <button
            type="button"
            onClick={clearFilters}
            className="btn-secondary min-h-[44px] px-4 text-[13px] cursor-pointer"
          >
            Limpiar filtros
          </button>
        </div>
      )}
    </div>
  );
}
