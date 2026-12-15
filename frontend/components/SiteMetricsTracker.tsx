'use client';

import { Suspense, useEffect, useRef } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { trackPortalMetric } from '@/lib/analytics';

function TrackerInner() {
  const pathname = usePathname() || '/';
  const searchParams = useSearchParams();
  const q = searchParams?.get('q')?.trim() || '';
  const utmSourceUrl = searchParams?.get('utm_source')?.trim() || '';
  const utmMediumUrl = searchParams?.get('utm_medium')?.trim() || '';
  let utmSource = utmSourceUrl;
  let utmMedium = utmMediumUrl;
  if (typeof window !== 'undefined') {
    try {
      if (utmSourceUrl || utmMediumUrl) {
        if (!sessionStorage.getItem('portal:utm')) {
          sessionStorage.setItem(
            'portal:utm',
            JSON.stringify({ utmSource: utmSourceUrl, utmMedium: utmMediumUrl })
          );
        }
      } else {
        const savedUtm = sessionStorage.getItem('portal:utm');
        if (savedUtm) {
          const parsed = JSON.parse(savedUtm);
          utmSource = typeof parsed?.utmSource === 'string' ? parsed.utmSource : '';
          utmMedium = typeof parsed?.utmMedium === 'string' ? parsed.utmMedium : '';
        }
      }
    } catch {}
  }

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

    trackPortalMetric({
      eventType: 'pageview',
      path: pathname,
      referrer: typeof document !== 'undefined' ? document.referrer : '',
      utmSource,
      utmMedium,
    });
  }, [pathname, searchParams, utmSource, utmMedium]);

  useEffect(() => {
    if (!q || pathname.startsWith('/admin')) return;
    const normalizedQ = q.toLowerCase();
    const key = `${pathname}?q=${normalizedQ}`;
    if (lastSearchRef.current === key) return;

    let sent = false;
    let observer: MutationObserver | null = null;
    let fallbackTimer: ReturnType<typeof setTimeout> | null = null;

    const tryFlush = (): boolean => {
      if (sent) return true;
      const marker = document.querySelector<HTMLElement>('[data-search-results-count]');
      if (!marker) return false;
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
        tryFlush();
        observer?.disconnect();
      }, 2500);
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
