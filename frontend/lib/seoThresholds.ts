export const MIN_JOBS_FOR_INDEX_ROLE = 3;
export const MIN_JOBS_FOR_INDEX_COMPANY = 3;
export const MIN_JOBS_FOR_INDEX_CATEGORY = 3;
export const MIN_SALARIES_FOR_INDEX = 5;
export const EXCLUDED_COMPANY_CATEGORIES = new Set(['otros']);

export function pluralizeEs(count: number, singular: string, plural: string): string {
  return `${count.toLocaleString('es-ES')} ${count === 1 ? singular : plural}`;
}

export function stripSourcePrefix(text: string | null | undefined): string {
  if (!text) return '';
  return text.replace(/^\[Fuente:\s*.+?\]\s*/i, '').trim();
}
