'use client';

import React, { useRef } from 'react';
import { useSearchParams, usePathname, useRouter } from 'next/navigation';

const SCOPES = ['espana', 'global'] as const;

export default function ScopeTabs() {
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const { replace } = useRouter();
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const currentScope = searchParams.get('scope') || 'espana'; // Por defecto España

  const handleTabChange = (scope: string) => {
    const params = new URLSearchParams(searchParams);
    params.set('scope', scope);
    params.delete('page');
    replace(`${pathname}?${params.toString()}`);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft' && e.key !== 'Home' && e.key !== 'End') {
      return;
    }
    e.preventDefault();
    const nextIdx =
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? SCOPES.length - 1
          : e.key === 'ArrowRight'
            ? (idx + 1) % SCOPES.length
            : (idx - 1 + SCOPES.length) % SCOPES.length;
    tabRefs.current[nextIdx]?.focus();
    handleTabChange(SCOPES[nextIdx]);
  };

  return (
    <div
      role="tablist"
      aria-label="Ámbito geográfico"
      className="flex space-x-1 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] p-1 mb-6 w-fit"
    >
      <button
        ref={(el) => {
          tabRefs.current[0] = el;
        }}
        type="button"
        role="tab"
        aria-selected={currentScope === 'espana'}
        tabIndex={currentScope === 'espana' ? 0 : -1}
        onClick={() => handleTabChange('espana')}
        onKeyDown={(e) => handleKeyDown(e, 0)}
        className={`min-h-[44px] w-32 rounded-lg px-3 py-2 text-sm font-medium leading-5 transition-all cursor-pointer
          ${currentScope === 'espana' 
            ? 'bg-[var(--bg-surface)] text-[var(--accent-primary)] shadow-sm' 
            : 'text-[var(--text-secondary)] hover:text-[var(--accent-primary)]'
          }`}
      >
        <span aria-hidden="true">🇪🇸</span> España
      </button>
      <button
        ref={(el) => {
          tabRefs.current[1] = el;
        }}
        type="button"
        role="tab"
        aria-selected={currentScope === 'global'}
        tabIndex={currentScope === 'global' ? 0 : -1}
        onClick={() => handleTabChange('global')}
        onKeyDown={(e) => handleKeyDown(e, 1)}
        className={`min-h-[44px] w-32 rounded-lg px-3 py-2 text-sm font-medium leading-5 transition-all cursor-pointer
          ${currentScope === 'global' 
            ? 'bg-[var(--bg-surface)] text-[var(--accent-primary)] shadow-sm' 
            : 'text-[var(--text-secondary)] hover:text-[var(--accent-primary)]'
          }`}
      >
        <span aria-hidden="true">🌍</span> Global
      </button>
    </div>
  );
}
