'use client';

import React, { useState } from 'react';
import Breadcrumbs from '@/components/Breadcrumbs';
import Link from 'next/link';
import AdBanner from '@/components/AdBanner';

export interface OrientationBranchMetric {
  branch: 'frontend' | 'backend' | 'devops' | 'data';
  median: number;
  p25: number;
  p75: number;
  activeCount: number;
}

type BranchKey = 'frontend' | 'backend' | 'devops' | 'data';
type ExpChoice = 'junior' | 'mid' | 'senior';
type ModeChoice = 'remoto' | 'hibrido' | 'enterprise';

interface QuizAnswerRecord {
  step: number;
  points: Record<BranchKey, number>;
  experiencePref?: ExpChoice;
  workModePref?: ModeChoice;
}

interface QuestionOption {
  text: string;
  points: Record<BranchKey, number>;
  experiencePref?: ExpChoice;
  workModePref?: ModeChoice;
}

interface Question {
  id: number;
  title: string;
  options: QuestionOption[];
}

const QUESTIONS: Question[] = [
  {
    id: 1,
    title: '¿Qué tipo de tareas te resultan más interesantes o te gustaría realizar?',
    options: [
      { text: 'Diseñar interfaces visuales dinámicas, interactividad y optimizar la experiencia de usuario (UX).', points: { frontend: 3, backend: 0, devops: 0, data: 0 } },
      { text: 'Modelar bases de datos, crear APIs seguras, lógicas de negocio e integraciones de sistemas.', points: { frontend: 0, backend: 3, devops: 0, data: 0 } },
      { text: 'Automatizar despliegues, gestionar servidores en la nube (AWS/Azure) y orquestar contenedores (Docker).', points: { frontend: 0, backend: 0, devops: 3, data: 0 } },
      { text: 'Analizar grandes volúmenes de información, entrenar modelos de IA y visualizar tendencias de negocio.', points: { frontend: 0, backend: 0, devops: 0, data: 3 } },
    ],
  },
  {
    id: 2,
    title: 'Si tuvieras que elegir una sintaxis o stack principal, ¿cuál preferirías?',
    options: [
      { text: 'JavaScript o TypeScript (el estándar absoluto de la web moderna).', points: { frontend: 3, backend: 1, devops: 0, data: 0 } },
      { text: 'Python (limpio, legible y líder en Inteligencia Artificial y datos).', points: { frontend: 0, backend: 1, devops: 0, data: 3 } },
      { text: 'Java, C# o Go (robustos, tipados y muy demandados en sistemas backend).', points: { frontend: 0, backend: 3, devops: 0, data: 0 } },
      { text: 'YAML, Terraform, Go o Bash (enfocados en infraestructura y automatización Cloud).', points: { frontend: 0, backend: 0, devops: 3, data: 0 } },
    ],
  },
  {
    id: 3,
    title: '¿Cómo describirías tu forma de resolver problemas?',
    options: [
      { text: 'Me gusta ver el impacto visual inmediato de mi código y cómo interactúa el usuario con él.', points: { frontend: 3, backend: 0, devops: 0, data: 0 } },
      { text: 'Prefiero enfocarme en lógica de negocio, rendimiento de consultas y flujos de APIs.', points: { frontend: 0, backend: 3, devops: 0, data: 1 } },
      { text: 'Me motiva encontrar patrones estadísticos, limpiar datos y construir métricas fiables.', points: { frontend: 0, backend: 0, devops: 0, data: 3 } },
      { text: 'Me apasiona la infraestructura resiliente, CI/CD y asegurar que el sistema nunca se caiga.', points: { frontend: 0, backend: 0, devops: 3, data: 0 } },
    ],
  },
  {
    id: 4,
    title: '¿Cuál es tu nivel de experiencia actual en programación?',
    options: [
      { text: 'Estoy empezando o en formación (Junior / 0–2 años).', points: { frontend: 0, backend: 0, devops: 0, data: 0 }, experiencePref: 'junior' },
      { text: 'Llevo entre 2 y 5 años trabajando activamente (Mid-level).', points: { frontend: 0, backend: 0, devops: 0, data: 0 }, experiencePref: 'mid' },
      { text: 'Llevo más de 5 años liderando desarrollos (Senior / Tech Lead).', points: { frontend: 0, backend: 0, devops: 0, data: 0 }, experiencePref: 'senior' },
    ],
  },
  {
    id: 5,
    title: '¿Qué modalidad de trabajo encaja mejor contigo?',
    options: [
      { text: 'Trabajo 100% remoto con flexibilidad horaria.', points: { frontend: 0, backend: 0, devops: 0, data: 0 }, workModePref: 'remoto' },
      { text: 'Modelo híbrido (combinando oficina y teletrabajo en gran ciudad).', points: { frontend: 0, backend: 0, devops: 0, data: 0 }, workModePref: 'hibrido' },
      { text: 'Entorno enterprise / gran corporación con proyectos críticos de larga duración.', points: { frontend: 0, backend: 0, devops: 0, data: 0 }, workModePref: 'enterprise' },
    ],
  },
];

