'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { readComparedJobIds, writeComparedJobIds } from '@/lib/savedJobsStorage';

export default function CompareFloatingPill() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const isEnglish = searchParams.get('lang') === 'en';
  const [ids, setIds] = useState<string[]>([]);
  const [mounted, setMounted] = useState(false);
  const [cookieBannerOpen, setCookieBannerOpen] = useState(false);
  const [welcomeToastOpen, setWelcomeToastOpen] = useState(false);
  const [inAppToastOpen, setInAppToastOpen] = useState(false);
  const [saveToastOpen, setSaveToastOpen] = useState(false);

  useEffect(() => {
    setMounted(true);
    setCookieBannerOpen(document.documentElement.dataset.cookieBannerOpen === '1');
    setWelcomeToastOpen(document.documentElement.dataset.welcomeToastOpen === '1');
    setInAppToastOpen(document.documentElement.dataset.inAppToastOpen === '1');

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
    const handleInAppVisibility = (e: Event) => {
      const detail = (e as CustomEvent<{ visible?: boolean }>).detail;
      setInAppToastOpen(Boolean(detail?.visible));
    };
    const handleSaveToastOpen = () => setSaveToastOpen(true);
    const handleSaveToastClose = () => setSaveToastOpen(false);

    readCompared();
    window.addEventListener('compared_jobs_updated', readCompared);
    window.addEventListener('storage', readCompared);
    window.addEventListener('cookie_banner_visibility', handleBannerVisibility);
    window.addEventListener('welcome_toast_visibility', handleWelcomeVisibility);
    window.addEventListener('inapp_toast_visibility', handleInAppVisibility);
    window.addEventListener('portal_save_toast', handleSaveToastOpen);
    window.addEventListener('portal_save_toast_close', handleSaveToastClose);
    return () => {
      window.removeEventListener('compared_jobs_updated', readCompared);
      window.removeEventListener('storage', readCompared);
      window.removeEventListener('cookie_banner_visibility', handleBannerVisibility);
      window.removeEventListener('welcome_toast_visibility', handleWelcomeVisibility);
      window.removeEventListener('inapp_toast_visibility', handleInAppVisibility);
      window.removeEventListener('portal_save_toast', handleSaveToastOpen);
      window.removeEventListener('portal_save_toast_close', handleSaveToastClose);
    };
  }, []);

  if (!mounted || ids.length === 0 || cookieBannerOpen || saveToastOpen || pathname?.startsWith('/comparar-ofertas')) {
    return null;
  }

  const anyToastOpen = welcomeToastOpen || inAppToastOpen;
  const compareHref = `/comparar-ofertas?ids=${ids.join(',')}${isEnglish ? '&lang=en' : ''}`;

  return (
    <div
      className={`fixed sm:bottom-6 right-4 sm:right-6 z-40 [[data-mobile-menu-open="true"]_&]:hidden ${
        anyToastOpen ? 'max-sm:top-[calc(var(--nav)+12px)] max-sm:bottom-auto' : ''
      }`}
      style={
        anyToastOpen
          ? undefined
          : {
              bottom: 'calc(1rem + var(--safe-bottom, 0px) + var(--bottom-sticky-offset, 0px))',
            }
      }
    >
      <div className="inline-flex items-center rounded-[var(--r-md)] bg-[var(--p-inv-bg)] text-[var(--p-inv-ink)] border border-[var(--border-strong)] shadow-[var(--shadow-overlay)] overflow-hidden">
        <Link
          href={compareHref}
          className="inline-flex items-center gap-2.5 min-h-[44px] pl-4 pr-2 font-mono text-[13px] font-medium tabular-nums ui-btn-press"
        >
          <span className="w-1.5 h-1.5 rounded-full bg-[var(--p-inv-accent)] shrink-0" aria-hidden="true" />
          <span>
            {ids.length === 1
              ? (isEnglish ? '1 selected · add another' : '1 para comparar · añade otra')
              : (isEnglish ? `Compare (${ids.length}) jobs →` : `Comparar (${ids.length}) ofertas →`)}
          </span>
        </Link>
        <button
          type="button"
          onClick={() => writeComparedJobIds([])}
          aria-label={isEnglish ? 'Clear comparator' : 'Vaciar comparador'}
          title={isEnglish ? 'Clear comparator' : 'Vaciar comparador'}
          className="min-h-[44px] min-w-[44px] flex items-center justify-center text-[var(--text-muted-inverse)] hover:text-white border-l border-white/15 cursor-pointer"
        >
          ×
        </button>
      </div>
    </div>
  );
}
