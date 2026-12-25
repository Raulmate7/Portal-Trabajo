import { normalizeCitySearchTerms } from './constants';

export const KNOWN_TECH_SLUGS: Record<string, string> = {
  react: 'react',
  angular: 'angular',
  vue: 'vue',
  node: 'node',
  'node.js': 'node',
  nodejs: 'node',
  python: 'python',
  java: 'java',
  php: 'php',
  'c#': 'csharp',
  csharp: 'csharp',
  '.net': 'csharp',
  'c++': 'cpp',
  cpp: 'cpp',
  ruby: 'ruby',
  go: 'go',
  golang: 'go',
  javascript: 'javascript',
  js: 'javascript',
  typescript: 'typescript',
  ts: 'typescript',
  aws: 'aws',
  gcp: 'cloud',
  azure: 'cloud',
  docker: 'docker',
  kubernetes: 'kubernetes',
  k8s: 'kubernetes',
  terraform: 'terraform',
  graphql: 'graphql',
  rust: 'rust',
  backend: 'backend',
  frontend: 'frontend',
  fullstack: 'fullstack',
  'full-stack': 'fullstack',
  data: 'data',
  ai: 'data',
  ia: 'data',
  cloud: 'cloud',
  mobile: 'mobile',
  nextjs: 'nextjs',
  'next.js': 'nextjs',
  flutter: 'flutter',
  kotlin: 'kotlin',
  swift: 'swift',
  sql: 'sql',
  devops: 'cloud',
  sre: 'cloud',
  cybersecurity: 'cybersecurity',
  ciberseguridad: 'cybersecurity',
  qa: 'qa-engineer',
};

export const KNOWN_CITY_SLUGS: Record<string, string> = {
  madrid: 'madrid',
  barcelona: 'barcelona',
  valencia: 'valencia',
  sevilla: 'sevilla',
  bilbao: 'bilbao',
  malaga: 'malaga',
  málaga: 'malaga',
  zaragoza: 'zaragoza',
  alicante: 'alicante',
  murcia: 'murcia',
  valladolid: 'valladolid',
  granada: 'granada',
  vigo: 'vigo',
  coruna: 'coruna',
  'a coruna': 'coruna',
  'la coruna': 'coruna',
  'san sebastian': 'san-sebastian',
  donostia: 'san-sebastian',
  remoto: 'remoto',
  remote: 'remoto',
  teletrabajo: 'remoto',
};

