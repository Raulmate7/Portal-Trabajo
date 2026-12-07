'use client';

import { useState, useTransition, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';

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
    } catch (e) {}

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
    } catch (e) {}

    setIsFocused(false);

    startTransition(() => {
      const qLower = q.toLowerCase();

      // BUG-039 & CAT-026: Tabla declarativa ordenada por especificidad con soporte para C#, .NET, C++, Go y QA
      const TECH_PATTERNS: Array<{ slug: string; regex: RegExp }> = [
        { slug: 'csharp', regex: /(?:^|\s)c#(?=\s|$)|\.net\b/i },
        { slug: 'cpp', regex: /(?:^|\s)c\+\+(?=\s|$)/i },
        { slug: 'typescript', regex: /\btypescript\b/i },
        { slug: 'javascript', regex: /\bjavascript\b|\bjs\b/i },
        { slug: 'kubernetes', regex: /\bkubernetes\b|\bk8s\b/i },
        { slug: 'terraform', regex: /\bterraform\b/i },
        { slug: 'nextjs', regex: /\bnext(?:\.?js)?\b/i },
        { slug: 'python', regex: /\bpython\b/i },
        { slug: 'devops', regex: /\bdevops\b|\bsre\b/i },
        { slug: 'angular', regex: /\bangular\b/i },
        { slug: 'react', regex: /\breact(?:\.?js)?\b/i },
        { slug: 'node', regex: /\bnode(?:\.?js)?\b/i },
        { slug: 'java', regex: /\bjava\b/i },
        { slug: 'aws', regex: /\baws\b/i },
        { slug: 'gcp', regex: /\bgcp\b|\bgoogle cloud\b/i },
        { slug: 'docker', regex: /\bdocker\b/i },
        { slug: 'vue', regex: /\bvue(?:\.?js)?\b/i },
        { slug: 'go', regex: /\bgolang\b|\bgo\b/i },
        { slug: 'rust', regex: /\brust\b/i },
        { slug: 'php', regex: /\bphp\b/i },
        { slug: 'ruby', regex: /\bruby\b/i },
        { slug: 'kotlin', regex: /\bkotlin\b/i },
        { slug: 'swift', regex: /\bswift\b/i },
        { slug: 'graphql', regex: /\bgraphql\b/i },
        { slug: 'qa-engineer', regex: /\bqa\b|\btesting\b/i },
        { slug: 'sql', regex: /\bsql\b/i },
      ];

      const CITY_PATTERNS: Array<{ slug: string; regex: RegExp }> = [
        { slug: 'madrid', regex: /\bmadrid\b/i },
        { slug: 'barcelona', regex: /\bbarcelona\b/i },
        { slug: 'valencia', regex: /\bvalencia\b/i },
        { slug: 'sevilla', regex: /\bsevilla\b/i },
        { slug: 'bilbao', regex: /\bbilbao\b/i },
        { slug: 'malaga', regex: /\bm[aá]laga\b/i },
        { slug: 'zaragoza', regex: /\bzaragoza\b/i },
        { slug: 'alicante', regex: /\balicante\b/i },
        { slug: 'murcia', regex: /\bmurcia\b/i },
        { slug: 'valladolid', regex: /\bvalladolid\b/i },
        { slug: 'granada', regex: /\bgranada\b/i },
        { slug: 'remoto', regex: /\bremoto\b|\bteletrabajo\b|\bremote\b/i },
      ];

      const techMatch = TECH_PATTERNS.find((t) => t.regex.test(qLower));
      const cityMatch = CITY_PATTERNS.find((c) => c.regex.test(qLower));
      const tech = techMatch?.slug || '';
      const city = cityMatch?.slug || '';

      let salary = '';
      if (/\b(50k|50\.000)\b/i.test(qLower)) salary = 'salario-mas-de-50k';
      else if (/\b(40k|40\.000)\b/i.test(qLower)) salary = 'salario-mas-de-40k';
      else if (/\b(30k|30\.000)\b/i.test(qLower)) salary = 'salario-mas-de-30k';

      // Verificar si quedan términos libres no cubiertos por la taxonomía programática -> fallback a búsqueda paramétrica /?q=...
      let residual = qLower;
      if (techMatch) residual = residual.replace(techMatch.regex, ' ');
      if (cityMatch) residual = residual.replace(cityMatch.regex, ' ');
      residual = residual
        .replace(/c#|c\+\+|\.net/gi, ' ')
        .replace(/\b(50k|50\.000|40k|40\.000|30k|30\.000)\b/gi, ' ')
        .replace(/\b(en|de|con|mas|más|salario|trabajo|empleo|ofertas|desarrollador|developer|programador)\b/gi, ' ')
        .replace(/[^a-z0-9áéíóúüñ]+/gi, ' ')
        .trim();

      let targetPath = `/?q=${encodeURIComponent(q)}`;
      if (!residual && tech) {
        const parts = [tech];
        if (salary) parts.push(salary);
        if (city) {
          parts.push(city === 'remoto' ? 'remoto' : `en-${city}`);
        }
        targetPath = `/trabajos/${parts.join('-')}`;
      } else if (!residual && city) {
        targetPath = city === 'remoto' ? '/trabajo-remoto' : `/trabajo-${city}`;
      }

      router.push(targetPath);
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
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onFocus={() => setIsFocused(true)}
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
          <ul className="py-1">
            {recentSearches.map((s, idx) => (
              <li key={idx}>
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
