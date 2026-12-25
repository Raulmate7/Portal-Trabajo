'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { KNOWN_SECTOR_SLUGS } from '@/lib/sectorParser';
import { slugify } from '@/lib/slug';

export default function InAppNotification() {
  const [showToast, setShowToast] = useState(false);
  const [freshCount, setFreshCount] = useState(0);
  const [techList, setTechList] = useState('');
  const [searchUrl, setSearchUrl] = useState('/trabajos/informatica-tecnologia');
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    if (typeof window === 'undefined') return;

    if (sessionStorage.getItem('fresh_alerts_shown') === 'true') return;

    let pendingReveal = false;
    let deferTimer: ReturnType<typeof setTimeout> | null = null;

    const revealIfAllowed = () => {
      if (!pendingReveal) return;
      const bannerOpen = document.documentElement.dataset.cookieBannerOpen === '1';
      const welcomeOpen = document.documentElement.dataset.welcomeToastOpen === '1';
      const saveToastOpen = document.documentElement.dataset.saveToastOpen === '1';
      const hasConsentChoice = Boolean(localStorage.getItem('cookies_consent'));
      if (bannerOpen || welcomeOpen || !hasConsentChoice) return;
      if (saveToastOpen) {
        if (deferTimer) clearTimeout(deferTimer);
        deferTimer = setTimeout(revealIfAllowed, 4000);
        return;
      }
      pendingReveal = false;
      setShowToast(true);
      sessionStorage.setItem('fresh_alerts_shown', 'true');
    };

    const timer = setTimeout(async () => {
      if (document.hidden) return;
      const rawKws = localStorage.getItem('subscriber_tech_keywords');
      if (!rawKws) return;

      const kws = rawKws.split(',').map((k) => k.trim()).filter(Boolean);
      if (kws.length === 0) return;

      try {
        const response = await fetch(`/api/fresh-alerts?keywords=${encodeURIComponent(rawKws)}`);
        const data = await response.json();

        if (data.count && data.count > 0) {
          const primaryKw = kws[0];
          const primarySlug = slugify(primaryKw);
          const nextUrl = KNOWN_SECTOR_SLUGS.has(primarySlug)
            ? `/trabajos/${primarySlug}`
            : `/?q=${encodeURIComponent(primaryKw)}`;
          setFreshCount(data.count);
          setTechList(kws.slice(0, 3).join(', '));
          setSearchUrl(nextUrl);
          pendingReveal = true;
          revealIfAllowed();
        }
      } catch (err) {
        console.error('Error fetching in-app notifications:', err);
      }
    }, 15000);

    window.addEventListener('cookie_banner_visibility', revealIfAllowed);
    window.addEventListener('cookie_consent_updated', revealIfAllowed);
    window.addEventListener('welcome_toast_visibility', revealIfAllowed);
    return () => {
      clearTimeout(timer);
      if (deferTimer) clearTimeout(deferTimer);
      window.removeEventListener('cookie_banner_visibility', revealIfAllowed);
      window.removeEventListener('cookie_consent_updated', revealIfAllowed);
      window.removeEventListener('welcome_toast_visibility', revealIfAllowed);
    };
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.dataset.inAppToastOpen = showToast ? '1' : '0';
    window.dispatchEvent(new CustomEvent('inapp_toast_visibility', { detail: { visible: showToast } }));
    return () => {
      document.documentElement.dataset.inAppToastOpen = '0';
      window.dispatchEvent(new CustomEvent('inapp_toast_visibility', { detail: { visible: false } }));
    };
  }, [showToast]);

  if (!mounted || !showToast) return null;

  return (
    <div
      data-band="inverse"
      className="fixed z-[85] max-w-sm w-[calc(100%-32px)] bg-[var(--p-inv-bg)] border border-[var(--p-inv-border)] border-l-[3px] border-l-[var(--p-inv-emerald)] text-[var(--p-inv-ink)] rounded-[var(--r-lg)] p-4 shadow-[var(--shadow-overlay)]"
      style={{
        left: 'max(1rem, var(--safe-left, 0px))',
        bottom: 'calc(1.5rem + var(--safe-bottom, 0px) + var(--bottom-sticky-offset, 0px))',
      }}
      role="status"
      aria-atomic="true"
      aria-label="Notificación de nuevas vacantes"
    >
      <div className="flex items-start justify-between gap-2 mb-1">
        <p className="font-mono text-[13px] font-medium text-[var(--p-inv-emerald)]">
          Nuevas vacantes detectadas
        </p>
        <button
          type="button"
          onClick={() => setShowToast(false)}
          aria-label="Cerrar notificación"
          className="w-11 h-11 -mt-2 -mr-2 flex items-center justify-center rounded-[var(--r-md)] text-[var(--p-inv-muted)] hover:text-[var(--p-inv-ink)] shrink-0 cursor-pointer"
        >
          <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </div>

      <p className="text-[14px] text-[var(--p-inv-muted)] leading-relaxed mb-3">
        Hay <strong className="font-mono tabular-nums text-[var(--p-inv-ink)]">{freshCount}</strong> vacantes nuevas de{' '}
        <strong className="text-[var(--p-inv-ink)]">{techList}</strong> publicadas en las últimas 2 horas.
      </p>

      <div className="flex items-center gap-2">
        <Link
          href={searchUrl}
          onClick={() => setShowToast(false)}
          className="btn-primary btn-sm"
        >
          Ver ofertas →
        </Link>
        <button
          type="button"
          onClick={() => setShowToast(false)}
          className="min-h-[44px] px-3 rounded-[var(--r-btn)] text-[14px] font-medium text-[var(--p-inv-muted)] hover:text-[var(--p-inv-ink)] cursor-pointer"
        >
          Descartar
        </button>
      </div>
    </div>
  );
}
