/**
 * Opciones cliente puras (sin imports de BD) derivadas de TECH_DETAILS, DISPLAY_CITIES y DISPLAY_LEVELS (M05-005).
 */
export interface SelectOptionItem {
  value: string;
  label: string;
}

export const SALARY_TECH_OPTIONS: SelectOptionItem[] = [
  { value: '', label: 'Todas las tecnologías' },
  { value: 'react', label: 'React' },
  { value: 'angular', label: 'Angular' },
  { value: 'vue', label: 'Vue' },
  { value: 'javascript', label: 'JavaScript' },
  { value: 'node', label: 'Node.js' },
  { value: 'python', label: 'Python' },
  { value: 'java', label: 'Java' },
  { value: 'typescript', label: 'TypeScript' },
  { value: 'aws', label: 'AWS' },
  { value: 'docker', label: 'Docker' },
  { value: 'kubernetes', label: 'Kubernetes' },
  { value: 'flutter', label: 'Flutter' },
  { value: 'swift', label: 'Swift' },
  { value: 'csharp', label: 'C# / .NET' },
  { value: 'php', label: 'PHP' },
  { value: 'sql', label: 'SQL' },
  { value: 'go', label: 'Go' },
  { value: 'rust', label: 'Rust' },
  { value: 'ruby', label: 'Ruby' },
  { value: 'scala', label: 'Scala' },
  { value: 'elixir', label: 'Elixir' },
  { value: 'salesforce', label: 'Salesforce' },
  { value: 'cybersecurity', label: 'Ciberseguridad' },
  { value: 'terraform', label: 'Terraform' },
  { value: 'cobol', label: 'COBOL' },
];

export const SALARY_CITY_OPTIONS: SelectOptionItem[] = [
  { value: '', label: 'Toda España' },
  { value: 'remoto', label: 'Remoto' },
  { value: 'madrid', label: 'Madrid' },
  { value: 'barcelona', label: 'Barcelona' },
  { value: 'valencia', label: 'Valencia' },
  { value: 'sevilla', label: 'Sevilla' },
  { value: 'bilbao', label: 'Bilbao' },
  { value: 'malaga', label: 'Málaga' },
  { value: 'zaragoza', label: 'Zaragoza' },
  { value: 'alicante', label: 'Alicante' },
  { value: 'vigo', label: 'Vigo' },
  { value: 'coruna', label: 'A Coruña' },
  { value: 'granada', label: 'Granada' },
];

export const SALARY_EXPERIENCE_OPTIONS: SelectOptionItem[] = [
  { value: '', label: 'Todos los niveles' },
  { value: 'junior', label: 'Junior (0–2 años)' },
  { value: 'mid', label: 'Mid (2–5 años)' },
  { value: 'senior', label: 'Senior (5+ años)' },
];
