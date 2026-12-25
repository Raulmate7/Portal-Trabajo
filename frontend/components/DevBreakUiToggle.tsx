'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { BreakUiDatasetKey, normalizeBreakUiDataset } from '@/lib/breakUiFixtures';

const OPTIONS: Array<{ key: BreakUiDatasetKey; label: string }> = [
  { key: 'demo', label: 'Demo' },
  { key: 'worst', label: 'Worst case' },
  { key: 'empty', label: 'Empty' },
  { key: 'one', label: 'One' },
  { key: 'huge', label: '120 rows' },
];

export default function DevBreakUiToggle() {
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();

  if (process.env.NODE_ENV !== 'development') {
    return null;
  }

  if (searchParams.get('debug') !== 'break-ui') {
    return null;
  }

  const active = normalizeBreakUiDataset(searchParams.get('data'));

  const handleSelect = (key: BreakUiDatasetKey) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set('debug', 'break-ui');
    if (key === 'demo') {
      params.delete('data');
    } else {
      params.set('data', key);
    }
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  };

  const toggleDarkMode = () => {
    const html = document.documentElement;
    const nextDark = !html.classList.contains('dark');
    const mode = nextDark ? 'dark' : 'light';
    html.classList.toggle('dark', nextDark);
    try {
      localStorage.setItem('theme', mode);
    } catch {}
    const color = nextDark ? '#0a0d14' : '#eef0f3';
    document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', color));
    window.dispatchEvent(new CustomEvent('portal_theme_changed', { detail: mode }));
  };

  return (
    <aside
      aria-label="Break-UI Stress Test Toggle (Dev Only)"
      className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-[var(--r-lg)] p-1.5 shadow-[var(--shadow-overlay)] flex flex-wrap items-center justify-center gap-1 max-w-[calc(100vw-16px)]"
    >
      <span className="px-2.5 text-[13px] font-mono font-medium text-[var(--text-muted)] hidden sm:inline">
        break-ui:
      </span>
      {OPTIONS.map((opt) => {
        const isActive = active === opt.key;
        return (
          <button
            key={opt.key}
            type="button"
            onClick={() => handleSelect(opt.key)}
            aria-pressed={isActive}
            className={`min-h-[44px] px-3 rounded-[var(--r-md)] text-[13px] font-medium cursor-pointer whitespace-nowrap transition-colors ${
              isActive
                ? 'bg-[var(--accent-primary)] text-[var(--accent-ink)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
      <button
        type="button"
        onClick={toggleDarkMode}
        className="min-h-[44px] px-3 rounded-[var(--r-md)] text-[13px] font-mono font-medium border border-[var(--border-subtle)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer whitespace-nowrap"
      >
        Tema
      </button>
    </aside>
  );
}
