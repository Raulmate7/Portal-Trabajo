import { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import pool from '@/lib/db';
import { getBlogPosts } from '@/lib/blog';
import Link from 'next/link';
import { cache } from 'react';
import { unstable_cache } from 'next/cache';
import ShareButton from '@/components/ShareButton';
import CourseAffiliate from '@/components/CourseAffiliate';
import AmazonBooksWidget from '@/components/AmazonBooksWidget';
import SubscribeForm from '@/components/SubscribeForm';
import AdBanner from '@/components/AdBanner';
import PushSubscribe from '@/components/PushSubscribe';
import { ReferralWidget } from '@/components/Widgets';
import Breadcrumbs from '@/components/Breadcrumbs';
import { BASE_URL, CITIES, safeJsonLdString } from '@/lib/constants';
import { getSafeRedirectUrl } from '@/lib/urlSafety';
import { getIndexableSectorSlugsSet } from '@/lib/seoInsights';
import { getJobSlug, getNumericId, slugify } from '@/lib/slug';
import { normalizeJobEntities } from '@/lib/htmlEntities';
import SaveJobButton from '@/components/SaveJobButton';
import ReactionButton from '@/components/ReactionButton';
import { getJobReactions } from '@/app/actions';
import ApplyButton from '@/components/ApplyButton';
import CompanyLogo from '@/components/CompanyLogo';
import CompareJobButton from '@/components/CompareJobButton';
import SalaryPercentileBar from '@/components/SalaryPercentileBar';
import { extractAnnualSalaryEur, formatSalaryEur } from '@/lib/salary';
import { TECH_DETAILS } from '@/lib/salarios';
import { ALL_INTERVIEW_TECHS } from '@/lib/entrevistas';
import { GLOSSARY_TERMS } from '@/lib/glosario';
import Image from 'next/image';
import { RecentlyViewedTracker } from '@/components/RecentlyViewed';
import StickyDesktopAd from '@/components/StickyDesktopAd';
import SafeHtml from '@/components/SafeHtml';
import ReportBrokenLinkButton from '@/components/ReportBrokenLinkButton';
import { getCachedStackSalaryBenchmarks } from '@/lib/jobs';
import { extractJobTechs } from '@/lib/techExtract';
import {
  buildJobPostingJsonLd,
  CompanySchemaRecord,
  inferEmploymentTypes,
  inferJobCountryCode,
} from '@/lib/schemas/jobPosting';
import { extractJobSource, getJobSourcePolicy, shouldEmitJobPostingSchema } from '@/lib/sourcePolicy';
import { autoLinkDescription } from '@/lib/formatJobDescription';

export const revalidate = 3600; // Cache de 1 hora — las ofertas individuales no cambian con frecuencia; las nuevas se indexan vía Google Indexing API

const TECNOLOGIAS = [
  'react', 'angular', 'vue', 'node', 'python', 'java', 'php', 'csharp', 'cpp', 'ruby', 'go',
  'javascript', 'typescript', 'aws', 'docker', 'kubernetes', 'terraform', 'backend', 'frontend',
  'data', 'cloud', 'mobile', 'nextjs', 'flutter', 'kotlin', 'swift', 'sql', 'salesforce',
  'cybersecurity', 'graphql', 'redis', 'mongodb', 'django', 'fastapi', 'spring-boot',
  'laravel', 'spark', 'kafka', 'linux', 'azure', 'gcp', 'jenkins', 'ansible'
];

const DISPLAY_NAMES: Record<string, string> = {
  'react': 'React',
  'angular': 'Angular',
  'vue': 'Vue',
  'node': 'Node.js',
  'python': 'Python',
  'java': 'Java',
  'php': 'PHP',
  'csharp': 'C# / .NET',
  'cpp': 'C++',
  'terraform': 'Terraform',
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
  'backend': 'Backend',
  'frontend': 'Frontend',
  'data': 'Data',
  'cloud': 'Cloud',
  'mobile': 'Mobile',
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

function matchSingleTechnology(text: string): string | null {
  for (const tec of TECNOLOGIAS) {
    if (tec === 'csharp' && (/(?:^|[^a-z0-9])c#|(?:\bc-sharp\b|\bcsharp\b|\bdotnet\b|(?<![\w.])\.net\b)/i.test(text))) {
      return 'csharp';
    }
    if (tec === 'cpp' && /(?:^|[^a-z0-9])c\+\+(?![a-z0-9])|\bcpp\b/i.test(text)) {
      return 'cpp';
    }
    if (tec === 'nextjs' && /\bnext(?:\.js|js|-js)\b/i.test(text)) {
      return 'nextjs';
    }
    if (tec === 'node' && /\bnode(?:\.js|js)?\b/i.test(text)) {
      return 'node';
    }
    if (tec === 'go') {
      if (/(?:\bgolang\b|\bGo\b)/.test(text)) return 'go';
      continue;
    }
    if (tec === 'java') {
      if (/\bjava\b(?!script)/i.test(text)) return 'java';
      continue;
    }
    const regex = new RegExp(`\\b${tec}\\b`, 'i');
    if (regex.test(text)) {
      return tec;
    }
  }
  return null;
}

function detectTechnology(title: string, desc: string, titleEs?: string | null): string | null {
  const titleCombined = `${title || ''} ${titleEs || ''}`.trim();
  if (titleCombined) {
    const fromTitle = matchSingleTechnology(titleCombined);
    if (fromTitle) return fromTitle;
  }
  return desc ? matchSingleTechnology(desc) : null;
}

async function getRelatedBlogPost(title: string, desc: string, isRemote: boolean) {
  const posts = await getBlogPosts();
  const text = `${title} ${desc}`.toLowerCase();
  
  if (text.includes('react')) {
    const p = posts.find(post => post.slug === 'como-superar-entrevista-tecnica-react');
    if (p) return p;
  }
  if (text.includes('java')) {
    const p = posts.find(post => post.slug === 'guia-superar-entrevista-tecnica-java-spring-boot');
    if (p) return p;
  }
  if (text.includes('python')) {
    const p = posts.find(post => post.slug === 'salario-python-espana-2026');
    if (p) return p;
  }
  if (text.includes('backend') || text.includes('node') || text.includes('django') || text.includes('spring')) {
    const p = posts.find(post => post.slug === 'tecnologias-backend-mas-demandadas-espana-2026');
    if (p) return p;
  }
  if (text.includes('data') || text.includes('inteligencia artificial') || text.includes('machine learning') || text.includes(' ia ') || text.includes(' ai ')) {
    const p = posts.find(post => post.slug === 'trabajo-data-scientist-inteligencia-artificial');
    if (p) return p;
  }

  if (isRemote) {
    const p = posts.find(post => post.slug === 'trabajo-remoto-programadores-espana');
    if (p) return p;
  }

  return posts.find(post => post.slug === 'como-optimizar-cv-programador-filtros-ats') || posts[0] || null;
}

type Props = {
  params: Promise<{ id: string }>;
  searchParams?: Promise<{ [key: string]: string | string[] | undefined }>;
}

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const resolvedParams = await params;
  const resolvedSearchParams = await searchParams;
  const idParam = resolvedParams.id;
  const numericId = getNumericId(idParam);

  const isValidId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(numericId) || /^\d+$/.test(numericId);
  if (!isValidId) {
    notFound();
  }

  const job = await getJob(numericId);
  if (!job) {
    return {
      title: 'Oferta no encontrada',
      robots: { index: false, follow: false }
    };
  }

  try {
    const lang = resolvedSearchParams?.lang === 'en' ? 'en' : 'es';
    const isEnglish = lang === 'en';

    const displayTitle = isEnglish ? job.title : (job.title_es || job.title);
    const displayDesc = isEnglish ? job.description_snippet : (job.description_snippet_es || job.description_snippet);
    const isOld = (Date.now() - new Date(job.created_at).getTime()) > 45 * 24 * 60 * 60 * 1000;
    const isExpired = !job.is_active || isOld;
    const expiredAnchorMs = job.updated_at ? new Date(job.updated_at).getTime() : Date.now();
    const hoursSinceExpired = isExpired ? (Date.now() - expiredAnchorMs) / (1000 * 60 * 60) : 0;
    // Primeras 48h tras expirar mantiene index=true para que Googlebot procese validThrough pasado + URL_DELETED; luego noindex, follow
    const allowIndex = !isExpired || hoursSinceExpired <= 48;

    const locLower = `${job.location || ''} ${displayTitle || ''}`.toLowerCase();
    const isRemote = /remoto|remote|teletrabajo|worldwide/.test(locLower);
    const isHybrid = !isRemote && /h[ií]brido|hybrid/.test(locLower);
    const modality = isEnglish
      ? (isRemote ? 'Remote' : isHybrid ? 'Hybrid' : 'On-site')
      : (isRemote ? 'Remoto' : isHybrid ? 'Híbrido' : 'Presencial');

    const rawMin = job.salary_min ? Math.round(Number(job.salary_min)) : null;
    const rawMax = job.salary_max ? Math.round(Number(job.salary_max)) : null;
    const curUpper = String(job.salary_currency || 'EUR').trim().toUpperCase();
    const curSymbol = curUpper === 'USD' || curUpper === '$' ? '$' : curUpper === 'GBP' || curUpper === '£' ? '£' : '€';
    const formatK = (v: number) => (v >= 1000 ? `${Math.round(v / 1000)}k` : `${v}`);
    let salaryShort = '';
    let salaryFull = '';
    if (rawMin && rawMax && rawMax > rawMin) {
      salaryShort = `${formatK(rawMin)}-${formatK(rawMax)}${curSymbol}`;
      salaryFull = `${rawMin.toLocaleString('es-ES')}${curSymbol} - ${rawMax.toLocaleString('es-ES')}${curSymbol}/año`;
    } else if (rawMin && rawMin > 0) {
      salaryShort = `${formatK(rawMin)}${curSymbol}`;
      salaryFull = `${rawMin.toLocaleString('es-ES')}${curSymbol}/año`;
    } else if (job.salary && !/consultar|no especificado|a convenir|n\/a/i.test(String(job.salary))) {
      salaryShort = String(job.salary).trim().slice(0, 22);
      salaryFull = String(job.salary).trim();
    }

    const now = new Date();
    const mes = now.toLocaleDateString(isEnglish ? 'en-US' : 'es-ES', { month: 'long' });
    const mesCap = mes.charAt(0).toUpperCase() + mes.slice(1);
    const anio = now.getFullYear();
    const cleanCity = (job.location || (isEnglish ? 'Spain' : 'España')).split(',')[0].trim();
    const snippetClean = (displayDesc || '').replace(/\s+/g, ' ').trim().substring(0, 95);

    const titulo = isExpired
      ? (isEnglish ? `[Closed] ${displayTitle} in ${cleanCity}` : `[Cerrada] ${displayTitle} en ${cleanCity}`)
      : salaryShort
        ? (isEnglish
            ? `${displayTitle} at ${job.company} (${salaryShort} · ${modality}) | ${cleanCity}`
            : `${displayTitle} en ${job.company} (${salaryShort} · ${modality}) | ${cleanCity}`)
        : (isEnglish
            ? `${displayTitle} at ${job.company} · ${modality} in ${cleanCity} [${mesCap} ${anio}]`
            : `${displayTitle} en ${job.company} · ${modality} en ${cleanCity} [${mesCap} ${anio}]`);

    const desc = isExpired
      ? (isEnglish
          ? `This ${displayTitle} position at ${job.company} has closed. Explore similar active IT jobs in ${cleanCity}.`
          : `La vacante de ${displayTitle} en ${job.company} ya se ha cerrado. Explora ofertas activas similares en ${cleanCity}.`)
      : salaryFull
        ? (isEnglish
            ? `💼 Active role: ${displayTitle} at ${job.company} (${cleanCity}). 💰 Salary: ${salaryFull}. Mode: ${modality}. ${snippetClean}... Apply today!`
            : `💼 Vacante activa: ${displayTitle} en ${job.company} (${cleanCity}). 💰 Sueldo: ${salaryFull}. Modalidad: ${modality}. ${snippetClean}... ¡Postúlate hoy!`)
        : (isEnglish
            ? `💼 Verified role: ${displayTitle} at ${job.company} (${cleanCity}). Mode: ${modality}. ${snippetClean}... Check requirements & apply.`
            : `💼 Oferta verificada de ${displayTitle} en ${job.company} (${cleanCity}). Modalidad: ${modality}. ${snippetClean}... Consulta requisitos e inscríbete.`);

    const correctSlug = getJobSlug(job);
    const canonicalUrl = `${BASE_URL}/job/${correctSlug}`;

    return {
      title: isEnglish ? { absolute: `${titulo} | IT Job Portal` } : titulo,
      description: desc,
      alternates: {
        canonical: canonicalUrl,
        languages: {
          'es-ES': canonicalUrl,
          'x-default': canonicalUrl,
        },
        types: {
          'application/rss+xml': `${BASE_URL}/feed.xml`,
        },
      },
      robots: {
        index: allowIndex,
        follow: true,
      },
      openGraph: {
        title: titulo,
        description: desc,
        url: canonicalUrl,
        siteName: 'Portal Trabajo IT',
        locale: isEnglish ? 'en_US' : 'es_ES',
        type: 'website',
        images: [
          {
            url: `${BASE_URL}/job/${correctSlug}/opengraph-image`,
            width: 1200,
            height: 630,
            alt: `Oferta de empleo: ${titulo}`,
          },
        ],
      },
      twitter: {
        card: 'summary_large_image',
        title: titulo,
        description: desc,
        images: [`${BASE_URL}/job/${correctSlug}/opengraph-image`],
      },
    };
  } catch (e) {
    return { title: 'Portal de Empleo' };
  }
}

const getJobShared = unstable_cache(
  async (id: string) => {
    if (!process.env.DATABASE_URL && !process.env.DB_PROXY_URL && !process.env.MYSQL_USER) return null;
    const client = await pool.connect();
    try {
      const res = await client.query(
        "SELECT * FROM jobs WHERE id = $1 AND COALESCE(moderation_status, 'auto_scraper') NOT IN ('pending_ai', 'flagged_ai', 'manual_rejected')",
        [id]
      );
      const job = res.rows[0] ? normalizeJobEntities(res.rows[0]) : null;
      return job;
    } catch (error) {
      console.error('Error cargando oferta:', error);
      return null;
    } finally {
      client.release();
    }
  },
  ['job-detail-v1'],
  { revalidate: 600, tags: ['jobs:list'] }
);

const getJob = cache(async (id: string) => getJobShared(id));

const SIMILAR_STOP_WORDS = new Set([
  'senior', 'junior', 'lead', 'staff', 'principal', 'mid', 'sr', 'jr',
  'developer', 'engineer', 'desarrollador', 'ingeniero', 'programador',
  'specialist', 'tecnico', 'técnico', 'full', 'stack', 'remoto', 'remote',
  'para', 'con', 'en', 'de', 'el', 'la', 'los', 'las', 'and', 'or',
]);

const SHORT_SIMILAR_TECHS = new Set(['go', 'ai', 'ia', 'js', 'ts', 'qa', 'ui', 'ux']);

const getSimilarJobsShared = unstable_cache(
  async (currentId: string, category: string, title: string, tech: string, limit: number) => {
    if (!process.env.DATABASE_URL && !process.env.DB_PROXY_URL && !process.env.MYSQL_USER) return [];
    const client = await pool.connect();
    try {
      let sql = "SELECT id, title, title_es, company, location, salary, salary_min, salary_max, salary_currency, work_mode, skills_json, created_at";
      const params: (string | number)[] = [currentId];
      let paramIndex = 2;

      const techLow = (tech || '').trim().toLowerCase();
      if (techLow) {
        if (SHORT_SIMILAR_TECHS.has(techLow)) {
          const rx = `(^|[^a-z0-9])${techLow}([^a-z0-9]|$)`;
          sql += `, (CASE WHEN LOWER(title) REGEXP $${paramIndex} OR JSON_CONTAINS(COALESCE(skills_json, JSON_ARRAY()), JSON_QUOTE($${paramIndex + 1})) THEN 2 WHEN LOWER(COALESCE(description_snippet, '')) REGEXP $${paramIndex} THEN 1 ELSE 0 END) as relevance`;
          params.push(rx, techLow);
          paramIndex += 2;
        } else {
          const techFilter = `%${techLow}%`;
          sql += `, (CASE WHEN LOWER(title) LIKE LOWER($${paramIndex}) OR JSON_CONTAINS(COALESCE(skills_json, JSON_ARRAY()), JSON_QUOTE($${paramIndex + 1})) THEN 2 WHEN LOWER(COALESCE(description_snippet, '')) LIKE LOWER($${paramIndex}) THEN 1 ELSE 0 END) as relevance`;
          params.push(techFilter, techLow);
          paramIndex += 2;
        }
      } else {
        sql += ", 0 as relevance";
      }

      sql += " FROM jobs WHERE id != $1 AND is_active = TRUE AND COALESCE(moderation_status, 'auto_scraper') NOT IN ('pending_ai', 'flagged_ai', 'manual_rejected') AND created_at >= DATE_SUB(NOW(), INTERVAL 45 DAY) AND LOWER(COALESCE(category, '')) != 'otros' AND LOWER(COALESCE(location, '')) NOT LIKE '%united states%'";

      if (category && category.toLowerCase() !== 'otros') {
        sql += ` AND category = $${paramIndex}`;
        params.push(category);
        paramIndex++;
      } else {
        const meaningfulWord = title
          .replace(/[^\p{L}0-9+#.]/gu, ' ')
          .split(/\s+/)
          .map((w) => w.trim())
          .find((w) => w.length > 2 && !SIMILAR_STOP_WORDS.has(w.toLowerCase()));
        if (meaningfulWord) {
          sql += ` AND LOWER(title) LIKE LOWER($${paramIndex})`;
          params.push(`%${meaningfulWord}%`);
          paramIndex++;
        }
      }

      if (techLow) {
        sql += " ORDER BY relevance DESC, created_at DESC";
      } else {
        sql += " ORDER BY created_at DESC";
      }

      sql += ` LIMIT $${paramIndex}`;
      params.push(limit);

      const res = await client.query(sql, params);
      return res.rows;
    } catch (error) {
      console.error('Error cargando ofertas similares:', error);
      return [];
    } finally {
      client.release();
    }
  },
  ['job-similar-v1'],
  { revalidate: 600, tags: ['jobs-similar', 'jobs:list'] }
);

async function getSimilarJobs(currentId: string, category: string | null, title: string, tech: string | null, limit: number = 3) {
  return getSimilarJobsShared(currentId, category || '', title || '', tech || '', limit);
}

function parseSalarySchema(salaryStr: string | null | undefined): any {
  if (!salaryStr) return null;
  const trimmed = salaryStr.trim();
  if (!trimmed || /^(consultar|sin especificar)$/i.test(trimmed)) return null;

  const lower = trimmed.toLowerCase();

  let currency = 'EUR';
  if (/(\$|usd|dólar|dolar|dollar)/.test(lower)) currency = 'USD';
  else if (/(£|gbp|libra|pound)/.test(lower)) currency = 'GBP';

  // BUG-012: Normalizar sufijos 'k' (40k, 45.5k, 45,5k), decimales (,50/.50) y separadores de miles (40.000 / 100,000)
  let normalized = lower.replace(/(\d+)[.,](\d{1,2})\s*k\b/g, (_, a, b) =>
    String(Math.round(parseFloat(`${a}.${b}`) * 1000))
  );
  normalized = normalized.replace(/(\d+)\s*k\b/g, '$1000');
  normalized = normalized.replace(/(?<=\d)[.,]\d{2}(?!\d)/g, '');
  normalized = normalized.replace(/(?<=\d)[.,](?=\d{3}\b)/g, '');

  const numbers = normalized.match(/\d+/g);
  if (!numbers || numbers.length === 0) return null;

  const parsedNums = numbers.map((n) => parseInt(n, 10)).filter((n) => !Number.isNaN(n) && n > 0);
  if (parsedNums.length === 0) return null;

  let unitText = 'YEAR';
  if (/(\/h\b|por hora|per hour|hourly|\/hora)/.test(lower)) {
    unitText = 'HOUR';
  } else if (/(\/d\b|\/día|\/dia|por día|por dia|per day|daily)/.test(lower)) {
    unitText = 'DAY';
  } else if (/(mes|mensual|month|monthly|\/m\b)/.test(lower) || parsedNums[0] < 6000) {
    unitText = 'MONTH';
  }

  const minBound = unitText === 'HOUR' ? 8 : unitText === 'DAY' ? 50 : 100;
  const maxBound = unitText === 'HOUR' ? 500 : unitText === 'DAY' ? 5000 : 1000000;

  if (parsedNums.length >= 2) {
    const minVal = Math.min(parsedNums[0], parsedNums[1]);
    const maxVal = Math.max(parsedNums[0], parsedNums[1]);

    if (minVal < minBound || maxVal > maxBound) return null;

    return {
      '@type': 'MonetaryAmount',
      currency,
      value: {
        '@type': 'QuantitativeValue',
        minValue: minVal,
        maxValue: maxVal,
        unitText,
      },
    };
  } else {
    const val = parsedNums[0];
    if (val < minBound || val > maxBound) return null;

    return {
      '@type': 'MonetaryAmount',
      currency,
      value: {
        '@type': 'QuantitativeValue',
        value: val,
        unitText,
      },
    };
  }
}

export default async function JobPage({ params, searchParams }: Props) {
  const resolvedParams = await params;
  const resolvedSearchParams = await searchParams;
  
  const idParam = resolvedParams.id;
  const numericId = getNumericId(idParam);

  const isValidId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(numericId) || /^\d+$/.test(numericId);
  if (!isValidId) {
    notFound();
  }

  const job = await getJob(numericId);

  if (!job) {
    try {
      const tombRes = await pool.query(
        'SELECT action, redirect_path FROM expired_jobs_tombstones WHERE job_id = $1 LIMIT 1',
        [numericId]
      );
      const tomb = tombRes.rows?.[0];
      const tombRedirect = typeof tomb?.redirect_path === 'string' ? tomb.redirect_path.trim() : '';
      if (tomb?.action === '301' && /^\/(?!\/)[a-zA-Z0-9/_-]{1,200}$/.test(tombRedirect)) {
        permanentRedirect(tombRedirect);
      }
    } catch {
      // Si la tabla aún no existe o falla, continuar al 404 estándar
    }
    notFound();
  }

  const ageMs = Date.now() - new Date(job.created_at).getTime();
  const ageDays = ageMs / (1000 * 60 * 60 * 24);
  const isOld = ageDays >= 45;
  const isExpired = !job.is_active || isOld;
  const expiredAnchorMs = job.updated_at ? new Date(job.updated_at).getTime() : Date.now();
  const hoursSinceExpired = isExpired ? (Date.now() - expiredAnchorMs) / (1000 * 60 * 60) : 0;
  const shouldEmitJobPostingJsonLd = shouldEmitJobPostingSchema(job, { isExpired, hoursSinceExpired });

  const correctSlug = getJobSlug(job);
  const lang = resolvedSearchParams?.lang === 'en' ? 'en' : 'es';
  const isEnglish = lang === 'en';

  // Redirección permanente solo cuando la URL carece de slug descriptivo (/job/<id>);
  // si ya trae un slug antiguo (p.ej. antes de traducir title_es o normalizar .net), servimos 200 con canonical.
  if (!isExpired && idParam === numericId && idParam !== correctSlug) {
    const queryStr = isEnglish ? '?lang=en' : '';
    permanentRedirect(`/job/${correctSlug}${queryStr}`);
  }

  const detectedTec = detectTechnology(job.title, job.description_snippet || '', job.title_es);
  const tecLabel = detectedTec ? (DISPLAY_NAMES[detectedTec] || detectedTec) : null;
  const detectedTechChips = extractJobTechs(job);

  const fetchCompanyRating = async () => {
    if (!job.company || job.company === 'Desconocida') return null;
    const companySlug = slugify(job.company);
    if (!companySlug) return null;
    const client = await pool.connect();
    try {
      let res;
      try {
        res = await client.query(
          "SELECT AVG(rating) as avg_rating, COUNT(id) as total_reviews FROM company_reviews WHERE company_slug = $1 AND (is_hidden IS NULL OR is_hidden = FALSE)",
          [companySlug]
        );
      } catch (qErr: any) {
        // R3-M01-017: solo fallback sin is_hidden si la columna realmente no existe (errno 1054)
        if (Number(qErr?.errno) === 1054 || qErr?.code === 'ER_BAD_FIELD_ERROR') {
          res = await client.query(
            "SELECT AVG(rating) as avg_rating, COUNT(id) as total_reviews FROM company_reviews WHERE company_slug = $1",
            [companySlug]
          );
        } else {
          throw qErr;
        }
      }
      if (res.rows[0] && res.rows[0].total_reviews > 0) {
        return {
          ratingValue: parseFloat(res.rows[0].avg_rating).toFixed(1),
          reviewCount: parseInt(res.rows[0].total_reviews, 10),
        };
      }
    } catch (e) {
      console.error('Error fetching company rating:', e);
    } finally {
      client.release();
    }
    return null;
  };

  const fetchCompanyRecord = async (): Promise<CompanySchemaRecord | null> => {
    if (!job.company || job.company === 'Desconocida') return null;
    const companySlug = slugify(job.company);
    const client = await pool.connect();
    try {
      if (job.company_id) {
        const byId = await client.query(
          "SELECT canonical_name, domain, logo_url FROM companies WHERE id = $1 LIMIT 1",
          [job.company_id]
        );
        if (byId.rows?.[0]) return byId.rows[0];
      }
      const res = await client.query(
        "SELECT canonical_name, domain, logo_url FROM companies WHERE slug = $1 LIMIT 1",
        [companySlug]
      );
      return res.rows?.[0] ?? null;
    } catch {
      return null;
    } finally {
      client.release();
    }
  };

  const textForInference = `${job.title} ${job.location || ''} ${job.description_snippet || ''}`.toLowerCase();
  const isRemoteText = textForInference.includes('remoto') || textForInference.includes('teletrabajo') || textForInference.includes('remote');
  const cleanLocationEarly = job.location ? job.location.toLowerCase().trim() : '';
  const isRemoteLocEarly = cleanLocationEarly.includes('remoto') || cleanLocationEarly.includes('teletrabajo') || cleanLocationEarly.includes('remote');
  const hasLinkError = resolvedSearchParams?.link_error === '1';
  const rawCityPartEarly = (job.location || '').split(',')[0].split('(')[0].split('/')[0].trim();
  const parsedCitySlugEarly = slugify(rawCityPartEarly);
  const locationSlugEarly = isRemoteLocEarly ? 'remoto' : (parsedCitySlugEarly && !/^[0-9a-f]{4}$/i.test(parsedCitySlugEarly) ? parsedCitySlugEarly : 'espana');
  const rawLocationSectorSlug = detectedTec
    ? (isRemoteLocEarly ? `${detectedTec}-remoto` : (CITIES.includes(locationSlugEarly) ? `${detectedTec}-en-${locationSlugEarly}` : null))
    : null;
  const categorySlugEarly = detectedTec ? slugify(detectedTec) : slugify(job.category && job.category !== 'General' ? job.category : 'tecnologia');
  const breadcrumbCitySlugEarly = parsedCitySlugEarly ? `${categorySlugEarly}-en-${parsedCitySlugEarly}` : null;
  const slugsToCheck = Array.from(
    new Set([rawLocationSectorSlug, detectedTec, categorySlugEarly, breadcrumbCitySlugEarly].filter((s): s is string => Boolean(s)))
  );

  // FUNC-038 + M01-041 + M01-030 + R3-M01-022: Paralelizar consultas en un único Promise.all (1 query batch de slugs indexables)
  const [similarJobs, reactions, companyRating, companyRecord, indexableLocSet, relatedBlogPost, liveBenchmarks] = await Promise.all([
    getSimilarJobs(numericId, job.category, job.title, detectedTec, 6),
    getJobReactions(job.id),
    fetchCompanyRating(),
    fetchCompanyRecord(),
    slugsToCheck.length > 0 ? getIndexableSectorSlugsSet(slugsToCheck) : Promise.resolve(null),
    getRelatedBlogPost(job.title, job.description_snippet || '', isRemoteText),
    detectedTec ? getCachedStackSalaryBenchmarks([detectedTec]) : Promise.resolve([]),
  ]);

  const hasTitleTranslation = Boolean(
    !isEnglish &&
    job.title_es &&
    job.title_es.trim() &&
    job.title_es.trim() !== job.title.trim()
  );
  const hasBodyTranslation = Boolean(
    !isEnglish &&
    job.description_snippet_es &&
    job.description_snippet_es.trim() &&
    job.description_snippet_es.trim() !== (job.description_snippet || '').trim()
  );
  const looksSpanishText = (text: string) =>
    /[áéíóúüñ¿¡]|\b(ingenier[oa]|desarrollador[a]?|programador[a]?|arquitect[oa]|analista|oferta|empresa|remoto|h[íi]brido|espa[ñn]a|datos|sistemas|ciberseguridad|especialista|t[ée]cnic[oa])\b/i.test(text);
  const hasTranslation =
    (hasTitleTranslation && !looksSpanishText(job.title || '')) ||
    (hasBodyTranslation && !looksSpanishText(job.description_snippet || ''));
  const displayTitle = isEnglish ? job.title : (job.title_es || job.title);
  const displayDesc = isEnglish ? job.description_snippet : (job.description_snippet_es || job.description_snippet);

  const sourceLabel = extractJobSource(job.description_snippet);

  const locationSlug = locationSlugEarly;
  const isRemoteLoc = isRemoteLocEarly;
  
  const queryParam = isEnglish ? '?lang=en' : '';
  const sectorPrefix = isEnglish ? '/en/trabajos' : '/trabajos';
  const sectorUrl = detectedTec && (!indexableLocSet || indexableLocSet.has(detectedTec))
    ? `${sectorPrefix}/${detectedTec}`
    : null;
  const sectorLocationUrl = rawLocationSectorSlug && (!indexableLocSet || indexableLocSet.has(rawLocationSectorSlug))
    ? `${sectorPrefix}/${rawLocationSectorSlug}`
    : null;

  const isRemote = isRemoteText;
  const employmentTypes = inferEmploymentTypes(textForInference);

  const datePosted = new Date(job.created_at);
  const validThroughDate = isExpired
    ? new Date(Math.min(Date.now() - 3600_000, expiredAnchorMs))
    : new Date(datePosted.getTime() + 45 * 24 * 60 * 60 * 1000);

  // R3-M01-011: acotar baseSalaryObj a rango anual válido [12000, 300000] para YEAR
  let baseSalaryObj = null;
  if (job.salary_min || job.salary_max) {
    const minVal = job.salary_min ? Math.round(parseFloat(job.salary_min.toString())) : null;
    const maxVal = job.salary_max ? Math.round(parseFloat(job.salary_max.toString())) : null;
    const currency = job.salary_currency || 'EUR';

    if (minVal && maxVal && minVal >= 12000 && maxVal <= 300000 && maxVal >= minVal) {
      baseSalaryObj = {
        "@type": "MonetaryAmount",
        "currency": currency,
        "value": {
          "@type": "QuantitativeValue",
          "minValue": minVal,
          "maxValue": maxVal,
          "unitText": "YEAR"
        }
      };
    } else if ((minVal || maxVal) && (minVal || maxVal)! >= 12000 && (minVal || maxVal)! <= 300000) {
      baseSalaryObj = {
        "@type": "MonetaryAmount",
        "currency": currency,
        "value": {
          "@type": "QuantitativeValue",
          "value": minVal || maxVal,
          "unitText": "YEAR"
        }
      };
    }
  }
  
  if (!baseSalaryObj) {
    baseSalaryObj = parseSalarySchema(job.salary);
  }

  let countryCode = 'ES';
  const cleanLocationForLd = job.location ? job.location.toLowerCase().trim() : '';
  const isGlobalSource = ['weworkremotely', 'remotive', 'himalayas', 'python.org', 'workingnomads', 'remoteok', 'remote ok'].includes(sourceLabel.toLowerCase());
  const sourcePolicy = getJobSourcePolicy(job);
  const externalSourceRel = job.is_featured
    ? 'sponsored noopener noreferrer'
    : sourcePolicy.requireRelNofollow
      ? 'nofollow noopener noreferrer'
      : 'noopener';
  const externalSourceReferrer = !sourcePolicy.requireRelNofollow
    ? 'strict-origin-when-cross-origin'
    : 'no-referrer';
  const safeDirectSourceUrl = getSafeRedirectUrl(job.url_source, '#');
  const mentionsSpain = cleanLocationForLd.includes('spain') || cleanLocationForLd.includes('españa') || cleanLocationForLd.includes('madrid') || cleanLocationForLd.includes('barcelona');

  if (cleanLocationForLd.includes('usa') || cleanLocationForLd.includes('united states') || cleanLocationForLd.includes('eeuu') || cleanLocationForLd.includes('ee.uu.')) {
    countryCode = 'US';
  } else if (cleanLocationForLd.includes('germany') || cleanLocationForLd.includes('alemania')) {
    countryCode = 'DE';
  } else if (cleanLocationForLd.includes('united kingdom') || cleanLocationForLd.includes('uk') || cleanLocationForLd.includes('reino unido') || cleanLocationForLd.includes('london')) {
    countryCode = 'GB';
  } else if (cleanLocationForLd.includes('canada')) {
    countryCode = 'CA';
  } else if (cleanLocationForLd.includes('france') || cleanLocationForLd.includes('francia')) {
    countryCode = 'FR';
  } else if (cleanLocationForLd.includes('netherlands') || cleanLocationForLd.includes('holanda') || cleanLocationForLd.includes('países bajos')) {
    countryCode = 'NL';
  } else if (cleanLocationForLd.includes('portugal')) {
    countryCode = 'PT';
  } else if (cleanLocationForLd.includes('italy') || cleanLocationForLd.includes('italia')) {
    countryCode = 'IT';
  } else if (cleanLocationForLd.includes('argentina')) {
    countryCode = 'AR';
  } else if (cleanLocationForLd.includes('mexico') || cleanLocationForLd.includes('méxico')) {
    countryCode = 'MX';
  } else if (cleanLocationForLd.includes('colombia')) {
    countryCode = 'CO';
  } else if (cleanLocationForLd.includes('chile')) {
    countryCode = 'CL';
  } else if (isGlobalSource && !mentionsSpain) {
    countryCode = 'US';
  }

  const isWorldwide = cleanLocationForLd.includes('worldwide') || cleanLocationForLd.includes('global') || cleanLocationForLd.includes('anywhere') || cleanLocationForLd.includes('todo el mundo');

  const hiringOrgName = companyRecord?.canonical_name ||
    ((job.company && job.company !== 'Desconocida')
      ? job.company
      : (sourceLabel && sourceLabel !== 'Internet' ? sourceLabel : 'Portal Trabajo IT'));

  const jsonLd = shouldEmitJobPostingJsonLd
    ? buildJobPostingJsonLd({
        job,
        companyRecord,
        companyRating,
        baseSalaryObj,
        employmentTypes,
        tecLabel,
        sourceLabel,
        countryCode,
        isWorldwide,
        isEnglish,
        validThroughDate,
      })
    : null;

  const canonicalCityHubs = new Set(['madrid', 'barcelona', 'valencia', 'malaga', 'sevilla', 'bilbao', 'zaragoza']);
  const primaryCityName = (job.location || (isEnglish ? 'Spain' : 'España')).split(',')[0].trim();
  const primaryCitySlug = slugify(primaryCityName);
  const categoryLabel = detectedTec
    ? detectedTec.charAt(0).toUpperCase() + detectedTec.slice(1)
    : (job.category && job.category !== 'General' ? job.category : (isEnglish ? 'Tech' : 'Tecnología'));
  const categorySlug = detectedTec ? slugify(detectedTec) : slugify(categoryLabel);

  const candidateBreadcrumbCitySlug = primaryCitySlug ? `${categorySlug}-en-${primaryCitySlug}` : null;
  const isCityPseoIndexable = Boolean(
    candidateBreadcrumbCitySlug && indexableLocSet && indexableLocSet.has(candidateBreadcrumbCitySlug)
  );
  const isCategoryIndexable = Boolean(categorySlug && (!indexableLocSet || indexableLocSet.has(categorySlug)));
  const cityHref = isWorldwide || primaryCitySlug === 'remoto'
    ? `/trabajo-remoto${queryParam}`
    : canonicalCityHubs.has(primaryCitySlug)
      ? `/trabajo-${primaryCitySlug}${queryParam}`
      : isCityPseoIndexable
        ? `/trabajos/${candidateBreadcrumbCitySlug}${queryParam}`
        : `/?location=${encodeURIComponent(primaryCityName)}${isEnglish ? '&lang=en' : ''}`;

  const breadcrumbItems: Array<{ label: string; href?: string }> = [
    { label: isEnglish ? 'Home' : 'Inicio', href: isEnglish ? '/?lang=en' : '/' },
    { label: isEnglish ? 'Jobs' : 'Ofertas', href: `/trabajos/informatica-tecnologia${queryParam}` },
    isCategoryIndexable ? { label: categoryLabel, href: `/trabajos/${categorySlug}${queryParam}` } : { label: categoryLabel },
    { label: isWorldwide ? (isEnglish ? 'Remote' : 'Remoto') : primaryCityName, href: cityHref },
    { label: displayTitle },
  ];

  const faqSalaryInfo = formatSalaryEur(job, { isEnglish });
  const faqJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    'mainEntity': [
      {
        '@type': 'Question',
        'name': isEnglish 
          ? `Are there vacancies for ${displayTitle} at ${hiringOrgName} currently?`
          : `¿Hay vacantes de ${displayTitle} en ${hiringOrgName} actualmente?`,
        'acceptedAnswer': {
          '@type': 'Answer',
          'text': isEnglish 
            ? `Yes, the job offer for ${displayTitle} at ${hiringOrgName} is available and active on our portal.`
            : `Sí, la oferta para ${displayTitle} en ${hiringOrgName} está disponible y activa en nuestro portal.`
        }
      },
      {
        '@type': 'Question',
        'name': isEnglish 
          ? `What is the salary for the position of ${displayTitle}?`
          : `¿Cuál es el salario para el puesto de ${displayTitle}?`,
        'acceptedAnswer': {
          '@type': 'Answer',
          'text': isEnglish 
            ? `The salary for this job offer is ${faqSalaryInfo.isKnown ? faqSalaryInfo.text : 'to be negotiated directly with the hiring company'}.`
            : `El salario para esta oferta de empleo es de ${faqSalaryInfo.isKnown ? faqSalaryInfo.text : 'a consultar directamente con la empresa contratante'}.`
        }
      },
      {
        '@type': 'Question',
        'name': isEnglish 
          ? `Where is the job located for ${displayTitle}?`
          : `¿Dónde está ubicado el puesto de trabajo de ${displayTitle}?`,
        'acceptedAnswer': {
          '@type': 'Answer',
          'text': isEnglish 
            ? `The job is located in ${job.location || 'remote (telecommuting)'}.`
            : `El empleo está ubicado en ${job.location || 'remoto (teletrabajo)'}.`
        }
      },
      {
        '@type': 'Question',
        'name': isEnglish
          ? `How can I apply for this position at ${hiringOrgName}?`
          : `¿Cómo puedo inscribirme a esta oferta en ${hiringOrgName}?`,
        'acceptedAnswer': {
          '@type': 'Answer',
          'text': isEnglish
            ? `Click on the 'Apply for Job' button to access the candidacy form and send your resume directly.`
            : `Haz clic en el botón 'Solicitar Empleo' para acceder al proceso de candidaturas e inscribirte directamente.`
        }
      }
    ]
  };

  // VideoObject schema disabled due to lack of actual video ID in database (avoiding Google penalty for mock URLs)
  const videoJsonLd: any = null;

  const { text: displaySalary, isKnown: hasKnownSalary } = formatSalaryEur(job, { isEnglish, includePeriod: true });
  const liveStackBench = liveBenchmarks?.[0];
  const hasLiveBench = Boolean(liveStackBench && liveStackBench.source === 'db' && liveStackBench.sampleCount >= 5);
  const benchmarkP50 = hasLiveBench
    ? liveStackBench!.p50
    : ((detectedTec && TECH_DETAILS[detectedTec]?.baseAvg) || 42000);
  const benchmarkP25 = hasLiveBench ? liveStackBench!.p25 : Math.round(benchmarkP50 * 0.72);
  const benchmarkP75 = hasLiveBench ? liveStackBench!.p75 : Math.round(benchmarkP50 * 1.38);
  const jobMidSalary = extractAnnualSalaryEur(job, { minEur: 8000, maxEur: 250000 });
  const currencyUpper = String(job.salary_currency || '').trim().toUpperCase();
  const isNonEurSalary = Boolean(currencyUpper && currencyUpper !== 'EUR' && currencyUpper !== '€');

  const modalityLabel = isEnglish
    ? isRemote
      ? '100% Remote'
      : textForInference.includes('híbrido') || textForInference.includes('hybrid')
        ? 'Hybrid'
        : 'On-site'
    : isRemote
      ? '100% Remoto'
      : textForInference.includes('híbrido') || textForInference.includes('hybrid')
        ? 'Híbrido'
        : 'Presencial';

  const contractLabel = employmentTypes.includes('CONTRACTOR')
    ? 'Freelance / B2B'
    : employmentTypes.includes('INTERNSHIP')
      ? isEnglish ? 'Internship' : 'Prácticas'
      : employmentTypes.includes('PART_TIME')
        ? isEnglish ? 'Part-time' : 'Media jornada'
        : isEnglish ? 'Full-time' : 'Indefinido / Completa';

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] pt-[calc(var(--nav)+24px)] pb-24 sm:pb-[var(--padb)]">
      <RecentlyViewedTracker job={{ id: job.id, title: displayTitle, company: job.company, location: job.location, salary: job.salary }} />
      {shouldEmitJobPostingJsonLd && jsonLd && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLdString(jsonLd) }} />
      )}
      {!isExpired && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLdString(faqJsonLd) }} />
      )}
      {videoJsonLd && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLdString(videoJsonLd) }} />
      )}

      <div className="wrap space-y-6">
        <Breadcrumbs items={breadcrumbItems} />

        <div className="flex flex-wrap justify-between items-center gap-3">
          <Link href={isEnglish ? '/?lang=en' : '/'} className="link-arrow text-[14px] text-[var(--text-secondary)] min-h-[44px]">
            {isEnglish ? '← Back to search' : '← Volver al buscador'}
          </Link>

          <ShareButton title={displayTitle} company={job.company} />
        </div>

        {hasLinkError && (
          <div
            role="alert"
            className="p-4 rounded-[var(--r-lg)] border border-[var(--border-featured)] bg-[var(--status-amber-tint)] flex flex-wrap items-center justify-between gap-3 text-[14px] text-[var(--text-primary)]"
          >
            <span>
              {isEnglish
                ? 'We could not validate the external destination right now (temporary DNS/network error). Please try again or report the link.'
                : 'No pudimos validar el enlace externo ahora mismo (error DNS/red temporal). Puedes reintentarlo o avisar si está roto.'}
            </span>
            <ReportBrokenLinkButton jobId={job.id} lang={lang} />
          </div>
        )}

        {isExpired && (
          <div className="space-y-4">
            <div className="p-5 rounded-[var(--r-lg)] border border-[var(--border-featured)] bg-[var(--status-amber-tint)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3.5">
                <svg className="w-5 h-5 text-[var(--status-amber)] shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.75" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                </svg>
                <div>
                  <h2 className="font-medium text-[16px] text-[var(--text-primary)] m-0">
                    {isEnglish
                      ? `This ${displayTitle} offer at ${hiringOrgName} has closed`
                      : `Esta oferta de ${displayTitle} en ${hiringOrgName} ya se ha cerrado`}
                  </h2>
                  <p className="text-[14px] text-[var(--text-secondary)] mt-1 leading-relaxed m-0">
                    {isEnglish
                      ? 'Below you can apply to similar active vacancies available today.'
                      : 'A continuación tienes vacantes activas similares disponibles hoy para postularte.'}
                  </p>
                </div>
              </div>
              {(sectorLocationUrl || sectorUrl) && (
                <Link
                  href={sectorLocationUrl || sectorUrl || '/'}
                  className="btn-primary shrink-0 text-[14px]"
                >
                  {isEnglish
                    ? `See active ${tecLabel || 'IT'} jobs →`
                    : `Ver ofertas activas de ${tecLabel || 'IT'} →`}
                </Link>
              )}
            </div>

            {similarJobs && similarJobs.length > 0 && (
              <div className="space-y-3">
                <h3 className="text-[16px] font-medium text-[var(--text-primary)] m-0">
                  {isEnglish ? 'Active similar positions available today' : 'Ofertas activas similares disponibles hoy'}
                </h3>
                <div className="grid grid-cols-1 gap-3">
                  {similarJobs.slice(0, 3).map((simJob: any) => {
                    const simSlug = getJobSlug(simJob);
                    const simUrl = `/job/${simSlug}${queryParam}`;
                    const displaySimTitle = isEnglish ? simJob.title : (simJob.title_es || simJob.title);
                    const simSalaryInfo = formatSalaryEur(simJob);
                    return (
                      <div key={`expired-top-${simJob.id}`} className="relative group ledger-card ledger-card-interactive p-4 flex flex-col sm:flex-row justify-between sm:items-center gap-3">
                        <div className="min-w-0 flex-1">
                          <Link href={simUrl} className="after:absolute after:inset-0 font-medium text-[15px] text-[var(--text-primary)] group-hover:text-[var(--accent-primary)] transition-colors line-clamp-1">
                            {displaySimTitle}
                          </Link>
                          <p className="text-[14px] text-[var(--text-secondary)] mt-0.5 flex flex-wrap items-center gap-x-2 m-0">
                            <span className="font-medium text-[var(--text-primary)]">{simJob.company}</span>
                            <span aria-hidden="true">·</span>
                            <span>{simJob.location}</span>
                            {simSalaryInfo.isKnown && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono tabular-nums text-[13px] text-[var(--status-emerald)]">{simSalaryInfo.text}</span>
                              </>
                            )}
                          </p>
                        </div>
                        <span aria-hidden="true" className="shrink-0 text-[14px] font-medium text-[var(--accent-primary)]">
                          {isEnglish ? 'View role →' : 'Ver oferta →'}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* COL 1–8: Cuerpo Principal del Expediente */}
          <div className="lg:col-span-8 space-y-6">
            {/* Cabecera del Expediente */}
            <header className="ledger-card p-6 md:p-8 space-y-5">
              <div className="flex items-start gap-4">
                <CompanyLogo company={job.company} size={16} />
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {hasTranslation && (
                      <span
                        className="inline-flex items-center font-mono text-[13px] bg-[var(--bg-subtle)] text-[var(--text-secondary)] px-2.5 py-0.5 rounded-[var(--r-sm)] border border-[var(--border-subtle)] font-medium"
                        title={`Título original: ${job.title}`}
                      >
                        Traducido
                      </span>
                    )}
                    {Boolean(job.is_featured) && (
                      <span className="inline-flex items-center font-mono text-[13px] bg-[var(--status-amber-tint)] text-[var(--status-amber)] px-2.5 py-0.5 rounded-[var(--r-sm)] border border-[var(--border-featured)] font-medium">
                        {isEnglish ? 'Featured' : 'Destacada'}
                      </span>
                    )}
                  </div>

                  <h1 className="text-[26px] md:text-[32px] font-medium leading-[1.15] tracking-[-0.025em] text-[var(--text-primary)] [overflow-wrap:anywhere] m-0">
                    {displayTitle}
                  </h1>

                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[14px] text-[var(--text-secondary)]">
                    {job.company && job.company !== 'Desconocida' ? (
                      <Link
                        href={`/empresas/${slugify(job.company)}${queryParam}`}
                        className="font-medium text-[var(--text-primary)] hover:text-[var(--accent-primary)] underline-offset-2 hover:underline"
                        title={`Ver todas las ofertas de ${job.company}`}
                      >
                        {job.company}
                      </Link>
                    ) : (
                      <span className="font-medium text-[var(--text-primary)]">{job.company || 'Desconocida'}</span>
                    )}
                    {companyRating && (
                      <span className="font-mono tabular-nums text-[13px] text-[var(--status-amber)]">
                        · {companyRating.ratingValue}/5 ({companyRating.reviewCount})
                      </span>
                    )}
                    <span className="text-[var(--text-muted)]" aria-hidden="true">·</span>
                    <span>{job.location}</span>
                    <span className="text-[var(--text-muted)]" aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums text-[13px] text-[var(--text-muted)]">
                      {new Date(job.created_at).toLocaleDateString(isEnglish ? 'en-GB' : 'es-ES')}
                    </span>
                  </div>
                </div>
              </div>

              {/* Signature Move: Salary Context Bar */}
              <div className="pt-5 border-t border-[var(--border-subtle)] space-y-2">
                <SalaryPercentileBar
                  p25={benchmarkP25}
                  p50={benchmarkP50}
                  p75={benchmarkP75}
                  jobSalary={jobMidSalary}
                  label={
                    tecLabel
                      ? isEnglish
                        ? `Salary context · ${tecLabel} in Spain${hasLiveBench ? ` (n=${liveStackBench!.sampleCount} · 90d)` : ' (editorial ref.)'}`
                        : `Contexto salarial · ${tecLabel} en España${hasLiveBench ? ` (n=${liveStackBench!.sampleCount} · 90d)` : ' (ref. editorial)'}`
                      : isEnglish
                        ? 'Salary context · IT Market in Spain'
                        : 'Contexto salarial · Mercado IT en España'
                  }
                  isEnglish={isEnglish}
                />
                {isNonEurSalary && jobMidSalary && (
                  <p className="font-mono text-[13px] text-[var(--text-muted)] m-0">
                    {isEnglish
                      ? `Estimated conversion from ${currencyUpper}: ~${jobMidSalary.toLocaleString('en-US')} EUR/year against Spanish IT benchmarks.`
                      : `Conversión orientativa desde ${currencyUpper}: ≈ ${jobMidSalary.toLocaleString('es-ES')} €/año sobre la referencia del mercado en España.`}
                  </p>
                )}
              </div>
            </header>

            {/* UX-013: Acciones principales visibles antes de descripción y bloques patrocinados en móvil */}
            <div className="lg:hidden ledger-card p-5 space-y-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <span className="block font-mono text-[13px] text-[var(--text-muted)]">
                    {isEnglish ? 'Offered compensation' : 'Salario ofertado'}
                  </span>
                  <p
                    className={`font-mono tabular-nums text-[19px] font-medium m-0 ${
                      hasKnownSalary ? 'text-[var(--status-emerald)]' : 'text-[var(--text-primary)]'
                    }`}
                  >
                    {hasKnownSalary ? displaySalary : (isEnglish ? 'Negotiable with company' : 'Consultar con la empresa')}
                  </p>
                </div>
                <span className="font-mono text-[13px] text-[var(--text-secondary)]">
                  {modalityLabel}
                </span>
              </div>

              <ApplyButton
                url={job.url_source}
                company={job.company}
                title={displayTitle}
                lang={lang}
                jobId={job.id}
                detectedTech={detectedTec}
                modalRole="trigger"
              />

              <div className="flex flex-wrap items-center gap-2">
                <SaveJobButton job={job} variant="detail" />
                <CompareJobButton job={job} />
              </div>

              <ReactionButton jobId={job.id} initialLikes={reactions.likes} initialDislikes={reactions.dislikes} />
            </div>

            {/* Descripción técnica */}
            <article className="ledger-card p-6 md:p-8 space-y-6">
              <h2 className="text-[20px] font-medium tracking-[-0.02em] text-[var(--text-primary)] m-0">
                {isEnglish ? 'Job description' : 'Descripción del puesto'}
              </h2>

              <div className="job-description measure text-[16px] leading-[1.65] text-[var(--text-secondary)]">
                {displayDesc ? (
                  <SafeHtml as="div" className="m-0" html={autoLinkDescription(displayDesc, isEnglish)} />
                ) : (
                  <p className="whitespace-pre-line m-0">
                    {isEnglish ? 'View details on original website.' : 'Ver detalles en la web original.'}
                  </p>
                )}
                {hasBodyTranslation && (
                  <p className="text-[13px] text-[var(--text-muted)] mt-6 border-t border-[var(--border-subtle)] pt-3 flex flex-wrap items-center gap-2">
                    <span>Oferta traducida automáticamente al español.</span>
                    <a
                      href={safeDirectSourceUrl}
                      target="_blank"
                      rel={externalSourceRel}
                      referrerPolicy={externalSourceReferrer}
                      className="text-[var(--accent-primary)] hover:underline font-medium"
                    >
                      Ver original →
                    </a>
                  </p>
                )}
              </div>

              {detectedTechChips.length > 0 && (
                <div className="pt-4 border-t border-[var(--border-subtle)] space-y-2.5">
                  <span className="font-mono text-[13px] font-medium text-[var(--text-muted)] block">
                    {isEnglish ? 'Tech stack' : 'Stack tecnológico'}
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {detectedTechChips.map((chip) => (
                      <Link
                        key={chip.query}
                        href={`/trabajos/${chip.query}${queryParam}`}
                        className="min-h-[38px] inline-flex items-center px-3 py-1 rounded-[var(--r-sm)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)] font-mono text-[13px] text-[var(--text-secondary)] hover:text-[var(--accent-primary)] hover:border-[var(--border-accent)] transition-colors"
                      >
                        {chip.label}
                      </Link>
                    ))}
                  </div>
                </div>
              )}

              <AdBanner variant="inline" />

              {relatedBlogPost && (
                <div className="p-5 bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded-[var(--r-lg)] flex flex-col md:flex-row items-center gap-5">
                  <div className="relative w-full md:w-44 h-32 md:h-28 rounded-[var(--r-md)] overflow-hidden shrink-0 bg-[var(--bg-subtle)] border border-[var(--border-subtle)]">
                    <Image
                      src={`/blog/${relatedBlogPost.slug}/opengraph-image`}
                      alt={relatedBlogPost.title}
                      fill
                      className="object-cover"
                      sizes="(max-width: 768px) 100vw, 176px"
                    />
                  </div>
                  <div className="flex-1 text-left">
                    <span className="font-mono text-[13px] font-medium text-[var(--accent-primary)] block mb-1">
                      {isEnglish ? 'Recommended guide' : 'Guía recomendada'}
                    </span>
                    <h3 className="text-[17px] font-medium text-[var(--text-primary)] leading-snug mb-1 m-0">
                      {relatedBlogPost.title}
                    </h3>
                    <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed mb-3 line-clamp-2 m-0">
                      {relatedBlogPost.excerpt}
                    </p>
                    <Link
                      href={`/blog/${relatedBlogPost.slug}${queryParam}`}
                      className="link-arrow text-[14px] text-[var(--accent-primary)]"
                    >
                      {isEnglish ? 'Read practical guide →' : 'Leer guía práctica →'}
                    </Link>
                  </div>
                </div>
              )}

              {/* Recursos relacionados */}
              <div className="p-5 bg-[var(--bg-canvas)] rounded-[var(--r-lg)] border border-[var(--border-subtle)] space-y-3">
                <span className="font-mono text-[13px] font-medium text-[var(--text-muted)] block">
                  {isEnglish ? 'Related resources' : 'Recursos relacionados'}
                </span>
                <div className="flex flex-wrap gap-2 text-[13px] font-medium">
                  {job.company && job.company !== 'Desconocida' && (
                    <Link
                      href={`/empresas/${slugify(job.company)}${queryParam}`}
                      className="min-h-[44px] inline-flex items-center px-3 py-1.5 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-[var(--r-sm)] text-[var(--text-secondary)] hover:text-[var(--accent-primary)] hover:border-[var(--border-accent)] transition-colors"
                    >
                      {isEnglish ? `All ${job.company} jobs` : `Ofertas de ${job.company}`}
                    </Link>
                  )}
                  {detectedTec && tecLabel && (
                    <>
                      {sectorUrl && (
                      <Link
                        href={sectorUrl}
                        className="min-h-[44px] inline-flex items-center px-3 py-1.5 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-[var(--r-sm)] text-[var(--text-secondary)] hover:text-[var(--accent-primary)] hover:border-[var(--border-accent)] transition-colors"
                      >
                        {isEnglish ? `Jobs for ${tecLabel}` : `Ofertas de ${tecLabel}`}
                      </Link>
                      )}
                      {sectorLocationUrl && (
                        <Link
                          href={sectorLocationUrl}
                          className="min-h-[44px] inline-flex items-center px-3 py-1.5 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-[var(--r-sm)] text-[var(--text-secondary)] hover:text-[var(--accent-primary)] hover:border-[var(--border-accent)] transition-colors"
                        >
                          {tecLabel} {isRemoteLoc ? (isEnglish ? 'remote' : 'en remoto') : (isEnglish ? `in ${job.location}` : `en ${job.location}`)}
                        </Link>
                      )}
                      {Boolean(TECH_DETAILS[detectedTec]) && (
                        <Link
                          href={`/salarios/${detectedTec}${queryParam}`}
                          className="min-h-[44px] inline-flex items-center px-3 py-1.5 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-[var(--r-sm)] text-[var(--text-secondary)] hover:text-[var(--accent-primary)] hover:border-[var(--border-accent)] transition-colors"
                        >
                          {isEnglish ? `${tecLabel} Salaries` : `Salarios de ${tecLabel}`}
                        </Link>
                      )}
                      {ALL_INTERVIEW_TECHS.some((t) => t.slug === detectedTec) && (
                        <Link
                          href={`/entrevistas/${detectedTec}${queryParam}`}
                          className="min-h-[44px] inline-flex items-center px-3 py-1.5 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-[var(--r-sm)] text-[var(--text-secondary)] hover:text-[var(--accent-primary)] hover:border-[var(--border-accent)] transition-colors"
                        >
                          {isEnglish ? `${tecLabel} Interviews` : `Entrevistas ${tecLabel}`}
                        </Link>
                      )}
                      {GLOSSARY_TERMS.some((t) => t.slug === detectedTec) && (
                        <Link
                          href={`/glosario/${detectedTec}${queryParam}`}
                          className="min-h-[44px] inline-flex items-center px-3 py-1.5 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-[var(--r-sm)] text-[var(--text-secondary)] hover:text-[var(--accent-primary)] hover:border-[var(--border-accent)] transition-colors"
                        >
                          {isEnglish ? `${tecLabel} Glossary` : `Glosario ${tecLabel}`}
                        </Link>
                      )}
                    </>
                  )}
                </div>
              </div>

              <CourseAffiliate title={job.title} />
              <AmazonBooksWidget contextTitle={job.title} lang={lang} />

                {/* Bloque de fuente y canal DSA */}
              <div className="p-5 rounded-[var(--r-lg)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] space-y-3">
                <p className="text-[14px] text-[var(--text-primary)] font-medium m-0">
                  {isEnglish ? (
                    <>Indexed from <strong>{sourceLabel}</strong></>
                  ) : (
                    <>Oferta indexada desde <strong>{sourceLabel}</strong></>
                  )}
                </p>
                <p className="text-[13px] text-[var(--text-secondary)] m-0">
                  {isEnglish
                    ? 'Portal Trabajo IT aggregates verified tech roles. Applications are completed on the official source platform.'
                    : 'Portal Trabajo IT actúa como agregador técnico. La candidatura se formaliza directamente en la plataforma oficial de origen.'}
                </p>
                {safeDirectSourceUrl !== '#' && (
                  <p className="text-[13px] m-0">
                    <a
                      href={safeDirectSourceUrl}
                      target="_blank"
                      rel={externalSourceRel}
                      referrerPolicy={externalSourceReferrer}
                      className="text-[var(--accent-primary)] hover:underline font-medium"
                    >
                      {isEnglish
                        ? `View original listing on ${sourceLabel} →`
                        : `Ver publicación original en ${sourceLabel} →`}
                    </a>
                  </p>
                )}
                <div className="pt-2 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-3 text-[13px]">
                    <Link
                      href={`/contacto?motivo=retirada-dsa&job_id=${job.id}${isEnglish ? '&lang=en' : ''}`}
                      className="text-[var(--text-muted)] hover:text-[var(--accent-primary)] underline transition-colors"
                    >
                      {isEnglish ? 'Employer or source platform? Request verified removal or update' : '¿Eres el empleador o la fuente? Solicitar retirada o actualización verificada'}
                    </Link>
                    <span className="font-mono text-[12px] text-[var(--text-muted)] select-all">
                      (contacto@portalempleoit.com)
                    </span>
                  </div>
                  <ReportBrokenLinkButton jobId={job.id} lang={lang} />
                </div>
              </div>

              <AdBanner variant="multiplex" />
            </article>

            {/* Preguntas frecuentes (adaptadas cuando la vacante está cerrada) */}
            {!isExpired ? (
              <section className="ledger-card p-6 md:p-8 space-y-4">
                <h2 className="text-[20px] font-medium tracking-[-0.02em] text-[var(--text-primary)] m-0">
                  {isEnglish ? 'Frequently asked questions' : 'Preguntas frecuentes sobre esta vacante'}
                </h2>
                <div className="space-y-3">
                  {faqJsonLd.mainEntity.map((faq: any, idx: number) => (
                    <div key={idx} className="p-4 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
                      <h3 className="text-[15px] font-medium text-[var(--text-primary)] mb-1.5 flex items-start gap-2 m-0">
                        <span className="font-mono text-[var(--accent-primary)]">Q.</span>
                        <span>{faq.name}</span>
                      </h3>
                      <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed pl-6 m-0">
                        {faq.acceptedAnswer.text}
                      </p>
                    </div>
                  ))}
                </div>
              </section>
            ) : (
              <section className="ledger-card p-6 md:p-8 space-y-3 border-[var(--border-strong)]">
                <h2 className="text-[18px] font-medium tracking-[-0.02em] text-[var(--text-primary)] m-0">
                  {isEnglish ? 'Status of this vacancy' : 'Estado de esta vacante'}
                </h2>
                <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed m-0">
                  {isEnglish
                    ? `This selection process for ${displayTitle} at ${job.company} has closed and is no longer accepting applications. Browse open similar roles below.`
                    : `El proceso de selección para ${displayTitle} en ${job.company} ha finalizado y no admite nuevas candidaturas. Explora vacantes activas similares justo debajo.`}
                </p>
              </section>
            )}

            {/* Ofertas similares */}
            {similarJobs && similarJobs.length > 0 && (
              <section className="space-y-4">
                <h2 className="text-[20px] font-medium tracking-[-0.02em] text-[var(--text-primary)] m-0">
                  {isEnglish ? 'Similar open roles' : 'Vacantes similares abiertas'}
                </h2>
                <div className="grid grid-cols-1 gap-3.5">
                  {similarJobs.map((simJob: any) => {
                    const simSlug = getJobSlug(simJob);
                    const simUrl = `/job/${simSlug}${queryParam}`;
                    const displaySimTitle = isEnglish ? simJob.title : (simJob.title_es || simJob.title);
                    const simSalaryInfo = formatSalaryEur(simJob);
                    return (
                      <div key={simJob.id} className="relative group ledger-card ledger-card-interactive p-5 flex flex-col sm:flex-row justify-between sm:items-center gap-4">
                        <div className="min-w-0 flex-1">
                          <Link href={simUrl} className="after:absolute after:inset-0 font-medium text-[16px] text-[var(--text-primary)] group-hover:text-[var(--accent-primary)] transition-colors line-clamp-1">
                            {displaySimTitle}
                          </Link>
                          <p className="text-[14px] text-[var(--text-secondary)] mt-1 flex flex-wrap items-center gap-x-2 m-0">
                            <span className="font-medium text-[var(--text-primary)]">{simJob.company}</span>
                            <span className="text-[var(--text-muted)]" aria-hidden="true">·</span>
                            <span>{simJob.location}</span>
                            {simSalaryInfo.isKnown && (
                              <>
                                <span className="text-[var(--text-muted)]" aria-hidden="true">·</span>
                                <span className="font-mono tabular-nums text-[13px] text-[var(--status-emerald)]">{simSalaryInfo.text}</span>
                              </>
                            )}
                          </p>
                        </div>
                        <span
                          aria-hidden="true"
                          className="shrink-0 text-[14px] font-medium text-[var(--text-muted)] group-hover:text-[var(--accent-primary)] transition-colors"
                        >
                          {isEnglish ? 'View role →' : 'Ver oferta →'}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}
          </div>

          {/* COL 9–12: Rail Sticky de Candidatura */}
          <aside className="lg:col-span-4 space-y-5 lg:sticky lg:top-[88px]">
            <div className="hidden lg:block ledger-card p-6 space-y-5">
              <div>
                <span className="block font-mono text-[13px] text-[var(--text-muted)] mb-1">
                  {isEnglish ? 'Offered compensation' : 'Salario ofertado'}
                </span>
                <p
                  className={`font-mono tabular-nums text-[20px] font-medium m-0 ${
                    hasKnownSalary ? 'text-[var(--status-emerald)]' : 'text-[var(--text-primary)]'
                  }`}
                >
                  {hasKnownSalary ? displaySalary : (isEnglish ? 'Negotiable with company' : 'Consultar con la empresa')}
                </p>
                {isNonEurSalary && jobMidSalary && (
                  <p className="font-mono text-[13px] text-[var(--text-muted)] mt-1 mb-0">
                    ≈ {jobMidSalary.toLocaleString(isEnglish ? 'en-US' : 'es-ES')} €/año ({currencyUpper})
                  </p>
                )}
              </div>

              <ApplyButton
                url={job.url_source}
                company={job.company}
                title={displayTitle}
                lang={lang}
                jobId={job.id}
                detectedTech={detectedTec}
                modalRole="trigger"
              />

              <div className="flex flex-wrap items-center gap-2">
                <SaveJobButton job={job} variant="detail" />
                <CompareJobButton job={job} />
              </div>

              <ReactionButton jobId={job.id} initialLikes={reactions.likes} initialDislikes={reactions.dislikes} />

              {/* Ficha técnica (<dl>) */}
              <dl className="pt-4 border-t border-[var(--border-subtle)] space-y-2.5 text-[14px] m-0">
                <div className="flex justify-between gap-3">
                  <dt className="text-[var(--text-muted)]">{isEnglish ? 'Modality' : 'Modalidad'}</dt>
                  <dd className="font-medium text-[var(--text-primary)] m-0 text-right">{modalityLabel}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-[var(--text-muted)]">{isEnglish ? 'Contract' : 'Contrato'}</dt>
                  <dd className="font-medium text-[var(--text-primary)] m-0 text-right">{contractLabel}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-[var(--text-muted)]">{isEnglish ? 'Location' : 'Ubicación'}</dt>
                  <dd className="font-medium text-[var(--text-primary)] m-0 text-right truncate max-w-[180px]" title={job.location}>
                    {job.location}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-[var(--text-muted)]">{isEnglish ? 'Source' : 'Fuente'}</dt>
                  <dd className="font-mono text-[13px] text-[var(--text-primary)] m-0 text-right">{sourceLabel}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-[var(--text-muted)]">{isEnglish ? 'Published' : 'Publicado'}</dt>
                  <dd className="font-mono tabular-nums text-[13px] text-[var(--text-primary)] m-0 text-right">
                    {new Date(job.created_at).toLocaleDateString(isEnglish ? 'en-GB' : 'es-ES')}
                  </dd>
                </div>
                {job.seniority_level && (
                  <div className="flex justify-between gap-3">
                    <dt className="text-[var(--text-muted)]">{isEnglish ? 'Seniority' : 'Nivel'}</dt>
                    <dd className="font-medium text-[var(--text-primary)] m-0 text-right capitalize">
                      {job.seniority_level}
                    </dd>
                  </div>
                )}
                {(() => {
                  const verifyTs = job.last_link_check_at || job.last_seen_at;
                  if (!verifyTs || Number(job.link_fail_count || 0) > 0) return null;
                  const ageH = Math.round((Date.now() - new Date(verifyTs).getTime()) / (1000 * 60 * 60));
                  if (!Number.isFinite(ageH) || ageH < 0 || ageH > 72) return null;
                  const label = ageH < 1
                    ? (isEnglish ? 'Verified <1h ago' : 'Verificado <1h')
                    : (isEnglish ? `Verified ${ageH}h ago` : `Verificado hace ${ageH}h`);
                  return (
                    <div className="flex justify-between gap-3">
                      <dt className="text-[var(--text-muted)]">{isEnglish ? 'Link status' : 'Enlace'}</dt>
                      <dd className="font-mono text-[13px] text-[var(--status-emerald)] m-0 text-right">
                        {label}
                      </dd>
                    </div>
                  );
                })()}
              </dl>
            </div>

            <SubscribeForm
              location={job.location || 'España'}
              defaultTech={detectedTec || undefined}
              defaultLocation={isRemote ? 'remoto' : undefined}
            />
            <PushSubscribe />
            <ReferralWidget lang={lang} />
            <AdBanner variant="sidebar" enableRefresh={true} />
          </aside>
        </div>

        {/* Enlaces de Interlinking Popular */}
        <section className="pt-8 border-t border-[var(--border-subtle)] space-y-4">
          <h3 className="font-mono text-[13px] font-medium text-[var(--text-muted)] m-0">
            {isEnglish ? 'Most searched IT jobs' : 'Empleos IT más buscados'}
          </h3>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-6 text-[14px] text-[var(--text-secondary)]">
            <div>
              <h4 className="font-medium text-[var(--text-primary)] mb-2 text-[14px]">{isEnglish ? 'Core Technologies' : 'Tecnologías principales'}</h4>
              <ul className="space-y-2 list-none p-0 m-0">
                <li><Link href={`/trabajos/react${queryParam}`} className="hover:text-[var(--accent-primary)] hover:underline">{isEnglish ? 'React Jobs' : 'Ofertas de React'}</Link></li>
                <li><Link href={`/trabajos/node${queryParam}`} className="hover:text-[var(--accent-primary)] hover:underline">{isEnglish ? 'Node.js Jobs' : 'Ofertas de Node.js'}</Link></li>
                <li><Link href={`/trabajos/python${queryParam}`} className="hover:text-[var(--accent-primary)] hover:underline">{isEnglish ? 'Python Jobs' : 'Ofertas de Python'}</Link></li>
                <li><Link href={`/trabajos/java${queryParam}`} className="hover:text-[var(--accent-primary)] hover:underline">{isEnglish ? 'Java Jobs' : 'Ofertas de Java'}</Link></li>
              </ul>
            </div>
            <div>
              <h4 className="font-medium text-[var(--text-primary)] mb-2 text-[14px]">{isEnglish ? 'Infrastructure & DevOps' : 'Infraestructura y DevOps'}</h4>
              <ul className="space-y-2 list-none p-0 m-0">
                <li><Link href={`/trabajos/aws${queryParam}`} className="hover:text-[var(--accent-primary)] hover:underline">{isEnglish ? 'AWS Jobs' : 'Ofertas de AWS'}</Link></li>
                <li><Link href={`/trabajos/docker${queryParam}`} className="hover:text-[var(--accent-primary)] hover:underline">{isEnglish ? 'Docker Jobs' : 'Ofertas de Docker'}</Link></li>
                <li><Link href={`/trabajos/kubernetes${queryParam}`} className="hover:text-[var(--accent-primary)] hover:underline">{isEnglish ? 'Kubernetes Jobs' : 'Ofertas de Kubernetes'}</Link></li>
                <li><Link href={`/trabajos/cloud${queryParam}`} className="hover:text-[var(--accent-primary)] hover:underline">{isEnglish ? 'Cloud Jobs' : 'Ofertas de Cloud'}</Link></li>
              </ul>
            </div>
            <div>
              <h4 className="font-medium text-[var(--text-primary)] mb-2 text-[14px]">{isEnglish ? 'Jobs by Location' : 'Empleos por ubicación'}</h4>
              <ul className="space-y-2 list-none p-0 m-0">
                <li><Link href={`/trabajo-remoto${queryParam}`} className="hover:text-[var(--accent-primary)] hover:underline">{isEnglish ? '100% Remote Jobs' : 'Trabajo 100% remoto'}</Link></li>
                <li><Link href={`/trabajo-madrid${queryParam}`} className="hover:text-[var(--accent-primary)] hover:underline">{isEnglish ? 'Jobs in Madrid' : 'Trabajo en Madrid'}</Link></li>
                <li><Link href={`/trabajo-barcelona${queryParam}`} className="hover:text-[var(--accent-primary)] hover:underline">{isEnglish ? 'Jobs in Barcelona' : 'Trabajo en Barcelona'}</Link></li>
                <li><Link href={`/trabajo-valencia${queryParam}`} className="hover:text-[var(--accent-primary)] hover:underline">{isEnglish ? 'Jobs in Valencia' : 'Trabajo en Valencia'}</Link></li>
              </ul>
            </div>
            <div>
              <h4 className="font-medium text-[var(--text-primary)] mb-2 text-[14px]">{isEnglish ? 'Other Links' : 'Otros enlaces'}</h4>
              <ul className="space-y-2 list-none p-0 m-0">
                <li><Link href={`/salarios${queryParam}`} className="hover:text-[var(--accent-primary)] hover:underline font-medium text-[var(--accent-primary)]">{isEnglish ? 'IT Salary Calculator' : 'Calculadora de salarios IT'}</Link></li>
                <li><Link href={`/empresas${queryParam}`} className="hover:text-[var(--accent-primary)] hover:underline">{isEnglish ? 'Company Directory' : 'Directorio de empresas'}</Link></li>
                <li><Link href={`/blog${queryParam}`} className="hover:text-[var(--accent-primary)] hover:underline">{isEnglish ? 'Career Advice (Blog)' : 'Guías de carrera (Blog)'}</Link></li>
                <li><Link href={`/login${queryParam}`} rel="nofollow" className="hover:text-[var(--accent-primary)] hover:underline">{isEnglish ? 'Register as Candidate' : 'Registrarme como candidato'}</Link></li>
              </ul>
            </div>
          </div>
        </section>

        <StickyDesktopAd />
      </div>

      {/* Barra fija inferior en móvil (<640px) */}
      <nav
        aria-label={isEnglish ? 'Quick job actions' : 'Acciones rápidas de candidatura'}
        className="fixed bottom-0 inset-x-0 z-[55] sm:hidden bg-[var(--bg-surface)] border-t border-[var(--border-subtle)] px-4 py-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))] flex items-center gap-2.5 shadow-[var(--shadow-overlay)]"
        style={{ bottom: 'var(--bottom-sticky-offset, 0px)' }}
      >
        <div className="flex-1 min-w-0">
          <ApplyButton
            url={job.url_source}
            company={job.company}
            title={displayTitle}
            lang={lang}
            jobId={job.id}
            detectedTech={detectedTec}
            modalRole="trigger"
          />
        </div>
        <SaveJobButton job={job} variant="card" />
      </nav>
      <ApplyButton
        url={job.url_source}
        company={job.company}
        title={displayTitle}
        lang={lang}
        jobId={job.id}
        detectedTech={detectedTec}
        modalRole="host-only"
      />
    </main>
  );
}
