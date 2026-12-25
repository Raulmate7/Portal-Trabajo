'use client';

import { useEffect, useRef } from 'react';

/**
 * M04-016: Barra de progreso de lectura sin re-renders React por frame.
 * Usa requestAnimationFrame + ResizeObserver sobre body y posicionamiento seguro bajo --nav-total.
 */
export default function ReadingProgressBar() {
  const barRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const getTargetEl = () =>
      document.querySelector<HTMLElement>('article') ||
      document.querySelector<HTMLElement>('main') ||
      document.body;

    let targetTop = 0;
    let maxScroll = 1;
    let lastAriaStep = -1;
    let rafId: number | null = null;
    let settleTimer: ReturnType<typeof setTimeout> | null = null;

    const recalcBounds = () => {
      const el = getTargetEl();
      const rect = el.getBoundingClientRect();
      targetTop = Math.max(0, rect.top + window.scrollY);
      maxScroll = Math.max(1, el.scrollHeight - window.innerHeight);
    };

    const paint = (forceAria = false) => {
      rafId = null;
      const ratio = Math.min(1, Math.max(0, (window.scrollY - targetTop) / maxScroll));
      if (barRef.current) {
        barRef.current.style.transform = `scaleX(${ratio})`;
      }
      const pct = Math.round(ratio * 100);
      const stepped = Math.round(pct / 5) * 5;
      if (trackRef.current && (forceAria || stepped !== lastAriaStep)) {
        lastAriaStep = forceAria ? pct : stepped;
        trackRef.current.setAttribute('aria-valuenow', String(lastAriaStep));
      }
    };

    const onScroll = () => {
      if (rafId === null) {
        rafId = window.requestAnimationFrame(() => paint(false));
      }
      if (settleTimer) clearTimeout(settleTimer);
      settleTimer = setTimeout(() => paint(true), 150);
    };

    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            recalcBounds();
            onScroll();
          })
        : null;
    if (ro) ro.observe(getTargetEl());

    recalcBounds();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', recalcBounds, { passive: true });
    paint(true);

    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', recalcBounds);
      if (ro) ro.disconnect();
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (settleTimer) clearTimeout(settleTimer);
    };
  }, []);

  return (
    <div
      ref={trackRef}
      role="progressbar"
      aria-label="Progreso de lectura"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={0}
      className="fixed top-[var(--nav-total)] left-0 w-full h-[2px] bg-[var(--border-subtle)] z-30 pointer-events-none"
    >
      <div
        ref={barRef}
        className="h-full w-full bg-[var(--accent-primary)] origin-left"
        style={{ transform: 'scaleX(0)' }}
      />
    </div>
  );
}
