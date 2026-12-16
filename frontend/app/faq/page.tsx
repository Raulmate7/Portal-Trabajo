import Link from 'next/link';
import Breadcrumbs from '@/components/Breadcrumbs';
import FaqClient, { type FaqCategory } from '@/components/FaqClient';
import { Metadata } from 'next';
import { BASE_URL , safeJsonLdString } from '@/lib/constants';

export const revalidate = 86400; // Cache por 1 día

const FAQ_DATA: FaqCategory[] = [
  {
    icon: '01',
    title: 'Sobre las Ofertas de Empleo',
    items: [
      {
        q: '¿De dónde provienen las ofertas de empleo?',
        plainText: 'Agregamos vacantes de más de una decena de fuentes especializadas en empleo tecnológico en España —incluyendo bolsas de trabajo de grandes empresas, portales IT nacionales e internacionales y publicaciones directas de equipos de People & Talent. Nuestro sistema revisa todas las fuentes cada 4 horas para incorporar las novedades en tiempo real.'
      },
      {
        q: '¿Con qué frecuencia se actualizan las ofertas?',
        plainText: 'El pipeline de ingesta y deduplicación se ejecuta de forma automática cada 4 horas. Esto significa que el catálogo de vacantes activas se renueva varias veces al día, ofreciéndote siempre la información más fresca disponible en el mercado español.'
      },
      {
        q: '¿Por qué veo algunas ofertas sin salario indicado?',
        plainText: 'Lamentablemente, una parte significativa de las empresas en España aún publica sus vacantes sin indicar el rango salarial. Nosotros mostramos los datos tal y como los publica la empresa original, sin inventar ni estimar salarios. Para aquellas sin dato, te recomendamos usar nuestra Calculadora de Salarios IT para obtener una referencia de mercado real.',
        links: [{ match: 'Calculadora de Salarios IT', href: '/salarios' }]
      },
      {
        q: '¿Cómo se eliminan las ofertas duplicadas?',
        plainText: 'Aplicamos un proceso de deduplicación semántica y estructural: comparamos el título del puesto, la empresa, la descripción y la URL de origen para detectar publicaciones idénticas o muy similares procedentes de distintas plataformas. Solo conservamos la primera entrada original para evitar el ruido en los resultados.'
      },
      {
        q: '¿Cómo puedo filtrar por trabajo remoto o híbrido?',
        plainText: 'En nuestro Buscador IT encontrarás filtros rápidos de modalidad (100% Remoto, Híbrido, Presencial). También puedes acceder directamente a nuestra sección de Trabajo Remoto con las mejores vacantes sin necesidad de desplazamiento.',
        links: [
          { match: 'Buscador IT', href: '/trabajos/informatica-tecnologia' },
          { match: 'Trabajo Remoto', href: '/trabajo-remoto' },
        ]
      },
    ],
  },
  {
    icon: '02',
    title: 'Salarios y Calculadora',
    items: [
      {
        q: '¿Cómo funciona la Calculadora de Salarios IT?',
        plainText: 'Nuestra Calculadora de Salarios IT cruza los datos salariales reales extraídos de las ofertas activas para calcular percentiles de mercado (P25, mediana P50 y P75) según tu tecnología, nivel de experiencia (Junior / Mid / Senior) y modalidad de trabajo. Los datos se actualizan periódicamente para reflejar el estado real del mercado.',
        links: [{ match: 'Calculadora de Salarios IT', href: '/salarios' }]
      },
      {
        q: '¿Los salarios son brutos o netos?',
        plainText: 'Todos los rangos salariales que mostramos son brutos anuales (salario bruto anual en euros), tal y como los publicitan las empresas en sus ofertas. Para estimar tu salario neto aproximado, puedes aplicar las tablas del IRPF vigentes en España o utilizar un simulador fiscal externo.'
      },
      {
        q: '¿Los datos salariales son representativos del mercado real?',
        plainText: 'Son una referencia basada en las ofertas que sí detallan su rango salarial en España, que representan aproximadamente el 30-40% del total de vacantes publicadas. Para los puestos restantes las empresas no divulgan el dato públicamente. Por ello, los percentiles deben entenderse como una guía orientativa y no como una media estadísticamente perfecta de todo el sector.'
      },
      {
        q: '¿Por qué varía el salario según la tecnología?',
        plainText: 'El mercado retribuye de forma diferente cada especialidad en función de la demanda y la oferta de talento disponible. Tecnologías con menor número de profesionales cualificados (ej: Rust, Go, Scala o Ciberseguridad) suelen tener salarios notablemente superiores a stacks de mayor adopción masiva. Consulta la comparativa detallada en nuestra sección de salarios.',
        links: [{ match: 'sección de salarios', href: '/salarios' }]
      },
    ],
  },
  {
    icon: '03',
    title: 'Para Candidatos',
    items: [
      {
        q: '¿Tengo que registrarme para ver las ofertas?',
        plainText: 'No. Puedes navegar por todas las ofertas, aplicar filtros, consultar los detalles de cada vacante y acceder a la calculadora de salarios de forma completamente gratuita y sin necesidad de crear ninguna cuenta. El registro es opcional y únicamente añade funcionalidades como guardar favoritos o crear alertas de empleo.'
      },
      {
        q: '¿Cómo puedo guardar ofertas para revisarlas después?',
        plainText: 'Puedes guardar cualquier vacante haciendo clic en el icono de marcador en la tarjeta de la oferta. Las ofertas guardadas quedan almacenadas en tu dispositivo y son accesibles desde la sección de Ofertas Guardadas sin necesidad de registrarte.',
        links: [{ match: 'Ofertas Guardadas', href: '/ofertas-guardadas' }]
      },
      {
        q: '¿El portal recoge y vende mis datos personales?',
        plainText: 'No vendemos ni compartimos datos personales de nuestros usuarios con terceros. El portal utiliza cookies de analítica web (Google Analytics) para mejorar la experiencia y cookies de publicidad contextual (Google AdSense) para financiar el mantenimiento del servicio gratuito. Puedes consultar todos los detalles en nuestra Política de Privacidad y gestionar tus preferencias en el banner de cookies.',
        links: [{ match: 'Política de Privacidad', href: '/privacy' }]
      },
      {
        q: '¿Cómo puedo recibir alertas de nuevas ofertas?',
        plainText: 'Puedes suscribirte a notificaciones push desde el navegador (a través del botón que aparece en la esquina inferior derecha de la página, gestionado por OneSignal). También puedes seguir nuestro canal de Telegram @PortalDeTrabajo donde publicamos las nuevas vacantes en tiempo real.',
        links: [{ match: '@PortalDeTrabajo', href: 'https://t.me/PortalDeTrabajo', external: true }]
      },
    ],
  },
  {
    icon: '04',
    title: 'Para Empresas y Reclutadores',
    items: [
      {
        q: '¿Cómo puedo publicar una oferta de empleo?',
        plainText: 'Accede a nuestra sección de Publicar Oferta para enviar los detalles de tu vacante. Las ofertas patrocinadas aparecen destacadas en la parte superior de los resultados y tienen mayor visibilidad ante candidatos cualificados activos. Consulta nuestros planes y precios para más detalles.',
        links: [
          { match: 'Publicar Oferta', href: '/publicar-oferta' },
          { match: 'planes y precios', href: '/precios' },
        ]
      },
      {
        q: '¿Puedo solicitar que se retire una oferta indexada?',
        plainText: 'Sí. Si eres la empresa o el representante autorizado de la empresa que publicó la vacante y deseas que la retiremos de nuestro índice, escríbenos a contacto@portalempleoit.com indicando la URL de la oferta. Gestionaremos la baja en un plazo máximo de 48 horas laborables.',
        links: [{ match: 'contacto@portalempleoit.com', href: 'mailto:contacto@portalempleoit.com' }]
      },
      {
        q: '¿Disponéis de opciones de publicidad o patrocinio?',
        plainText: 'Sí. Ofrecemos espacios de publicidad contextual y patrocinio de categorías para empresas que deseen aumentar su visibilidad ante un público de desarrolladores y profesionales IT en España. Consulta nuestra página de publicidad o contáctanos directamente para recibir un presupuesto personalizado.',
        links: [{ match: 'página de publicidad', href: '/publicidad' }]
      },
    ],
  },
];

