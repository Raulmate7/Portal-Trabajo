/**
 * SEC-2026-068: Escapa comodines SQL LIKE/ILIKE (`\`, `%`, `_`) para evitar búsquedas costosas
 * o escaneos amplios de tabla cuando se combinan con `ESCAPE '\'`.
 */
export function escapeLikePattern(rawTerm: string): string {
  return String(rawTerm || '').replace(/[\\%_]/g, '\\$&');
}
