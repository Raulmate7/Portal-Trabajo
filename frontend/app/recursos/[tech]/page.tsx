import React from 'react';
import { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import AdBanner from '@/components/AdBanner';
import Breadcrumbs from '@/components/Breadcrumbs';
import { BASE_URL } from '@/lib/constants';

export const revalidate = 86400; // Cache de 24 horas (SSG)

interface TechHubEntry {
  name: string;
  tag: string;
  descEs: string;
  descEn: string;
  udemyQuery: string;
  salaryPath: string;
  interviewPath: string;
  jobsPath: string;
}

const TECH_HUB_DATA: Record<string, TechHubEntry> = {
  react: {
    name: 'React',
    tag: 'Frontend',
    descEs: 'Ecosistema completo de React: Next.js, Redux, Tailwind, preguntas de entrevista y bandas salariales en España.',
    descEn: 'Complete React ecosystem: Next.js, Redux, Tailwind, interview questions and salary bands in Spain.',
    udemyQuery: 'react+nextjs',
    salaryPath: '/salarios/react',
    interviewPath: '/entrevistas/react',
    jobsPath: '/trabajos/react',
  },
  python: {
    name: 'Python',
    tag: 'Data & Backend',
    descEs: 'Recursos de Python para Ciencia de Datos, Inteligencia Artificial, FastAPI y Django con análisis salarial.',
    descEn: 'Python resources for Data Science, Artificial Intelligence, FastAPI and Django with salary analysis.',
    udemyQuery: 'python+data+science',
    salaryPath: '/salarios/python',
    interviewPath: '/entrevistas/python',
    jobsPath: '/trabajos/python',
  },
  java: {
    name: 'Java',
    tag: 'Enterprise Backend',
    descEs: 'Guías de desarrollo enterprise con Java y Spring Boot, pruebas de nivel, entrevistas y ofertas activas.',
    descEn: 'Enterprise development guides with Java and Spring Boot, skill tests, interviews and active openings.',
    udemyQuery: 'java+spring+boot',
    salaryPath: '/salarios/java',
    interviewPath: '/entrevistas/java',
    jobsPath: '/trabajos/java',
  },
  node: {
    name: 'Node.js',
    tag: 'Backend JavaScript',
    descEs: 'Desarrollo backend rápido y escalable en Node.js, Express, NestJS y arquitecturas de microservicios.',
    descEn: 'Fast and scalable backend development in Node.js, Express, NestJS and microservices architectures.',
    udemyQuery: 'nodejs+express',
    salaryPath: '/salarios/node',
    interviewPath: '/entrevistas/node',
    jobsPath: '/trabajos/node',
  },
  aws: {
    name: 'AWS Cloud',
    tag: 'Cloud & DevOps',
    descEs: 'Certificaciones oficial de Amazon Web Services, arquitecturas serverless, Terraform y salarios Cloud.',
    descEn: 'Official Amazon Web Services certifications, serverless architectures, Terraform and Cloud salaries.',
    udemyQuery: 'aws+cloud+architect',
    salaryPath: '/salarios/aws',
    interviewPath: '/entrevistas/aws',
    jobsPath: '/trabajos/aws',
  },
  docker: {
    name: 'Docker & Containers',
    tag: 'DevOps',
    descEs: 'Contenerización de aplicaciones, Kubernetes, CI/CD pipelines y mejores prácticas para producción.',
    descEn: 'App containerization, Kubernetes, CI/CD pipelines and best practices for production.',
    udemyQuery: 'docker+kubernetes',
    salaryPath: '/salarios/docker',
    interviewPath: '/entrevistas/docker',
    jobsPath: '/trabajos/docker',
  },
  devops: {
    name: 'DevOps & SRE',
    tag: 'Cloud & Infrastructure',
    descEs: 'Cultura DevOps, automatización de infraestructura, CI/CD, monitoreo y salarios senior en España.',
    descEn: 'DevOps culture, infrastructure automation, CI/CD, monitoring and senior salaries in Spain.',
    udemyQuery: 'devops+kubernetes+aws',
    salaryPath: '/salarios/docker',
    interviewPath: '/entrevistas/docker',
    jobsPath: '/trabajos/cloud',
  },
  typescript: {
    name: 'TypeScript',
    tag: 'Frontend & Backend',
    descEs: 'Tipado estático en JavaScript, integración con React y Node, patrones de diseño y entrevistas.',
    descEn: 'Static typing in JavaScript, React and Node integration, design patterns and interviews.',
    udemyQuery: 'typescript',
    salaryPath: '/salarios/typescript',
    interviewPath: '/entrevistas/typescript',
    jobsPath: '/trabajos/typescript',
  },
  frontend: {
    name: 'Frontend Web Development',
    tag: 'Frontend',
    descEs: 'Herramientas modernas para desarrolladores web frontend: HTML5, CSS3, JS, React, Vue, Angular y rendimiento web.',
    descEn: 'Modern tools for frontend web developers: HTML5, CSS3, JS, React, Vue, Angular and web performance.',
    udemyQuery: 'frontend+web+development',
    salaryPath: '/salarios/react',
    interviewPath: '/entrevistas/react',
    jobsPath: '/trabajos/frontend',
  },
  backend: {
    name: 'Backend Engineering',
    tag: 'Backend',
    descEs: 'Arquitectura de software, bases de datos SQL/NoSQL, APIs REST/GraphQL y optimización de servidores.',
    descEn: 'Software architecture, SQL/NoSQL databases, REST/GraphQL APIs and server optimization.',
    udemyQuery: 'backend+web+development',
    salaryPath: '/salarios/node',
    interviewPath: '/entrevistas/node',
    jobsPath: '/trabajos/backend',
  },
  data: {
    name: 'Data Science & AI',
    tag: 'Data & Artificial Intelligence',
    descEs: 'Análisis de datos, Machine Learning, PowerBI, SQL, Python y modelos de lenguaje de última generación.',
    descEn: 'Data analytics, Machine Learning, PowerBI, SQL, Python and state-of-the-art language models.',
    udemyQuery: 'data+science+ai',
    salaryPath: '/salarios/python',
    interviewPath: '/entrevistas/python',
    jobsPath: '/trabajos/data',
  }
};

export async function generateStaticParams() {
  return Object.keys(TECH_HUB_DATA).map((tech) => ({ tech }));
}

type Props = {
  params: Promise<{ tech: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
};

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const resolvedParams = await params;
  const resolvedSearchParams = await searchParams;
  const tech = resolvedParams.tech.toLowerCase();
  const techData = TECH_HUB_DATA[tech];

  if (!techData) {
    return {
      title: 'Recurso no encontrado',
      robots: { index: false, follow: true },
    };
  }

  const lang = resolvedSearchParams.lang === 'en' ? 'en' : 'es';
  const isEnglish = lang === 'en';

  const title = isEnglish
    ? `${techData.name} Developer Resources & Career Guide`
    : `Recursos para Programadores ${techData.name}: Guías, Salarios y Empleo`;

  const description = isEnglish ? techData.descEn : techData.descEs;

  const canonicalUrl = `${BASE_URL}/recursos/${tech}${isEnglish ? '?lang=en' : ''}`;

  return {
    title: isEnglish ? { absolute: `${title} | IT Job Portal` } : title,
    description,
    alternates: {
      canonical: canonicalUrl,
      languages: {
        'es-ES': `${BASE_URL}/recursos/${tech}`,
        'en': `${BASE_URL}/recursos/${tech}?lang=en`,
        'x-default': `${BASE_URL}/recursos/${tech}`,
      }
    },
    openGraph: { title, description, url: canonicalUrl }
  };
}

export default async function TechResourceHubPage({ params, searchParams }: Props) {
  const resolvedParams = await params;
  const resolvedSearchParams = await searchParams;
  const tech = resolvedParams.tech.toLowerCase();
  const techData = TECH_HUB_DATA[tech];

  if (!techData) {
    notFound();
  }

  const lang = resolvedSearchParams.lang === 'en' ? 'en' : 'es';
  const isEnglish = lang === 'en';
  const queryParam = isEnglish ? '?lang=en' : '';

  const udemyLink = `https://trk.udemy.com/9VMAEj?subid=recursos_${tech}&ulp=https%3A%2F%2Fwww.udemy.com%2Fcourses%2Fsearch%2F%3Fq%3D${techData.udemyQuery}`;

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] pb-16">
      {/* Hero */}
      <div className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] pt-[calc(var(--nav)+24px)] pb-12 px-4">
        <div className="wrap space-y-4">
          <Breadcrumbs items={[
            { label: isEnglish ? 'Home' : 'Inicio', href: isEnglish ? '/?lang=en' : '/' },
            { label: isEnglish ? 'Resources' : 'Recursos', href: `/recursos${queryParam}` },
            { label: techData.name },
          ]} />
          <div>
            <span className="inline-flex items-center px-3 py-1 rounded-md bg-[var(--bg-subtle)] border border-[var(--border-subtle)] font-mono text-[13px] font-medium text-[var(--accent-primary)] uppercase tracking-[0.04em] mb-4">
              Hub de Recursos &amp; Carrera
            </span>
            <h1 className="text-3xl md:text-4xl font-medium mb-3 tracking-[-0.025em] text-[var(--text-primary)]">
              {isEnglish ? `${techData.name} Resources & Developer Guide` : `Recursos para Programadores ${techData.name}`}
            </h1>
            <p className="text-[var(--text-secondary)] text-[17px] max-w-2xl leading-[1.6]">
              {isEnglish ? techData.descEn : techData.descEs}
            </p>
          </div>
        </div>
      </div>

      <div className="wrap py-10 space-y-8">
        
        <AdBanner variant="inline" />

        {/* Tarjetas de Accesos Rápidos SEO */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <Link
            href={`${techData.salaryPath}${queryParam}`}
            className="ledger-card p-6 hover:border-[var(--accent-primary)] transition-colors group"
          >
            <span className="font-mono text-[13px] text-[var(--text-muted)] uppercase tracking-[0.04em] block mb-2">
              {isEnglish ? 'Compensation' : 'Retribución'}
            </span>
            <h3 className="text-lg font-medium text-[var(--text-primary)] group-hover:text-[var(--accent-primary)] transition-colors">
              {isEnglish ? `${techData.name} Salary Guide` : `Salarios de ${techData.name}`}
            </h3>
            <p className="text-[14px] text-[var(--text-secondary)] mt-1.5 leading-relaxed">
              {isEnglish ? 'Explore real salary data by city and experience.' : 'Consulta datos salariales reales ajustados por experiencia.'}
            </p>
            <span className="inline-block mt-4 text-[14px] font-medium text-[var(--accent-primary)] group-hover:underline">
              {isEnglish ? 'View Salaries →' : 'Ver Salarios →'}
            </span>
          </Link>

          <Link
            href={`${techData.interviewPath}${queryParam}`}
            className="ledger-card p-6 hover:border-[var(--accent-primary)] transition-colors group"
          >
            <span className="font-mono text-[13px] text-[var(--text-muted)] uppercase tracking-[0.04em] block mb-2">
              {isEnglish ? 'Preparation' : 'Preparación'}
            </span>
            <h3 className="text-lg font-medium text-[var(--text-primary)] group-hover:text-[var(--accent-primary)] transition-colors">
              {isEnglish ? `${techData.name} Technical Questions` : `Preguntas de Entrevista`}
            </h3>
            <p className="text-[14px] text-[var(--text-secondary)] mt-1.5 leading-relaxed">
              {isEnglish ? 'Prepare for technical interviews with real questions.' : 'Supera entrevistas técnicas con nuestro banco de preguntas.'}
            </p>
            <span className="inline-block mt-4 text-[14px] font-medium text-[var(--accent-primary)] group-hover:underline">
              {isEnglish ? 'Prepare Interview →' : 'Preparar Entrevista →'}
            </span>
          </Link>

          <Link
            href={`${techData.jobsPath}${queryParam}`}
            className="ledger-card p-6 hover:border-[var(--accent-primary)] transition-colors group"
          >
            <span className="font-mono text-[13px] text-[var(--text-muted)] uppercase tracking-[0.04em] block mb-2">
              {isEnglish ? 'Vacancies' : 'Vacantes'}
            </span>
            <h3 className="text-lg font-medium text-[var(--text-primary)] group-hover:text-[var(--accent-primary)] transition-colors">
              {isEnglish ? `Active ${techData.name} Jobs` : `Ofertas de ${techData.name}`}
            </h3>
            <p className="text-[14px] text-[var(--text-secondary)] mt-1.5 leading-relaxed">
              {isEnglish ? 'Browse verified active job vacancies today.' : 'Explora vacantes de empleo activas y actualizadas hoy.'}
            </p>
            <span className="inline-block mt-4 text-[14px] font-medium text-[var(--accent-primary)] group-hover:underline">
              {isEnglish ? 'View Openings →' : 'Ver Vacantes →'}
            </span>
          </Link>
        </div>

        {/* Sección Formación Recomendada */}
        <section className="ledger-card p-6 md:p-8 space-y-6">
          <div>
            <h2 className="text-xl font-medium text-[var(--text-primary)]">
              {isEnglish ? `Recommended ${techData.name} Courses` : `Formación Recomendada en ${techData.name}`}
            </h2>
            <p className="text-[14px] text-[var(--text-secondary)] mt-1">
              {isEnglish ? 'Cursos prácticos para dominar el stack y conseguir un mejor sueldo.' : 'Cursos con proyectos reales para impulsar tu perfil laboral.'}
            </p>
          </div>

          <div className="p-6 bg-[var(--bg-surface)] border border-[var(--border-featured)] rounded-lg flex flex-col md:flex-row justify-between items-start md:items-center gap-6">
            <div>
              <span className="font-mono text-[13px] font-medium text-[var(--status-amber)] uppercase tracking-[0.04em] block mb-1.5">
                [CURSO] · Patrocinado · Udemy
              </span>
              <h3 className="text-lg font-medium text-[var(--text-primary)]">
                {isEnglish ? `Mastering ${techData.name} for Production` : `Dominando ${techData.name} para Entornos Reales`}
              </h3>
              <p className="text-[14px] text-[var(--text-secondary)] mt-1 leading-relaxed max-w-xl">
                {isEnglish ? `Learn ${techData.name} step-by-step with practical projects, tests and best architecture practices.` : `Aprende ${techData.name} paso a paso con proyectos prácticos, pruebas y buenas prácticas de arquitectura.`}
              </p>
            </div>
            <a
              href={udemyLink}
              target="_blank"
              rel="noopener noreferrer sponsored"
              className="btn-primary shrink-0 min-h-[44px] px-6 inline-flex items-center justify-center text-[14px] font-medium"
            >
              {isEnglish ? 'Explore Courses →' : 'Explorar Cursos →'}
            </a>
          </div>
        </section>

        {/* Enlaces de Interlinking Adicional */}
        <div className="pt-6 border-t border-[var(--border-subtle)] text-center">
          <Link href={`/recursos${queryParam}`} className="link-arrow text-[14px] font-medium inline-flex items-center min-h-[44px]">
            {isEnglish ? '← Back to all Developer Resources' : '← Volver al catálogo general de Recursos Tech'}
          </Link>
        </div>

        <AdBanner variant="multiplex" />
      </div>
    </main>
  );
}
