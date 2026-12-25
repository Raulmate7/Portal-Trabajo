import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getQuiz, QUIZZES } from '@/lib/test-nivel';
import { BASE_URL } from '@/lib/constants';
import TestRunnerClient from './TestRunnerClient';

export const revalidate = 86400;

interface Props {
  params: Promise<{ tech: string }>;
}

export async function generateStaticParams() {
  return Object.keys(QUIZZES).map((tech) => ({ tech }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { tech } = await params;
  const quiz = getQuiz(tech.toLowerCase());
  if (!quiz) {
    return {
      title: 'Test no encontrado',
      robots: { index: false, follow: false },
    };
  }
  const canonicalUrl = `${BASE_URL}/test-nivel/${quiz.slug}`;
  const ogImageUrl = `${BASE_URL}/test-nivel/${quiz.slug}/opengraph-image`;
  return {
    title: `${quiz.name} | Evalúa tu Nivel Técnico`,
    description: quiz.description,
    alternates: { canonical: canonicalUrl },
    openGraph: {
      title: quiz.name,
      description: quiz.description,
      url: canonicalUrl,
      images: [{ url: ogImageUrl, width: 1200, height: 630, alt: quiz.name }],
    },
    twitter: {
      card: 'summary_large_image',
      title: quiz.name,
      description: quiz.description,
      images: [ogImageUrl],
    },
  };
}

export default async function TestNivelTechPage({ params }: Props) {
  const { tech } = await params;
  const quiz = getQuiz(tech.toLowerCase());
  // R3-M05-026: HTTP 404 real en lugar de soft-404 200 OK
  if (!quiz) {
    notFound();
  }
  return <TestRunnerClient quiz={quiz} />;
}
