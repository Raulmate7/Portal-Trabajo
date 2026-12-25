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
const DISMISS_STORAGE_KEY = 'sticky_mobile_ad_dismissed';

export default function StickyMobileAd() {
  const [isVisible, setIsVisible] = useState(false);
  const pathname = usePathname();
  const adsenseClientId = (process.env.NEXT_PUBLIC_ADSENSE_CLIENT_ID || '').trim();
  const slotId = (process.env.NEXT_PUBLIC_ADSENSE_SLOT_MOBILE_ANCHOR || '3344556677').trim();
  const hasRealInventory = Boolean(adsenseClientId && slotId && slotId !== '3344556677');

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

    const isBlockedContext = (): boolean => {
      const isExcluded = EXCLUDED_PREFIXES.some((path) => pathname?.startsWith(path));
      const bannerOpen = document.documentElement.dataset.cookieBannerOpen === '1';
      let dismissed = false;
      try {
        dismissed = sessionStorage.getItem(DISMISS_STORAGE_KEY) === '1';
      } catch {}
      return isExcluded || bannerOpen || dismissed;
    };

    // Solo mostrar después de 3 segundos de carga si hay consentimiento publicitario y sin banner activo
    const timer = setTimeout(() => {
      if (!isBlockedContext() && checkAdConsent()) {
        setIsVisible(true);
      }
    }, 3000);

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
    document.documentElement.style.setProperty('--bottom-sticky-offset', hasRealInventory && isVisible ? '104px' : '0px');
    return () => {
      document.documentElement.style.setProperty('--bottom-sticky-offset', '0px');
    };
  }, [isVisible, hasRealInventory]);

  // Si cambia la ruta, resetear visibilidad para la nueva página
  useEffect(() => {
    setIsVisible(false);
  }, [pathname]);

  if (!hasRealInventory || !isVisible) return null;

  return (
    <div className="fixed bottom-0 left-0 right-0 z-50 bg-[var(--bg-surface)]/95 backdrop-blur-md border-t border-[var(--border-subtle)] shadow-[0_-4px_10px_rgba(0,0,0,0.05)] md:hidden py-2 px-4 transition-all duration-300 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
      <div className="max-w-md mx-auto relative flex flex-col items-center">
        {/* Botón de cierre superior derecho (>= 44x44px táctil) */}
        <button
          type="button"
          onClick={() => {
            try {
              sessionStorage.setItem(DISMISS_STORAGE_KEY, '1');
            } catch {}
            setIsVisible(false);
          }}
          className="absolute -top-9 right-1 w-11 h-11 bg-[var(--bg-subtle)] hover:bg-[var(--border-subtle)] transition-colors rounded-full flex items-center justify-center text-[var(--text-primary)] text-[14px] font-medium border border-[var(--border-subtle)] cursor-pointer shadow-sm"
          aria-label="Cerrar Anuncio"
        >
          ✕
        </button>

        {/* Etiqueta mínima de patrocinado */}
        <span className="font-mono text-[13px] font-medium text-[var(--text-muted)] uppercase tracking-wider block text-center mb-1">
          Anuncio
        </span>

        {/* Contenedor de Anuncio en modo RAW */}
        <div className="w-full flex justify-center items-center min-h-[50px] max-h-[100px] overflow-hidden">
          <AdBanner variant="inline" slot={slotId} raw={true} />
        </div>
      </div>
    </div>
  );
}
