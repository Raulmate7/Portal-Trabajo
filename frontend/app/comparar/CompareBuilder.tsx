'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ALL_COMPARE_SLUGS, COMPARE_CITY_KEYS, COMPARE_LABELS } from '@/lib/comparar';

const TECH_ENTRIES = Object.entries(COMPARE_LABELS).filter(([k]) => !COMPARE_CITY_KEYS.has(k));
const CITY_ENTRIES = Object.entries(COMPARE_LABELS).filter(([k]) => COMPARE_CITY_KEYS.has(k));
const CANONICAL_SLUG_SET = new Set(ALL_COMPARE_SLUGS);

const POPULAR_CHIPS = [
  { slug: 'react-vs-angular', label: 'React vs Angular' },
  { slug: 'python-vs-java', label: 'Python vs Java' },
  { slug: 'madrid-vs-barcelona', label: 'Madrid vs Barcelona' },
  { slug: 'madrid-vs-remoto', label: 'Madrid vs Remoto' },
];

export default function CompareBuilder() {
  const router = useRouter();
  const [optionA, setOptionA] = useState('react');
  const [optionB, setOptionB] = useState('angular');

  const handleSwap = () => {
    setOptionA(optionB);
    setOptionB(optionA);
  };

  const handleGo = (e: React.FormEvent) => {
    e.preventDefault();
    if (!optionA || !optionB || optionA === optionB) return;
    const directSlug = `${optionA}-vs-${optionB}`;
    const reversedSlug = `${optionB}-vs-${optionA}`;
    // R3-M05-025: Evitar URLs invertidas duplicadas cuando existe el par canónico
    const targetSlug =
      !CANONICAL_SLUG_SET.has(directSlug) && CANONICAL_SLUG_SET.has(reversedSlug)
        ? reversedSlug
        : directSlug;
    router.push(`/comparar/${targetSlug}`);
  };

  return (
    <form
      onSubmit={handleGo}
      className="ledger-card p-5 bg-[var(--bg-canvas)] border-[var(--border-accent)] space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--accent-primary)]">
          Constructor interactivo A vs B
        </span>
        <span className="font-mono text-[12px] text-[var(--text-muted)]">
          +250 combinaciones disponibles
        </span>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
        <div className="sm:col-span-5">
          <label htmlFor="cmp-a" className="sr-only">Opción A</label>
          <select
            id="cmp-a"
            value={optionA}
            onChange={(e) => setOptionA(e.target.value)}
            className="w-full min-h-[44px] px-3 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[14px] text-[var(--text-primary)]"
          >
            <optgroup label="Tecnologías y Stacks">
              {TECH_ENTRIES.map(([k, label]) => (
                <option key={k} value={k}>{label}</option>
              ))}
            </optgroup>
            <optgroup label="Ciudades y Remoto">
              {CITY_ENTRIES.map(([k, label]) => (
                <option key={k} value={k}>{label}</option>
              ))}
            </optgroup>
          </select>
        </div>
        <div className="sm:col-span-1 flex justify-center">
          <button
            type="button"
            onClick={handleSwap}
            title="Intercambiar opciones"
            aria-label="Intercambiar opción A y opción B"
            className="min-w-[44px] min-h-[44px] rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--accent-primary)] hover:border-[var(--accent-primary)] font-mono text-[15px] cursor-pointer"
          >
            ⇄
          </button>
        </div>
        <div className="sm:col-span-4">
          <label htmlFor="cmp-b" className="sr-only">Opción B</label>
          <select
            id="cmp-b"
            value={optionB}
            onChange={(e) => setOptionB(e.target.value)}
            className="w-full min-h-[44px] px-3 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[14px] text-[var(--text-primary)]"
          >
            <optgroup label="Tecnologías y Stacks">
              {TECH_ENTRIES.map(([k, label]) => (
                <option key={k} value={k}>{label}</option>
              ))}
            </optgroup>
            <optgroup label="Ciudades y Remoto">
              {CITY_ENTRIES.map(([k, label]) => (
                <option key={k} value={k}>{label}</option>
              ))}
            </optgroup>
          </select>
        </div>
        <div className="sm:col-span-2">
          <button
            type="submit"
            disabled={optionA === optionB}
            className="btn-primary w-full min-h-[44px] text-[13px] disabled:opacity-50 cursor-pointer"
          >
            Comparar →
          </button>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <span className="font-mono text-[11px] uppercase text-[var(--text-muted)]">Populares:</span>
        {POPULAR_CHIPS.map((chip) => (
          <Link
            key={chip.slug}
            href={`/comparar/${chip.slug}`}
            className="px-2.5 py-1 rounded-[var(--r-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[12px] text-[var(--text-secondary)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)] transition-colors"
          >
            {chip.label}
          </Link>
        ))}
      </div>
      {optionA === optionB && (
        <p className="text-[12px] text-[var(--status-amber)] m-0">
          Elige dos opciones distintas para generar la comparativa.
        </p>
      )}
    </form>
  );
}
