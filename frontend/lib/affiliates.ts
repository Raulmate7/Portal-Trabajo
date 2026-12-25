/**
 * Helpers centralizados para construcción segura de enlaces de afiliados.
 * Evitan placeholders rotos (404) haciendo fallback a URLs oficiales válidas
 * cuando los IDs opcionales no están configurados en el entorno.
 */

const DEFAULT_UDEMY_TRACK_URL = 'https://trk.udemy.com/9VMAEj';
const DEFAULT_COURSERA_FALLBACK = 'https://www.coursera.org/professional-certificates';
const DEFAULT_LINKEDIN_LEARNING_FALLBACK = 'https://www.linkedin.com/learning/';
const DEFAULT_DOMESTIKA_FALLBACK = 'https://www.domestika.org/es/courses/area/26-diseno-web-y-apps';
const DEFAULT_PLATZI_URL = 'https://platzi.com/r/portalit/';
const DEFAULT_AMAZON_TAG = 'portalit0e-21';

export interface TechAffiliateCourseEntry {
  key: string;
  id: string;
  emoji: string;
  title: string;
  desc: string;
  cta: string;
  url: string;
  provider: 'udemy' | 'coursera';
  pattern: string;
}

/**
 * Catálogo maestro de cursos afiliados compartido entre AdBanner, CourseAffiliate y monitoreo (M03-049).
 */
