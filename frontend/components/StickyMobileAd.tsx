'use client';

import { useState, useEffect } from 'react';
import { usePathname } from 'next/navigation';
import AdBanner from './AdBanner';

export default function StickyMobileAd() {
  const [isVisible, setIsVisible] = useState(false);
  const pathname = usePathname();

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

    // Solo mostrar después de 3 segundos de carga si el usuario otorgó consentimiento publicitario (Art. 22.2 LSSI)
    const timer = setTimeout(() => {
      const excludedPaths = ['/publicar-oferta', '/precios', '/publicidad'];
      const isExcluded = excludedPaths.some(path => pathname?.startsWith(path));

      if (!isExcluded && checkAdConsent()) {
        setIsVisible(true);
      }
    }, 3000);

    const onConsent = (event: Event) => {
      const excludedPaths = ['/publicar-oferta', '/precios', '/publicidad'];
      if (excludedPaths.some(path => pathname?.startsWith(path))) {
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

  // Si cambia la ruta, resetear visibilidad para la nueva página
  useEffect(() => {
    setIsVisible(false);
  }, [pathname]);

  if (!isVisible) return null;

  const slotId = process.env.NEXT_PUBLIC_ADSENSE_SLOT_MOBILE_ANCHOR || '3344556677';

  return (
    <div className="fixed bottom-0 left-0 right-0 z-50 bg-[var(--bg-surface)]/95 backdrop-blur-md border-t border-[var(--border-subtle)] shadow-[0_-4px_10px_rgba(0,0,0,0.05)] md:hidden py-2 px-4 transition-all duration-300 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
      <div className="max-w-md mx-auto relative flex flex-col items-center">
        {/* Botón de cierre superior derecho */}
        <button
          onClick={() => setIsVisible(false)}
          className="absolute -top-8 right-1 w-11 h-11 bg-[var(--bg-subtle)] hover:bg-[var(--border-subtle)] transition-colors rounded-full flex items-center justify-center text-[var(--text-primary)] text-[14px] font-medium border border-[var(--border-subtle)] cursor-pointer shadow-sm"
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
          <AdBanner 
            variant="inline" 
            slot={slotId} 
            raw={true}
          />
        </div>
      </div>
    </div>
  );
}
