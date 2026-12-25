'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import Breadcrumbs from '@/components/Breadcrumbs';
import { BASE_URL } from '@/lib/constants';
import { resolveCanonicalJobsSlug } from '@/lib/techTaxonomy';
import { WIDGET_CITIES, WIDGET_TECHS } from '@/lib/widgetCatalog';

export default function WidgetGeneratorPage() {
  const [tech, setTech] = useState('python');
  const [city, setCity] = useState('madrid');
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [mode, setMode] = useState<'full' | 'compact'>('full');
  const [copied, setCopied] = useState(false);
  const [badgeCopied, setBadgeCopied] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const badgeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      if (badgeTimerRef.current) clearTimeout(badgeTimerRef.current);
    };
  }, []);

  const iframeHeight = mode === 'compact' ? 220 : 400;
  const query = `tech=${encodeURIComponent(tech)}&city=${encodeURIComponent(city)}&theme=${theme}&mode=${mode}`;
  const previewSrc = `/api/widget?${query}`;
  const iframeCode = `<iframe src="${BASE_URL}/api/widget?${query}" width="100%" height="${iframeHeight}" frameborder="0" loading="lazy" sandbox="allow-popups allow-popups-to-escape-sandbox" title="Ofertas IT en Portal Trabajo IT" style="border-radius:16px; border:1px solid ${theme === 'dark' ? '#334155' : '#e2e8f0'};"></iframe>`;
  const badgeTech = tech === 'all' ? 'python' : tech;
  const badgeCityQs = city !== 'all' ? `&city=${encodeURIComponent(city)}` : '';
  const badgeSvgSrc = `/api/widget/badge.svg?tech=${encodeURIComponent(badgeTech)}${badgeCityQs}`;
  const badgeTargetSlug = resolveCanonicalJobsSlug(badgeTech);
  const badgeMarkdown = `[![Empleo ${badgeTech} en España](${BASE_URL}${badgeSvgSrc})](${BASE_URL}/trabajos/${encodeURIComponent(badgeTargetSlug)})`;

  const handleCopy = async () => {
    setCopyError(null);
    try {
      await navigator.clipboard.writeText(iframeCode);
      setCopied(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopyError('No se pudo copiar automáticamente. Selecciona el texto y pulsa Ctrl+C.');
    }
  };

  const handleCopyBadge = async () => {
    setCopyError(null);
    try {
      await navigator.clipboard.writeText(badgeMarkdown);
      setBadgeCopied(true);
      if (badgeTimerRef.current) clearTimeout(badgeTimerRef.current);
      badgeTimerRef.current = setTimeout(() => setBadgeCopied(false), 2000);
    } catch {
      setCopyError('No se pudo copiar el Markdown automáticamente. Cópialo manualmente.');
    }
  };

  return (
    <main className="min-h-screen bg-[var(--bg-primary)] text-[var(--text-primary)] pt-[calc(var(--nav)+24px)] pb-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-5xl mx-auto space-y-8">
        <Breadcrumbs
          items={[
            { label: 'Herramientas', href: '/herramientas' },
            { label: 'Widget Empleo IT' },
          ]}
        />

        <header className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent-primary)]">
            Embed gratuito para blogs, bootcamps y universidades
          </p>
          <h1 className="text-3xl font-bold tracking-tight">
            Generador de Widget de Ofertas IT
          </h1>
          <p className="text-[var(--text-secondary)] max-w-2xl">
            Inserta ofertas reales y actualizadas de programación en España directamente en tu web con un único iframe sin JavaScript de terceros.
          </p>
        </header>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Configuración + Código */}
          <section className="lg:col-span-5 ledger-card p-6 space-y-5">
            <div>
              <label htmlFor="widget-tech" className="block text-sm font-medium mb-1.5">
                Tecnología / Especialidad
              </label>
              <select
                id="widget-tech"
                value={tech}
                onChange={(e) => setTech(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--surface-1)] px-3 py-2 text-sm"
              >
                <option value="all">Todas las tecnologías IT</option>
                {WIDGET_TECHS.map((t) => (
                  <option key={t.slug} value={t.slug}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="widget-city" className="block text-sm font-medium mb-1.5">
                Ciudad o Modalidad
              </label>
              <select
                id="widget-city"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--surface-1)] px-3 py-2 text-sm"
              >
                <option value="all">Toda España</option>
                {WIDGET_CITIES.map((c) => (
                  <option key={c.slug} value={c.slug}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <span className="block text-sm font-medium mb-1.5">Tema visual</span>
                <div className="flex gap-2">
                  {(['light', 'dark'] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setTheme(t)}
                      className={`flex-1 py-2 px-3 rounded-lg border text-xs font-semibold transition-colors ${
                        theme === t
                          ? 'bg-[var(--accent-primary)] text-[var(--accent-ink)] border-[var(--accent-primary)]'
                          : 'border-[var(--border-default)] text-[var(--text-secondary)]'
                      }`}
                    >
                      {t === 'light' ? 'Claro' : 'Oscuro'}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="block text-sm font-medium mb-1.5">Formato</span>
                <div className="flex gap-2">
                  {(['full', 'compact'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setMode(m)}
                      className={`flex-1 py-2 px-3 rounded-lg border text-xs font-semibold transition-colors ${
                        mode === m
                          ? 'bg-[var(--accent-primary)] text-[var(--accent-ink)] border-[var(--accent-primary)]'
                          : 'border-[var(--border-default)] text-[var(--text-secondary)]'
                      }`}
                    >
                      {m === 'full' ? 'Lista (400px)' : 'Compacto (220px)'}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="space-y-2 pt-2 border-t border-[var(--border-subtle)]">
              <div className="flex items-center justify-between">
                <label htmlFor="widget-code" className="text-sm font-medium">
                  Código HTML listo para copiar
                </label>
                <button
                  type="button"
                  onClick={handleCopy}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--accent-primary)] text-[var(--accent-ink)] hover:opacity-90"
                >
                  {copied ? 'Copiado ✓' : 'Copiar código'}
                </button>
              </div>
              <textarea
                id="widget-code"
                readOnly
                rows={4}
                value={iframeCode}
                className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-secondary)] p-3 font-mono text-xs text-[var(--text-primary)]"
              />
            </div>

            <div className="space-y-2 pt-3 border-t border-[var(--border-subtle)]">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="badge-markdown" className="text-sm font-medium">
                  Badge SVG para README / Portfolio
                </label>
                <button
                  type="button"
                  onClick={handleCopyBadge}
                  className="px-3 py-1 rounded-lg text-xs font-semibold border border-[var(--border-default)] hover:border-[var(--accent-primary)]"
                >
                  {badgeCopied ? 'Copiado ✓' : 'Copiar Markdown'}
                </button>
              </div>
              <div className="py-1">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={badgeSvgSrc} alt={`Badge empleo ${badgeTech}`} height={20} />
              </div>
              <input
                id="badge-markdown"
                readOnly
                value={badgeMarkdown}
                className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-secondary)] px-3 py-2 font-mono text-xs text-[var(--text-primary)]"
              />
              {copyError && (
                <p role="alert" className="text-xs text-[var(--status-danger)] m-0">
                  {copyError}
                </p>
              )}
            </div>

            <div className="text-xs text-[var(--text-muted)] flex items-center justify-between pt-1">
              <span>También disponible en JSON vía API</span>
              <Link href="/api-docs" className="text-[var(--accent-primary)] hover:underline font-medium">
                Ver /api-docs →
              </Link>
            </div>
          </section>

          {/* Vista previa en vivo */}
          <section className="lg:col-span-7 ledger-card p-6 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold">Vista previa en vivo</h2>
              <span className="text-xs text-[var(--text-muted)] font-mono">GET /api/widget</span>
            </div>
            <iframe
              key={previewSrc}
              src={previewSrc}
              width="100%"
              height={iframeHeight}
              sandbox="allow-popups allow-popups-to-escape-sandbox"
              title="Vista previa del widget de empleo IT"
              className="w-full rounded-2xl border border-[var(--border-default)] bg-[var(--surface-1)]"
            />
          </section>
        </div>
      </div>
    </main>
  );
}