interface Recommendation {
  key: BranchKey;
  title: string;
  jobsCategorySlug: string;
  metricsKey: BranchKey;
  description: string;
  primaryTech: string;
  testNivelSlug: string;
  convertirseSlug: string;
}

const RECOMMENDATIONS: Record<BranchKey, Recommendation> = {
  frontend: {
    key: 'frontend',
    title: 'Desarrollador/a Frontend (React / TypeScript)',
    jobsCategorySlug: 'frontend',
    metricsKey: 'frontend',
    description:
      'Eres una persona con gran sensibilidad visual e interactiva. Te recomendamos especializarte en React, TypeScript y optimización Core Web Vitals.',
    primaryTech: 'react',
    testNivelSlug: 'react',
    convertirseSlug: 'frontend-developer',
  },
  backend: {
    key: 'backend',
    title: 'Desarrollador/a Backend (Node.js / Python / Java)',
    jobsCategorySlug: 'backend',
    metricsKey: 'backend',
    description:
      'Tu fuerte es la lógica de negocio estructurada, las bases de datos y la arquitectura de APIs. Profundiza en Java Spring Boot, Node.js o Python FastAPI.',
    primaryTech: 'node',
    testNivelSlug: 'node',
    convertirseSlug: 'backend-developer',
  },
  devops: {
    key: 'devops',
    title: 'Ingeniero/a DevOps & Cloud (AWS / Docker / Kubernetes)',
    jobsCategorySlug: 'cloud',
    metricsKey: 'devops',
    description:
      'Te apasiona la estabilidad del sistema, la automatización CI/CD y la nube. AWS, Docker, Terraform y Kubernetes son tu mejor apuesta.',
    primaryTech: 'aws',
    testNivelSlug: 'aws',
    convertirseSlug: 'devops-engineer',
  },
  data: {
    key: 'data',
    title: 'Especialista Data & IA (Python / SQL)',
    jobsCategorySlug: 'data',
    metricsKey: 'data',
    description:
      'Eres analítico/a y disfrutas transformando datos en modelos y decisiones. Domina Python, SQL analítico y pipelines cloud.',
    primaryTech: 'python',
    testNivelSlug: 'python',
    convertirseSlug: 'data-scientist',
  },
};

