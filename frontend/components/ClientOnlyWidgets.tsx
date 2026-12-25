'use client';

import { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { usePathname } from 'next/navigation';
import ThirdPartyScriptsLoader from '@/components/ThirdPartyScriptsLoader';

const CookieBanner = dynamic(() => import('@/components/CookieBanner'), { ssr: false });
const ExitIntentPopup = dynamic(() => import('@/components/ExitIntentPopup'), { ssr: false });
const StickyMobileAd = dynamic(() => import('@/components/StickyMobileAd'), { ssr: false });
const CompareFloatingPill = dynamic(() => import('@/components/CompareFloatingPill'), { ssr: false });
const SaveJobToastHost = dynamic(() => import('@/components/SaveJobToastHost'), { ssr: false });
const InAppNotification = dynamic(() => import('@/components/InAppNotification'), { ssr: false });
const WelcomeToast = dynamic(() => import('@/components/WelcomeToast'), { ssr: false });
const DevBreakUiToggle =
  process.env.NODE_ENV === 'development'
    ? dynamic(() => import('@/components/DevBreakUiToggle'), { ssr: false })
    : () => null;
const SiteMetricsTracker = dynamic(() => import('@/components/SiteMetricsTracker'), { ssr: false });

interface ClientOnlyWidgetsProps {
  adsenseClientId?: string;
  onesignalAppId?: string;
  gaMeasurementId?: string;
  isAdminPath?: boolean;
}

export default function ClientOnlyWidgets({
  adsenseClientId,
  onesignalAppId,
  gaMeasurementId,
  isAdminPath = false,
}: ClientOnlyWidgetsProps) {
  const pathname = usePathname() || '';
  const effectiveIsAdminPath = isAdminPath || pathname.startsWith('/admin');
  const isOfflinePath = pathname.startsWith('/offline');
  const isFocusedFlow =
    effectiveIsAdminPath ||
    isOfflinePath ||
    pathname.startsWith('/login') ||
    pathname.startsWith('/registro') ||
    pathname.startsWith('/recuperar-password') ||
    pathname.startsWith('/publicar-oferta');

  const adsenseSlot = (process.env.NEXT_PUBLIC_ADSENSE_SLOT_MOBILE_ANCHOR || '3344556677').trim();
  const hasRealStickyAdInventory = Boolean(
    (adsenseClientId || process.env.NEXT_PUBLIC_ADSENSE_CLIENT_ID || '').trim() &&
    adsenseSlot &&
    adsenseSlot !== '3344556677'
  );

  const [mountExitIntent, setMountExitIntent] = useState(false);
  const [mountInAppNotif, setMountInAppNotif] = useState(false);
  const [mountWelcomeToast, setMountWelcomeToast] = useState(false);
  const [mountStickyMobileAd, setMountStickyMobileAd] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || effectiveIsAdminPath || isOfflinePath) return;

    let idleId: number | null = null;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    let loadHandler: (() => void) | null = null;

    if ('serviceWorker' in navigator) {
      const registerSw = () => {
        navigator.serviceWorker.register('/sw.js').catch(() => {});
      };
      if (document.readyState === 'complete') {
        registerSw();
      } else {
        loadHandler = registerSw;
        window.addEventListener('load', registerSw, { once: true });
      }
    }

    // M04-017 / R3-M04-011: Pre-chequeo ligero tras idle antes de descargar chunks condicionales
    const scheduleConditional = () => {
      if (isFocusedFlow) return;
      try {
        const supportsFinePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
        if (supportsFinePointer && localStorage.getItem('exit_popup_already_shown') !== 'true') {
          setMountExitIntent(true);
        }
        if (localStorage.getItem('subscriber_tech_keywords')) {
          setMountInAppNotif(true);
        }
        if (localStorage.getItem('has_visited_before') !== 'true') {
          setMountWelcomeToast(true);
        }
        if (hasRealStickyAdInventory && window.matchMedia('(max-width: 767px)').matches) {
          setMountStickyMobileAd(true);
        }
      } catch {}
    };

    if (typeof window.requestIdleCallback === 'function') {
      idleId = window.requestIdleCallback(scheduleConditional, { timeout: 2500 });
    } else {
      timerId = setTimeout(scheduleConditional, 1200);
    }

    return () => {
      if (loadHandler) window.removeEventListener('load', loadHandler);
      if (idleId !== null && typeof window.cancelIdleCallback === 'function') {
        window.cancelIdleCallback(idleId);
      }
      if (timerId !== null) clearTimeout(timerId);
    };
  }, [effectiveIsAdminPath, isOfflinePath, isFocusedFlow, hasRealStickyAdInventory]);

  return (
    <div id="portal-global-overlays">
      <ThirdPartyScriptsLoader
        adsenseId={adsenseClientId}
        onesignalId={onesignalAppId}
        gaId={gaMeasurementId}
        isAdminPath={effectiveIsAdminPath || isOfflinePath}
      />
      {!effectiveIsAdminPath && !isOfflinePath && <SiteMetricsTracker />}
      <CookieBanner />
      {!isFocusedFlow && mountExitIntent && <ExitIntentPopup />}
      {!isFocusedFlow && mountStickyMobileAd && hasRealStickyAdInventory && <StickyMobileAd />}
      {!isFocusedFlow && <CompareFloatingPill />}
      {!effectiveIsAdminPath && !isOfflinePath && <SaveJobToastHost />}
      {!isFocusedFlow && mountInAppNotif && <InAppNotification />}
      {!isFocusedFlow && mountWelcomeToast && <WelcomeToast />}
      {process.env.NODE_ENV === 'development' && <DevBreakUiToggle />}
    </div>
  );
}
