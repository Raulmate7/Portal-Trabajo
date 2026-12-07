'use client';

import { useEffect } from 'react';

interface ContentMetricsTrackerProps {
  slug: string;
}

export default function ContentMetricsTracker({ slug }: ContentMetricsTrackerProps) {
  useEffect(() => {
    if (!slug) return;
    if (typeof navigator !== 'undefined' && navigator.webdriver) return;
    if (typeof document !== 'undefined' && (document as any).visibilityState === 'prerender') return;

    try {
      const key = `metric:viewed:${slug}`;
      if (!sessionStorage.getItem(key)) {
        fetch('/api/metrics/content', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ slug, event: 'view' }),
          keepalive: true,
        })
          .then((res) => {
            if (res.ok) {
              try {
                sessionStorage.setItem(key, '1');
              } catch {}
            }
          })
          .catch(() => {});
      }
    } catch {
      // sessionStorage no disponible o bloqueado
    }

    const handleArticleLinkClick = (event: MouseEvent) => {
      const target = (event.target as HTMLElement | null)?.closest('a');
      if (!target) return;
      const href = target.getAttribute('href') || '';
      if (
        href.startsWith('/job/') ||
        href.startsWith('/trabajos/') ||
        href.startsWith('/en/trabajos/') ||
        href.startsWith('/trabajo-') ||
        href.startsWith('/empleo-tech/') ||
        href.startsWith('/salarios')
      ) {
        let clickKey = '';
        try {
          clickKey = `metric:cta:${slug}:${href}`;
          if (sessionStorage.getItem(clickKey)) return;
        } catch {
          // sessionStorage no disponible
        }
        const payload = JSON.stringify({ slug, event: 'cta_click' });
        if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
          const sent = navigator.sendBeacon(
            '/api/metrics/content',
            new Blob([payload], { type: 'application/json' })
          );
          if (sent && clickKey) {
            try {
              sessionStorage.setItem(clickKey, '1');
            } catch {}
          }
        } else {
          fetch('/api/metrics/content', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: payload,
            keepalive: true,
          })
            .then((res) => {
              if (res.ok && clickKey) {
                try {
                  sessionStorage.setItem(clickKey, '1');
                } catch {}
              }
            })
            .catch(() => {});
        }
      }
    };

    const articleEl = document.querySelector('article');
    articleEl?.addEventListener('click', handleArticleLinkClick, { passive: true });
    return () => {
      articleEl?.removeEventListener('click', handleArticleLinkClick);
    };
  }, [slug]);

  return null;
}
