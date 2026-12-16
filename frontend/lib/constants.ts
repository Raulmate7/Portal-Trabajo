export const BASE_URL = process.env.NEXT_PUBLIC_BASE_URL || 'https://portalempleoit.com';

export type SupportedDocumentLocale = 'es' | 'en' | 'ca' | 'eu';
export type UiLocale = 'es' | 'en';

export function toUiLocale(locale: SupportedDocumentLocale): UiLocale {
  return locale === 'en' ? 'en' : 'es';
}

export const CITIES = [
  'madrid', 'barcelona', 'valencia', 'sevilla', 'bilbao', 'malaga', 'zaragoza',
  'valladolid', 'alicante', 'vigo', 'coruna', 'pamplona', 'san-sebastian', 'murcia', 'santander', 'palma', 'las-palmas',
  'remoto'
];

export const CITY_SEARCH_ALIASES: Record<string, string[]> = {
  coruna: ['coruna', 'a coruna', 'la coruna'],
  'san-sebastian': ['san sebastian', 'donostia'],
  palma: ['palma', 'palma de mallorca', 'mallorca'],
  bilbao: ['bilbao', 'vizcaya', 'bizkaia'],
  malaga: ['malaga'],
  'las-palmas': ['las palmas', 'gran canaria'],
  gijon: ['gijon', 'asturias'],
  remoto: ['remoto', 'remote', 'teletrabajo'],
};

export function stripSpanishAccents(input: string): string {
  return String(input || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function normalizeCitySearchTerms(rawLocation: string): { canonicalSlug: string | null; likeTerms: string[] } {
  const plain = stripSpanishAccents(rawLocation);
  if (!plain) return { canonicalSlug: null, likeTerms: [] };

  const slugCandidate = plain.replace(/\s+/g, '-');
  for (const [slug, aliases] of Object.entries(CITY_SEARCH_ALIASES)) {
    if (slug === slugCandidate || aliases.some((a) => plain.includes(a))) {
      return { canonicalSlug: slug, likeTerms: Array.from(new Set([plain, ...aliases])) };
    }
  }
  const matchedCity = CITIES.find((c) => c === slugCandidate || plain === c.replace(/-/g, ' '));
  return {
    canonicalSlug: matchedCity || null,
    likeTerms: [plain],
  };
}

// List of contract types (example values)
export const CONTRACTS = ['full-time', 'part-time', 'freelance', 'contract', 'internship'];

// List of seniority levels
export const LEVELS = ['junior', 'mid', 'senior'];

/** Helper to retrieve all cities */
export function getAllCities(): string[] {
  return CITIES;
}
/** Helper to retrieve all contracts */
export function getAllContracts(): string[] {
  return CONTRACTS;
}
/** Helper to retrieve all levels */
export function getAllLevels(): string[] {
  return LEVELS;
}

/** Escapes '<', '>', and unicode line terminators in JSON-LD serialization to prevent script breakout XSS */
export function safeJsonLdString(data: any): string {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}
