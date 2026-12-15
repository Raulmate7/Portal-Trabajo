'use client';

import { useEffect } from 'react';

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

function readValidConsent() {
  try {
    const saved = localStorage.getItem('cookies_consent');
    if (!saved) return { analytics: false, advertising: false, notifications: false };
    const parsed = JSON.parse(saved);
    const maxAgeMs = 365 * 24 * 60 * 60 * 1000;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      typeof parsed.updatedAt !== 'number' ||
      parsed.updatedAt <= 0 ||
      Date.now() - parsed.updatedAt > maxAgeMs
    ) {
      return { analytics: false, advertising: false, notifications: false };
    }
    return {
      analytics: parsed.analytics === true,
      advertising: parsed.advertising === true,
      notifications: parsed.notifications === true,
    };
  } catch {
    return { analytics: false, advertising: false, notifications: false };
  }
}

function isSensitiveAnalyticsRoute(): boolean {
  const path = window.location.pathname || '/';
  const search = window.location.search || '';
  if (
    path.startsWith('/admin') ||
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
 * M04-008: Carga diferida en cliente (fuera de <head>) de GA4, AdSense y OneSignal
 * solo tras consentimiento RGPD y en primera interacción o requestIdleCallback.
 */
export default function ThirdPartyScriptsLoader({
  adsenseId,
  onesignalId,
  gaId,
  isAdminPath = false,
}: Props) {
  useEffect(() => {
    if (isAdminPath || typeof window === 'undefined') return;

    let adsenseLoaded = false;
    let onesignalLoaded = false;
    let gaLoaded = false;

    const dataLayer = (window.dataLayer = window.dataLayer || []);
    const gtag = (...args: any[]) => {
      dataLayer.push(args);
    };
    window.gtag = window.gtag || gtag;

    const loadGA = () => {
      if (gaLoaded || !gaId || isSensitiveAnalyticsRoute()) return;
      gaLoaded = true;
      const cleanPath = window.location.pathname || '/';
      const cleanLocation = window.location.origin + cleanPath;
      const gas = document.createElement('script');
      gas.async = true;
      gas.src = `https://www.googletagmanager.com/gtag/js?id=${gaId}`;
      document.head.appendChild(gas);

      window.gtag?.('js', new Date());
      window.gtag?.('config', gaId, {
        anonymize_ip: true,
        page_location: cleanLocation,
        page_path: cleanPath,
      });
    };

    const loadAdSense = () => {
      if (adsenseLoaded || !adsenseId || window.location.pathname.startsWith('/admin')) return;
      const excludedPaths = ['/publicar-oferta', '/precios', '/publicidad'];
      if (excludedPaths.some((p) => window.location.pathname.startsWith(p))) return;

      adsenseLoaded = true;
      const ads = document.createElement('script');
      ads.async = true;
      ads.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${adsenseId}`;
      ads.crossOrigin = 'anonymous';
      document.head.appendChild(ads);
    };

    const loadOneSignal = () => {
      if (onesignalLoaded || !onesignalId || window.location.pathname.startsWith('/admin')) return;
      onesignalLoaded = true;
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
    };

    window.loadOneSignal = loadOneSignal;

    const consent = readValidConsent();
    if (consent.analytics) {
      loadGA();
    }

    let idleHandle: number | null = null;
    let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleIdle = (cb: () => void) => {
      if (typeof window.requestIdleCallback === 'function') {
        idleHandle = window.requestIdleCallback(cb, { timeout: 4500 });
      } else {
        fallbackTimer = setTimeout(cb, 3500);
      }
    };

    const triggerInteractive = () => {
      window.removeEventListener('scroll', triggerInteractive);
      window.removeEventListener('pointerdown', triggerInteractive);
      window.removeEventListener('keydown', triggerInteractive);
      if (consent.advertising) loadAdSense();
      if (
        consent.notifications &&
        'Notification' in window &&
        Notification.permission === 'granted'
      ) {
        loadOneSignal();
      }
    };

    if (
      consent.advertising ||
      (consent.notifications && 'Notification' in window && Notification.permission === 'granted')
    ) {
      window.addEventListener('scroll', triggerInteractive, { passive: true });
      window.addEventListener('pointerdown', triggerInteractive, { passive: true });
      window.addEventListener('keydown', triggerInteractive, { passive: true });
      scheduleIdle(triggerInteractive);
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
      window.removeEventListener('scroll', triggerInteractive);
      window.removeEventListener('pointerdown', triggerInteractive);
      window.removeEventListener('keydown', triggerInteractive);
      window.removeEventListener('cookie_consent_updated', onConsentUpdate);
      if (idleHandle !== null && typeof window.cancelIdleCallback === 'function') {
        window.cancelIdleCallback(idleHandle);
      }
      if (fallbackTimer !== null) clearTimeout(fallbackTimer);
    };
  }, [adsenseId, onesignalId, gaId, isAdminPath]);

  return null;
}