const FAQ_DATA_EN: FaqCategory[] = [
  {
    icon: '01',
    title: 'About Job Listings',
    items: [
      {
        q: 'Where do the job openings come from?',
        plainText: 'We aggregate tech vacancies across more than a dozen specialized sources in Spain—including company career pages, national and international IT job boards, and direct submissions from People & Talent teams. Our pipeline checks every source every 4 hours to surface fresh openings.'
      },
      {
        q: 'How often are job listings updated?',
        plainText: 'Our ingestion and deduplication pipeline runs automatically every 4 hours, refreshing the active catalog roughly 6 times a day with up-to-date vacancies across Spain and remote-from-Spain.'
      },
      {
        q: 'Why do some job posts not list a salary?',
        plainText: 'Unfortunately, many companies in Spain still publish openings without indicating a salary range. We show the data exactly as published by the original employer, without guessing salaries. For those without data, we recommend our IT Salary Calculator for a real market benchmark.',
        links: [{ match: 'IT Salary Calculator', href: '/salarios?lang=en' }]
      },
      {
        q: 'How are duplicate listings removed?',
        plainText: 'We run structural and semantic deduplication by comparing job title, employer, normalized location, description fingerprint, and canonical origin URL so only the primary listing appears in search results.'
      },
      {
        q: 'How can I filter by remote or hybrid work?',
        plainText: 'In our IT Job Search you will find quick work-mode filters (100% Remote, Hybrid, On-site). You can also go directly to our Remote Jobs section with top openings requiring zero commuting.',
        links: [
          { match: 'IT Job Search', href: '/trabajos/informatica-tecnologia?lang=en' },
          { match: 'Remote Jobs', href: '/trabajo-remoto' },
        ]
      },
    ],
  },
  {
    icon: '02',
    title: 'Salaries & Calculator',
    items: [
      {
        q: 'How does the IT Salary Calculator work?',
        plainText: 'Our IT Salary Calculator aggregates real salary ranges extracted from active openings to compute market percentiles (P25, median P50, and P75) by technology, seniority (Junior / Mid / Senior), and work mode.',
        links: [{ match: 'IT Salary Calculator', href: '/salarios?lang=en' }]
      },
      {
        q: 'Are listed salaries gross or net?',
        plainText: 'All salary bands displayed on the portal are annual gross figures in EUR, exactly as advertised by employers.'
      },
      {
        q: 'Do salary ranges reflect the real market?',
        plainText: 'They are a statistical reference built strictly from active openings in Spain that publicly disclose compensation (around 30–40% of tech roles).'
      },
      {
        q: 'Why do salaries vary across tech stacks?',
        plainText: 'Demand and talent scarcity vary significantly by specialization. Niche stacks such as Rust, Go, Kubernetes, or Cybersecurity frequently command higher compensation bands than mass-adoption stacks.'
      },
    ],
  },
  {
    icon: '03',
    title: 'For Candidates',
    items: [
      {
        q: 'Do I need an account to browse jobs?',
        plainText: 'No. You can browse every job opening, apply filters, inspect company reviews, and run salary benchmarks completely free without creating an account.'
      },
      {
        q: 'How can I bookmark jobs for later?',
        plainText: 'You can bookmark any role using the save button on each job card. Bookmarks stay stored on your device and are accessible anytime in Saved Jobs without registration.',
        links: [{ match: 'Saved Jobs', href: '/ofertas-guardadas' }]
      },
      {
        q: 'Does the portal collect or sell my personal data?',
        plainText: 'We do not sell or share personal data with third parties. The portal uses web analytics and contextual ads solely to keep the service free. Review full details in our Privacy Policy and manage your choices in the cookie consent banner.',
        links: [{ match: 'Privacy Policy', href: '/privacy' }]
      },
      {
        q: 'How can I get alerts for new jobs?',
        plainText: 'You can enable browser push alerts or follow our Telegram channel @PortalDeTrabajo where we share new IT openings in real time.',
        links: [{ match: '@PortalDeTrabajo', href: 'https://t.me/PortalDeTrabajo', external: true }]
      },
    ],
  },
  {
    icon: '04',
    title: 'For Employers & Recruiters',
    items: [
      {
        q: 'How can I publish a job opening?',
        plainText: 'Visit our Post a Job page to submit your vacancy details. Sponsored jobs appear highlighted at the top of search results. Check our pricing plans for details.',
        links: [
          { match: 'Post a Job', href: '/publicar-oferta' },
          { match: 'pricing plans', href: '/precios' },
        ]
      },
      {
        q: 'Can I request takedown of an indexed job listing?',
        plainText: 'Yes. If you are an authorized company representative wishing to remove an indexed listing, email contacto@portalempleoit.com with the listing URL. We process takedown requests within 48 business hours.',
        links: [{ match: 'contacto@portalempleoit.com', href: 'mailto:contacto@portalempleoit.com' }]
      },
      {
        q: 'Do you offer sponsorship or advertising?',
        plainText: 'Yes. We provide category sponsorships and featured job placements targeting software engineers and IT specialists in Spain. Email contacto@portalempleoit.com for custom packages.',
        links: [{ match: 'contacto@portalempleoit.com', href: 'mailto:contacto@portalempleoit.com' }]
      },
    ],
  },
];

