import pool from "@/lib/db";
import JobCard from "@/components/JobCard";
import SubscribeForm from "@/components/SubscribeForm";
import AdBanner from "@/components/AdBanner";
import Breadcrumbs from "@/components/Breadcrumbs";
import StickyDesktopAd from "@/components/StickyDesktopAd";
import Link from "next/link";
import { cache } from "react";
import { Metadata } from "next";
import { notFound } from "next/navigation";
import ShareButton from "@/components/ShareButton";
import { BASE_URL, safeJsonLdString } from "@/lib/constants";
import { getJobSlug, slugify } from "@/lib/slug";
import { extractAnnualSalaryEur } from "@/lib/salary";
import {
  EXCLUDED_COMPANY_CATEGORIES,
  MIN_JOBS_FOR_INDEX_CATEGORY,
  MIN_JOBS_FOR_INDEX_COMPANY,
  pluralizeEs,
} from "@/lib/seoThresholds";
import { escapeLikePattern } from "@/lib/sqlUtils";
import { isRemoteJobRow } from "@/lib/salarios";
import CompanyReviewForm from "@/components/CompanyReviewForm";
import ReportReviewModal from "@/components/ReportReviewModal";
import CompanyLogo from "@/components/CompanyLogo";
import VerifiedBadge from "@/components/VerifiedBadge";
import SalaryPercentileBar from "@/components/SalaryPercentileBar";
import { resolveCanonicalJobsSlug, resolveTechTaxonomy } from "@/lib/techTaxonomy";
import { getCompanyReviews } from "@/app/actions";

export const revalidate = 3600; // Cache de 1 hora (ISR)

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
  salary_min?: number | null;
  salary_max?: number | null;
  salary_currency?: string | null;
  work_mode?: string | null;
  is_featured?: boolean | number | null;
  title_es?: string | null;
}

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
};

function getTechJobsSlug(techName: string): string {
  const tax = resolveTechTaxonomy(techName);
  if (tax) return resolveCanonicalJobsSlug(tax.canonicalSlug);
  const lower = techName.trim().toLowerCase();
  if (lower === 'spring boot') return 'java';
  return 'informatica-tecnologia';
}

const categorySlugMap: Record<string, string> = {
  'backend': 'Backend',
  'frontend': 'Frontend',
  'data-ai': 'Data & AI',
  'cloud-devops': 'Cloud & DevOps',
  'mobile': 'Mobile',
  'otros': 'Otros'
};

const categoryNamesEs: Record<string, string> = {
  'backend': 'Backend',
  'frontend': 'Frontend',
  'data-ai': 'Datos e Inteligencia Artificial',
  'cloud-devops': 'Cloud y DevOps',
  'mobile': 'Móviles',
  'otros': 'Otros Roles'
};

const categoryNamesEn: Record<string, string> = {
  'backend': 'Backend',
  'frontend': 'Frontend',
  'data-ai': 'Data and AI',
  'cloud-devops': 'Cloud and DevOps',
  'mobile': 'Mobile',
  'otros': 'Other Roles'
};

interface CompanyMeta {
  canonicalName: string | null;
  domain: string | null;
  logoUrl: string | null;
  verified: boolean;
  industry: string | null;
  headquarters: string | null;
}

const getCompanyOverview = cache(async (companySlug: string) => {
  const client = await pool.connect();
  try {
    let matchedCompany: string | null = null;
    const meta: CompanyMeta = {
      canonicalName: null,
      domain: null,
      logoUrl: null,
      verified: false,
      industry: null,
      headquarters: null,
    };

    try {
      const compRes = await client.query(
        `SELECT canonical_name AS name, domain, logo_url, verified, industry, headquarters
         FROM companies
         WHERE slug = $1
         LIMIT 1`,
        [companySlug]
      );
      if (compRes.rows.length > 0 && compRes.rows[0].name) {
        const row = compRes.rows[0];
        matchedCompany = row.name;
        meta.canonicalName = row.name;
        meta.domain = row.domain || null;
        meta.logoUrl = row.logo_url || null;
        meta.verified = Boolean(row.verified);
        meta.industry = row.industry || null;
        meta.headquarters = row.headquarters || null;
      }
    } catch {
      try {
        const compResFallback = await client.query(
          "SELECT canonical_name AS name FROM companies WHERE slug = $1 LIMIT 1",
          [companySlug]
        );
        if (compResFallback.rows.length > 0 && compResFallback.rows[0].name) {
          matchedCompany = compResFallback.rows[0].name;
          meta.canonicalName = matchedCompany;
        }
      } catch { }
    }

    let slimRows: Job[] = [];
    if (!matchedCompany) {
      try {
        const slugRes = await client.query(
          `SELECT id, title, title_es, company, location, url_source, category, created_at, salary, salary_min, salary_max, salary_currency, work_mode, is_featured
           FROM jobs
           WHERE is_active = TRUE
             AND (moderation_status IS NULL OR moderation_status NOT IN ('pending_ai','flagged_ai','manual_rejected'))
             AND company_slug = $1
           ORDER BY created_at DESC
           LIMIT 500`,
          [companySlug]
        );
        if (slugRes.rows && slugRes.rows.length > 0) {
          slimRows = slugRes.rows as Job[];
          matchedCompany = slugRes.rows[0].company;
        }
      } catch { }
    }

    // R3-M05-013: Sin fallback full-scan SELECT DISTINCT company sobre jobs ante tráfico 404/bots
    if (!matchedCompany) {
      return { matchedCompany: null, meta, allJobs: [] as Job[] };
    }

    if (slimRows.length === 0) {
      const res = await client.query(
        `SELECT id, title, title_es, company, location, url_source, category, created_at, salary, salary_min, salary_max, salary_currency, work_mode, is_featured
         FROM jobs
         WHERE is_active = TRUE
           AND (moderation_status IS NULL OR moderation_status NOT IN ('pending_ai','flagged_ai','manual_rejected'))
           AND LOWER(company) = LOWER($1)
         ORDER BY created_at DESC
         LIMIT 500`,
        [matchedCompany]
      );
      slimRows = res.rows as Job[];
    }

    return { matchedCompany, meta, allJobs: slimRows };
  } catch (error) {
    console.error("Error cargando ofertas de la empresa:", error);
    return { matchedCompany: null, meta: { canonicalName: null, domain: null, logoUrl: null, verified: false, industry: null, headquarters: null }, allJobs: [] as Job[] };
  } finally {
    client.release();
  }
});

