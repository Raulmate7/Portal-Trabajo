import { TECH_TAXONOMY } from './techTaxonomy';

export const SECTOR_CATEGORY_MAP: Record<string, string> = {
  backend: 'Backend',
  frontend: 'Frontend',
  data: 'Data & AI',
  cloud: 'Cloud & DevOps',
  mobile: 'Mobile',
  sistemas: 'Cloud & DevOps',
  'inteligencia-artificial': 'Data & AI',
};

/**
 * R3-M06-015: Mapeo canónico inverso de `jobs.category` al slug válido de `/trabajos/[sector]`.
 * Evita enviar slugs 404 como `data-ai` o `cloud-devops` a revalidatePath / IndexNow.
 */
export const CATEGORY_TO_SECTOR_SLUG: Record<string, string> = {
  backend: 'backend',
  frontend: 'frontend',
  'data & ai': 'data',
  'data-ai': 'data',
  'data & analytics': 'data',
  data: 'data',
  'cloud & devops': 'cloud',
  'cloud-devops': 'cloud',
  cloud: 'cloud',
  devops: 'cloud',
  mobile: 'mobile',
  'cybersecurity': 'cybersecurity',
  ciberseguridad: 'cybersecurity',
  fullstack: 'fullstack',
  'full stack': 'fullstack',
  otros: 'informatica-tecnologia',
};

export function categoryToSectorSlug(category: string | null | undefined): string {
  const key = String(category || '').trim().toLowerCase();
  if (!key) return 'informatica-tecnologia';
  return CATEGORY_TO_SECTOR_SLUG[key] || 'informatica-tecnologia';
}

const TAXONOMY_SECTOR_NAMES: Record<string, string> = Object.fromEntries(
  TECH_TAXONOMY.map((t) => [t.jobsSlug, t.displayName])
);

export const SECTOR_DISPLAY_NAME_MAP: Record<string, string> = {
  ...TAXONOMY_SECTOR_NAMES,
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
  nuxt: 'Nuxt',
  svelte: 'Svelte',
  tailwind: 'Tailwind CSS',
  'react-native': 'React Native',
  android: 'Android',
  elasticsearch: 'Elasticsearch',
  rabbitmq: 'RabbitMQ',
  flask: 'Flask',
  nestjs: 'NestJS',
  express: 'Express.js',
  hadoop: 'Hadoop',
  pandas: 'Pandas',
  pytorch: 'PyTorch',
  tensorflow: 'TensorFlow',
  mlops: 'MLOps',
  llm: 'LLM / GenAI',
  nlp: 'NLP',
  'power-bi': 'Power BI',
  tableau: 'Tableau',
  git: 'Git',
};

export const SECTOR_DISPLAY_NAME_MAP_EN: Record<string, string> = {
  ...SECTOR_DISPLAY_NAME_MAP,
  cybersecurity: 'Cybersecurity',
  ciberseguridad: 'Cybersecurity',
  'desarrollador-fullstack': 'Full Stack Developer',
  fullstack: 'Full Stack Developer',
  'informatica-tecnologia': 'IT and Technology',
};

export function getSectorDisplayName(
  tec: string,
  isEnglish: boolean = false,
  dbCategory?: string
): string {
  const map = isEnglish ? SECTOR_DISPLAY_NAME_MAP_EN : SECTOR_DISPLAY_NAME_MAP;
  return map[tec] || dbCategory || tec.replace(/-/g, ' ');
}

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