type Props = {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
};

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const resolvedSearchParams = await searchParams;
  const lang = resolvedSearchParams.lang === 'en' ? 'en' : 'es';
  const isEnglish = lang === 'en';

  const title = isEnglish
    ? 'Frequently Asked Questions (FAQ)'
    : 'Preguntas Frecuentes (FAQ)';

  const ogTitle = isEnglish
    ? 'Frequently Asked Questions (FAQ) | IT Job Portal'
    : 'Preguntas Frecuentes (FAQ)';

  const description = isEnglish
    ? 'Everything you need to know about the IT Job Portal, tech vacancies in Spain, salaries, and how to make the most of the search engine.'
    : 'Todo lo que necesitas saber sobre el funcionamiento del portal, las ofertas de empleo tecnológico en España, los salarios y cómo buscar trabajo.';

  const queryParam = isEnglish ? '?lang=en' : '';
  return {
    title: isEnglish ? { absolute: `${title} | IT Job Portal` } : title,
    description,
    alternates: {
      canonical: `${BASE_URL}/faq${queryParam}`,
      languages: {
        'es-ES': `${BASE_URL}/faq`,
        'en': `${BASE_URL}/faq?lang=en`,
        'x-default': `${BASE_URL}/faq`,
      }
    },
    openGraph: {
      title: ogTitle,
      description,
      url: `${BASE_URL}/faq${queryParam}`,
      siteName: 'Portal Trabajo IT',
      locale: isEnglish ? 'en_US' : 'es_ES',
    }
  };
}

