import pool from "@/lib/db";
import JobCard from "@/components/JobCard";
import SubscribeForm from "@/components/SubscribeForm";
import PushSubscribe from "@/components/PushSubscribe";
import AdBanner from "@/components/AdBanner";
import Link from "next/link";
import { Metadata } from "next";
import { BASE_URL, safeJsonLdString } from "@/lib/constants";
import { getJobSlug } from "@/lib/slug";
import Breadcrumbs from "@/components/Breadcrumbs";
import { ACTIVE_MODERATED_JOB_SQL } from "@/lib/jobFiltersSql";
import { extractAnnualSalaryEur } from "@/lib/salary";
import { escapeLikePattern } from "@/lib/sqlUtils";
import { getIndexableSectorSlugsSet } from "@/lib/seoInsights";

export const revalidate = 3600; // Cache de 1 hora

interface Props {
  citySlug: string;
  cityName: string;
  searchParams: { [key: string]: string | string[] | undefined };
  locale?: 'es' | 'en' | 'ca' | 'eu';
}

// 1. Obtener ofertas locales con paginación
async function getCityJobs(city: string, page: number = 1) {
  const limit = 20;
  const offset = (page - 1) * limit;
  const safeCity = escapeLikePattern(city);
  const client = await pool.connect();
  try {
    const sql = `
      SELECT id, title, title_es, company, location, salary, created_at, url_source, description_snippet, category, is_featured FROM jobs 
      WHERE ${ACTIVE_MODERATED_JOB_SQL}
        AND location ILIKE $1 ESCAPE '\\\\'
      ORDER BY created_at DESC 
      LIMIT $2 OFFSET $3
    `;
    const result = await client.query(sql, [`%${safeCity}%`, limit, offset]);
    return result.rows;
  } catch (error) {
    console.error(`Error fetching jobs for ${city}:`, error);
    return [];
  } finally {
    client.release();
  }
}

// 2. Obtener estadísticas locales
async function getCityStats(city: string) {
  const safeCity = escapeLikePattern(city);
  const client = await pool.connect();
  try {
    const [totalRes, salaryRes, techRes] = await Promise.all([
      client.query(`
        SELECT COUNT(*) as count
        FROM jobs 
        WHERE ${ACTIVE_MODERATED_JOB_SQL}
          AND location ILIKE $1 ESCAPE '\\\\'
      `, [`%${safeCity}%`]),
      client.query(`
        SELECT salary, salary_min, salary_max, salary_currency
        FROM jobs
        WHERE ${ACTIVE_MODERATED_JOB_SQL}
          AND location ILIKE $1 ESCAPE '\\\\'
          AND (salary IS NOT NULL OR salary_min IS NOT NULL OR salary_max IS NOT NULL)
        ORDER BY created_at DESC
        LIMIT 400
      `, [`%${safeCity}%`]),
      client.query(`
        SELECT
          SUM(CASE WHEN title ILIKE '%react%' THEN 1 ELSE 0 END) AS react,
          SUM(CASE WHEN title ILIKE '%node%' THEN 1 ELSE 0 END) AS node,
          SUM(CASE WHEN title ILIKE '%python%' THEN 1 ELSE 0 END) AS python,
          SUM(CASE WHEN title ILIKE '%typescript%' THEN 1 ELSE 0 END) AS typescript,
          SUM(CASE WHEN (title ILIKE '%java%' AND title NOT ILIKE '%javascript%') THEN 1 ELSE 0 END) AS java,
          SUM(CASE WHEN title ILIKE '%devops%' OR title ILIKE '%docker%' OR title ILIKE '%kubernetes%' THEN 1 ELSE 0 END) AS devops,
          SUM(CASE WHEN category = 'Backend' OR title ILIKE '%backend%' THEN 1 ELSE 0 END) AS backend,
          SUM(CASE WHEN category = 'Frontend' OR title ILIKE '%frontend%' THEN 1 ELSE 0 END) AS frontend
        FROM jobs
        WHERE ${ACTIVE_MODERATED_JOB_SQL}
          AND location ILIKE $1 ESCAPE '\\\\'
      `, [`%${safeCity}%`]),
    ]);

    const salaries = (salaryRes.rows || [])
      .map((r: any) => extractAnnualSalaryEur(r, { minEur: 12000, maxEur: 180000 }))
      .filter((v: number | null): v is number => v !== null);
    
    const count = parseInt(totalRes.rows[0]?.count || '0', 10);
    const avgSalary =
      salaries.length >= 2
        ? Math.round(salaries.reduce((sum: number, v: number) => sum + v, 0) / salaries.length)
        : null;
    const rawTech = techRes.rows?.[0] || {};
    const techCounts: Record<string, number> = {
      react: Number(rawTech.react || 0),
      node: Number(rawTech.node || 0),
      python: Number(rawTech.python || 0),
      typescript: Number(rawTech.typescript || 0),
      java: Number(rawTech.java || 0),
      devops: Number(rawTech.devops || 0),
      backend: Number(rawTech.backend || 0),
      frontend: Number(rawTech.frontend || 0),
    };

    return {
      total: count,
      avgSalary,
      techCounts,
    };
  } catch (error) {
    console.error(`Error fetching stats for ${city}:`, error);
    return { total: 0, avgSalary: null };
  } finally {
    client.release();
  }
}

