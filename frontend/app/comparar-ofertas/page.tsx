import React from 'react';
import pool from "@/lib/db";
import AdBanner from "@/components/AdBanner";
import StickyDesktopAd from "@/components/StickyDesktopAd";
import Breadcrumbs from "@/components/Breadcrumbs";
import Link from "next/link";
import { Metadata } from "next";
import { BASE_URL } from "@/lib/constants";
import CompareClientHelper from './CompareClientHelper';

export const revalidate = 3600; // Cache de 1 hora — los datos de comparación son estables

type Props = {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
};

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const title = 'Comparador de Ofertas de Empleo IT | Portal Trabajo IT';
  const description = 'Compara características clave de múltiples ofertas de empleo tecnológico en España lado a lado de forma interactiva.';

  return {
    title,
    description,
    alternates: {
      canonical: `${BASE_URL}/comparar-ofertas`,
    }
  };
}

export default async function CompararOfertasPage({ searchParams }: Props) {
  const resolvedSearchParams = await searchParams;
  const idsParam = resolvedSearchParams.ids as string || '';
  const lang = resolvedSearchParams.lang === 'en' ? 'en' : 'es';
  const isEnglish = lang === 'en';
  const queryParam = isEnglish ? '?lang=en' : '';

  const idList = idsParam
    ? idsParam.split(',').map(id => id.trim()).filter(Boolean)
    : [];

  let jobs: any[] = [];
  
  if (idList.length > 0) {
    try {
      const placeholders = idList.map((_, i) => `$${i + 1}`).join(',');
      const res = await pool.query(
        `SELECT id, title, company, location, salary, description_snippet, category, created_at 
         FROM jobs 
         WHERE id IN (${placeholders})`,
        idList
      );
      jobs = res.rows || [];
    } catch (e) {
      console.error("Error retrieving compared jobs:", e);
    }
  }

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] pb-16">
      {/* Cabecera Operativa */}
      <header className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] pt-[calc(var(--nav)+24px)] pb-8">
        <div className="wrap space-y-4">
          <Breadcrumbs items={[
            { label: 'Inicio', href: '/' },
            { label: 'Comparador de ofertas' }
          ]} />
          <div className="max-w-3xl space-y-2">
            <span className="font-mono text-[13px] font-medium text-[var(--accent-primary)] block">
              EVALUACIÓN LADO A LADO
            </span>
            <h1 className="text-[var(--t-h2)] font-medium leading-[1.08] tracking-[var(--display-tracking)] text-[var(--text-primary)] m-0">
              Comparador de ofertas de empleo
            </h1>
            <p className="text-[16px] text-[var(--text-secondary)] leading-relaxed m-0">
              Compara salarios, ubicación, modalidad y stacks tecnológicos de tus ofertas seleccionadas.
            </p>
          </div>
        </div>
      </header>

      <div className="wrap py-8 space-y-8">
        <AdBanner variant="inline" />

        {jobs.length === 0 ? (
          <div className="ledger-card p-12 text-center max-w-xl mx-auto space-y-4">
            <h2 className="text-[20px] font-medium text-[var(--text-primary)] m-0">Tu comparador está vacío</h2>
            <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed m-0">
              Explora las ofertas de empleo en el buscador y pulsa el botón de comparar en cualquier tarjeta para añadirla aquí (hasta 3 ofertas).
            </p>
            <div className="pt-2">
              <Link href="/trabajos/informatica-tecnologia" className="btn-primary text-[14px]">
                Buscar ofertas de empleo →
              </Link>
            </div>
          </div>
        ) : (
          <div className="ledger-card p-6 overflow-hidden">
            <CompareClientHelper jobs={jobs} queryParam={queryParam} />
          </div>
        )}

        <AdBanner variant="multiplex" />
      </div>
      <StickyDesktopAd />
    </main>
  );
}
