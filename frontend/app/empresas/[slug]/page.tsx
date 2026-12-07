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
import { BASE_URL , safeJsonLdString } from "@/lib/constants";
import { getJobSlug, slugify } from "@/lib/slug";
import { extractAnnualSalaryEur } from "@/lib/salary";
import CompanyReviewForm from "@/components/CompanyReviewForm";
import ReportReviewModal from "@/components/ReportReviewModal";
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

const techSlugMap: Record<string, string> = {
  'React': 'react',
  'Angular': 'angular',
  'Vue': 'vue',
  'Node.js': 'node',
  'Python': 'python',
  'java': 'java',
  'Java': 'java',
  'TypeScript': 'typescript',
  'JavaScript': 'javascript',
  'AWS': 'aws',
  'Docker': 'docker',
  'Kubernetes': 'kubernetes',
  'Next.js': 'nextjs',
  'Flutter': 'flutter',
  'SQL': 'sql',
  'PHP': 'php',
  'C# / .NET': 'csharp',
  'Go': 'go',
  'Symfony': 'php',
  'Laravel': 'php',
  'Spring Boot': 'java'
};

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

const getAllJobsByCompany = cache(async (companySlug: string) => {
  const client = await pool.connect();
  try {
    let matchedCompany: string | null = null;
    try {
      const compRes = await client.query(
        "SELECT canonical_name AS name FROM companies WHERE slug = $1 LIMIT 1",
        [companySlug]
      );
      if (compRes.rows.length > 0 && compRes.rows[0].name) {
        matchedCompany = compRes.rows[0].name;
      }
    } catch {
      // companies table lookup fallback below
    }

    if (!matchedCompany) {
      const resCompanies = await client.query(
        `SELECT DISTINCT company FROM jobs
         WHERE is_active = TRUE
           AND (moderation_status IS NULL OR moderation_status NOT IN ('pending_ai','flagged_ai','manual_rejected'))
           AND company IS NOT NULL
           AND LOWER(TRIM(company)) NOT IN ('desconocida', 'startup', 'confidencial', 'confidential', 'n/a', 'unknown', 'empresa', '')`
      );
      const targetCompany = resCompanies.rows.find(
        (row: any) => slugify(row.company) === companySlug
      );
      matchedCompany = targetCompany?.company || null;
    }

    if (!matchedCompany) {
      return [];
    }

    const sql = `
      SELECT id, title, title_es, company, location, url_source, description_snippet, category, created_at, salary, salary_min, salary_max, salary_currency, work_mode, is_featured
      FROM jobs
      WHERE is_active = TRUE
        AND (moderation_status IS NULL OR moderation_status NOT IN ('pending_ai','flagged_ai','manual_rejected'))
        AND LOWER(company) = LOWER($1)
      ORDER BY created_at DESC
      LIMIT 500
    `;
    const res = await client.query(sql, [matchedCompany]);
    return res.rows as Job[];
  } catch (error) {
    console.error("Error cargando ofertas de la empresa:", error);
    return [];
  } finally {
    client.release();
  }
});