// 3. Editorial dinámico por ciudad
function getCityEditorial(cityName: string, totalCount: number, averageSalary: number | null, lang: string) {
  if (lang === 'en') {
    const salaryText = averageSalary 
      ? `The estimated average tech salary in ${cityName} is ${averageSalary.toLocaleString('es-ES')}€ gross per year, showing a highly competitive job market.`
      : `Tech salaries in ${cityName} vary widely depending on experience, seniority, and specific roles.`;
      
    return (
      <div className="text-[var(--text-secondary)] leading-relaxed text-[14px] md:text-[15px] space-y-4">
        <p>
          Are you looking for job opportunities in the technology sector in <strong className="text-[var(--text-primary)] font-medium">{cityName}</strong>? You have come to the right place. {cityName} is one of the main tech hubs in southern Europe, hosting thousands of startups, multinational corporate offices, and software development agencies.
        </p>
        <p>
          Currently, our portal lists <strong className="text-[var(--text-primary)] font-medium">{totalCount} active job offers</strong> in this region. {salaryText} The local tech ecosystem stands out for its high demand in roles like Software Engineers (React, Node, Java, Python), DevOps Specialists, Cloud Architects, and Data Scientists.
        </p>
        <p>
          Whether you are looking for an on-site position in a modern tech office, a hybrid schedule with flexible hours, or a local team, we update our job board every 6 hours to bring you the latest hiring options. Explore the listings below and apply today to boost your career.
        </p>
      </div>
    );
  }

  if (lang === 'ca') {
    const salaryText = averageSalary
      ? `El salari mitjà tecnològic estimat a ${cityName} se situa en ${averageSalary.toLocaleString('es-ES')}€ bruts anuals.`
      : `Les bandes salarials a ${cityName} varien segons l'experiència i les tecnologies sol·licitades.`;
    return (
      <div className="text-[var(--text-secondary)] leading-relaxed text-[14px] md:text-[15px] space-y-4">
        <p>
          Cerques feina al sector tecnològic a <strong className="text-[var(--text-primary)] font-medium">{cityName}</strong>? {cityName} concentra un dels ecosistemes digitals i d&apos;startups més actius del sud d&apos;Europa.
        </p>
        <p>
          Actualment recopilem <strong className="text-[var(--text-primary)] font-medium">{totalCount} ofertes de feina actives</strong> a la regió. {salaryText} Hi ha una demanda constant d&apos;enginyers de programari (React, Node, Java, Python), perfils DevOps/Cloud i analistes de dades.
        </p>
      </div>
    );
  }

  if (lang === 'eu') {
    const salaryText = averageSalary
      ? `${cityName}ko batez besteko soldata teknologiko estimatua ${averageSalary.toLocaleString('es-ES')}€ gordinekoa da urtean.`
      : `${cityName}ko soldata-tarteak eskarmentuaren eta eskatutako teknologien arabera aldatzen dira.`;
    return (
      <div className="text-[var(--text-secondary)] leading-relaxed text-[14px] md:text-[15px] space-y-4">
        <p>
          Teknologia sektorean lan bila zabiltza <strong className="text-[var(--text-primary)] font-medium">{cityName}n</strong>? Gure atarian tokiko enpresa eta startup nagusien lan-eskaintzak biltzen ditugu.
        </p>
        <p>
          Une honetan <strong className="text-[var(--text-primary)] font-medium">{totalCount} lan-eskaintza aktibo</strong> daude eskualdean. {salaryText} Software garatzaileak (React, Node, Java, Python), DevOps/Cloud eta datu analistak dira profil eskatuenak.
        </p>
      </div>
    );
  }

  const salaryText = averageSalary 
    ? `El salario medio tecnológico estimado en ${cityName} se sitúa en los ${averageSalary.toLocaleString('es-ES')}€ brutos anuales, reflejando un mercado laboral dinámico y competitivo.`
    : `Las bandas salariales en la provincia de ${cityName} varían de forma importante según los niveles de experiencia, perfiles y las tecnologías solicitadas.`;

  return (
    <div className="text-[var(--text-secondary)] leading-relaxed text-[14px] md:text-[15px] space-y-4">
      <p>
        ¿Estás buscando dar el siguiente salto en tu carrera tecnológica en la zona de <strong className="text-[var(--text-primary)] font-medium">{cityName}</strong>? Has llegado al portal idóneo. {cityName} se consolida año tras año como uno de los motores de empleo e innovación del sector tecnológico nacional, concentrando un gran tejido de startups innovadoras y sedes de grandes multinacionales.
      </p>
      <p>
        Actualmente recopilamos un total de <strong className="text-[var(--text-primary)] font-medium">{totalCount} ofertas de empleo activas</strong> en la región. {salaryText} El ecosistema local destaca por una alta demanda en especialidades como Ingeniería de Software (React, Node, Java, Python), perfiles DevOps/Cloud, administradores de sistemas y analistas de datos.
      </p>
      <p>
        Tanto si buscas un puesto 100% presencial en oficinas modernas en el centro de la ciudad, un modelo híbrido flexible con teletrabajo o un proyecto estable a largo plazo, actualizamos nuestros listados cada 6 horas para que no te pierdas nada. Te invitamos a explorar las vacantes disponibles abajo y postularte hoy mismo.
      </p>
    </div>
  );
}

