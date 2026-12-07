'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { getQuiz } from '@/lib/test-nivel';
import Breadcrumbs from '@/components/Breadcrumbs';

export default function TestRunnerPage() {
  const params = useParams();
  const tech = typeof params.tech === 'string' ? params.tech : 'python';
  const quiz = getQuiz(tech);

  const [selectedAnswers, setSelectedAnswers] = useState<Record<number, number>>({});
  const [submitted, setSubmitted] = useState(false);

  if (!quiz) {
    return (
      <main className="min-h-screen bg-[var(--bg-canvas)] py-16 px-4 text-center">
        <h1 className="text-2xl font-medium text-[var(--text-primary)] mb-4">Test no encontrado</h1>
        <Link href="/test-nivel" className="link-arrow text-[14px] font-medium">
          &larr; Volver al catálogo de tests
        </Link>
      </main>
    );
  }

  const handleSelectOption = (questionId: number, optionIdx: number) => {
    if (submitted) return;
    setSelectedAnswers(prev => ({ ...prev, [questionId]: optionIdx }));
  };

  const calculateScore = () => {
    let score = 0;
    quiz.questions.forEach(q => {
      if (selectedAnswers[q.id] === q.correctAnswer) score++;
    });
    return score;
  };

  const score = calculateScore();
  const total = quiz.questions.length;
  const percentage = Math.round((score / total) * 100);

  let levelText = 'Junior';
  let levelColor = 'text-[var(--status-emerald)]';
  if (percentage >= 80) {
    levelText = 'Senior';
    levelColor = 'text-[var(--accent-primary)]';
  } else if (percentage >= 50) {
    levelText = 'Mid / Intermedio';
    levelColor = 'text-[var(--status-amber)]';
  }

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] pb-16">
      {/* Operate Header */}
      <header className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] pt-[calc(var(--nav)+24px)] pb-8">
        <div className="wrap max-w-3xl space-y-4">
          <Breadcrumbs items={[
            { label: 'Inicio', href: '/' },
            { label: 'Tests de Nivel', href: '/test-nivel' },
            { label: quiz.name }
          ]} />
          <div>
            <span className="inline-flex items-center px-3 py-1 rounded-[var(--r-sm)] bg-[var(--accent-tint)] border border-[var(--border-subtle)] text-[var(--accent-primary)] font-mono text-[13px] font-medium uppercase tracking-wider mb-3">
              {quiz.slug}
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
                Has acertado <strong>{score}</strong> de <strong>{total}</strong> preguntas ({percentage}%)
              </p>
            </div>

            <div className="p-4 bg-[var(--bg-canvas)] rounded-[var(--r-md)] border border-[var(--border-subtle)] max-w-sm mx-auto">
              <span className="font-mono text-[13px] text-[var(--text-muted)] font-medium uppercase block mb-1">
                Nivel Técnico Estimado
              </span>
              <strong className={`text-xl font-medium ${levelColor}`}>{levelText}</strong>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-4 pt-2">
              <Link 
                href={`/trabajos/${quiz.jobsSlug}`} 
                className="btn-primary min-h-[44px] px-6 flex items-center text-[14px]"
              >
                Ver Ofertas de Nivel {levelText} &rarr;
              </Link>
              <button 
                onClick={() => { setSubmitted(false); setSelectedAnswers({}); }} 
                className="btn-secondary min-h-[44px] px-6 text-[14px]"
              >
                Repetir Test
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
                    <p className="text-[14px] font-medium text-[var(--text-primary)]">
                      {idx + 1}. {q.question}
                    </p>
                    <p className="text-[13px] text-[var(--text-secondary)]">
                      Tu respuesta:{' '}
                      <strong className={isCorrect ? 'text-[var(--status-emerald)]' : 'text-red-600'}>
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
            {quiz.questions.map((q, idx) => (
              <div key={q.id} className="ledger-card p-6 space-y-4">
                <div className="flex items-start gap-3">
                  <span className="w-7 h-7 rounded-[var(--r-sm)] bg-[var(--accent-tint)] text-[var(--accent-primary)] font-mono font-medium text-[13px] flex items-center justify-center flex-shrink-0 mt-0.5 tabular-nums">
                    {idx + 1}
                  </span>
                  <h2 className="font-medium text-[var(--text-primary)] text-[15px] md:text-base leading-snug">
                    {q.question}
                  </h2>
                </div>

                <div className="space-y-2.5 pl-10">
                  {q.options.map((opt, optIdx) => {
                    const isSelected = selectedAnswers[q.id] === optIdx;
                    return (
                      <button
                        key={optIdx}
                        onClick={() => handleSelectOption(q.id, optIdx)}
                        className={`w-full text-left min-h-[44px] px-4 py-2.5 text-[14px] rounded-[var(--r-md)] border transition-all ${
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
            ))}

            <button
              onClick={() => setSubmitted(true)}
              disabled={Object.keys(selectedAnswers).length < quiz.questions.length}
              className="btn-primary w-full min-h-[48px] text-[15px] disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Finalizar y Ver Resultados
            </button>
          </div>
        )}

      </div>
    </main>
  );
}
