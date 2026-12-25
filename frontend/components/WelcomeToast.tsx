'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';

export default function WelcomeToast() {
  const [show, setShow] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    const isFirstVisit = !localStorage.getItem('has_visited_before');
    if (!isFirstVisit) return;

    let timerReady = false;
    const tryShow = () => {
      if (!timerReady) return;
      const bannerOpen = document.documentElement.dataset.cookieBannerOpen === '1';
      const hasConsentChoice = Boolean(localStorage.getItem('cookies_consent'));
      if (!bannerOpen && hasConsentChoice) {
        setShow(true);
      }
    };

    const timer = setTimeout(() => {
      timerReady = true;
      tryShow();
    }, 3000);

    const onBannerVisibility = (event: Event) => {
      const customEvent = event as CustomEvent<{ visible?: boolean }>;
      if (customEvent.detail?.visible === false) {
        tryShow();
      }
    };

    const onStorage = (event: StorageEvent) => {
      if (event.key === 'has_visited_before' && event.newValue === 'true') {
        setShow(false);
      }
    };

    window.addEventListener('cookie_banner_visibility', onBannerVisibility);
    window.addEventListener('cookie_consent_updated', tryShow);
    window.addEventListener('storage', onStorage);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('cookie_banner_visibility', onBannerVisibility);
      window.removeEventListener('cookie_consent_updated', tryShow);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.dataset.welcomeToastOpen = show ? '1' : '0';
    window.dispatchEvent(new CustomEvent('welcome_toast_visibility', { detail: { visible: show } }));
    return () => {
      document.documentElement.dataset.welcomeToastOpen = '0';
    };
  }, [show]);

  const handleClose = () => {
    setShow(false);
    localStorage.setItem('has_visited_before', 'true');
  };

  if (!mounted || !show) return null;

  return (
    <div
      className="fixed z-[85] max-w-sm w-[calc(100%-32px)] bg-[var(--bg-surface)] border border-[var(--border-control)] border-l-[3px] border-l-[var(--accent-primary)] rounded-[var(--r-lg)] p-5 shadow-[var(--shadow-overlay)]"
      style={{
        left: 'max(1rem, var(--safe-left, 0px))',
        bottom: 'calc(1.5rem + var(--safe-bottom, 0px) + var(--bottom-sticky-offset, 0px))',
      }}
      role="region"
      aria-labelledby="welcome-toast-title"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          handleClose();
        }
      }}
    >
      <button
        type="button"
        onClick={handleClose}
        className="absolute top-2 right-2 w-11 h-11 flex items-center justify-center rounded-[var(--r-md)] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
        aria-label="Cerrar bienvenida"
      >
        <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
        </svg>
      </button>

      <div className="mb-4 pr-8">
        <p className="font-mono text-[13px] font-medium text-[var(--accent-primary)] mb-1">
          Primeros pasos
        </p>
        <p id="welcome-toast-title" className="text-[16px] font-medium text-[var(--text-primary)] mb-1">
          Bienvenido a Portal Trabajo IT
        </p>
        <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed">
          Tres acciones rápidas para aprovechar el buscador y los datos salariales:
        </p>
      </div>

      <ul className="space-y-2.5 mb-5">
        <li className="flex items-start gap-2.5">
          <span className="font-mono text-[13px] font-medium px-1.5 py-0.5 rounded-[var(--r-sm)] bg-[var(--bg-subtle)] text-[var(--text-primary)] shrink-0">
            01
          </span>
          <p className="text-[14px] text-[var(--text-secondary)]">
            <strong className="font-medium text-[var(--text-primary)]">Crea tu alerta:</strong> recibe vacantes verificadas en tu correo.
          </p>
        </li>
        <li className="flex items-start gap-2.5">
          <span className="font-mono text-[13px] font-medium px-1.5 py-0.5 rounded-[var(--r-sm)] bg-[var(--bg-subtle)] text-[var(--text-primary)] shrink-0">
            02
          </span>
          <p className="text-[14px] text-[var(--text-secondary)]">
            <Link href="/salarios" onClick={handleClose} className="text-[var(--accent-primary)] hover:underline font-medium">
              Calcula tu percentil salarial
            </Link>{' '}
            por stack y ciudad.
          </p>
        </li>
        <li className="flex items-start gap-2.5">
          <span className="font-mono text-[13px] font-medium px-1.5 py-0.5 rounded-[var(--r-sm)] bg-[var(--bg-subtle)] text-[var(--text-primary)] shrink-0">
            03
          </span>
          <p className="text-[14px] text-[var(--text-secondary)]">
            <strong className="font-medium text-[var(--text-primary)]">Guarda ofertas:</strong> márcalas para compararlas después.
          </p>
        </li>
      </ul>

      <button
        type="button"
        onClick={handleClose}
        className="btn-primary w-full"
      >
        Entendido
      </button>
    </div>
  );
}
