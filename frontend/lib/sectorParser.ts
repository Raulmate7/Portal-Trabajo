export const SECTOR_CATEGORY_MAP: Record<string, string> = {
  backend: 'Backend',
  frontend: 'Frontend',
  data: 'Data & AI',
  cloud: 'Cloud & DevOps',
  mobile: 'Mobile',
  sistemas: 'Cloud & DevOps',
  'inteligencia-artificial': 'Data & AI',
};

export const SECTOR_DISPLAY_NAME_MAP: Record<string, string> = {
  react: 'React',
  angular: 'Angular',
  vue: 'Vue',
  node: 'Node.js',
  python: 'Python',
  java: 'Java',
  php: 'PHP',
  csharp: 'C#',
  ruby: 'Ruby',
  go: 'Go',
  javascript: 'JavaScript',
  typescript: 'TypeScript',
  aws: 'AWS',
  docker: 'Docker',
  kubernetes: 'Kubernetes',
  nextjs: 'Next.js',
  flutter: 'Flutter',
  kotlin: 'Kotlin',
  swift: 'Swift',
  sql: 'SQL',
  salesforce: 'Salesforce',
  cybersecurity: 'Ciberseguridad',
  ciberseguridad: 'Ciberseguridad',
  backend: 'Backend',
  frontend: 'Frontend',
  data: 'Data',
  cloud: 'Cloud',
  mobile: 'Mobile',
  'desarrollador-fullstack': 'Desarrollador Full Stack',
  fullstack: 'Desarrollador Full Stack',
  'devops-engineer': 'DevOps Engineer',
  'scrum-master': 'Scrum Master',
  'product-manager': 'Product Manager',
  'data-analyst': 'Data Analyst',
  'qa-engineer': 'QA Engineer',
  'ux-designer': 'UX Designer',
  'informatica-tecnologia': 'Informática y Tecnología',
  rust: 'Rust',
  scala: 'Scala',
  elixir: 'Elixir',
  terraform: 'Terraform',
  haskell: 'Haskell',
  erlang: 'Erlang',
  cobol: 'COBOL',
  graphql: 'GraphQL',
  redis: 'Redis',
  mongodb: 'MongoDB',
  django: 'Django',
  fastapi: 'FastAPI',
  'spring-boot': 'Spring Boot',
  laravel: 'Laravel',
  spark: 'Apache Spark',
  kafka: 'Apache Kafka',
  linux: 'Linux',
  azure: 'Azure',
  gcp: 'Google Cloud',
  jenkins: 'Jenkins',
  ansible: 'Ansible',
};

export const EXPERIENCE_SUFFIXES: Record<string, { keywords: string[]; label: string; labelEn: string }> = {
  junior: {
    keywords: ['junior', 'jr', 'junior developer', 'trainee', 'becario', 'prácticas', 'entry level', 'sin experiencia'],
    label: 'Junior',
    labelEn: 'Junior',
  },
  mid: {
    keywords: ['mid', 'mid-level', 'middle', 'semi-senior', 'semisenior', 'pleno', '2 años', '3 años'],
    label: 'Mid / Semi-Senior',
    labelEn: 'Mid-Level',
  },
  senior: {
    keywords: ['senior', 'sr', 'lead', 'principal', 'tech lead', 'staff'],
    label: 'Senior',
    labelEn: 'Senior',
  },
  'sin-experiencia': {
    keywords: ['sin experiencia', 'entry level', 'trainee', 'becario', 'prácticas', 'junior'],
    label: 'Sin Experiencia',
    labelEn: 'No Experience Required',
  },
};

export const CONTRACT_TYPES: Record<string, { keywords: string[]; label: string; labelEn: string }> = {
  'contrato-indefinido': {
    keywords: ['indefinido', 'contrato indefinido', 'puesto estable', 'permanente', 'permanent'],
    label: 'Contrato Indefinido',
    labelEn: 'Permanent Contract',
  },
  'contrato-temporal': {
    keywords: ['temporal', 'contrato temporal', 'obra y servicio', 'temporary'],
    label: 'Contrato Temporal',
    labelEn: 'Temporary Contract',
  },
  'contrato-practicas': {
    keywords: ['practicas', 'beca', 'becario', 'trainee', 'internship', 'en prácticas'],
    label: 'Contrato de Prácticas',
    labelEn: 'Internship',
  },
  freelance: {
    keywords: ['freelance', 'autonomo', 'autónomo', 'contractor'],
    label: 'Freelance / Autónomo',
    labelEn: 'Freelance / Contractor',
  },
};