export const TECH_AFFILIATE_COURSE_DEFS: TechAffiliateCourseEntry[] = [
  {
    key: 'react',
    id: 'react-advanced',
    emoji: '⚛️',
    title: 'Advanced React & Architecture',
    desc: 'Patrones avanzados, rendimiento y diseño de sistemas en frontend.',
    cta: 'Ver Curso →',
    url: 'https://www.coursera.org/professional-certificates',
    provider: 'coursera',
    pattern: '\\breact(?:\\.js|js)?\\b',
  },
  {
    key: 'nextjs',
    id: 'nextjs-master',
    emoji: '▲',
    title: 'Next.js & React Fullstack en Producción',
    desc: 'App Router, Server Components, rendimiento SSR y despliegue profesional.',
    cta: 'Ver Curso →',
    url: 'https://www.udemy.com/course/nextjs-react-the-complete-guide/',
    provider: 'udemy',
    pattern: '\\bnext(?:\\.js|js)?\\b',
  },
  {
    key: 'angular',
    id: 'angular-master',
    emoji: '🅰️',
    title: 'Angular Completo: Signals, RxJS y Testing',
    desc: 'Arquitectura empresarial moderna con Angular y TypeScript.',
    cta: 'Ver Curso →',
    url: 'https://www.udemy.com/course/the-complete-guide-to-angular-2/',
    provider: 'udemy',
    pattern: '\\bangular\\b',
  },
  {
    key: 'vue',
    id: 'vue-master',
    emoji: '🟩',
    title: 'Vue 3, Pinia y Composition API',
    desc: 'Desarrollo frontend reactivo y escalable con Vue.js moderno.',
    cta: 'Ver Curso →',
    url: 'https://www.udemy.com/course/vuejs-2-the-complete-guide/',
    provider: 'udemy',
    pattern: '\\bvue(?:\\.js|js)?\\b',
  },
  {
    key: 'node',
    id: 'node-backend',
    emoji: '🟢',
    title: 'Node.js: Backend de Cero a Experto',
    desc: 'Crea APIs robustas, autenticación y despliegue real en producción.',
    cta: 'Ver Curso →',
    url: 'https://www.udemy.com/course/nodejs-the-complete-guide/',
    provider: 'udemy',
    pattern: '\\bnode(?:\\.js|js)?\\b',
  },
  {
    key: 'python',
    id: 'python-bootcamp',
    emoji: '🐍',
    title: 'Masterclass Completa de Python',
    desc: 'Aprende programación, análisis de datos y machine learning con Python.',
    cta: 'Empezar →',
    url: 'https://www.udemy.com/course/complete-python-bootcamp/',
    provider: 'udemy',
    pattern: '\\bpython\\b',
  },
  {
    key: 'java',
    id: 'java-master',
    emoji: '☕',
    title: 'Java Master Class & Spring Boot',
    desc: 'El lenguaje corporativo más cotizado. De cero a arquitecto de software.',
    cta: 'Ver Curso →',
    url: 'https://www.udemy.com/course/java-the-complete-java-developer-course/',
    provider: 'udemy',
    pattern: '\\bjava\\b(?!script)',
  },
  {
    key: 'typescript',
    id: 'typescript-master',
    emoji: '🟦',
    title: 'TypeScript: Guía Completa de Programación',
    desc: 'Domina tipos, genéricos, clases y diseño de tipos seguros en frontend y backend.',
    cta: 'Ver Curso →',
    url: 'https://www.udemy.com/course/understanding-typescript/',
    provider: 'udemy',
    pattern: '\\btypescript\\b',
  },
  {
    key: 'aws',
    id: 'aws-cert',
    emoji: '☁️',
    title: 'AWS Certified Solutions Architect',
    desc: 'Certifícate oficialmente en la nube con mayor demanda laboral en España.',
    cta: 'Ver Curso →',
    url: 'https://www.coursera.org/professional-certificates',
    provider: 'coursera',
    pattern: '\\baws\\b',
  },
  {
    key: 'azure',
    id: 'azure-cert',
    emoji: '🌐',
    title: 'Microsoft Azure Architect (AZ-104 / AZ-305)',
    desc: 'Redes, AKS, identidad Entra y arquitectura cloud empresarial en Azure.',
    cta: 'Ver Curso →',
    url: 'https://www.udemy.com/course/70533-azure/',
    provider: 'udemy',
    pattern: '\\bazure\\b',
  },
  {
    key: 'gcp',
    id: 'gcp-cert',
    emoji: '☁️',
    title: 'Google Cloud Architect & Data Engineering',
    desc: 'BigQuery, GKE, Cloud Run y preparación de certificación profesional GCP.',
    cta: 'Ver Curso →',
    url: 'https://www.coursera.org/professional-certificates',
    provider: 'coursera',
    pattern: '\\b(?:gcp|google-cloud|google cloud)\\b',
  },
  {
    key: 'kubernetes',
    id: 'docker-k8s',
    emoji: '☸️',
    title: 'Docker y Kubernetes de Cero a Producción',
    desc: 'Automatiza, escala y administra clústeres y contenedores en producción.',
    cta: 'Ver Curso →',
    url: 'https://www.udemy.com/course/docker-and-kubernetes-the-complete-guide/',
    provider: 'udemy',
    pattern: '\\b(?:kubernetes|k8s|docker)\\b',
  },
  {
    key: 'terraform',
    id: 'terraform-iac',
    emoji: '🧱',
    title: 'Terraform & Infrastructure as Code Profesional',
    desc: 'Módulos multi-cloud, estado remoto y pipelines CI/CD para Platform Engineering.',
    cta: 'Ver Curso →',
    url: 'https://www.udemy.com/course/terraform-beginner-to-advanced/',
    provider: 'udemy',
    pattern: '\\bterraform\\b',
  },
  {
    key: 'sql',
    id: 'sql-master',
    emoji: '🗄️',
    title: 'SQL, PostgreSQL & Tuning de Consultas',
    desc: 'Indexación avanzada, planes de ejecución y modelado relacional para backend/data.',
    cta: 'Ver Curso →',
    url: 'https://www.udemy.com/course/the-complete-sql-bootcamp/',
    provider: 'udemy',
    pattern: '\\b(?:sql|postgres(?:ql)?|mysql)\\b',
  },
  {
    key: 'csharp',
    id: 'csharp-dotnet',
    emoji: '🟣',
    title: 'C# y .NET 8/9 Enterprise Architecture',
    desc: 'Microservicios, Clean Architecture, EF Core y APIs de alto rendimiento en .NET.',
    cta: 'Ver Curso →',
    url: 'https://www.udemy.com/course/complete-csharp-masterclass/',
    provider: 'udemy',
    pattern: '(?:(?<![a-z0-9])c#|\\b(?:csharp|dotnet|\\.net)\\b)',
  },
  {
    key: 'rust',
    id: 'rust-lang',
    emoji: '🦀',
    title: 'Rust Programming: The Complete Guide',
    desc: 'Domina la gestión de memoria sin recolector y concurrencia segura en Rust.',
    cta: 'Ver Curso →',
    url: 'https://www.udemy.com/course/rust-programming/',
    provider: 'udemy',
    pattern: '\\brust\\b',
  },
  {
    key: 'go',
    id: 'go-lang',
    emoji: '🐹',
    title: 'Desarrollo Backend con Go (Golang)',
    desc: 'Aprende el lenguaje de Google para crear microservicios ultrarrápidos.',
    cta: 'Ver Curso →',
    url: 'https://www.udemy.com/course/go-the-complete-developers-guide/',
    provider: 'udemy',
    pattern: '(?<![a-z0-9])(?:go|golang)(?![a-z0-9])',
  },
  {
    key: 'php',
    id: 'php-laravel',
    emoji: '🐘',
    title: 'PHP con Laravel de Principiante a Master',
    desc: 'Crea aplicaciones dinámicas robustas y seguras usando el framework Laravel.',
    cta: 'Ver Curso →',
    url: 'https://www.udemy.com/course/master-en-php-sql-poo-mvc-laravel-symfony-4-wordpress/',
    provider: 'udemy',
    pattern: '\\b(?:php|laravel)\\b',
  },
  {
    key: 'ai',
    id: 'ai-engineering',
    emoji: '🤖',
    title: 'AI Engineering, LLMs & RAG en Producción',
    desc: 'Agentes, embeddings, evaluación y despliegue de sistemas con IA generativa.',
    cta: 'Ver Curso →',
    url: 'https://www.coursera.org/professional-certificates',
    provider: 'coursera',
    pattern: '(?<![a-z0-9])(?:ai|ia|llm|genai)(?![a-z0-9])',
  },
];

