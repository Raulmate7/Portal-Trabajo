'use client';

import React, { useEffect, useState } from 'react';

export type ThemeMode = 'system' | 'light' | 'dark';

export const THEME_COLOR_LIGHT = '#eef0f3';
export const THEME_COLOR_DARK = '#0a0d14';

function syncHtmlTheme(mode: ThemeMode) {
  if (typeof window === 'undefined') return;
  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  const isDark = mode === 'dark' || (mode === 'system' && prefersDark);
  if (isDark) {
    document.documentElement.classList.add('dark');
  } else {
    document.documentElement.classList.remove('dark');
  }
  const color = isDark ? THEME_COLOR_DARK : THEME_COLOR_LIGHT;
  const metas = document.querySelectorAll('meta[name="theme-color"]');
  metas.forEach((m) => m.setAttribute('content', color));
}

function readStoredThemeMode(): ThemeMode {
  try {
    const saved = localStorage.getItem('theme');
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {}
  return 'system';
}

export default function ThemeSwitcher({
  variant = 'surface',
  compact = false,
}: {
  variant?: 'surface' | 'footer';
  compact?: boolean;
}) {
  const [mode, setMode] = useState<ThemeMode>('system');
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    setMode(readStoredThemeMode());

    const handleCustom = (ev: Event) => {
      const detail = (ev as CustomEvent<ThemeMode | undefined>).detail;
      if (detail === 'system' || detail === 'light' || detail === 'dark') {
        setMode(detail);
      } else {
        setMode(readStoredThemeMode());
      }
    };

    const handleStorage = (ev: StorageEvent) => {
      if (ev.key === null || ev.key === 'theme') {
        const next = readStoredThemeMode();
        setMode(next);
        syncHtmlTheme(next);
      }
    };

    window.addEventListener('portal_theme_changed', handleCustom);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener('portal_theme_changed', handleCustom);
      window.removeEventListener('storage', handleStorage);
    };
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
    window.dispatchEvent(new CustomEvent('portal_theme_changed', { detail: next }));
  };

  if (compact) {
    const effectiveMode = mounted ? mode : 'system';
    const nextOrder: Record<ThemeMode, ThemeMode> = {
      system: 'light',
      light: 'dark',
      dark: 'system',
    };
    const labelMap: Record<ThemeMode, string> = {
      system: 'Tema automático (cambiar a claro)',
      light: 'Tema claro (cambiar a oscuro)',
      dark: 'Tema oscuro (cambiar a automático)',
    };
    return (
      <button
        type="button"
        onClick={() => selectMode(nextOrder[effectiveMode])}
        aria-label={labelMap[effectiveMode]}
        title={labelMap[effectiveMode]}
        className="btn-icon"
      >
        {effectiveMode === 'light' && (
          <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
            <circle cx="12" cy="12" r="4" />
            <path strokeLinecap="round" d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32l1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32l1.41-1.41" />
          </svg>
        )}
        {effectiveMode === 'dark' && (
          <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z" />
          </svg>
        )}
        {effectiveMode === 'system' && (
          <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
            <rect x="3" y="4" width="18" height="12" rx="2" />
            <path strokeLinecap="round" d="M8 20h8M12 16v4" />
          </svg>
        )}
      </button>
    );
  }

  const options: Array<{ id: ThemeMode; label: string; shortLabel: string }> = [
    { id: 'system', label: 'Tema automático del sistema', shortLabel: 'Auto' },
    { id: 'light', label: 'Tema claro', shortLabel: 'Claro' },
    { id: 'dark', label: 'Tema oscuro', shortLabel: 'Oscuro' },
  ];

  const wrapperCls =
    variant === 'footer'
      ? 'inline-flex items-center rounded-[var(--r-sm)] border border-[var(--p-inv-border)] bg-[var(--p-inv-surface)] p-0.5'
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
              ? 'bg-[var(--p-inv-accent)] text-[var(--p-inv-accent-ink)]'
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
            className={`min-h-[44px] min-w-[44px] px-2.5 py-1 rounded-[var(--r-sm)] font-mono text-[13px] inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${btnCls}`}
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
