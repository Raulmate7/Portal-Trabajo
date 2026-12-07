import pool from "@/lib/db";
import JobCard from "@/components/JobCard";
import SubscribeForm from "@/components/SubscribeForm";
import AdBanner from "@/components/AdBanner";
import PushSubscribe from "@/components/PushSubscribe";
import { ReferralWidget } from "@/components/Widgets";
import Breadcrumbs from "@/components/Breadcrumbs";
import Link from "next/link";
import { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { BASE_URL , safeJsonLdString } from "@/lib/constants";
import { getJobSlug, slugify } from "@/lib/slug";
import StickyDesktopAd from "@/components/StickyDesktopAd";
import { getIndexableSectorSlugsSet } from "@/lib/seoInsights";
import { extractAnnualSalaryEur } from "@/lib/salary";
import { KNOWN_SECTOR_SLUGS, parseSectorSlug } from "@/lib/sectorParser";

const CITY_DISPLAY_NAMES: Record<string, string> = {
  madrid: 'Madrid',
  barcelona: 'Barcelona',
  valencia: 'Valencia',
  sevilla: 'Sevilla',
  bilbao: 'Bilbao',
  malaga: 'Málaga',
  zaragoza: 'Zaragoza',
  alicante: 'Alicante',
  murcia: 'Murcia',
  'a coruna': 'A Coruña',
  coruna: 'A Coruña',
  'san sebastian': 'San Sebastián',
  donostia: 'San Sebastián',
  cordoba: 'Córdoba',
  cadiz: 'Cádiz',
  almeria: 'Almería',
  jaen: 'Jaén',
  leon: 'León',
  gijon: 'Gijón',
  castellon: 'Castellón',
  palma: 'Palma',
  'las palmas': 'Las Palmas',
  granada: 'Granada',
  valladolid: 'Valladolid',
  vigo: 'Vigo',
  santander: 'Santander',
  oviedo: 'Oviedo',
  pamplona: 'Pamplona',
  remoto: 'Remoto',
};

function formatCityDisplay(rawCiudad: string): string {
  const key = rawCiudad.trim().toLowerCase();
  if (!key) return '';
  return CITY_DISPLAY_NAMES[key] || (key.charAt(0).toUpperCase() + key.slice(1));
}

export const revalidate = 900; // Cache de 15 minutos (ISR)

// Tipos
interface Job {
  id: string | number;
  title: string;
  company: string;
  location: string;
  url_source: string;
  description_snippet?: string | null;
  category?: string | null;
  created_at: string;
  salary?: string | null;
  title_es?: string | null;
}

const categoryMap: Record<string, string> = {
  'backend': 'Backend',
  'frontend': 'Frontend',
  'data': 'Data & AI',
  'cloud': 'Cloud & DevOps',
  'mobile': 'Mobile',
  'sistemas': 'Cloud & DevOps',
  'inteligencia-artificial': 'Data & AI'
};

const displayNameMap: Record<string, string> = {
  'react': 'React',
  'angular': 'Angular',
  'vue': 'Vue',
  'node': 'Node.js',
  'python': 'Python',
  'java': 'Java',
  'php': 'PHP',
  'csharp': 'C#',
  'ruby': 'Ruby',
  'go': 'Go',
  'javascript': 'JavaScript',
  'typescript': 'TypeScript',
  'aws': 'AWS',
  'docker': 'Docker',
  'kubernetes': 'Kubernetes',
  'nextjs': 'Next.js',
  'flutter': 'Flutter',
  'kotlin': 'Kotlin',
  'swift': 'Swift',
  'sql': 'SQL',
  'salesforce': 'Salesforce',
  'cybersecurity': 'Ciberseguridad',
  'ciberseguridad': 'Ciberseguridad',
  'backend': 'Backend',
  'frontend': 'Frontend',
  'data': 'Data',
  'cloud': 'Cloud',
  'mobile': 'Mobile',
  'desarrollador-fullstack': 'Desarrollador Full Stack',
  'fullstack': 'Desarrollador Full Stack',
  'devops-engineer': 'DevOps Engineer',
  'scrum-master': 'Scrum Master',
  'product-manager': 'Product Manager',
  'data-analyst': 'Data Analyst',
  'qa-engineer': 'QA Engineer',
  'ux-designer': 'UX Designer',
  'informatica-tecnologia': 'Informática y Tecnología',
  'rust': 'Rust',
  'scala': 'Scala',
  'elixir': 'Elixir',
  'terraform': 'Terraform',
  'haskell': 'Haskell',
  'erlang': 'Erlang',
  'cobol': 'COBOL',
  'graphql': 'GraphQL',
  'redis': 'Redis',
  'mongodb': 'MongoDB',
  'django': 'Django',
  'fastapi': 'FastAPI',
  'spring-boot': 'Spring Boot',
  'laravel': 'Laravel',
  'spark': 'Apache Spark',
  'kafka': 'Apache Kafka',
  'linux': 'Linux',
  'azure': 'Azure',
  'gcp': 'Google Cloud',
  'jenkins': 'Jenkins',
  'ansible': 'Ansible'
};

const displayNameMapEn: Record<string, string> = {
  'react': 'React',
  'angular': 'Angular',
  'vue': 'Vue',
  'node': 'Node.js',
  'python': 'Python',
  'java': 'Java',
  'php': 'PHP',
  'csharp': 'C#',
  'ruby': 'Ruby',
  'go': 'Go',
  'javascript': 'JavaScript',
  'typescript': 'TypeScript',
  'aws': 'AWS',
  'docker': 'Docker',
  'kubernetes': 'Kubernetes',
  'nextjs': 'Next.js',
  'flutter': 'Flutter',
  'kotlin': 'Kotlin',
  'swift': 'Swift',
  'sql': 'SQL',
  'salesforce': 'Salesforce',
  'cybersecurity': 'Cybersecurity',
  'ciberseguridad': 'Cybersecurity',
  'backend': 'Backend',
  'frontend': 'Frontend',
  'data': 'Data',
  'cloud': 'Cloud',
  'mobile': 'Mobile',
  'desarrollador-fullstack': 'Full Stack Developer',
  'fullstack': 'Full Stack Developer',
  'devops-engineer': 'DevOps Engineer',
  'scrum-master': 'Scrum Master',
  'product-manager': 'Product Manager',
  'data-analyst': 'Data Analyst',
  'qa-engineer': 'QA Engineer',
  'ux-designer': 'UX Designer',
  'informatica-tecnologia': 'IT and Technology',
  'rust': 'Rust',
  'scala': 'Scala',
  'elixir': 'Elixir',
  'terraform': 'Terraform',
  'haskell': 'Haskell',
  'erlang': 'Erlang',
  'cobol': 'COBOL',
  'graphql': 'GraphQL',
  'redis': 'Redis',
  'mongodb': 'MongoDB',
  'django': 'Django',
  'fastapi': 'FastAPI',
  'spring-boot': 'Spring Boot',
  'laravel': 'Laravel',
  'spark': 'Apache Spark',
  'kafka': 'Apache Kafka',
  'linux': 'Linux',
  'azure': 'Azure',
  'gcp': 'Google Cloud',
  'jenkins': 'Jenkins',
  'ansible': 'Ansible'
};

const adMap: Record<string, { title: string, text: string, link: string }> = {
  'backend': { 
    title: '¿Quieres ser experto en Java/Spring?', 
    text: 'Las empresas pagan +40k a los seniors. Fórmate aquí.', 
    link: 'https://trk.udemy.com/9VMAEj?ulp=https%3A%2F%2Fwww.udemy.com%2Fcourses%2Fsearch%2F%3Fq%3Djava+spring+backend'
  },
  'data': { 
    title: 'Domina el Big Data y PowerBI', 
    text: 'El perfil más demandado de 2026.', 
    link: 'https://trk.udemy.com/9VMAEj?ulp=https%3A%2F%2Fwww.udemy.com%2Fcourses%2Fsearch%2F%3Fq%3Dbig+data+powerbi'
  }
};

const TECH_DESCRIPTIONS: Record<string, { es: string; en: string }> = {
  react: {
    es: "React es la biblioteca de JavaScript más demandada para el desarrollo de interfaces de usuario modernas. El dominio de su ecosistema (incluyendo Next.js, Redux, y Tailwind CSS) es clave para acceder a proyectos punteros.",
    en: "React is the most sought-after JavaScript library for developing modern user interfaces. Mastering its ecosystem (including Next.js, Redux, and Tailwind CSS) is key to accessing cutting-edge projects."
  },
  node: {
    es: "Node.js se ha consolidado como el entorno de ejecución backend preferido para construir servicios rápidos y escalables en JavaScript, facilitando la creación de APIs REST y arquitecturas de microservicios.",
    en: "Node.js has consolidated as the preferred backend runtime for building fast and scalable services in JavaScript, facilitating the creation of REST APIs and microservice architectures."
  },
  python: {
    es: "Python es el lenguaje de referencia en Inteligencia Artificial, Ciencia de Datos y automatización de procesos. Su ecosistema de frameworks como Django, FastAPI y Pandas goza de una inmensa oferta laboral.",
    en: "Python is the language of choice for Artificial Intelligence, Data Science, and process automation. Its ecosystem of frameworks such as Django, FastAPI, and Pandas enjoys an immense job supply."
  },
  java: {
    es: "Java sigue liderando el desarrollo de software a nivel empresarial y bancario en España. Las competencias en Spring Boot, Hibernate y servicios cloud son de las más cotizadas del mercado.",
    en: "Java continues to lead software development at the enterprise and banking levels in Spain. Competences in Spring Boot, Hibernate, and cloud services are among the most valued in the market."
  },
  php: {
    es: "PHP sustenta una gran parte de la web moderna. El conocimiento avanzado de Laravel o Symfony es altamente valorado por agencias y empresas de desarrollo para construir aplicaciones robustas.",
    en: "PHP powers a massive portion of the modern web. Advanced knowledge of Laravel or Symfony is highly valued by development agencies and companies to build robust applications."
  },
  csharp: {
    es: "C# y el ecosistema de .NET son pilares en el desarrollo de software empresarial, videojuegos (Unity) y soluciones en la nube de Microsoft Azure, con alta demanda de ingenieros de software.",
    en: "C# and the .NET ecosystem are pillars in corporate software development, video games (Unity), and Microsoft Azure cloud solutions, with high demand for software engineers."
  },
  devops: {
    es: "La cultura DevOps y la gestión de la nube son esenciales en el desarrollo moderno. El dominio de AWS, Docker, Kubernetes y CI/CD es la base de las posiciones mejor remuneradas del sector tech.",
    en: "DevOps culture and cloud management are essential in modern development. Mastering AWS, Docker, Kubernetes, and CI/CD forms the basis of the highest-paying positions in the tech sector."
  },
  'devops-engineer': {
    es: "Los ingenieros de DevOps optimizan el flujo de entrega de software mediante automatización de infraestructura, Kubernetes, Docker, Terraform e integración continua.",
    en: "DevOps engineers optimize the software delivery workflow through infrastructure automation, Kubernetes, Docker, Terraform, and continuous integration."
  },
  cybersecurity: {
    es: "La seguridad digital es una prioridad crítica para toda organización. Los especialistas en ciberseguridad, pentesting, análisis forense y cumplimiento de seguridad disfrutan de pleno empleo.",
    en: "Digital security is a critical priority for every organization. Specialists in cybersecurity, pentesting, forensics, and compliance enjoy full employment."
  },
  ciberseguridad: {
    es: "La seguridad digital es una prioridad crítica para toda organización. Los especialistas en ciberseguridad, pentesting, análisis forense y cumplimiento de seguridad disfrutan de pleno empleo.",
    en: "Digital security is a critical priority for every organization. Specialists in cybersecurity, pentesting, forensics, and compliance enjoy full employment."
  },
  data: {
    es: "El análisis de datos y la inteligencia de negocio guían las decisiones empresariales actuales. Perfiles hábiles en SQL, Python, Tableau y PowerBI son buscados diariamente por reclutadores.",
    en: "Data analytics and business intelligence guide current corporate decisions. Profiles skilled in SQL, Python, Tableau, and PowerBI are sought daily by recruiters."
  },
  'data-analyst': {
    es: "El analista de datos extrae conocimiento valioso a partir de conjuntos de información complejos usando herramientas como Python, SQL y visualizadores de BI.",
    en: "The data analyst extracts valuable knowledge from complex datasets using tools like Python, SQL, and BI visualization software."
  },
  frontend: {
    es: "Los desarrolladores frontend crean la interfaz visible y la experiencia de usuario del software. El conocimiento de HTML, CSS, JavaScript y frameworks como React, Angular o Vue es imprescindible.",
    en: "Frontend developers create the visible interface and user experience of software. Knowledge of HTML, CSS, JavaScript, and frameworks like React, Angular, or Vue is essential."
  },
  backend: {
    es: "El desarrollador backend diseña la lógica interna, bases de datos y seguridad que sostienen las aplicaciones web, requiriendo dominio de lenguajes como Java, Python, Node.js o PHP.",
    en: "The backend developer designs the internal logic, databases, and security that sustain web applications, requiring mastery of languages like Java, Python, Node.js, or PHP."
  },
  fullstack: {
    es: "Los programadores full stack dominan tanto el frontend como el backend, proporcionando una visión versátil y ágil muy apreciada en startups y equipos ágiles.",
    en: "Full stack programmers master both the frontend and the backend, providing a versatile and agile vision highly appreciated in startups and agile teams."
  },
  'desarrollador-fullstack': {
    es: "Los programadores full stack dominan tanto el frontend como el backend, proporcionando una visión versátil y ágil muy apreciada en startups y equipos ágiles.",
    en: "Full stack programmers master both the frontend and the backend, providing a versatile and agile vision highly appreciated in startups and agile teams."
  }
};

type Params = Promise<{ sector: string }>;

const EXPERIENCE_SUFFIXES: Record<string, { keywords: string[]; label: string; labelEn: string }> = {
  'junior': {
    keywords: ['junior', 'jr', 'junior developer', 'trainee', 'becario', 'prácticas', 'entry level', 'sin experiencia'],
    label: 'Junior',
    labelEn: 'Junior'
  },
  'mid': {
    keywords: ['mid', 'mid-level', 'middle', 'semi-senior', 'semisenior', 'pleno', '2 años', '3 años'],
    label: 'Mid / Semi-Senior',
    labelEn: 'Mid-Level'
  },
  'senior': {
    keywords: ['senior', 'sr', 'lead', 'principal', 'tech lead', 'staff'],
    label: 'Senior',
    labelEn: 'Senior'
  },
  'sin-experiencia': {
    keywords: ['sin experiencia', 'entry level', 'trainee', 'becario', 'prácticas', 'junior'],
    label: 'Sin Experiencia',
    labelEn: 'No Experience Required'
  },
};

const CONTRACT_TYPES: Record<string, { keywords: string[]; label: string; labelEn: string }> = {
  'contrato-indefinido': {
    keywords: ['indefinido', 'contrato indefinido', 'puesto estable', 'permanente', 'permanent'],
    label: 'Contrato Indefinido',
    labelEn: 'Permanent Contract'
  },
  'contrato-temporal': {
    keywords: ['temporal', 'contrato temporal', 'obra y servicio', 'temporary'],
    label: 'Contrato Temporal',
    labelEn: 'Temporary Contract'
  },
  'contrato-practicas': {
    keywords: ['practicas', 'beca', 'becario', 'trainee', 'internship', 'en prácticas'],
    label: 'Contrato de Prácticas',
    labelEn: 'Internship'
  },
  'freelance': {
    keywords: ['freelance', 'autonomo', 'autónomo', 'contractor'],
    label: 'Freelance / Autónomo',
    labelEn: 'Freelance / Contractor'
  }
};

function parseSector(sectorSlug: string) {
  let tec = sectorSlug;
  let ciudad = '';
  let experiencia = '';
  let modalidad = '';
  let contrato = '';
  let salaryMin: number | null = null;
  let salaryMax: number | null = null;

  // Buscar coincidencia de salario y limpiarlo de tec (BUG-010: k literal obligatoria para multiplicar por 1000)
  const salaryMatch1 = tec.match(/salario-mas-de-(\d+)k\b/i);
  const salaryMatch2 = tec.match(/salario-mas-de-(\d+)/i);
  const salaryMatch3 = tec.match(/salario-(\d+)k-(\d+)k\b/i);
  const salaryMatch4 = tec.match(/salario-(\d+)-(\d+)/i);

  if (salaryMatch1) {
    salaryMin = parseInt(salaryMatch1[1]) * 1000;
    tec = tec.replace(salaryMatch1[0], '').replace(/--+/g, '-').replace(/^-|-$/g, '');
  } else if (salaryMatch2) {
    let val = parseInt(salaryMatch2[1]);
    if (val < 1000) val = val * 1000;
    salaryMin = val;
    tec = tec.replace(salaryMatch2[0], '').replace(/--+/g, '-').replace(/^-|-$/g, '');
  } else if (salaryMatch3) {
    salaryMin = parseInt(salaryMatch3[1]) * 1000;
    salaryMax = parseInt(salaryMatch3[2]) * 1000;
    tec = tec.replace(salaryMatch3[0], '').replace(/--+/g, '-').replace(/^-|-$/g, '');
  } else if (salaryMatch4) {
    salaryMin = parseInt(salaryMatch4[1]);
    salaryMax = parseInt(salaryMatch4[2]);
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

  const dbCategory = categoryMap[tec];
  return { tec, ciudad, experiencia, modalidad, contrato, dbCategory, salaryMin, salaryMax };
}

const getJobsCount = cache(async (
  tec: string, 
  ciudad: string, 
  dbCategory: string | undefined, 
  experiencia: string = '', 
  modalidad: string = '',
  contrato: string = '',
  salaryMin?: number | null,
  salaryMax?: number | null
): Promise<number> => {
  let client;
  try {
    client = await pool.connect();
    let sql = "SELECT COUNT(*) as count FROM jobs WHERE is_active = TRUE";
    const paramsQuery: any[] = [];
    let paramIndex = 1;

    if (dbCategory) {
      sql += ` AND category = $${paramIndex}`;
      paramsQuery.push(dbCategory);
      paramIndex++;
    } else if (tec !== 'informatica-tecnologia') {
      if (tec === 'nextjs') {
        sql += ` AND (title ILIKE $${paramIndex} OR title ILIKE $${paramIndex + 1} OR title ILIKE $${paramIndex + 2})`;
        paramsQuery.push('%nextjs%', '%next.js%', '%next-js%');
        paramIndex += 3;
      } else if (tec === 'csharp') {
        sql += ` AND (title ILIKE $${paramIndex} OR title ILIKE $${paramIndex + 1} OR title ILIKE $${paramIndex + 2})`;
        paramsQuery.push('%c#%', '%c-sharp%', '%csharp%');
        paramIndex += 3;
      } else if (tec === 'cybersecurity' || tec === 'ciberseguridad') {
        sql += ` AND (title ILIKE $${paramIndex} OR title ILIKE $${paramIndex + 1} OR title ILIKE $${paramIndex + 2})`;
        paramsQuery.push('%cybersecurity%', '%ciberseguridad%', '%seguridad%');
        paramIndex += 3;
      } else if (tec === 'desarrollador-fullstack' || tec === 'fullstack') {
        sql += ` AND (title ILIKE $${paramIndex} OR title ILIKE $${paramIndex + 1})`;
        paramsQuery.push('%fullstack%', '%full stack%');
        paramIndex += 2;
      } else if (tec === 'devops-engineer' || tec === 'devops') {
        sql += ` AND (title ILIKE $${paramIndex} OR title ILIKE $${paramIndex + 1} OR title ILIKE $${paramIndex + 2})`;
        paramsQuery.push('%devops%', '%dev ops%', '%site reliability%');
        paramIndex += 3;
      } else if (tec === 'data-analyst' || tec === 'analista-datos') {
        sql += ` AND (title ILIKE $${paramIndex} OR title ILIKE $${paramIndex + 1})`;
        paramsQuery.push('%data analyst%', '%analista de datos%');
        paramIndex += 2;
      } else if (tec === 'scrum-master') {
        sql += ` AND (title ILIKE $${paramIndex} OR title ILIKE $${paramIndex + 1})`;
        paramsQuery.push('%scrum master%', '%scrum%');
        paramIndex += 2;
      } else if (tec === 'product-manager') {
        sql += ` AND (title ILIKE $${paramIndex} OR title ILIKE $${paramIndex + 1})`;
        paramsQuery.push('%product manager%', '%gestor de producto%');
        paramIndex += 2;
      } else if (tec === 'qa-engineer') {
        sql += ` AND (title ILIKE $${paramIndex} OR title ILIKE $${paramIndex + 1} OR title ILIKE $${paramIndex + 2} OR title ILIKE $${paramIndex + 3})`;
        paramsQuery.push('%qa%', '%tester%', '%calidad%', '%test engineer%');
        paramIndex += 4;
      } else if (tec === 'ux-designer') {
        sql += ` AND (title ILIKE $${paramIndex} OR title ILIKE $${paramIndex + 1} OR title ILIKE $${paramIndex + 2})`;
        paramsQuery.push('%ux%', '%diseñador%ux%', '%diseño%ux%');
        paramIndex += 3;
      } else if (tec === 'cpp') {
        sql += ` AND (title ILIKE $${paramIndex} OR title ILIKE $${paramIndex + 1})`;
        paramsQuery.push('%cpp%', '%c++%');
        paramIndex += 2;
      } else {
        sql += ` AND title ILIKE $${paramIndex}`;
        paramsQuery.push(`%${tec}%`);
        paramIndex++;
      }
    }

    if (ciudad) {
      if (ciudad.toLowerCase() === 'remoto') {
        sql += ` AND (location ILIKE $${paramIndex} OR location ILIKE $${paramIndex + 1} OR location ILIKE $${paramIndex + 2} OR location ILIKE $${paramIndex + 3})`;
        paramsQuery.push('%remoto%', '%remote%', '%worldwide%', '%teletrabajo%');
        paramIndex += 4;
      } else {
        sql += ` AND location ILIKE $${paramIndex}`;
        paramsQuery.push(`%${ciudad}%`);
        paramIndex++;
      }
    }

    if (modalidad === 'hibrido') {
      sql += ` AND (location ILIKE $${paramIndex} OR location ILIKE $${paramIndex + 1} OR location ILIKE $${paramIndex + 2} OR description_snippet ILIKE $${paramIndex + 3})`;
      paramsQuery.push('%híbrido%', '%hibrido%', '%hybrid%', '%semipresencial%');
      paramIndex += 4;
    }

    if (experiencia && EXPERIENCE_SUFFIXES[experiencia]) {
      const expKeywords = EXPERIENCE_SUFFIXES[experiencia].keywords;
      const expConditions = expKeywords.map(() => {
        const cond = `(title ILIKE $${paramIndex} OR description_snippet ILIKE $${paramIndex})`;
        paramIndex++;
        return cond;
      }).join(' OR ');
      sql += ` AND (${expConditions})`;
      paramsQuery.push(...expKeywords.map(k => `%${k}%`));
    }

    if (contrato && CONTRACT_TYPES[contrato]) {
      const contractKeywords = CONTRACT_TYPES[contrato].keywords;
      const contractConditions = contractKeywords.map(() => {
        const cond = `(title ILIKE $${paramIndex} OR description_snippet ILIKE $${paramIndex})`;
        paramIndex++;
        return cond;
      }).join(' OR ');
      sql += ` AND (${contractConditions})`;
      paramsQuery.push(...contractKeywords.map(k => `%${k}%`));
    }

    if (salaryMin) {
      sql += ` AND (salary_min >= $${paramIndex} OR salary_max >= $${paramIndex})`;
      paramsQuery.push(salaryMin);
      paramIndex++;
    }
    if (salaryMax) {
      sql += ` AND (salary_min <= $${paramIndex} OR salary_max <= $${paramIndex})`;
      paramsQuery.push(salaryMax);
      paramIndex++;
    }

    const result = await client.query(sql, paramsQuery);
    return parseInt(result.rows[0].count || '0', 10);
  } catch (error) {
    console.error("Error cargando conteo de BD:", error);
    return 0;
  } finally {
    client?.release();
  }
});

export async function generateMetadata({ params, searchParams }: { params: Params, searchParams: Promise<{ [key: string]: string | string[] | undefined }> }): Promise<Metadata> {
  const { sector } = await params;
  const sectorSlug = sector.toLowerCase();
  const resolvedSearchParams = await searchParams;
  const page = typeof resolvedSearchParams.page === 'string' ? parseInt(resolvedSearchParams.page, 10) : 1;
  const validPage = isNaN(page) || page < 1 ? 1 : page;
  const isPaged = !isNaN(page) && page > 1;
  const lang = resolvedSearchParams.lang === 'en' ? 'en' : 'es';
  const isEnglish = lang === 'en';
  
  const { tec, ciudad, experiencia, modalidad, contrato, dbCategory, salaryMin, salaryMax } = parseSectorSlug(sectorSlug);
  const cleanCityKey = ciudad ? ciudad.trim().toLowerCase() : '';
  const isKnownCity =
    !cleanCityKey ||
    Boolean(CITY_DISPLAY_NAMES[cleanCityKey]) ||
    ['espana', 'españa', 'remote', 'europe', 'europa'].includes(cleanCityKey);
  if ((!dbCategory && tec !== 'informatica-tecnologia' && !KNOWN_SECTOR_SLUGS.has(tec)) || !isKnownCity) {
    return {
      title: isEnglish ? 'Category not found' : 'Sector no encontrado',
      robots: { index: false, follow: false },
    };
  }
  
  const [jobs, totalCount] = await Promise.all([
    getJobs(tec, ciudad, dbCategory, experiencia, modalidad, contrato, validPage, salaryMin, salaryMax),
    getJobsCount(tec, ciudad, dbCategory, experiencia, modalidad, contrato, salaryMin, salaryMax)
  ]);
  
  const isThinPage = totalCount < 5;
  const jobCount = jobs.length;

  const displayNameMapUsed = isEnglish ? displayNameMapEn : displayNameMap;
  const categoriaBonita = displayNameMapUsed[tec] || dbCategory || tec.replace(/-/g, ' ');
  
  const expLabelObj = EXPERIENCE_SUFFIXES[experiencia];
  const expLabel = experiencia ? ` ${isEnglish ? expLabelObj?.labelEn : expLabelObj?.label}` : '';
  const modLabel = modalidad === 'hibrido' ? ' híbrido' : '';
  const modLabelEn = modalidad === 'hibrido' ? ' Hybrid' : '';
  const contractLabelObj = CONTRACT_TYPES[contrato];
  const contractLabel = contrato ? ` ${isEnglish ? contractLabelObj?.labelEn : contractLabelObj?.label}` : '';
  const now = new Date();

  let salaryLabel = '';
  if (salaryMin && salaryMax) {
    salaryLabel = isEnglish ? ` with salary ${salaryMin / 1000}k-${salaryMax / 1000}k` : ` con salario de ${salaryMin.toLocaleString('es-ES')}€ a ${salaryMax.toLocaleString('es-ES')}€`;
  } else if (salaryMin) {
    salaryLabel = isEnglish ? ` with salary over ${salaryMin / 1000}k` : ` con salario de más de ${salaryMin.toLocaleString('es-ES')}€`;
  }
  
  let tituloBase = "";
  let descBase = "";

  const mes = now.toLocaleDateString(isEnglish ? 'en-US' : 'es-ES', { month: 'long' });
  const anio = now.getFullYear();
  const mesCapitalizado = mes.charAt(0).toUpperCase() + mes.slice(1);

  const stats = calculateStats(jobs);

  if (isEnglish) {
    const totalText = totalCount > 0 ? `${totalCount} ` : '';
    tituloBase = `${totalText}${categoriaBonita}${modLabelEn}${expLabel}${contractLabel}${salaryLabel} Jobs in Spain [${mesCapitalizado} ${anio}]`;
    descBase = `Apply to ${totalCount > 0 ? `${totalCount} ` : ''}active ${categoriaBonita}${modLabelEn}${expLabel ? ` (${expLabel.trim()})` : ''}${contractLabel ? ` (${contractLabel.trim()})` : ''}${salaryLabel} vacancies. Updated today.`;
    if (ciudad) {
      const ciudadBonita = ciudad.charAt(0).toUpperCase() + ciudad.slice(1);
      tituloBase = `${totalText}${categoriaBonita}${modLabelEn}${expLabel}${contractLabel}${salaryLabel} Jobs in ${ciudadBonita} [${mesCapitalizado} ${anio}]`;
      descBase += ` in ${ciudadBonita}.`;
    }
    if (stats.averageSalary) {
      descBase += ` Estimated average salary: ${stats.averageSalary.toLocaleString('es-ES')}€/year.`;
    }
  } else {
    const totalText = totalCount > 0 ? `${totalCount} ` : '';
    tituloBase = `${totalText}Ofertas de Trabajo${modLabel}${expLabel}${contractLabel} de ${categoriaBonita}${salaryLabel}`;
    descBase = `Encuentra ${totalCount > 0 ? `${totalCount} ` : ''}ofertas de trabajo${modLabel}${expLabel ? ` para ${expLabel.trim()}` : ''}${contractLabel ? ` con ${contractLabel.trim()}` : ''} de ${categoriaBonita}${salaryLabel} actualizadas hoy.`;
    if (ciudad) {
      const ciudadBonita = ciudad.charAt(0).toUpperCase() + ciudad.slice(1);
      tituloBase += ` en ${ciudadBonita}`;
      descBase += ` en ${ciudadBonita}.`;
    }
    if (stats.averageSalary) {
      descBase += ` Salario medio estimado: ${stats.averageSalary.toLocaleString('es-ES')}€/año.`;
    }
    tituloBase += ` [${mesCapitalizado} ${anio}]`;
  }

  let tituloSeo = tituloBase;
  if (isPaged) {
    tituloSeo += isEnglish ? ` - Page ${validPage}` : ` - Página ${validPage}`;
  }
  
  const rssParams = new URLSearchParams();
  if (dbCategory) {
    rssParams.set('category', dbCategory);
  } else if (tec && tec !== 'informatica-tecnologia') {
    rssParams.set('q', tec);
  }
  if (ciudad) {
    rssParams.set('location', ciudad);
  }
  const rssQueryString = rssParams.toString();
  const rssUrl = rssQueryString 
    ? `${BASE_URL}/feed.xml?${rssQueryString}`
    : `${BASE_URL}/feed.xml`;

  const metaRobots = isPaged 
    ? { index: false, follow: true } 
    : { index: !isThinPage, follow: true };

  const canonicalUrl = isEnglish 
    ? `${BASE_URL}/en/trabajos/${sectorSlug}` 
    : `${BASE_URL}/trabajos/${sectorSlug}`;
  const effectiveCanonical = isPaged ? `${canonicalUrl}?page=${validPage}` : canonicalUrl;

  return {
    title: isEnglish ? { absolute: `${tituloSeo} | IT Job Portal` } : tituloSeo,
    description: isEnglish
      ? `${descBase} ${isPaged ? ` (Page ${validPage})` : ''}`
      : `${descBase} ${isPaged ? ` (Página ${validPage})` : ''}`,
    alternates: {
      canonical: effectiveCanonical,
      ...(!isPaged && !isThinPage ? {
        languages: {
          'es-ES': `${BASE_URL}/trabajos/${sectorSlug}`,
          'en': `${BASE_URL}/en/trabajos/${sectorSlug}`,
          'x-default': `${BASE_URL}/trabajos/${sectorSlug}`,
        },
      } : {}),
      types: {
        'application/rss+xml': rssUrl,
      },
    },
    openGraph: {
      title: isEnglish ? `${tituloBase} — ${totalCount} Vacancies` : `${tituloBase} — ${totalCount > 0 ? `${totalCount} Vacantes Disponibles` : 'Vacantes Urgentes'}${isPaged ? ` (Página ${page})` : ''}`,
      description: isEnglish ? `Updated list of ${descBase.toLowerCase()}.` : `Listado actualizado de ${descBase.toLowerCase()}.`,
      url: canonicalUrl,
      images: [
        {
          url: `${BASE_URL}/trabajos/${sectorSlug}/opengraph-image`,
          width: 1200,
          height: 630,
          alt: `${tituloBase}`,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: isEnglish ? `${tituloBase} — ${totalCount} Vacancies` : `${tituloBase} — ${totalCount > 0 ? `${totalCount} Vacantes Disponibles` : 'Vacantes Urgentes'}${isPaged ? ` (Página ${page})` : ''}`,
      description: isEnglish ? `List of ${descBase.toLowerCase()}.` : `Listado de ${descBase.toLowerCase()}.`,
      images: [`${BASE_URL}/trabajos/${sectorSlug}/opengraph-image`],
    },
    robots: metaRobots
  };
}

const getJobs = cache(async (
  tec: string, 
  ciudad: string, 
  dbCategory: string | undefined, 
  experiencia: string = '', 
  modalidad: string = '', 
  contrato: string = '',
  page: number = 1,
  salaryMin?: number | null,
  salaryMax?: number | null
) => {
  const limit = 20;
  const offset = (page - 1) * limit;
  let client;
  try {
    client = await pool.connect();
    let sql = "SELECT id, title, title_es, company, location, salary, salary_min, salary_max, salary_currency, created_at, url_source, description_snippet, category, is_featured FROM jobs WHERE is_active = TRUE";
    const paramsQuery: any[] = [];
    let paramIndex = 1;

    if (dbCategory) {
      sql += ` AND category = $${paramIndex}`;
      paramsQuery.push(dbCategory);
      paramIndex++;
    } else if (tec !== 'informatica-tecnologia') {
      if (tec === 'nextjs') {
        sql += ` AND (title ILIKE $${paramIndex} OR title ILIKE $${paramIndex + 1} OR title ILIKE $${paramIndex + 2})`;
        paramsQuery.push('%nextjs%', '%next.js%', '%next-js%');
        paramIndex += 3;
      } else if (tec === 'csharp') {
        sql += ` AND (title ILIKE $${paramIndex} OR title ILIKE $${paramIndex + 1} OR title ILIKE $${paramIndex + 2})`;
        paramsQuery.push('%c#%', '%c-sharp%', '%csharp%');
        paramIndex += 3;
      } else if (tec === 'cybersecurity' || tec === 'ciberseguridad') {
        sql += ` AND (title ILIKE $${paramIndex} OR title ILIKE $${paramIndex + 1} OR title ILIKE $${paramIndex + 2})`;
        paramsQuery.push('%cybersecurity%', '%ciberseguridad%', '%seguridad%');
        paramIndex += 3;
      } else if (tec === 'desarrollador-fullstack' || tec === 'fullstack') {
        sql += ` AND (title ILIKE $${paramIndex} OR title ILIKE $${paramIndex + 1})`;
        paramsQuery.push('%fullstack%', '%full stack%');
        paramIndex += 2;
      } else if (tec === 'devops-engineer' || tec === 'devops') {
        sql += ` AND (title ILIKE $${paramIndex} OR title ILIKE $${paramIndex + 1} OR title ILIKE $${paramIndex + 2})`;
        paramsQuery.push('%devops%', '%dev ops%', '%site reliability%');
        paramIndex += 3;
      } else if (tec === 'data-analyst' || tec === 'analista-datos') {
        sql += ` AND (title ILIKE $${paramIndex} OR title ILIKE $${paramIndex + 1})`;
        paramsQuery.push('%data analyst%', '%analista de datos%');
        paramIndex += 2;
      } else if (tec === 'scrum-master') {
        sql += ` AND (title ILIKE $${paramIndex} OR title ILIKE $${paramIndex + 1})`;
        paramsQuery.push('%scrum master%', '%scrum%');
        paramIndex += 2;
      } else if (tec === 'product-manager') {
        sql += ` AND (title ILIKE $${paramIndex} OR title ILIKE $${paramIndex + 1})`;
        paramsQuery.push('%product manager%', '%gestor de producto%');
        paramIndex += 2;
      } else if (tec === 'qa-engineer') {
        sql += ` AND (title ILIKE $${paramIndex} OR title ILIKE $${paramIndex + 1} OR title ILIKE $${paramIndex + 2} OR title ILIKE $${paramIndex + 3})`;
        paramsQuery.push('%qa%', '%tester%', '%calidad%', '%test engineer%');
        paramIndex += 4;
      } else if (tec === 'ux-designer') {
        sql += ` AND (title ILIKE $${paramIndex} OR title ILIKE $${paramIndex + 1} OR title ILIKE $${paramIndex + 2})`;
        paramsQuery.push('%ux%', '%diseñador%ux%', '%diseño%ux%');
        paramIndex += 3;
      } else if (tec === 'cpp') {
        sql += ` AND (title ILIKE $${paramIndex} OR title ILIKE $${paramIndex + 1})`;
        paramsQuery.push('%cpp%', '%c++%');
        paramIndex += 2;
      } else {
        sql += ` AND title ILIKE $${paramIndex}`;
        paramsQuery.push(`%${tec}%`);
        paramIndex++;
      }
    }

    if (ciudad) {
      if (ciudad.toLowerCase() === 'remoto') {
        sql += ` AND (location ILIKE $${paramIndex} OR location ILIKE $${paramIndex + 1} OR location ILIKE $${paramIndex + 2} OR location ILIKE $${paramIndex + 3})`;
        paramsQuery.push('%remoto%', '%remote%', '%worldwide%', '%teletrabajo%');
        paramIndex += 4;
      } else {
        sql += ` AND location ILIKE $${paramIndex}`;
        paramsQuery.push(`%${ciudad}%`);
        paramIndex++;
      }
    }

    if (modalidad === 'hibrido') {
      sql += ` AND (location ILIKE $${paramIndex} OR location ILIKE $${paramIndex + 1} OR location ILIKE $${paramIndex + 2} OR description_snippet ILIKE $${paramIndex + 3})`;
      paramsQuery.push('%híbrido%', '%hibrido%', '%hybrid%', '%semipresencial%');
      paramIndex += 4;
    }

    if (experiencia && EXPERIENCE_SUFFIXES[experiencia]) {
      const expKeywords = EXPERIENCE_SUFFIXES[experiencia].keywords;
      const expConditions = expKeywords.map(() => {
        const cond = `(title ILIKE $${paramIndex} OR description_snippet ILIKE $${paramIndex})`;
        paramIndex++;
        return cond;
      }).join(' OR ');
      sql += ` AND (${expConditions})`;
      paramsQuery.push(...expKeywords.map(k => `%${k}%`));
    }

    if (contrato && CONTRACT_TYPES[contrato]) {
      const contractKeywords = CONTRACT_TYPES[contrato].keywords;
      const contractConditions = contractKeywords.map(() => {
        const cond = `(title ILIKE $${paramIndex} OR description_snippet ILIKE $${paramIndex})`;
        paramIndex++;
        return cond;
      }).join(' OR ');
      sql += ` AND (${contractConditions})`;
      paramsQuery.push(...contractKeywords.map(k => `%${k}%`));
    }

    if (salaryMin) {
      sql += ` AND (salary_min >= $${paramIndex} OR salary_max >= $${paramIndex})`;
      paramsQuery.push(salaryMin);
      paramIndex++;
    }
    if (salaryMax) {
      sql += ` AND (salary_min <= $${paramIndex} OR salary_max <= $${paramIndex})`;
      paramsQuery.push(salaryMax);
      paramIndex++;
    }

    sql += ` ORDER BY created_at DESC LIMIT $${paramIndex} OFFSET $${paramIndex + 1}`;
    paramsQuery.push(limit, offset);

    const result = await client.query(sql, paramsQuery);
    return result.rows;
  } catch (error) {
    console.error("Error cargando ofertas de BD:", error);
    return [];
  } finally {
    client?.release();
  }
});

async function getFallbackJobs(tec: string, ciudad: string, dbCategory: string | undefined, page: number = 1) {
  if (ciudad && ciudad !== 'remoto') {
    const remoteJobs = await getJobs(tec, 'remoto', dbCategory, '', '', '', page);
    if (remoteJobs.length > 0) {
      return { jobs: remoteJobs, type: 'remote' };
    }
  }

  if (ciudad) {
    const nationalJobs = await getJobs(tec, '', dbCategory, '', '', '', page);
    if (nationalJobs.length > 0) {
      return { jobs: nationalJobs, type: 'national' };
    }
  }

  if (tec !== 'informatica-tecnologia') {
    const generalJobs = await getJobs('informatica-tecnologia', '', undefined, '', '', '', page);
    if (generalJobs.length > 0) {
      return { jobs: generalJobs, type: 'general' };
    }
  }

  return { jobs: [], type: 'none' };
}

function calculateStats(jobs: any[]) {
  const salaries: number[] = [];
  let sumSalary = 0;

  for (const job of jobs) {
    const eur = extractAnnualSalaryEur(job, { minEur: 12000, maxEur: 180000 });
    if (eur !== null) {
      salaries.push(eur);
      sumSalary += eur;
    }
  }

  salaries.sort((a, b) => a - b);
  const count = salaries.length;
  const averageSalary = count > 0 ? Math.round(sumSalary / count) : null;
  const medianSalary =
    count > 0
      ? count % 2 === 1
        ? salaries[Math.floor(count / 2)]
        : Math.round((salaries[count / 2 - 1] + salaries[count / 2]) / 2)
      : null;

  return {
    averageSalary,
    medianSalary,
    totalCount: jobs.length,
  };
}

function getEditorialIntro(categoria: string, ciudad: string, totalCount: number, averageSalary: number | null, isEnglish: boolean, experiencia: string = '') {
  const ciudadLabel = ciudad ? (ciudad.toLowerCase() === 'remoto' ? (isEnglish ? 'remotely (100% remote work)' : 'en modalidad 100% remota (teletrabajo)') : (isEnglish ? `in ${ciudad.charAt(0).toUpperCase() + ciudad.slice(1)} and surrounding areas` : `en la zona de ${ciudad.charAt(0).toUpperCase() + ciudad.slice(1)} y alrededores`)) : (isEnglish ? 'in Spain' : 'en España');
  
  if (isEnglish) {
    const p2Text = (
      <strong className="text-[var(--text-primary)] font-medium">{categoria}</strong>
    );
    let p2Full = null;
    let p3Full = null;

    if (experiencia === 'junior' || experiencia === 'sin-experiencia') {
      p2Full = (
        <p key="p2" className="text-[var(--text-secondary)] leading-relaxed text-[14px] md:text-[15px] mb-4">
          For Junior and entry-level professionals without prior experience in <strong className="text-[var(--text-primary)] font-medium">{categoria}</strong>, the job market offers various entry-level opportunities focused on practical training and adopting development methodologies. Employers prioritize a proactive attitude, fast learning capabilities, and teamwork. Having a solid portfolio of personal projects on GitHub or completing specialized certifications can be the key differentiator to stand out.
        </p>
      );
      p3Full = (
        <p key="p3" className="text-[var(--text-secondary)] leading-relaxed text-[14px] md:text-[15px] m-0">
          Additionally, we recommend exploring certified training programs (available below and in the sidebar) to speed up your job search. With dedication, your first step into the <strong className="text-[var(--text-primary)] font-medium">{categoria}</strong> ecosystem is within reach.
        </p>
      );
    } else if (experiencia === 'senior') {
      p2Full = (
        <p key="p2" className="text-[var(--text-secondary)] leading-relaxed text-[14px] md:text-[15px] mb-4">
          For Senior professionals in <strong className="text-[var(--text-primary)] font-medium">{categoria}</strong>, demand is exceptionally high, and companies compete intensely to attract top talent. At this level, beyond writing code, organizations value expertise in System Design, clean and scalable software architecture, and team leadership. Salary packages reflect this high value, commanding the top ranges in the tech industry.
        </p>
      );
      p3Full = (
        <p key="p3" className="text-[var(--text-secondary)] leading-relaxed text-[14px] md:text-[15px] m-0">
          To maximize your career potential, we encourage you to review our detailed salary reports and focus your interview preparation on advanced architecture and system design patterns.
        </p>
      );
    } else {
      p2Full = (
        <p key="p2" className="text-[var(--text-secondary)] leading-relaxed text-[14px] md:text-[15px] mb-4">
          <strong className="text-[var(--text-primary)] font-medium">{categoria}</strong> has become a cornerstone of modern software development, corporate IT systems, and digital product creation. Companies ranging from high-growth startups to Fortune 500 corporations and software factories are constantly seeking talented developers, engineers, and analysts to build, maintain, and scale applications in this ecosystem.{' '}
          {averageSalary ? (
            <>
              Regarding compensation, the average annual salary for a <strong className="text-[var(--text-primary)] font-medium">{categoria}</strong> professional {ciudadLabel} is estimated at <strong className="text-[var(--text-primary)] font-medium">{averageSalary.toLocaleString('es-ES')}€ gross</strong>. This figure is dynamically updated based on the listings published on our portal that transparently declare their budget, providing you with a reliable market reference.
            </>
          ) : (
            <>
              Salary packages for this role are highly competitive. Although they depend heavily on seniority levels (Junior, Mid, Senior) and company funding, mastering <strong className="text-[var(--text-primary)] font-medium">{categoria}</strong> remains a high-value skill that commands excellent compensation rates in the modern job market.
            </>
          )}
        </p>
      );
      p3Full = (
        <p key="p3" className="text-[var(--text-secondary)] leading-relaxed text-[14px] md:text-[15px] m-0">
          Whether you prefer the freedom of working from home, a hybrid schedule, or an on-site position, our platform curates and updates listings every 6 hours from dozens of reliable industry sources. We encourage you to browse the job cards below, analyze active salaries, and submit your application to boost your technical career.
        </p>
      );
    }

    return [
      <p key="p1" className="text-[var(--text-secondary)] leading-relaxed text-[14px] md:text-[15px] mb-4">
        Looking for active job openings specialized in <strong className="text-[var(--text-primary)] font-medium">{categoria}</strong> {ciudadLabel}? You have arrived at the ideal destination. Currently, Portal Trabajo aggregates and indexes <strong className="text-[var(--text-primary)] font-medium">{totalCount} active job vacancies</strong> for this specific tech profile, ensuring you can access the latest hiring opportunities and avoid expired listings.
      </p>,
      p2Full,
      p3Full
    ];
  }

  // Español
  let p2Full = null;
  let p3Full = null;

  if (experiencia === 'junior' || experiencia === 'sin-experiencia') {
    p2Full = (
      <p key="p2" className="text-[var(--text-secondary)] leading-relaxed text-[14px] md:text-[15px] mb-4">
        Para los perfiles Junior y profesionales sin experiencia previa en <strong className="text-[var(--text-primary)] font-medium">{categoria}</strong>, el mercado laboral {ciudadLabel} ofrece múltiples oportunidades de entrada enfocadas en la formación práctica y asimilación de buenas prácticas. Las empresas valoran de forma prioritaria la actitud proactiva, la capacidad de aprendizaje rápido y el trabajo en equipo. Tener un portfolio de proyectos personales en GitHub o haber completado cursos especializados puede ser el factor determinante para destacar frente a otros candidatos.
      </p>
    );
    p3Full = (
      <p key="p3" className="text-[var(--text-secondary)] leading-relaxed text-[14px] md:text-[15px] m-0">
        Adicionalmente, te recomendamos explorar cursos certificados (disponibles abajo y en la barra lateral) para acelerar tu preparación. Con paciencia y dedicación, tu primera oportunidad en el ecosistema de <strong className="text-[var(--text-primary)] font-medium">{categoria}</strong> está a un paso.
      </p>
    );
  } else if (experiencia === 'senior') {
    p2Full = (
      <p key="p2" className="text-[var(--text-secondary)] leading-relaxed text-[14px] md:text-[15px] mb-4">
        Para los perfiles Senior en <strong className="text-[var(--text-primary)] font-medium">{categoria}</strong>, la demanda es extremadamente alta y las empresas compiten activamente por captar el mejor talento. En este nivel, además de la destreza técnica de codificación, se valoran competencias de diseño de sistemas (System Design), arquitectura de software limpia y escalable y el liderazgo de equipos. Las horquillas salariales son de las más elevadas del sector tech.
      </p>
    );
    p3Full = (
      <p key="p3" className="text-[var(--text-secondary)] leading-relaxed text-[14px] md:text-[15px] m-0">
        Si quieres optimizar tu negociación salarial, te recomendamos revisar el desglose detallado de percentiles en nuestro apartado de salarios y preparar tus entrevistas enfocándote en diseño de sistemas y patrones avanzados.
      </p>
    );
  } else {
    p2Full = (
      <p key="p2" className="text-[var(--text-secondary)] leading-relaxed text-[14px] md:text-[15px] mb-4">
        El dominio de <strong className="text-[var(--text-primary)] font-medium">{categoria}</strong> se ha convertido en un pilar fundamental para el desarrollo de software moderno, la infraestructura en la nube y el análisis de datos empresariales. Empresas de todos los sectores, desde startups tecnológicas en plena expansión hasta grandes corporaciones del IBEX 35 y consultoras internacionales, demandan de forma constante profesionales cualificados en esta disciplina.{' '}
        {averageSalary ? (
          <>
            En cuanto a la retribución económica, el salario medio anual estimado para profesionales de <strong className="text-[var(--text-primary)] font-medium">{categoria}</strong> {ciudadLabel} se sitúa en torno a los <strong className="text-[var(--text-primary)] font-medium">{averageSalary.toLocaleString('es-ES')}€ brutos anuales</strong>. Esta cifra se calcula de forma dinámica basándonos en las vacantes activas de nuestro portal que especifican rango salarial, ofreciéndote una referencia real del mercado.
          </>
        ) : (
          <>
            Las bandas salariales para esta especialidad varían sensiblemente según el nivel de experiencia (junior, mid o senior) y el tamaño de la empresa contratante. No obstante, las habilidades relacionadas con <strong className="text-[var(--text-primary)] font-medium">{categoria}</strong> sigue estando entre las mejor pagadas dentro del convenio de consultoría e ingeniería de software de nuestro país.
          </>
        )}
      </p>
    );
    p3Full = (
      <p key="p3" className="text-[var(--text-secondary)] leading-relaxed text-[14px] md:text-[15px] m-0">
        Tanto si buscas la flexibilidad del teletrabajo desde casa, un modelo de asistencia híbrida o un puesto presencial de oficina tradicional, nuestra plataforma actualiza y depura sus ofertas cada 6 horas para ofrecerte la máxima frescura en el contenido. Te invitamos a explorar las opciones detalladas abajo, contrastar salarios medios y postularte hoy mismo para impulsar tu trayectoria en el sector tecnológico.
      </p>
    );
  }

  return [
    <p key="p1" className="text-[var(--text-secondary)] leading-relaxed text-[14px] md:text-[15px] mb-4">
      ¿Estás buscando ofertas de empleo activas especializadas en <strong className="text-[var(--text-primary)] font-medium">{categoria}</strong> {ciudadLabel}? Has llegado al lugar indicado. Actualmente, Portal Trabajo recopila e indexa un total de <strong className="text-[var(--text-primary)] font-medium">{totalCount} vacantes de trabajo activas</strong> para este perfil tecnológico en particular, facilitando tu búsqueda de empleo y ahorrándote tiempo al evitar listados obsoletos o duplicados.
    </p>,
    p2Full,
    p3Full
  ];
}

export default async function SectorPage({ 
  params, 
  searchParams 
}: { 
  params: Params; 
  searchParams: Promise<{ [key: string]: string | string[] | undefined }> 
}) {
  const { sector } = await params;
  const sectorSlug = sector.toLowerCase();
  
  const resolvedSearchParams = await searchParams;
  const page = typeof resolvedSearchParams.page === 'string' ? parseInt(resolvedSearchParams.page, 10) : 1;
  const validPage = isNaN(page) || page < 1 ? 1 : page;
  const lang = resolvedSearchParams.lang === 'en' ? 'en' : 'es';
  const isEnglish = lang === 'en';

  const { tec, ciudad, experiencia, modalidad, contrato, dbCategory, salaryMin, salaryMax } = parseSectorSlug(sectorSlug);

  const cleanCityKey = ciudad ? ciudad.trim().toLowerCase() : '';
  const isKnownCity =
    !cleanCityKey ||
    Boolean(CITY_DISPLAY_NAMES[cleanCityKey]) ||
    ['espana', 'españa', 'remote', 'europe', 'europa'].includes(cleanCityKey);

  if ((!dbCategory && tec !== 'informatica-tecnologia' && !KNOWN_SECTOR_SLUGS.has(tec)) || !isKnownCity) {
    notFound();
  }

  const [jobsInitial, totalCount] = await Promise.all([
    getJobs(tec, ciudad, dbCategory, experiencia, modalidad, contrato, validPage, salaryMin, salaryMax),
    getJobsCount(tec, ciudad, dbCategory, experiencia, modalidad, contrato, salaryMin, salaryMax)
  ]);
  let jobs = jobsInitial;
  let isFallback = false;
  let fallbackType = '';

  if (jobs.length === 0) {
    const fallbackResult = await getFallbackJobs(tec, ciudad, dbCategory, validPage);
    jobs = fallbackResult.jobs;
    isFallback = jobs.length > 0;
    fallbackType = fallbackResult.type;
  }
  
  const ad = adMap[tec];
  
  const displayNameMapUsed = isEnglish ? displayNameMapEn : displayNameMap;
  const categoriaBonita = displayNameMapUsed[tec] || dbCategory || tec.replace(/-/g, ' ');
  const expLabelObj = EXPERIENCE_SUFFIXES[experiencia];
  const expLabel = experiencia ? ` ${isEnglish ? expLabelObj?.labelEn : expLabelObj?.label}` : '';
  const modLabel = modalidad === 'hibrido' ? (isEnglish ? ' Hybrid' : ' híbrido') : '';
  const contractLabelObj = CONTRACT_TYPES[contrato];
  const contractLabel = contrato ? ` ${isEnglish ? contractLabelObj?.labelEn : contractLabelObj?.label}` : '';

  let salaryLabel = '';
  if (salaryMin && salaryMax) {
    salaryLabel = isEnglish ? ` with salary ${salaryMin / 1000}k-${salaryMax / 1000}k` : ` con salario de ${salaryMin.toLocaleString('es-ES')}€ a ${salaryMax.toLocaleString('es-ES')}€`;
  } else if (salaryMin) {
    salaryLabel = isEnglish ? ` with salary over ${salaryMin / 1000}k` : ` con salario de más de ${salaryMin.toLocaleString('es-ES')}€`;
  }

  const tituloMostrado = ciudad 
    ? (isEnglish ? `${categoriaBonita}${modLabel}${expLabel}${contractLabel}${salaryLabel} in ${ciudad.charAt(0).toUpperCase() + ciudad.slice(1)}` : `${categoriaBonita}${modLabel}${expLabel}${contractLabel}${salaryLabel} en ${ciudad.charAt(0).toUpperCase() + ciudad.slice(1)}`)
    : `${categoriaBonita}${modLabel}${expLabel}${contractLabel}${salaryLabel}`;

  const queryParam = isEnglish ? '?lang=en' : '';
  const sectorPrefix = isEnglish ? '/en/trabajos' : '/trabajos';

  const breadcrumbItems = [
    { label: isEnglish ? 'Home' : 'Inicio', href: isEnglish ? '/en' : '/' },
    { label: isEnglish ? 'Jobs' : 'Trabajos', href: `${sectorPrefix}/informatica-tecnologia` },
    { label: tituloMostrado }
  ];

  const stats = calculateStats(jobs);

  const rawRelatedLinks: { label: string, href: string }[] = [];
  const tLabel = displayNameMapUsed[tec] || tec.charAt(0).toUpperCase() + tec.slice(1);
  const isCleanCity = ciudad && ciudad.length <= 25 && !ciudad.includes(' or ');
  const allowCombinatorialLinks = totalCount >= 5 && (!ciudad || isCleanCity);

  if (ciudad) {
    const cLabel = ciudad.charAt(0).toUpperCase() + ciudad.slice(1);
    const citySlug = ciudad.replace(/\s+/g, '-');
    
    // 1. Otras tecnologías en esta misma ciudad (5 enlaces)
    if (isCleanCity) {
      const tecsToUse = ['react', 'node', 'python', 'java', 'backend', 'frontend', 'data', 'cloud', 'mobile'].filter(t => t !== tec).slice(0, 5);
      for (const t of tecsToUse) {
        const otherTLabel = displayNameMapUsed[t] || t.charAt(0).toUpperCase() + t.slice(1);
        rawRelatedLinks.push({
          label: isEnglish ? `${otherTLabel} in ${cLabel}` : `${otherTLabel} en ${cLabel}`,
          href: ciudad === 'remoto' ? `${sectorPrefix}/${t}-remoto` : `${sectorPrefix}/${t}-en-${citySlug}`
        });
      }
    }

    // 2. Experiencia y modalidad en esta misma ciudad (solo si la página actual no es thin y la ciudad es limpia)
    if (allowCombinatorialLinks) {
      rawRelatedLinks.push({
        label: isEnglish ? `Junior ${tLabel} in ${cLabel}` : `${tLabel} Junior en ${cLabel}`,
        href: `${sectorPrefix}/${tec}-junior-en-${citySlug}`
      });
      rawRelatedLinks.push({
        label: isEnglish ? `Senior ${tLabel} in ${cLabel}` : `${tLabel} Senior en ${cLabel}`,
        href: `${sectorPrefix}/${tec}-senior-en-${citySlug}`
      });
      rawRelatedLinks.push({
        label: isEnglish ? `Hybrid ${tLabel} in ${cLabel}` : `${tLabel} Híbrido en ${cLabel}`,
        href: `${sectorPrefix}/${tec}-hibrido-en-${citySlug}`
      });
    }

    // 4. Esta misma tecnología en otras ciudades principales (4 enlaces)
    const citiesToUse = ['madrid', 'barcelona', 'valencia', 'sevilla', 'malaga'].filter(c => c !== ciudad.toLowerCase()).slice(0, 4);
    for (const c of citiesToUse) {
      const otherCLabel = c.charAt(0).toUpperCase() + c.slice(1);
      rawRelatedLinks.push({
        label: isEnglish ? `${tLabel} in ${otherCLabel}` : `${tLabel} en ${otherCLabel}`,
        href: `${sectorPrefix}/${tec}-en-${c}`
      });
    }
  } else {
    // Si NO hay ciudad, es una landing de tecnología general (ej: /trabajos/react)
    // 1. Por ciudad principal (incluyendo Remoto - 6 enlaces)
    const citiesToUse = ['remoto', 'madrid', 'barcelona', 'valencia', 'sevilla', 'malaga'];
    for (const c of citiesToUse) {
      const otherCLabel = c.charAt(0).toUpperCase() + c.slice(1);
      rawRelatedLinks.push({
        label: isEnglish ? `${tLabel} in ${otherCLabel}` : `${tLabel} en ${otherCLabel}`,
        href: c === 'remoto' ? `${sectorPrefix}/${tec}-remoto` : `${sectorPrefix}/${tec}-en-${c}`
      });
    }

    // 2. Por experiencia (2 enlaces)
    if (allowCombinatorialLinks) {
      rawRelatedLinks.push({
        label: isEnglish ? `Junior ${tLabel}` : `${tLabel} Junior`,
        href: `${sectorPrefix}/${tec}-junior`
      });
      rawRelatedLinks.push({
        label: isEnglish ? `Senior ${tLabel}` : `${tLabel} Senior`,
        href: `${sectorPrefix}/${tec}-senior`
      });

      // 3. Por modalidad híbrida (1 enlace)
      rawRelatedLinks.push({
        label: isEnglish ? `Hybrid ${tLabel}` : `${tLabel} Híbrido`,
        href: `${sectorPrefix}/${tec}-hibrido`
      });
    }

    // 4. Otras tecnologías relacionadas (3 enlaces)
    const relatedTecs = tec === 'backend' 
      ? ['node', 'python', 'java']
      : tec === 'frontend'
      ? ['react', 'angular', 'vue']
      : ['backend', 'frontend', 'fullstack'];
    
    for (const t of relatedTecs) {
      const otherTLabel = displayNameMapUsed[t] || t.charAt(0).toUpperCase() + t.slice(1);
      rawRelatedLinks.push({
        label: isEnglish ? `${otherTLabel} Jobs` : `Trabajo de ${otherTLabel}`,
        href: `${sectorPrefix}/${t}`
      });
    }
  }

  // Filtrar relatedLinks contra seo_category_metrics para no pasar PageRank a landings thin/noindex
  const extractSectorSlug = (href: string) =>
    href.replace(/^\/(?:en\/)?trabajos\//, '').split('?')[0].toLowerCase();
  const candidateSlugs = rawRelatedLinks.map((l) => extractSectorSlug(l.href));
  const indexableSet = await getIndexableSectorSlugsSet(candidateSlugs);
  const relatedLinks = indexableSet
    ? rawRelatedLinks.filter((l) => indexableSet.has(extractSectorSlug(l.href)))
    : rawRelatedLinks.filter((l) => {
        const s = extractSectorSlug(l.href);
        return !s.includes('-junior') && !s.includes('-senior') && !s.includes('-hibrido');
      });

  const itemListJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: isEnglish ? `${tituloMostrado} Vacancies` : `Ofertas de empleo de ${tituloMostrado}`,
    description: isEnglish ? `List of tech job offers for ${tituloMostrado} in Spain` : `Listado de ofertas de trabajo para ${tituloMostrado} en España`,
    numberOfItems: jobs.length,
    itemListElement: jobs.map((job: Job, idx: number) => ({
      '@type': 'ListItem',
      position: idx + 1,
      url: `${BASE_URL}/job/${getJobSlug(job)}`,
      name: `${job.title} - ${job.company}`
    }))
  };

  const occupationSchema = {
    '@context': 'https://schema.org',
    '@type': 'Occupation',
    'name': tituloMostrado,
    'description': TECH_DESCRIPTIONS[tec]?.es || `Información sobre el puesto de trabajo y mercado laboral de ${tituloMostrado} en España.`,
    'estimatedSalary': stats.medianSalary || stats.averageSalary ? [
      {
        '@type': 'MonetaryAmountDistribution',
        'currency': 'EUR',
        'unitText': 'YEAR',
        'median': stats.medianSalary || stats.averageSalary
      }
    ] : undefined,
    'occupationLocation': [
      {
        '@type': ciudad && ciudad.toLowerCase() !== 'remoto' ? 'City' : 'Country',
        'name': ciudad && ciudad.toLowerCase() !== 'remoto' ? formatCityDisplay(ciudad) : 'España'
      }
    ]
  };

  const uniqueCompanies = Array.from(new Set(jobs.map((j: Job) => j.company).filter((c: string | null | undefined) => c && c !== 'Desconocida'))).slice(0, 3);
  const companyListText = uniqueCompanies.length > 0 
    ? (isEnglish ? `Companies like ${uniqueCompanies.join(', ')} and more.` : `Empresas destacadas como ${uniqueCompanies.join(', ')} entre otras.`) 
    : (isEnglish ? 'Top hiring companies in the technology sector.' : 'Empresas destacadas del sector tecnológico.');

  const faqItems = [
    {
      question: isEnglish 
        ? `Are there active ${tituloMostrado} job offers in Spain right now?` 
        : `¿Hay ofertas de trabajo de ${tituloMostrado} activas en España actualmente?`,
      answer: isEnglish 
        ? `Yes, currently we have ${totalCount > 0 ? totalCount : 'multiple'} active job offers for ${tituloMostrado} on our portal. We update our database every 6 hours.` 
        : `Sí, actualmente contamos con ${totalCount > 0 ? `${totalCount} ` : ''}ofertas de trabajo activas de ${tituloMostrado} en nuestro portal. Actualizamos nuestro listado cada 6 horas.`
    },
    stats.averageSalary ? {
      question: isEnglish 
        ? `What is the average salary for a ${tituloMostrado} in Spain?` 
        : `¿Cuál es el salario medio de un profesional de ${tituloMostrado} en España?`,
      answer: isEnglish 
        ? `The estimated average salary for a ${tituloMostrado} in Spain is approximately ${stats.averageSalary.toLocaleString('es-ES')}€ gross per year, calculated from active offers that specify salary.` 
        : `El salario medio estimado para un perfil de ${tituloMostrado} en España se sitúa en torno a los ${stats.averageSalary.toLocaleString('es-ES')}€ brutos anuales, según las ofertas que publican retribución.`
    } : null,
    {
      question: isEnglish 
        ? `Where can I find remote job offers for ${tituloMostrado}?` 
        : `¿Dónde puedo encontrar ofertas en remoto para ${tituloMostrado}?`,
      answer: isEnglish 
        ? `You can filter remote positions on our platform using the remote filter or by visiting our dedicated remote tech job section.` 
        : `Puedes filtrar ofertas 100% teletrabajo en nuestro portal accediendo a la sección de empleo remoto o mediante el filtro de modalidad.`
    }
  ].filter(Boolean) as { question: string; answer: string }[];

  const faqJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    'mainEntity': faqItems.map(item => ({
      '@type': 'Question',
      'name': item.question,
      'acceptedAnswer': {
        '@type': 'Answer',
        'text': item.answer
      }
    }))
  };

  const isPaged = validPage > 1;
  const hasNextPage = jobs.length === 20;
  const prevUrl = isPaged ? `${BASE_URL}${sectorPrefix}/${sectorSlug}${validPage > 2 ? `?page=${validPage - 1}` : ''}` : null;
  const nextUrl = hasNextPage ? `${BASE_URL}${sectorPrefix}/${sectorSlug}?page=${validPage + 1}` : null;

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] pb-16">
      {prevUrl && <link rel="prev" href={prevUrl} />}
      {nextUrl && <link rel="next" href={nextUrl} />}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(itemListJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(occupationSchema) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(faqJsonLd) }}
      />

      {/* Cabecera Operativa Compacta */}
      <header className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] pt-[calc(var(--nav)+24px)] pb-8">
        <div className="wrap space-y-5">
          <Breadcrumbs items={breadcrumbItems} />

          <div className="space-y-2">
            <h1 className="text-[length:var(--t-h2)] font-medium leading-[1.08] tracking-[var(--display-tracking)] capitalize text-[var(--text-primary)] m-0">
              {isEnglish ? `${tituloMostrado} job openings` : `Ofertas de ${tituloMostrado}`}
            </h1>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[13px] text-[var(--text-muted)]">
              <span>
                {isEnglish ? 'Updated: Today' : 'Actualizado: Hoy'}, {new Date().toLocaleDateString(isEnglish ? 'en-US' : 'es-ES', { day: 'numeric', month: 'long', year: 'numeric' })}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {isEnglish ? 'Supervised by' : 'Supervisado por'}:{' '}
                <Link href="/sobre-nosotros" className="font-medium text-[var(--accent-primary)] hover:underline">Raúl M.</Link>
              </span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums text-[var(--text-primary)] font-medium">
                {isEnglish ? `${totalCount} active offers` : `${totalCount} ofertas activas`}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            <div className="lg:col-span-8 ledger-card bg-[var(--bg-canvas)] p-5 md:p-6 flex flex-col justify-center text-[15px] text-[var(--text-secondary)] leading-relaxed">
              {getEditorialIntro(categoriaBonita, ciudad, totalCount, stats.averageSalary, isEnglish, experiencia)}
            </div>
            <div className="lg:col-span-4 ledger-card bg-[var(--bg-canvas)] p-5 md:p-6 flex flex-col justify-between gap-3">
              <div>
                <span className="font-mono text-[13px] text-[var(--text-muted)] block">
                  {isEnglish ? 'Category stats' : 'Estadísticas de la categoría'}
                </span>
                <p className="font-mono tabular-nums text-[28px] font-medium text-[var(--status-emerald)] mt-1 mb-0 leading-none">
                  {stats.averageSalary ? `${stats.averageSalary.toLocaleString('es-ES')}€` : 'N/D'}
                </p>
                <span className="block text-[13px] text-[var(--text-secondary)] mt-1.5">
                  {isEnglish ? 'Estimated average annual salary' : 'Salario medio anual estimado'}
                </span>
              </div>

              <div className="flex flex-col gap-1.5 pt-3 border-t border-[var(--border-subtle)] text-[13px] font-medium">
                <Link
                  href={
                    ['react', 'node', 'python', 'java', 'typescript', 'aws', 'docker', 'flutter', 'csharp', 'php', 'sql'].includes(tec.toLowerCase())
                      ? `/salarios/${tec.toLowerCase()}`
                      : '/salarios'
                  }
                  className="text-[var(--accent-primary)] hover:underline"
                >
                  {isEnglish ? 'View detailed salary report →' : 'Ver informe de salarios →'}
                </Link>
                <Link
                  href={`/trabajos/${sectorSlug}/empresas${queryParam}`}
                  className="text-[var(--accent-primary)] hover:underline"
                >
                  {isEnglish ? 'View hiring companies →' : 'Ver empresas contratantes →'}
                </Link>
                <Link
                  href={
                    ['react', 'node', 'python', 'java', 'typescript', 'aws', 'docker', 'angular', 'vue', 'php', 'go', 'sql', 'csharp'].includes(tec.toLowerCase())
                      ? `/entrevistas/${tec.toLowerCase()}`
                      : '/entrevistas'
                  }
                  className="text-[var(--text-primary)] hover:text-[var(--accent-primary)] hover:underline"
                >
                  {isEnglish ? 'Prepare technical interview →' : 'Preparar entrevista técnica →'}
                </Link>
              </div>
            </div>
          </div>
        </div>
      </header>

      <div className="wrap py-8 space-y-8">
        <AdBanner variant="leaderboard" />

        {ad && !ciudad && (
          <div className="relative ledger-card border-[var(--border-featured)] p-6 pl-7 overflow-hidden flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <span aria-hidden="true" className="absolute inset-y-0 left-0 w-[3px] bg-[var(--status-amber)]" />
            <div>
              <span className="font-mono text-[13px] text-[var(--status-amber)] block mb-1">Patrocinado · Formación</span>
              <h3 className="text-[18px] font-medium text-[var(--text-primary)] m-0">{ad.title}</h3>
              <p className="text-[14px] text-[var(--text-secondary)] mt-1 mb-0">{ad.text}</p>
            </div>
            <a href={ad.link} target="_blank" rel="noopener noreferrer sponsored" className="btn-secondary shrink-0 text-[14px]">
              {isEnglish ? 'View recommended course →' : 'Ver curso recomendado →'}
            </a>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-8 space-y-6">
            {isFallback && (
              <div className="p-4 rounded-[var(--r-md)] bg-[var(--status-amber-tint)] border border-[var(--border-featured)] text-[14px] space-y-1">
                <p className="font-medium text-[var(--text-primary)] m-0">
                  {isEnglish
                    ? `No vacancies found for ${categoriaBonita} in ${ciudad === 'remoto' ? 'remote' : ciudad.charAt(0).toUpperCase() + ciudad.slice(1)}.`
                    : `No encontramos ofertas de ${categoriaBonita} en ${ciudad === 'remoto' ? 'remoto' : ciudad.charAt(0).toUpperCase() + ciudad.slice(1)}.`}
                </p>
                <p className="text-[var(--text-secondary)] text-[13px] m-0">
                  {fallbackType === 'remote' && (isEnglish ? 'Showing 100% remote job offers instead:' : 'Mostramos ofertas 100% en remoto como alternativa:')}
                  {fallbackType === 'national' && (isEnglish ? 'Showing job offers in other cities in Spain:' : 'Mostramos ofertas en otras ciudades de España:')}
                  {fallbackType === 'general' && (isEnglish ? 'No active offers in this category. Here are general recent IT jobs:' : 'Mostramos las ofertas IT generales más recientes:')}
                </p>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {jobs && jobs.length > 0 ? (
                <>
                  {jobs.flatMap((job: Job, index: number) => {
                    const card = <JobCard key={job.id} job={job as Job} lang={lang} prefetch={index < 5} />;
                    if (index === 3) {
                      return [
                        <div key={`ad-infeed-1-${job.id}`} className="col-span-full my-2">
                          <AdBanner variant="infeed" />
                        </div>,
                        card
                      ];
                    }
                    if (index === 9) {
                      return [
                        <div key={`ad-infeed-2-${job.id}`} className="col-span-full my-2 hidden md:block">
                          <AdBanner variant="infeed" />
                        </div>,
                        card
                      ];
                    }
                    return [card];
                  })}

                  <div className="col-span-full mt-4">
                    <AdBanner variant="multiplex" />
                  </div>

                  <div className="col-span-full flex justify-between items-center pt-6 border-t border-[var(--border-subtle)]">
                    {validPage > 1 ? (
                      <Link
                        href={`${sectorPrefix}/${sectorSlug}?page=${validPage - 1}`}
                        className="btn-secondary text-[14px]"
                      >
                        {isEnglish ? '← Previous' : '← Anterior'}
                      </Link>
                    ) : (
                      <div />
                    )}
                    <span className="font-mono tabular-nums text-[13px] text-[var(--text-muted)]">
                      {isEnglish ? `Page ${validPage}` : `Página ${validPage}`}
                    </span>
                    {!isFallback && jobs.length === 20 ? (
                      <Link
                        href={`${sectorPrefix}/${sectorSlug}?page=${validPage + 1}`}
                        className="btn-secondary text-[14px]"
                      >
                        {isEnglish ? 'Next →' : 'Siguiente →'}
                      </Link>
                    ) : (
                      <div />
                    )}
                  </div>
                </>
              ) : (
                <div className="col-span-full ledger-card text-center py-16 px-6">
                  <p className="text-[17px] font-medium text-[var(--text-primary)] m-0">
                    {isEnglish ? `No offers for ${tituloMostrado} right now.` : `No hay ofertas de ${tituloMostrado} ahora mismo.`}
                  </p>
                  <p className="text-[14px] text-[var(--text-muted)] mt-2 mb-0">
                    {isEnglish ? 'Check back tomorrow at 08:00.' : 'Vuelve mañana a las 08:00.'}
                  </p>
                </div>
              )}
            </div>
          </div>

          <aside className="lg:col-span-4 space-y-5 lg:sticky lg:top-[88px]">
            <SubscribeForm location={ciudad ? ciudad : tec} />
            <PushSubscribe />
            <ReferralWidget lang={lang} />
            <AdBanner variant="sidebar" enableRefresh={true} />
          </aside>
        </div>

        {/* FAQ Visual */}
        {faqItems.length > 0 && (
          <section className="ledger-card p-6 md:p-8 max-w-4xl space-y-5">
            <h2 className="text-[20px] font-medium tracking-[-0.02em] text-[var(--text-primary)] m-0">
              {isEnglish ? `FAQ about ${tituloMostrado} jobs` : `Preguntas frecuentes sobre empleo de ${tituloMostrado}`}
            </h2>
            <div className="space-y-4 divide-y divide-[var(--border-subtle)]">
              {faqItems.map((item, idx) => (
                <div key={idx} className={idx > 0 ? 'pt-4' : ''}>
                  <h3 className="text-[16px] font-medium text-[var(--text-primary)] mb-1.5 mt-0">{item.question}</h3>
                  <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed m-0">{item.answer}</p>
                </div>
              ))}
            </div>
          </section>
        )}

        {relatedLinks.length > 0 && (
          <section className="pt-8 border-t border-[var(--border-subtle)] space-y-4">
            <h2 className="text-[18px] font-medium text-[var(--text-primary)] m-0">
              {isEnglish ? 'Popular related searches' : 'Búsquedas populares relacionadas'}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
              {relatedLinks.map((link, idx) => (
                <Link
                  key={idx}
                  href={link.href}
                  className="ledger-card ledger-card-interactive text-[14px] text-[var(--text-primary)] hover:text-[var(--accent-primary)] p-3.5 min-h-[48px] font-medium flex items-center justify-between gap-2"
                >
                  <span className="truncate">{link.label}</span>
                  <span aria-hidden="true" className="text-[var(--text-muted)]">→</span>
                </Link>
              ))}
            </div>
          </section>
        )}
      </div>

      <StickyDesktopAd />
    </main>
  );
}

export async function generateStaticParams() {
  const technologies = [
    'react', 'node', 'python', 'java', 'typescript', 'javascript', 'aws', 'docker', 'kubernetes', 'backend', 'frontend', 'fullstack'
  ];
  const experiences = ['junior', 'senior', 'sin-experiencia'];
  const cities = ['remoto', 'madrid', 'barcelona'];

  const paths = [];

  // Technologies
  for (const tech of technologies) {
    paths.push({ sector: tech });

    // Tech + Experience
    for (const exp of experiences) {
      paths.push({ sector: `${tech}-${exp}` });
    }

    // Tech + City
    paths.push({ sector: `${tech}-remoto` });
    for (const city of cities) {
      if (city !== 'remoto') {
        paths.push({ sector: `${tech}-en-${city}` });
      }
    }
  }

  return paths;
}