export default async function FaqPage({ searchParams }: Props) {
  const resolvedSearchParams = await searchParams;
  const lang = resolvedSearchParams.lang === 'en' ? 'en' : 'es';
  const isEnglish = lang === 'en';

  const activeCategories = isEnglish ? FAQ_DATA_EN : FAQ_DATA;

  // Build JSON-LD schema
  const allQAs = activeCategories.flatMap(cat => cat.items);
  const faqSchema = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: allQAs.map(item => ({
      '@type': 'Question',
      name: item.q,
      acceptedAnswer: {
        '@type': 'Answer',
        text: item.plainText,
      },
    })),
  };

  const breadcrumbItems = [
    { label: isEnglish ? 'Home' : 'Inicio', href: isEnglish ? '/en' : '/' },
    { label: isEnglish ? 'Frequently Asked Questions' : 'Preguntas Frecuentes' }
  ];

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)]">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(faqSchema) }}
      />

      <div className="wrap py-8 max-w-4xl">

        <Breadcrumbs items={breadcrumbItems} />

        {/* Hero */}
        <div className="text-center mb-12 mt-4">
          <div className="inline-flex items-center bg-[var(--bg-subtle)] text-[var(--accent-primary)] font-mono text-[13px] font-medium px-3 py-1 rounded-md mb-4 border border-[var(--border-subtle)] uppercase tracking-[0.04em]">
            {isEnglish ? 'Help Center' : 'Centro de Ayuda'}
          </div>
          <h1 className="text-3xl md:text-4xl font-medium text-[var(--text-primary)] mb-4 tracking-[-0.025em]">
            {isEnglish ? 'Frequently Asked Questions' : 'Preguntas Frecuentes'}
          </h1>
          <p className="text-[17px] text-[var(--text-secondary)] max-w-xl mx-auto leading-[1.6]">
            {isEnglish
              ? 'Everything you need to know about how the portal works, job openings, salaries, and how to get the most out of our search tools.'
              : 'Todo lo que necesitas saber sobre cómo funciona el portal, las ofertas de empleo, los salarios y cómo sacar el máximo partido al buscador.'
            }
          </p>
        </div>

        {/* FAQ Categories Rendered Client Side */}
        <FaqClient categories={activeCategories} isEnglish={isEnglish} />

        {/* CTA Final */}
        <div className="mt-14 ledger-card border-l-2 border-l-[var(--accent-primary)] p-8 text-center space-y-4">
          <p className="text-lg font-medium text-[var(--text-primary)]">
            {isEnglish ? 'Could not find what you were looking for?' : '¿No has encontrado lo que buscabas?'}
          </p>
          <p className="text-[15px] text-[var(--text-secondary)]">
            {isEnglish
              ? 'Write to us directly and we will respond in less than 24 business hours.'
              : 'Escríbenos directamente y te respondemos en menos de 24 horas laborables.'
            }
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
            <Link
              href={isEnglish ? "/contacto?lang=en" : "/contacto"}
              className="btn-primary inline-flex items-center justify-center min-h-[44px] px-6 text-[14px] font-medium"
            >
              {isEnglish ? 'Contact Support' : 'Contactar con el Equipo'}
            </Link>
            <Link
              href={isEnglish ? "/trabajos/informatica-tecnologia?lang=en" : "/trabajos/informatica-tecnologia"}
              className="btn-secondary inline-flex items-center justify-center min-h-[44px] px-6 text-[14px] font-medium"
            >
              {isEnglish ? 'Search IT Jobs' : 'Buscar Ofertas IT'}
            </Link>
          </div>
        </div>

      </div>
    </main>
  );
}
