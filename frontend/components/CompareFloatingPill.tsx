'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { readComparedJobIds } from '@/lib/savedJobsStorage';

export default function CompareFloatingPill() {
  const pathname = usePathname();
  const [ids, setIds] = useState<string[]>([]);
  const [mounted, setMounted] = useState(false);
  const [cookieBannerOpen, setCookieBannerOpen] = useState(false);
  const [welcomeToastOpen, setWelcomeToastOpen] = useState(false);

  useEffect(() => {
    setMounted(true);
    setCookieBannerOpen(document.documentElement.dataset.cookieBannerOpen === '1');
    setWelcomeToastOpen(document.documentElement.dataset.welcomeToastOpen === '1');

    const readCompared = () => {
      setIds(readComparedJobIds());
    };
    const handleBannerVisibility = (e: Event) => {
      const detail = (e as CustomEvent<{ visible?: boolean; open?: boolean }>).detail;
      setCookieBannerOpen(Boolean(detail?.visible ?? detail?.open));
    };
    const handleWelcomeVisibility = (e: Event) => {
      const detail = (e as CustomEvent<{ visible?: boolean }>).detail;
      setWelcomeToastOpen(Boolean(detail?.visible));
    };

    readCompared();
    window.addEventListener('compared_jobs_updated', readCompared);
    window.addEventListener('storage', readCompared);
    window.addEventListener('cookie_banner_visibility', handleBannerVisibility);
    window.addEventListener('welcome_toast_visibility', handleWelcomeVisibility);
    return () => {
      window.removeEventListener('compared_jobs_updated', readCompared);
      window.removeEventListener('storage', readCompared);
      window.removeEventListener('cookie_banner_visibility', handleBannerVisibility);
      window.removeEventListener('welcome_toast_visibility', handleWelcomeVisibility);
    };
  }, []);

  if (!mounted || ids.length === 0 || cookieBannerOpen || pathname?.startsWith('/comparar-ofertas')) {
    return null;
  }

  return (
    <div
      className={`fixed sm:bottom-6 right-4 sm:right-6 z-[80] ${
        welcomeToastOpen ? 'max-sm:top-[calc(var(--nav)+12px)] max-sm:bottom-auto' : ''
      }`}
      style={
        welcomeToastOpen
          ? undefined
          : {
              bottom: 'calc(1rem + var(--safe-bottom, 0px) + var(--bottom-sticky-offset, 0px))',
            }
      }
    >
      <Link
        href={`/comparar-ofertas?ids=${ids.join(',')}`}
        className="inline-flex items-center gap-2.5 min-h-[44px] px-4 rounded-[var(--r-md)] bg-[var(--p-inv-bg)] text-[var(--p-inv-ink)] border border-[var(--border-strong)] shadow-[var(--shadow-overlay)] font-mono text-[13px] font-medium tabular-nums ui-btn-press"
      >
        <span className="w-1.5 h-1.5 rounded-full bg-[var(--p-inv-accent)] shrink-0" aria-hidden="true" />
        <span>Comparar ({ids.length}) ofertas →</span>
      </Link>
    </div>
  );
}
