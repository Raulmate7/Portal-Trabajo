'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';

interface HeroAmbientBackdropProps {
  /** ID del input de búsqueda del Hero que dispara un pulso sutil al recibir foco */
  triggerInputId?: string;
  /** Retardo inicial tras montar la página para no competir con LCP (ms) */
  initialDelayMs?: number;
  /** Intervalo de reposo completamente limpio entre ciclos automáticos (ms) */
  idleIntervalMs?: number;
  /** Duración total de cada ciclo activo: fade-in + recorrido + fade-out (ms) */
  cycleDurationMs?: number;
}

const FOCUS_COOLDOWN_MS = 2500;

export default function HeroAmbientBackdrop({
  triggerInputId = 'hero-quick-search',
  initialDelayMs = 950,
  idleIntervalMs = 19000,
  cycleDurationMs = 6200,
}: HeroAmbientBackdropProps) {
  const uid = useId().replace(/:/g, '');
  const rootRef = useRef<HTMLDivElement | null>(null);

  const [isActive, setIsActive] = useState(false);
  const [cycleId, setCycleId] = useState(0);

  const activeRef = useRef(false);
  const inViewRef = useRef(true);
  const reducedMotionRef = useRef(true);
  const lastEndedAtRef = useRef(0);

  const startTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const endTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearAllTimers = useCallback(() => {
    if (startTimerRef.current) {
      clearTimeout(startTimerRef.current);
      startTimerRef.current = null;
    }
    if (endTimerRef.current) {
      clearTimeout(endTimerRef.current);
      endTimerRef.current = null;
    }
    if (idleTimerRef.current) {
      clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
  }, []);

  const scheduleNextIdleRef = useRef<() => void>(() => {});

  const triggerCycle = useCallback(
    (source: 'initial' | 'idle' | 'focus') => {
      if (reducedMotionRef.current) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      if (!inViewRef.current) return;
      if (activeRef.current) return;

      if (source === 'focus' && Date.now() - lastEndedAtRef.current < FOCUS_COOLDOWN_MS) {
        return;
      }

      if (idleTimerRef.current) {
        clearTimeout(idleTimerRef.current);
        idleTimerRef.current = null;
      }

      activeRef.current = true;
      setCycleId((prev) => prev + 1);
      setIsActive(true);

      if (endTimerRef.current) {
        clearTimeout(endTimerRef.current);
      }

      endTimerRef.current = setTimeout(() => {
        activeRef.current = false;
        lastEndedAtRef.current = Date.now();
        setIsActive(false);
        endTimerRef.current = null;
        scheduleNextIdleRef.current();
      }, cycleDurationMs + 150);
    },
    [cycleDurationMs]
  );

  const scheduleNextIdle = useCallback(() => {
    if (reducedMotionRef.current) return;
    if (idleTimerRef.current) {
      clearTimeout(idleTimerRef.current);
    }
    idleTimerRef.current = setTimeout(() => {
      idleTimerRef.current = null;
      if (!document.hidden && inViewRef.current && !activeRef.current) {
        triggerCycle('idle');
      } else {
        scheduleNextIdleRef.current();
      }
    }, idleIntervalMs);
  }, [idleIntervalMs, triggerCycle]);

  useEffect(() => {
    scheduleNextIdleRef.current = scheduleNextIdle;
  }, [scheduleNextIdle]);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    reducedMotionRef.current = mediaQuery.matches;

    const handleMotionChange = (event: MediaQueryListEvent) => {
      reducedMotionRef.current = event.matches;
      if (event.matches) {
        clearAllTimers();
        activeRef.current = false;
        setIsActive(false);
      } else {
        scheduleNextIdle();
      }
    };

    if (typeof mediaQuery.addEventListener === 'function') {
      mediaQuery.addEventListener('change', handleMotionChange);
    }

    // Pausar cuando el Hero sale del viewport para no gastar CPU/batería en scroll
    let observer: IntersectionObserver | null = null;
    if (rootRef.current && 'IntersectionObserver' in window) {
      observer = new IntersectionObserver(
        (entries) => {
          const entry = entries[0];
          const visible = Boolean(entry?.isIntersecting);
          inViewRef.current = visible;
          if (!visible && activeRef.current) {
            if (endTimerRef.current) {
              clearTimeout(endTimerRef.current);
              endTimerRef.current = null;
            }
            activeRef.current = false;
            lastEndedAtRef.current = Date.now();
            setIsActive(false);
          }
        },
        { threshold: 0.1 }
      );
      observer.observe(rootRef.current);
    }

    // Disparador delegado para funcionar incluso si el input se monta más tarde
    const handleFocusIn = (e: FocusEvent) => {
      if (triggerInputId && (e.target as HTMLElement | null)?.id === triggerInputId) {
        triggerCycle('focus');
      }
    };
    document.addEventListener('focusin', handleFocusIn, { passive: true });

    // Reanudar ciclo espaciado al volver a la pestaña
    const handleVisibilityChange = () => {
      if (document.hidden) {
        if (idleTimerRef.current) {
          clearTimeout(idleTimerRef.current);
          idleTimerRef.current = null;
        }
      } else if (!reducedMotionRef.current && !activeRef.current) {
        scheduleNextIdle();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    // Respetar saveData y dispositivos de baja memoria (<=2GB)
    const nav = navigator as Navigator & { connection?: { saveData?: boolean }; deviceMemory?: number };
    const isConstrainedDevice = Boolean(nav.connection?.saveData) || (typeof nav.deviceMemory === 'number' && nav.deviceMemory <= 2);

    let idleCallbackHandle: number | null = null;
    if (!reducedMotionRef.current && !isConstrainedDevice) {
      const startInitial = () => {
        if (typeof window.requestIdleCallback === 'function') {
          idleCallbackHandle = window.requestIdleCallback(
            () => {
              idleCallbackHandle = null;
              triggerCycle('initial');
            },
            { timeout: 2500 }
          );
        } else {
          startTimerRef.current = setTimeout(() => {
            startTimerRef.current = null;
            triggerCycle('initial');
          }, Math.max(initialDelayMs, 2500));
        }
      };
      if (document.readyState === 'complete') {
        startInitial();
      } else {
        window.addEventListener('load', startInitial, { once: true });
      }
    }

    return () => {
      clearAllTimers();
      if (idleCallbackHandle !== null && typeof window.cancelIdleCallback === 'function') {
        window.cancelIdleCallback(idleCallbackHandle);
      }
      observer?.disconnect();
      document.removeEventListener('focusin', handleFocusIn);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (typeof mediaQuery.removeEventListener === 'function') {
        mediaQuery.removeEventListener('change', handleMotionChange);
      }
    };
  }, [clearAllTimers, initialDelayMs, scheduleNextIdle, triggerCycle, triggerInputId]);

  const pulseGradA = `hero-pulse-a-${uid}`;
  const pulseGradB = `hero-pulse-b-${uid}`;
  const trackFadeMask = `hero-track-mask-${uid}`;

  return (
    <div
      ref={rootRef}
      aria-hidden="true"
      data-active={isActive ? 'true' : 'false'}
      className="hero-ambient-layer pointer-events-none absolute inset-0 z-0 overflow-hidden select-none"
    >
      {isActive && (
        <div key={cycleId} className="hero-ambient-stage absolute inset-0">
          {/* Ondas de luz suaves (radial-gradient sin filter:blur animado para 60/120fps) */}
          <div className="hero-ambient-orb hero-ambient-orb-cobalt" />
          <div className="hero-ambient-orb hero-ambient-orb-emerald" />

          {/* Líneas vectoriales ultrafinas con pulsos de luz azul → verde menta */}
          <svg
            className="hero-ambient-svg absolute inset-0 h-full w-full"
            viewBox="0 0 1200 760"
            fill="none"
            preserveAspectRatio="xMaxYMid slice"
          >
            <defs>
              <linearGradient id={pulseGradA} x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="var(--p-accent)" stopOpacity="0" />
                <stop offset="32%" stopColor="var(--p-accent)" stopOpacity="0.92" />
                <stop offset="74%" stopColor="var(--status-emerald)" stopOpacity="0.88" />
                <stop offset="100%" stopColor="var(--status-emerald)" stopOpacity="0" />
              </linearGradient>

              <linearGradient id={pulseGradB} x1="100%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="var(--status-emerald)" stopOpacity="0" />
                <stop offset="35%" stopColor="var(--status-emerald)" stopOpacity="0.85" />
                <stop offset="72%" stopColor="var(--p-accent)" stopOpacity="0.88" />
                <stop offset="100%" stopColor="var(--p-accent)" stopOpacity="0" />
              </linearGradient>

              {/* Máscara horizontal para mantener el lado izquierdo editorial 100% limpio */}
              <linearGradient id={trackFadeMask} x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="white" stopOpacity="0" />
                <stop offset="36%" stopColor="white" stopOpacity="0" />
                <stop offset="56%" stopColor="white" stopOpacity="0.85" />
                <stop offset="92%" stopColor="white" stopOpacity="1" />
                <stop offset="100%" stopColor="white" stopOpacity="0.2" />
              </linearGradient>

              <mask id={`${trackFadeMask}-m`}>
                <rect x="0" y="0" width="1200" height="760" fill={`url(#${trackFadeMask})`} />
              </mask>
            </defs>

            <g mask={`url(#${trackFadeMask}-m)`}>
              {/* Trazados base ultrafinos */}
              <path
                d="M 430 132 C 610 108, 760 226, 945 190 C 1060 168, 1140 120, 1230 144"
                stroke="var(--p-accent)"
                strokeWidth="1"
                className="hero-ambient-track"
              />
              <path
                d="M 460 415 C 635 370, 775 495, 965 442 C 1080 410, 1150 345, 1240 368"
                stroke="var(--status-emerald)"
                strokeWidth="1"
                className="hero-ambient-track"
              />
              <path
                d="M 510 648 C 685 608, 825 538, 1005 588 C 1105 616, 1165 572, 1235 540"
                stroke="var(--p-accent)"
                strokeWidth="1"
                className="hero-ambient-track"
              />

              {/* Halos suaves de pulso (sin feGaussianBlur) */}
              <path
                d="M 430 132 C 610 108, 760 226, 945 190 C 1060 168, 1140 120, 1230 144"
                pathLength={100}
                stroke={`url(#${pulseGradA})`}
                strokeWidth="3.5"
                strokeLinecap="round"
                className="hero-ambient-pulse hero-ambient-pulse-halo hero-ambient-pulse-1"
              />
              <path
                d="M 460 415 C 635 370, 775 495, 965 442 C 1080 410, 1150 345, 1240 368"
                pathLength={100}
                stroke={`url(#${pulseGradB})`}
                strokeWidth="3.5"
                strokeLinecap="round"
                className="hero-ambient-pulse hero-ambient-pulse-halo hero-ambient-pulse-2"
              />
              <path
                d="M 510 648 C 685 608, 825 538, 1005 588 C 1105 616, 1165 572, 1235 540"
                pathLength={100}
                stroke={`url(#${pulseGradA})`}
                strokeWidth="3.5"
                strokeLinecap="round"
                className="hero-ambient-pulse hero-ambient-pulse-halo hero-ambient-pulse-3"
              />

              {/* Pulsos luminosos nítidos */}
              <path
                d="M 430 132 C 610 108, 760 226, 945 190 C 1060 168, 1140 120, 1230 144"
                pathLength={100}
                stroke={`url(#${pulseGradA})`}
                strokeWidth="1.5"
                strokeLinecap="round"
                className="hero-ambient-pulse hero-ambient-pulse-1"
              />
              <path
                d="M 460 415 C 635 370, 775 495, 965 442 C 1080 410, 1150 345, 1240 368"
                pathLength={100}
                stroke={`url(#${pulseGradB})`}
                strokeWidth="1.5"
                strokeLinecap="round"
                className="hero-ambient-pulse hero-ambient-pulse-2"
              />
              <path
                d="M 510 648 C 685 608, 825 538, 1005 588 C 1105 616, 1165 572, 1235 540"
                pathLength={100}
                stroke={`url(#${pulseGradA})`}
                strokeWidth="1.5"
                strokeLinecap="round"
                className="hero-ambient-pulse hero-ambient-pulse-3"
              />
            </g>
          </svg>
        </div>
      )}
    </div>
  );
}
