import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { BASE_URL } from '@/lib/constants';
import { QUIZZES } from '@/lib/test-nivel';

type Props = {
  params: Promise<{ tech: string }>;
};

export function generateStaticParams() {
  return Object.keys(QUIZZES).map((tech) => ({ tech }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { tech } = await params;
  const quiz = QUIZZES[tech.toLowerCase()];

  if (!quiz) {
    return {
      title: 'Test de nivel no encontrado',
      robots: { index: false, follow: false },
    };
  }

  return {
    title: `${quiz.name} — Evalúa tu Nivel IT`,
    description: `Comprueba tu nivel técnico en ${quiz.name} con ${quiz.questions.length} preguntas clave de entrevistas. Obtén tu diagnóstico Junior, Mid o Senior en menos de ${quiz.timeMinutes} minutos.`,
    alternates: {
      canonical: `${BASE_URL}/test-nivel/${quiz.slug}`,
    },
    openGraph: {
      title: `${quiz.name} — Test de Nivel IT`,
      description: `Evalúa tu nivel técnico con ${quiz.questions.length} preguntas de entrevista.`,
      url: `${BASE_URL}/test-nivel/${quiz.slug}`,
    },
  };
}

export default async function TestNivelTechLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ tech: string }>;
}) {
  const { tech } = await params;
  if (!QUIZZES[tech.toLowerCase()]) {
    notFound();
  }
  return children;
}