function calculateCompanyStats(jobs: Job[]) {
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
  const lang = resolvedSearchParams.lang === 'en' ? 'en' : 'es';
  const isEnglish = lang === 'en';

  const allJobs = await getAllJobsByCompany(slug);
  
  if (!allJobs || allJobs.length === 0) {
    return {
      title: isEnglish
        ? { absolute: 'Company not found | IT Job Portal' }
        : 'Empresa no encontrada',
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
    ? `Reviews and Jobs at ${companyName} (${totalJobs} openings)`
    : `Opiniones y Empleo en ${companyName} (${totalJobs} ofertas)`;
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

  const queryParam = isEnglish ? '?lang=en' : '';
  const metadata: Metadata = {
    title: isEnglish ? { absolute: `${titleSeo} | IT Job Portal` } : titleSeo,
    description: description,
    alternates: {
      canonical: `${BASE_URL}/empresas/${slug}${queryParam}`,
      languages: {
        'es-ES': `${BASE_URL}/empresas/${slug}`,
        'en': `${BASE_URL}/empresas/${slug}?lang=en`,
        'x-default': `${BASE_URL}/empresas/${slug}`,
      }
    },
    openGraph: {
      title: isEnglish ? `Reviews and Job Offers at ${companyName} - Recent Openings` : `Opiniones y Ofertas de Empleo en ${companyName} - Vacantes Recientes${isPaged ? ` (Página ${page})` : ''}`,
      description: description,
      url: `${BASE_URL}/empresas/${slug}${queryParam}`,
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

  if (isPaged) {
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

  const allJobs = await getAllJobsByCompany(slug);

  if (!allJobs || allJobs.length === 0) {
    notFound();
  }

  const companyName = allJobs[0].company;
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

  const queryParam = isEnglish ? '?lang=en' : '';
  const crossLinks: { label: string; href: string }[] = [];
  if (techStack.length > 0 && uniqueCities.length > 0) {
    const topTech = techStack[0];
    const techSlug = techSlugMap[topTech] || 'informatica-tecnologia';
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

  // Paginación en memoria
  const limit = 20;
  const offset = (validPage - 1) * limit;
  const jobs = allJobs.slice(offset, offset + limit);

  const reviews = await getCompanyReviews(slug);
  const realReviewsCount = reviews.length;
  const realReviewsSum = reviews.reduce((sum: number, r: any) => sum + r.rating, 0);
  const reviewCount = realReviewsCount;
  const ratingValue = realReviewsCount > 0 ? (realReviewsSum / realReviewsCount).toFixed(1) : null;

  const breadcrumbItems = [
    { label: isEnglish ? 'Home' : 'Inicio', href: isEnglish ? '/?lang=en' : '/' },
    { label: isEnglish ? 'Companies' : 'Empresas', href: isEnglish ? '/empresas?lang=en' : '/empresas' },
    { label: companyName }
  ];

  const organizationJsonLd: Record<string, any> = {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: companyName,
    url: `${BASE_URL}/empresas/${slug}`,
    logo: `${BASE_URL}/og-image.png`,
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
    itemListElement: allJobs.map((job, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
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
        <div className="flex flex-wrap items-center gap-3.5">
          <h1 className="text-3xl font-extrabold text-gray-900">
            {isEnglish ? `Jobs at ${companyName}` : `Empleo en ${companyName}`}
          </h1>
          <ShareButton title={isEnglish ? `Jobs at ${companyName}` : `Empleo en ${companyName}`} company={companyName} />
        </div>
        <Link href={isEnglish ? '/?lang=en' : '/'} className="link-arrow text-[var(--accent-primary)] text-[14px]">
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
                    const slug = techSlugMap[tech] || 'informatica-tecnologia';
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

            {Object.keys(categoryCounts).length > 0 && (
              <div className="border-t border-[var(--border-subtle)] pt-4 mt-4">
                <h3 className="font-mono text-[13px] font-medium text-[var(--text-muted)] mb-2.5 mt-0">
                  {isEnglish ? 'Browse jobs by department:' : 'Filtrar ofertas por departamento:'}
                </h3>
                <div className="flex flex-wrap gap-2">
                  {Object.entries(categoryCounts).map(([catSlug, count]) => {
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
                  href={`/empresas/${slug}?page=${validPage - 1}${isEnglish ? '&lang=en' : ''}`}
                  className="px-4 py-2 bg-white border border-gray-300 rounded-lg text-sm font-medium text-gray-700 hover:bg-gray-50"
                >
                  {isEnglish ? '← Previous' : '← Anterior'}
                </Link>
              ) : (
                <div />
              )}
              <span className="text-sm text-gray-600">{isEnglish ? `Page ${validPage}` : `Página ${validPage}`}</span>
              {jobs.length === 20 ? (
                <Link
                  href={`/empresas/${slug}?page=${validPage + 1}${isEnglish ? '&lang=en' : ''}`}
                  className="px-4 py-2 bg-white border border-gray-300 rounded-lg text-sm font-medium text-gray-700 hover:bg-gray-50"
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
            <div className="bg-white rounded-xl border border-gray-150 shadow-sm p-6">
              <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-2 mb-4">
                <h2 className="text-xl font-bold text-gray-900 flex items-center gap-2">
                  <span>💬</span> {isEnglish ? `Employee Reviews at ${companyName}` : `Opiniones de Empleados en ${companyName}`}
                </h2>
                <span className="text-[13px] font-mono text-[var(--text-secondary)] bg-[var(--bg-subtle)] px-2.5 py-1 rounded-[var(--r-sm)] border border-[var(--border-subtle)] self-start sm:self-auto">
                  {isEnglish ? 'Unverified UGC (EU Omnibus Directive)' : 'Opiniones no verificadas (Directiva Omnibus UE)'}
                </span>
              </div>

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
                <p className="text-sm text-gray-500 italic mb-2">
                  {isEnglish 
                    ? `No user reviews yet. Be the first to share your experience about the work environment or interviews at ${companyName}!`
                    : `Aún no hay opiniones de usuarios. ¡Sé el primero en compartir tu experiencia sobre el ambiente de trabajo o entrevistas en ${companyName}!`}
                </p>
              ) : (
                <div className="space-y-6">
                  {reviews.map((rev: any, idx: number) => (
                    <div key={idx} className="border-b border-gray-100 last:border-0 pb-6 last:pb-0">
                      <div className="flex justify-between items-start gap-4 mb-3">
                        <div>
                          <span className="text-sm font-semibold text-gray-900 block">
                            {rev.role || 'Puesto no especificado'}
                          </span>
                          <span className="text-[13px] text-gray-500 block">
                            Publicado el {new Date(rev.created_at).toLocaleDateString('es-ES', {
                              year: 'numeric',
                              month: 'long',
                              day: 'numeric',
                            })}
                          </span>
                        </div>
                        <div className="flex flex-col items-end gap-1.5">
                          <div className="flex gap-0.5 bg-amber-50 px-2 py-1 rounded-lg border border-amber-100/50">
                            {[1, 2, 3, 4, 5].map((star) => (
                              <span
                                key={star}
                                className={star <= rev.rating ? "text-amber-500 text-sm font-bold" : "text-gray-200 text-sm"}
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
                      <p className="text-sm text-gray-650 whitespace-pre-line leading-relaxed">
                        {rev.review_text}
                      </p>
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
