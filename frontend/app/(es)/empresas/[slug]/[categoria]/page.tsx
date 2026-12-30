import pool from "@/lib/db";
import JobCard from "@/components/JobCard";
import SubscribeForm from "@/components/SubscribeForm";
import AdBanner from "@/components/AdBanner";
import Breadcrumbs from "@/components/Breadcrumbs";
import Link from "next/link";
import { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { cache } from "react";
import ShareButton from "@/components/ShareButton";
import { BASE_URL , safeJsonLdString } from "@/lib/constants";
import { slugify } from "@/lib/slug";
import { extractAnnualSalaryEur } from "@/lib/salary";
import {
  EXCLUDED_COMPANY_CATEGORIES,
  MIN_JOBS_FOR_INDEX_CATEGORY,
  pluralizeEs,
} from "@/lib/seoThresholds";
import CompanyReviewForm from "@/components/CompanyReviewForm";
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
  params: Promise<{ slug: string; categoria: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
};

const categorySlugMap: Record<string, string> = {
  'backend': 'Backend',
  'frontend': 'Frontend',
  'data-ai': 'Data & AI',
  'cloud-devops': 'Cloud & DevOps',
  'mobile': 'Mobile',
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
  'data-ai': 'Data and Artificial Intelligence',
  'cloud-devops': 'Cloud and DevOps',
  'mobile': 'Mobile Development',
  'otros': 'Other Roles'
};

const TECHNOLOGIES = [
  'react', 'angular', 'vue', 'node', 'python', 'java', 'php', 'csharp', 'ruby', 'go', 
  'javascript', 'typescript', 'aws', 'docker', 'kubernetes', 'nextjs', 'flutter', 
  'kotlin', 'swift', 'sql', 'salesforce', 'cybersecurity', 'ciberseguridad', 'rust',
  'scala', 'elixir', 'terraform', 'haskell', 'erlang', 'cobol'
];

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
  'rust': 'Rust',
  'scala': 'Scala',
  'elixir': 'Elixir',
  'terraform': 'Terraform',
  'cobol': 'COBOL'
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
  'rust': 'Rust',
  'scala': 'Scala',
  'elixir': 'Elixir',
  'terraform': 'Terraform',
  'cobol': 'COBOL'
};

const getCompanyName = cache(async (companySlug: string) => {
  let client;
  try {
    client = await pool.connect();
    try {
      const compRes = await client.query(
        "SELECT canonical_name AS name FROM companies WHERE slug = $1 LIMIT 1",
        [companySlug]
      );
      if (compRes.rows.length > 0 && compRes.rows[0].name) {
        return compRes.rows[0].name as string;
      }
    } catch {
      // Fallback to jobs query
    }
    const resCompanies = await client.query(
      `SELECT DISTINCT company FROM jobs
       WHERE company IS NOT NULL
         AND (moderation_status IS NULL OR moderation_status NOT IN ('pending_ai','flagged_ai','manual_rejected'))
         AND LOWER(TRIM(company)) NOT IN ('desconocida', 'startup', 'confidencial', 'confidential', 'n/a', 'unknown', 'empresa', '')`
    );
    const targetCompany = resCompanies.rows.find(
      (row: any) => slugify(row.company) === companySlug
    );
    return targetCompany?.company || null;
  } catch (error) {
    console.error("Error cargando nombre de la empresa:", error);
    return null;
  } finally {
    client?.release();
  }
});

const getJobsByCompanyAndCategory = cache(async (companySlug: string, catKey: string) => {
  const dbCategory = categorySlugMap[catKey];
  const matchedCompany = await getCompanyName(companySlug);
  if (!matchedCompany) {
    return [];
  }
  let client;
  try {
    client = await pool.connect();
    const baseCols = "id, title, title_es, company, location, url_source, description_snippet, category, created_at, salary, salary_min, salary_max, salary_currency, work_mode, is_featured";
    let sql = '';
    const params: any[] = [companySlug, matchedCompany];

    if (dbCategory) {
      sql = `
        SELECT ${baseCols} FROM jobs 
        WHERE is_active = TRUE
          AND (moderation_status IS NULL OR moderation_status NOT IN ('pending_ai','flagged_ai','manual_rejected'))
          AND (company_slug = $1 OR LOWER(company) = LOWER($2))
          AND category = $3
        ORDER BY created_at DESC
      `;
      params.push(dbCategory);
    } else {
      const techName = displayNameMap[catKey] || catKey;
      sql = `
        SELECT ${baseCols} FROM jobs 
        WHERE is_active = TRUE
          AND (moderation_status IS NULL OR moderation_status NOT IN ('pending_ai','flagged_ai','manual_rejected'))
          AND (company_slug = $1 OR LOWER(company) = LOWER($2))
          AND (title ILIKE $3 OR description_snippet ILIKE $3)
        ORDER BY created_at DESC
      `;
      params.push(`%${techName}%`);
    }

    const res = await client.query(sql, params);
    return res.rows as Job[];
  } catch (error) {
    console.error("Error cargando ofertas de la empresa por categoria/tecnologia:", error);
    return [];
  } finally {
    client?.release();
  }
});

