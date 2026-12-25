import pool from '@/lib/db';
import Link from 'next/link';
import { Metadata } from 'next';
import { getBlogPosts } from '@/lib/blog';
import { BASE_URL } from '@/lib/constants';
import { slugify } from '@/lib/slug';
import { getIndexableSectorSlugsSet } from '@/lib/seoInsights';
import { ACTIVE_MODERATED_JOB_SQL, EXCLUDED_ANONYMOUS_COMPANIES_SQL } from '@/lib/jobFiltersSql';

export const revalidate = 3600; // Cache for 1 hour

export const metadata: Metadata = {
  title: 'Mapa del Sitio HTML - Directorio de Empleo IT',
  description: 'Mapa del sitio web para navegar jerárquicamente por todas las ofertas de empleo, tecnologías, artículos de blog y empresas de tecnología en España.',
  alternates: {
    canonical: `${BASE_URL}/mapa-del-sitio`,
  }
};

const SECTORS = [
  { name: 'Informática y Tecnología (General)', slug: 'informatica-tecnologia' },
  { name: 'Desarrollo Frontend', slug: 'frontend' },
  { name: 'Desarrollo Backend', slug: 'backend' },
  { name: 'Sistemas & Cloud', slug: 'cloud' },
  { name: 'Datos & Inteligencia Artificial', slug: 'data' },
  { name: 'Desarrollo Mobile', slug: 'mobile' },
  { name: 'Trabajo Remoto IT', slug: 'informatica-tecnologia-remoto' }
];

const POPULAR_TECHS = [
  { name: 'React', slug: 'react' },
  { name: 'Angular', slug: 'angular' },
  { name: 'Vue.js', slug: 'vue' },
  { name: 'Node.js', slug: 'node' },
  { name: 'Next.js', slug: 'nextjs' },
  { name: 'Python', slug: 'python' },
  { name: 'Java', slug: 'java' },
  { name: 'PHP', slug: 'php' },
  { name: 'C# / .NET', slug: 'csharp' },
  { name: 'Go', slug: 'go' },
  { name: 'Ruby', slug: 'ruby' },
  { name: 'JavaScript', slug: 'javascript' },
  { name: 'TypeScript', slug: 'typescript' },
  { name: 'AWS (Amazon Web Services)', slug: 'aws' },
  { name: 'Docker', slug: 'docker' },
  { name: 'Kubernetes', slug: 'kubernetes' },
  { name: 'Flutter', slug: 'flutter' },
  { name: 'Kotlin', slug: 'kotlin' },
  { name: 'Swift', slug: 'swift' }
];

const CITY_HUBS = [
  { name: 'Empleo IT en Madrid', href: '/trabajo-madrid' },
  { name: 'Empleo IT en Barcelona', href: '/trabajo-barcelona' },
  { name: 'Empleo IT en Valencia', href: '/trabajo-valencia' },
  { name: 'Empleo IT en Málaga', href: '/trabajo-malaga' },
  { name: 'Empleo IT en Sevilla', href: '/trabajo-sevilla' },
  { name: 'Empleo IT en Bilbao', href: '/trabajo-bilbao' },
  { name: 'Empleo IT en Zaragoza', href: '/trabajo-zaragoza' },
  { name: 'Trabajo Remoto IT España', href: '/trabajo-remoto' },
  { name: 'Ofertas Remotas Internacionales', href: '/trabajos/empresas-internacionales' },
];

const RESOURCES_AND_TOOLS = [
  { name: `Guía de Salarios IT ${new Date().getFullYear()}`, href: '/recursos/guia-salarios-it' },
  { name: 'Guía de Entrevistas Técnicas', href: '/recursos/guia-entrevistas' },
  { name: 'Plantillas de CV Tech', href: '/recursos/plantillas-cv' },
  { name: 'Guía de Portfolio para Devs', href: '/recursos/portfolio' },
  { name: 'Primer Empleo IT / Junior', href: '/trabajos/informatica-tecnologia-junior' },
  { name: 'Trabajo Freelance IT', href: '/trabajo-freelance-it' },
  { name: 'Prácticas en Informática', href: '/practicas-informatica' },
  { name: 'Ranking de Empresas IT', href: '/ranking-empresas-it' },
  { name: 'Tendencias del Mercado IT', href: '/tendencias' },
  { name: 'Eventos y Congresos IT', href: '/eventos-it' },
  { name: 'Noticias Tech', href: '/noticias' },
  { name: 'Preguntas Frecuentes (FAQ)', href: '/faq' },
];

const REGIONAL_AND_LANG_HUBS = [
  { name: 'Feina Tech a Barcelona (Català)', href: '/ca/trabajo-barcelona' },
  { name: 'Teknologia Lana Bilbon (Euskara)', href: '/eu/trabajo-bilbao' },
  { name: 'IT & Tech Jobs in Spain (English)', href: '/en' },
];

