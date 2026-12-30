'use client';

import { Suspense, useEffect, useRef } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { trackPortalMetric } from '@/lib/analytics';
import {
  extractUtmFromSearchParams,
  readFirstTouchUtm,
  saveFirstTouchUtm,
} from '@/lib/utmAttribution';

function TrackerInner() {
  const pathname = usePathname() || '/';
  const searchParams = useSearchParams();
  const q = searchParams?.get('q')?.trim() || '';

  const lastPageviewRef = useRef<string>('');
  const lastSearchRef = useRef<string>('');

  useEffect(() => {
    if (pathname.startsWith('/admin')) return;
    if (typeof navigator !== 'undefined' && navigator.webdriver) return;
    if (typeof document !== 'undefined' && (document as any).visibilityState === 'prerender') return;
    const qs = searchParams?.toString() || '';
    const viewKey = qs ? `${pathname}?${qs}` : pathname;
    if (lastPageviewRef.current === viewKey) return;
    lastPageviewRef.current = viewKey;

    // Fase 5: atribución first-touch en sessionStorage (utm_source, medium, campaign, content, term)
    const incomingUtms = extractUtmFromSearchParams(searchParams);
    const activeUtms =
      Object.keys(incomingUtms).length > 0 ? saveFirstTouchUtm(incomingUtms) : readFirstTouchUtm();
    const effectiveUtmSource = activeUtms.utm_source || '';
    const effectiveUtmMedium = activeUtms.utm_medium || '';

    trackPortalMetric({
      eventType: 'pageview',
      path: pathname,
      referrer: typeof document !== 'undefined' ? document.referrer : '',
      utmSource: effectiveUtmSource,
      utmMedium: effectiveUtmMedium,
    });
  }, [pathname, searchParams]);

  useEffect(() => {
    if (!q || pathname.startsWith('/admin')) return;
    const normalizedQ = q.toLowerCase();
    const key = `${pathname}?q=${normalizedQ}`;
    if (lastSearchRef.current === key) return;

    let sent = false;
    let observer: MutationObserver | null = null;
    let fallbackTimer: ReturnType<typeof setTimeout> | null = null;

    const tryFlush = (forceSend = false): boolean => {
      if (sent) return true;
      const marker = document.querySelector<HTMLElement>('[data-search-results-count]');
      if (!marker) {
        if (!forceSend) return false;
        sent = true;
        lastSearchRef.current = key;
        trackPortalMetric({
          eventType: 'search',
          path: pathname,
          query: q,
        });
        return true;
      }
      const markerQuery = marker.getAttribute('data-search-query');
      if (markerQuery !== null && markerQuery !== normalizedQ) return false;
      const countAttr = marker.getAttribute('data-search-results-count');
      const zeroResults = countAttr !== null && countAttr !== undefined ? Number(countAttr) === 0 : false;
      sent = true;
      lastSearchRef.current = key;
      trackPortalMetric({
        eventType: 'search',
        path: pathname,
        query: q,
        zeroResults,
      });
      return true;
    };

    if (!tryFlush()) {
      observer = new MutationObserver(() => {
        if (tryFlush()) {
          observer?.disconnect();
          if (fallbackTimer) clearTimeout(fallbackTimer);
        }
      });
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['data-search-results-count', 'data-search-query'],
      });
      fallbackTimer = setTimeout(() => {
        tryFlush(true);
        observer?.disconnect();
      }, 5000);
    }

    return () => {
      observer?.disconnect();
      if (fallbackTimer) clearTimeout(fallbackTimer);
    };
  }, [pathname, q]);

  return null;
}

export default function SiteMetricsTracker() {
  return (
    <Suspense fallback={null}>
      <TrackerInner />
    </Suspense>
  );
}
