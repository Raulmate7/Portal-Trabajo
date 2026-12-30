'use client';

import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

interface CookiePreferences {
  essential: boolean;
  analytics: boolean;
  advertising: boolean;
  notifications: boolean;
  policyVersion?: string;
  updatedAt?: number;
}

const COOKIE_POLICY_VERSION = 'v2026.12';
const CONSENT_MAX_AGE_MS = 365 * 24 * 60 * 60 * 1000; // 12 meses (<= 24 meses Guía AEPD, LEG-027)

const BANNER_COPY = {
  es: {
    title: 'Preferencias de privacidad y cookies',
    desc: 'Utilizamos cookies técnicas necesarias para el funcionamiento del portal, así como cookies analíticas y publicitarias propias y de terceros para medir el uso y mostrar ofertas relevantes. Puedes aceptar todas, rechazar las opcionales o configurar tus preferencias.',
    moreDetails: 'Más detalles en nuestra',
    cookiesLabel: 'Política de Cookies',
    and: 'y',
    privacyLabel: 'Política de Privacidad',
    reject: 'Rechazar no esenciales',
    configure: 'Configurar',
    accept: 'Aceptar todas',
    configTitle: 'Panel de configuración de preferencias de cookies',
    configDesc: 'Gestiona el uso de cookies y almacenamiento según tus preferencias. Las técnicas son imprescindibles.',
    backBtn: '✕ Volver',
    backAria: 'Cerrar panel de configuración',
    essentialTitle: 'Técnicas y Necesarias',
    essentialBadge: 'Obligatorias',
    essentialDesc: 'Permiten la navegación segura, autenticación básica y guardar tus preferencias de consentimiento.',
    analyticsTitle: 'Analítica y Rendimiento',
    analyticsAria: 'Activar cookies de analítica y rendimiento',
    analyticsDesc: 'Miden el número de visitas, páginas populares y tiempos de carga para optimizar la experiencia (Google Analytics).',
    advertisingTitle: 'Publicidad Contextual',
    advertisingAria: 'Activar cookies de publicidad contextual',
    advertisingDesc: 'Permiten financiar el portal gratuito mostrando anuncios relevantes mediante Google AdSense.',
    notificationsTitle: 'Notificaciones Push',
    notificationsAria: 'Activar SDK de notificaciones push (OneSignal)',
    notificationsDesc: 'Habilita avisos voluntarios de nuevas vacantes en tu navegador mediante OneSignal (requiere permiso del navegador).',
    rejectAll: 'Rechazar todas',
    saveCustom: 'Guardar mi selección',
    acceptAll: 'Aceptar todas',
  },
  en: {
    title: 'Privacy and cookie preferences',
    desc: 'We use strictly necessary technical cookies for the site to operate, as well as optional analytics and advertising cookies to measure usage and show relevant listings. You can accept all cookies, reject non-essential ones, or customize your preferences.',
    moreDetails: 'More details in our',
    cookiesLabel: 'Cookie Policy',
    and: 'and',
    privacyLabel: 'Privacy Policy',
    reject: 'Reject non-essential',
    configure: 'Settings',
    accept: 'Accept all',
    configTitle: 'Cookie and privacy preference settings',
    configDesc: 'Manage optional storage and cookies by category. Technical cookies are strictly necessary.',
    backBtn: '✕ Back',
    backAria: 'Close settings panel',
    essentialTitle: 'Strictly Necessary',
    essentialBadge: 'Required',
    essentialDesc: 'Enable secure navigation, session authentication, and saving your consent choices.',
    analyticsTitle: 'Analytics & Performance',
    analyticsAria: 'Enable analytics and performance cookies',
    analyticsDesc: 'Measure page visits, popular routes, and load performance to improve the platform (Google Analytics).',
    advertisingTitle: 'Contextual Advertising',
    advertisingAria: 'Enable contextual advertising cookies',
    advertisingDesc: 'Help keep the job board free by displaying relevant listings and ads via Google AdSense.',
    notificationsTitle: 'Push Notifications',
    notificationsAria: 'Enable push notifications SDK (OneSignal)',
    notificationsDesc: 'Allow optional browser job alerts via OneSignal (only active if browser permission is granted).',
    rejectAll: 'Reject all',
    saveCustom: 'Save selection',
    acceptAll: 'Accept all',
  },
  ca: {
    title: 'Preferències de privacitat i cookies',
    desc: 'Utilitzem cookies tècniques necessàries per al funcionament del portal, així com cookies analítiques i publicitàries opcionals per entendre l’ús del web i mostrar ofertes rellevants. Pots acceptar-les totes, rebutjar les opcionals o configurar les teves preferències.',
    moreDetails: 'Més detalls a la nostra',
    cookiesLabel: 'Política de Cookies',
    and: 'i',
    privacyLabel: 'Política de Privacitat',
    reject: 'Rebutjar no essencials',
    configure: 'Configurar',
    accept: 'Acceptar totes',
    configTitle: 'Tauler de configuració de preferències de cookies',
    configDesc: 'Gestiona l’ús de cookies segons les teves preferències. Les tècniques són imprescindibles.',
    backBtn: '✕ Tornar',
    backAria: 'Tancar tauler de configuració',
    essentialTitle: 'Tècniques i Necessàries',
    essentialBadge: 'Obligatòries',
    essentialDesc: 'Permeten la navegació segura, l’autenticació bàsica i desar les preferències de consentiment.',
    analyticsTitle: 'Analítica i Rendiment',
    analyticsAria: 'Activar cookies d’analítica i rendiment',
    analyticsDesc: 'Mesuren visites, rutes populars i temps de càrrega per optimitzar l’experiència (Google Analytics).',
    advertisingTitle: 'Publicitat Contextual',
    advertisingAria: 'Activar cookies de publicitat contextual',
    advertisingDesc: 'Permeten finançar el portal gratuït mostrant anuncis rellevants mitjançant Google AdSense.',
    notificationsTitle: 'Notificacions Push',
    notificationsAria: 'Activar SDK de notificacions push (OneSignal)',
    notificationsDesc: 'Habilita avisos voluntaris de noves vacants al navegador amb OneSignal (requereix permís del navegador).',
    rejectAll: 'Rebutjar totes',
    saveCustom: 'Desar la meva selecció',
    acceptAll: 'Acceptar totes',
  },
  eu: {
    title: 'Pribatutasun eta cookie hobespenak',
    desc: 'Atariak funtzionatzeko ezinbesteko cookie teknikoak erabiltzen ditugu, baita aukerako cookie analitikoak eta publizitatekoak ere, webgunearen erabilera ulertzeko eta eskaintza egokiak erakusteko. Guztiak onartu, aukerakoak baztertu edo zure hobespenak konfigura ditzakezu.',
    moreDetails: 'Xehetasun gehiago gure',
    cookiesLabel: 'Cookie Politikan',
    and: 'eta',
    privacyLabel: 'Pribatutasun Politikan',
    reject: 'Ez-funtsezkoak baztertu',
    configure: 'Konfiguratu',
    accept: 'Guztiak onartu',
    configTitle: 'Cookieen eta pribatutasunaren ezarpenak',
    configDesc: 'Kudeatu aukerako cookieak kategoriaren arabera. Cookie teknikoak ezinbestekoak dira.',
    backBtn: '✕ Itzuli',
    backAria: 'Itxi ezarpen panela',
    essentialTitle: 'Teknikoak eta Beharrezkoak',
    essentialBadge: 'Beharrezkoak',
    essentialDesc: 'Nabigazio segurua, oinarrizko autentifikazioa eta zure baimen hobespenak gordetzea ahalbidetzen dute.',
    analyticsTitle: 'Analitika eta Errendimendua',
    analyticsAria: 'Aktibatu analitika eta errendimendu cookieak',
    analyticsDesc: 'Bisitak, orri nagusiak eta karga-denborak neurtzen dituzte esperientzia hobetzeko (Google Analytics).',
    advertisingTitle: 'Publizitate Testuingurukoa',
    advertisingAria: 'Aktibatu publizitate testuinguruko cookieak',
    advertisingDesc: 'Doako ataria finantzatzen dute iragarki egokiak erakutsiz Google AdSense bidez.',
    notificationsTitle: 'Push Jakinarazpenak',
    notificationsAria: 'Aktibatu push jakinarazpenen SDKa (OneSignal)',
    notificationsDesc: 'Nabigatzailean lan-eskaintza berrien borondatezko abisuak gaitzen ditu OneSignal bidez.',
    rejectAll: 'Guztiak baztertu',
    saveCustom: 'Gorde hautaketa',
    acceptAll: 'Guztiak onartu',
  },
} as const;

