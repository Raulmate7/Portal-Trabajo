'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { computeWeightedQuizScore, type TechQuiz } from '@/lib/test-nivel';
import { BASE_URL } from '@/lib/constants';
import Breadcrumbs from '@/components/Breadcrumbs';
import { QUIZ_STORAGE_KEY } from '@/components/TestNivelCatalogBadges';

export default function TestRunnerClient({ quiz }: { quiz: TechQuiz }) {
  const [selectedAnswers, setSelectedAnswers] = useState<Record<number, number>>({});
  const [submitted, setSubmitted] = useState(false);
  const [viewMode, setViewMode] = useState<'step' | 'all'>('step');
  const [stepIdx, setStepIdx] = useState(0);
  const [timedMode, setTimedMode] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(quiz.timeMinutes * 60);
  const [copiedLink, setCopiedLink] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setSecondsLeft(quiz.timeMinutes * 60);
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, [quiz]);

  // R3-M05-026: Solo decrementar segundos dentro del interval; submit se dispara en efecto separado
  useEffect(() => {
    if (!timedMode || submitted) return;
    const id = setInterval(() => {
      setSecondsLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(id);
  }, [timedMode, submitted]);

  useEffect(() => {
    if (timedMode && secondsLeft === 0 && !submitted) {
      setSubmitted(true);
    }
  }, [timedMode, secondsLeft, submitted]);

  useEffect(() => {
    if (!submitted) return;
    const score = computeWeightedQuizScore(quiz, selectedAnswers);
    try {
      const existingRaw = localStorage.getItem(QUIZ_STORAGE_KEY);
      const existing = existingRaw ? JSON.parse(existingRaw) : {};
      existing[quiz.slug] = {
        slug: quiz.slug,
        levelText: score.levelText,
        levelSlug: score.levelSlug,
        percentage: score.percentage,
        completedAt: new Date().toISOString(),
      };
      localStorage.setItem(QUIZ_STORAGE_KEY, JSON.stringify(existing));
    } catch {}
  }, [submitted, quiz, selectedAnswers]);

  const handleSelectOption = (questionId: number, optionIdx: number) => {
    if (submitted) return;
    setSelectedAnswers((prev) => ({ ...prev, [questionId]: optionIdx }));
  };

  const result = computeWeightedQuizScore(quiz, selectedAnswers);
  const answeredCount = Object.keys(selectedAnswers).length;
  const progressPct = Math.round((answeredCount / quiz.questions.length) * 100);
  const missingIndices = quiz.questions
    .map((q, idx) => (selectedAnswers[q.id] === undefined ? idx : -1))
    .filter((i) => i >= 0);

  const levelColor =
    result.levelSlug === 'senior'
      ? 'text-[var(--accent-primary)]'
      : result.levelSlug === 'mid'
      ? 'text-[var(--status-amber)]'
      : 'text-[var(--status-emerald)]';

  const jobsFilterHref = `/trabajos/${quiz.jobsSlug}-${result.levelSlug}`;
  const salaryFilterHref = `/salarios/${quiz.salariesSlug || quiz.jobsSlug}?experience=${result.levelSlug}`;
  const interviewHref = `/entrevistas/${quiz.slug}`;
  const shareUrl = `${BASE_URL}/test-nivel/${quiz.slug}?level=${encodeURIComponent(result.levelSlug)}&pct=${encodeURIComponent(String(result.percentage))}`;
  const badgeOgUrl = `/api/og/test-nivel?tech=${encodeURIComponent(quiz.slug)}&level=${encodeURIComponent(result.levelSlug)}&pct=${encodeURIComponent(String(result.percentage))}`;
  const shareText = `He obtenido nivel ${result.levelText} (${result.percentage}%) en el ${quiz.name} de Portal Trabajo IT.`;

  const minsFmt = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const secsFmt = String(secondsLeft % 60).padStart(2, '0');

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] pb-16">
      <header className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] pt-[calc(var(--nav)+24px)] pb-8">
        <div className="wrap max-w-3xl space-y-4">
          <Breadcrumbs
            items={[
              { label: 'Inicio', href: '/' },
              { label: 'Tests de Nivel', href: '/test-nivel' },
              { label: quiz.name },
            ]}
          />
          <div>
            <span className="inline-flex items-center px-3 py-1 rounded-[var(--r-sm)] bg-[var(--accent-tint)] border border-[var(--border-subtle)] text-[var(--accent-primary)] font-mono text-[13px] font-medium uppercase tracking-wider mb-3">
              {quiz.slug} · {quiz.questions.length} preguntas ponderadas
            </span>
            <h1 className="text-3xl font-medium text-[var(--text-primary)] mb-2">{quiz.name}</h1>
            <p className="text-[var(--text-secondary)] text-[15px]">{quiz.description}</p>
          </div>
        </div>
      </header>

      <div className="wrap max-w-3xl py-8 space-y-6">
        {submitted ? (
          <div className="ledger-card p-8 text-center space-y-6">
            <div>
              <h2 className="text-2xl font-medium text-[var(--text-primary)]">Test Completado</h2>
              <p className="text-[var(--text-secondary)] text-[14px] mt-1 font-mono tabular-nums">
                Aciertos: <strong>{result.correctCount}</strong>/{result.totalCount} · Puntuación ponderada:{' '}
                <strong>{result.earnedPoints}</strong>/{result.maxPoints} pts ({result.percentage}%)
              </p>
            </div>

            <div className="p-4 bg-[var(--bg-canvas)] rounded-[var(--r-md)] border border-[var(--border-subtle)] max-w-sm mx-auto">
              <span className="font-mono text-[13px] text-[var(--text-muted)] font-medium uppercase block mb-1">
                Nivel Técnico Estimado
              </span>
              <strong className={`text-xl font-medium ${levelColor}`}>{result.levelText}</strong>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <Link href={jobsFilterHref} className="btn-primary min-h-[44px] px-5 flex items-center text-[14px]">
                Ver Ofertas {quiz.slug.toUpperCase()} {result.levelSlug} →
              </Link>
              <Link href={salaryFilterHref} className="btn-secondary min-h-[44px] px-5 flex items-center text-[14px]">
                Salarios ({result.levelSlug}) →
              </Link>
              <Link href={interviewHref} className="btn-secondary min-h-[44px] px-4 flex items-center text-[14px]">
                Preguntas de Entrevista →
              </Link>
              <a
                href={badgeOgUrl}
                download={`insignia-${quiz.slug}-${result.levelSlug}.png`}
                className="btn-secondary min-h-[44px] px-4 flex items-center text-[14px]"
              >
                Descargar insignia PNG
              </a>
              <button
                type="button"
                onClick={() => {
                  setSubmitted(false);
                  setSelectedAnswers({});
                  setStepIdx(0);
                  setSecondsLeft(quiz.timeMinutes * 60);
                }}
                className="btn-secondary min-h-[44px] px-4 text-[14px] cursor-pointer"
              >
                Repetir Test
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
              <a
                href={`https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(shareUrl)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-1.5 rounded-[var(--r-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[12px] font-mono text-[var(--text-secondary)] hover:border-[var(--accent-primary)]"
              >
                LinkedIn
              </a>
              <a
                href={`https://wa.me/?text=${encodeURIComponent(`${shareText} ${shareUrl}`)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-1.5 rounded-[var(--r-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[12px] font-mono text-[var(--text-secondary)] hover:border-[var(--accent-primary)]"
              >
                WhatsApp
              </a>
              <a
                href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(shareUrl)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-1.5 rounded-[var(--r-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[12px] font-mono text-[var(--text-secondary)] hover:border-[var(--accent-primary)]"
              >
                X / Twitter
              </a>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(`${shareText} ${shareUrl}`);
                    setCopiedLink(true);
                    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
                    copyTimerRef.current = setTimeout(() => setCopiedLink(false), 2000);
                  } catch {}
                }}
                className="px-3 py-1.5 rounded-[var(--r-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[12px] font-mono text-[var(--text-secondary)] hover:border-[var(--accent-primary)] cursor-pointer"
              >
                {copiedLink ? 'Copiado ✓' : 'Copiar resultado'}
              </button>
            </div>

            <div className="text-left pt-6 border-t border-[var(--border-subtle)] space-y-4">
              <h3 className="text-lg font-medium text-[var(--text-primary)]">Revisión de Respuestas</h3>
              {quiz.questions.map((q, idx) => {
                const chosen = selectedAnswers[q.id];
                const isCorrect = chosen === q.correctAnswer;
                return (
                  <div
                    key={q.id}
                    className={`p-4 rounded-[var(--r-md)] border ${
                      isCorrect
                        ? 'bg-[var(--status-emerald-tint)]/30 border-[var(--status-emerald)]/30'
                        : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)]'
                    } space-y-1.5`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[14px] font-medium text-[var(--text-primary)]">
                        {idx + 1}. {q.question}
                      </p>
                      <span className="font-mono text-[11px] uppercase px-2 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-muted)]">
                        {q.difficulty} · {q.weight}x
                      </span>
                    </div>
                    <p className="text-[13px] text-[var(--text-secondary)]">
                      Tu respuesta:{' '}
                      <strong className={isCorrect ? 'text-[var(--status-emerald)]' : 'text-[var(--status-danger)]'}>
                        {q.options[chosen] ?? 'Sin responder'}
                      </strong>
                      {!isCorrect && (
                        <>
                          {' · '}Correcta: <strong className="text-[var(--status-emerald)]">{q.options[q.correctAnswer]}</strong>
                        </>
                      )}
                    </p>
                    <p className="text-[13px] text-[var(--text-muted)] leading-relaxed">{q.explanation}</p>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            <div className="ledger-card p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="inline-flex rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-0.5 text-[12px] font-mono">
                  <button
                    type="button"
                    onClick={() => setViewMode('step')}
                    className={`px-3 py-1 rounded-[var(--r-sm)] cursor-pointer ${
                      viewMode === 'step' ? 'bg-[var(--accent-primary)] text-[var(--accent-ink)]' : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    Paso a paso
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('all')}
                    className={`px-3 py-1 rounded-[var(--r-sm)] cursor-pointer ${
                      viewMode === 'all' ? 'bg-[var(--accent-primary)] text-[var(--accent-ink)]' : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    Vista completa
                  </button>
                </div>

                <div className="flex items-center gap-3 font-mono text-[12px]">
                  <button
                    type="button"
                    onClick={() => setTimedMode((t) => !t)}
                    className={`px-2.5 py-1 rounded border cursor-pointer ${
                      timedMode
                        ? 'border-[var(--accent-primary)] bg-[var(--accent-tint)] text-[var(--accent-primary)]'
                        : 'border-[var(--border-subtle)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {timedMode ? `⏱ ${minsFmt}:${secsFmt}` : '⏱ Activar cronómetro'}
                  </button>
                  <span className="text-[var(--text-muted)] tabular-nums">
                    {answeredCount}/{quiz.questions.length} respondidas
                  </span>
                </div>
              </div>
              <div className="w-full h-2 rounded-full bg-[var(--bg-subtle)] overflow-hidden">
                <div className="h-full bg-[var(--accent-primary)] transition-all duration-200" style={{ width: `${progressPct}%` }} />
              </div>

              {/* R3-M05-026: Indicadores clicables #1 #2 ... de preguntas respondidas/pendientes */}
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Navegación de preguntas">
                {quiz.questions.map((q, i) => {
                  const isAnswered = selectedAnswers[q.id] !== undefined;
                  const isCurrent = viewMode === 'step' && stepIdx === i;
                  return (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => {
                        setViewMode('step');
                        setStepIdx(i);
                      }}
                      aria-label={`Pregunta ${i + 1}${isAnswered ? ' (respondida)' : ' (pendiente)'}`}
                      className={`min-w-[36px] min-h-[36px] px-2 rounded-[var(--r-sm)] font-mono text-[12px] border cursor-pointer transition-colors ${
                        isCurrent
                          ? 'bg-[var(--accent-primary)] text-[var(--accent-ink)] border-[var(--accent-primary)]'
                          : isAnswered
                          ? 'bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] border-[var(--status-emerald)]/30'
                          : 'bg-[var(--bg-canvas)] text-[var(--text-muted)] border-[var(--border-subtle)] hover:border-[var(--accent-primary)]'
                      }`}
                    >
                      #{i + 1}
                    </button>
                  );
                })}
              </div>
            </div>

            {(viewMode === 'step' ? [quiz.questions[stepIdx]] : quiz.questions).map((q, localIdx) => {
              const idx = viewMode === 'step' ? stepIdx : localIdx;
              return (
                <div key={q.id} className="ledger-card p-6 space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <span className="w-7 h-7 rounded-[var(--r-sm)] bg-[var(--accent-tint)] text-[var(--accent-primary)] font-mono font-medium text-[13px] flex items-center justify-center flex-shrink-0 mt-0.5 tabular-nums">
                        {idx + 1}
                      </span>
                      <h2 className="font-medium text-[var(--text-primary)] text-[15px] md:text-base leading-snug">
                        {q.question}
                      </h2>
                    </div>
                    <span className="font-mono text-[11px] uppercase px-2 py-0.5 rounded bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-muted)] shrink-0">
                      {q.difficulty} · {q.weight}x
                    </span>
                  </div>

                  <div className="space-y-2.5 pl-10">
                    {q.options.map((opt, optIdx) => {
                      const isSelected = selectedAnswers[q.id] === optIdx;
                      return (
                        <button
                          key={optIdx}
                          type="button"
                          onClick={() => handleSelectOption(q.id, optIdx)}
                          className={`w-full text-left min-h-[44px] px-4 py-2.5 text-[14px] rounded-[var(--r-md)] border transition-all cursor-pointer ${
                            isSelected
                              ? 'bg-[var(--accent-tint)] border-[var(--accent-primary)] text-[var(--accent-primary)] font-medium'
                              : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--text-muted)]'
                          }`}
                        >
                          {opt}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}

            {viewMode === 'step' ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
                    disabled={stepIdx === 0}
                    className="btn-secondary min-h-[44px] px-5 text-[14px] disabled:opacity-40 cursor-pointer"
                  >
                    ← Anterior
                  </button>
                  {stepIdx < quiz.questions.length - 1 ? (
                    <button
                      type="button"
                      onClick={() => setStepIdx((i) => Math.min(quiz.questions.length - 1, i + 1))}
                      className="btn-primary min-h-[44px] px-6 text-[14px] cursor-pointer"
                    >
                      Siguiente →
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setSubmitted(true)}
                      disabled={answeredCount < quiz.questions.length}
                      className="btn-primary min-h-[44px] px-6 text-[14px] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                    >
                      Finalizar y Ver Resultados
                    </button>
                  )}
                </div>
                {missingIndices.length > 0 && stepIdx === quiz.questions.length - 1 && (
                  <p className="text-[12px] text-[var(--status-amber)] text-right m-0 font-mono">
                    Pendientes sin responder: {missingIndices.map((i) => `#${i + 1}`).join(', ')}
                  </p>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => setSubmitted(true)}
                  disabled={answeredCount < quiz.questions.length}
                  className="btn-primary w-full min-h-[48px] text-[15px] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  Finalizar y Ver Resultados
                </button>
                {missingIndices.length > 0 && (
                  <p className="text-[12px] text-[var(--status-amber)] text-center m-0 font-mono">
                    Pendientes sin responder: {missingIndices.map((i) => `#${i + 1}`).join(', ')}
                  </p>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
