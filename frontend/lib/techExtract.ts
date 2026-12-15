export interface TechPatternEntry {
  label: string;
  query: string;
  regex: RegExp;
}

export const TECH_PATTERNS: TechPatternEntry[] = [
  { label: 'React', query: 'react', regex: /\breact(?:\.js|js)?\b/i },
  { label: 'TypeScript', query: 'typescript', regex: /\btypescript\b/i },
  { label: 'Node.js', query: 'node', regex: /\bnode(?:\.js|js)?\b/i },
  { label: 'Python', query: 'python', regex: /\bpython\b/i },
  { label: 'Java', query: 'java', regex: /\bjava\b(?!script)/i },
  { label: 'C# / .NET', query: 'csharp', regex: /(?:(?<![a-z0-9])c#|\b(?:csharp|c-sharp|dotnet|\.net)\b)/i },
  { label: 'C++', query: 'cpp', regex: /(?<![a-z0-9])c\+\+(?![a-z0-9])/i },
  { label: 'Go', query: 'go', regex: /(?:\bgolang\b|\bGo\b)/ },
  { label: 'Rust', query: 'rust', regex: /\brust\b/i },
  { label: 'Next.js', query: 'nextjs', regex: /\bnext(?:\.js|js)\b/i },
  { label: 'Angular', query: 'angular', regex: /\bangular\b/i },
  { label: 'Vue', query: 'vue', regex: /\bvue(?:\.js|js)?\b/i },
  { label: 'DevOps', query: 'devops', regex: /\bdevops\b/i },
  { label: 'AWS', query: 'aws', regex: /\baws\b/i },
  { label: 'Docker', query: 'docker', regex: /\bdocker\b/i },
  { label: 'Kubernetes', query: 'kubernetes', regex: /\b(?:kubernetes|k8s)\b/i },
  { label: 'Terraform', query: 'terraform', regex: /\bterraform\b/i },
  { label: 'Flutter', query: 'flutter', regex: /\bflutter\b/i },
  { label: 'Kotlin', query: 'kotlin', regex: /\bkotlin\b/i },
  { label: 'Swift', query: 'swift', regex: /\bswift\b/i },
  { label: 'PHP', query: 'php', regex: /\bphp\b/i },
  { label: 'SQL', query: 'sql', regex: /\b(?:sql|postgres(?:ql)?|mysql)\b/i },
  { label: 'Ciberseguridad', query: 'cybersecurity', regex: /\b(?:cybersecurity|ciberseguridad|pentesting)\b/i },
];

export const SALARY_TECH_SLUGS = new Set([
  'react', 'angular', 'vue', 'javascript', 'node', 'python', 'java',
  'typescript', 'aws', 'docker', 'kubernetes', 'flutter', 'swift',
  'csharp', 'php', 'sql', 'go', 'rust', 'ruby', 'scala', 'elixir',
  'salesforce', 'cybersecurity', 'terraform', 'cobol',
]);

export function parseSkillsJsonList(rawSkills: unknown): string[] {
  if (!rawSkills) return [];
  if (Array.isArray(rawSkills)) {
    return rawSkills.map((s) => String(s || '').trim().toLowerCase()).filter(Boolean);
  }
  if (typeof rawSkills === 'string') {
    try {
      const parsed = JSON.parse(rawSkills);
      if (Array.isArray(parsed)) {
        return parsed.map((s) => String(s || '').trim().toLowerCase()).filter(Boolean);
      }
    } catch {
      return [];
    }
  }
  return [];
}

export function extractJobTechs(job: {
  title?: string | null;
  title_es?: string | null;
  description_snippet?: string | null;
  description_snippet_es?: string | null;
  skills_json?: string | string[] | null;
}): TechPatternEntry[] {
  const skillsFromDb = parseSkillsJsonList(job.skills_json);
  const byQuery = new Map(TECH_PATTERNS.map((t) => [t.query, t]));
  const picked: TechPatternEntry[] = [];
  const seen = new Set<string>();

  for (const slug of skillsFromDb) {
    const mappedSlug = slug === 'nodejs' ? 'node' : slug === 'golang' ? 'go' : slug;
    const found = byQuery.get(mappedSlug);
    if (found && !seen.has(found.query)) {
      seen.add(found.query);
      picked.push(found);
      if (picked.length >= 3) return picked;
    }
  }

  const combinedText = `${job.title || ''} ${job.title_es || ''} ${job.description_snippet || ''} ${job.description_snippet_es || ''}`;
  for (const t of TECH_PATTERNS) {
    if (!seen.has(t.query) && t.regex.test(combinedText)) {
      seen.add(t.query);
      picked.push(t);
      if (picked.length >= 3) break;
    }
  }
  return picked;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function matchesKeywordToken(
  text: string,
  keyword: string,
  skills?: string[] | string | null
): boolean {
  const kw = String(keyword || '').trim().toLowerCase();
  if (!kw) return false;

  const skillList = parseSkillsJsonList(skills);
  if (skillList.length > 0) {
    if (skillList.includes(kw)) return true;
    if ((kw === 'c#' || kw === '.net' || kw === 'dotnet') && skillList.includes('csharp')) return true;
    if ((kw === 'node.js' || kw === 'nodejs') && skillList.includes('node')) return true;
    if (kw === 'golang' && skillList.includes('go')) return true;
  }

  const haystack = text || '';
  if (kw === 'go' || kw === 'golang') {
    return /(?<![a-z0-9_+#])(?:go|golang)(?![a-z0-9_+#])/i.test(haystack);
  }
  if (kw === 'java') {
    return /(?<![a-z0-9_+#])java(?![a-z0-9_+#])/i.test(haystack);
  }
  if (kw === 'c#' || kw === 'csharp' || kw === '.net' || kw === 'dotnet') {
    return /(?:(?<![a-z0-9])c#|\b(?:csharp|c-sharp|dotnet|\.net)\b)/i.test(haystack);
  }
  if (kw === 'c++' || kw === 'cpp') {
    return /(?<![a-z0-9])c\+\+(?![a-z0-9])|\bcpp\b/i.test(haystack);
  }
  if (kw === 'node.js' || kw === 'nodejs' || kw === 'node') {
    return /\bnode(?:\.js|js)?\b/i.test(haystack);
  }

  const rx = new RegExp(`(?<![a-z0-9_+#])${escapeRegExp(kw)}(?![a-z0-9_+#])`, 'i');
  return rx.test(haystack);
}

export function computeMatchedSubscriberKeywords(
  job: {
    title?: string | null;
    title_es?: string | null;
    description_snippet?: string | null;
    description_snippet_es?: string | null;
    skills_json?: string | string[] | null;
  },
  keywords: string[]
): { score: number | null; matchedKeywords: string[] } {
  if (!keywords || keywords.length === 0) return { score: null, matchedKeywords: [] };
  const combined = `${job.title || ''} ${job.title_es || ''} ${job.description_snippet || ''} ${job.description_snippet_es || ''}`;
  const matchedKeywords = keywords.filter((kw) => matchesKeywordToken(combined, kw, job.skills_json));
  if (matchedKeywords.length === 0) return { score: null, matchedKeywords: [] };
  const rawScore = keywords.length === 1 ? 100 : Math.round((matchedKeywords.length / keywords.length) * 100);
  return {
    score: Math.max(50, rawScore),
    matchedKeywords,
  };
}
