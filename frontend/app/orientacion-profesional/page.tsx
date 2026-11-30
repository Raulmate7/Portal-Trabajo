"use client";
import React, { useState } from 'react';
import Breadcrumbs from '@/components/Breadcrumbs';
import Link from 'next/link';
import AdBanner from '@/components/AdBanner';

interface Question {
  id: number;
  title: string;
  options: {
    text: string;
    points: { frontend: number; backend: number; devops: number; data: number };
  }[];
}

const QUESTIONS: Question[] = [
  {
    id: 1,
    title: "¿Qué tipo de tareas te resultan más interesantes o te gustaría realizar?",
    options: [
      { text: "Diseñar interfaces visuales dinámicas, interactividad y optimizar la experiencia de usuario (UX).", points: { frontend: 3, backend: 0, devops: 0, data: 0 } },
      { text: "Modelar bases de datos, crear APIs seguras, lógicas de negocio e integraciones de sistemas.", points: { frontend: 0, backend: 3, devops: 0, data: 0 } },
      { text: "Automatizar despliegues, gestionar servidores en la nube (AWS/Azure) y orquestar contenedores (Docker).", points: { frontend: 0, backend: 0, devops: 3, data: 0 } },
      { text: "Analizar grandes volúmenes de información, entrenar modelos de IA y visualizar tendencias de negocio.", points: { frontend: 0, backend: 0, devops: 0, data: 3 } }
    ]
  },
  {
    id: 2,
    title: "Si tuvieras que elegir una sintaxis de lenguaje para especializarte, ¿cuál preferirías?",
    options: [
      { text: "JavaScript o TypeScript (el estándar absoluto de la web moderna).", points: { frontend: 3, backend: 1, devops: 0, data: 0 } },
      { text: "Python (limpio, legible y rey indiscutible de la inteligencia artificial).", points: { frontend: 0, backend: 1, devops: 0, data: 3 } },
      { text: "Java, C# o PHP (robustos, estructurados y muy demandados por corporaciones).", points: { frontend: 0, backend: 3, devops: 0, data: 0 } },
      { text: "YAML, Go o Bash (enfocados en configuración, rendimiento y automatización de sistemas).", points: { frontend: 0, backend: 0, devops: 3, data: 0 } }
    ]
  },
  {
    id: 3,
    title: "¿Cómo describirías tu forma de resolver problemas?",
    options: [
      { text: "Me gusta ver el impacto visual inmediato de mi código y cómo interactúa el usuario con él.", points: { frontend: 3, backend: 0, devops: 0, data: 0 } },
      { text: "Prefiero enfocarme en la lógica matemática pura, eficiencia de consultas y flujos de información invisibles.", points: { frontend: 0, backend: 2, devops: 0, data: 2 } },
      { text: "Me apasiona la infraestructura resiliente, la automatización y asegurar que el sistema nunca se caiga.", points: { frontend: 0, backend: 0, devops: 3, data: 0 } }
    ]
  },
  {
    id: 4,
    title: "¿Cuál es tu nivel de experiencia en programación?",
    options: [
      { text: "Estoy empezando o en formación (Junior / Sin Experiencia profesional).", points: { frontend: 1, backend: 1, devops: 1, data: 1 } },
      { text: "Llevo entre 2 y 5 años trabajando activamente (Mid-level).", points: { frontend: 1, backend: 1, devops: 1, data: 1 } },
      { text: "Llevo más de 5 años liderando desarrollos (Senior / Tech Lead).", points: { frontend: 1, backend: 1, devops: 1, data: 1 } }
    ]
  },
  {
    id: 5,
    title: "¿Qué tipo de entorno de trabajo encaja mejor con tu estilo de vida?",
    options: [
      { text: "Trabajo 100% remoto, con flexibilidad total desde cualquier parte del mundo.", points: { frontend: 1, backend: 1, devops: 1, data: 1 } },
      { text: "Modelo híbrido (combinando oficina y teletrabajo para tener contacto presencial).", points: { frontend: 1, backend: 1, devops: 1, data: 1 } },
      { text: "Empresas multinacionales consolidadas con planes estables de carrera.", points: { frontend: 0, backend: 2, devops: 1, data: 1 } }
    ]
  }
];

interface Recommendation {
  title: string;
  category: string;
  avgSalary: string;
  description: string;
  slug: string;
  relatedTechs: string[];
}