const INTENT_TECH_PATTERNS: Array<{ slug: string; regex: RegExp }> = [
  { slug: 'csharp', regex: /(?:^|\s)c#(?=\s|$)|\.net\b|\bcsharp\b/i },
  { slug: 'cpp', regex: /(?:^|\s)c\+\+(?=\s|$)|\bcpp\b/i },
  { slug: 'typescript', regex: /\btypescript\b/i },
  { slug: 'javascript', regex: /\bjavascript\b|\bjs\b/i },
  { slug: 'kubernetes', regex: /\bkubernetes\b|\bk8s\b/i },
  { slug: 'terraform', regex: /\bterraform\b/i },
  { slug: 'graphql', regex: /\bgraphql\b/i },
  { slug: 'nextjs', regex: /\bnext(?:\.?js)?\b/i },
  { slug: 'python', regex: /\bpython\b/i },
  { slug: 'devops', regex: /\bdevops\b|\bsre\b/i },
  { slug: 'angular', regex: /\bangular\b/i },
  { slug: 'react', regex: /\breact(?:\.?js)?\b/i },
  { slug: 'node', regex: /\bnode(?:\.?js)?\b/i },
  { slug: 'java', regex: /\bjava\b(?!script)/i },
  { slug: 'aws', regex: /\baws\b/i },
  { slug: 'azure', regex: /\bazure\b/i },
  { slug: 'gcp', regex: /\bgcp\b|\bgoogle cloud\b/i },
  { slug: 'docker', regex: /\bdocker\b/i },
  { slug: 'vue', regex: /\bvue(?:\.?js)?\b/i },
  { slug: 'go', regex: /(?:\bgolang\b|\bGo\b)/ },
  { slug: 'rust', regex: /\brust\b/i },
  { slug: 'php', regex: /\bphp\b/i },
  { slug: 'ruby', regex: /\bruby\b/i },
  { slug: 'scala', regex: /\bscala\b/i },
  { slug: 'cobol', regex: /\bcobol\b/i },
  { slug: 'salesforce', regex: /\bsalesforce\b/i },
  { slug: 'cybersecurity', regex: /\b(?:ciberseguridad|cybersecurity|pentest(?:ing)?)\b/i },
  { slug: 'kotlin', regex: /\bkotlin\b/i },
  { slug: 'swift', regex: /\bswift\b/i },
  { slug: 'flutter', regex: /\bflutter\b/i },
  { slug: 'fullstack', regex: /\bfull[\s-]?stack\b/i },
  { slug: 'data', regex: /\b(?:data\s+(?:engineer|scientist|analyst)|ai|ia|mlops|inteligencia artificial)\b/i },
  { slug: 'qa-engineer', regex: /\bqa\b|\btesting\b/i },
  { slug: 'sql', regex: /\bsql\b/i },
];

const INTENT_CITY_PATTERNS: Array<{ slug: string; regex: RegExp }> = [
  { slug: 'madrid', regex: /\bmadrid\b/i },
  { slug: 'barcelona', regex: /\bbarcelona\b/i },
  { slug: 'valencia', regex: /\bvalencia\b/i },
  { slug: 'sevilla', regex: /\bsevilla\b/i },
  { slug: 'bilbao', regex: /\bbilbao\b/i },
  { slug: 'malaga', regex: /\bm[aá]laga\b/i },
  { slug: 'zaragoza', regex: /\bzaragoza\b/i },
  { slug: 'alicante', regex: /\balicante\b/i },
  { slug: 'murcia', regex: /\bmurcia\b/i },
  { slug: 'valladolid', regex: /\bvalladolid\b/i },
  { slug: 'granada', regex: /\bgranada\b/i },
  { slug: 'vigo', regex: /\bvigo\b/i },
  { slug: 'coruna', regex: /\b(?:a\s+|la\s+)?coru[nñ]a\b/i },
  { slug: 'san-sebastian', regex: /\b(?:san\s+sebasti[aá]n|donostia)\b/i },
  { slug: 'remoto', regex: /\b(?:remoto|teletrabajo|remote)\b/i },
];

export interface SearchIntentResult {
  techSlug: string | null;
  citySlug: string | null;
  minSalary: number | null;
  experience: 'junior' | 'mid' | 'senior' | null;
  modality: 'remoto' | 'hibrido' | 'presencial' | null;
  dateRange: '24h' | 'week' | null;
  targetPath: string;
}

const INTENT_SALARY_BANDS = [120, 110, 100, 95, 90, 85, 80, 75, 70, 65, 60, 55, 50, 45, 40, 35, 30, 25];

export function resolveKnownTechSlug(rawQuery: string): string | null {
  const key = rawQuery.toLowerCase().trim();
  return KNOWN_TECH_SLUGS[key] || null;
}

export function resolveKnownCitySlug(rawLocation: string): string | null {
  const key = rawLocation.toLowerCase().trim();
  if (KNOWN_CITY_SLUGS[key]) return KNOWN_CITY_SLUGS[key];
  const { canonicalSlug } = normalizeCitySearchTerms(rawLocation);
  return canonicalSlug && KNOWN_CITY_SLUGS[canonicalSlug] ? canonicalSlug : null;
}

export function parseSearchIntent(rawQuery: string): SearchIntentResult {
  const q = rawQuery.trim();
  const qLower = q.toLowerCase();

  // R3-M01-014: case-sensitive para 'Go' (evita "ready to go remote")
  const techMatch = INTENT_TECH_PATTERNS.find((t) => t.regex.test(t.slug === 'go' ? q : qLower));
  const cityMatch = INTENT_CITY_PATTERNS.find((c) => c.regex.test(qLower));
  const rawTechSlug = techMatch ? (KNOWN_TECH_SLUGS[techMatch.slug] || techMatch.slug) : null;
  const citySlug = cityMatch?.slug || null;

  let minSalary: number | null = null;
  for (const band of INTENT_SALARY_BANDS) {
    const rx = new RegExp(`\\b(${band}k|${band}\\.000)\\b`, 'i');
    if (rx.test(qLower)) {
      minSalary = band * 1000;
      break;
    }
  }

  let experience: 'junior' | 'mid' | 'senior' | null = null;
  if (/\b(?:senior|sr\.?|lead|staff|principal)\b/i.test(qLower)) experience = 'senior';
  else if (/\b(?:mid|mid-level|middle|pleno)\b/i.test(qLower)) experience = 'mid';
  else if (/\b(?:junior|jr\.?|trainee)\b/i.test(qLower)) experience = 'junior';

  // Evaluar modalidad independientemente de si hubo match de ciudad ("React Madrid remoto")
  let modality: 'remoto' | 'hibrido' | 'presencial' | null = null;
  if (/\bh[ií]brid[oa]?\b|\bhybrid\b/i.test(qLower)) modality = 'hibrido';
  else if (/\b(?:remoto|remote|teletrabajo)\b/i.test(qLower) || citySlug === 'remoto') modality = 'remoto';
  else if (/\b(?:presencial|onsite|on-site|oficina)\b/i.test(qLower)) modality = 'presencial';

  let dateRange: '24h' | 'week' | null = null;
  if (/\b(?:hoy|24h|today)\b/i.test(qLower)) dateRange = '24h';
  else if (/\b(?:semana|7d|week)\b/i.test(qLower)) dateRange = 'week';

  let residual = qLower;
  if (techMatch) residual = residual.replace(techMatch.regex, ' ');
  if (cityMatch) residual = residual.replace(cityMatch.regex, ' ');
  residual = residual
    .replace(/c#|c\+\+|\.net/gi, ' ')
    .replace(/\b(?:25|30|35|40|45|50|55|60|65|70|75|80|85|90|95|100|110|120)(?:k|\.000)\b/gi, ' ')
    .replace(/\b(?:senior|sr\.?|lead|staff|principal|mid|mid-level|middle|pleno|junior|jr\.?|trainee|h[ií]brid[oa]?|hybrid|remoto|remote|teletrabajo|presencial|onsite|on-site|oficina|hoy|24h|today|semana|7d|week)\b/gi, ' ')
    .replace(/\b(?:en|de|con|mas|más|salario|trabajo|empleo|ofertas|desarrollador|developer|programador)\b/gi, ' ')
    .replace(/[^a-z0-9áéíóúüñ]+/gi, ' ')
    .trim();

  // Enrutamiento a landing programática solo en combinaciones limpias soportadas; resto a buscador paramétrico
  const pSeoSalaryBands = new Set([30000, 40000, 50000]);
  const isCleanPseoTech =
    !residual &&
    rawTechSlug &&
    !experience &&
    !dateRange &&
    modality !== 'hibrido' &&
    modality !== 'presencial' &&
    !(citySlug && citySlug !== 'remoto' && modality === 'remoto') &&
    (!minSalary || pSeoSalaryBands.has(minSalary));

  let targetPath = `/?q=${encodeURIComponent(q)}`;
  if (isCleanPseoTech) {
    const parts = [rawTechSlug];
    if (minSalary) parts.push(`salario-mas-de-${minSalary / 1000}k`);
    if (citySlug) parts.push(citySlug === 'remoto' ? 'remoto' : `en-${citySlug}`);
    targetPath = `/trabajos/${parts.join('-')}`;
  } else if (!residual && !rawTechSlug && citySlug && !minSalary && !experience && !dateRange && modality !== 'hibrido' && modality !== 'presencial') {
    targetPath = citySlug === 'remoto' ? '/trabajo-remoto' : `/trabajo-${citySlug}`;
  } else if (rawTechSlug || citySlug || minSalary || experience || modality || dateRange) {
    const params = new URLSearchParams();
    if (techMatch) {
      params.set('q', techMatch.slug === 'csharp' ? 'C#' : techMatch.slug === 'cpp' ? 'C++' : techMatch.slug);
    } else if (q) {
      params.set('q', q);
    }
    if (citySlug && citySlug !== 'remoto') params.set('location', citySlug);
    if (modality) params.set('modality', modality);
    if (minSalary) params.set('min_salary', String(minSalary));
    if (experience) params.set('experience', experience);
    if (dateRange) params.set('date_range', dateRange);
    targetPath = `/?${params.toString()}`;
  }

  return {
    techSlug: rawTechSlug,
    citySlug,
    minSalary,
    experience,
    modality,
    dateRange,
    targetPath,
  };
}
