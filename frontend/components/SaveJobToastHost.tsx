'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
import { buildAuthHref } from '@/lib/urlSafety';

type ToastMode = 'cloud' | 'local' | 'error';

export interface SaveToastPayload {
  mode: ToastMode;
  durationMs?: number;
  nextUrl?: string;
}

export default function SaveJobToastHost() {
  const router = useRouter();
  const [mounted, setMounted] = useState(false);
  const [visible, setVisible] = useState(false);
  const [mode, setMode] = useState<ToastMode>('local');
  const [count, setCount] = useState(1);
  const [nextUrl, setNextUrl] = useState('/login');
  const [cookieBannerOpen, setCookieBannerOpen] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const visibleRef = useRef(false);

  useEffect(() => {
    setMounted(true);
    setCookieBannerOpen(document.documentElement.dataset.cookieBannerOpen === '1');

    const handleShow = (event: Event) => {
      const detail = (event as CustomEvent<SaveToastPayload>).detail;
      if (!detail) return;
      if (timerRef.current) clearTimeout(timerRef.current);

      setMode(detail.mode);
      if (detail.nextUrl) setNextUrl(detail.nextUrl);
      setCount((prev) => (visibleRef.current ? prev + 1 : 1));
      visibleRef.current = true;
      setVisible(true);

      const durationMs = detail.durationMs ?? (detail.mode === 'local' ? 8500 : detail.mode === 'error' ? 5000 : 3500);
      timerRef.current = setTimeout(() => {
        visibleRef.current = false;
        setVisible(false);
        setCount(1);
      }, durationMs);
    };

    const handleClose = () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      visibleRef.current = false;
      setVisible(false);
      setCount(1);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleClose();
      }
    };

    const handleBannerVis = (e: Event) => {
      const detail = (e as CustomEvent<{ visible?: boolean; open?: boolean }>).detail;
      setCookieBannerOpen(Boolean(detail?.visible ?? detail?.open));
    };

    window.addEventListener('portal_save_toast', handleShow);
    window.addEventListener('portal_save_toast_close', handleClose);
    window.addEventListener('cookie_banner_visibility', handleBannerVis);
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      window.removeEventListener('portal_save_toast', handleShow);
      window.removeEventListener('portal_save_toast_close', handleClose);
      window.removeEventListener('cookie_banner_visibility', handleBannerVis);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  if (!mounted || !visible || cookieBannerOpen || typeof document === 'undefined') {
    return null;
  }

  const closeToast = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    visibleRef.current = false;
    setVisible(false);
    setCount(1);
  };

  if (mode === 'local') {
    return createPortal(
      <div
        role="status"
        aria-live="polite"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
        style={{
          bottom: 'calc(1rem + var(--safe-bottom, 0px) + var(--bottom-sticky-offset, 0px))',
        }}
        className="fixed right-4 left-4 sm:left-auto sm:max-w-md z-[88] bg-[var(--bg-inverse)] text-[var(--p-inv-ink)] border border-[var(--border-strong)] px-4 py-3 rounded-[var(--r-lg)] shadow-[var(--shadow-overlay)] flex items-center justify-between gap-3"
      >
        <div className="flex items-start gap-2.5 min-w-0">
          <svg className="w-5 h-5 text-[var(--status-emerald)] shrink-0 mt-0.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
          </svg>
          <div className="flex flex-col min-w-0">
            <span className="font-medium text-[14px]">
              {count > 1 ? `${count} ofertas guardadas en este navegador` : 'Guardada en este navegador'}
            </span>
            <span className="text-[var(--p-inv-muted)] text-[13px]">
              Inicia sesión opcionalmente para sincronizarlas en la nube.
            </span>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              closeToast();
              router.push(nextUrl || buildAuthHref('/login', { next: '/' }));
            }}
            className="min-h-[44px] px-3 rounded-[var(--r-md)] bg-[var(--accent-primary)] text-[var(--accent-ink)] text-[13px] font-medium hover:opacity-90 transition-opacity cursor-pointer"
          >
            Sincronizar
          </button>
          <button
            type="button"
            onClick={closeToast}
            aria-label="Cerrar aviso"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center text-[var(--p-inv-muted)] hover:text-[var(--p-inv-ink)] cursor-pointer rounded-[var(--r-md)]"
          >
            ✕
          </button>
        </div>
      </div>,
      document.body
    );
  }

  if (mode === 'error') {
    return createPortal(
      <div
        role="alert"
        style={{
          bottom: 'calc(1rem + var(--safe-bottom, 0px) + var(--bottom-sticky-offset, 0px))',
        }}
        className="fixed right-4 left-4 sm:left-auto sm:max-w-md z-[88] bg-[var(--bg-inverse)] text-[var(--p-inv-ink)] border border-[var(--status-danger)] px-4 py-3 rounded-[var(--r-lg)] shadow-[var(--shadow-overlay)] flex items-center justify-between gap-3"
      >
        <span className="text-[13px] font-medium">No se pudo sincronizar con tu cuenta. Inténtalo de nuevo.</span>
        <button
          type="button"
          onClick={closeToast}
          aria-label="Cerrar aviso"
          className="min-h-[44px] min-w-[44px] flex items-center justify-center text-[var(--p-inv-muted)] hover:text-[var(--p-inv-ink)] cursor-pointer rounded-[var(--r-md)]"
        >
          ✕
        </button>
      </div>,
      document.body
    );
  }

  return createPortal(
    <div
      role="status"
      aria-live="polite"
      style={{
        bottom: 'calc(1rem + var(--safe-bottom, 0px) + var(--bottom-sticky-offset, 0px))',
      }}
      className="fixed right-4 left-4 sm:left-auto sm:max-w-md z-[88] bg-[var(--bg-inverse)] text-[var(--p-inv-ink)] border border-[var(--border-strong)] px-4 py-3 rounded-[var(--r-lg)] shadow-[var(--shadow-overlay)] flex items-center justify-between gap-3"
    >
      <div className="flex items-center gap-3">
        <svg className="w-5 h-5 text-[var(--status-emerald)] shrink-0" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
        </svg>
        <div className="flex flex-col">
          <span className="font-medium text-[14px]">
            {count > 1 ? `${count} ofertas guardadas` : 'Oferta guardada'}
          </span>
          <span className="text-[var(--p-inv-muted)] text-[13px]">Sincronizada con tu cuenta</span>
        </div>
      </div>
      <button
        type="button"
        onClick={closeToast}
        aria-label="Cerrar aviso"
        className="min-h-[44px] min-w-[44px] flex items-center justify-center text-[var(--p-inv-muted)] hover:text-[var(--p-inv-ink)] cursor-pointer rounded-[var(--r-md)]"
      >
        ✕
      </button>
    </div>,
    document.body
  );
}