const RECOMMENDATIONS: Record<string, Recommendation> = {
  frontend: {
    title: "Desarrollador/a Frontend (React / TypeScript)",
    category: "frontend",
    avgSalary: "41.000€",
    description: "Eres una persona con gran sensibilidad visual e interactiva. Te divierte ver el impacto inmediato de tu código en pantalla. Te recomendamos especializarte en React, TypeScript y herramientas de maquetación avanzada. El mercado Frontend es muy amplio y dinámico.",
    slug: "frontend",
    relatedTechs: ["react", "typescript", "vue", "nextjs"]
  },
  backend: {
    title: "Desarrollador/a Backend (Node.js / Python / Java)",
    category: "backend",
    avgSalary: "43.500€",
    description: "Tu fuerte es la lógica de negocio estructurada, las bases de datos y la velocidad del servidor. Te gusta resolver rompecabezas abstractos invisibles para el usuario. Te sugerimos profundizar en Node.js (Express/NestJS), Python (Django/FastAPI) o arquitecturas Java Spring Boot.",
    slug: "backend",
    relatedTechs: ["node", "python", "java", "sql", "csharp"]
  },
  devops: {
    title: "Ingeniero/a DevOps & Cloud (AWS / Docker / Kubernetes)",
    category: "cloud",
    avgSalary: "47.500€",
    description: "Te apasiona la estabilidad del sistema, la automatización extrema y la gestión de la infraestructura en la nube. Trabajas para que los desarrolladores desplieguen código sin fricciones. AWS, Docker, Terraform y Kubernetes son tus mejores aliados en tu día a día.",
    slug: "cloud",
    relatedTechs: ["aws", "docker", "kubernetes", "terraform"]
  },
  data: {
    title: "Analista de Datos / Especialista en IA (Python / SQL)",
    category: "data",
    avgSalary: "44.000€",
    description: "Eres analítico/a y te apasiona encontrar patrones donde otros solo ven caos de información. La Inteligencia Artificial, el machine learning y la estructuración de almacenes de datos son tu hábitat. Domina Python y SQL a nivel avanzado para destacar.",
    slug: "data",
    relatedTechs: ["python", "sql", "data-analyst"]
  }
};

