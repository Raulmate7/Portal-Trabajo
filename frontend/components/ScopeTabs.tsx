'use client';

import { useSearchParams, usePathname, useRouter } from 'next/navigation';

export default function ScopeTabs() {
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const { replace } = useRouter();

  const currentScope = searchParams.get('scope') || 'espana'; // Por defecto España

  const handleTabChange = (scope: string) => {
    const params = new URLSearchParams(searchParams);
    params.set('scope', scope);
    replace(`${pathname}?${params.toString()}`);
  };

  return (
    <div className="flex space-x-1 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] p-1 mb-6 w-fit">
      <button
        type="button"
        onClick={() => handleTabChange('espana')}
        className={`min-h-[44px] w-32 rounded-lg px-3 py-2 text-sm font-medium leading-5 transition-all cursor-pointer
          ${currentScope === 'espana' 
            ? 'bg-[var(--bg-surface)] text-[var(--accent-primary)] shadow-sm' 
            : 'text-[var(--text-secondary)] hover:text-[var(--accent-primary)]'
          }`}
      >
        🇪🇸 España
      </button>
      <button
        type="button"
        onClick={() => handleTabChange('global')}
        className={`min-h-[44px] w-32 rounded-lg px-3 py-2 text-sm font-medium leading-5 transition-all cursor-pointer
          ${currentScope === 'global' 
            ? 'bg-[var(--bg-surface)] text-[var(--accent-primary)] shadow-sm' 
            : 'text-[var(--text-secondary)] hover:text-[var(--accent-primary)]'
          }`}
      >
        🌍 Global
      </button>
    </div>
  );
}