const PAGES_LEGAL = [
  { name: 'Inicio / Buscador', href: '/' },
  { name: 'Calculadora de Salarios IT', href: '/salarios' },
  { name: 'Directorio de Empresas', href: '/empresas' },
  { name: 'Blog de Consejos Profesionales', href: '/blog' },
  { name: 'Publicar Oferta de Empleo', href: '/publicar-oferta' },
  { name: 'Sobre Nosotros', href: '/sobre-nosotros' },
  { name: 'Aviso Legal', href: '/aviso-legal' },
  { name: 'Política de Privacidad', href: '/privacy' },
  { name: 'Política Editorial y Fuentes', href: '/politica-editorial' },
];

async function getTopCompanies() {
  const client = await pool.connect();
  try {
    const res = await client.query(`
      SELECT company, COUNT(*) as count 
      FROM jobs 
      WHERE ${ACTIVE_MODERATED_JOB_SQL}
        AND ${EXCLUDED_ANONYMOUS_COMPANIES_SQL}
      GROUP BY company 
      ORDER BY count DESC 
      LIMIT 20
    `);
    return res.rows.map((row: any) => ({
      name: row.company,
      slug: slugify(row.company)
    }));
  } catch (error) {
    console.error("Error loading top companies for sitemap:", error);
    return [];
  } finally {
    client.release();
  }
}

