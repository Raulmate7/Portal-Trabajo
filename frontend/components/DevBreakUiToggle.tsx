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

  return (
    <aside
      aria-label="Break-UI Stress Test Toggle (Dev Only)"
      className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 bg-neutral-200/95 backdrop-blur-sm border border-neutral-300 rounded-full p-1 shadow-lg flex items-center gap-1"
      style={{ fontFamily: 'system-ui, -apple-system, sans-serif' }}
    >
      <span className="px-2.5 text-[13px] font-medium text-neutral-700 hidden sm:inline">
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
            className={`min-h-[36px] px-3 rounded-full text-[13px] font-medium cursor-pointer whitespace-nowrap ${
              isActive
                ? 'bg-white text-neutral-900 shadow-sm'
                : 'text-neutral-700 hover:text-neutral-900'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </aside>
  );
}
