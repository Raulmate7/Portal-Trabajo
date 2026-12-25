'use client';

import { useEffect, useState } from 'react';

interface PracticeControlsProps {
  techSlug: string;
  questionIds: Array<{ id: string; level: 'junior' | 'mid' | 'senior' }>;
}

const STORAGE_KEY = 'portal_interview_mastered_v1';

/**
 * M05-022: Control cliente progresivo sobre los <details> SSR de /entrevistas/[tech]:
 * - Filtro por nivel (Todas / Junior / Mid / Senior) ocultando nodos no coincidentes sin eliminar SSR HTML
 * - Botón Expandir / Colapsar todas
 * - Seguimiento de preguntas dominadas en localStorage + barra de progreso
 */
export default function InterviewPracticeControls({
  techSlug,
  questionIds,
}: PracticeControlsProps) {
  const [levelFilter, setLevelFilter] = useState<'all' | 'junior' | 'mid' | 'senior'>('all');
  const [practiceMode, setPracticeMode] = useState(false);
  const [mastered, setMastered] = useState<string[]>([]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed[techSlug])) {
          setMastered(parsed[techSlug]);
        }
      }
    } catch {}
  }, [techSlug]);

  useEffect(() => {
    for (const q of questionIds) {
      const el = document.getElementById(`q-wrap-${q.id}`);
      if (!el) continue;
      const show = levelFilter === 'all' || q.level === levelFilter;
      el.style.display = show ? '' : 'none';
    }
  }, [levelFilter, questionIds]);

  const toggleAllDetails = (open: boolean) => {
    for (const q of questionIds) {
      const det = document.getElementById(`q-${q.id}`) as HTMLDetailsElement | null;
      if (det) det.open = open;
    }
  };

  const toggleMastered = (qId: string) => {
    const next = mastered.includes(qId)
      ? mastered.filter((id) => id !== qId)
      : [...mastered, qId];
    setMastered(next);
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      parsed[techSlug] = next;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(parsed));
    } catch {}
  };

  const progressPct = questionIds.length > 0 ? Math.round((mastered.length / questionIds.length) * 100) : 0;

  return (
    <div className="ledger-card p-4 bg-[var(--bg-surface)] space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {([
            { id: 'all', label: 'Todas' },
            { id: 'junior', label: 'Junior' },
            { id: 'mid', label: 'Mid' },
            { id: 'senior', label: 'Senior' },
          ] as const).map((pill) => (
            <button
              key={pill.id}
              type="button"
              onClick={() => setLevelFilter(pill.id)}
              className={`px-3 py-1 rounded-[var(--r-sm)] font-mono text-[12px] font-medium border cursor-pointer transition-colors ${
                levelFilter === pill.id
                  ? 'bg-[var(--accent-primary)] border-[var(--accent-primary)] text-white'
                  : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--accent-primary)]'
              }`}
            >
              {pill.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 font-mono text-[12px]">
          <button
            type="button"
            onClick={() => toggleAllDetails(true)}
            className="px-2.5 py-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            Expandir todas
          </button>
          <button
            type="button"
            onClick={() => toggleAllDetails(false)}
            className="px-2.5 py-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            Colapsar
          </button>
          <button
            type="button"
            onClick={() => setPracticeMode((m) => !m)}
            className={`px-2.5 py-1 rounded border cursor-pointer ${
              practiceMode
                ? 'border-[var(--status-emerald)] bg-[var(--status-emerald-tint)] text-[var(--status-emerald)]'
                : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]'
            }`}
          >
            {practiceMode ? '✓ Modo autoevaluación' : 'Modo autoevaluación'}
          </button>
        </div>
      </div>

      {practiceMode && (
        <div className="pt-2 border-t border-[var(--border-subtle)] space-y-2">
          <div className="flex justify-between font-mono text-[12px] text-[var(--text-muted)]">
            <span>Progreso de repaso</span>
            <span>{mastered.length}/{questionIds.length} dominadas ({progressPct}%)</span>
          </div>
          <div className="w-full h-2 rounded-full bg-[var(--bg-subtle)] overflow-hidden">
            <div className="h-full bg-[var(--status-emerald)] transition-all" style={{ width: `${progressPct}%` }} />
          </div>
          <div className="flex flex-wrap gap-1.5 pt-1">
            {questionIds
              .filter((q) => levelFilter === 'all' || q.level === levelFilter)
              .map((q, idx) => {
                const isDone = mastered.includes(q.id);
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => toggleMastered(q.id)}
                    className={`px-2 py-0.5 rounded font-mono text-[11px] border cursor-pointer ${
                      isDone
                        ? 'bg-[var(--status-emerald-tint)] border-[var(--status-emerald)]/40 text-[var(--status-emerald)]'
                        : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-muted)]'
                    }`}
                  >
                    {isDone ? `✓ #${idx + 1} Dominada` : `#${idx + 1} Repasar`}
                  </button>
                );
              })}
          </div>
        </div>
      )}
    </div>
  );
}
