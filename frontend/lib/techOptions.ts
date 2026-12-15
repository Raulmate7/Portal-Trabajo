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
