import React from 'react';
import { Metadata } from 'next';
import Link from 'next/link';
import AdBanner from '@/components/AdBanner';
import { getCourseraUrl } from '@/lib/affiliates';
import { BASE_URL , safeJsonLdString } from '@/lib/constants';
import Breadcrumbs from '@/components/Breadcrumbs';

export const revalidate = 86400; // Cache de 24 horas

type Props = {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
};

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const resolvedSearchParams = await searchParams;
  const lang = resolvedSearchParams.lang === 'en' ? 'en' : 'es';
  const isEnglish = lang === 'en';

  const title = isEnglish 
    ? 'Developer Tools & Resources' 
    : 'Herramientas para Programadores y Recursos Tech';
  const ogTitle = isEnglish ? `${title} | IT Job Portal` : title;
  
  const description = isEnglish
    ? 'Discover the best developer utilities, IDEs, cloud hosting providers, and technical training platform recommendations.'
    : 'Descubre las mejores utilidades de desarrollo, IDEs de programación, servidores cloud, bases de datos y plataformas formativas.';

  return {
    title: isEnglish ? { absolute: ogTitle } : title,
    description,
    alternates: {
      canonical: `${BASE_URL}/herramientas`,
      languages: {
        'es-ES': `${BASE_URL}/herramientas`,
        'en': `${BASE_URL}/herramientas?lang=en`,
        'x-default': `${BASE_URL}/herramientas`,
      }
    },
    openGraph: {
      title: ogTitle,
      description,
      url: `${BASE_URL}/herramientas`,
      images: [
        {
          url: `${BASE_URL}/og-image.png`,
          width: 1200,
          height: 630,
          alt: 'Herramientas para Programadores y Recursos Tech',
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [`${BASE_URL}/og-image.png`],
    }
  };
}

export default async function HerramientasPage({ searchParams }: Props) {
  const resolvedSearchParams = await searchParams;
  const lang = resolvedSearchParams.lang === 'en' ? 'en' : 'es';
  const isEnglish = lang === 'en';

  const tools = {
    software: {
      title: isEnglish ? '💻 IDEs & Development Utilities' : '💻 IDEs y Utilidades de Desarrollo',
      items: [
        {
          name: 'JetBrains IDEs',
          desc: isEnglish 
            ? 'IntelliJ IDEA, WebStorm, PyCharm, PhpStorm. The most powerful developer IDEs in the industry.' 
            : 'IntelliJ IDEA, WebStorm, PyCharm, PhpStorm. Las herramientas más potentes para desarrollo profesional.',
          tag: 'JetBrains',
          cta: isEnglish ? 'Try JetBrains' : 'Probar JetBrains',
          href: 'https://www.jetbrains.com/company/partners/referral/',
          featured: true,
        },
        {
          name: 'Visual Studio Code',
          desc: isEnglish 
            ? 'The most popular free open-source code editor. Highly extensible, lightweight and customizable.' 
            : 'El editor gratuito de código abierto más popular del mundo. Extremadamente extensible, ligero y personalizable.',
          tag: 'Microsoft',
          cta: isEnglish ? 'Download VS Code' : 'Descargar Editor',
          href: 'https://code.visualstudio.com/',
          featured: false,
        },
        {
          name: 'Warp Terminal',
          desc: isEnglish 
            ? 'A modern, AI-powered terminal for developers. Write command lines faster with search and autocompletion.' 
            : 'Una terminal moderna con inteligencia artificial integrada. Escribe comandos más rápido con autocompletado y búsqueda.',
          tag: 'Warp',
          cta: isEnglish ? 'Get Warp' : 'Descargar Warp',
          href: 'https://www.warp.dev/',
          featured: false,
        }
      ]
    },
    hosting: {
      title: isEnglish ? '☁️ Cloud Hosting & Databases' : '☁️ Servidores Cloud y Hosting',
      items: [
        {
          name: 'DigitalOcean Cloud',
          desc: isEnglish 
            ? 'Deploy VPS (droplets), databases and Kubernetes easily. Get $200 free credit to launch your personal projects.' 
            : 'Despliega servidores VPS (droplets), bases de datos y Kubernetes de forma ágil. Consigue 200$ gratis para tus proyectos.',
          tag: 'DigitalOcean',
          cta: isEnglish ? 'Get $200 Free Credit' : 'Conseguir 200$ Gratis',
          href: 'https://m.do.co/c/52bf01704253',
          featured: true,
        },
        {
          name: 'Hostinger Hosting',
          desc: isEnglish 
            ? 'High speed shared hosting for portfolios, personal blogs and WordPress with domain and free SSL.' 
            : 'Hosting compartido de alta velocidad para portafolios web, blogs y WordPress con dominio y certificado SSL gratuito.',
          tag: 'Hostinger',
          cta: isEnglish ? 'Get Discount' : 'Ver Descuentos',
          href: 'https://www.hostinger.es/',
          featured: false,
        },
        {
          name: 'Supabase Serverless DB',
          desc: isEnglish 
            ? 'The open source Firebase alternative. Build PostgreSQL databases, user auth, and real-time APIs in minutes.' 
            : 'La alternativa de código abierto a Firebase. Crea bases de datos PostgreSQL, autenticación y APIs en minutos.',
          tag: 'Supabase',
          cta: isEnglish ? 'Start Supabase' : 'Iniciar Gratis',
          href: 'https://supabase.com/',
          featured: false,
        }
      ]
    },
    cursos: {
      title: isEnglish ? '🎓 Top Training & Certifications' : '🎓 Cursos y Formación Tecnológica',
      items: [
        {
          name: 'Udemy Specialization Courses',
          desc: isEnglish 
            ? 'Access the best online courses in web development, Python, Node, Java and React at promotional rates.' 
            : 'Accede a los mejores cursos online de desarrollo web, Python, Node, Java y React con tarifas promocionales.',
          tag: 'Udemy',
          cta: isEnglish ? 'Explore Courses' : 'Explorar Cursos',
          href: 'https://trk.udemy.com/9VMAEj?subid=herramientas_page',
          featured: true,
        },
        {
          name: 'Coursera Professional Certifications',
          desc: isEnglish 
            ? 'Official career certificates from Google, IBM, Meta and AWS. Accelerate your job search and stand out.' 
            : 'Certificados profesionales oficiales de Google, IBM, Meta y AWS. Acelera tu búsqueda de empleo y destaca.',
          tag: 'Coursera',
          cta: isEnglish ? 'View Certificates' : 'Ver Certificados',
          href: getCourseraUrl('herramientas_page'),
          featured: false,
        }
      ]
    }
  };

  const allTools = Object.values(tools).flatMap(s => s.items);
  const toolsItemListSchema = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    'name': isEnglish ? 'Developer Tools & Resources' : 'Herramientas para Programadores y Recursos Tech',
    'description': isEnglish 
      ? 'Discover the best developer utilities, IDEs, cloud hosting providers, and technical training platforms.' 
      : 'Descubre las mejores utilidades de desarrollo, IDEs de programación, servidores cloud, bases de datos y plataformas formativas.',
    'numberOfItems': allTools.length,
    'itemListElement': allTools.map((t, idx) => ({
      '@type': 'ListItem',
      'position': idx + 1,
      'item': {
        '@type': 'SoftwareApplication',
        'name': t.name,
        'description': t.desc,
        'applicationCategory': 'DeveloperApplication',
        'operatingSystem': 'All',
        'url': t.href
      }
    }))
  };

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] pb-16">
      <script 
        type="application/ld+json" 
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(toolsItemListSchema) }} 
      />
      {/* Operate Header */}
      <header className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] pt-[calc(var(--nav)+24px)] pb-8">
        <div className="wrap space-y-4">
          <Breadcrumbs items={[
            { label: 'Inicio', href: '/' },
            { label: 'Herramientas' }
          ]} />
          <div>
            <span className="inline-flex items-center gap-2 px-3 py-1 rounded-[var(--r-sm)] bg-[var(--accent-tint)] border border-[var(--border-subtle)] text-[var(--accent-primary)] font-mono text-[13px] font-medium uppercase tracking-wider mb-4">
              Caja de Herramientas del Desarrollador
            </span>
            <h1 className="text-3xl md:text-4xl font-medium text-[var(--text-primary)] tracking-tight leading-tight mb-3">
              {isEnglish ? 'Top Developer Tools & Utilities' : 'Herramientas Recomendadas para Desarrolladores'}
            </h1>
            <p className="text-[var(--text-secondary)] text-[15px] max-w-2xl leading-relaxed">
              {isEnglish 
                ? 'Our curated selection of essential software, servers, and certification platforms to boost your software development career.'
                : 'Nuestra recopilación seleccionada de herramientas, servidores, IDEs y plataformas de certificación para impulsar tu carrera y tu productividad.'}
            </p>
          </div>
        </div>
      </header>

      <div className="wrap py-6">
        {/* Herramientas Interactivas Propias del Portal */}
        <section className="mb-10 space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <span className="font-mono text-[12px] uppercase tracking-wider text-[var(--accent-primary)] block mb-1">
                {isEnglish ? 'Free interactive utilities' : 'Suite gratuita del portal'}
              </span>
              <h2 className="text-xl md:text-2xl font-medium text-[var(--text-primary)] m-0">
                {isEnglish ? 'Interactive Career & Salary Tools' : 'Herramientas Interactivas de Portal Trabajo IT'}
              </h2>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {[
              {
                title: isEnglish ? 'IT Salary Calculator' : 'Calculadora Salarial IT',
                desc: isEnglish
                  ? 'Real P25/P50/P75 market percentiles by tech, city and seniority.'
                  : 'Percentiles P25/P50/P75 reales del mercado por stack, ciudad y nivel.',
                href: '/salarios',
                badge: 'Datos reales',
              },
              {
                title: isEnglish ? 'Technical Level Test' : 'Test de Nivel Técnico',
                desc: isEnglish
                  ? 'Assess your React, Python, JS, SQL, AWS, Go or C# level in 5 minutes.'
                  : 'Evalúa tu nivel real en 12 tecnologías con diagnóstico inmediato.',
                href: '/test-nivel',
                badge: '12 stacks',
              },
              {
                title: isEnglish ? 'IT Career Orientation' : 'Orientación Profesional IT',
                desc: isEnglish
                  ? 'Interactive quiz connecting your profile to live salaries and roles.'
                  : 'Quiz guiado hacia Frontend, Backend, Cloud o Data con sueldos vivos.',
                href: '/orientacion-profesional',
                badge: 'Quiz guiado',
              },
              {
                title: isEnglish ? 'Tech & City Comparator' : 'Comparador A vs B',
                desc: isEnglish
                  ? 'Compare salaries, remote % and active openings between 250+ pairs.'
                  : 'Compara salarios, teletrabajo y vacantes entre +250 pares de mercado.',
                href: '/comparar',
                badge: '250+ pares',
              },
              {
                title: isEnglish ? 'Spain IT Employment Map' : 'Mapa del Empleo IT',
                desc: isEnglish
                  ? 'Interactive choropleth map across regions with live stack filters.'
                  : 'Mapa interactivo por comunidades autónomas y filtro por tecnología.',
                href: '/mapa-empleo',
                badge: 'Por CCAA',
              },
              {
                title: isEnglish ? 'Embeddable Widget & API Docs' : 'Widget Embebible y API Pública',
                desc: isEnglish
                  ? 'Add live job listings or README SVG badges to your site without JS.'
                  : 'Inserta vacantes o badges SVG en tu web o GitHub README.',
                href: '/herramientas/widget-empleo',
                badge: 'Developers',
              },
            ].map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="ledger-card-interactive p-5 flex flex-col justify-between gap-3 bg-[var(--bg-surface)]"
              >
                <div>
                  <span className="inline-block font-mono text-[11px] font-medium uppercase tracking-wider px-2 py-0.5 rounded-[var(--r-sm)] bg-[var(--accent-tint)] text-[var(--accent-primary)] mb-2">
                    {item.badge}
                  </span>
                  <h3 className="text-[16px] font-medium text-[var(--text-primary)] mb-1 mt-0">{item.title}</h3>
                  <p className="text-[13px] text-[var(--text-secondary)] leading-relaxed m-0">{item.desc}</p>
                </div>
                <span className="link-arrow text-[13px] font-medium">
                  {isEnglish ? 'Open tool →' : 'Abrir herramienta →'}
                </span>
              </Link>
            ))}
          </div>
        </section>

        {/* Banner publicitario inline superior */}
        <div className="mb-10">
          <AdBanner variant="inline" />
        </div>

        {/* Listado de herramientas */}
        <div className="space-y-12">
          {Object.entries(tools).map(([key, section], idx) => (
            <section key={key} className="space-y-6">
              <div className="flex items-center gap-3">
                <h2 className="text-xl md:text-2xl font-medium text-[var(--text-primary)]">
                  {section.title}
                </h2>
                <div className="h-px bg-[var(--border-subtle)] flex-grow" />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                {section.items.map((item) => (
                  <div 
                    key={item.name}
                    className={`ledger-card p-6 flex flex-col justify-between h-full relative ${
                      item.featured 
                        ? 'border-[var(--border-featured)] bg-[var(--bg-surface)]' 
                        : ''
                    }`}
                  >
                    {item.featured && (
                      <span className="absolute top-4 right-4 bg-[var(--accent-tint)] text-[var(--accent-primary)] font-mono text-[13px] font-medium px-2.5 py-0.5 rounded-[var(--r-sm)] border border-[var(--border-subtle)]">
                        {isEnglish ? 'Featured' : 'Destacado'}
                      </span>
                    )}

                    <div className="space-y-3">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[13px] font-medium text-[var(--text-muted)] uppercase tracking-wider bg-[var(--bg-subtle)] px-2.5 py-0.5 rounded-[var(--r-sm)]">
                          {item.tag}
                        </span>
                      </div>
                      <h3 className="text-base md:text-lg font-medium text-[var(--text-primary)]">
                        {item.name}
                      </h3>
                      <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed">
                        {item.desc}
                      </p>
                    </div>

                    <div className="pt-6">
                      <a 
                        href={item.href}
                        target="_blank"
                        rel="noopener noreferrer sponsored"
                        className={`w-full min-h-[44px] flex items-center justify-center text-[14px] font-medium ${
                          item.featured
                            ? 'btn-primary'
                            : 'btn-secondary'
                        }`}
                      >
                        {item.cta}
                      </a>
                    </div>
                  </div>
                ))}
              </div>

              {/* Intercalar anuncios inline en la navegación */}
              {idx === 0 && (
                <div className="my-8 pt-4">
                  <AdBanner variant="inline" />
                </div>
              )}
            </section>
          ))}
        </div>

        {/* Banner inferior */}
        <div className="mt-14">
          <AdBanner variant="multiplex" />
        </div>

      </div>
    </main>
  );
}
