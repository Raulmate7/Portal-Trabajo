import pool from '@/lib/db';
import JobCard from '@/components/JobCard';
import AdBanner from '@/components/AdBanner';
import Link from 'next/link';
import { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import { BASE_URL, safeJsonLdString } from '@/lib/constants';
import { ACTIVE_MODERATED_JOB_SQL } from '@/lib/jobFiltersSql';
import { escapeLikePattern } from '@/lib/sqlUtils';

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

type Props = {
  params: Promise<{ ciudad: string }>;
};

const cityNamesMap: Record<string, string> = {
  'madrid': 'Madrid',
  'barcelona': 'Barcelona',
  'valencia': 'Valencia',
  'sevilla': 'Sevilla',
  'malaga': 'Málaga',
  'bilbao': 'Bilbao',
  'zaragoza': 'Zaragoza'
};

export async function generateStaticParams() {
  return [
    { ciudad: 'madrid' },
    { ciudad: 'barcelona' },
    { ciudad: 'valencia' },
    { ciudad: 'sevilla' },
    { ciudad: 'malaga' },
    { ciudad: 'bilbao' },
    { ciudad: 'zaragoza' }
  ];
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { ciudad } = await params;
  const cleanSlug = ciudad.toLowerCase().trim();
  const cityName = cityNamesMap[cleanSlug] || (ciudad.charAt(0).toUpperCase() + ciudad.slice(1));
  const canonicalTarget = cityNamesMap[cleanSlug]
    ? `${BASE_URL}/trabajo-${cleanSlug}`
    : cleanSlug === 'remoto'
      ? `${BASE_URL}/trabajo-remoto`
      : `${BASE_URL}/empleo-tech/${cleanSlug}`;

  return {
    title: `Trabajo IT en ${cityName} | Ofertas de Empleo en Tecnología`,
    description: `Encuentra las últimas ofertas de empleo tecnológico en ${cityName}. Vacantes de programación, salarios de desarrolladores y teletrabajo en ${cityName}.`,
    robots: {
      index: false,
      follow: true,
    },
    alternates: {
      canonical: canonicalTarget,
    },
    openGraph: {
      title: `Trabajo IT en ${cityName} | Ofertas de Empleo en Tecnología`,
      description: `Encuentra las últimas ofertas de empleo de programación y desarrollo de software en ${cityName}.`,
      url: canonicalTarget,
    }
  };
}

async function getCityData(ciudadSlug: string) {
  const cityName = cityNamesMap[ciudadSlug] || (ciudadSlug.charAt(0).toUpperCase() + ciudadSlug.slice(1));
  const safeCity = escapeLikePattern(cityName);
  const client = await pool.connect();
  
  try {
    // 1. Total active moderated jobs in the city
    const totalRes = await client.query(
      `SELECT COUNT(*) as count FROM jobs 
       WHERE ${ACTIVE_MODERATED_JOB_SQL} AND location ILIKE $1 ESCAPE '\\\\'`,
      [`%${safeCity}%`]
    );
    const count = parseInt(totalRes.rows[0]?.count || '0', 10);

    // 2. Most demanded technologies in the city
    const techRes = await client.query(`
      SELECT 
        SUM(CASE WHEN title ILIKE '%react%' OR description_snippet ILIKE '%react%' THEN 1 ELSE 0 END) as react,
        SUM(CASE WHEN title ILIKE '%angular%' OR description_snippet ILIKE '%angular%' THEN 1 ELSE 0 END) as angular,
        SUM(CASE WHEN title ILIKE '%vue%' OR description_snippet ILIKE '%vue%' THEN 1 ELSE 0 END) as vue,
        SUM(CASE WHEN title ILIKE '%node%' OR description_snippet ILIKE '%node%' THEN 1 ELSE 0 END) as node,
        SUM(CASE WHEN title ILIKE '%python%' OR description_snippet ILIKE '%python%' THEN 1 ELSE 0 END) as python,
        SUM(CASE WHEN (title ILIKE '%java%' AND title NOT ILIKE '%javascript%') OR (description_snippet ILIKE '%java%' AND description_snippet NOT ILIKE '%javascript%') THEN 1 ELSE 0 END) as java,
        SUM(CASE WHEN title ILIKE '%php%' OR description_snippet ILIKE '%php%' THEN 1 ELSE 0 END) as php,
        SUM(CASE WHEN title ILIKE '%c#%' OR title ILIKE '%csharp%' OR description_snippet ILIKE '%c#%' OR description_snippet ILIKE '%csharp%' THEN 1 ELSE 0 END) as csharp,
        SUM(CASE WHEN title ILIKE '%golang%' OR LOWER(title) REGEXP '(^|[^a-z0-9])go([^a-z0-9]|$)' THEN 1 ELSE 0 END) as go,
        SUM(CASE WHEN title ILIKE '%typescript%' OR description_snippet ILIKE '%typescript%' THEN 1 ELSE 0 END) as typescript,
        SUM(CASE WHEN title ILIKE '%javascript%' OR description_snippet ILIKE '%javascript%' THEN 1 ELSE 0 END) as javascript,
        SUM(CASE WHEN title ILIKE '%aws%' OR description_snippet ILIKE '%aws%' THEN 1 ELSE 0 END) as aws,
        SUM(CASE WHEN title ILIKE '%docker%' OR description_snippet ILIKE '%docker%' THEN 1 ELSE 0 END) as docker,
        SUM(CASE WHEN title ILIKE '%kubernetes%' OR description_snippet ILIKE '%kubernetes%' THEN 1 ELSE 0 END) as kubernetes
      FROM jobs 
      WHERE ${ACTIVE_MODERATED_JOB_SQL} AND location ILIKE $1 ESCAPE '\\\\'
    `, [`%${safeCity}%`]);
    
    const techRaw = techRes.rows[0] || {};
    const techData = [
      { name: 'React', count: parseInt(techRaw.react || '0', 10), slug: 'react' },
      { name: 'Angular', count: parseInt(techRaw.angular || '0', 10), slug: 'angular' },
      { name: 'Vue', count: parseInt(techRaw.vue || '0', 10), slug: 'vue' },
      { name: 'Node.js', count: parseInt(techRaw.node || '0', 10), slug: 'node' },
      { name: 'Python', count: parseInt(techRaw.python || '0', 10), slug: 'python' },
      { name: 'Java', count: parseInt(techRaw.java || '0', 10), slug: 'java' },
      { name: 'PHP', count: parseInt(techRaw.php || '0', 10), slug: 'php' },
      { name: 'C# / .NET', count: parseInt(techRaw.csharp || '0', 10), slug: 'csharp' },
      { name: 'Go', count: parseInt(techRaw.go || '0', 10), slug: 'go' },
      { name: 'TypeScript', count: parseInt(techRaw.typescript || '0', 10), slug: 'typescript' },
      { name: 'JavaScript', count: parseInt(techRaw.javascript || '0', 10), slug: 'javascript' },
      { name: 'AWS', count: parseInt(techRaw.aws || '0', 10), slug: 'aws' },
      { name: 'Docker', count: parseInt(techRaw.docker || '0', 10), slug: 'docker' },
      { name: 'Kubernetes', count: parseInt(techRaw.kubernetes || '0', 10), slug: 'kubernetes' }
    ].sort((a, b) => b.count - a.count).filter(t => t.count > 0).slice(0, 6);

    // 3. Highlighted local companies
    const companiesRes = await client.query(
      `SELECT DISTINCT company FROM jobs 
       WHERE ${ACTIVE_MODERATED_JOB_SQL} AND location ILIKE $1 ESCAPE '\\\\'
         AND company IS NOT NULL
         AND LOWER(TRIM(company)) NOT IN ('desconocida', 'confidencial', 'confidential', 'startup', 'n/a', 'unknown', 'empresa', '')
       LIMIT 5`,
      [`%${safeCity}%`]
    );
    const companies = companiesRes.rows.map((row: any) => row.company);

    // 4. List of 10 most recent jobs in that city
    const jobsRes = await client.query(
      `SELECT id, title, title_es, company, location, salary, salary_min, salary_max, created_at, url_source, description_snippet, category, is_featured FROM jobs 
       WHERE ${ACTIVE_MODERATED_JOB_SQL} AND location ILIKE $1 ESCAPE '\\\\'
       ORDER BY created_at DESC 
       LIMIT 10`,
      [`%${safeCity}%`]
    );
    const recentJobs = jobsRes.rows;

    return {
      cityName,
      citySlug: ciudadSlug,
      count,
      techData,
      companies,
      recentJobs
    };
  } catch (error) {
    console.error(`Error in getCityData for ${cityName}:`, error);
    return {
      cityName,
      citySlug: ciudadSlug,
      count: 0,
      techData: [],
      companies: [],
      recentJobs: []
    };
  } finally {
    client.release();
  }
}

export default async function CityPage({ params }: Props) {
  const { ciudad } = await params;
  const cleanSlug = ciudad.toLowerCase().trim();

  if (cityNamesMap[cleanSlug]) {
    permanentRedirect(`/trabajo-${cleanSlug}`);
  }
  if (cleanSlug === 'remoto') {
    permanentRedirect('/trabajo-remoto');
  }

  notFound();
  const {
    cityName,
    citySlug,
    count,
    techData,
    companies,
    recentJobs
  } = await getCityData(cleanSlug);

  const faqSchema = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    'mainEntity': [
      {
        '@type': 'Question',
        'name': `¿Cuántas ofertas de empleo tecnológico hay activas en ${cityName}?`,
        'acceptedAnswer': {
          '@type': 'Answer',
          'text': `Actualmente, disponemos de ${count} vacantes tecnológicas activas en la provincia de ${cityName}, abarcando desarrollo web, administración de sistemas y DevOps.`
        }
      },
      {
        '@type': 'Question',
        'name': `¿Cuáles son las tecnologías más solicitadas por las empresas en ${cityName}?`,
        'acceptedAnswer': {
          '@type': 'Answer',
          'text': `Las tecnologías más demandadas en el mercado IT de ${cityName} son ${techData.slice(0, 3).map(t => t.name).join(', ')}.`
        }
      }
    ]
  };

  return (
    <main className="min-h-screen bg-gray-50">
      <script 
        type="application/ld+json" 
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(faqSchema) }} 
      />

      {/* Hero */}
      <div className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] py-12 px-4">
        <div className="wrap">
          <span className="inline-flex items-center px-3 py-1 rounded-md bg-[var(--bg-subtle)] border border-[var(--border-subtle)] font-mono text-[13px] font-medium text-[var(--accent-primary)] uppercase tracking-[0.04em] mb-4">
            Empleo IT Local
          </span>
          <h1 className="text-3xl md:text-4xl font-medium mb-3 tracking-[-0.025em] text-[var(--text-primary)]">
            Trabajo de Tecnología en <span className="text-[var(--accent-primary)]">{cityName}</span>
          </h1>
          <p className="text-[var(--text-secondary)] text-[17px] max-w-2xl leading-[1.6]">
            Explora las últimas ofertas activas y las empresas que más están contratando perfiles tecnológicos en {cityName}.
          </p>
        </div>
      </div>

      <div className="wrap py-10 grid grid-cols-1 lg:grid-cols-3 gap-8">
        
        {/* Main column */}
        <div className="lg:col-span-2 space-y-8">
          
          {/* Ad unit */}
          <AdBanner variant="inline" />

          {/* Estadísticas de la Ciudad */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="ledger-card p-6 flex flex-col justify-between">
              <div>
                <h3 className="font-mono text-[13px] font-medium text-[var(--text-muted)] uppercase tracking-[0.04em] mb-1">Vacantes Totales</h3>
                <p className="text-[14px] text-[var(--text-secondary)]">Ofertas IT vigentes recopiladas en la web.</p>
              </div>
              <p className="text-4xl font-medium text-[var(--accent-primary)] tabular-nums mt-4">{count.toLocaleString('es-ES')}</p>
            </div>

            <div className="ledger-card p-6 flex flex-col justify-between">
              <div>
                <h3 className="font-mono text-[13px] font-medium text-[var(--text-muted)] uppercase tracking-[0.04em] mb-1">Empresas Activas</h3>
                <p className="text-[14px] text-[var(--text-secondary)]">Compañías que publican regularmente en tu zona.</p>
              </div>
              <p className="text-[14px] font-medium text-[var(--text-primary)] mt-4 leading-relaxed">
                {companies.length > 0 ? companies.join(', ') : 'Múltiples consultoras y empresas de producto'}
              </p>
            </div>
          </div>

          {/* Tecnologías más buscadas */}
          {techData.length > 0 && (
            <div className="ledger-card p-6 md:p-8">
              <h3 className="text-lg font-medium text-[var(--text-primary)] mb-4">Demandas de Tecnología en {cityName}</h3>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                {techData.map((tech) => (
                  <Link 
                    key={tech.name}
                    href={`/trabajos/${tech.slug}-en-${citySlug}`}
                    className="p-4 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:border-[var(--accent-primary)] transition-colors flex flex-col justify-between text-left group min-h-[44px]"
                  >
                    <span className="font-medium text-[var(--text-primary)] text-[14px] group-hover:text-[var(--accent-primary)]">{tech.name}</span>
                    <span className="font-mono text-[13px] text-[var(--text-muted)] tabular-nums mt-2">{tech.count} vacantes</span>
                  </Link>
                ))}
              </div>
            </div>
          )}

          {/* Listado de los 10 empleos más recientes */}
          <div className="space-y-6">
            <h3 className="text-xl font-medium text-[var(--text-primary)]">
              Últimas 10 Vacantes en {cityName}
            </h3>
            
            {recentJobs.length === 0 ? (
              <p className="text-[14px] text-[var(--text-muted)] italic">No hay ofertas recientes disponibles en este momento. Vuelve a consultar más tarde.</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {recentJobs.map((job: Job) => (
                  <JobCard key={job.id} job={job} />
                ))}
              </div>
            )}

            <div className="pt-4 text-center">
              <Link 
                href={`/trabajos/informatica-tecnologia-en-${citySlug}`}
                className="btn-primary inline-flex items-center justify-center min-h-[44px] px-6 text-[14px] font-medium"
              >
                Ver todas las ofertas en {cityName} →
              </Link>
            </div>
          </div>

        </div>

        {/* Sidebar */}
        <div className="lg:col-span-1 space-y-6">
          
          {/* Quick link other cities */}
          <div className="ledger-card p-6">
            <h3 className="text-[15px] font-medium text-[var(--text-primary)] mb-3">
              Otras Ciudades
            </h3>
            
            <div className="divide-y divide-[var(--border-subtle)] text-[14px] font-medium">
              {Object.entries(cityNamesMap)
                .filter(([slug]) => slug !== citySlug)
                .map(([slug, name]) => (
                  <Link 
                    key={slug} 
                    href={`/empleo-tech/${slug}`}
                    className="py-3 min-h-[44px] hover:text-[var(--accent-primary)] flex justify-between items-center transition-colors"
                  >
                    <span>{name}</span>
                    <span className="text-[13px] text-[var(--text-muted)]">Ver empleo →</span>
                  </Link>
                ))}
            </div>
          </div>

          {/* Sidebar Sticky Ad */}
          <div className="sticky top-24">
            <AdBanner variant="sidebar" />
          </div>

        </div>

      </div>
    </main>
  );
}