const BOUNDARY_TECH_PATTERNS: Record<string, { regex: string; skillLabel?: string; excludeLike?: string }> = {
  go: { regex: '(^|[^a-z0-9])(go|golang)([^a-z0-9]|$)', skillLabel: 'go' },
  golang: { regex: '(^|[^a-z0-9])(go|golang)([^a-z0-9]|$)', skillLabel: 'go' },
  java: { regex: '(^|[^a-z0-9])java([^a-z0-9]|$)', skillLabel: 'java', excludeLike: '%javascript%' },
  rust: { regex: '(^|[^a-z0-9])rust([^a-z0-9]|$)', skillLabel: 'rust' },
  sql: { regex: '(^|[^a-z0-9])(sql|postgresql|mysql)([^a-z0-9]|$)', skillLabel: 'sql' },
  aws: { regex: '(^|[^a-z0-9])(aws|amazon web services)([^a-z0-9]|$)', skillLabel: 'aws' },
  php: { regex: '(^|[^a-z0-9])(php|laravel|symfony)([^a-z0-9]|$)', skillLabel: 'php' },
  ruby: { regex: '(^|[^a-z0-9])(ruby|rails)([^a-z0-9]|$)', skillLabel: 'ruby' },
  ia: { regex: '(^|[^a-z0-9])(ia|ai|inteligencia artificial|artificial intelligence)([^a-z0-9]|$)' },
  qa: { regex: '(^|[^a-z0-9])(qa|tester|test engineer|calidad)([^a-z0-9]|$)' },
  ux: { regex: '(^|[^a-z0-9])(ux|ui/ux)([^a-z0-9]|$)' },
  linux: { regex: '(^|[^a-z0-9])linux([^a-z0-9]|$)', skillLabel: 'linux' },
  llm: { regex: '(^|[^a-z0-9])(llm|genai|rag)([^a-z0-9]|$)', skillLabel: 'llm' },
  android: { regex: '(^|[^a-z0-9])android([^a-z0-9]|$)', skillLabel: 'android' },
};

export const REGION_LOCATION_ALIASES: Record<string, { displayName: string; regex: string }> = {
  galicia: { displayName: 'Galicia', regex: '(galicia|a coru[ñn]a|coru[ñn]a|vigo|pontevedra|lugo|ourense|orense|santiago de compostela)' },
  asturias: { displayName: 'Asturias', regex: '(asturias|oviedo|gij[óo]n|avil[ée]s)' },
  cantabria: { displayName: 'Cantabria', regex: '(cantabria|santander|torrelavega)' },
  'pais vasco': { displayName: 'País Vasco', regex: '(pa[íi]s vasco|euskadi|bilbao|bizkaia|vizcaya|donostia|san sebasti[áa]n|gipuzkoa|guip[úu]zcoa|vitoria|gasteiz|[áa]lava|araba)' },
  navarra: { displayName: 'Navarra', regex: '(navarra|pamplona|iru[ñn]a|tudela)' },
  'castilla y leon': { displayName: 'Castilla y León', regex: '(castilla y le[óo]n|valladolid|burgos|salamanca|le[óo]n|palencia|zamora|segovia|[áa]vila|soria)' },
  'la rioja': { displayName: 'La Rioja', regex: '(la rioja|logro[ñn]o|calahorra)' },
  extremadura: { displayName: 'Extremadura', regex: '(extremadura|badajoz|c[áa]ceres|m[ée]rida)' },
  'castilla la mancha': { displayName: 'Castilla-La Mancha', regex: '(castilla[- ]la mancha|toledo|albacete|ciudad real|guadalajara|cuenca)' },
  'islas baleares': { displayName: 'Islas Baleares', regex: '(islas baleares|baleares|balears|mallorca|palma|ibiza|eivissa|menorca)' },
  'islas canarias': { displayName: 'Islas Canarias', regex: '(islas canarias|canarias|tenerife|las palmas|gran canaria|lanzarote|fuerteventura)' },
  aragon: { displayName: 'Aragón', regex: '(arag[óo]n|zaragoza|huesca|teruel)' },
  andalucia: { displayName: 'Andalucía', regex: '(andaluc[íi]a|sevilla|m[áa]laga|granada|c[óo]rdoba|c[áa]diz|almer[íi]a|ja[ée]n|huelva)' },
  cataluna: { displayName: 'Cataluña', regex: '(catalu[ñn]a|catalunya|barcelona|girona|tarragona|lleida)' },
  'comunidad valenciana': { displayName: 'Comunidad Valenciana', regex: '(comunidad valenciana|valencia|alicante|castell[óo]n|elche)' },
  murcia: { displayName: 'Murcia', regex: '(murcia|cartagena)' },
};

