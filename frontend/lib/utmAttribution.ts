export const UTM_KEYS = [
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_content',
  'utm_term',
] as const;

export type UtmKey = (typeof UTM_KEYS)[number];

export type UtmAttribution = Partial<Record<UtmKey, string>>;

export const UTM_FIRST_TOUCH_STORAGE_KEY = 'portal:utm_first_touch';
export const UTM_LEGACY_STORAGE_KEY = 'portal:utm';

export function sanitizeUtmValue(raw: string | null | undefined): string {
  if (!raw || typeof raw !== 'string') return '';
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '')
    .slice(0, 80);
}

export function extractUtmFromSearchParams(params: { get(key: string): string | null } | null | undefined): UtmAttribution {
  const out: UtmAttribution = {};
  if (!params) return out;
  for (const key of UTM_KEYS) {
    const val = sanitizeUtmValue(params.get(key));
    if (val) out[key] = val;
  }
  return out;
}

export function saveFirstTouchUtm(incoming: UtmAttribution): UtmAttribution {
  if (typeof window === 'undefined') return incoming;
  try {
    const existingRaw = sessionStorage.getItem(UTM_FIRST_TOUCH_STORAGE_KEY);
    if (existingRaw) {
      const existing = JSON.parse(existingRaw) as UtmAttribution;
      if (existing && Object.keys(existing).length > 0) {
        return existing;
      }
    }
    if (Object.keys(incoming).length > 0) {
      sessionStorage.setItem(UTM_FIRST_TOUCH_STORAGE_KEY, JSON.stringify(incoming));
      sessionStorage.setItem(
        UTM_LEGACY_STORAGE_KEY,
        JSON.stringify({
          utmSource: incoming.utm_source || '',
          utmMedium: incoming.utm_medium || '',
        })
      );
    }
  } catch {}
  return incoming;
}

export function readFirstTouchUtm(): UtmAttribution {
  if (typeof window === 'undefined') return {};
  try {
    const raw = sessionStorage.getItem(UTM_FIRST_TOUCH_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const clean: UtmAttribution = {};
    for (const key of UTM_KEYS) {
      const val = sanitizeUtmValue((parsed as Record<string, unknown>)[key] as string | undefined);
      if (val) clean[key] = val;
    }
    return clean;
  } catch {
    return {};
  }
}
