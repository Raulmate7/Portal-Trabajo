const NAMED_HTML_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

/**
 * Decodifica entidades HTML (incluyendo doble escape como `&amp;amp;`) en texto plano.
 * Seguro para renderizar en React JSX (no inyecta HTML).
 */
export function decodeHtmlEntities(input: string | null | undefined): string {
  if (!input) return '';
  let out = String(input);
  for (let pass = 0; pass < 2; pass++) {
    const next = out
      .replace(/&#x([0-9a-fA-F]+);/g, (match, hex) => {
        const code = parseInt(hex, 16);
        return Number.isFinite(code) && code >= 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : match;
      })
      .replace(/&#(\d+);/g, (match, dec) => {
        const code = parseInt(dec, 10);
        return Number.isFinite(code) && code >= 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : match;
      })
      .replace(/&([a-zA-Z]+);/g, (match, name) => {
        const replacement = NAMED_HTML_ENTITIES[name.toLowerCase()];
        return replacement !== undefined ? replacement : match;
      });
    if (next === out) break;
    out = next;
  }
  return out;
}

const JOB_TEXT_FIELDS = [
  'title',
  'title_es',
  'company',
  'location',
  'description_snippet',
  'description_snippet_es',
] as const;

export function normalizeJobEntities<T extends Record<string, any>>(row: T): T {
  if (!row || typeof row !== 'object') return row;
  let copy: Record<string, any> | null = null;
  for (const field of JOB_TEXT_FIELDS) {
    const val = row[field];
    if (typeof val === 'string' && val.includes('&')) {
      const decoded = decodeHtmlEntities(val);
      if (decoded !== val) {
        if (!copy) copy = { ...row };
        copy[field] = decoded;
      }
    }
  }
  return (copy as T) || row;
}