export function buildSectorJobsWhereClause(
  input: ParsedSectorSlug,
  startParamIndex: number = 1
): { clauses: string[]; params: any[]; nextParamIndex: number } {
  const { tec, ciudad, dbCategory, experiencia, modalidad, contrato, salaryMin, salaryMax } = input;
  const clauses: string[] = [];
  const params: any[] = [];
  let p = startParamIndex;

  if (dbCategory) {
    clauses.push(`category = $${p}`);
    params.push(dbCategory);
    p += 1;
  } else if (tec !== 'informatica-tecnologia') {
    if (tec === 'nextjs') {
      clauses.push(`(title ILIKE $${p} OR title ILIKE $${p + 1} OR title ILIKE $${p + 2})`);
      params.push('%nextjs%', '%next.js%', '%next-js%');
      p += 3;
    } else if (tec === 'spring-boot') {
      clauses.push(`(title ILIKE $${p} OR title ILIKE $${p + 1} OR JSON_CONTAINS(COALESCE(skills_json, JSON_ARRAY()), $${p + 2}))`);
      params.push('%spring boot%', '%spring-boot%', JSON.stringify('spring-boot'));
      p += 3;
    } else if (tec === 'react-native') {
      clauses.push(`(title ILIKE $${p} OR title ILIKE $${p + 1} OR JSON_CONTAINS(COALESCE(skills_json, JSON_ARRAY()), $${p + 2}))`);
      params.push('%react native%', '%react-native%', JSON.stringify('react-native'));
      p += 3;
    } else if (tec === 'power-bi') {
      clauses.push(`(title ILIKE $${p} OR title ILIKE $${p + 1} OR JSON_CONTAINS(COALESCE(skills_json, JSON_ARRAY()), $${p + 2}))`);
      params.push('%power bi%', '%power-bi%', JSON.stringify('power-bi'));
      p += 3;
    } else if (tec === 'csharp' || tec === 'dotnet') {
      clauses.push(`(title ILIKE $${p} OR title ILIKE $${p + 1} OR title ILIKE $${p + 2} OR title ILIKE $${p + 3})`);
      params.push('%c#%', '%c-sharp%', '%csharp%', '%.net%');
      p += 4;
    } else if (tec === 'cybersecurity' || tec === 'ciberseguridad') {
      clauses.push(`(title ILIKE $${p} OR title ILIKE $${p + 1} OR title ILIKE $${p + 2} OR JSON_CONTAINS(COALESCE(skills_json, JSON_ARRAY()), $${p + 3}))`);
      params.push('%cybersecurity%', '%ciberseguridad%', '%seguridad%', JSON.stringify('cybersecurity'));
      p += 4;
    } else if (tec === 'desarrollador-fullstack' || tec === 'fullstack') {
      clauses.push(`(title ILIKE $${p} OR title ILIKE $${p + 1})`);
      params.push('%fullstack%', '%full stack%');
      p += 2;
    } else if (tec === 'devops-engineer' || tec === 'devops') {
      clauses.push(`(title ILIKE $${p} OR title ILIKE $${p + 1} OR title ILIKE $${p + 2})`);
      params.push('%devops%', '%dev ops%', '%site reliability%');
      p += 3;
    } else if (tec === 'data-analyst' || tec === 'analista-datos') {
      clauses.push(`(title ILIKE $${p} OR title ILIKE $${p + 1})`);
      params.push('%data analyst%', '%analista de datos%');
      p += 2;
    } else if (tec === 'scrum-master') {
      clauses.push(`(title ILIKE $${p} OR title ILIKE $${p + 1})`);
      params.push('%scrum master%', '%scrum%');
      p += 2;
    } else if (tec === 'product-manager') {
      clauses.push(`(title ILIKE $${p} OR title ILIKE $${p + 1})`);
      params.push('%product manager%', '%gestor de producto%');
      p += 2;
    } else if (tec === 'qa-engineer') {
      clauses.push(`(LOWER(title) REGEXP $${p} OR title ILIKE $${p + 1})`);
      params.push('(^|[^a-z0-9])(qa|tester|calidad|test engineer)([^a-z0-9]|$)', '%qa engineer%');
      p += 2;
    } else if (tec === 'ux-designer' || tec === 'ux-ui') {
      clauses.push(`(LOWER(title) REGEXP $${p} OR title ILIKE $${p + 1} OR title ILIKE $${p + 2})`);
      params.push('(^|[^a-z0-9])(ux|ui/ux)([^a-z0-9]|$)', '%diseñador%ux%', '%diseño%ux%');
      p += 3;
    } else if (tec === 'cpp') {
      clauses.push(`(title ILIKE $${p} OR title ILIKE $${p + 1})`);
      params.push('%cpp%', '%c++%');
      p += 2;
    } else if (BOUNDARY_TECH_PATTERNS[tec]) {
      const rule = BOUNDARY_TECH_PATTERNS[tec];
      let expr = `LOWER(title) REGEXP $${p}`;
      params.push(rule.regex);
      p += 1;
      if (rule.excludeLike) {
        expr = `(${expr} AND LOWER(title) NOT LIKE $${p})`;
        params.push(rule.excludeLike);
        p += 1;
      }
      if (rule.skillLabel) {
        expr = `(${expr} OR JSON_CONTAINS(COALESCE(skills_json, JSON_ARRAY()), $${p}))`;
        params.push(JSON.stringify(rule.skillLabel));
        p += 1;
      }
      clauses.push(expr);
    } else {
      clauses.push(`(title ILIKE $${p} OR JSON_CONTAINS(COALESCE(skills_json, JSON_ARRAY()), $${p + 1}))`);
      params.push(`%${tec}%`, JSON.stringify(tec.toLowerCase()));
      p += 2;
    }
  }

  if (ciudad) {
    const cityNorm = ciudad
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/-/g, ' ')
      .trim();
    if (cityNorm === 'remoto') {
      clauses.push(`(location ILIKE $${p} OR location ILIKE $${p + 1} OR location ILIKE $${p + 2} OR location ILIKE $${p + 3})`);
      params.push('%remoto%', '%remote%', '%worldwide%', '%teletrabajo%');
      p += 4;
    } else if (REGION_LOCATION_ALIASES[cityNorm]) {
      clauses.push(`LOWER(location) REGEXP $${p}`);
      params.push(REGION_LOCATION_ALIASES[cityNorm].regex);
      p += 1;
    } else {
      clauses.push(`location ILIKE $${p}`);
      params.push(`%${ciudad}%`);
      p += 1;
    }
  }

  if (modalidad === 'hibrido') {
    clauses.push(`(location ILIKE $${p} OR location ILIKE $${p + 1} OR location ILIKE $${p + 2} OR description_snippet ILIKE $${p + 3})`);
    params.push('%híbrido%', '%hibrido%', '%hybrid%', '%semipresencial%');
    p += 4;
  }

  if (experiencia && EXPERIENCE_SUFFIXES[experiencia]) {
    const expKeywords = EXPERIENCE_SUFFIXES[experiencia].keywords;
    const conds = expKeywords.map((kw) => {
      params.push(`%${kw}%`);
      const ref = `$${p}`;
      p += 1;
      return `(title ILIKE ${ref} OR description_snippet ILIKE ${ref})`;
    });
    clauses.push(`(${conds.join(' OR ')})`);
  }

  if (contrato && CONTRACT_TYPES[contrato]) {
    const contractKeywords = CONTRACT_TYPES[contrato].keywords;
    const conds = contractKeywords.map((kw) => {
      params.push(`%${kw}%`);
      const ref = `$${p}`;
      p += 1;
      return `(title ILIKE ${ref} OR description_snippet ILIKE ${ref})`;
    });
    clauses.push(`(${conds.join(' OR ')})`);
  }

  if (salaryMin !== null && salaryMin !== undefined) {
    clauses.push(`(COALESCE(salary_max, salary_min) >= $${p})`);
    params.push(salaryMin);
    p += 1;
  }
  if (salaryMax !== null && salaryMax !== undefined) {
    clauses.push(`(COALESCE(salary_min, salary_max) <= $${p})`);
    params.push(salaryMax);
    p += 1;
  }

  return { clauses, params, nextParamIndex: p };
}
