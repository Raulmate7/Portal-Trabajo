/**
 * SEC-2026-068: Escapa comodines SQL LIKE/ILIKE (`\`, `%`, `_`) para evitar búsquedas costosas
 * o escaneos amplios de tabla cuando se combinan con `ESCAPE '\'`.
 */
export function escapeLikePattern(rawTerm: string): string {
  return String(rawTerm || '').replace(/[\\%_]/g, '\\$&');
}

/**
 * M09-018: Valida que un identificador de oferta sea UUID v4 o entero positivo.
 */
export function isValidJobId(jobId: string | null | undefined): boolean {
  if (!jobId || typeof jobId !== 'string') return false;
  return (
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(jobId) ||
    /^\d{1,20}$/.test(jobId)
  );
}