export interface ParsedSectorSlug {
  tec: string;
  ciudad: string;
  experiencia: string;
  modalidad: string;
  contrato: string;
  dbCategory: string | undefined;
  salaryMin: number | null;
  salaryMax: number | null;
}

export function parseSectorSlug(sectorSlug: string): ParsedSectorSlug {
  let tec = sectorSlug.toLowerCase();
  let ciudad = '';
  let experiencia = '';
  let modalidad = '';
  let contrato = '';
  let salaryMin: number | null = null;
  let salaryMax: number | null = null;

  const salaryMatch1 = tec.match(/salario-mas-de-(\d+)k\b/i);
  const salaryMatch2 = tec.match(/salario-mas-de-(\d+)/i);
  const salaryMatch3 = tec.match(/salario-(\d+)k-(\d+)k\b/i);
  const salaryMatch4 = tec.match(/salario-(\d+)-(\d+)/i);

  if (salaryMatch1) {
    salaryMin = parseInt(salaryMatch1[1], 10) * 1000;
    tec = tec.replace(salaryMatch1[0], '').replace(/--+/g, '-').replace(/^-|-$/g, '');
  } else if (salaryMatch2) {
    let val = parseInt(salaryMatch2[1], 10);
    if (val < 1000) val *= 1000;
    salaryMin = val;
    tec = tec.replace(salaryMatch2[0], '').replace(/--+/g, '-').replace(/^-|-$/g, '');
  } else if (salaryMatch3) {
    salaryMin = parseInt(salaryMatch3[1], 10) * 1000;
    salaryMax = parseInt(salaryMatch3[2], 10) * 1000;
    tec = tec.replace(salaryMatch3[0], '').replace(/--+/g, '-').replace(/^-|-$/g, '');
  } else if (salaryMatch4) {
    salaryMin = parseInt(salaryMatch4[1], 10);
    salaryMax = parseInt(salaryMatch4[2], 10);
    tec = tec.replace(salaryMatch4[0], '').replace(/--+/g, '-').replace(/^-|-$/g, '');
  }

  if (tec.includes('-hibrido')) {
    modalidad = 'hibrido';
    tec = tec.replace('-hibrido', '');
  }

  const enIndex = tec.indexOf('-en-');
  if (enIndex !== -1) {
    const afterEn = tec.substring(enIndex + 4);
    tec = tec.substring(0, enIndex);
    ciudad = afterEn.replace(/-/g, ' ');
  } else if (tec.endsWith('-remoto')) {
    tec = tec.slice(0, -7);
    ciudad = 'remoto';
  }

  for (const suffix of Object.keys(EXPERIENCE_SUFFIXES)) {
    if (tec.endsWith(`-${suffix}`)) {
      experiencia = suffix;
      tec = tec.slice(0, -(suffix.length + 1));
      break;
    }
  }

  for (const cKey of Object.keys(CONTRACT_TYPES)) {
    if (tec.endsWith(`-${cKey}`)) {
      contrato = cKey;
      tec = tec.slice(0, -(cKey.length + 1));
      break;
    } else if (tec.includes(`-${cKey}-`)) {
      contrato = cKey;
      tec = tec.replace(`-${cKey}-`, '-');
      break;
    } else if (tec.startsWith(`${cKey}-`)) {
      contrato = cKey;
      tec = tec.slice(cKey.length + 1);
      break;
    } else if (tec === cKey) {
      contrato = cKey;
      tec = '';
      break;
    }
  }

  if (tec === '') {
    tec = 'informatica-tecnologia';
  }

  const dbCategory = SECTOR_CATEGORY_MAP[tec];
  return { tec, ciudad, experiencia, modalidad, contrato, dbCategory, salaryMin, salaryMax };
}

export const KNOWN_SECTOR_SLUGS = new Set<string>([
  'informatica-tecnologia',
  'devops',
  'analista-datos',
  'ia',
  'data-science',
  'qa',
  'ux-ui',
  'dotnet',
  'cpp',
  'golang',
  ...Object.keys(SECTOR_CATEGORY_MAP),
  ...Object.keys(SECTOR_DISPLAY_NAME_MAP),
]);
