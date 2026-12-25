export interface StoredConsent {
  analytics: boolean;
  advertising: boolean;
  notifications: boolean;
}

export const CONSENT_STORAGE_KEY = 'cookies_consent';
export const CONSENT_MAX_AGE_MS = 365 * 24 * 60 * 60 * 1000;

export function parseValidConsent(raw: string | null | undefined, nowMs: number = Date.now()): StoredConsent {
  if (!raw) return { analytics: false, advertising: false, notifications: false };
  try {
    const parsed = JSON.parse(raw);
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      typeof parsed.updatedAt !== 'number' ||
      parsed.updatedAt <= 0 ||
      nowMs - parsed.updatedAt > CONSENT_MAX_AGE_MS
    ) {
      return { analytics: false, advertising: false, notifications: false };
    }
    return {
      analytics: parsed.analytics === true,
      advertising: parsed.advertising === true,
      notifications: parsed.notifications === true,
    };
  } catch {
    return { analytics: false, advertising: false, notifications: false };
  }
}

export function readValidConsent(): StoredConsent {
  if (typeof window === 'undefined') {
    return { analytics: false, advertising: false, notifications: false };
  }
  try {
    return parseValidConsent(localStorage.getItem(CONSENT_STORAGE_KEY));
  } catch {
    return { analytics: false, advertising: false, notifications: false };
  }
}
