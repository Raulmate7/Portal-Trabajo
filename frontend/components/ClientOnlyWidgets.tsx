'use client';

import { useEffect } from 'react';
import dynamic from 'next/dynamic';

const CookieBanner = dynamic(() => import('@/components/CookieBanner'), { ssr: false });
const ExitIntentPopup = dynamic(() => import('@/components/ExitIntentPopup'), { ssr: false });
const StickyMobileAd = dynamic(() => import('@/components/StickyMobileAd'), { ssr: false });
const CompareFloatingPill = dynamic(() => import('@/components/CompareFloatingPill'), { ssr: false });
const InAppNotification = dynamic(() => import('@/components/InAppNotification'), { ssr: false });
const WelcomeToast = dynamic(() => import('@/components/WelcomeToast'), { ssr: false });
const DevBreakUiToggle = dynamic(() => import('@/components/DevBreakUiToggle'), { ssr: false });
const SiteMetricsTracker = dynamic(() => import('@/components/SiteMetricsTracker'), { ssr: false });

export default function ClientOnlyWidgets() {
  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
    const registerSw = () => {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    };
    if (document.readyState === 'complete') {
      registerSw();
      return;
    }
    window.addEventListener('load', registerSw, { once: true });
    return () => window.removeEventListener('load', registerSw);
  }, []);

  return (
    <>
      <SiteMetricsTracker />
      <CookieBanner />
      <ExitIntentPopup />
      <StickyMobileAd />
      <CompareFloatingPill />
      <InAppNotification />
      <WelcomeToast />
      <DevBreakUiToggle />
    </>
  );
}
