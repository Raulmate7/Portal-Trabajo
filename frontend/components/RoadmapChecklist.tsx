'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';

interface RoadmapStep {
  title: string;
  description: string;
  skills: string[];
}

interface RoadmapChecklistProps {
  professionSlug: string;
  steps: RoadmapStep[];
  validationLinks: {
    quizSlug?: string;
    interviewSlug?: string;
    salariesSlug?: string;
    label: string;
  };
}

const STORAGE_KEY = 'portal_roadmap_v1';

export default function RoadmapChecklist({
  professionSlug,
  steps,
  validationLinks,
}: RoadmapChecklistProps) {
  const [completedIndices, setCompletedIndices] = useState<number[]>([]);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Record<string, number[]>;
      const list = parsed?.[professionSlug];
      if (Array.isArray(list)) {
        setCompletedIndices(list.filter((n) => Number.isInteger(n) && n >= 0 && n < steps.length));
      }
    } catch {}
  }, [professionSlug, steps.length]);

  const toggleStep = (idx: number) => {
    setCompletedIndices((prev) => {
      const next = prev.includes(idx) ? prev.filter((i) => i !== idx) : [...prev, idx].sort((a, b) => a - b);
      try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        const parsed = raw ? (JSON.parse(raw) as Record<string, number[]>) : {};
        parsed[professionSlug] = next;
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(parsed));
      } catch {}
      return next;
    });
  };

  const resetProgress = () => {
    setCompletedIndices([]);
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      const parsed = raw ? (JSON.parse(raw) as Record<string, number[]>) : {};
      delete parsed[professionSlug];
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(parsed));
    } catch {}
  };

  const pct = steps.length > 0 ? Math.round((completedIndices.length / steps.length) * 100) : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-medium text-[var(--text-primary)] m-0">
            Ruta de Aprendizaje Detallada
          </h2>
          <p className="text-[12px] text-[var(--text-muted)] m-0 mt-0.5">
            Progreso guardado únicamente en tu navegador (localStorage).
          </p>
        </div>
        <div className="flex items-center gap-3 text-[13px] font-mono">
          <span className="text-[var(--text-secondary)]">
            Progreso: <strong className="text-[var(--accent-primary)] tabular-nums">{completedIndices.length}/{steps.length}</strong> ({pct}%)
          </span>
          {completedIndices.length > 0 && (
            <button
              type="button"
              onClick={resetProgress}
              className="min-h-[36px] px-2.5 py-1 rounded-[var(--r-sm)] border border-[var(--border-subtle)] text-[12px] text-[var(--text-secondary)] hover:border-[var(--status-danger)] hover:text-[var(--status-danger)] transition-colors cursor-pointer"
            >
              Reiniciar progreso
            </button>
          )}
        </div>
      </div>

      <div
        className="h-2 w-full rounded-[var(--r-sm)] bg-[var(--bg-subtle)] overflow-hidden border border-[var(--border-subtle)]"
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={`Avance en la ruta ${validationLinks.label}: ${pct}%`}
      >
        <div
          className="h-full bg-[var(--status-emerald)] transition-all duration-300"
          style={{ width: `${pct}%` }}
        />
      </div>

      <div className="relative border-l border-[var(--border-subtle)] ml-3 pl-6 space-y-6">
        {steps.map((step, idx) => {
          const isDone = completedIndices.includes(idx);
          return (
            <div key={idx} id={`step-${idx + 1}`} className="relative">
              <button
                type="button"
                onClick={() => toggleStep(idx)}
                aria-pressed={isDone}
                aria-label={isDone ? `Marcar paso ${idx + 1} como pendiente` : `Marcar paso ${idx + 1} como completado`}
                className="absolute -left-[46px] -top-1 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]"
              >
                <span
                  className={`w-6 h-6 rounded-[var(--r-sm)] font-mono font-medium flex items-center justify-center text-[13px] tabular-nums transition-colors ${
                    isDone
                      ? 'bg-[var(--status-emerald)] text-[var(--accent-ink)]'
                      : 'bg-[var(--accent-primary)] text-[var(--accent-ink)] hover:opacity-90'
                  }`}
                >
                  {isDone ? '✓' : idx + 1}
                </span>
              </button>

              <div
                className={`ledger-card p-5 transition-colors ${
                  isDone ? 'bg-[var(--status-emerald-tint)]/30 border-[var(--border-featured)]' : 'bg-[var(--bg-surface)]'
                }`}
              >
                <div className="flex items-start justify-between gap-3 mb-2">
                  <h3 className={`text-lg font-medium m-0 ${isDone ? 'text-[var(--status-emerald)]' : 'text-[var(--text-primary)]'}`}>
                    {step.title}
                  </h3>
                  <button
                    type="button"
                    onClick={() => toggleStep(idx)}
                    className="shrink-0 text-[12px] font-mono px-2.5 py-1 rounded-[var(--r-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)] transition-colors"
                  >
                    {isDone ? 'Completado' : 'Marcar listo'}
                  </button>
                </div>
                <p className="measure text-[var(--text-secondary)] text-[15px] leading-[1.65] mb-4">{step.description}</p>

                <div className="flex flex-wrap gap-2">
                  {step.skills.map((skill) => (
                    <span
                      key={skill}
                      className="font-mono text-[13px] font-medium bg-[var(--bg-canvas)] text-[var(--text-primary)] border border-[var(--border-subtle)] px-2.5 py-0.5 rounded-[var(--r-sm)]"
                    >
                      {skill}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {(validationLinks.quizSlug || validationLinks.interviewSlug || validationLinks.salariesSlug) && (
        <div className="ledger-card p-4 bg-[var(--bg-surface)] flex flex-wrap items-center justify-between gap-3 text-[13px]">
          <span className="font-medium text-[var(--text-primary)]">
            Valida tu progreso como {validationLinks.label}:
          </span>
          <div className="flex flex-wrap gap-2.5">
            {validationLinks.quizSlug && (
              <Link
                href={`/test-nivel/${validationLinks.quizSlug}`}
                className="px-3 py-1.5 rounded-[var(--r-md)] bg-[var(--accent-tint)] text-[var(--accent-primary)] font-medium hover:underline"
              >
                Test de nivel →
              </Link>
            )}
            {validationLinks.interviewSlug && (
              <Link
                href={`/entrevistas/${validationLinks.interviewSlug}`}
                className="px-3 py-1.5 rounded-[var(--r-md)] border border-[var(--border-subtle)] text-[var(--text-primary)] font-medium hover:border-[var(--accent-primary)]"
              >
                Preguntas de entrevista →
              </Link>
            )}
            {validationLinks.salariesSlug && (
              <Link
                href={`/salarios/${validationLinks.salariesSlug}`}
                className="px-3 py-1.5 rounded-[var(--r-md)] border border-[var(--border-subtle)] text-[var(--text-primary)] font-medium hover:border-[var(--accent-primary)]"
              >
                Ver sueldos reales →
              </Link>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
