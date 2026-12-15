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
      if (/^\/(?:(?:en|ca|eu)\/)?(?:job\/|trabajos\/|trabajo-|empleo-tech\/|salarios)/.test(href)) {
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
            new Blob([payload], { type: 'text/plain;charset=UTF-8' })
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

    const rootEl: Element | Document = document.querySelector('[data-article-root]') || document;
    rootEl.addEventListener('click', handleArticleLinkClick as EventListener, { passive: true });
    return () => {
      rootEl.removeEventListener('click', handleArticleLinkClick as EventListener);
    };
  }, [slug]);

  return null;
}