export default async function CityLandingPage({ citySlug, cityName, searchParams, locale }: Props) {
  const page = typeof searchParams.page === 'string' ? parseInt(searchParams.page, 10) : 1;
  const validPage = isNaN(page) || page < 1 ? 1 : page;
  const lang = locale || (searchParams.lang === 'en' ? 'en' : 'es');
  const isEnglish = lang === 'en';
  const isCatalan = lang === 'ca';
  const isBasque = lang === 'eu';

  const cityTechs = [
    { name: 'React', slug: 'react', tag: 'FE' },
    { name: 'Node.js', slug: 'node', tag: 'BE' },
    { name: 'Python', slug: 'python', tag: 'PY' },
    { name: 'TypeScript', slug: 'typescript', tag: 'TS' },
    { name: 'Java', slug: 'java', tag: 'JV' },
    { name: 'DevOps', slug: 'devops', tag: 'OPS' },
    { name: 'Backend', slug: 'backend', tag: 'API' },
    { name: 'Frontend', slug: 'frontend', tag: 'UI' },
  ];

  const [jobs, stats, indexableLocalSet] = await Promise.all([
    getCityJobs(cityName, validPage),
    getCityStats(cityName),
    getIndexableSectorSlugsSet(cityTechs.map((t) => `${t.slug}-en-${citySlug}`)),
  ]);

  const routeBase = isCatalan ? `/ca/trabajo-${citySlug}` : isBasque ? `/eu/trabajo-${citySlug}` : `/trabajo-${citySlug}`;
  const queryParam = isEnglish ? '?lang=en' : '';
  const isPaged = validPage > 1;
  const hasNextPage = jobs.length === 20; // 20 por página
  const prevUrl = isPaged ? `${BASE_URL}${routeBase}${validPage > 2 ? `?page=${validPage - 1}` : ''}${isEnglish ? (validPage > 2 ? '&lang=en' : '?lang=en') : ''}` : null;
  const nextUrl = hasNextPage ? `${BASE_URL}${routeBase}?page=${validPage + 1}${isEnglish ? '&lang=en' : ''}` : null;

  const breadcrumbItems = [
    { label: isEnglish ? 'Home' : isCatalan ? 'Inici' : isBasque ? 'Hasiera' : 'Inicio', href: isEnglish ? '/en' : '/' },
    { label: isEnglish ? 'Jobs' : isCatalan ? 'Feina' : isBasque ? 'Lanak' : 'Trabajos', href: isEnglish ? '/en/trabajos/informatica-tecnologia' : '/trabajos/informatica-tecnologia' },
    { label: isEnglish ? `Jobs in ${cityName}` : isCatalan ? `Feina a ${cityName}` : isBasque ? `Lanak ${cityName}n` : `Empleo en ${cityName}` }
  ];

  const faqItems = [
    {
      question: isEnglish 
        ? `Are there active job offers in ${cityName} currently?` 
        : isCatalan
          ? `Hi ha ofertes de feina a ${cityName} actualment?`
          : isBasque
            ? `Ba al dago lan-eskaintzarik ${cityName}n une honetan?`
            : `¿Hay ofertas de empleo en ${cityName} actualmente?`,
      answer: isEnglish 
        ? `Yes, currently we have ${stats.total} active job offers in ${cityName} on our portal. You can find opportunities in frontend, backend, data, and cloud.` 
        : isCatalan
          ? `Sí, actualment tenim ${stats.total} ofertes de feina actives a ${cityName} i rodalies en el nostre portal tech.`
          : isBasque
            ? `Bai, une honetan ${stats.total} lan-eskaintza aktibo ditugu ${cityName}n eta inguruetan gure atarian.`
            : `Sí, actualmente contamos con ${stats.total} ofertas de trabajo activas en ${cityName} y alrededores en nuestro portal. Puedes filtrar y encontrar vacantes de frontend, backend, sistemas y datos.`
    },
    stats.avgSalary ? {
      question: isEnglish 
        ? `What is the average tech salary in ${cityName}?` 
        : isCatalan
          ? `Quin és el salari mitjà tecnològic a ${cityName}?`
          : isBasque
            ? `Zein da ${cityName}ko batez besteko soldata teknologikoa?`
            : `¿Cuál es el salario medio tecnológico en ${cityName}?`,
      answer: isEnglish 
        ? `The estimated average salary for a tech professional in ${cityName} is approximately ${stats.avgSalary.toLocaleString('es-ES')}€ gross per year, calculated based on active offers that specify a salary range.` 
        : isCatalan
          ? `El salari mitjà estimat a ${cityName} és d'uns ${stats.avgSalary.toLocaleString('es-ES')}€ bruts anuals.`
          : isBasque
            ? `${cityName}ko batez besteko soldata estimatua ${stats.avgSalary.toLocaleString('es-ES')}€ gordinekoa da urtean.`
            : `El salario medio estimado para un profesional tecnológico en la zona de ${cityName} es de aproximadamente ${stats.avgSalary.toLocaleString('es-ES')}€ brutos anuales, obtenido de las ofertas que publican sueldo.`
    } : null,
    {
      question: isEnglish 
        ? `Which tech profiles are most demanded in ${cityName}?` 
        : isCatalan
          ? `Quins perfils tecnològics són els més buscats a ${cityName}?`
          : isBasque
            ? `Zein profil teknologiko dira eskatuenak ${cityName}n?`
            : `¿Qué perfiles tecnológicos son los más buscados en ${cityName}?`,
      answer: isEnglish 
        ? `The most sought-after profiles include software developers (React, TypeScript, Java), DevOps engineers, system administrators, and QA specialists.` 
        : isCatalan
          ? `Entre els perfils més demandats a ${cityName} hi ha desenvolupadors de programari (React, TypeScript, Java), enginyers cloud, DevOps i perfils d'anàlisi de dades.`
          : isBasque
            ? `${cityName}n gehien eskatzen diren profilen artean software garatzaileak (React, TypeScript, Java), cloud ingeniariak, DevOps eta datu-analistak daude.`
            : `Entre los perfiles más demandados en ${cityName} se encuentran desarrolladores de software (React, TypeScript, Java), ingenieros cloud, DevOps, y perfiles de análisis de datos.`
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

  const itemListJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: isEnglish ? `Tech Jobs in ${cityName}` : `Ofertas de empleo IT en ${cityName}`,
    description: isEnglish
      ? `Active technology job openings in ${cityName}.`
      : `Listado de vacantes tecnológicas activas en ${cityName}.`,
    numberOfItems: jobs.length,
    itemListElement: jobs.map((job: any, idx: number) => ({
      '@type': 'ListItem',
      position: (validPage - 1) * 30 + idx + 1,
      url: `${BASE_URL}/job/${getJobSlug(job)}`,
      name: `${job.title_es || job.title}${job.company ? ` - ${job.company}` : ''}`,
    })),
  };

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] font-sans">
      {prevUrl && <link rel="prev" href={prevUrl} />}
      {nextUrl && <link rel="next" href={nextUrl} />}
      <link 
        rel="alternate" 
        type="application/rss+xml" 
        title={`Portal Trabajo IT — Feed de Empleo en ${cityName}`} 
        href={`${BASE_URL}/feed.xml?location=${encodeURIComponent(cityName)}`} 
      />
      
      <script 
        type="application/ld+json" 
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(faqJsonLd) }} 
      />
      <script 
        type="application/ld+json" 
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(itemListJsonLd) }} 
      />

      {/* Cabecera Operativa Compacta */}
      <header className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] pt-[calc(var(--nav)+24px)] pb-8">
        <div className="wrap space-y-5">
          <Breadcrumbs items={breadcrumbItems} />

          <div className="max-w-3xl space-y-2.5">
            <span className="font-mono text-[13px] font-medium text-[var(--accent-primary)] block">
              {isEnglish ? `TECH HUB · ${cityName.toUpperCase()}` : isCatalan ? `FEINA TECH · ${cityName.toUpperCase()}` : isBasque ? `LANAK · ${cityName.toUpperCase()}` : `EMPLEO TECH · ${cityName.toUpperCase()}`}
            </span>
            <h1 className="text-[length:var(--t-h2)] font-medium leading-[1.08] tracking-[var(--display-tracking)] text-[var(--text-primary)] m-0">
              {isEnglish
                ? `Tech and programming jobs in ${cityName}`
                : isCatalan
                ? `Feina d'informàtica i desenvolupament a ${cityName}`
                : isBasque
                ? `Informatika eta garapen lanak hemen: ${cityName}`
                : `Trabajo de informática y desarrollo en ${cityName}`}
            </h1>
            <p className="text-[16px] text-[var(--text-secondary)] leading-relaxed m-0">
              {isEnglish
                ? `Active roles in React, Python, Java, DevOps, Cloud, and Data in ${cityName}. Updated every 6 hours.`
                : isCatalan
                ? `Ofertes de programació, sistemes, dades i núvol a ${cityName}. Actualitzades cada 6 hores.`
                : isBasque
                ? `Programazio, sistema, datu eta hodeiko lan-eskaintzak ${cityName}n. 6 orduro eguneratua.`
                : `Vacantes activas de programación, sistemas, datos y cloud en ${cityName}. Actualizadas cada 6 horas.`}
            </p>
          </div>

          {/* Banda de Resumen de Mercado en 1 fila (4 celdas) */}
          <div className="grid grid-cols-2 lg:grid-cols-4 border border-[var(--border-subtle)] rounded-[var(--r-md)] bg-[var(--bg-canvas)] divide-y lg:divide-y-0 lg:divide-x divide-[var(--border-subtle)]">
            <div className="p-4">
              <span className="block font-mono text-[13px] text-[var(--text-muted)]">
                {isEnglish ? 'Active roles' : isCatalan ? 'Vacants actives' : isBasque ? 'Lanpostu aktiboak' : 'Vacantes activas'}
              </span>
              <span className="font-mono tabular-nums text-[22px] font-medium text-[var(--text-primary)]">
                {stats.total.toLocaleString('es-ES')}
              </span>
            </div>
            <div className="p-4">
              <span className="block font-mono text-[13px] text-[var(--text-muted)]">
                {isEnglish ? 'Estimated avg salary' : isCatalan ? 'Salari mitjà estimat' : isBasque ? 'Batez besteko soldata' : 'Salario medio estimado'}
              </span>
              <span className="font-mono tabular-nums text-[22px] font-medium text-[var(--status-emerald)]">
                {stats.avgSalary ? `${stats.avgSalary.toLocaleString('es-ES')}€` : 'N/D'}
              </span>
              {!stats.avgSalary && (
                <Link href="/salarios" className="block text-[11px] text-[var(--accent-primary)] hover:underline mt-0.5">
                  Consultar bandas en Calculadora Salarial →
                </Link>
              )}
            </div>
            <div className="p-4">
              <span className="block font-mono text-[13px] text-[var(--text-muted)]">
                {isEnglish ? 'Hub' : 'Localización'}
              </span>
              <span className="font-mono text-[18px] font-medium text-[var(--text-primary)] truncate block">
                {cityName}
              </span>
            </div>
            <div className="p-4">
              <span className="block font-mono text-[13px] text-[var(--text-muted)]">
                {isEnglish ? 'Update cadence' : 'Actualización'}
              </span>
              <span className="font-mono tabular-nums text-[22px] font-medium text-[var(--text-primary)]">
                &lt; 6h
              </span>
            </div>
          </div>
        </div>
      </header>

      {/* Enlaces Rápidos a Tecnologías de esta ciudad (Interlinking SEO) */}
      <section className="wrap pt-8 pb-4 space-y-4">
        <div className="max-w-3xl">
          <h2 className="text-[20px] font-medium tracking-[-0.02em] text-[var(--text-primary)] m-0">
            {isEnglish ? `Search jobs in ${cityName} by stack` : `Buscar empleo en ${cityName} por tecnología`}
          </h2>
          <p className="text-[14px] text-[var(--text-secondary)] mt-1 mb-0">
            {isEnglish
              ? `Direct listings for the most requested technical profiles in ${cityName}.`
              : `Acceso directo a las especialidades más demandadas en el mercado informático de ${cityName}.`}
          </p>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {cityTechs
            .filter((tech) => !indexableLocalSet || indexableLocalSet.has(`${tech.slug}-en-${citySlug}`))
            .concat(
              indexableLocalSet && cityTechs.every((t) => !indexableLocalSet.has(`${t.slug}-en-${citySlug}`))
                ? cityTechs.slice(0, 4)
                : []
            )
            .map((tech) => {
              const localSlug = `${tech.slug}-en-${citySlug}`;
              const isLocalIndexable = !indexableLocalSet || indexableLocalSet.has(localSlug);
              const baseTechPath = isLocalIndexable ? `/trabajos/${localSlug}` : `/trabajos/${tech.slug}`;
              const techHref = isEnglish ? `/en${baseTechPath}` : baseTechPath;
              return (
                <Link
                  key={tech.slug}
                  href={techHref}
                  className="ledger-card ledger-card-interactive flex items-center gap-3 p-3.5 min-h-[52px] group"
                >
                  <span className="w-9 h-9 rounded-[var(--r-sm)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)] font-mono text-[13px] font-medium text-[var(--accent-primary)] flex items-center justify-center shrink-0">
                    {tech.tag}
                  </span>
                  <span className="flex-1 text-[14px] font-medium text-[var(--text-primary)] group-hover:text-[var(--accent-primary)] transition-colors">
                    {tech.name}
                  </span>
                  {typeof stats.techCounts?.[tech.slug] === 'number' && stats.techCounts[tech.slug] > 0 && (
                    <span className="font-mono text-[12px] tabular-nums text-[var(--text-muted)]">
                      {stats.techCounts[tech.slug]}
                    </span>
                  )}
                </Link>
              );
            })}
        </div>
      </section>

      {/* Layout Principal de Contenido */}
      <div className="wrap py-8 border-t border-[var(--border-subtle)] mt-4">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Columna de Ofertas */}
          <div className="lg:col-span-8 space-y-6">
            {/* Editorial por Ciudad */}
            <div className="ledger-card p-6 md:p-7">
              <h2 className="text-[18px] font-medium tracking-[-0.015em] text-[var(--text-primary)] mb-2.5 mt-0">
                {isEnglish ? `The tech job market in ${cityName}` : isCatalan ? `El mercat tecnològic a ${cityName}` : isBasque ? `Teknologia lan-merkatua ${cityName}n` : `El mercado laboral tecnológico en ${cityName}`}
              </h2>
              <div className="text-[14px] text-[var(--text-secondary)] leading-relaxed">
                {getCityEditorial(cityName, stats.total, stats.avgSalary, lang)}
              </div>
            </div>

            <h3 className="text-[18px] font-medium tracking-[-0.015em] text-[var(--text-primary)] pt-1 m-0">
              {isEnglish ? `Recent tech offers in ${cityName}` : isCatalan ? `Ofertes IT recents a ${cityName}` : isBasque ? `Azken IT eskaintzak ${cityName}n` : `Ofertas de empleo IT recientes en ${cityName}`}
            </h3>
            
            {jobs && jobs.length > 0 ? (
              <>
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {jobs.flatMap((job: any, index: number) => {
                    const card = <JobCard key={job.id} job={job} lang={lang} prefetch={index < 5} />;
                    if (index === 3) {
                      return [
                        <div key={`ad-inline-${job.id}`} className="col-span-full my-2">
                          <AdBanner variant="inline" />
                        </div>,
                        card
                      ];
                    }
                    return [card];
                  })}
                </div>

                {/* Controles de Paginación */}
                <div className="flex justify-between items-center pt-6 border-t border-[var(--border-subtle)]">
                  {validPage > 1 ? (
                    <Link
                      href={`${routeBase}?page=${validPage - 1}${isEnglish ? '&lang=en' : ''}`}
                      className="ui-card ui-card-interactive ui-btn-press px-4 py-2 rounded-lg text-xs font-medium text-[var(--text-primary)]"
                    >
                      {isEnglish ? '← Previous' : isCatalan ? '← Anterior' : isBasque ? '← Aurrekoa' : '← Anterior'}
                    </Link>
                  ) : (
                    <div />
                  )}
                  <span className="font-mono tabular-nums text-xs text-[var(--text-muted)]">
                    {isEnglish ? `Page ${validPage}` : isCatalan ? `Pàgina ${validPage}` : isBasque ? `${validPage}. orria` : `Página ${validPage}`}
                  </span>
                  {jobs.length === 20 ? (
                    <Link
                      href={`${routeBase}?page=${validPage + 1}${isEnglish ? '&lang=en' : ''}`}
                      className="ui-card ui-card-interactive ui-btn-press px-4 py-2 rounded-lg text-xs font-medium text-[var(--text-primary)]"
                    >
                      {isEnglish ? 'Next →' : isCatalan ? 'Següent →' : isBasque ? 'Hurrengoa →' : 'Siguiente →'}
                    </Link>
                  ) : (
                    <div />
                  )}
                </div>
              </>
            ) : (
              <div className="ui-card text-center py-16 px-6 rounded-xl">
                <div className="w-10 h-10 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-[var(--text-muted)] flex items-center justify-center mx-auto mb-3">
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.75" d="M21 21l-4.35-4.35M10.5 18a7.5 7.5 0 100-15 7.5 7.5 0 000 15z" />
                  </svg>
                </div>
                <h3 className="text-base font-semibold text-[var(--text-primary)]">
                  {isEnglish
                    ? 'No job offers available right now'
                    : isCatalan
                      ? `No hi ha ofertes de feina a ${cityName} ara mateix`
                      : isBasque
                        ? `Ez dago lan-eskaintzarik ${cityName}n une honetan`
                        : `No hay ofertas de empleo en ${cityName} ahora mismo`}
                </h3>
                <p className="text-[13px] text-[var(--text-secondary)] mt-1">
                  {isEnglish
                    ? 'Check back soon for new openings.'
                    : isCatalan
                      ? 'Torna més tard per veure noves ofertes publicades.'
                      : isBasque
                        ? 'Itzuli geroago eskaintza berriak ikusteko.'
                        : 'Vuelve más tarde para ver nuevas ofertas publicadas.'}
                </p>
                <Link href={isEnglish ? '/?lang=en' : '/'} className="inline-flex items-center min-h-[44px] mt-4 text-[13px] font-medium text-[var(--accent-primary)] hover:underline">
                  {isEnglish
                    ? 'Go back to main search →'
                    : isCatalan
                      ? 'Tornar al cercador principal →'
                      : isBasque
                        ? 'Itzuli bilatzaile nagusira →'
                        : 'Volver al buscador principal →'}
                </Link>
              </div>
            )}

            {/* FAQ Visual para SEO y E-E-A-T */}
            {faqItems.length > 0 && (
              <div className="ui-card p-6 md:p-7 rounded-xl mt-8">
                <h2 className="text-lg font-semibold tracking-tight text-[var(--text-primary)] mb-5">
                  {isEnglish
                    ? `Frequently Asked Questions about ${cityName} IT Jobs`
                    : isCatalan
                      ? `Preguntes freqüents sobre l'ocupació IT a ${cityName}`
                      : isBasque
                        ? `${cityName}ko IT enpleguari buruzko ohiko galderak`
                        : `Preguntas Frecuentes sobre el Empleo IT en ${cityName}`}
                </h2>
                <div className="space-y-5 divide-y divide-[var(--border-subtle)]">
                  {faqItems.map((item, idx) => (
                    <div key={idx} className={idx > 0 ? "pt-4" : ""}>
                      <h3 className="text-sm font-semibold text-[var(--text-primary)] mb-1.5">{item.question}</h3>
                      <p className="text-[13px] sm:text-sm text-[var(--text-secondary)] leading-relaxed m-0">{item.answer}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

          </div>

          {/* Sidebar */}
          <aside className="lg:col-span-4 space-y-5 lg:sticky lg:top-[88px]">
            <SubscribeForm location={cityName} />
            <PushSubscribe />
            <div className="space-y-6">
              <AdBanner variant="sidebar" />
            </div>
          </aside>

        </div>
      </div>
    </main>
  );
}