export default async function SitemapPage() {
  const [blogPosts, topCompanies, indexableSlugs] = await Promise.all([
    getBlogPosts(),
    getTopCompanies(),
    getIndexableSectorSlugsSet(POPULAR_TECHS.map((t) => t.slug)),
  ]);

  const visibleTechs = indexableSlugs !== null
    ? POPULAR_TECHS.filter((t) => indexableSlugs.has(t.slug))
    : POPULAR_TECHS;

  const editorialGuides = blogPosts.filter(
    (post) => post.postType !== 'news' && !post.slug.startsWith('tendencias-')
  );
  const newsPosts = blogPosts.filter(
    (post) => post.postType === 'news' || post.slug.startsWith('tendencias-')
  );

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] py-12 px-4 md:px-8">
      <div className="max-w-6xl mx-auto">
        
        {/* Encabezado */}
        <div className="mb-10 text-center md:text-left">
          <h1 id="sitemap-title" className="text-4xl font-extrabold text-[var(--text-primary)] tracking-tight mb-3">
            Mapa del Sitio
          </h1>
          <p className="text-[var(--text-secondary)] text-lg max-w-2xl leading-relaxed m-0">
            Navega de forma rápida y estructurada por todas las secciones, ofertas de empleo por tecnología, ciudades, guías profesionales y empresas tecnológicas de nuestro portal.
          </p>
        </div>

        {/* Rejilla de Columnas */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8 items-stretch">
          
          {/* Columna 1: Ofertas y Sectores */}
          <section id="sitemap-sectors-techs" className="ledger-card p-6 flex flex-col">
            <h2 className="text-lg font-medium text-[var(--text-primary)] mb-4 pb-2 border-b border-[var(--border-subtle)] flex items-center gap-2">
              Sectores y Tecnologías
            </h2>
            <div className="space-y-6 flex-grow">
              <div>
                <h3 className="font-mono text-[13px] font-medium text-[var(--text-muted)] uppercase tracking-[0.04em] mb-2.5">Sectores</h3>
                <ul className="space-y-2">
                  {SECTORS.map((sector) => (
                    <li key={sector.slug}>
                      <Link 
                        href={`/trabajos/${sector.slug}`} 
                        className="text-[14px] text-[var(--accent-primary)] hover:underline font-medium"
                      >
                        {sector.name}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <h3 className="font-mono text-[13px] font-medium text-[var(--text-muted)] uppercase tracking-[0.04em] mb-2.5">Tecnologías Activas</h3>
                <ul className="space-y-2 max-h-[350px] overflow-y-auto pr-2 custom-scrollbar">
                  {visibleTechs.map((tech) => (
                    <li key={tech.slug}>
                      <Link 
                        href={`/trabajos/${tech.slug}`} 
                        className="text-[14px] text-[var(--text-secondary)] hover:text-[var(--accent-primary)] hover:underline transition-colors"
                      >
                        Empleo de {tech.name}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </section>

          {/* Columna 2: Guías del Blog y Noticias */}
          <section id="sitemap-blog" className="ledger-card p-6 flex flex-col">
            <h2 className="text-lg font-medium text-[var(--text-primary)] mb-4 pb-2 border-b border-[var(--border-subtle)]">
              Guías y Noticias
            </h2>
            <div className="space-y-5 flex-grow overflow-y-auto pr-2 max-h-[540px] custom-scrollbar">
              <div>
                <h3 className="font-mono text-[13px] font-medium text-[var(--text-muted)] uppercase tracking-[0.04em] mb-2">Blog Técnico</h3>
                <ul className="space-y-2.5">
                  {editorialGuides.map((post) => (
                    <li key={post.slug} className="flex items-start gap-2">
                      <span className="text-[var(--accent-primary)] mt-1">•</span>
                      <Link 
                        href={`/blog/${post.slug}`} 
                        className="text-[14px] text-[var(--text-secondary)] hover:text-[var(--accent-primary)] hover:underline transition-colors leading-relaxed"
                      >
                        {post.title}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
              {newsPosts.length > 0 && (
                <div className="pt-3 border-t border-[var(--border-subtle)]">
                  <h3 className="font-mono text-[13px] font-medium text-[var(--text-muted)] uppercase tracking-[0.04em] mb-2">Noticias y Tendencias</h3>
                  <ul className="space-y-2.5">
                    {newsPosts.map((post) => (
                      <li key={post.slug} className="flex items-start gap-2">
                        <span className="text-[var(--accent-primary)] mt-1">•</span>
                        <Link 
                          href={`/noticias/${post.slug}`} 
                          className="text-[14px] text-[var(--text-secondary)] hover:text-[var(--accent-primary)] hover:underline transition-colors leading-relaxed"
                        >
                          {post.title}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </section>

          {/* Columna 3: Empresas Principales */}
          <section id="sitemap-companies" className="ledger-card p-6 flex flex-col">
            <h2 className="text-lg font-medium text-[var(--text-primary)] mb-4 pb-2 border-b border-[var(--border-subtle)]">
              Empresas Destacadas
            </h2>
            <ul className="space-y-2 flex-grow overflow-y-auto pr-2 max-h-[500px] custom-scrollbar">
              {topCompanies.length > 0 ? (
                topCompanies.map((company: any) => (
                  <li key={company.slug}>
                    <Link 
                      href={`/empresas/${company.slug}`} 
                      className="text-[14px] text-[var(--text-secondary)] hover:text-[var(--accent-primary)] hover:underline transition-colors"
                    >
                      Trabajo en {company.name}
                    </Link>
                  </li>
                ))
              ) : (
                <li className="text-[14px] text-[var(--text-muted)] italic">No hay empresas disponibles en este momento.</li>
              )}
            </ul>
          </section>

          {/* Columna 4: Hubs Regionales, Recursos y Enlaces Legales */}
          <section id="sitemap-pages-legal" className="ledger-card p-6 flex flex-col space-y-6">
            <div>
              <h2 className="text-lg font-medium text-[var(--text-primary)] mb-3 pb-2 border-b border-[var(--border-subtle)]">
                Ciudades y Remoto
              </h2>
              <ul className="space-y-2">
                {CITY_HUBS.map((hub) => (
                  <li key={hub.href}>
                    <Link
                      href={hub.href}
                      className="text-[14px] text-[var(--text-secondary)] hover:text-[var(--accent-primary)] hover:underline transition-colors"
                    >
                      {hub.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <h2 className="text-lg font-medium text-[var(--text-primary)] mb-3 pb-2 border-b border-[var(--border-subtle)]">
                Recursos y Herramientas
              </h2>
              <ul className="space-y-2">
                {RESOURCES_AND_TOOLS.map((item) => (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      className="text-[14px] text-[var(--text-secondary)] hover:text-[var(--accent-primary)] hover:underline transition-colors"
                    >
                      {item.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <h2 className="text-lg font-medium text-[var(--text-primary)] mb-3 pb-2 border-b border-[var(--border-subtle)]">
                Idiomas y Corporativo
              </h2>
              <ul className="space-y-2 mb-3">
                {REGIONAL_AND_LANG_HUBS.map((item) => (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      className="text-[14px] text-[var(--accent-primary)] hover:underline font-medium"
                    >
                      {item.name}
                    </Link>
                  </li>
                ))}
              </ul>
              <ul className="space-y-2 pt-2 border-t border-[var(--border-subtle)]">
                {PAGES_LEGAL.map((page) => (
                  <li key={page.href}>
                    <Link 
                      href={page.href} 
                      className="text-[14px] text-[var(--text-secondary)] hover:text-[var(--accent-primary)] hover:underline transition-colors font-medium"
                    >
                      {page.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          </section>

        </div>

        {/* Footer del Mapa */}
        <div className="mt-12 text-center border-t border-[var(--border-subtle)] pt-6">
          <Link href="/" className="link-arrow text-[14px] font-medium inline-flex items-center min-h-[44px]">
            &larr; Volver al Buscador de Empleo IT Principal
          </Link>
        </div>

      </div>
    </main>
  );
}
