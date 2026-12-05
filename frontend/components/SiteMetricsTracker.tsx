'use client';

import { Suspense, useEffect, useRef } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { trackPortalMetric } from '@/lib/analytics';

function TrackerInner() {
  const pathname = usePathname() || '/';
  const searchParams = useSearchParams();
  const q = searchParams?.get('q')?.trim() || '';
  const utmSource = searchParams?.get('utm_source') || '';
  const utmMedium = searchParams?.get('utm_medium') || '';

  const lastPageviewRef = useRef<string>('');
  const lastSearchRef = useRef<string>('');

  useEffect(() => {
    if (pathname.startsWith('/admin')) return;
    if (typeof navigator !== 'undefined' && navigator.webdriver) return;
    if (typeof document !== 'undefined' && (document as any).visibilityState === 'prerender') return;
    if (lastPageviewRef.current === pathname) return;
    lastPageviewRef.current = pathname;

    trackPortalMetric({
      eventType: 'pageview',
      path: pathname,
      referrer: typeof document !== 'undefined' ? document.referrer : '',
      utmSource,
      utmMedium,
    });
  }, [pathname, utmSource, utmMedium]);

  useEffect(() => {
    if (!q || pathname.startsWith('/admin')) return;
    const key = `${pathname}?q=${q.toLowerCase()}`;
    if (lastSearchRef.current === key) return;
    lastSearchRef.current = key;

    const timer = setTimeout(() => {
      const marker = document.querySelector<HTMLElement>('[data-search-results-count]');
      const countAttr = marker?.getAttribute('data-search-results-count');
      const zeroResults = countAttr !== null && countAttr !== undefined ? Number(countAttr) === 0 : false;
      trackPortalMetric({
        eventType: 'search',
        path: pathname,
        query: q,
        zeroResults,
      });
    }, 250);

    return () => clearTimeout(timer);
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
