'use client';

import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { readValidConsent } from '@/lib/consent';

interface Props {
  adsenseId?: string;
  onesignalId?: string;
  gaId?: string;
  isAdminPath?: boolean;
}

declare global {
  interface Window {
    gtag?: (...args: any[]) => void;
    loadOneSignal?: () => void;
    OneSignalDeferred?: any[];
  }
}

const EXCLUDED_ADSENSE_PREFIXES = [
  '/admin',
  '/publicar-oferta',
  '/precios',
  '/publicidad',
  '/login',
  '/registro',
  '/offline',
  '/empresa-dashboard',
  '/mi-perfil',
  '/recuperar-password',
  '/darse-de-baja',
];

function isSensitiveAnalyticsRoute(currentPath?: string): boolean {
  const path = currentPath || window.location.pathname || '/';
  const search = window.location.search || '';
  if (
    path.startsWith('/admin') ||
    path.startsWith('/offline') ||
    path.startsWith('/mi-perfil') ||
    path.startsWith('/empresa-dashboard') ||
    path.startsWith('/recuperar-password') ||
    path.startsWith('/darse-de-baja') ||
    path.startsWith('/afiliados-empresa') ||
    path.startsWith('/talento-premium')
  ) {
    return true;
  }
  return /[?&](?:token|email|session_id|tx|PayerID|auth)=/i.test(search);
}

/**
 * M04-008 / R3-M04-006: Carga diferida en cliente (fuera de <head>) de GA4, AdSense y OneSignal
 * solo tras consentimiento RGPD y en primera interacción o requestIdleCallback,
 * re-evaluando exclusiones en cada navegación SPA.
 */
export default function ThirdPartyScriptsLoader({
  adsenseId,
  onesignalId,
  gaId,
  isAdminPath = false,
}: Props) {
  const pathname = usePathname() || '/';
  const loadedRef = useRef({ ga: false, adsense: false, onesignal: false });

  useEffect(() => {
    if (isAdminPath || typeof window === 'undefined') return;

    const win = window as unknown as { dataLayer?: unknown[] };
    const dataLayer = (win.dataLayer = win.dataLayer || []);
    const gtag = (...args: any[]) => {
      dataLayer.push(args);
    };
    window.gtag = window.gtag || gtag;

    const loadGA = (): boolean => {
      if (loadedRef.current.ga) return true;
      if (!gaId || isSensitiveAnalyticsRoute(pathname)) return false;
      loadedRef.current.ga = true;
      const cleanLocation = window.location.origin + pathname;
      const gas = document.createElement('script');
      gas.async = true;
      gas.src = `https://www.googletagmanager.com/gtag/js?id=${gaId}`;
      document.head.appendChild(gas);

      window.gtag?.('js', new Date());
      window.gtag?.('config', gaId, {
        anonymize_ip: true,
        page_location: cleanLocation,
        page_path: pathname,
      });
      return true;
    };

    const loadAdSense = (): boolean => {
      if (loadedRef.current.adsense) return true;
      if (!adsenseId || EXCLUDED_ADSENSE_PREFIXES.some((p) => pathname.startsWith(p))) return false;

      loadedRef.current.adsense = true;
      const ads = document.createElement('script');
      ads.async = true;
      ads.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${adsenseId}`;
      ads.crossOrigin = 'anonymous';
      document.head.appendChild(ads);
      return true;
    };

    const loadOneSignal = (): boolean => {
      if (loadedRef.current.onesignal) return true;
      if (!onesignalId || pathname.startsWith('/admin') || pathname.startsWith('/offline')) return false;
      loadedRef.current.onesignal = true;
      const os = document.createElement('script');
      os.src = 'https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js';
      os.defer = true;
      os.onload = () => {
        window.OneSignalDeferred = window.OneSignalDeferred || [];
        window.OneSignalDeferred.push(async (OneSignal: any) => {
          await OneSignal.init({
            appId: onesignalId,
            safari_web_id: 'web.onesignal.auto.portaltrabajo',
            serviceWorkerParam: { scope: '/push/onesignal/' },
            serviceWorkerPath: 'OneSignalSDKWorker.js',
            notifyButton: { enable: false },
          });
        });
      };
      document.head.appendChild(os);
      return true;
    };

    window.loadOneSignal = () => {
      loadOneSignal();
    };

    const consent = readValidConsent();
    let idleHandle: number | null = null;
    let fallbackTimer: ReturnType<typeof setTimeout> | null = null;

    const scheduleIdle = (cb: () => void, timeoutMs = 4500) => {
      if (typeof window.requestIdleCallback === 'function') {
        idleHandle = window.requestIdleCallback(cb, { timeout: timeoutMs });
      } else {
        fallbackTimer = setTimeout(cb, Math.min(timeoutMs, 2500));
      }
    };

    const removeListeners = () => {
      window.removeEventListener('scroll', triggerInteractive);
      window.removeEventListener('pointerdown', triggerInteractive);
      window.removeEventListener('keydown', triggerInteractive);
    };

    const triggerInteractive = () => {
      const injectedGa = consent.analytics ? loadGA() : true;
      const injectedAds = consent.advertising ? loadAdSense() : true;
      const wantsPush =
        consent.notifications &&
        'Notification' in window &&
        Notification.permission === 'granted';
      const injectedOs = wantsPush ? loadOneSignal() : true;
      if (injectedGa && injectedAds && injectedOs) {
        removeListeners();
      }
    };

    if (
      consent.analytics ||
      consent.advertising ||
      (consent.notifications && 'Notification' in window && Notification.permission === 'granted')
    ) {
      window.addEventListener('scroll', triggerInteractive, { passive: true });
      window.addEventListener('pointerdown', triggerInteractive, { passive: true });
      window.addEventListener('keydown', triggerInteractive, { passive: true });
      scheduleIdle(triggerInteractive, 2500);
    }

    const onConsentUpdate = (event: Event) => {
      const detail = (event as CustomEvent)?.detail;
      if (!detail) return;
      if (detail.analytics) loadGA();
      if (detail.advertising) loadAdSense();
      if (
        detail.notifications &&
        'Notification' in window &&
        Notification.permission === 'granted'
      ) {
        loadOneSignal();
      }
    };

    window.addEventListener('cookie_consent_updated', onConsentUpdate);

    return () => {
      removeListeners();
      window.removeEventListener('cookie_consent_updated', onConsentUpdate);
      if (idleHandle !== null && typeof window.cancelIdleCallback === 'function') {
        window.cancelIdleCallback(idleHandle);
      }
      if (fallbackTimer !== null) clearTimeout(fallbackTimer);
    };
  }, [adsenseId, onesignalId, gaId, isAdminPath, pathname]);

  return null;
}