export function getPlatziUrl(subid?: string): string {
  const configured = (process.env.NEXT_PUBLIC_PLATZI_AFFILIATE_URL || '').trim();
  const baseUrl = configured && configured.startsWith('https://') ? configured : DEFAULT_PLATZI_URL;
  try {
    const parsed = new URL(baseUrl);
    if (subid) {
      parsed.searchParams.set('utm_source', 'portalempleoit');
      parsed.searchParams.set('utm_content', subid);
    }
    return parsed.toString();
  } catch {
    return DEFAULT_PLATZI_URL;
  }
}

function isValidAffiliateId(value: string | undefined): value is string {
  const trimmed = (value || '').trim();
  return Boolean(trimmed) && !trimmed.startsWith('TU_');
}

export function getUdemyUrl(
  courseOrSearchUrl: string,
  subid?: string,
  utmCampaign?: string
): string {
  const configuredBase = (process.env.NEXT_PUBLIC_UDEMY_AFFILIATE_URL || '').trim();
  const baseUrl = configuredBase || DEFAULT_UDEMY_TRACK_URL;

  // M03-042: Inyectar parámetros UTM en la URL de destino final cuando se especifica campaña
  let targetUrl = courseOrSearchUrl;
  if (utmCampaign) {
    try {
      const dest = new URL(courseOrSearchUrl);
      if (!dest.searchParams.has('utm_source')) {
        dest.searchParams.set('utm_source', 'portalempleoit');
        dest.searchParams.set('utm_medium', 'affiliate');
        dest.searchParams.set('utm_campaign', utmCampaign);
      }
      targetUrl = dest.toString();
    } catch {}
  }

  try {
    const parsed = new URL(baseUrl);
    if (subid) {
      parsed.searchParams.set('subId1', subid);
    }
    parsed.searchParams.set('ulp', targetUrl);
    return parsed.toString();
  } catch {
    return targetUrl;
  }
}

