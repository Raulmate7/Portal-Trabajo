export interface WidgetOption {
  slug: string;
  label: string;
}

export const WIDGET_TECHS: WidgetOption[] = [
  { slug: 'react', label: 'React' },
  { slug: 'angular', label: 'Angular' },
  { slug: 'vue', label: 'Vue' },
  { slug: 'javascript', label: 'JavaScript' },
  { slug: 'node', label: 'Node.js' },
  { slug: 'python', label: 'Python' },
  { slug: 'java', label: 'Java' },
  { slug: 'typescript', label: 'TypeScript' },
  { slug: 'aws', label: 'AWS' },
  { slug: 'docker', label: 'Docker' },
  { slug: 'kubernetes', label: 'Kubernetes' },
  { slug: 'flutter', label: 'Flutter' },
  { slug: 'swift', label: 'Swift' },
  { slug: 'csharp', label: 'C# / .NET' },
  { slug: 'php', label: 'PHP' },
  { slug: 'sql', label: 'SQL' },
  { slug: 'go', label: 'Go' },
  { slug: 'rust', label: 'Rust' },
  { slug: 'ruby', label: 'Ruby' },
  { slug: 'scala', label: 'Scala' },
  { slug: 'elixir', label: 'Elixir' },
  { slug: 'salesforce', label: 'Salesforce' },
  { slug: 'cybersecurity', label: 'Ciberseguridad' },
  { slug: 'terraform', label: 'Terraform' },
  { slug: 'cobol', label: 'COBOL' },
];

export const WIDGET_CITIES: WidgetOption[] = [
  { slug: 'madrid', label: 'Madrid' },
  { slug: 'barcelona', label: 'Barcelona' },
  { slug: 'valencia', label: 'Valencia' },
  { slug: 'sevilla', label: 'Sevilla' },
  { slug: 'bilbao', label: 'Bilbao' },
  { slug: 'malaga', label: 'Málaga' },
  { slug: 'zaragoza', label: 'Zaragoza' },
  { slug: 'alicante', label: 'Alicante' },
  { slug: 'vigo', label: 'Vigo' },
  { slug: 'coruna', label: 'A Coruña' },
  { slug: 'granada', label: 'Granada' },
  { slug: 'remoto', label: 'Remoto' },
];

export function resolveWidgetTech(raw: string): WidgetOption | null {
  const normalized = raw.toLowerCase().trim();
  if (!normalized || normalized === 'all' || normalized === 'todas') return null;
  if (normalized === 'nodejs') return WIDGET_TECHS.find((t) => t.slug === 'node') || null;
  return (
    WIDGET_TECHS.find((t) => t.slug === normalized) || {
      slug: normalized,
      label: raw.trim().slice(0, 40),
    }
  );
}

export function resolveWidgetCity(raw: string): WidgetOption | null {
  const normalized = raw.toLowerCase().trim();
  if (!normalized || normalized === 'all' || normalized === 'espana') return null;
  return (
    WIDGET_CITIES.find((c) => c.slug === normalized) || {
      slug: normalized,
      label: raw.trim().slice(0, 40),
    }
  );
}
