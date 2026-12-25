'use client';

import { useState, useEffect } from 'react';
import { usePathname } from 'next/navigation';
import AdBanner from './AdBanner';

const EXCLUDED_PREFIXES = [
  '/publicar-oferta',
  '/precios',
  '/publicidad',
  '/comparar-ofertas',
  '/job',
  '/empresa-dashboard',
  '/afiliados-empresa',
  '/informe-mercado-it',
  '/gracias',
  '/mi-perfil',
  '/privacy',
  '/aviso-legal',
  '/terminos',
  '/darse-de-baja',
  '/login',
  '/registro',
];

const DISMISS_STORAGE_KEY = 'sticky_desktop_ad_dismissed';
const DUMMY_SLOTS = new Set(['', '3344556677', '1122334455']);

export default function StickyDesktopAd() {
  const [isVisible, setIsVisible] = useState(false);
  const pathname = usePathname();
  const adsenseClientId = (process.env.NEXT_PUBLIC_ADSENSE_CLIENT_ID || '').trim();
  const slotId = (process.env.NEXT_PUBLIC_ADSENSE_SLOT_STICKY_SIDEBAR || '').trim();
  const hasRealInventory = Boolean(adsenseClientId && slotId && !DUMMY_SLOTS.has(slotId));

  useEffect(() => {
    if (!hasRealInventory) {
      setIsVisible(false);
      return;
    }
    const checkAdConsent = (): boolean => {
      if (typeof window === 'undefined') return false;
      try {
        const saved = localStorage.getItem('cookies_consent');
        if (saved) {
          const parsed = JSON.parse(saved);
          return parsed?.advertising === true;
        }
        return false;
      } catch {
        return false;
      }
    };

    const isDismissedInSession = (): boolean => {
      try {
        return sessionStorage.getItem(DISMISS_STORAGE_KEY) === '1';
      } catch {
        return false;
      }
    };

    const isBlockedContext = (): boolean => {
      const isExcluded = EXCLUDED_PREFIXES.some((path) => pathname?.startsWith(path));
      const bannerOpen = document.documentElement.dataset.cookieBannerOpen === '1';
      return isExcluded || bannerOpen || isDismissedInSession();
    };

    const timer = setTimeout(() => {
      if (!isBlockedContext() && checkAdConsent()) {
        setIsVisible(true);
      }
    }, 2000);

    const onConsent = (event: Event) => {
      if (isBlockedContext()) {
        setIsVisible(false);
        return;
      }
      const customEvent = event as CustomEvent;
      if (customEvent.detail && typeof customEvent.detail.advertising === 'boolean') {
        setIsVisible(customEvent.detail.advertising);
      } else {
        setIsVisible(checkAdConsent());
      }
    };

    const onBannerVisibility = (event: Event) => {
      const customEvent = event as CustomEvent<{ visible?: boolean }>;
      if (customEvent.detail?.visible) {
        setIsVisible(false);
      } else if (!isBlockedContext() && checkAdConsent()) {
        setIsVisible(true);
      }
    };

    window.addEventListener('cookie_consent_updated', onConsent);
    window.addEventListener('cookie_banner_visibility', onBannerVisibility);

    return () => {
      clearTimeout(timer);
      window.removeEventListener('cookie_consent_updated', onConsent);
      window.removeEventListener('cookie_banner_visibility', onBannerVisibility);
    };
  }, [pathname, hasRealInventory]);

  useEffect(() => {
    setIsVisible(false);
  }, [pathname]);

  if (!hasRealInventory || !isVisible) return null;

  return (
    <div className="fixed right-4 top-24 z-40 hidden xl:flex flex-col items-center w-[176px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-lg rounded-[var(--r-lg)] p-2 transition-opacity duration-300">
      <button
        type="button"
        onClick={() => {
          try {
            sessionStorage.setItem(DISMISS_STORAGE_KEY, '1');
          } catch {}
          setIsVisible(false);
        }}
        className="absolute -top-4 -right-4 w-11 h-11 bg-[var(--bg-subtle)] hover:bg-[var(--border-subtle)] text-[var(--text-primary)] transition-colors rounded-full flex items-center justify-center text-[14px] font-medium border border-[var(--border-subtle)] cursor-pointer shadow-sm"
        aria-label="Cerrar Anuncio"
      >
        ✕
      </button>

      <span className="font-mono text-[13px] font-medium text-[var(--text-muted)] uppercase tracking-wider block text-center mb-1.5">
        Anuncio
      </span>

      <div className="w-full h-[600px] overflow-hidden flex justify-center items-center">
        <AdBanner variant="sidebar" slot={slotId} raw={true} />
      </div>
    </div>
  );
}