export function getCourseraUrl(subid?: string): string {
  const affiliateId = process.env.NEXT_PUBLIC_COURSERA_AFFILIATE_ID;
  const campaignId = (process.env.NEXT_PUBLIC_COURSERA_IMPACT_CAMPAIGN || '').trim();
  const programId = (process.env.NEXT_PUBLIC_COURSERA_IMPACT_PROGRAM || '').trim();
  if (!isValidAffiliateId(affiliateId) || !/^\d+$/.test(campaignId) || !/^\d+$/.test(programId)) {
    return DEFAULT_COURSERA_FALLBACK;
  }

  const base = `https://coursera.pxf.io/c/${encodeURIComponent(affiliateId.trim())}/${campaignId}/${programId}`;
  return subid ? `${base}?subid=${encodeURIComponent(subid)}` : base;
}

export function getLinkedinLearningUrl(subid?: string): string {
  const affiliateId = process.env.NEXT_PUBLIC_LINKEDIN_AFFILIATE_ID;
  const campaignId = (process.env.NEXT_PUBLIC_LINKEDIN_IMPACT_CAMPAIGN || '').trim();
  const programId = (process.env.NEXT_PUBLIC_LINKEDIN_IMPACT_PROGRAM || '').trim();
  if (!isValidAffiliateId(affiliateId) || !/^\d+$/.test(campaignId) || !/^\d+$/.test(programId)) {
    return DEFAULT_LINKEDIN_LEARNING_FALLBACK;
  }

  const base = `https://linkedin-learning.pxf.io/c/${encodeURIComponent(affiliateId.trim())}/${campaignId}/${programId}`;
  return subid ? `${base}?subid=${encodeURIComponent(subid)}` : base;
}

export function getDomestikaUrl(subid?: string): string {
  const configuredUrl = (process.env.NEXT_PUBLIC_DOMESTIKA_AFFILIATE_URL || '').trim();
  if (!configuredUrl) {
    return DEFAULT_DOMESTIKA_FALLBACK;
  }

  try {
    const parsed = new URL(configuredUrl);
    if (parsed.protocol !== 'https:') {
      return DEFAULT_DOMESTIKA_FALLBACK;
    }
    if (subid) {
      parsed.searchParams.set('subid', subid);
    }
    return parsed.toString();
  } catch {
    return DEFAULT_DOMESTIKA_FALLBACK;
  }
}

export function getAmazonBookUrl(asin: string): string {
  const cleanAsin = asin.trim();
  const envTag = process.env.NEXT_PUBLIC_AMAZON_TAG;
  const tag = isValidAffiliateId(envTag) ? envTag.trim() : DEFAULT_AMAZON_TAG;
  return `https://www.amazon.es/dp/${encodeURIComponent(cleanAsin)}?tag=${encodeURIComponent(tag)}`;
}

/**
 * R3-M03-023: Centraliza la inyección de UTM (incluido dentro de ulp= para wrappers de afiliados).
 */
export function getUtmUrl(url: string, id: string, mediumOrVariant: string): string {
  try {
    const parsedUrl = new URL(url);
    const innerUlp = parsedUrl.searchParams.get('ulp');
    if (innerUlp) {
      try {
        const inner = new URL(innerUlp);
        inner.searchParams.set('utm_source', 'portalempleoit');
        inner.searchParams.set('utm_medium', 'banner');
        inner.searchParams.set('utm_campaign', id);
        inner.searchParams.set('utm_content', mediumOrVariant);
        parsedUrl.searchParams.set('ulp', inner.toString());
        return parsedUrl.toString();
      } catch {}
    }
    parsedUrl.searchParams.set('utm_source', 'portalempleoit');
    parsedUrl.searchParams.set('utm_medium', 'banner');
    parsedUrl.searchParams.set('utm_campaign', id);
    parsedUrl.searchParams.set('utm_content', mediumOrVariant);
    return parsedUrl.toString();
  } catch {
    const separator = url.includes('?') ? '&' : '?';
    return `${url}${separator}utm_source=portalempleoit&utm_medium=banner&utm_campaign=${encodeURIComponent(id)}&utm_content=${encodeURIComponent(mediumOrVariant)}`;
  }
}
