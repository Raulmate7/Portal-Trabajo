'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import Breadcrumbs from '@/components/Breadcrumbs';
import { BASE_URL } from '@/lib/constants';

export default function WidgetGeneratorPage() {
  const [tech, setTech] = useState('python');
  const [city, setCity] = useState('madrid');
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [copied, setCopied] = useState(false);

  const iframeCode = `<iframe src="${BASE_URL}/api/widget?tech=${tech}&city=${city}&theme=${theme}" width="100%" height="400" frameborder="0" style="border-radius:16px; border:1px solid #e2e8f0;"></iframe>`;

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] pb-16">
      {/* Operate Header */}
      <header className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] pt-10 pb-8">
        <div className="wrap">
          <span className="inline-flex items-center px-3 py-1 rounded-[var(--r-sm)] bg-[var(--accent-tint)] border border-[var(--border-subtle)] text-[var(--accent-primary)] font-mono text-[13px] font-medium uppercase tracking-wider mb-4">
            Integración Externa
          </span>
          <h1 className="text-3xl md:text-4xl font-medium text-[var(--text-primary)] tracking-tight leading-tight mb-3">
            Widget de Empleo Embebible
          </h1>
          <p className="text-[var(--text-secondary)] text-[15px] max-w-2xl leading-relaxed">
            Incrusta de forma gratuita el widget interactivo de vacantes de Portal Trabajo IT en tu blog, web de universidad o comunidad técnica.
          </p>
        </div>
      </header>

      <div className="wrap pt-6">
        <Breadcrumbs items={[
          { label: 'Inicio', href: '/' },
          { label: 'Herramientas', href: '/herramientas' },
          { label: 'Widget Embebible' }
        ]} />
      </div>

      <div className="wrap py-8 grid grid-cols-1 md:grid-cols-2 gap-8">
        
        {/* Generator Controls */}
        <div className="ledger-card p-6 space-y-5">
          <h2 className="text-lg font-medium text-[var(--text-primary)] border-b border-[var(--border-subtle)] pb-3">
            Personalizar Widget
          </h2>

          <div>
            <label className="block font-mono text-[13px] font-medium text-[var(--text-muted)] uppercase tracking-wider mb-1.5">
              Tecnología
            </label>
            <select 
              value={tech} 
              onChange={(e) => setTech(e.target.value)}
              className="w-full min-h-[48px] px-3.5 bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded-[var(--r-md)] text-[16px] font-medium text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
            >
              <option value="python">Python</option>
              <option value="react">React</option>
              <option value="java">Java</option>
              <option value="javascript">JavaScript</option>
              <option value="aws">AWS</option>
              <option value="docker">Docker</option>
            </select>
          </div>

          <div>
            <label className="block font-mono text-[13px] font-medium text-[var(--text-muted)] uppercase tracking-wider mb-1.5">
              Ciudad / Ubicación
            </label>
            <select 
              value={city} 
              onChange={(e) => setCity(e.target.value)}
              className="w-full min-h-[48px] px-3.5 bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded-[var(--r-md)] text-[16px] font-medium text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
            >
              <option value="madrid">Madrid</option>
              <option value="barcelona">Barcelona</option>
              <option value="valencia">Valencia</option>
              <option value="remoto">100% Remoto</option>
            </select>
          </div>

          <div>
            <label className="block font-mono text-[13px] font-medium text-[var(--text-muted)] uppercase tracking-wider mb-2">
              Tema Visual
            </label>
            <div className="flex gap-6">
              <label className="flex items-center gap-2 text-[14px] font-medium text-[var(--text-primary)] cursor-pointer min-h-[44px]">
                <input type="radio" name="theme" value="light" checked={theme === 'light'} onChange={() => setTheme('light')} className="accent-[var(--accent-primary)]" />
                Claro (Light)
              </label>
              <label className="flex items-center gap-2 text-[14px] font-medium text-[var(--text-primary)] cursor-pointer min-h-[44px]">
                <input type="radio" name="theme" value="dark" checked={theme === 'dark'} onChange={() => setTheme('dark')} className="accent-[var(--accent-primary)]" />
                Oscuro (Dark)
              </label>
            </div>
          </div>
        </div>

        {/* Code Output */}
        <div className="ledger-card p-6 space-y-4 flex flex-col justify-between">
          <div>
            <h2 className="text-lg font-medium text-[var(--text-primary)] mb-2">Código HTML para copiar</h2>
            <p className="text-[14px] text-[var(--text-secondary)] mb-3">
              Copia y pega este código en tu web o CMS (WordPress, Webflow, Ghost):
            </p>
            <textarea
              readOnly
              rows={5}
              value={iframeCode}
              className="w-full p-3.5 bg-[var(--bg-inverse)] text-[#a5b4fc] font-mono text-[13px] rounded-[var(--r-md)] border border-[var(--border-subtle)] focus:outline-none select-all"
            />
          </div>

          <button
            type="button"
            onClick={() => {
              navigator.clipboard?.writeText(iframeCode).catch(() => {});
              setCopied(true);
              window.setTimeout(() => setCopied(false), 2500);
            }}
            className="btn-primary w-full min-h-[44px] text-[14px] cursor-pointer"
          >
            {copied ? 'Código copiado ✓' : 'Copiar Código HTML'}
          </button>
          <p role="status" aria-live="polite" className="text-[13px] text-[var(--status-emerald)] text-center min-h-[20px] m-0">
            {copied ? 'Código HTML del widget copiado al portapapeles.' : ''}
          </p>
        </div>

      </div>
    </main>
  );
}