async function getCompanyPagedJobs(
  matchedCompany: string,
  page: number,
  cityFilter: string,
  remoteOnly: boolean
): Promise<{ jobs: Job[]; filteredTotal: number }> {
  const client = await pool.connect();
  try {
    const conditions = [
      "is_active = TRUE",
      "(moderation_status IS NULL OR moderation_status NOT IN ('pending_ai','flagged_ai','manual_rejected'))",
      "LOWER(company) = LOWER($1)",
    ];
    const params: any[] = [matchedCompany];

    if (remoteOnly) {
      conditions.push("(work_mode = 'remote' OR LOWER(COALESCE(location, '')) LIKE '%remoto%' OR LOWER(COALESCE(location, '')) LIKE '%teletrabajo%' OR LOWER(COALESCE(location, '')) LIKE '%remote%')");
    }
    if (cityFilter) {
      params.push(`%${escapeLikePattern(cityFilter.toLowerCase())}%`);
      conditions.push(`LOWER(COALESCE(location, '')) LIKE $${params.length} ESCAPE '\\\\'`);
    }

    const whereClause = conditions.join(' AND ');
    const countSql = `SELECT COUNT(*) AS cnt FROM jobs WHERE ${whereClause}`;
    const countRes = await client.query(countSql, params);
    const filteredTotal = Number(countRes.rows[0]?.cnt || 0);

    const limit = 20;
    const offset = (Math.max(1, page) - 1) * limit;
    const dataParams = [...params, limit, offset];
    const jobsSql =
      `SELECT id, title, title_es, company, location, url_source, description_snippet, category, created_at, salary, salary_min, salary_max, salary_currency, work_mode, is_featured
       FROM jobs
       WHERE ${whereClause}
       ORDER BY created_at DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
    const res = await client.query(jobsSql, dataParams);

    return { jobs: res.rows as Job[], filteredTotal };
  } catch (error) {
    console.error("Error paginando ofertas de empresa:", error);
    return { jobs: [], filteredTotal: 0 };
  } finally {
    client.release();
  }
}

function calculateCompanyStats(jobs: Job[]) {
  let countWithSalary = 0;
  let sumSalary = 0;
  let remoteCount = 0;
  const salaries: number[] = [];

  for (const job of jobs) {
    if (isRemoteJobRow(job)) {
      remoteCount++;
    }

    const eur = extractAnnualSalaryEur(job, { minEur: 12000, maxEur: 180000 });
    if (eur !== null) {
      sumSalary += eur;
      countWithSalary++;
      salaries.push(eur);
    }
  }

  salaries.sort((a, b) => a - b);
  const averageSalary = countWithSalary > 0 ? Math.round(sumSalary / countWithSalary) : null;
  const medianSalary = salaries.length > 0 ? salaries[Math.floor(salaries.length / 2)] : null;
  const p25 = salaries.length >= 3 ? salaries[Math.floor(salaries.length * 0.25)] : null;
  const p75 = salaries.length >= 3 ? salaries[Math.floor(salaries.length * 0.75)] : null;
  const remoteRatio = jobs.length > 0 ? Math.round((remoteCount / jobs.length) * 100) : 0;
  const transparencyPct = jobs.length > 0 ? Math.round((countWithSalary / jobs.length) * 100) : 0;

  return {
    averageSalary,
    medianSalary,
    p25,
    p75,
    remoteRatio,
    transparencyPct,
    countWithSalary,
  };
}

function detectCompanyTechStack(jobs: Job[]): string[] {
  const techCount: Record<string, number> = {};
  const keywords = [
    { name: 'React', label: 'React' },
    { name: 'Angular', label: 'Angular' },
    { name: 'Vue', label: 'Vue' },
    { name: 'Node', label: 'Node.js' },
    { name: 'Python', label: 'Python' },
    { name: 'Java', label: 'Java' },
    { name: 'TypeScript', label: 'TypeScript' },
    { name: 'JavaScript', label: 'JavaScript' },
    { name: 'AWS', label: 'AWS' },
    { name: 'Docker', label: 'Docker' },
    { name: 'Kubernetes', label: 'Kubernetes' },
    { name: 'Next.js', label: 'Next.js' },
    { name: 'Nextjs', label: 'Next.js' },
    { name: 'Flutter', label: 'Flutter' },
    { name: 'SQL', label: 'SQL' },
    { name: 'PHP', label: 'PHP' },
    { name: 'C#', label: 'C# / .NET' },
    { name: 'Go ', label: 'Go' },
    { name: 'Golang', label: 'Go' },
    { name: 'Symfony', label: 'Symfony' },
    { name: 'Laravel', label: 'Laravel' },
    { name: 'Spring Boot', label: 'Spring Boot' },
    { name: 'Spring', label: 'Spring Boot' },
  ];

  for (const job of jobs) {
    const text = `${job.title} ${job.description_snippet || ''}`.toLowerCase();
    for (const kw of keywords) {
      if (text.includes(kw.name.toLowerCase())) {
        techCount[kw.label] = (techCount[kw.label] || 0) + 1;
      }
    }
  }

  return Object.entries(techCount)
    .sort((a, b) => b[1] - a[1])
    .map(entry => entry[0])
    .slice(0, 4);
}

function generateCompanyEditorial(companyName: string, stats: any, techStack: string[], isEnglish: boolean): string {
  if (isEnglish) {
    const remoteText = stats.remoteRatio > 50
      ? 'a strong focus on remote work (telecommuting)'
      : (stats.remoteRatio > 15
        ? 'a hybrid or flexible model that combines on-site and remote work'
        : 'a preference for on-site or office-based positions in most of their offers');

    const salaryText = stats.averageSalary
      ? `the estimated average salary for their positions is around ${stats.averageSalary.toLocaleString('es-ES')}€ gross per year, representing competitive compensation for the sector`
      : 'we currently do not have sufficient salary reference data for this company in our local database';

    const techText = techStack.length > 0
      ? `usually search for professionals with mastery of technologies like ${techStack.join(', ')}`
      : 'offers opportunities across different technologies and engineering areas';

    return `Working at ${companyName} represents a solid choice in today's tech market. According to vacancies analyzed recently on our platform, the organization stands out for ${remoteText}. In terms of compensation, ${salaryText}. Their recruitment processes ${techText}. This information is analyzed and updated regularly to reflect the reality of the company's hiring.`;
  }

  const remoteText = stats.remoteRatio > 50
    ? 'un fuerte enfoque en el trabajo en remoto (teletrabajo)'
    : (stats.remoteRatio > 15
      ? 'un modelo híbrido o flexible que combina presencialidad y teletrabajo'
      : 'preferencia por puestos de trabajo presenciales o de oficina en la mayoría de sus ofertas');

  const salaryText = stats.averageSalary
    ? `el salario medio estimado de sus posiciones se sitúa en los ${stats.averageSalary.toLocaleString('es-ES')}€ brutos anuales, lo que representa una retribución competitiva para el sector`
    : 'actualmente no contamos con datos salariales de referencia suficientes para esta empresa en nuestra base de datos local';

  const techText = techStack.length > 0
    ? `suelen buscar profesionales con dominio de tecnologías como ${techStack.join(', ')}`
    : 'ofrece oportunidades transversales en distintas tecnologías y áreas de ingeniería';

  return `Trabajar en ${companyName} representa una opción sólida en el mercado tecnológico actual. Según las vacantes analizadas recientemente en nuestra plataforma, la organización destaca por ${remoteText}. En términos de compensación, ${salaryText}. Sus procesos de contratación e ingeniería ${techText}. Esta información se analiza y actualiza regularmente para reflejar la realidad del reclutamiento de la compañía.`;
}

export async function generateMetadata({ params, searchParams }: { params: Promise<{ slug: string }>, searchParams: Promise<{ [key: string]: string | string[] | undefined }> }): Promise<Metadata> {
  const { slug } = await params;
  const resolvedSearchParams = await searchParams;
  const page = typeof resolvedSearchParams.page === 'string' ? parseInt(resolvedSearchParams.page, 10) : 1;
  const isPaged = !isNaN(page) && page > 1;
  const hasFilter = Boolean(resolvedSearchParams.city || resolvedSearchParams.remote === '1');
  const lang = resolvedSearchParams.lang === 'en' ? 'en' : 'es';
  const isEnglish = lang === 'en';

  const { matchedCompany, meta, allJobs } = await getCompanyOverview(slug);

  if (!matchedCompany && (!allJobs || allJobs.length === 0)) {
    notFound();
  }

  if (!allJobs || allJobs.length === 0) {
    const fallbackName = meta.canonicalName || matchedCompany || slug;
    return {
      title: isEnglish
        ? { absolute: `${fallbackName} — Currently no active openings | IT Job Portal` }
        : `${fallbackName} — Sin vacantes activas hoy`,
      description: isEnglish
        ? `Company profile for ${fallbackName}. There are currently no active IT job openings published; explore reviews and similar tech companies.`
        : `Perfil de ${fallbackName}. Ahora mismo no hay ofertas IT activas publicadas; consulta valoraciones y empresas tecnológicas similares.`,
      alternates: {
        canonical: `${BASE_URL}/empresas/${slug}`,
      },
      robots: { index: false, follow: true },
    };
  }

  const companyName = allJobs[0].company;
  const totalJobs = allJobs.length;
  const techStack = detectCompanyTechStack(allJobs);
  const topTechs = techStack.slice(0, 3).join(', ');

  const reviews = await getCompanyReviews(slug);
  const realReviewsCount = reviews.length;
  const realReviewsSum = reviews.reduce((sum: number, r: any) => sum + r.rating, 0);
  const reviewCount = realReviewsCount;
  const ratingValue = realReviewsCount > 0 ? (realReviewsSum / realReviewsCount).toFixed(1) : null;

  let titleSeo = isEnglish
    ? `Reviews and Jobs at ${companyName} (${totalJobs} ${totalJobs === 1 ? 'opening' : 'openings'})`
    : `Opiniones y Empleo en ${companyName} (${pluralizeEs(totalJobs, 'oferta', 'ofertas')})`;
  if (isPaged) {
    titleSeo += isEnglish ? ` - Page ${page}` : ` - Página ${page}`;
  }

  const techText = topTechs
    ? (isEnglish ? ` Specialists in ${topTechs}.` : ` Especialistas en ${topTechs}.`)
    : '';
  const reviewSeoText = ratingValue
    ? (isEnglish
      ? `Employee reviews at ${companyName}: rating ${ratingValue}/5 based on ${reviewCount} user reviews. `
      : `Opiniones de empleados en ${companyName}: valoración de ${ratingValue}/5 basada en ${reviewCount} opiniones de usuarios. `)
    : (isEnglish
      ? `Employee reviews and work environment at ${companyName}. `
      : `Opiniones de empleados y ambiente laboral en ${companyName}. `);
  const description = isEnglish
    ? `${reviewSeoText}Find ${totalJobs} active tech jobs at ${companyName}.${techText} Software developer jobs, salaries, and remote work.${isPaged ? ` (Page ${page})` : ''}`
    : `${reviewSeoText}Encuentra ${totalJobs} ofertas de trabajo activas en ${companyName}.${techText} Vacantes de desarrollo de software, salarios y teletrabajo.${isPaged ? ` (Página ${page})` : ''}`;

  const canonicalUrl = `${BASE_URL}/empresas/${slug}`;
  const metadata: Metadata = {
    title: isEnglish ? { absolute: `${titleSeo} | IT Job Portal` } : titleSeo,
    description: description,
    alternates: {
      canonical: canonicalUrl,
      languages: {
        'es-ES': canonicalUrl,
        'x-default': canonicalUrl,
      }
    },
    openGraph: {
      title: isEnglish ? `Reviews and Job Offers at ${companyName} - Recent Openings` : `Opiniones y Ofertas de Empleo en ${companyName} - Vacantes Recientes${isPaged ? ` (Página ${page})` : ''}`,
      description: description,
      url: canonicalUrl,
      images: [
        {
          url: `${BASE_URL}/empresas/${slug}/opengraph-image`,
          width: 1200,
          height: 630,
          alt: isEnglish ? `Reviews and jobs at ${companyName}` : `Opiniones y ofertas de empleo en ${companyName}`,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: isEnglish ? `Reviews and Job Offers at ${companyName} - Recent Openings` : `Opiniones y Ofertas de Empleo en ${companyName} - Vacantes Recientes${isPaged ? ` (Página ${page})` : ''}`,
      description: description,
      images: [`${BASE_URL}/empresas/${slug}/opengraph-image`],
    },
  };

  // No indexar paginación, filtros ni fichas efímeras por debajo del umbral sin reseñas
  if (isPaged || hasFilter || (totalJobs < MIN_JOBS_FOR_INDEX_COMPANY && realReviewsCount === 0)) {
    metadata.robots = { index: false, follow: true };
  }

  return metadata;
}

export default async function CompanyPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const resolvedSearchParams = await searchParams;

  const page = typeof resolvedSearchParams.page === 'string' ? parseInt(resolvedSearchParams.page, 10) : 1;
  const validPage = isNaN(page) || page < 1 ? 1 : page;
  const lang = resolvedSearchParams.lang === 'en' ? 'en' : 'es';
  const isEnglish = lang === 'en';
  const cityFilter = typeof resolvedSearchParams.city === 'string' ? resolvedSearchParams.city.trim().slice(0, 60) : '';
  const remoteOnly = resolvedSearchParams.remote === '1';

  const { matchedCompany, meta, allJobs } = await getCompanyOverview(slug);

  if (!matchedCompany) {
    notFound();
  }

  if (!allJobs || allJobs.length === 0) {
    const emptyName = meta.canonicalName || matchedCompany;
    const emptyReviews = await getCompanyReviews(slug);
    const emptyBreadcrumbs = [
      { label: isEnglish ? 'Home' : 'Inicio', href: isEnglish ? '/en' : '/' },
      { label: isEnglish ? 'Companies' : 'Empresas', href: '/empresas' },
      { label: emptyName },
    ];
    return (
      <main className="container mx-auto px-4 pt-[calc(var(--nav)+24px)] pb-16 max-w-4xl font-sans">
        <Breadcrumbs items={emptyBreadcrumbs} />
        <div className="ledger-card p-8 space-y-5 mt-6">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-3xl font-medium tracking-tight text-[var(--text-primary)] m-0">
              {emptyName}
            </h1>
            {meta.verified && <VerifiedBadge size="md" />}
          </div>
          <div className="flex flex-wrap gap-2 text-[13px] font-mono text-[var(--text-secondary)]">
            {meta.industry && (
              <span className="px-2 py-0.5 rounded-[var(--r-sm)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)]">
                {meta.industry}
              </span>
            )}
            {meta.headquarters && (
              <span className="px-2 py-0.5 rounded-[var(--r-sm)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)]">
                {meta.headquarters}
              </span>
            )}
            {meta.domain && <span className="text-[var(--text-muted)]">{meta.domain}</span>}
          </div>
          <p className="text-[15px] text-[var(--text-secondary)] leading-relaxed m-0">
            {isEnglish
              ? `${emptyName} currently has no active IT job openings indexed. Check back soon or explore other hiring tech companies.`
              : `${emptyName} no tiene vacantes tecnológicas activas indexadas en este momento. Vuelve pronto o explora otras empresas IT contratando hoy.`}
          </p>
          {emptyReviews.length > 0 && (
            <div className="pt-4 border-t border-[var(--border-subtle)] text-[14px] text-[var(--text-secondary)]">
              {isEnglish
                ? `${emptyReviews.length} employee review(s) recorded for ${emptyName}.`
                : `${emptyReviews.length} valoración(es) de empleados registrada(s) para ${emptyName}.`}
            </div>
          )}
          <div className="flex flex-wrap gap-3 pt-2">
            <Link href="/empresas" className="btn-primary inline-flex items-center min-h-[44px] px-5 text-[14px]">
              {isEnglish ? 'Browse hiring companies →' : 'Explorar empresas contratando →'}
            </Link>
            <Link href={isEnglish ? '/en/trabajo-remoto' : '/trabajo-remoto'} className="btn-secondary inline-flex items-center min-h-[44px] px-5 text-[14px]">
              {isEnglish ? 'Remote IT jobs' : 'Ver empleo IT remoto'}
            </Link>
          </div>
        </div>
      </main>
    );
  }

  const companyName = meta.canonicalName || allJobs[0].company;
  const stats = calculateCompanyStats(allJobs);
  const techStack = detectCompanyTechStack(allJobs);
  const editorialText = generateCompanyEditorial(companyName, stats, techStack, isEnglish);

  const uniqueCities = Array.from(
    new Set(
      allJobs
        .map((j) => {
          const loc = j.location ? j.location.trim() : '';
          const lowerLoc = loc.toLowerCase();
          if (lowerLoc.includes('madrid')) return 'Madrid';
          if (lowerLoc.includes('barcelona')) return 'Barcelona';
          if (lowerLoc.includes('valencia')) return 'Valencia';
          if (lowerLoc.includes('sevilla')) return 'Sevilla';
          if (lowerLoc.includes('málaga') || lowerLoc.includes('malaga')) return 'Málaga';
          if (lowerLoc.includes('bilbao')) return 'Bilbao';
          if (lowerLoc.includes('remoto') || lowerLoc.includes('teletrabajo') || lowerLoc.includes('remote')) return 'Remoto';
          return loc;
        })
        .filter((loc) => loc && loc.length > 2 && loc.toLowerCase() !== 'desconocida')
    )
  ).slice(0, 4);

  const queryParam = '';
  const crossLinks: { label: string; href: string }[] = [];
  if (techStack.length > 0 && uniqueCities.length > 0) {
    const topTech = techStack[0];
    const techSlug = getTechJobsSlug(topTech);
    for (const city of uniqueCities) {
      if (city === 'Remoto') {
        crossLinks.push({
          label: isEnglish ? `View ${topTech} jobs in Remote` : `Ver ofertas de ${topTech} en Remoto`,
          href: `/trabajos/${techSlug}-remoto${queryParam}`
        });
      } else {
        const citySlug = slugify(city);
        crossLinks.push({
          label: isEnglish ? `View ${topTech} jobs in ${city}` : `Ver ofertas de ${topTech} en ${city}`,
          href: `/trabajos/${techSlug}-en-${citySlug}${queryParam}`
        });
      }
    }
  }

  const categoryCounts = allJobs.reduce((acc: Record<string, number>, job) => {
    if (job.category) {
      const slug = Object.entries(categorySlugMap).find(([_, dbCat]) => dbCat === job.category)?.[0];
      if (slug) {
        acc[slug] = (acc[slug] || 0) + 1;
      }
    }
    return acc;
  }, {});

  // Paginación SQL real con filtros opcionales
  const { jobs, filteredTotal } = await getCompanyPagedJobs(matchedCompany, validPage, cityFilter, remoteOnly);

  const buildFilterHref = (next: { page?: number; city?: string; remote?: boolean }) => {
    const qp = new URLSearchParams();
    if (isEnglish) qp.set('lang', 'en');
    const c = next.city !== undefined ? next.city : cityFilter;
    const r = next.remote !== undefined ? next.remote : remoteOnly;
    if (c) qp.set('city', c);
    if (r) qp.set('remote', '1');
    if (next.page && next.page > 1) qp.set('page', String(next.page));
    const qs = qp.toString();
    return `/empresas/${slug}${qs ? `?${qs}` : ''}`;
  };

  const reviews = await getCompanyReviews(slug);
  const realReviewsCount = reviews.length;
  const realReviewsSum = reviews.reduce((sum: number, r: any) => sum + Number(r.rating || 0), 0);
  const reviewCount = realReviewsCount;
  const ratingValue = realReviewsCount > 0 ? (realReviewsSum / realReviewsCount).toFixed(1) : null;

  const avgSub = (field: 'salary_rating' | 'culture_rating' | 'remote_rating') => {
    const vals: number[] = reviews.map((r: any) => Number(r[field])).filter((n: number) => Number.isFinite(n) && n >= 1 && n <= 5);
    return vals.length > 0 ? (vals.reduce((a: number, b: number) => a + b, 0) / vals.length).toFixed(1) : null;
  };
  const avgSalaryRating = avgSub('salary_rating');
  const avgCultureRating = avgSub('culture_rating');
  const avgRemoteRating = avgSub('remote_rating');
  const recVals = reviews.filter((r: any) => r.recommends === true || r.recommends === false || r.recommends === 1 || r.recommends === 0);
  const recommendsPct = recVals.length > 0
    ? Math.round((recVals.filter((r: any) => r.recommends === true || r.recommends === 1).length / recVals.length) * 100)
    : null;

  const breadcrumbItems = [
    { label: isEnglish ? 'Home' : 'Inicio', href: isEnglish ? '/en' : '/' },
    { label: isEnglish ? 'Companies' : 'Empresas', href: '/empresas' },
    { label: companyName }
  ];

  const organizationJsonLd: Record<string, any> = {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: companyName,
    url: `${BASE_URL}/empresas/${slug}`,
    logo: meta.domain
      ? `${BASE_URL}/api/company-logo?domain=${encodeURIComponent(meta.domain)}`
      : `${BASE_URL}/empresas/${slug}/opengraph-image`,
    description: `Ofertas de trabajo del sector tecnológico en la empresa ${companyName}.`,
    ...(ratingValue && reviewCount > 0 ? {
      aggregateRating: {
        '@type': 'EmployerAggregateRating',
        'itemReviewed': {
          '@type': 'Organization',
          'name': companyName,
          'url': `${BASE_URL}/empresas/${slug}`
        },
        'ratingValue': ratingValue,
        'bestRating': '5',
        'worstRating': '1',
        'ratingCount': reviewCount,
        'reviewCount': reviewCount
      }
    } : {}),
    ...(reviews.length > 0 ? {
      review: reviews.map((r: any) => ({
        '@type': 'Review',
        'author': {
          '@type': 'Person',
          'name': r.role || 'Anónimo'
        },
        'datePublished': (() => {
          try {
            const d = new Date(r.created_at);
            return !isNaN(d.getTime()) ? d.toISOString().split('T')[0] : new Date().toISOString().split('T')[0];
          } catch {
            return new Date().toISOString().split('T')[0];
          }
        })(),
        'reviewBody': r.review_text,
        'reviewRating': {
          '@type': 'Rating',
          'bestRating': '5',
          'ratingValue': r.rating,
          'worstRating': '1'
        }
      }))
    } : {})
  };

  const itemListJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: `Ofertas de empleo IT en ${companyName}`,
    description: `Últimas vacantes de empleo tecnológicas en ${companyName}.`,
    numberOfItems: allJobs.length,
    itemListElement: jobs.slice(0, 20).map((job, idx) => ({
      '@type': 'ListItem',
      position: (validPage - 1) * 20 + idx + 1,
      url: `${BASE_URL}/job/${getJobSlug(job)}`,
      name: job.title
    }))
  };

  const faqJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    'mainEntity': [
      {
        '@type': 'Question',
        'name': isEnglish ? `How many active job offers does ${companyName} have?` : `¿Cuántas ofertas de empleo activas tiene ${companyName}?`,
        'acceptedAnswer': {
          '@type': 'Answer',
          'text': isEnglish
            ? `Currently, ${companyName} has ${allJobs.length} active job offers published.`
            : `Actualmente, ${companyName} tiene ${allJobs.length} ofertas de empleo activas publicadas.`
        }
      },
      {
        '@type': 'Question',
        'name': isEnglish ? `Does ${companyName} offer remote work (telecommuting)?` : `¿Ofrece ${companyName} opciones de teletrabajo o trabajo remoto?`,
        'acceptedAnswer': {
          '@type': 'Answer',
          'text': isEnglish
            ? `Yes, according to our data, ${stats.remoteRatio}% of the offers at ${companyName} allow remote work.`
            : `Sí, según nuestros datos, un ${stats.remoteRatio}% de las ofertas en ${companyName} permiten trabajar en remoto.`
        }
      },
      {
        '@type': 'Question',
        'name': isEnglish ? `What is the average salary at ${companyName}?` : `¿Cuál es el salario medio en ${companyName}?`,
        'acceptedAnswer': {
          '@type': 'Answer',
          'text': isEnglish
            ? (stats.averageSalary ? `The estimated average salary for tech positions at ${companyName} is around €${stats.averageSalary.toLocaleString()} gross per year.` : `Currently, we do not have enough salary data for ${companyName}.`)
            : (stats.averageSalary ? `El salario medio estimado para los puestos tecnológicos en ${companyName} es de unos ${stats.averageSalary.toLocaleString('es-ES')}€ brutos anuales.` : `Actualmente no disponemos de suficientes datos salariales públicos para ${companyName}.`)
        }
      }
    ]
  };

  return (
    <main className="container mx-auto px-4 pt-[calc(var(--nav)+24px)] pb-12">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(organizationJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(itemListJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(faqJsonLd) }}
      />

      <Breadcrumbs items={breadcrumbItems} />

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div className="flex items-start gap-4 flex-wrap">
          <CompanyLogo
            company={companyName}
            size={16}
            domain={meta.domain}
            logoUrl={meta.logoUrl}
          />
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-[length:var(--t-h2)] font-medium leading-[1.08] tracking-[var(--display-tracking)] text-[var(--text-primary)] m-0">
                {isEnglish ? `Jobs at ${companyName}` : `Empleo en ${companyName}`}
              </h1>
              {meta.verified && <VerifiedBadge size="md" />}
              <ShareButton title={isEnglish ? `Jobs at ${companyName}` : `Empleo en ${companyName}`} company={companyName} />
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[13px] font-mono text-[var(--text-secondary)]">
              {meta.industry && (
                <span className="px-2 py-0.5 rounded-[var(--r-sm)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)]">
                  {meta.industry}
                </span>
              )}
              {meta.headquarters && (
                <span className="px-2 py-0.5 rounded-[var(--r-sm)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)]">
                  {meta.headquarters}
                </span>
              )}
              {meta.domain && (
                <span className="text-[var(--text-muted)]">{meta.domain}</span>
              )}
              <span
                className={`px-2 py-0.5 rounded-[var(--r-sm)] border ${stats.transparencyPct >= 50
                  ? 'bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] border-[var(--status-emerald)]/25'
                  : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
                  }`}
              >
                {stats.transparencyPct}% {isEnglish ? 'salary transparency' : 'transparencia salarial'}
              </span>
            </div>
          </div>
        </div>
        <Link href={isEnglish ? '/en' : '/'} className="link-arrow text-[var(--accent-primary)] text-[14px]">
          {isEnglish ? '← Search other offers' : '← Buscar otras ofertas'}
        </Link>
      </div>

      {/* Tarjeta de Estadísticas de la Empresa (4 columnas) */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-stretch mb-8 ledger-card p-6">
        <div className="md:col-span-1 flex flex-col justify-center">
          <p className="text-[var(--text-secondary)] leading-relaxed m-0 text-[14px]">
            {isEnglish ? (
              <>Complete list of technology vacancies to join <strong className="font-medium text-[var(--text-primary)]">{companyName}</strong>. Currently <strong className="font-mono tabular-nums font-medium text-[var(--text-primary)]">{allJobs.length} active offers</strong>.</>
            ) : (
              <>Listado completo de vacantes tecnológicas en <strong className="font-medium text-[var(--text-primary)]">{companyName}</strong>. Actualmente <strong className="font-mono tabular-nums font-medium text-[var(--text-primary)]">{allJobs.length} ofertas activas</strong>.</>
            )}
          </p>
        </div>

        <div className="bg-[var(--status-amber-tint)] p-5 rounded-[var(--r-md)] border border-[var(--border-featured)] flex flex-col justify-center items-center text-center">
          <h3 className="font-mono text-[13px] font-medium text-[var(--status-amber)] m-0 mb-1.5">{isEnglish ? 'Employee rating' : 'Valoración empleados'}</h3>
          {ratingValue && reviewCount > 0 ? (
            <>
              <div className="flex items-center gap-0.5 mb-1.5 justify-center">
                <span className="font-mono tabular-nums text-[24px] font-medium text-[var(--text-primary)] mr-1.5">{ratingValue}</span>
                {[1, 2, 3, 4, 5].map((star) => (
                  <span
                    key={star}
                    className={star <= Math.round(parseFloat(ratingValue)) ? "text-[var(--status-amber)] text-[18px]" : "text-[var(--border-strong)] text-[18px]"}
                  >
                    ★
                  </span>
                ))}
              </div>
              <span className="text-[13px] text-[var(--text-secondary)]">
                {isEnglish ? `Based on ${reviewCount} review(s)` : `Basado en ${reviewCount} ${reviewCount === 1 ? 'opinión' : 'opiniones'}`}
              </span>
            </>
          ) : (
            <div className="text-[13px] text-[var(--status-amber)] font-medium py-1">
              {isEnglish ? 'No reviews registered yet' : 'Sin valoraciones aún'}
            </div>
          )}
        </div>

        <div className="bg-[var(--bg-canvas)] p-5 rounded-[var(--r-md)] border border-[var(--border-subtle)] flex flex-col justify-center items-center text-center">
          <h3 className="font-mono text-[13px] font-medium text-[var(--text-muted)] m-0 mb-1">{isEnglish ? 'Estimated avg salary' : 'Salario medio estimado'}</h3>
          <p className="font-mono tabular-nums text-[28px] font-medium text-[var(--status-emerald)] m-0">
            {stats.averageSalary ? `${stats.averageSalary.toLocaleString('es-ES')}€` : 'N/D'}
          </p>
          <span className="text-[13px] text-[var(--text-muted)] mt-1">{isEnglish ? 'Offers with visible salary' : 'Ofertas con sueldo visible'}</span>
        </div>

        <div className="bg-[var(--bg-canvas)] p-5 rounded-[var(--r-md)] border border-[var(--border-subtle)] flex flex-col justify-center items-center text-center">
          <h3 className="font-mono text-[13px] font-medium text-[var(--text-muted)] m-0 mb-1">{isEnglish ? 'Remote work rate' : 'Tasa de teletrabajo'}</h3>
          <p className="font-mono tabular-nums text-[28px] font-medium text-[var(--accent-primary)] m-0">
            {stats.remoteRatio}%
          </p>
          <span className="text-[13px] text-[var(--text-muted)] mt-1">{isEnglish ? '100% remote offers' : 'Ofertas 100% en remoto'}</span>
        </div>
      </div>

      {stats.averageSalary && (
        <div className="ledger-card p-5 mb-8">
          <SalaryPercentileBar
            p25={stats.p25 || 28000}
            p50={stats.medianSalary || 38000}
            p75={stats.p75 || 52000}
            min={18000}
            max={90000}
            jobSalary={stats.averageSalary}
            label={
              isEnglish
                ? `${companyName} salary range vs Spain IT market`
                : `Banda salarial de ${companyName} frente al mercado IT en España`
            }
            isEnglish={isEnglish}
          />
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-8">
        <div className="lg:col-span-3">
          {/* Sección Editorial Dinámica */}
          <div className="ledger-card p-6 mb-8">
            <h2 className="text-[20px] font-medium text-[var(--text-primary)] mb-3 mt-0">
              {isEnglish ? `About recruitment at ${companyName}` : `Sobre el reclutamiento en ${companyName}`}
            </h2>
            <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed mb-6 mt-0">
              {editorialText}
            </p>
            {techStack.length > 0 && (
              <div className="mb-6">
                <h3 className="font-mono text-[13px] font-medium text-[var(--text-muted)] mb-2.5 mt-0">
                  {isEnglish ? 'Most demanded technologies:' : 'Tecnologías más demandadas:'}
                </h3>
                <div className="flex flex-wrap gap-2">
                  {techStack.map((tech) => {
                    const slug = getTechJobsSlug(tech);
                    return (
                      <Link
                        key={tech}
                        href={`/trabajos/${slug}${queryParam}`}
                        className="font-mono text-[13px] bg-[var(--bg-subtle)] hover:bg-[var(--accent-tint)] text-[var(--text-secondary)] hover:text-[var(--accent-primary)] font-medium px-3 py-1.5 rounded-[var(--r-sm)] border border-[var(--border-subtle)] hover:border-[var(--border-accent)] transition-colors"
                      >
                        {tech}
                      </Link>
                    );
                  })}
                </div>
              </div>
            )}

            {Object.entries(categoryCounts).some(
              ([catSlug, count]) => !EXCLUDED_COMPANY_CATEGORIES.has(catSlug) && count >= MIN_JOBS_FOR_INDEX_CATEGORY
            ) && (
              <div className="border-t border-[var(--border-subtle)] pt-4 mt-4">
                <h3 className="font-mono text-[13px] font-medium text-[var(--text-muted)] mb-2.5 mt-0">
                  {isEnglish ? 'Browse jobs by department:' : 'Filtrar ofertas por departamento:'}
                </h3>
                <div className="flex flex-wrap gap-2">
                  {Object.entries(categoryCounts)
                    .filter(([catSlug, count]) => !EXCLUDED_COMPANY_CATEGORIES.has(catSlug) && count >= MIN_JOBS_FOR_INDEX_CATEGORY)
                    .map(([catSlug, count]) => {
                      const label = isEnglish ? categoryNamesEn[catSlug] : categoryNamesEs[catSlug];
                      return (
                        <Link
                          key={catSlug}
                          href={`/empresas/${slug}/${catSlug}${queryParam}`}
                          className="text-[13px] bg-[var(--accent-tint)] hover:bg-[var(--accent-primary)] hover:text-[var(--p-action-ink)] text-[var(--accent-primary)] font-medium px-3 py-1.5 rounded-[var(--r-sm)] border border-[var(--border-accent)] transition-colors"
                        >
                          {label} ({count})
                        </Link>
                      );
                    })}
                </div>
              </div>
            )}

            {crossLinks.length > 0 && (
              <div className="border-t border-[var(--border-subtle)] pt-4 mt-4">
                <h4 className="font-mono text-[13px] font-medium text-[var(--text-muted)] mb-2 mt-0">
                  {isEnglish ? 'Related offers in your area:' : 'Ofertas relacionadas en tu zona:'}
                </h4>
                <div className="flex flex-wrap gap-3">
                  {crossLinks.map((link, idx) => (
                    <Link
                      key={idx}
                      href={link.href}
                      className="text-[13px] text-[var(--accent-primary)] hover:underline font-medium"
                    >
                      {link.label} →
                    </Link>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Filtros de ofertas por ciudad y remoto */}
          <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href={buildFilterHref({ page: 1, city: '', remote: false })}
                className={`px-3 py-1.5 rounded-[var(--r-sm)] text-[13px] font-medium border transition-colors ${!cityFilter && !remoteOnly
                  ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                  : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
                  }`}
              >
                {isEnglish ? `All (${allJobs.length})` : `Todas (${allJobs.length})`}
              </Link>
              <Link
                href={buildFilterHref({ page: 1, remote: !remoteOnly })}
                className={`px-3 py-1.5 rounded-[var(--r-sm)] text-[13px] font-medium border transition-colors ${remoteOnly
                  ? 'bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] border-[var(--status-emerald)]/40'
                  : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
                  }`}
              >
                {isEnglish ? 'Remote only' : 'Solo remoto'}
              </Link>
              {uniqueCities
                .filter((c) => c !== 'Remoto')
                .map((city) => (
                  <Link
                    key={city}
                    href={buildFilterHref({ page: 1, city: cityFilter === city ? '' : city })}
                    className={`px-3 py-1.5 rounded-[var(--r-sm)] text-[13px] font-medium border transition-colors ${cityFilter === city
                      ? 'bg-[var(--accent-tint)] text-[var(--accent-primary)] border-[var(--border-accent)]'
                      : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
                      }`}
                  >
                    {city}
                  </Link>
                ))}
            </div>
            {(cityFilter || remoteOnly) && (
              <span className="font-mono text-[12px] text-[var(--text-muted)]">
                {filteredTotal} {isEnglish ? 'matching offers' : 'ofertas filtradas'}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
            {jobs.flatMap((job, index) => {
              const card = <JobCard key={job.id} job={job} lang={lang} />;
              if (index === 4) {
                return [
                  <div key={`ad-inline-${job.id}`} className="col-span-full my-2">
                    <AdBanner variant="inline" />
                  </div>,
                  card
                ];
              }
              return [card];
            })}

            {/* Controles de Paginación */}
            <div className="col-span-full flex justify-between items-center pt-6">
              {validPage > 1 ? (
                <Link
                  href={buildFilterHref({ page: validPage - 1 })}
                  className="btn-secondary text-[13px]"
                >
                  {isEnglish ? '← Previous' : '← Anterior'}
                </Link>
              ) : (
                <div />
              )}
              <span className="font-mono text-[13px] text-[var(--text-secondary)]">{isEnglish ? `Page ${validPage}` : `Página ${validPage}`}</span>
              {validPage * 20 < filteredTotal ? (
                <Link
                  href={buildFilterHref({ page: validPage + 1 })}
                  className="btn-secondary text-[13px]"
                >
                  {isEnglish ? 'Next →' : 'Siguiente →'}
                </Link>
              ) : (
                <div />
              )}
            </div>
          </div>

          {/* Sección de Reseñas / UGC */}
          <div className="mt-12 space-y-8">
            <div className="ledger-card p-6">
              <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-2 mb-4">
                <h2 className="text-[20px] font-medium text-[var(--text-primary)] flex items-center gap-2 m-0">
                  <span>💬</span> {isEnglish ? `Employee Reviews at ${companyName}` : `Opiniones de Empleados en ${companyName}`}
                </h2>
                <span className="text-[13px] font-mono text-[var(--text-secondary)] bg-[var(--bg-subtle)] px-2.5 py-1 rounded-[var(--r-sm)] border border-[var(--border-subtle)] self-start sm:self-auto">
                  {isEnglish ? 'Unverified UGC (EU Omnibus Directive)' : 'Opiniones no verificadas (Directiva Omnibus UE)'}
                </span>
              </div>

              {(avgSalaryRating || avgCultureRating || avgRemoteRating || recommendsPct !== null) && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-5">
                  {avgSalaryRating && (
                    <div className="p-3 rounded-[var(--r-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-center">
                      <span className="font-mono text-[12px] text-[var(--text-muted)] block">Salario</span>
                      <strong className="font-mono text-[16px] text-[var(--text-primary)]">★ {avgSalaryRating}</strong>
                    </div>
                  )}
                  {avgCultureRating && (
                    <div className="p-3 rounded-[var(--r-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-center">
                      <span className="font-mono text-[12px] text-[var(--text-muted)] block">Cultura</span>
                      <strong className="font-mono text-[16px] text-[var(--text-primary)]">★ {avgCultureRating}</strong>
                    </div>
                  )}
                  {avgRemoteRating && (
                    <div className="p-3 rounded-[var(--r-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-center">
                      <span className="font-mono text-[12px] text-[var(--text-muted)] block">Conciliación</span>
                      <strong className="font-mono text-[16px] text-[var(--text-primary)]">★ {avgRemoteRating}</strong>
                    </div>
                  )}
                  {recommendsPct !== null && (
                    <div className="p-3 rounded-[var(--r-sm)] bg-[var(--status-emerald-tint)] border border-[var(--status-emerald)]/25 text-center">
                      <span className="font-mono text-[12px] text-[var(--status-emerald)] block">Recomienda</span>
                      <strong className="font-mono text-[16px] text-[var(--status-emerald)]">{recommendsPct}%</strong>
                    </div>
                  )}
                </div>
              )}

              {/* Aviso de Transparencia de Reseñas (Directiva Omnibus UE 2019/2161 / Art. 28.ter LCD) */}
              <div className="mb-6 p-4 bg-[var(--accent-tint)] border border-[var(--border-accent)] rounded-[var(--r-md)] text-[13px] text-[var(--text-primary)] space-y-1">
                <p className="font-medium m-0">
                  {isEnglish ? 'Review transparency & moderation policy (Directive EU 2019/2161):' : 'Transparencia sobre las opiniones y política de moderación (Directiva Omnibus UE 2019/2161):'}
                </p>
                <p className="text-[13px] text-[var(--text-secondary)] leading-relaxed m-0">
                  {isEnglish
                    ? 'Reviews are submitted freely and anonymously by job candidates and professionals. Portal Trabajo IT does not verify contractual employment or work relationships with the company, nor are incentives or remuneration provided in exchange for reviews. If you are an employer or affected party and wish to report an inaccurate or defamatory review, use the "Report" button next to each review (Notice & Action, Art. 16 DSA).'
                    : 'Las opiniones son aportadas libremente por candidatos y profesionales de forma voluntaria. Portal Trabajo IT no comprueba fehacientemente la vinculación laboral contractual de cada usuario con la empresa, ni se ofrecen incentivos ni remuneración a cambio de reseñas. Si eres la empresa evaluada o un tercero afectado y consideras que una opinión es ilícita o difamatoria, utiliza el botón "Reportar" junto a cada reseña (procedimiento Notice & Action, Art. 16 DSA).'}
                </p>
              </div>

              {reviews.length === 0 ? (
                <p className="text-[14px] text-[var(--text-muted)] italic mb-2">
                  {isEnglish
                    ? `No user reviews yet. Be the first to share your experience about the work environment or interviews at ${companyName}!`
                    : `Aún no hay opiniones de usuarios. ¡Sé el primero en compartir tu experiencia sobre el ambiente de trabajo o entrevistas en ${companyName}!`}
                </p>
              ) : (
                <div className="space-y-6">
                  {reviews.map((rev: any, idx: number) => (
                    <div key={idx} className="border-b border-[var(--border-subtle)] last:border-0 pb-6 last:pb-0 space-y-2.5">
                      <div className="flex justify-between items-start gap-4">
                        <div>
                          <span className="text-[14px] font-medium text-[var(--text-primary)] block">
                            {rev.role || 'Puesto no especificado'}
                          </span>
                          <span className="text-[12px] font-mono text-[var(--text-muted)] block">
                            Publicado el {new Date(rev.created_at).toLocaleDateString('es-ES', {
                              year: 'numeric',
                              month: 'long',
                              day: 'numeric',
                            })}
                          </span>
                        </div>
                        <div className="flex flex-col items-end gap-1.5">
                          <div className="flex gap-0.5 bg-[var(--status-amber-tint)] px-2 py-1 rounded-[var(--r-sm)] border border-[var(--border-featured)]">
                            {[1, 2, 3, 4, 5].map((star) => (
                              <span
                                key={star}
                                className={star <= rev.rating ? "text-amber-500 text-sm font-bold" : "text-[var(--border-strong)] text-sm"}
                              >
                                ★
                              </span>
                            ))}
                          </div>
                          {rev.id && (
                            <ReportReviewModal reviewId={rev.id} companySlug={slug} />
                          )}
                        </div>
                      </div>
                      {(rev.salary_rating || rev.culture_rating || rev.remote_rating || rev.recommends !== null && rev.recommends !== undefined) && (
                        <div className="flex flex-wrap gap-2 text-[12px] font-mono text-[var(--text-secondary)]">
                          {rev.salary_rating && <span>Salario: {rev.salary_rating}/5</span>}
                          {rev.culture_rating && <span>· Cultura: {rev.culture_rating}/5</span>}
                          {rev.remote_rating && <span>· Remoto: {rev.remote_rating}/5</span>}
                          {rev.recommends === true || rev.recommends === 1 ? (
                            <span className="text-[var(--status-emerald)]">· Recomienda trabajar aquí</span>
                          ) : rev.recommends === false || rev.recommends === 0 ? (
                            <span className="text-[var(--text-muted)]">· No recomienda</span>
                          ) : null}
                        </div>
                      )}
                      <p className="text-[14px] text-[var(--text-secondary)] whitespace-pre-line leading-relaxed m-0">
                        {rev.review_text}
                      </p>
                      {(rev.pros || rev.cons) && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                          {rev.pros && (
                            <div className="p-2.5 rounded-[var(--r-sm)] bg-[var(--status-emerald-tint)] border border-[var(--status-emerald)]/20 text-[13px] text-[var(--text-primary)]">
                              <strong className="font-mono text-[11px] uppercase text-[var(--status-emerald)] block">Pros</strong>
                              {rev.pros}
                            </div>
                          )}
                          {rev.cons && (
                            <div className="p-2.5 rounded-[var(--r-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[13px] text-[var(--text-secondary)]">
                              <strong className="font-mono text-[11px] uppercase text-[var(--text-muted)] block">A mejorar</strong>
                              {rev.cons}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <CompanyReviewForm companySlug={slug} />
          </div>
        </div>

        <div className="lg:col-span-1 space-y-6">
          <SubscribeForm location={companyName} />
          <div className="lg:sticky lg:top-24">
            <AdBanner variant="sidebar" enableRefresh={true} />
          </div>
        </div>
      </div>
      <StickyDesktopAd />
    </main>
  );
}