export default function OrientacionQuizPage() {
  const [currentStep, setCurrentStep] = useState(0);
  const [scores, setScores] = useState({ frontend: 0, backend: 0, devops: 0, data: 0 });
  const [quizFinished, setQuizFinished] = useState(false);
  const [result, setResult] = useState<Recommendation | null>(null);

  const handleAnswer = (points: { frontend: number; backend: number; devops: number; data: number }) => {
    const newScores = {
      frontend: scores.frontend + points.frontend,
      backend: scores.backend + points.backend,
      devops: scores.devops + points.devops,
      data: scores.data + points.data
    };
    setScores(newScores);

    if (currentStep < QUESTIONS.length - 1) {
      setCurrentStep(currentStep + 1);
    } else {
      // Calcular el máximo
      let maxCat = 'frontend';
      let maxVal = newScores.frontend;

      if (newScores.backend > maxVal) {
        maxCat = 'backend';
        maxVal = newScores.backend;
      }
      if (newScores.devops > maxVal) {
        maxCat = 'devops';
        maxVal = newScores.devops;
      }
      if (newScores.data > maxVal) {
        maxCat = 'data';
      }

      setResult(RECOMMENDATIONS[maxCat]);
      setQuizFinished(true);
    }
  };

  const resetQuiz = () => {
    setCurrentStep(0);
    setScores({ frontend: 0, backend: 0, devops: 0, data: 0 });
    setQuizFinished(false);
    setResult(null);
  };

  const breadcrumbItems = [
    { label: 'Inicio', href: '/' },
    { label: 'Orientación Profesional' }
  ];

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] py-8">
      <div className="wrap max-w-2xl">
        <Breadcrumbs items={breadcrumbItems} />

        <div className="ledger-card bg-[var(--bg-surface)] p-6 md:p-10 mt-4">
          {!quizFinished ? (
            <div>
              {/* Progreso */}
              <div className="mb-6">
                <div className="flex justify-between font-mono text-[13px] text-[var(--text-muted)] font-medium mb-2 uppercase tabular-nums">
                  <span>Pregunta {currentStep + 1} de {QUESTIONS.length}</span>
                  <span>{Math.round(((currentStep) / QUESTIONS.length) * 100)}% Completado</span>
                </div>
                <div className="w-full bg-[var(--bg-subtle)] h-2 rounded-full overflow-hidden">
                  <div 
                    className="bg-[var(--accent-primary)] h-full transition-all duration-300"
                    style={{ width: `${((currentStep + 1) / QUESTIONS.length) * 100}%` }}
                  />
                </div>
              </div>

              {/* Pregunta */}
              <h2 className="text-xl md:text-2xl font-medium text-[var(--text-primary)] mb-6 leading-tight">
                {QUESTIONS[currentStep].title}
              </h2>

              {/* Opciones */}
              <div className="space-y-3">
                {QUESTIONS[currentStep].options.map((option, idx) => (
                  <button
                    key={idx}
                    onClick={() => handleAnswer(option.points)}
                    className="w-full text-left min-h-[48px] p-4 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:border-[var(--accent-primary)] hover:bg-[var(--accent-tint)] transition-colors font-medium text-[14px] text-[var(--text-primary)] flex items-center gap-3 group cursor-pointer"
                  >
                    <span className="flex-shrink-0 flex items-center justify-center w-7 h-7 rounded-[var(--r-sm)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] group-hover:bg-[var(--accent-primary)] group-hover:text-white font-mono font-medium text-[13px] transition-colors">
                      {String.fromCharCode(65 + idx)}
                    </span>
                    <span>{option.text}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="text-center space-y-6">
              <span className="inline-flex items-center px-3 py-1 rounded-[var(--r-sm)] bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] font-mono text-[13px] font-medium uppercase tracking-wider">
                Resultado del test
              </span>
              <h2 className="text-2xl md:text-3xl font-medium text-[var(--text-primary)] leading-tight">
                Tu perfil recomendado
              </h2>
              
              <div className="bg-[var(--bg-canvas)] rounded-[var(--r-lg)] border border-[var(--border-subtle)] p-6 max-w-lg mx-auto">
                <h3 className="text-lg md:text-xl font-medium text-[var(--text-primary)] mb-1">
                  {result?.title}
                </h3>
                <p className="text-2xl font-medium font-mono tabular-nums text-[var(--accent-primary)]">
                  Sueldo medio: {result?.avgSalary} /año
                </p>
                <p className="text-[13px] text-[var(--text-muted)] mt-1">
                  Estimado en base a ofertas activas en España
                </p>
                <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed mt-4">
                  {result?.description}
                </p>
              </div>

              <div className="space-y-4">
                <h4 className="font-medium text-[var(--text-primary)] text-[14px]">¿Qué puedes hacer ahora?</h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-lg mx-auto text-left">
                  <Link 
                    href={`/trabajos/${result?.slug}`}
                    className="ledger-card ledger-card-interactive p-4 flex flex-col justify-between"
                  >
                    <div>
                      <span className="font-medium text-[14px] text-[var(--text-primary)] block">Buscar Ofertas</span>
                      <span className="text-[13px] text-[var(--text-secondary)] mt-0.5 block leading-snug">Ver vacantes de empleo activas para este perfil</span>
                    </div>
                    <span className="link-arrow text-[13px] font-medium mt-3 block">Ver Empleo →</span>
                  </Link>

                  <Link 
                    href={`/salarios/${result?.relatedTechs[0] || 'react'}`}
                    className="ledger-card ledger-card-interactive p-4 flex flex-col justify-between"
                  >
                    <div>
                      <span className="font-medium text-[14px] text-[var(--text-primary)] block">Comparar Sueldos</span>
                      <span className="text-[13px] text-[var(--text-secondary)] mt-0.5 block leading-snug">Ver estadísticas y percentiles salariales detallados</span>
                    </div>
                    <span className="link-arrow text-[13px] font-medium mt-3 block">Calculadora Salarios →</span>
                  </Link>
                </div>
              </div>

              <div className="my-6">
                <AdBanner variant="multiplex" tech={result?.slug} />
              </div>

              {/* Botón para resetear */}
              <div className="pt-4 flex flex-col sm:flex-row gap-3 justify-center">
                <button
                  onClick={resetQuiz}
                  className="btn-secondary min-h-[44px] px-6 text-[14px] cursor-pointer"
                >
                  Repetir Test
                </button>
                <Link
                  href="/"
                  className="btn-primary min-h-[44px] inline-flex items-center justify-center px-6 text-[14px]"
                >
                  Volver al Inicio
                </Link>
              </div>
            </div>
          )}
        </div>

        {/* Banner de publicidad Inline */}
        <div className="mt-8">
          <AdBanner variant="inline" />
        </div>
      </div>
    </main>
  );
}
