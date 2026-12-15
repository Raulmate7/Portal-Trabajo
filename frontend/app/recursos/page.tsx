import React from 'react';
import { Metadata } from 'next';
import Link from 'next/link';
import AdBanner from '@/components/AdBanner';
import Breadcrumbs from '@/components/Breadcrumbs';
import { getAmazonBookUrl, getCourseraUrl } from '@/lib/affiliates';
import { BASE_URL } from '@/lib/constants';

export const revalidate = 86400; // Cache de 24 horas para páginas estáticas de recursos

type Props = {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
};

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const resolvedSearchParams = await searchParams;
  const lang = resolvedSearchParams.lang === 'en' ? 'en' : 'es';
  const isEnglish = lang === 'en';

  const title = isEnglish 
    ? 'Developer Resources & Tech Tools' 
    : 'Recursos para Programadores y Herramientas Tech';
  
  const description = isEnglish
    ? 'Curated list of the best development tools, online courses, hosting services, and resume templates for software engineers.'
    : 'Lista seleccionada de los mejores cursos de programación, IDEs, hosting, libros de arquitectura y herramientas de CV para informáticos.';

  const canonicalUrl = `${BASE_URL}/recursos${isEnglish ? '?lang=en' : ''}`;

  return {
    title: isEnglish ? { absolute: `${title} | IT Job Portal` } : title,
    description,
    alternates: {
      canonical: canonicalUrl,
      languages: {
        'es-ES': `${BASE_URL}/recursos`,
        'en': `${BASE_URL}/recursos?lang=en`,
        'x-default': `${BASE_URL}/recursos`,
      }
    },
    openGraph: {
      title,
      description,
      url: canonicalUrl,
    }
  };
}