export default function CookieBanner() {
  const pathname = usePathname() || '/';
  const locale = pathname.startsWith('/en/') || pathname === '/en'
    ? 'en'
    : pathname.startsWith('/ca/') || pathname === '/ca'
    ? 'ca'
    : pathname.startsWith('/eu/') || pathname === '/eu'
    ? 'eu'
    : 'es';
  const copy = BANNER_COPY[locale];

  const [show, setShow] = useState(false);
  const [showConfig, setShowConfig] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const prevFocusedRef = useRef<HTMLElement | null>(null);
  const [preferences, setPreferences] = useState<CookiePreferences>({
    essential: true,
    analytics: false,
    advertising: false,
    notifications: false,
  });

  const updateGtagConsent = (analytics: boolean, ads: boolean) => {
    if (typeof window !== 'undefined' && typeof (window as any).gtag === 'function') {
      (window as any).gtag('consent', 'update', {
        analytics_storage: analytics ? 'granted' : 'denied',
        ad_storage: ads ? 'granted' : 'denied',
        ad_user_data: ads ? 'granted' : 'denied',
        ad_personalization: ads ? 'granted' : 'denied',
      });
    }
  };

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.dataset.cookieBannerOpen = show ? '1' : '0';
    window.dispatchEvent(new CustomEvent('cookie_banner_visibility', { detail: { visible: show } }));
    return () => {
      document.documentElement.dataset.cookieBannerOpen = '0';
    };
  }, [show]);

  const notifyConsentUpdate = (prefs: CookiePreferences) => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('cookie_consent_updated', { detail: prefs }));
    }
  };

  const purgeNonEssentialStorage = (
    categories: { analytics: boolean; advertising: boolean; notifications: boolean } = {
      analytics: false,
      advertising: false,
      notifications: false,
    }
  ) => {
    if (typeof window === 'undefined') return;
    const revokeAnalytics = !categories.analytics;
    const revokeAds = !categories.advertising;
    const revokeNotifications = !categories.notifications;

    try {
      if (revokeAnalytics) {
        localStorage.removeItem('affiliate_cta_variant');
        localStorage.removeItem('newsletter_cta_variant');
        localStorage.removeItem('user_streak');
        localStorage.removeItem('portal_streak_data');
      }
      if (revokeNotifications) {
        const keysToRemove: string[] = [];
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i);
          if (key && (key.toLowerCase().includes('onesignal') || key.startsWith('os_'))) {
            keysToRemove.push(key);
          }
        }
        keysToRemove.forEach((k) => localStorage.removeItem(k));
      }
    } catch {}

    if (revokeNotifications) {
      try {
        if ('indexedDB' in window && typeof window.indexedDB.deleteDatabase === 'function') {
          window.indexedDB.deleteDatabase('ONE_SIGNAL_SDK_DB');
        }
        const w = window as any;
        if (Array.isArray(w.OneSignalDeferred)) {
          w.OneSignalDeferred.push((OneSignal: any) => {
            try { OneSignal?.User?.PushSubscription?.optOut?.(); } catch {}
          });
        }
      } catch {}
    }

    try {
      const cookiesToPurge: string[] = [];
      if (revokeAnalytics) {
        cookiesToPurge.push('_ga', '_gid', '_gat', 'portal_streak_sig');
      }
      if (revokeAds) {
        cookiesToPurge.push('__gads', '__gpi', '_gcl_au', '_fbp');
      }
      if (revokeNotifications) {
        cookiesToPurge.push('__os_', 'onesignal');
      }
      if (cookiesToPurge.length === 0) return;

      const currentCookies = document.cookie.split(';');
      const hostname = window.location.hostname;
      const domainParts = hostname.split('.');
      const rootDomain = domainParts.length > 1 ? '.' + domainParts.slice(-2).join('.') : hostname;

      for (const cookieStr of currentCookies) {
        const name = cookieStr.split('=')[0].trim();
        const lower = name.toLowerCase();
        const shouldPurge = cookiesToPurge.some((prefix) => lower === prefix || lower.startsWith(prefix));
        if (shouldPurge) {
          document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/;`;
          document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/; domain=${hostname};`;
          document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/; domain=${rootDomain};`;
        }
      }
    } catch {}
  };

  useEffect(() => {
    const savedConsent = localStorage.getItem('cookies_consent');
    localStorage.removeItem('cookies_accepted');

    if (savedConsent) {
      try {
        const parsed = JSON.parse(savedConsent);
        const updatedAt = typeof parsed.updatedAt === 'number' ? parsed.updatedAt : 0;
        if (!updatedAt || Date.now() - updatedAt > CONSENT_MAX_AGE_MS) {
          localStorage.removeItem('cookies_consent');
          updateGtagConsent(false, false);
          setShow(true);
        } else {
          const prefs: CookiePreferences = {
            essential: true,
            analytics: parsed.analytics === true,
            advertising: parsed.advertising === true,
            notifications: parsed.notifications === true,
            updatedAt,
          };
          setPreferences(prefs);
          updateGtagConsent(prefs.analytics, prefs.advertising);
          notifyConsentUpdate(prefs);
        }
      } catch {
        localStorage.removeItem('cookies_consent');
        const failClosed: CookiePreferences = { essential: true, analytics: false, advertising: false, notifications: false };
        setPreferences(failClosed);
        updateGtagConsent(false, false);
        notifyConsentUpdate(failClosed);
        setShow(true);
      }
    } else {
      const defaultPrefs: CookiePreferences = { essential: true, analytics: false, advertising: false, notifications: false };
      updateGtagConsent(false, false);
      notifyConsentUpdate(defaultPrefs);
      setShow(true);
    }

    const handleOpenPreferences = () => {
      setShowConfig(true);
      setShow(true);
    };

    window.addEventListener('open_cookie_preferences', handleOpenPreferences);
    const handleEscConfig = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowConfig(false);
      }
    };
    window.addEventListener('keydown', handleEscConfig);
    return () => {
      window.removeEventListener('open_cookie_preferences', handleOpenPreferences);
      window.removeEventListener('keydown', handleEscConfig);
    };
  }, []);

  useEffect(() => {
    if (!show || !showConfig) {
      if (prevFocusedRef.current && typeof prevFocusedRef.current.focus === 'function') {
        prevFocusedRef.current.focus();
        prevFocusedRef.current = null;
      }
      return;
    }

    prevFocusedRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const container = dialogRef.current;
    const focusTimer = window.requestAnimationFrame(() => {
      const firstFocusable = container?.querySelector<HTMLElement>(
        'button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );
      firstFocusable?.focus();
    });

    const handleTrap = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || !container) return;
      const focusables = Array.from<HTMLElement>(
        container.querySelectorAll<HTMLElement>(
          'button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      ).filter(
        (el: HTMLElement) =>
          el.getClientRects().length > 0 &&
          !el.hasAttribute('hidden') &&
          window.getComputedStyle(el).visibility !== 'hidden'
      );
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', handleTrap);
    return () => {
      window.cancelAnimationFrame(focusTimer);
      document.removeEventListener('keydown', handleTrap);
    };
  }, [show, showConfig]);

  const handleAcceptAll = () => {
    const allConsents: CookiePreferences = {
      essential: true,
      analytics: true,
      advertising: true,
      notifications: true,
      policyVersion: COOKIE_POLICY_VERSION,
      updatedAt: Date.now(),
    };
    localStorage.setItem('cookies_consent', JSON.stringify(allConsents));
    setPreferences(allConsents);
    updateGtagConsent(true, true);
    notifyConsentUpdate(allConsents);
    setShow(false);
    setShowConfig(false);
  };

  const revokeServerCookies = () => {
    if (typeof window !== 'undefined') {
      fetch('/api/streak', { method: 'DELETE', keepalive: true }).catch(() => {});
    }
  };

  const handleRejectAll = () => {
    const onlyEssential: CookiePreferences = {
      essential: true,
      analytics: false,
      advertising: false,
      notifications: false,
      policyVersion: COOKIE_POLICY_VERSION,
      updatedAt: Date.now(),
    };
    localStorage.setItem('cookies_consent', JSON.stringify(onlyEssential));
    purgeNonEssentialStorage({ analytics: false, advertising: false, notifications: false });
    revokeServerCookies();
    setPreferences(onlyEssential);
    updateGtagConsent(false, false);
    notifyConsentUpdate(onlyEssential);
    setShow(false);
    setShowConfig(false);
  };

  const handleSaveCustom = () => {
    const customConsents: CookiePreferences = {
      essential: true,
      analytics: preferences.analytics,
      advertising: preferences.advertising,
      notifications: preferences.notifications,
      policyVersion: COOKIE_POLICY_VERSION,
      updatedAt: Date.now(),
    };
    localStorage.setItem('cookies_consent', JSON.stringify(customConsents));
    // R3-M09-017: Purga granular por categoría (no borrar cookies/racha de categorías aceptadas)
    purgeNonEssentialStorage({
      analytics: preferences.analytics,
      advertising: preferences.advertising,
      notifications: preferences.notifications,
    });
    if (!preferences.analytics) {
      revokeServerCookies();
    }
    updateGtagConsent(preferences.analytics, preferences.advertising);
    notifyConsentUpdate(customConsents);
    setShow(false);
    setShowConfig(false);
  };

  if (!show) return null;

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal={showConfig || undefined}
      aria-labelledby="cookie-banner-title"
      aria-describedby="cookie-banner-desc"
      className="fixed bottom-0 inset-x-0 bg-[var(--p-inv-bg)] text-[var(--p-inv-ink)] py-5 z-50 border-t border-white/15 shadow-[var(--shadow-overlay)] pb-[calc(20px+env(safe-area-inset-bottom))]"
    >
      <div className="wrap max-h-[55vh] overflow-y-auto">
        {!showConfig ? (
          <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-5">
            <div className="text-left max-w-3xl">
              <h3 id="cookie-banner-title" className="text-[16px] font-medium text-[var(--p-inv-ink)] mb-1.5">
                {copy.title}
              </h3>
              <p id="cookie-banner-desc" className="text-[14px] text-[var(--p-inv-muted)] leading-relaxed">
                {copy.desc} {copy.moreDetails}{' '}
                <Link href="/cookies" className="underline text-[var(--p-inv-accent)] hover:text-white font-medium">
                  {copy.cookiesLabel}
                </Link>{' '}
                {copy.and}{' '}
                <Link href="/privacy" className="underline text-[var(--p-inv-accent)] hover:text-white font-medium">
                  {copy.privacyLabel}
                </Link>.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 w-full lg:w-auto shrink-0">
              <button
                type="button"
                onClick={handleRejectAll}
                className="flex-1 sm:flex-none min-h-[44px] px-5 rounded-[var(--r-btn)] bg-[var(--p-inv-surface)] hover:bg-white/15 text-[var(--p-inv-ink)] border border-white/30 text-[14px] font-medium text-center whitespace-nowrap cursor-pointer"
              >
                {copy.reject}
              </button>
              <button
                type="button"
                onClick={handleAcceptAll}
                className="flex-1 sm:flex-none min-h-[44px] px-5 rounded-[var(--r-btn)] bg-[var(--p-inv-surface)] hover:bg-white/15 text-[var(--p-inv-ink)] border border-white/30 text-[14px] font-medium text-center whitespace-nowrap cursor-pointer"
              >
                {copy.accept}
              </button>
              <button
                type="button"
                onClick={() => setShowConfig(true)}
                className="min-h-[44px] px-4 rounded-[var(--r-btn)] bg-transparent hover:bg-white/10 text-[var(--p-inv-muted)] hover:text-[var(--p-inv-ink)] border border-white/15 text-[14px] font-medium text-center cursor-pointer"
              >
                {copy.configure}
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex justify-between items-start gap-4 border-b border-white/12 pb-3">
              <div>
                <h3 className="text-[16px] font-medium text-[var(--p-inv-ink)]">
                  {copy.configTitle}
                </h3>
                <p className="text-[13px] text-[var(--p-inv-muted)] mt-0.5">
                  {copy.configDesc}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowConfig(false)}
                className="min-h-[44px] px-3 rounded-[var(--r-md)] text-[var(--p-inv-muted)] hover:text-[var(--p-inv-ink)] hover:bg-white/10 text-[14px] font-medium cursor-pointer shrink-0"
                aria-label={copy.backAria}
              >
                {copy.backBtn}
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="p-4 bg-[var(--p-inv-surface)] rounded-[var(--r-md)] border border-white/12">
                <div className="flex justify-between items-center mb-1.5">
                  <span className="text-[14px] font-medium text-[var(--p-inv-ink)]">{copy.essentialTitle}</span>
                  <span className="font-mono text-[13px] text-[#34d399] font-medium">
                    {copy.essentialBadge}
                  </span>
                </div>
                <p className="text-[13px] text-[var(--p-inv-muted)] leading-snug">
                  {copy.essentialDesc}
                </p>
              </div>

              <div className="p-4 bg-[var(--p-inv-surface)] rounded-[var(--r-md)] border border-white/12">
                <div className="flex justify-between items-center mb-1.5">
                  <span className="text-[14px] font-medium text-[var(--p-inv-ink)]">{copy.analyticsTitle}</span>
                  <label className="relative inline-flex items-center min-h-[44px] min-w-[44px] justify-end cursor-pointer">
                    <input
                      type="checkbox"
                      checked={preferences.analytics}
                      onChange={(e) => setPreferences({ ...preferences, analytics: e.target.checked })}
                      className="sr-only peer"
                      aria-label={copy.analyticsAria}
                    />
                    <div className="w-10 h-5 bg-white/20 rounded-full peer peer-checked:after:translate-x-5 after:content-[''] after:absolute after:top-[14px] after:right-[22px] peer-checked:after:right-[22px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-transform peer-checked:bg-[var(--p-action)]" />
                  </label>
                </div>
                <p className="text-[13px] text-[var(--p-inv-muted)] leading-snug">
                  {copy.analyticsDesc}
                </p>
              </div>

              <div className="p-4 bg-[var(--p-inv-surface)] rounded-[var(--r-md)] border border-white/12">
                <div className="flex justify-between items-center mb-1.5">
                  <span className="text-[14px] font-medium text-[var(--p-inv-ink)]">{copy.advertisingTitle}</span>
                  <label className="relative inline-flex items-center min-h-[44px] min-w-[44px] justify-end cursor-pointer">
                    <input
                      type="checkbox"
                      checked={preferences.advertising}
                      onChange={(e) => setPreferences({ ...preferences, advertising: e.target.checked })}
                      className="sr-only peer"
                      aria-label={copy.advertisingAria}
                    />
                    <div className="w-10 h-5 bg-white/20 rounded-full peer peer-checked:after:translate-x-5 after:content-[''] after:absolute after:top-[14px] after:right-[22px] peer-checked:after:right-[22px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-transform peer-checked:bg-[var(--p-action)]" />
                  </label>
                </div>
                <p className="text-[13px] text-[var(--p-inv-muted)] leading-snug">
                  {copy.advertisingDesc}
                </p>
              </div>

              <div className="p-4 bg-[var(--p-inv-surface)] rounded-[var(--r-md)] border border-white/12">
                <div className="flex justify-between items-center mb-1.5">
                  <span className="text-[14px] font-medium text-[var(--p-inv-ink)]">{copy.notificationsTitle}</span>
                  <label className="relative inline-flex items-center min-h-[44px] min-w-[44px] justify-end cursor-pointer">
                    <input
                      type="checkbox"
                      checked={preferences.notifications}
                      onChange={(e) => setPreferences({ ...preferences, notifications: e.target.checked })}
                      className="sr-only peer"
                      aria-label={copy.notificationsAria}
                    />
                    <div className="w-10 h-5 bg-white/20 rounded-full peer peer-checked:after:translate-x-5 after:content-[''] after:absolute after:top-[14px] after:right-[22px] peer-checked:after:right-[22px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-transform peer-checked:bg-[var(--p-action)]" />
                  </label>
                </div>
                <p className="text-[13px] text-[var(--p-inv-muted)] leading-snug">
                  {copy.notificationsDesc}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2.5 pt-3 border-t border-white/12">
              <button
                type="button"
                onClick={handleRejectAll}
                className="min-h-[44px] px-5 rounded-[var(--r-btn)] bg-[var(--p-inv-surface)] hover:bg-white/15 text-[var(--p-inv-ink)] border border-white/30 text-[14px] font-medium cursor-pointer"
              >
                {copy.rejectAll}
              </button>
              <button
                type="button"
                onClick={handleAcceptAll}
                className="min-h-[44px] px-5 rounded-[var(--r-btn)] bg-[var(--p-inv-surface)] hover:bg-white/15 text-[var(--p-inv-ink)] border border-white/30 text-[14px] font-medium cursor-pointer"
              >
                {copy.acceptAll}
              </button>
              <button
                type="button"
                onClick={handleSaveCustom}
                className="min-h-[44px] px-4 rounded-[var(--r-btn)] bg-white/15 hover:bg-white/25 text-[var(--p-inv-ink)] text-[14px] font-medium cursor-pointer"
              >
                {copy.saveCustom}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
