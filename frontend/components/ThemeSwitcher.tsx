'use client';

import React, { useEffect, useState } from 'react';

export type ThemeMode = 'system' | 'light' | 'dark';

function syncHtmlTheme(mode: ThemeMode) {
  if (typeof window === 'undefined') return;
  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  const isDark = mode === 'dark' || (mode === 'system' && prefersDark);
  if (isDark) {
    document.documentElement.classList.add('dark');
  } else {
    document.documentElement.classList.remove('dark');
  }
  const color = isDark ? '#0a0d14' : '#ffffff';
  const metas = document.querySelectorAll('meta[name="theme-color"]');
  metas.forEach((m) => m.setAttribute('content', color));
}

export default function ThemeSwitcher({
  variant = 'surface',
}: {
  variant?: 'surface' | 'footer';
}) {
  const [mode, setMode] = useState<ThemeMode>('system');
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    try {
      const saved = localStorage.getItem('theme');
      if (saved === 'dark' || saved === 'light') {
        setMode(saved);
      } else {
        setMode('system');
      }
    } catch {}
  }, []);

  const selectMode = (next: ThemeMode) => {
    setMode(next);
    try {
      if (next === 'system') {
        localStorage.removeItem('theme');
      } else {
        localStorage.setItem('theme', next);
      }
    } catch {}
    syncHtmlTheme(next);
  };

  const options: Array<{ id: ThemeMode; label: string; shortLabel: string }> = [
    { id: 'system', label: 'Tema automático del sistema', shortLabel: 'Auto' },
    { id: 'light', label: 'Tema claro', shortLabel: 'Claro' },
    { id: 'dark', label: 'Tema oscuro', shortLabel: 'Oscuro' },
  ];

  const wrapperCls =
    variant === 'footer'
      ? 'inline-flex items-center rounded-[var(--r-sm)] border border-white/15 bg-white/5 p-0.5'
      : 'inline-flex items-center rounded-[var(--r-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-0.5';

  return (
    <div
      className={wrapperCls}
      role="group"
      aria-label="Selector de tema de color"
    >
      {options.map((opt) => {
        const active = mounted ? mode === opt.id : opt.id === 'system';
        const btnCls =
          variant === 'footer'
            ? active
              ? 'bg-white/15 text-[var(--p-inv-ink)]'
              : 'text-[var(--p-inv-muted)] hover:text-[var(--p-inv-ink)]'
            : active
              ? 'bg-[var(--accent-primary)] text-[var(--p-action-ink)]'
              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]';

        return (
          <button
            key={opt.id}
            type="button"
            onClick={() => selectMode(opt.id)}
            aria-label={opt.label}
            aria-pressed={active}
            className={`min-h-[36px] sm:min-h-[34px] px-2.5 py-1 rounded-[var(--r-sm)] font-mono text-[12px] inline-flex items-center gap-1.5 transition-colors cursor-pointer ${btnCls}`}
          >
            {opt.id === 'light' && (
              <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
                <circle cx="12" cy="12" r="4" />
                <path strokeLinecap="round" d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32l1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32l1.41-1.41" />
              </svg>
            )}
            {opt.id === 'dark' && (
              <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z" />
              </svg>
            )}
            {opt.id === 'system' && (
              <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
                <rect x="3" y="4" width="18" height="12" rx="2" />
                <path strokeLinecap="round" d="M8 20h8M12 16v4" />
              </svg>
            )}
            <span>{opt.shortLabel}</span>
          </button>
        );
      })}
    </div>
  );
}
