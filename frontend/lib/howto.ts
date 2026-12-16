import type { InterviewTech } from '@/lib/entrevistas';
import { BASE_URL } from '@/lib/constants';

/**
 * Generate a JSON‑LD HowTo schema for an interview tech page.
 * The steps are a hybrid of static template and dynamic data.
 * Static parts ensure consistent tone (professional & friendly),
 * while the tech name is injected dynamically.
 */
export function generateHowToSteps(item: InterviewTech) {
  const basePageUrl = item.url?.startsWith('http') ? item.url : `${BASE_URL}/entrevistas/${item.slug}`;
  const rawSteps = [
    {
      name: `Investiga la tecnología ${item.name}`,
      text: `Lee la documentación oficial, blogs y tutoriales de ${item.name} para comprender conceptos clave y buenas prácticas.`,
      ...(item.image?.startsWith('http') ? { image: item.image } : {}),
    },
    {
      name: `Practica preguntas de entrevista para ${item.name}`,
      text: `Resuelve al menos 5 preguntas típicas de nivel junior, medio y senior (puedes usar la sección de preguntas de esta página).`,
    },
    {
      name: `Prepara tu portfolio y CV orientado a ${item.name}`,
      text: `Incluye proyectos reales o de código abierto que usen ${item.name}, resaltando responsabilidades y resultados.`,
    },
    {
      name: `Simula la entrevista para ${item.name}`,
      text: `Practica con un compañero o una herramienta de entrevista simulada, enfocándote en explicar conceptos de ${item.name} con claridad.`,
    },
    {
      name: `Revisa feedback y mejora`,
      text: `Analiza la retroalimentación recibida y fortalece los puntos débiles antes de la entrevista real.`,
    },
  ];

  const steps = rawSteps.map((s, idx) => ({
    '@type': 'HowToStep',
    name: s.name,
    url: `${basePageUrl}#step-${idx + 1}`,
    ...(s.image ? { image: s.image } : {}),
    text: s.text,
  }));

  return {
    '@context': 'https://schema.org',
    '@type': 'HowTo',
    name: `Cómo preparar una entrevista de ${item.name}`,
    description: `Guía paso a paso para preparar la entrevista técnica de ${item.name} (junior, mid, senior).`,
    publisher: {
      '@type': 'Organization',
      name: 'Portal Empleo IT',
      logo: { '@type': 'ImageObject', url: `${BASE_URL}/logo.png` },
    },
    step: steps,
  };
}
