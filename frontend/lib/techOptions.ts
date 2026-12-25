export interface TechOptionItem {
  value: string;
  label: string;
}

export const SHARED_TECH_OPTIONS: TechOptionItem[] = [
  { value: 'react', label: 'React' },
  { value: 'node', label: 'Node.js' },
  { value: 'python', label: 'Python' },
  { value: 'java', label: 'Java' },
  { value: 'typescript', label: 'TypeScript' },
  { value: 'aws', label: 'Cloud / DevOps' },
  { value: 'kubernetes', label: 'Kubernetes' },
  { value: 'angular', label: 'Angular' },
  { value: 'vue', label: 'Vue.js' },
  { value: 'go', label: 'Go / Golang' },
  { value: 'csharp', label: 'C# / .NET' },
  { value: 'php', label: 'PHP / Laravel' },
  { value: 'sql', label: 'SQL / Data' },
  { value: 'flutter', label: 'Mobile' },
  { value: 'qa', label: 'QA / Testing' },
  { value: 'cybersecurity', label: 'Ciberseguridad' },
  { value: 'ai', label: 'AI / Machine Learning' },
  { value: 'rust', label: 'Rust' },
];

export function sanitizeCustomTechKeyword(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9.+#/-]/g, '')
    .slice(0, 32);
}

/**
 * R3-M02-013: Contrato unificado para tech_keywords_json entre registro, subscribe, magic session y perfil.
 */
export interface NormalizedTechKeywordsPayload {
  keywords: string[];
  operator: 'OR' | 'AND';
  customKeywords?: string[];
}

export function normalizeTechKeywordsPayload(raw: unknown): NormalizedTechKeywordsPayload | null {
  let obj: unknown = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    try {
      obj = JSON.parse(trimmed);
    } catch {
      return null;
    }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
  const rec = obj as Record<string, unknown>;
  const rawKeywords = Array.isArray(rec.keywords)
    ? rec.keywords
    : Array.isArray(rec.techs)
      ? rec.techs
      : [];
  const keywords = Array.from(
    new Set(
      rawKeywords
        .map((v) => String(v ?? '').trim())
        .filter((v) => v.length >= 1 && v.length <= 60)
    )
  ).slice(0, 50);
  const operator: 'OR' | 'AND' = rec.operator === 'AND' ? 'AND' : 'OR';
  const customKeywords = Array.isArray(rec.customKeywords)
    ? Array.from(
        new Set(
          rec.customKeywords
            .map((v) => sanitizeCustomTechKeyword(String(v ?? '')))
            .filter(Boolean)
        )
      ).slice(0, 30)
    : undefined;
  return customKeywords && customKeywords.length > 0
    ? { keywords, operator, customKeywords }
    : { keywords, operator };
}