function calculateCategoryStats(jobs: Job[]) {
  let countWithSalary = 0;
  let sumSalary = 0;
  let remoteCount = 0;

  for (const job of jobs) {
    const text = `${job.title} ${job.location} ${job.work_mode || ''} ${job.description_snippet || ''}`.toLowerCase();
    if (text.includes('remoto') || text.includes('teletrabajo') || text.includes('remote')) {
      remoteCount++;
    }

    const eur = extractAnnualSalaryEur(job, { minEur: 12000, maxEur: 180000 });
    if (eur !== null) {
      sumSalary += eur;
      countWithSalary++;
    }
  }

  const averageSalary = countWithSalary > 0 ? Math.round(sumSalary / countWithSalary) : null;
  const remoteRatio = jobs.length > 0 ? Math.round((remoteCount / jobs.length) * 100) : 0;

  return {
    averageSalary,
    remoteRatio,
  };
}

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { slug, categoria } = await params;
  const catKey = categoria.toLowerCase();
  if (EXCLUDED_COMPANY_CATEGORIES.has(catKey)) {
    const companyCanonical = `${BASE_URL}/empresas/${slug}`;
    return {
      title: 'Redirigiendo a empresa',
      alternates: { canonical: companyCanonical },
      robots: { index: false, follow: true },
    };
  }
  const dbCategory = categorySlugMap[catKey];
  const isTech = TECHNOLOGIES.includes(catKey);
  
  if (!dbCategory && !isTech) {
    return { title: 'Página no encontrada' };
  }

  const companyName = await getCompanyName(slug);
  if (!companyName) {
    return { title: 'Empresa no encontrada' };
  }

  const resolvedSearchParams = await searchParams;
  const page = typeof resolvedSearchParams.page === 'string' ? parseInt(resolvedSearchParams.page, 10) : 1;
  const isPaged = !isNaN(page) && page > 1;
  const lang = resolvedSearchParams.lang === 'en' ? 'en' : 'es';
  const isEnglish = lang === 'en';

  const jobs = await getJobsByCompanyAndCategory(slug, catKey);
  const totalJobs = jobs.length;
  
  const displayNameMapUsed = isEnglish ? displayNameMapEn : displayNameMap;
  const categoryPretty = dbCategory 
    ? (isEnglish ? categoryNamesEn[catKey] : categoryNamesEs[catKey])
    : (displayNameMapUsed[catKey] || catKey.charAt(0).toUpperCase() + catKey.slice(1));

  let titleSeo = isEnglish
    ? `${categoryPretty} Jobs at ${companyName} (${totalJobs} ${totalJobs === 1 ? 'opening' : 'openings'})`
    : `Empleo de ${categoryPretty} en ${companyName} (${pluralizeEs(totalJobs, 'oferta', 'ofertas')})`;
  if (isPaged) {
    titleSeo += isEnglish ? ` - Page ${page}` : ` - Página ${page}`;
  }

  const description = isEnglish
    ? `Find active ${categoryPretty} vacancies at ${companyName}. Browse ${totalJobs} ${totalJobs === 1 ? 'opportunity' : 'opportunities'}, check salary estimates and remote options for ${companyName} ${categoryPretty} team.${isPaged ? ` (Page ${page})` : ''}`
    : `Encuentra ofertas activas de ${categoryPretty} en ${companyName}. Revisa ${pluralizeEs(totalJobs, 'vacante', 'vacantes')} de tecnología, estimaciones salariales y teletrabajo para ${companyName}.${isPaged ? ` (Página ${page})` : ''}`;

  const canonicalUrl = `${BASE_URL}/empresas/${slug}/${categoria}`;
  const isIndexable = !isPaged && totalJobs >= MIN_JOBS_FOR_INDEX_CATEGORY;

  return {
    title: isEnglish ? { absolute: `${titleSeo} | IT Job Portal` } : titleSeo,
    description: description,
    robots: {
      index: isIndexable,
      follow: true,
    },
    alternates: {
      canonical: canonicalUrl,
      ...(isIndexable ? {
        languages: {
          'es-ES': canonicalUrl,
          'x-default': canonicalUrl,
        },
      } : {}),
    },
    openGraph: {
      title: isEnglish ? `${categoryPretty} Openings at ${companyName}` : `${categoryPretty} en ${companyName} - Vacantes Recientes`,
      description: description,
      url: canonicalUrl,
      images: [
        {
          url: `${BASE_URL}/empresas/${slug}/opengraph-image`,
          width: 1200,
          height: 630,
          alt: `${companyName} - ${categoryPretty}`,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: isEnglish ? `${categoryPretty} Openings at ${companyName}` : `${categoryPretty} en ${companyName} - Vacantes Recientes`,
      description: description,
      images: [`${BASE_URL}/empresas/${slug}/opengraph-image`],
    },
  };
}

export async function generateStaticParams() {
  const topCompanies = ['telefonica', 'indra', 'glovo', 'cabify', 'softtek', 'capgemini', 'banco-santander', 'bbva'];
  const topTechs = ['react', 'node', 'python', 'java', 'typescript', 'devops'];
  const topCats = ['frontend', 'backend', 'data-ai', 'cloud-devops'];

  const params = [];
  for (const company of topCompanies) {
    for (const tech of topTechs) {
      params.push({ slug: company, categoria: tech });
    }
    for (const cat of topCats) {
      params.push({ slug: company, categoria: cat });
    }
  }
  return params;
}

export default async function CompanyCategoryPage({ params, searchParams }: Props) {
  const { slug, categoria } = await params;
  const catKey = categoria.toLowerCase();
  if (EXCLUDED_COMPANY_CATEGORIES.has(catKey)) {
    permanentRedirect(`/empresas/${slug}`);
  }
  const dbCategory = categorySlugMap[catKey];
  const isTech = TECHNOLOGIES.includes(catKey);

  if (!dbCategory && !isTech) {
    notFound();
  }

  const companyName = await getCompanyName(slug);
  if (!companyName) {
    notFound();
  }

  const resolvedSearchParams = await searchParams;
  const page = typeof resolvedSearchParams.page === 'string' ? parseInt(resolvedSearchParams.page, 10) : 1;
  const validPage = isNaN(page) || page < 1 ? 1 : page;
  const lang = resolvedSearchParams.lang === 'en' ? 'en' : 'es';
  const isEnglish = lang === 'en';

  const allJobs = await getJobsByCompanyAndCategory(slug, catKey);
  
  const stats = calculateCategoryStats(allJobs);
  const displayNameMapUsed = isEnglish ? displayNameMapEn : displayNameMap;
  const categoryPretty = dbCategory 
    ? (isEnglish ? categoryNamesEn[catKey] : categoryNamesEs[catKey])
    : (displayNameMapUsed[catKey] || catKey.charAt(0).toUpperCase() + catKey.slice(1));

  // Paginación
  const limit = 20;
  const offset = (validPage - 1) * limit;
  const jobs = allJobs.slice(offset, offset + limit);

  const reviews = await getCompanyReviews(slug);
  const reviewCount = reviews.length;
  const realReviewsSum = reviews.reduce((sum: number, r: any) => sum + Number(r.rating || 0), 0);
  const ratingValue = reviewCount > 0 ? (realReviewsSum / reviewCount).toFixed(1) : null;

  const breadcrumbItems = [
    { label: isEnglish ? 'Home' : 'Inicio', href: isEnglish ? '/en' : '/' },
    { label: isEnglish ? 'Companies' : 'Empresas', href: '/empresas' },
    { label: companyName, href: `/empresas/${slug}` },
    { label: categoryPretty }
  ];

  const organizationJsonLd: Record<string, any> = {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: companyName,
    url: `${BASE_URL}/empresas/${slug}`,
    logo: `${BASE_URL}/empresas/${slug}/opengraph-image`,
    description: `Ofertas de trabajo de ${categoryPretty} en la empresa ${companyName}.`,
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
    } : {})
  };

  return (
    <main className="container mx-auto px-4 pt-[calc(var(--nav)+24px)] pb-12 font-sans">
      <script 
        type="application/ld+json" 
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(organizationJsonLd) }} 
      />

      <Breadcrumbs items={breadcrumbItems} />
      
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div className="flex flex-wrap items-center gap-3.5">
          <h1 className="text-3xl font-extrabold text-gray-900">
            {isEnglish ? `${categoryPretty} Jobs at ${companyName}` : `Empleo de ${categoryPretty} en ${companyName}`}
          </h1>
          <ShareButton title={isEnglish ? `${categoryPretty} Jobs at ${companyName}` : `Empleo de ${categoryPretty} en ${companyName}`} company={companyName} />
        </div>
        <Link href={`/empresas/${slug}`} className="link-arrow text-[var(--accent-primary)] text-[14px]">
          {isEnglish ? `← Back to ${companyName}` : `← Volver a ${companyName}`}
        </Link>
      </div>

      {/* Tarjeta de Estadísticas de la Categoría */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-stretch mb-8 ledger-card p-6">
        <div className="flex flex-col justify-center bg-[var(--bg-canvas)] p-4 rounded-[var(--r-md)] border border-[var(--border-subtle)]">
          <span className="font-mono text-[13px] text-[var(--text-muted)] mb-1">{isEnglish ? 'Active openings' : 'Ofertas activas'}</span>
          <p className="font-mono tabular-nums text-[28px] font-medium text-[var(--text-primary)] m-0">{allJobs.length}</p>
        </div>

        <div className="bg-[var(--bg-canvas)] p-5 rounded-[var(--r-md)] border border-[var(--border-subtle)] flex flex-col justify-center items-center text-center">
          <h3 className="font-mono text-[13px] font-medium text-[var(--text-muted)] m-0 mb-1">{isEnglish ? 'Estimated avg salary' : 'Salario medio estimado'}</h3>
          <p className="font-mono tabular-nums text-[28px] font-medium text-[var(--status-emerald)] m-0">
            {stats.averageSalary ? `${stats.averageSalary.toLocaleString('es-ES')}€` : 'N/D'}
          </p>
          <span className="text-[13px] text-[var(--text-muted)] mt-1">{isEnglish ? 'Specific for this department' : 'Específico de este departamento'}</span>
        </div>

        <div className="bg-[var(--bg-canvas)] p-5 rounded-[var(--r-md)] border border-[var(--border-subtle)] flex flex-col justify-center items-center text-center">
          <h3 className="font-mono text-[13px] font-medium text-[var(--text-muted)] m-0 mb-1">{isEnglish ? 'Remote work rate' : 'Tasa de teletrabajo'}</h3>
          <p className="font-mono tabular-nums text-[28px] font-medium text-[var(--accent-primary)] m-0">
            {stats.remoteRatio}%
          </p>
          <span className="text-[13px] text-[var(--text-muted)] mt-1">{isEnglish ? 'Remote vacancies' : 'Vacantes en remoto'}</span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-8">
        <div className="lg:col-span-3">
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
            {jobs.length === 0 ? (
              <div className="col-span-full py-12 text-center ledger-card p-6 space-y-3">
                <p className="text-[var(--text-secondary)] text-[14px] m-0">
                  {isEnglish
                    ? `We currently don't have active ${categoryPretty} jobs at ${companyName}.`
                    : `No hay ofertas activas de ${categoryPretty} en ${companyName} ahora mismo.`}
                </p>
                <Link href={`/empresas/${slug}`} className="link-arrow inline-flex text-[var(--accent-primary)] text-[14px]">
                  {isEnglish ? `View all openings at ${companyName} →` : `Ver todas las vacantes de ${companyName} →`}
                </Link>
              </div>
            ) : (
              jobs.flatMap((job, index) => {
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
              })
            )}

            {/* Paginación */}
            {allJobs.length > limit && (
              <div className="col-span-full flex justify-between items-center pt-6">
                {validPage > 1 ? (
                  <Link
                    href={`/empresas/${slug}/${categoria}?page=${validPage - 1}`}
                    className="px-4 py-2 bg-white border border-gray-300 rounded-lg text-sm font-medium text-gray-700 hover:bg-gray-50"
                  >
                    {isEnglish ? '← Previous' : '← Anterior'}
                  </Link>
                ) : (
                  <div />
                )}
                <span className="text-sm text-gray-650">{isEnglish ? `Page ${validPage}` : `Página ${validPage}`}</span>
                {jobs.length === limit ? (
                  <Link
                    href={`/empresas/${slug}/${categoria}?page=${validPage + 1}`}
                    className="px-4 py-2 bg-white border border-gray-300 rounded-lg text-sm font-medium text-gray-700 hover:bg-gray-50"
                  >
                    {isEnglish ? 'Next →' : 'Siguiente →'}
                  </Link>
                ) : (
                  <div />
                )}
              </div>
            )}
          </div>
        </div>

        <div className="lg:col-span-1 space-y-6">
          <SubscribeForm location={`${companyName} (${categoryPretty})`} />
          <div className="lg:sticky lg:top-24">
            <AdBanner variant="sidebar" />
          </div>
        </div>
      </div>

      {/* Formulario de Review */}
      <div className="mt-12 max-w-3xl">
        <h2 className="text-xl font-bold text-gray-900 mb-4">{isEnglish ? 'Reviews & Opinions' : 'Opiniones sobre la empresa'}</h2>
        <CompanyReviewForm companySlug={slug} />
      </div>
    </main>
  );
}