export default async function RecursosPage({ searchParams }: Props) {
  const resolvedSearchParams = await searchParams;
  const lang = resolvedSearchParams.lang === 'en' ? 'en' : 'es';
  const isEnglish = lang === 'en';
  const queryParam = isEnglish ? '?lang=en' : '';

  const resources = {
    formacion: {
      title: isEnglish ? '🎓 Top Courses & Certifications' : '🎓 Cursos y Certificaciones',
      items: [
        {
          name: 'Udemy Bestsellers',
          desc: isEnglish ? 'Access the best online courses in web development, Python, Node, Java and React at promotional rates.' : 'Accede a los mejores cursos online de desarrollo web, Python, Node, Java y React con tarifas promocionales.',
          tag: 'Udemy',
          cta: isEnglish ? 'Explore Courses' : 'Explorar Cursos',
          href: 'https://trk.udemy.com/9VMAEj?subid=recursos_page',
          featured: true,
        },
        {
          name: 'Coursera Professional Certifications',
          desc: isEnglish ? 'Official career certificates from Google, IBM, Meta and AWS. Accelerate your job search.' : 'Certificados profesionales oficiales de Google, IBM, Meta y AWS. Acelera tu búsqueda de empleo.',
          tag: 'Coursera',
          cta: isEnglish ? 'View Certificates' : 'Ver Certificados',
          href: getCourseraUrl('recursos_page'),
          featured: false,
        }
      ]
    },
    libros: {
      title: isEnglish ? '📚 Essential Programming Books (Amazon)' : '📚 Libros Esenciales de Programación (Amazon)',
      items: [
        {
          name: 'Clean Code (Código Limpio)',
          desc: isEnglish ? 'Robert C. Martin’s classic handbook for writing clean, maintainable software.' : 'El manual clásico de Robert C. Martin para escribir software limpio y superar entrevistas técnicas.',
          tag: 'Amazon',
          cta: isEnglish ? 'View on Amazon' : 'Ver en Amazon',
          href: getAmazonBookUrl('8441532109'),
          featured: true,
        },
        {
          name: 'El Programador Pragmático',
          desc: isEnglish ? 'Timeless advice on software craftsmanship, architecture and career growth.' : 'Guía fundamental para perfeccionar tu criterio técnico y avanzar hacia roles Senior.',
          tag: 'Amazon',
          cta: isEnglish ? 'View on Amazon' : 'Ver en Amazon',
          href: getAmazonBookUrl('8441542694'),
          featured: false,
        },
        {
          name: 'Designing Data-Intensive Applications',
          desc: isEnglish ? 'Martin Kleppmann’s bible on scalable, reliable and distributed systems.' : 'La referencia de Martin Kleppmann sobre bases de datos, escalabilidad y sistemas distribuidos.',
          tag: 'Amazon',
          cta: isEnglish ? 'View on Amazon' : 'Ver en Amazon',
          href: getAmazonBookUrl('1449373321'),
          featured: false,
        }
      ]
    },
    ides: {
      title: isEnglish ? '💻 IDEs & Development Editors' : '💻 IDEs y Editores de Código',
      items: [
        {
          name: 'JetBrains IDEs',
          desc: isEnglish ? 'IntelliJ IDEA, WebStorm, PyCharm, PhpStorm. Professional developer tools for high performance.' : 'IntelliJ IDEA, WebStorm, PyCharm, PhpStorm. Las herramientas más potentes para desarrollo profesional.',
          tag: 'JetBrains',
          cta: isEnglish ? 'Get Free Trial' : 'Probar Gratis',
          href: 'https://www.jetbrains.com/company/partners/referral/',
          featured: false,
        },
        {
          name: 'Visual Studio Code',
          desc: isEnglish ? 'The most popular free open-source code editor. Highly extensible and lightweight.' : 'El editor gratuito de código abierto más popular del mundo. Extremadamente extensible y ligero.',
          tag: 'Microsoft',
          cta: isEnglish ? 'Download VS Code' : 'Descargar Editor',
          href: 'https://code.visualstudio.com/',
          featured: false,
        }
      ]
    },
    cv: {
      title: isEnglish ? '📄 ATS-Optimized Resume Builders' : '📄 Creación de CV y Empleo',
      items: [
        {
          name: isEnglish ? 'ATS Resume Templates' : 'Plantillas de CV optimizadas para ATS',
          desc: isEnglish ? 'Download our free professional tech resume templates designed to pass recruiter filters easily.' : 'Descarga nuestras plantillas gratuitas de currículum técnico optimizadas para superar los filtros ATS de los reclutadores.',
          tag: 'Portal Empleo',
          cta: isEnglish ? 'View Templates' : 'Ver Plantillas',
          href: '/recursos/plantillas-cv' + queryParam,
          featured: true,
        },
        {
          name: isEnglish ? 'Technical Interview Prep Guide' : 'Guía de Preparación para Entrevistas',
          desc: isEnglish ? 'Tips and strategies to pass tech interviews in Spain. Focus on junior, mid, and senior levels.' : 'Consejos y estrategias prácticas para superar entrevistas técnicas en España. Enfoque para junior, mid y senior.',
          tag: 'Portal Empleo',
          cta: isEnglish ? 'Read Guide' : 'Leer Guía',
          href: '/recursos/guia-entrevistas' + queryParam,
          featured: false,
        },
        {
          name: isEnglish ? 'GitHub Portfolio Guide' : 'Cómo diseñar tu Portfolio en GitHub',
          desc: isEnglish ? 'Step-by-step guide to build a developer portfolio that impresses engineering managers.' : 'Guía paso a paso para crear un portafolio de programador que llame la atención de líderes técnicos.',
          tag: 'Portal Empleo',
          cta: isEnglish ? 'Read Guide' : 'Leer Guía',
          href: '/recursos/portfolio' + queryParam,
          featured: false,
        }
      ]
    },
    hosting: {
      title: isEnglish ? '☁️ Cloud Hosting & Project Servers' : '☁️ Servidores y Hosting Web',
      items: [
        {
          name: 'DigitalOcean Cloud',
          desc: isEnglish ? 'Deploy VPS servers (droplets), databases and Kubernetes easily. Ideal for personal projects and APIs.' : 'Despliega servidores VPS (droplets), bases de datos y Kubernetes de forma ágil. Ideal para proyectos y APIs.',
          tag: 'DigitalOcean',
          cta: isEnglish ? 'Get $200 Free Credit' : 'Conseguir 200$ Gratis',
          href: 'https://m.do.co/c/52bf01704253',
          featured: true,
        },
        {
          name: 'Hostinger Hosting',
          desc: isEnglish ? 'High performance shared hosting for portfolio websites, blogs and WordPress with free SSL.' : 'Hosting compartido de alta velocidad para portafolios web, blogs y WordPress con dominio y SSL gratis.',
          tag: 'Hostinger',
          cta: isEnglish ? 'Get Discounted Hosting' : 'Ver Planes de Hosting',
          href: 'https://www.hostinger.es/',
          featured: false,
        }
      ]
    }
  };

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] pb-16">
      {/* Hero */}
      <div className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] pt-[calc(var(--nav)+24px)] pb-12 px-4">
        <div className="wrap space-y-4">
          <Breadcrumbs items={[
            { label: isEnglish ? 'Home' : 'Inicio', href: isEnglish ? '/?lang=en' : '/' },
            { label: isEnglish ? 'Resources' : 'Recursos' }
          ]} />
          <div>
            <span className="inline-flex items-center px-3 py-1 rounded-md bg-[var(--bg-subtle)] border border-[var(--border-subtle)] font-mono text-[13px] font-medium text-[var(--accent-primary)] uppercase tracking-[0.04em] mb-4">
              Stacks, Hosting, Formación y Herramientas
            </span>
            <h1 className="text-3xl md:text-4xl font-medium mb-3 tracking-[-0.025em] leading-tight text-[var(--text-primary)]">
              {isEnglish ? 'Developer Tools & Resources' : 'Recursos y Herramientas Tech'}
            </h1>
            <p className="text-[var(--text-secondary)] text-[17px] max-w-2xl leading-[1.6]">
              {isEnglish 
                ? 'Our curated selection of the best tools, hosting services, tech books and certifications to boost your developer career.'
                : 'Nuestra selección recomendada de herramientas, servidores, libros y cursos estrella para potenciar tu carrera y destacar en procesos de selección.'}
            </p>
          </div>
        </div>
      </div>

      <div className="wrap py-10">
        
        {/* Banner publicitario inline */}
        <div className="mb-10">
          <AdBanner variant="inline" />
        </div>

        {/* Rejilla de Recursos por Categorías */}
        <div className="space-y-12">
          {Object.entries(resources).map(([key, section], idx) => (
            <section key={key} className="space-y-6">
              <div className="flex items-center gap-3">
                <h2 className="text-xl md:text-2xl font-medium tracking-[-0.015em] text-[var(--text-primary)]">
                  {section.title}
                </h2>
                <div className="h-px bg-[var(--border-subtle)] flex-grow" />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {section.items.map((item) => (
                  <div 
                    key={item.name}
                    className={`ledger-card p-6 flex flex-col justify-between h-full relative ${
                      item.featured 
                        ? 'border-2 border-[var(--accent-primary)]' 
                        : ''
                    }`}
                  >
                    {item.featured && (
                      <span className="absolute top-4 right-4 bg-[var(--bg-subtle)] text-[var(--accent-primary)] font-mono text-[13px] font-medium px-2.5 py-0.5 rounded border border-[var(--border-subtle)] uppercase tracking-[0.04em]">
                        {isEnglish ? 'Recommended' : 'Recomendado'}
                      </span>
                    )}

                    <div className="space-y-3">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[13px] font-medium text-[var(--text-muted)] uppercase tracking-[0.04em] bg-[var(--bg-subtle)] px-2.5 py-0.5 rounded">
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
                      {item.href.startsWith('http') ? (
                        <a 
                          href={item.href}
                          target="_blank"
                          rel="noopener noreferrer sponsored"
                          className={`w-full min-h-[44px] flex items-center justify-center px-4 rounded-lg text-[14px] font-medium transition-colors ${
                            item.featured
                              ? 'btn-primary'
                              : 'btn-secondary'
                          }`}
                        >
                          {item.cta}
                        </a>
                      ) : (
                        <Link
                          href={item.href}
                          className={`w-full min-h-[44px] flex items-center justify-center px-4 rounded-lg text-[14px] font-medium transition-colors ${
                            item.featured
                              ? 'btn-primary'
                              : 'btn-secondary'
                          }`}
                        >
                          {item.cta}
                        </Link>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* Intercalar anuncios inline en ciertas secciones */}
              {idx === 1 && (
                <div className="my-8 pt-4">
                  <AdBanner variant="inline" />
                </div>
              )}
            </section>
          ))}
        </div>

        {/* Banner Multiplex inferior */}
        <div className="mt-14">
          <AdBanner variant="multiplex" />
        </div>

      </div>
    </main>
  );
}
