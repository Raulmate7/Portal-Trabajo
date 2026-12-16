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
}

export const TECH_TAXONOMY: TechTaxonomyEntry[] = [
  { canonicalSlug: 'react', displayName: 'React', salariesSlug: 'react', jobsSlug: 'react', sqlPatterns: ['%react%'], aliases: ['reactjs', 'react.js'] },
  { canonicalSlug: 'angular', displayName: 'Angular', salariesSlug: 'angular', jobsSlug: 'angular', sqlPatterns: ['%angular%'], aliases: [] },
  { canonicalSlug: 'vue', displayName: 'Vue', salariesSlug: 'vue', jobsSlug: 'vue', sqlPatterns: ['%vue%'], aliases: ['vuejs', 'vue.js'] },
  { canonicalSlug: 'javascript', displayName: 'JavaScript', salariesSlug: 'javascript', jobsSlug: 'javascript', sqlPatterns: ['%javascript%'], aliases: ['js'] },
  { canonicalSlug: 'node', displayName: 'Node.js', salariesSlug: 'node', jobsSlug: 'node', sqlPatterns: ['%node%'], aliases: ['nodejs', 'node.js'] },
  { canonicalSlug: 'python', displayName: 'Python', salariesSlug: 'python', jobsSlug: 'python', sqlPatterns: ['%python%'], aliases: [] },
  { canonicalSlug: 'java', displayName: 'Java', salariesSlug: 'java', jobsSlug: 'java', sqlPatterns: ['%java%', '%spring boot%'], aliases: ['spring-boot', 'spring boot', 'springboot'] },
  { canonicalSlug: 'typescript', displayName: 'TypeScript', salariesSlug: 'typescript', jobsSlug: 'typescript', sqlPatterns: ['%typescript%'], aliases: ['ts'] },
  { canonicalSlug: 'aws', displayName: 'AWS', salariesSlug: 'aws', jobsSlug: 'aws', sqlPatterns: ['%aws%'], aliases: ['amazon web services'] },
  { canonicalSlug: 'docker', displayName: 'Docker', salariesSlug: 'docker', jobsSlug: 'docker', sqlPatterns: ['%docker%'], aliases: [] },
  { canonicalSlug: 'kubernetes', displayName: 'Kubernetes', salariesSlug: 'kubernetes', jobsSlug: 'kubernetes', sqlPatterns: ['%kubernetes%', '%k8s%'], aliases: ['k8s'] },
  { canonicalSlug: 'flutter', displayName: 'Flutter', salariesSlug: 'flutter', jobsSlug: 'flutter', sqlPatterns: ['%flutter%'], aliases: [] },
  { canonicalSlug: 'swift', displayName: 'Swift', salariesSlug: 'swift', jobsSlug: 'swift', sqlPatterns: ['%swift%'], aliases: ['ios'] },
  { canonicalSlug: 'csharp', displayName: 'C# / .NET', salariesSlug: 'csharp', jobsSlug: 'csharp', sqlPatterns: ['%c#%', '%.net%', '%csharp%'], aliases: ['dotnet', 'net', 'c#', '.net', 'c-sharp'] },
  { canonicalSlug: 'php', displayName: 'PHP', salariesSlug: 'php', jobsSlug: 'php', sqlPatterns: ['%php%', '%laravel%', '%symfony%'], aliases: ['laravel', 'symfony'] },
  { canonicalSlug: 'sql', displayName: 'SQL', salariesSlug: 'sql', jobsSlug: 'sql', sqlPatterns: ['%sql%', '%postgres%', '%mysql%'], aliases: ['postgresql', 'mysql'] },
  { canonicalSlug: 'go', displayName: 'Go', salariesSlug: 'go', jobsSlug: 'go', sqlPatterns: ['%golang%', '%go %'], aliases: ['golang'] },
  { canonicalSlug: 'rust', displayName: 'Rust', salariesSlug: 'rust', jobsSlug: 'rust', sqlPatterns: ['%rust%'], aliases: [] },
  { canonicalSlug: 'ruby', displayName: 'Ruby', salariesSlug: 'ruby', jobsSlug: 'ruby', sqlPatterns: ['%ruby%', '%rails%'], aliases: ['rails', 'ruby on rails'] },
  { canonicalSlug: 'scala', displayName: 'Scala', salariesSlug: 'scala', jobsSlug: 'scala', sqlPatterns: ['%scala%'], aliases: [] },
  { canonicalSlug: 'elixir', displayName: 'Elixir', salariesSlug: 'elixir', jobsSlug: 'elixir', sqlPatterns: ['%elixir%', '%phoenix%'], aliases: [] },
  { canonicalSlug: 'salesforce', displayName: 'Salesforce', salariesSlug: 'salesforce', jobsSlug: 'salesforce', sqlPatterns: ['%salesforce%', '%apex%'], aliases: [] },
  { canonicalSlug: 'cybersecurity', displayName: 'Ciberseguridad', salariesSlug: 'cybersecurity', jobsSlug: 'cybersecurity', sqlPatterns: ['%ciberseguridad%', '%cybersecurity%', '%pentest%'], aliases: ['ciberseguridad', 'seguridad'] },
  { canonicalSlug: 'terraform', displayName: 'Terraform', salariesSlug: 'terraform', jobsSlug: 'terraform', sqlPatterns: ['%terraform%'], aliases: [] },
  { canonicalSlug: 'cobol', displayName: 'COBOL', salariesSlug: 'cobol', jobsSlug: 'cobol', sqlPatterns: ['%cobol%'], aliases: [] },
  { canonicalSlug: 'nextjs', displayName: 'Next.js', salariesSlug: 'react', jobsSlug: 'nextjs', sqlPatterns: ['%next.js%', '%nextjs%'], aliases: ['next.js', 'next'] },
  { canonicalSlug: 'kotlin', displayName: 'Kotlin', salariesSlug: 'flutter', jobsSlug: 'kotlin', sqlPatterns: ['%kotlin%'], aliases: [] },
  { canonicalSlug: 'azure', displayName: 'Azure', salariesSlug: 'aws', jobsSlug: 'azure', sqlPatterns: ['%azure%'], aliases: [] },
  { canonicalSlug: 'gcp', displayName: 'Google Cloud', salariesSlug: 'aws', jobsSlug: 'gcp', sqlPatterns: ['%gcp%', '%google cloud%'], aliases: ['google-cloud', 'google cloud'] },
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
