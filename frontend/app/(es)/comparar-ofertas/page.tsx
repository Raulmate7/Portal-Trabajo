import React from 'react';
import pool from '@/lib/db';
import AdBanner from '@/components/AdBanner';
import StickyDesktopAd from '@/components/StickyDesktopAd';
import Breadcrumbs from '@/components/Breadcrumbs';
import { Metadata } from 'next';
import { BASE_URL } from '@/lib/constants';
import CompareClientHelper, { CompareJob } from './CompareClientHelper';

export const dynamic = 'force-dynamic';

type Props = {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
};

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const resolved = await searchParams;
  const idsParam = typeof resolved.ids === 'string' ? resolved.ids.trim() : '';
  const lang = resolved.lang === 'en' ? 'en' : 'es';
  const isEnglish = lang === 'en';
  const count = idsParam
    ? idsParam
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean)
        .slice(0, 3).length
    : 0;

  if (count > 0) {
    return {
      title: isEnglish ? `Comparing ${count} IT Jobs` : `Comparando ${count} ofertas IT`,
      description: isEnglish
        ? 'Side-by-side comparison of salary, location, remote mode, and tech stack.'
        : 'Comparativa lado a lado de salario, ubicación, modalidad y stack tecnológico.',
      robots: { index: false, follow: true },
      alternates: {
        canonical: `${BASE_URL}/comparar-ofertas`,
      },
    };
  }

  return {
    title: isEnglish ? 'IT Job Comparison Tool' : 'Comparador de Ofertas de Empleo IT',
    description: isEnglish
      ? 'Compare key attributes of multiple tech job listings in Spain side by side.'
      : 'Compara características clave de múltiples ofertas de empleo tecnológico en España lado a lado de forma interactiva.',
    alternates: {
      canonical: isEnglish ? `${BASE_URL}/comparar-ofertas?lang=en` : `${BASE_URL}/comparar-ofertas`,
      languages: {
        'es-ES': `${BASE_URL}/comparar-ofertas`,
        'en': `${BASE_URL}/comparar-ofertas?lang=en`,
      },
    },
  };
}

export default async function CompararOfertasPage({ searchParams }: Props) {
  const resolvedSearchParams = await searchParams;
  const idsParam = typeof resolvedSearchParams.ids === 'string' ? resolvedSearchParams.ids : '';
  const lang = resolvedSearchParams.lang === 'en' ? 'en' : 'es';
  const isEnglish = lang === 'en';
  const queryParam = isEnglish ? '?lang=en' : '';

  const idList = idsParam
    ? idsParam
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean)
        .slice(0, 3)
    : [];

  let jobs: CompareJob[] = [];

  if (idList.length > 0) {
    try {
      const placeholders = idList.map((_, i) => `$${i + 1}`).join(',');
      const res = await pool.query(
        `SELECT id, title, title_es, company, location, salary, salary_min, salary_max, salary_currency,
                description_snippet, description_snippet_es, category, created_at, is_active, work_mode, seniority_level, expired_at
         FROM jobs
         WHERE id IN (${placeholders})`,
        idList
      );
      const rawJobs = (res.rows || []) as CompareJob[];
      // R3-M02-023: Preservar el orden exacto de ?ids=
      const orderMap = new Map(idList.map((id, idx) => [id, idx]));
      jobs = rawJobs.sort((a, b) => (orderMap.get(String(a.id)) ?? 99) - (orderMap.get(String(b.id)) ?? 99));
    } catch (e) {
      console.error('Error retrieving compared jobs:', e);
    }
  }

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] pb-16">
      {/* Cabecera Operativa */}
      <header className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] pt-[calc(var(--nav)+24px)] pb-8">
        <div className="wrap space-y-4">
          <Breadcrumbs items={[
            { label: isEnglish ? 'Home' : 'Inicio', href: isEnglish ? '/?lang=en' : '/' },
            { label: isEnglish ? 'Job comparison' : 'Comparador de ofertas' }
          ]} />
          <div className="max-w-3xl space-y-2">
            <span className="font-mono text-[13px] font-medium text-[var(--accent-primary)] block">
              {isEnglish ? 'SIDE-BY-SIDE EVALUATION' : 'EVALUACIÓN LADO A LADO'}
            </span>
            <h1 className="text-[length:var(--t-h2)] font-medium leading-[1.08] tracking-[var(--display-tracking)] text-[var(--text-primary)] m-0">
              {isEnglish ? 'IT job comparison tool' : 'Comparador de ofertas de empleo'}
            </h1>
            <p className="text-[16px] text-[var(--text-secondary)] leading-relaxed m-0">
              {isEnglish
                ? 'Compare salaries, location, work mode, and tech stacks for your selected jobs.'
                : 'Compara salarios, ubicación, modalidad y stacks tecnológicos de tus ofertas seleccionadas.'}
            </p>
          </div>
        </div>
      </header>

      <div className="wrap py-8 space-y-8">
        <AdBanner variant="inline" />

        <div className="ledger-card p-6 overflow-hidden">
          <CompareClientHelper jobs={jobs} queryParam={queryParam} />
        </div>

        <AdBanner variant="multiplex" />
      </div>
      <StickyDesktopAd />
    </main>
  );
}
