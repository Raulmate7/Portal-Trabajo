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
 * R3-M10-029: Helper tipado local sin depender de @next/third-parties.
 */
export function sendSafeGAEvent(payload: Record<string, any>) {
  if (!hasAnalyticsConsent()) {
    return;
  }
  try {
    const w = window as unknown as { dataLayer?: unknown[]; gtag?: (...args: unknown[]) => void };
    if (typeof w.gtag === 'function' && typeof payload.event === 'string') {
      const { event, ...params } = payload;
      w.gtag('event', event, params);
      return;
    }
    w.dataLayer = w.dataLayer || [];
    w.dataLayer.push(payload);
  } catch (e) {
    console.warn('Safe GA Event tracking error:', e);
  }
}

export interface PortalMetricPayload {
  eventType?: 'pageview' | 'apply_click' | 'cta_click' | 'search' | 'checkout_start' | 'ad_impression';
  path?: string;
  entitySlug?: string;
  query?: string;
  zeroResults?: boolean;
  referrer?: string;
  utmSource?: string;
  utmMedium?: string;
}

export const CONVERSION_EVENT_MAP = {
  outbound_apply_click: 'apply_click',
  newsletter_signup_started: 'cta_click',
  newsletter_signup_confirmed: 'cta_click',
  telegram_cta_click: 'cta_click',
  job_alert_created: 'cta_click',
  calculator_used: 'cta_click',
  rdl_filter_toggled: 'cta_click',
  sponsor_page_view: 'pageview',
  post_job_cta_click: 'cta_click',
  post_job_submitted: 'checkout_start',
} as const satisfies Record<string, NonNullable<PortalMetricPayload['eventType']>>;

export type ConversionEventName = keyof typeof CONVERSION_EVENT_MAP;

/**
 * Registra eventos de conversión de ingresos y retención:
 * - GA4 solo si hay consentimiento explícito AEPD / Consent Mode v2.
 * - Telemetría propia 100% anónima y sin cookies con atribución UTM first-touch.
 */
export function trackConversionEvent(
  eventName: ConversionEventName,
  params: Record<string, string | number | boolean | undefined> = {}
): void {
  if (typeof window === 'undefined') return;
  sendSafeGAEvent({ event: eventName, ...params });
  trackPortalMetric({
    eventType: CONVERSION_EVENT_MAP[eventName],
    entitySlug: eventName,
    ...(typeof params.path === 'string' ? { path: params.path } : {}),
  });
}

/**
 * Envía telemetría propia 100 % anónima y sin cookies (/api/metrics/collect).
 */
export function trackPortalMetric(payload: PortalMetricPayload): void {
  if (typeof window === 'undefined') return;
  try {
    let utmSource = payload.utmSource;
    let utmMedium = payload.utmMedium;
    if (!utmSource || !utmMedium) {
      try {
        const saved = sessionStorage.getItem('portal:utm');
        if (saved) {
          const parsed = JSON.parse(saved);
          if (!utmSource && typeof parsed?.utmSource === 'string') utmSource = parsed.utmSource;
          if (!utmMedium && typeof parsed?.utmMedium === 'string') utmMedium = parsed.utmMedium;
        }
      } catch {}
    }

    const normalizedPayload: PortalMetricPayload = {
      ...payload,
      path: (payload.path || window.location.pathname || '/').slice(0, 255),
      ...(payload.referrer ? { referrer: payload.referrer.slice(0, 500) } : {}),
      ...(utmSource ? { utmSource: utmSource.slice(0, 80) } : {}),
      ...(utmMedium ? { utmMedium: utmMedium.slice(0, 80) } : {}),
    };
    let body = JSON.stringify(normalizedPayload);
    if (body.length > 4000 && normalizedPayload.referrer) {
      normalizedPayload.referrer = normalizedPayload.referrer.slice(0, 120);
      body = JSON.stringify(normalizedPayload);
    }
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

