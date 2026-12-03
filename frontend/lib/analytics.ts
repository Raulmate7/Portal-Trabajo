import { sendGAEvent } from '@next/third-parties/google';

/**
 * Comprueba si el usuario ha otorgado consentimiento explícito para analítica web
 * de conformidad con el Art. 22.2 LSSI-CE y la Guía de Cookies de la AEPD.
 */
export function hasAnalyticsConsent(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const saved = localStorage.getItem('cookies_consent');
    if (saved) {
      const parsed = JSON.parse(saved);
      return parsed?.analytics === true;
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Envía eventos a Google Analytics 4 únicamente si existe consentimiento analítico previo.
 * Evita contaminar window.dataLayer o activar rastreadores de terceros sin consentimiento.
 */
export function sendSafeGAEvent(payload: Record<string, any>) {
  if (!hasAnalyticsConsent()) {
    return;
  }
  try {
    sendGAEvent(payload);
  } catch (e) {
    console.warn('Safe GA Event tracking error:', e);
  }
}

export interface PortalMetricPayload {
  eventType?: 'pageview' | 'apply_click' | 'cta_click' | 'search' | 'checkout_start';
  path?: string;
  entitySlug?: string;
  query?: string;
  zeroResults?: boolean;
  referrer?: string;
  utmSource?: string;
  utmMedium?: string;
}

/**
 * Envía telemetría propia 100 % anónima y sin cookies (/api/metrics/collect).
 */
export function trackPortalMetric(payload: PortalMetricPayload): void {
  if (typeof window === 'undefined') return;
  try {
    const body = JSON.stringify({
      ...payload,
      path: payload.path || window.location.pathname || '/',
    });
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      const blob = new Blob([body], { type: 'text/plain;charset=UTF-8' });
      const sent = navigator.sendBeacon('/api/metrics/collect', blob);
      if (sent) return;
    }
    void fetch('/api/metrics/collect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      keepalive: true,
    }).catch(() => {});
  } catch {
    // Nunca interrumpir navegación por telemetría
  }
}

