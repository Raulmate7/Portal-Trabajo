'use client';

import { useSearchParams, usePathname, useRouter } from 'next/navigation';
import { useDebouncedCallback } from 'use-debounce';
import { useEffect, useState } from 'react';

const popularLocations = [
  { name: 'Remoto', value: 'Remoto' },
  { name: 'Madrid', value: 'Madrid' },
  { name: 'Barcelona', value: 'Barcelona' },
];

export default function LocationFilter() {
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const { replace } = useRouter();
  const urlLoc = searchParams.get('location') || searchParams.get('ubicacion') || '';
  const [value, setValue] = useState(urlLoc);

  useEffect(() => {
    setValue(urlLoc);
  }, [urlLoc]);

  const applyLocation = (term: string) => {
    const params = new URLSearchParams(searchParams);
    params.delete('ubicacion');
    params.delete('page');

    const clean = term.trim();
    if (clean) {
      params.set('location', clean);
    } else {
      params.delete('location');
    }

    const qs = params.toString();
    replace(qs ? `${pathname}?${qs}` : pathname);
  };

  const handleSearch = useDebouncedCallback(applyLocation, 300);

  const handleQuickClick = (locValue: string) => {
    setValue(locValue);
    handleSearch.cancel();
    applyLocation(locValue);
  };

  return (
    <div className="space-y-4">
      <h3 className="font-bold text-[var(--text-primary)] flex items-center gap-2">
        <span aria-hidden="true">🌍</span> Ubicación
      </h3>

      <div className="relative">
        <label htmlFor="location-input" className="sr-only">
          Filtrar por ciudad o ubicación
        </label>
        <input
          id="location-input"
          name="location"
          type="search"
          enterKeyHint="search"
          autoComplete="off"
          className="block w-full min-h-[44px] rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] py-2 pl-9 pr-3 text-[16px] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:ring-1 focus:ring-[var(--accent-primary)] outline-none"
          placeholder="Ciudad (ej: Sevilla)..."
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            handleSearch(e.target.value);
          }}
        />
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--text-muted)]">
          <path fillRule="evenodd" d="M9.69 18.933l.003.001C9.89 19.02 10 19 10 19s.11.02.308-.066l.002-.001.006-.003.018-.008a5.741 5.741 0 00.281-.14c.186-.096.446-.24.757-.433.62-.384 1.445-.966 2.274-1.765C15.302 14.988 17 12.493 17 9A7 7 0 103 9c0 3.492 1.698 5.988 3.355 7.62.829.799 1.654 1.38 2.274 1.766a11.267 11.267 0 001.04.574c.002.001.003.001.004.001zM10 13a4 4 0 100-8 4 4 0 000 8z" clipRule="evenodd" />
        </svg>
      </div>

      <div className="flex flex-wrap gap-2">
        {popularLocations.map((loc) => {
          const isPressed = value.trim().toLowerCase() === loc.value.toLowerCase();
          return (
            <button
              type="button"
              key={loc.name}
              aria-pressed={isPressed}
              onClick={() => handleQuickClick(loc.value)}
              className={`chip min-h-[44px] px-3.5 py-2 text-[13px] font-medium rounded-full border transition-colors cursor-pointer ${
                isPressed
                  ? 'bg-[var(--accent-tint)] border-[var(--accent-primary)] text-[var(--accent-primary)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-subtle)] hover:bg-[var(--accent-tint)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)] text-[var(--text-secondary)]'
              }`}
            >
              {loc.name}
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => handleQuickClick('')}
          className="text-[13px] text-[var(--text-muted)] hover:text-[var(--accent-primary)] underline px-3 min-h-[44px] cursor-pointer"
        >
          Limpiar
        </button>
      </div>
    </div>
  );
}
