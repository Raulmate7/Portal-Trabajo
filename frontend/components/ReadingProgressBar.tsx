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
    let maxScroll = Math.max(1, document.body.scrollHeight - window.innerHeight);
    let rafId: number | null = null;

    const recalcBounds = () => {
      maxScroll = Math.max(1, document.body.scrollHeight - window.innerHeight);
    };

    const paint = () => {
      rafId = null;
      const ratio = Math.min(1, Math.max(0, window.scrollY / maxScroll));
      if (barRef.current) {
        barRef.current.style.transform = `scaleX(${ratio})`;
      }
      if (trackRef.current) {
        trackRef.current.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
      }
    };

    const onScroll = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(paint);
    };

    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            recalcBounds();
            onScroll();
          })
        : null;
    if (ro) ro.observe(document.body);

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', recalcBounds, { passive: true });
    paint();

    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', recalcBounds);
      if (ro) ro.disconnect();
      if (rafId !== null) window.cancelAnimationFrame(rafId);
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
        className="h-full w-full bg-[var(--accent-primary)] origin-left transition-transform duration-100 ease-out motion-reduce:transition-none"
        style={{ transform: 'scaleX(0)' }}
      />
    </div>
  );
}
