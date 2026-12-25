'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';

declare global {
  interface Window {
    turnstile?: {
      render: (container: HTMLElement | string, options: Record<string, unknown>) => string;
      reset?: (widgetId?: string) => void;
      remove?: (widgetId: string) => void;
    };
  }
}

interface TurnstileWidgetProps {
  onTokenChange?: (token: string) => void;
  onError?: (reason: string) => void;
  resetKey?: number | string;
  theme?: 'light' | 'dark' | 'auto';
  className?: string;
}

const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || '';
const SCRIPT_ID = 'cf-turnstile-api-script';

/**
 * Widget reutilizable de Cloudflare Turnstile (SEC-2026-015 / CAND-033).
 * Rellena automáticamente el input oculto `turnstileToken`, expone errores de carga/CSP
 * y soporta reinicio mediante `resetKey` tras envíos fallidos.
 */
export default function TurnstileWidget({
  onTokenChange,
  onError,
  resetKey,
  theme = 'auto',
  className = '',
}: TurnstileWidgetProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const hiddenInputRef = useRef<HTMLInputElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const callbackRef = useRef(onTokenChange);
  const errorCallbackRef = useRef(onError);
  const rawFallbackId = useId();
  const fallbackId = rawFallbackId.replace(/:/g, '');
  const retryCleanupRef = useRef<(() => void) | null>(null);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    callbackRef.current = onTokenChange;
  }, [onTokenChange]);

  useEffect(() => {
    errorCallbackRef.current = onError;
  }, [onError]);

  const setToken = useCallback((tok: string) => {
    if (hiddenInputRef.current) {
      hiddenInputRef.current.value = tok;
    }
    callbackRef.current?.(tok);
  }, []);

  const renderWidget = useCallback(() => {
    if (!containerRef.current || !window.turnstile) return;
    if (widgetIdRef.current) return;
    try {
      widgetIdRef.current = window.turnstile.render(containerRef.current, {
        sitekey: SITE_KEY,
        theme,
        callback: (token: string) => {
          setLoadError(false);
          setToken(token);
        },
        'expired-callback': () => setToken(''),
        'error-callback': () => {
          setToken('');
          setLoadError(true);
          errorCallbackRef.current?.('widget_error');
        },
      });
    } catch {
      setToken('');
      setLoadError(true);
      errorCallbackRef.current?.('render_error');
    }
  }, [theme, setToken]);

  useEffect(() => {
    if (!SITE_KEY || !containerRef.current) return;

    let cancelled = false;

    const handleLoad = () => {
      if (!cancelled) renderWidget();
    };
    const handleScriptError = () => {
      if (cancelled) return;
      setToken('');
      setLoadError(true);
      errorCallbackRef.current?.('script_blocked');
    };

    if (window.turnstile) {
      renderWidget();
    } else {
      let script = document.getElementById(SCRIPT_ID) as HTMLScriptElement | null;
      if (!script) {
        script = document.createElement('script');
        script.id = SCRIPT_ID;
        script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        script.async = true;
        script.defer = true;
        document.head.appendChild(script);
      }
      script.addEventListener('load', handleLoad);
      script.addEventListener('error', handleScriptError);
      return () => {
        cancelled = true;
        script?.removeEventListener('load', handleLoad);
        script?.removeEventListener('error', handleScriptError);
        if (widgetIdRef.current && window.turnstile?.remove) {
          try {
            window.turnstile.remove(widgetIdRef.current);
          } catch {}
          widgetIdRef.current = null;
        }
      };
    }

    return () => {
      cancelled = true;
      if (widgetIdRef.current && window.turnstile?.remove) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {}
        widgetIdRef.current = null;
      }
    };
  }, [renderWidget, setToken]);

  useEffect(() => {
    if (resetKey === undefined || resetKey === 0) return;
    setToken('');
    if (widgetIdRef.current && window.turnstile?.reset) {
      try {
        window.turnstile.reset(widgetIdRef.current);
      } catch {}
    }
  }, [resetKey, setToken]);

  const handleManualRetry = () => {
    retryCleanupRef.current?.();
    retryCleanupRef.current = null;
    setLoadError(false);
    setToken('');
    if (widgetIdRef.current && window.turnstile?.reset) {
      try {
        window.turnstile.reset(widgetIdRef.current);
        return;
      } catch {}
    }
    const existing = document.getElementById(SCRIPT_ID);
    existing?.remove();
    const script = document.createElement('script');
    script.id = SCRIPT_ID;
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.defer = true;
    const onLoad = () => renderWidget();
    const onError = () => {
      setToken('');
      setLoadError(true);
      errorCallbackRef.current?.('script_blocked');
    };
    script.addEventListener('load', onLoad, { once: true });
    script.addEventListener('error', onError, { once: true });
    retryCleanupRef.current = () => {
      script.removeEventListener('load', onLoad);
      script.removeEventListener('error', onError);
    };
    document.head.appendChild(script);
  };

  useEffect(() => () => {
    retryCleanupRef.current?.();
  }, []);

  useEffect(() => {
    if (!SITE_KEY && process.env.NODE_ENV === 'production') {
      errorCallbackRef.current?.('missing_site_key');
    }
  }, []);

  if (!SITE_KEY) {
    return (
      <>
        <input ref={hiddenInputRef} type="hidden" name="turnstileToken" value="" />
        {process.env.NODE_ENV === 'production' && (
          <p role="alert" className="mt-2 text-[13px] text-[var(--status-danger)]">
            Falta configurar NEXT_PUBLIC_TURNSTILE_SITE_KEY en el entorno para verificar el envío.
          </p>
        )}
      </>
    );
  }

  return (
    <div className={className}>
      <div id={`cf-turnstile-${fallbackId}`} ref={containerRef} />
      <input ref={hiddenInputRef} type="hidden" name="turnstileToken" defaultValue="" />
      {loadError && (
        <div role="alert" aria-live="polite" className="mt-2 p-2.5 rounded-[var(--r-sm)] border border-[var(--border-subtle)] bg-[var(--status-danger-tint)] text-[13px] text-[var(--status-danger)] flex flex-wrap items-center justify-between gap-2">
          <span>No se pudo cargar la verificación anti-bot (revisa bloqueadores de anuncios o conexión).</span>
          <button
            type="button"
            onClick={handleManualRetry}
            className="min-h-[44px] px-3 rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium cursor-pointer"
          >
            Reintentar
          </button>
        </div>
      )}
    </div>
  );
}
