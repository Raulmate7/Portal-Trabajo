'use client';

import { useState, useTransition, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { parseSearchIntent } from '@/lib/searchIntent';

export default function AISearchBar() {
  const [query, setQuery] = useState('');
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [isFocused, setIsFocused] = useState(false);
  const [isPending, startTransition] = useTransition();
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('recent_searches') || '[]');
      setRecentSearches(saved);
    } catch (_e) {}

    const handleClickOutside = (e: MouseEvent) => {
      if (formRef.current && !formRef.current.contains(e.target as Node)) {
        setIsFocused(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleSearch = (e: React.FormEvent, directQuery?: string) => {
    e.preventDefault();
    const q = (directQuery || query).trim();
    if (!q) return;

    // Guardar búsqueda
    const updatedSearches = [q, ...recentSearches.filter(s => s !== q)].slice(0, 5);
    setRecentSearches(updatedSearches);
    try {
      localStorage.setItem('recent_searches', JSON.stringify(updatedSearches));
    } catch (_e) {}

    setIsFocused(false);

    startTransition(() => {
      router.push(parseSearchIntent(q).targetPath);
    });
  };

  const clearHistory = (e: React.MouseEvent) => {
    e.stopPropagation();
    setRecentSearches([]);
    localStorage.removeItem('recent_searches');
  };

  return (
    <form ref={formRef} onSubmit={(e) => handleSearch(e)} className="w-full max-w-2xl mx-auto my-4 relative">
      <div className="relative flex items-center bg-[var(--bg-surface)] rounded-[var(--r-md)] border border-[var(--border-strong)] p-1.5 focus-within:border-[var(--accent-primary)] focus-within:outline focus-within:outline-2 focus-within:outline-[var(--accent-primary)] focus-within:outline-offset-1 z-20 gap-2">
        <span className="pl-2.5 text-[var(--text-muted)] pointer-events-none" aria-hidden="true">
          <svg className="w-[18px] h-[18px]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.75" d="M21 21l-4.35-4.35M10.5 18a7.5 7.5 0 100-15 7.5 7.5 0 000 15z" />
          </svg>
        </span>
        <label htmlFor="ai-search-bar-input" className="sr-only">
          Buscar empleo por tecnología, ciudad o salario
        </label>
        <input
          id="ai-search-bar-input"
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={isFocused && recentSearches.length > 0}
          aria-controls="ai-recent-searches-listbox"
          enterKeyHint="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onFocus={() => setIsFocused(true)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setIsFocused(false);
            }
          }}
          placeholder="Ej. React en Madrid con más de 40k"
          aria-label="Buscar empleo por tecnología, ciudad o salario"
          className="w-full min-h-[44px] px-2 py-2 text-[16px] text-[var(--text-primary)] focus:outline-none bg-transparent placeholder:text-[var(--text-muted)]"
        />
        <button
          type="submit"
          disabled={isPending}
          className="btn-primary text-[15px] px-5 shrink-0 whitespace-nowrap"
        >
          {isPending ? 'Buscando...' : 'Buscar →'}
        </button>
      </div>
      <div className="flex justify-between items-center px-1 pt-1.5 text-[13px] text-[var(--text-muted)]">
        <span>Detección directa de tecnología, ciudad y rango salarial.</span>
      </div>

      {/* Dropdown de Búsquedas Recientes */}
      {isFocused && recentSearches.length > 0 && (
        <div className="absolute top-full mt-1.5 w-full bg-[var(--bg-surface)] rounded-[var(--r-lg)] shadow-[var(--shadow-overlay)] border border-[var(--border-strong)] z-10 overflow-hidden">
          <div className="flex items-center justify-between px-4 py-2.5 bg-[var(--bg-subtle)] border-b border-[var(--border-subtle)]">
            <span className="text-[13px] font-mono font-medium text-[var(--text-secondary)]">Búsquedas recientes</span>
            <button
              type="button"
              onClick={clearHistory}
              className="text-[13px] text-[var(--accent-primary)] hover:underline font-medium min-h-[44px] px-2.5 cursor-pointer"
            >
              Borrar
            </button>
          </div>
          <ul id="ai-recent-searches-listbox" role="listbox" aria-label="Búsquedas recientes" className="py-1">
            {recentSearches.map((s, idx) => (
              <li key={idx} role="option" aria-selected={false}>
                <button
                  type="button"
                  className="w-full text-left px-4 min-h-[44px] hover:bg-[var(--bg-subtle)] text-[14px] text-[var(--text-primary)] flex items-center gap-2.5 cursor-pointer"
                  onClick={(e) => {
                    setQuery(s);
                    handleSearch(e, s);
                  }}
                >
                  <svg className="w-4 h-4 text-[var(--text-muted)] shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.75" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                  <span>{s}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </form>
  );
}
