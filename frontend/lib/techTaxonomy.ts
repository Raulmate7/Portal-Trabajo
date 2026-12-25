/**
 * M05-050: Fuente canónica y pura (sin dependencias de BD) para unificar slugs,
 * displayName, aliases y filtros SQL entre salarios, sectores, comparador y empresas.
 */

export interface TechTaxonomyEntry {
  canonicalSlug: string;
  displayName: string;
  salariesSlug?: string;
  jobsSlug: string;
  sqlPatterns: string[];
  aliases: string[];
  matchRegex?: RegExp;
  chipPriority?: number;
}

export const TECH_TAXONOMY: TechTaxonomyEntry[] = [
  { canonicalSlug: 'react', displayName: 'React', salariesSlug: 'react', jobsSlug: 'react', sqlPatterns: ['%react%'], aliases: ['reactjs', 'react.js'], matchRegex: /\breact(?:\.js|js)?\b/i, chipPriority: 1 },
  { canonicalSlug: 'angular', displayName: 'Angular', salariesSlug: 'angular', jobsSlug: 'angular', sqlPatterns: ['%angular%'], aliases: [], matchRegex: /\bangular\b/i, chipPriority: 8 },
  { canonicalSlug: 'vue', displayName: 'Vue', salariesSlug: 'vue', jobsSlug: 'vue', sqlPatterns: ['%vue%'], aliases: ['vuejs', 'vue.js'], matchRegex: /\bvue(?:\.js|js)?\b/i, chipPriority: 9 },
  { canonicalSlug: 'javascript', displayName: 'JavaScript', salariesSlug: 'javascript', jobsSlug: 'javascript', sqlPatterns: ['%javascript%'], aliases: ['js'], matchRegex: /\bjavascript\b/i },
  { canonicalSlug: 'node', displayName: 'Node.js', salariesSlug: 'node', jobsSlug: 'node', sqlPatterns: ['%node%'], aliases: ['nodejs', 'node.js'], matchRegex: /\bnode(?:\.js|js)?\b/i, chipPriority: 4 },
  { canonicalSlug: 'python', displayName: 'Python', salariesSlug: 'python', jobsSlug: 'python', sqlPatterns: ['%python%'], aliases: [], matchRegex: /\bpython\b/i, chipPriority: 2 },
  { canonicalSlug: 'java', displayName: 'Java', salariesSlug: 'java', jobsSlug: 'java', sqlPatterns: ['%java %', '%spring boot%'], aliases: ['spring-boot', 'spring boot', 'springboot'], matchRegex: /\bjava\b(?!script)/i, chipPriority: 3 },
  { canonicalSlug: 'typescript', displayName: 'TypeScript', salariesSlug: 'typescript', jobsSlug: 'typescript', sqlPatterns: ['%typescript%'], aliases: ['ts'], matchRegex: /\btypescript\b/i, chipPriority: 5 },
  { canonicalSlug: 'aws', displayName: 'AWS', salariesSlug: 'aws', jobsSlug: 'aws', sqlPatterns: ['%aws%'], aliases: ['amazon web services'], matchRegex: /\baws\b/i, chipPriority: 6 },
  { canonicalSlug: 'docker', displayName: 'Docker', salariesSlug: 'docker', jobsSlug: 'docker', sqlPatterns: ['%docker%'], aliases: [], matchRegex: /\bdocker\b/i },
  { canonicalSlug: 'kubernetes', displayName: 'Kubernetes', salariesSlug: 'kubernetes', jobsSlug: 'kubernetes', sqlPatterns: ['%kubernetes%', '%k8s%'], aliases: ['k8s'], matchRegex: /\b(?:kubernetes|k8s)\b/i, chipPriority: 7 },
  { canonicalSlug: 'flutter', displayName: 'Flutter', salariesSlug: 'flutter', jobsSlug: 'flutter', sqlPatterns: ['%flutter%'], aliases: [], matchRegex: /\bflutter\b/i },
  { canonicalSlug: 'swift', displayName: 'Swift', salariesSlug: 'swift', jobsSlug: 'swift', sqlPatterns: ['%swift%'], aliases: ['ios'], matchRegex: /\bswift\b/i },
  { canonicalSlug: 'csharp', displayName: 'C# / .NET', salariesSlug: 'csharp', jobsSlug: 'csharp', sqlPatterns: ['%c#%', '%.net%', '%csharp%'], aliases: ['dotnet', 'net', 'c#', '.net', 'c-sharp'], matchRegex: /(?:(?<![a-z0-9])c#|\b(?:csharp|c-sharp|dotnet|\.net)\b)/i, chipPriority: 10 },
  { canonicalSlug: 'cpp', displayName: 'C++', jobsSlug: 'cpp', sqlPatterns: ['%c++%', '%cpp%'], aliases: ['c++'], matchRegex: /(?<![a-z0-9])c\+\+(?![a-z0-9])/i },
  { canonicalSlug: 'php', displayName: 'PHP', salariesSlug: 'php', jobsSlug: 'php', sqlPatterns: ['%php%', '%laravel%', '%symfony%'], aliases: ['laravel', 'symfony'], matchRegex: /\bphp\b/i },
  { canonicalSlug: 'sql', displayName: 'SQL', salariesSlug: 'sql', jobsSlug: 'sql', sqlPatterns: ['%sql%', '%postgres%', '%mysql%'], aliases: ['postgresql', 'mysql'], matchRegex: /\b(?:sql|postgres(?:ql)?|mysql)\b/i },
  { canonicalSlug: 'go', displayName: 'Go', salariesSlug: 'go', jobsSlug: 'go', sqlPatterns: ['%golang%'], aliases: ['golang'], matchRegex: /(?:\bgolang\b|\bGo\b)/, chipPriority: 11 },
  { canonicalSlug: 'rust', displayName: 'Rust', salariesSlug: 'rust', jobsSlug: 'rust', sqlPatterns: ['%rust%'], aliases: [], matchRegex: /\brust\b/i },
  { canonicalSlug: 'ruby', displayName: 'Ruby', salariesSlug: 'ruby', jobsSlug: 'ruby', sqlPatterns: ['%ruby%', '%rails%'], aliases: ['rails', 'ruby on rails'], matchRegex: /\bruby\b/i },
  { canonicalSlug: 'scala', displayName: 'Scala', salariesSlug: 'scala', jobsSlug: 'scala', sqlPatterns: ['%scala%'], aliases: [], matchRegex: /\bscala\b/i },
  { canonicalSlug: 'elixir', displayName: 'Elixir', salariesSlug: 'elixir', jobsSlug: 'elixir', sqlPatterns: ['%elixir%', '%phoenix%'], aliases: [], matchRegex: /\belixir\b/i },
  { canonicalSlug: 'salesforce', displayName: 'Salesforce', salariesSlug: 'salesforce', jobsSlug: 'salesforce', sqlPatterns: ['%salesforce%', '%apex%'], aliases: [], matchRegex: /\bsalesforce\b/i },
  { canonicalSlug: 'cybersecurity', displayName: 'Ciberseguridad', salariesSlug: 'cybersecurity', jobsSlug: 'cybersecurity', sqlPatterns: ['%ciberseguridad%', '%cybersecurity%', '%pentest%'], aliases: ['ciberseguridad', 'seguridad'], matchRegex: /\b(?:cybersecurity|ciberseguridad|pentesting)\b/i },
  { canonicalSlug: 'terraform', displayName: 'Terraform', salariesSlug: 'terraform', jobsSlug: 'terraform', sqlPatterns: ['%terraform%'], aliases: [], matchRegex: /\bterraform\b/i },
  { canonicalSlug: 'cobol', displayName: 'COBOL', salariesSlug: 'cobol', jobsSlug: 'cobol', sqlPatterns: ['%cobol%'], aliases: [], matchRegex: /\bcobol\b/i },
  { canonicalSlug: 'nextjs', displayName: 'Next.js', salariesSlug: 'react', jobsSlug: 'nextjs', sqlPatterns: ['%next.js%', '%nextjs%'], aliases: ['next.js', 'next'], matchRegex: /\bnext(?:\.js|js)\b/i },
  { canonicalSlug: 'kotlin', displayName: 'Kotlin', salariesSlug: 'flutter', jobsSlug: 'kotlin', sqlPatterns: ['%kotlin%'], aliases: [], matchRegex: /\bkotlin\b/i },
  { canonicalSlug: 'azure', displayName: 'Azure', salariesSlug: 'aws', jobsSlug: 'azure', sqlPatterns: ['%azure%'], aliases: [], matchRegex: /\bazure\b/i },
  { canonicalSlug: 'gcp', displayName: 'Google Cloud', salariesSlug: 'aws', jobsSlug: 'gcp', sqlPatterns: ['%gcp%', '%google cloud%'], aliases: ['google-cloud', 'google cloud'], matchRegex: /\b(?:gcp|google cloud)\b/i },
  { canonicalSlug: 'devops', displayName: 'DevOps', salariesSlug: 'aws', jobsSlug: 'cloud', sqlPatterns: ['%devops%', '%sre%'], aliases: ['sre'], matchRegex: /\b(?:devops|sre)\b/i },
];

const TAXONOMY_BY_ALIAS = new Map<string, TechTaxonomyEntry>();
for (const entry of TECH_TAXONOMY) {
  TAXONOMY_BY_ALIAS.set(entry.canonicalSlug, entry);
  TAXONOMY_BY_ALIAS.set(entry.displayName.toLowerCase(), entry);
  for (const alias of entry.aliases) {
    TAXONOMY_BY_ALIAS.set(alias.toLowerCase(), entry);
  }
}

export function resolveTechTaxonomy(slugOrName: string | null | undefined): TechTaxonomyEntry | null {
  const key = String(slugOrName || '').trim().toLowerCase();
  if (!key) return null;
  return TAXONOMY_BY_ALIAS.get(key) ?? null;
}

export function resolveCanonicalSalarySlug(slugOrName: string | null | undefined): string {
  const entry = resolveTechTaxonomy(slugOrName);
  return entry?.salariesSlug || entry?.canonicalSlug || String(slugOrName || '').trim().toLowerCase();
}

export function resolveCanonicalJobsSlug(slugOrName: string | null | undefined): string {
  const entry = resolveTechTaxonomy(slugOrName);
  return entry?.jobsSlug || entry?.canonicalSlug || String(slugOrName || '').trim().toLowerCase();
}
