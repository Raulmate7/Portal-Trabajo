'use client';

import { useState, useEffect } from 'react';
import { usePathname } from 'next/navigation';
import AdBanner from './AdBanner';

export default function StickyDesktopAd() {
  const [isVisible, setIsVisible] = useState(false);
  const pathname = usePathname();
  const adsenseClientId = process.env.NEXT_PUBLIC_ADSENSE_CLIENT_ID;
  const slotId = process.env.NEXT_PUBLIC_ADSENSE_SLOT_STICKY_SIDEBAR;

  useEffect(() => {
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

    const excludedPaths = ['/publicar-oferta', '/precios', '/publicidad'];
    const isExcluded = excludedPaths.some(path => pathname?.startsWith(path));

    // Solo mostrar después de 2 segundos si el usuario otorgó consentimiento publicitario (Art. 22.2 LSSI)
    const timer = setTimeout(() => {
      if (!isExcluded && checkAdConsent()) {
        setIsVisible(true);
      }
    }, 2000);

    const onConsent = (event: Event) => {
      if (isExcluded) {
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

    window.addEventListener('cookie_consent_updated', onConsent);

    return () => {
      clearTimeout(timer);
      window.removeEventListener('cookie_consent_updated', onConsent);
    };
  }, [pathname]);

  // Si cambia la ruta, resetear visibilidad
  useEffect(() => {
    setIsVisible(false);
  }, [pathname]);

  if (!isVisible || !adsenseClientId) return null;

  return (
    <div className="fixed right-4 top-24 z-40 hidden xl:flex flex-col items-center w-[176px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-lg rounded-[var(--r-lg)] p-2 transition-opacity duration-300">
      {/* Botón de cerrar */}
      <button
        onClick={() => setIsVisible(false)}
        className="absolute -top-4 -right-4 w-11 h-11 bg-[var(--bg-subtle)] hover:bg-[var(--border-subtle)] text-[var(--text-primary)] transition-colors rounded-full flex items-center justify-center text-[14px] font-medium border border-[var(--border-subtle)] cursor-pointer shadow-sm"
        aria-label="Cerrar Anuncio"
      >
        ✕
      </button>

      {/* Etiqueta de patrocinado */}
      <span className="font-mono text-[13px] font-medium text-[var(--text-muted)] uppercase tracking-wider block text-center mb-1.5">
        Anuncio
      </span>

      {/* Contenedor de Anuncio en formato Sidebar */}
      <div className="w-full h-[600px] overflow-hidden flex justify-center items-center">
        <AdBanner 
          variant="sidebar" 
          slot={slotId} 
          raw={true}
        />
      </div>
    </div>
  );
}
