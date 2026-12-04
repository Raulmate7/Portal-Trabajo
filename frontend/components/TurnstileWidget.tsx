'use client';

import { useEffect, useId, useRef } from 'react';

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
  theme?: 'light' | 'dark' | 'auto';
  className?: string;
}

const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || '';
const SCRIPT_ID = 'cf-turnstile-api-script';

/**
 * Widget reutilizable de Cloudflare Turnstile (SEC-2026-015).
 * Rellena automáticamente el input oculto `turnstileToken` y notifica vía `onTokenChange`.
 */
export default function TurnstileWidget({
  onTokenChange,
  theme = 'auto',
  className = '',
}: TurnstileWidgetProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const hiddenInputRef = useRef<HTMLInputElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const callbackRef = useRef(onTokenChange);
  const fallbackId = useId();

  useEffect(() => {
    callbackRef.current = onTokenChange;
  }, [onTokenChange]);

  useEffect(() => {
    if (!SITE_KEY || !containerRef.current) return;

    let cancelled = false;

    const setToken = (tok: string) => {
      if (hiddenInputRef.current) {
        hiddenInputRef.current.value = tok;
      }
      callbackRef.current?.(tok);
    };

    const renderWidget = () => {
      if (cancelled || !containerRef.current || !window.turnstile) return;
      if (widgetIdRef.current) return;
      try {
        widgetIdRef.current = window.turnstile.render(containerRef.current, {
          sitekey: SITE_KEY,
          theme,
          callback: (token: string) => setToken(token),
          'expired-callback': () => setToken(''),
          'error-callback': () => setToken(''),
        });
      } catch {
        setToken('');
      }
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
      script.addEventListener('load', renderWidget);
      return () => {
        cancelled = true;
        script?.removeEventListener('load', renderWidget);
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
  }, [theme]);

  if (!SITE_KEY) {
    return <input ref={hiddenInputRef} type="hidden" name="turnstileToken" value="" />;
  }

  return (
    <div className={className}>
      <div id={`cf-turnstile-${fallbackId}`} ref={containerRef} />
      <input ref={hiddenInputRef} type="hidden" name="turnstileToken" defaultValue="" />
    </div>
  );
}