export default function OrientacionQuizClient({
  metrics,
}: {
  metrics: Record<BranchKey, OrientationBranchMetric>;
}) {
  const [currentStep, setCurrentStep] = useState(0);
  const [history, setHistory] = useState<QuizAnswerRecord[]>([]);
  const [quizFinished, setQuizFinished] = useState(false);

  const handleAnswer = (opt: QuestionOption) => {
    const nextHistory = [
      ...history.slice(0, currentStep),
      {
        step: currentStep,
        points: opt.points,
        experiencePref: opt.experiencePref,
        workModePref: opt.workModePref,
      },
    ];
    setHistory(nextHistory);

    if (currentStep < QUESTIONS.length - 1) {
      setCurrentStep(currentStep + 1);
    } else {
      setQuizFinished(true);
    }
  };

  const handlePrev = () => {
    if (currentStep > 0) {
      setCurrentStep(currentStep - 1);
    }
  };

  const resetQuiz = () => {
    setCurrentStep(0);
    setHistory([]);
    setQuizFinished(false);
  };

  const computeOutcome = () => {
    const totals: Record<BranchKey, number> = { frontend: 0, backend: 0, devops: 0, data: 0 };
    let expPref: ExpChoice = 'mid';
    let modePref: ModeChoice = 'remoto';

    for (const h of history) {
      totals.frontend += h.points.frontend;
      totals.backend += h.points.backend;
      totals.devops += h.points.devops;
      totals.data += h.points.data;
      if (h.experiencePref) expPref = h.experiencePref;
      if (h.workModePref) modePref = h.workModePref;
    }

    const keys: BranchKey[] = ['frontend', 'backend', 'devops', 'data'];
    const maxScore = Math.max(...keys.map((k) => totals[k]));
    const tied = keys.filter((k) => totals[k] === maxScore);
    // Desempate por mayor oferta real activa en MySQL en lugar de orden fijo
    tied.sort((a, b) => (metrics[b]?.activeCount || 0) - (metrics[a]?.activeCount || 0));
    const winnerKey = tied[0] || 'backend';
    const rec = RECOMMENDATIONS[winnerKey];
    const m = metrics[winnerKey];

    const tailoredSalary =
      expPref === 'junior' ? m.p25 : expPref === 'senior' ? m.p75 : m.median;

    const jobsSlug =
      modePref === 'remoto'
        ? `${rec.jobsCategorySlug}-${expPref}-remoto`
        : `${rec.jobsCategorySlug}-${expPref}`;

    return { rec, expPref, modePref, tailoredSalary, jobsSlug, metric: m };
  };

  const breadcrumbItems = [
    { label: 'Inicio', href: '/' },
    { label: 'Orientación Profesional' },
  ];

  const outcome = quizFinished ? computeOutcome() : null;

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] pt-[calc(var(--nav)+24px)] pb-12">
      <div className="wrap max-w-2xl">
        <Breadcrumbs items={breadcrumbItems} />

        <div className="ledger-card bg-[var(--bg-surface)] p-6 md:p-10 mt-4">
          {!quizFinished ? (
            <div>
              <div className="mb-6">
                <div className="flex justify-between font-mono text-[13px] text-[var(--text-muted)] font-medium mb-2 uppercase tabular-nums">
                  <span>Pregunta {currentStep + 1} de {QUESTIONS.length}</span>
                  <span>{Math.round((currentStep / QUESTIONS.length) * 100)}% Completado</span>
                </div>
                <div className="w-full bg-[var(--bg-subtle)] h-2 rounded-full overflow-hidden">
                  <div
                    className="bg-[var(--accent-primary)] h-full transition-all duration-300"
                    style={{ width: `${((currentStep + 1) / QUESTIONS.length) * 100}%` }}
                  />
                </div>
              </div>

              <h1 className="text-xl md:text-2xl font-medium text-[var(--text-primary)] mb-6 leading-tight">
                {QUESTIONS[currentStep].title}
              </h1>

              <div className="space-y-3">
                {QUESTIONS[currentStep].options.map((option, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleAnswer(option)}
                    className="w-full text-left min-h-[48px] p-4 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:border-[var(--accent-primary)] hover:bg-[var(--accent-tint)] transition-colors font-medium text-[14px] text-[var(--text-primary)] flex items-center gap-3 group cursor-pointer"
                  >
                    <span className="flex-shrink-0 flex items-center justify-center w-7 h-7 rounded-[var(--r-sm)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] group-hover:bg-[var(--accent-primary)] group-hover:text-white font-mono font-medium text-[13px] transition-colors">
                      {String.fromCharCode(65 + idx)}
                    </span>
                    <span>{option.text}</span>
                  </button>
                ))}
              </div>

              {currentStep > 0 && (
                <div className="mt-6 pt-4 border-t border-[var(--border-subtle)]">
                  <button
                    type="button"
                    onClick={handlePrev}
                    className="text-[13px] font-mono text-[var(--text-secondary)] hover:text-[var(--accent-primary)] cursor-pointer"
                  >
                    ← Pregunta anterior
                  </button>
                </div>
              )}
            </div>
          ) : outcome ? (
            <div className="text-center space-y-6">
              <span className="inline-flex items-center px-3 py-1 rounded-[var(--r-sm)] bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] font-mono text-[13px] font-medium uppercase tracking-wider">
                Perfil {outcome.expPref.toUpperCase()} · Modalidad {outcome.modePref}
              </span>
              <h2 className="text-2xl md:text-3xl font-medium text-[var(--text-primary)] leading-tight">
                Tu perfil recomendado
              </h2>

              <div className="bg-[var(--bg-canvas)] rounded-[var(--r-lg)] border border-[var(--border-subtle)] p-6 max-w-lg mx-auto space-y-2">
                <h3 className="text-lg md:text-xl font-medium text-[var(--text-primary)]">
                  {outcome.rec.title}
                </h3>
                <p className="text-2xl font-medium font-mono tabular-nums text-[var(--accent-primary)]">
                  Sueldo estimado ({outcome.expPref}): {outcome.tailoredSalary.toLocaleString('es-ES')} € /año
                </p>
                <p className="font-mono text-[12px] text-[var(--text-muted)]">
                  Horquilla P25–P75: {outcome.metric.p25.toLocaleString('es-ES')} € – {outcome.metric.p75.toLocaleString('es-ES')} € ·{' '}
                  {outcome.metric.activeCount > 0 ? `${outcome.metric.activeCount} ofertas activas reales` : 'Mercado España 2026'}
                </p>
                <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed pt-2">
                  {outcome.rec.description}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-lg mx-auto text-left">
                <Link
                  href={`/trabajos/${outcome.jobsSlug}`}
                  className="ledger-card ledger-card-interactive p-4 flex flex-col justify-between"
                >
                  <div>
                    <span className="font-medium text-[14px] text-[var(--text-primary)] block">Ver Ofertas ({outcome.expPref})</span>
                    <span className="text-[13px] text-[var(--text-secondary)] mt-0.5 block">Vacantes filtradas para tu perfil y modalidad</span>
                  </div>
                  <span className="link-arrow text-[13px] font-medium mt-3 block">/trabajos/{outcome.jobsSlug} →</span>
                </Link>

                <Link
                  href={`/salarios/${outcome.rec.primaryTech}?experience=${outcome.expPref}`}
                  className="ledger-card ledger-card-interactive p-4 flex flex-col justify-between"
                >
                  <div>
                    <span className="font-medium text-[14px] text-[var(--text-primary)] block">Estadísticas Salariales</span>
                    <span className="text-[13px] text-[var(--text-secondary)] mt-0.5 block">Percentiles reales en España</span>
                  </div>
                  <span className="link-arrow text-[13px] font-medium mt-3 block">Ver salarios →</span>
                </Link>

                <Link
                  href={`/test-nivel/${outcome.rec.testNivelSlug}`}
                  className="ledger-card ledger-card-interactive p-4 flex flex-col justify-between"
                >
                  <div>
                    <span className="font-medium text-[14px] text-[var(--text-primary)] block">Medir tu Nivel Real</span>
                    <span className="text-[13px] text-[var(--text-secondary)] mt-0.5 block">Quiz técnico cronometrado</span>
                  </div>
                  <span className="link-arrow text-[13px] font-medium mt-3 block">Hacer Test de Nivel →</span>
                </Link>

                <Link
                  href={`/convertirse-en/${outcome.rec.convertirseSlug}`}
                  className="ledger-card ledger-card-interactive p-4 flex flex-col justify-between"
                >
                  <div>
                    <span className="font-medium text-[14px] text-[var(--text-primary)] block">Hoja de Ruta de Carrera</span>
                    <span className="text-[13px] text-[var(--text-secondary)] mt-0.5 block">Habilidades clave y transición</span>
                  </div>
                  <span className="link-arrow text-[13px] font-medium mt-3 block">Ver guía →</span>
                </Link>
              </div>

              <div className="my-6">
                <AdBanner variant="multiplex" tech={outcome.rec.jobsCategorySlug} />
              </div>

              <div className="pt-4 flex flex-col sm:flex-row gap-3 justify-center">
                <button
                  onClick={resetQuiz}
                  className="btn-secondary min-h-[44px] px-6 text-[14px] cursor-pointer"
                >
                  Repetir Test
                </button>
                <Link href="/" className="btn-primary min-h-[44px] inline-flex items-center justify-center px-6 text-[14px]">
                  Volver al Inicio
                </Link>
              </div>
            </div>
          ) : null}
        </div>

        <div className="mt-8">
          <AdBanner variant="inline" />
        </div>
      </div>
    </main>
  );
}
