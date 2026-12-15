'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { COMPARE_CITY_KEYS, COMPARE_LABELS } from '@/lib/comparar';

const TECH_ENTRIES = Object.entries(COMPARE_LABELS).filter(([k]) => !COMPARE_CITY_KEYS.has(k));
const CITY_ENTRIES = Object.entries(COMPARE_LABELS).filter(([k]) => COMPARE_CITY_KEYS.has(k));

export default function CompareBuilder() {
  const router = useRouter();
  const [optionA, setOptionA] = useState('react');
  const [optionB, setOptionB] = useState('angular');

  const handleGo = (e: React.FormEvent) => {
    e.preventDefault();
    if (!optionA || !optionB || optionA === optionB) return;
    router.push(`/comparar/${optionA}-vs-${optionB}`);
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
        <div className="sm:col-span-1 text-center font-mono text-[13px] font-semibold text-[var(--text-muted)]">
          VS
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
      {optionA === optionB && (
        <p className="text-[12px] text-[var(--status-amber)] m-0">
          Elige dos opciones distintas para generar la comparativa.
        </p>
      )}
    </form>
  );
}
