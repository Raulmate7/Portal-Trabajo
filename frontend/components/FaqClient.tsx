'use client';

import { useState } from 'react';
import Link from 'next/link';

export interface FaqItem {
  q: string;
  a: React.ReactNode;
  plainText: string;
}

export interface FaqCategory {
  icon: string;
  title: string;
  items: FaqItem[];
}

function AccordionItem({
  item,
  isOpen,
  onToggle,
  isEnglish,
}: {
  item: any;
  isOpen: boolean;
  onToggle: () => void;
  isEnglish: boolean;
}) {
  // Mapeamos los enlaces en las respuestas de forma segura
  const renderAnswer = (text: string) => {
    if (isEnglish) {
      if (text.includes('IT Salary Calculator') && text.includes('without indicating a salary')) {
        return (
          <>
            Unfortunately, many companies in Spain still publish openings without indicating a salary range. We show the data exactly as published by the original employer, without guessing salaries. For those without data, we recommend our{' '}
            <Link href="/salarios?lang=en" className="text-[var(--accent-primary)] hover:underline font-semibold">IT Salary Calculator</Link>
            {' '}for a real market benchmark.
          </>
        );
      }
      if (text.includes('IT Job Search')) {
        return (
          <>
            In our{' '}
            <Link href="/trabajos/informatica-tecnologia?lang=en" className="text-[var(--accent-primary)] hover:underline font-semibold">IT Job Search</Link>
            {' '}you will find quick work-mode filters (100% Remote, Hybrid, On-site). You can also go directly to our{' '}
            <Link href="/trabajo-remoto" className="text-[var(--accent-primary)] hover:underline font-semibold">Remote Jobs</Link>
            {' '}section with top openings requiring zero commuting.
          </>
        );
      }
      if (text.includes('IT Salary Calculator aggregates')) {
        return (
          <>
            Our{' '}
            <Link href="/salarios?lang=en" className="text-[var(--accent-primary)] hover:underline font-semibold">IT Salary Calculator</Link>
            {' '}aggregates real salary ranges extracted from active openings to compute market percentiles (P25, median P50, and P75) by technology, seniority (Junior / Mid / Senior), and work mode.
          </>
        );
      }
      if (text.includes('Saved Jobs')) {
        return (
          <>
            You can bookmark any role using the save button on each job card. Bookmarks stay stored on your device and are accessible anytime in{' '}
            <Link href="/ofertas-guardadas" className="text-[var(--accent-primary)] hover:underline font-semibold">Saved Jobs</Link>
            {' '}without registration.
          </>
        );
      }
      if (text.includes('Privacy Policy')) {
        return (
          <>
            We do not sell or share personal data with third parties. The portal uses web analytics and contextual ads solely to keep the service free. Review full details in our{' '}
            <Link href="/privacy" className="text-[var(--accent-primary)] hover:underline font-semibold">Privacy Policy</Link>
            {' '}and manage your choices in the cookie consent banner.
          </>
        );
      }
      if (text.includes('@PortalDeTrabajo')) {
        return (
          <>
            You can enable browser push alerts or follow our Telegram channel{' '}
            <a href="https://t.me/PortalDeTrabajo" target="_blank" rel="noopener noreferrer" className="text-[var(--accent-primary)] hover:underline font-semibold font-sans">@PortalDeTrabajo</a>
            {' '}where we share new IT openings in real time.
          </>
        );
      }
      if (text.includes('Post a Job')) {
        return (
          <>
            Visit our{' '}
            <Link href="/publicar-oferta" className="text-[var(--accent-primary)] hover:underline font-semibold">Post a Job</Link>
            {' '}page to submit your vacancy details. Sponsored jobs appear highlighted at the top of search results. Check our{' '}
            <Link href="/precios" className="text-[var(--accent-primary)] hover:underline font-semibold">pricing plans</Link>
            {' '}for details.
          </>
        );
      }
      if (text.includes('contacto@portalempleoit.com')) {
        return (
          <>
            Yes. If you are an authorized company representative wishing to remove an indexed listing, email{' '}
            <a href="mailto:contacto@portalempleoit.com" className="text-[var(--accent-primary)] hover:underline font-semibold">contacto@portalempleoit.com</a>
            {' '}with the listing URL. We process takedown requests within 48 business hours.
          </>
        );
      }
      return text;
    }

    // Si contiene marcas o referencias específicas de enlaces (ES)
    if (text.includes("Calculadora de Salarios IT")) {
      return (
        <>
          Lamentablemente, una parte significativa de las empresas en España aún publica sus vacantes sin indicar el rango salarial. Nosotros mostramos los datos tal y como los publica la empresa original, sin inventar ni estimar salarios. Para aquellas sin dato, te recomendamos usar nuestra{' '}
          <Link href="/salarios" className="text-[var(--accent-primary)] hover:underline font-semibold">Calculadora de Salarios IT</Link>
          {' '}para obtener una referencia de mercado real.
        </>
      );
    }
    if (text.includes("Buscador IT")) {
      return (
        <>
          En nuestro{' '}
          <Link href="/trabajos/informatica-tecnologia" className="text-[var(--accent-primary)] hover:underline font-semibold">Buscador IT</Link>
          {' '}encontrarás filtros rápidos de modalidad (100% Remoto, Híbrido, Presencial). También puedes acceder directamente a nuestra sección de{' '}
          <Link href="/trabajo-remoto" className="text-[var(--accent-primary)] hover:underline font-semibold">Trabajo Remoto</Link>
          {' '}con las mejores vacantes sin necesidad de desplazamiento.
        </>
      );
    }
    if (text.includes("Calculadora de Salarios IT cruza")) {
      return (
        <>
          Nuestra{' '}
          <Link href="/salarios" className="text-[var(--accent-primary)] hover:underline font-semibold">Calculadora de Salarios IT</Link>
          {' '}cruza los datos salariales reales extraídos de las ofertas activas para calcular percentiles de mercado (P25, mediana P50 y P75) según tu tecnología, nivel de experiencia (Junior / Mid / Senior) y modalidad de trabajo. Los datos se actualizan periódicamente para reflejar el estado real del mercado.
        </>
      );
    }
    if (text.includes("sección de salarios")) {
      return (
        <>
          El mercado retribuye de forma diferente cada especialidad en función de la demanda y la oferta de talento disponible. Tecnologías con menor número de profesionales cualificados (ej: Rust, Go, Scala o Ciberseguridad) suelen tener salarios notablemente superiores a stacks de mayor adopción masiva. Consulta la comparativa detallada en nuestra{' '}
          <Link href="/salarios" className="text-[var(--accent-primary)] hover:underline font-semibold">sección de salarios</Link>.
        </>
      );
    }
    if (text.includes("Ofertas Guardadas")) {
      return (
        <>
          Puedes guardar cualquier vacante haciendo clic en el icono de marcador (🔖) en la tarjeta de la oferta. Las ofertas guardadas quedan almacenadas en tu dispositivo y son accesibles desde la sección de{' '}
          <Link href="/ofertas-guardadas" className="text-[var(--accent-primary)] hover:underline font-semibold">Ofertas Guardadas</Link>
          {' '}sin necesidad de registrarte.
        </>
      );
    }
    if (text.includes("Política de Privacidad")) {
      return (
        <>
          No vendemos ni compartimos datos personales de nuestros usuarios con terceros. El portal utiliza cookies de analítica web (Google Analytics) para mejorar la experiencia y cookies de publicidad contextual (Google AdSense) para financiar el mantenimiento del servicio gratuito. Puedes consultar todos los detalles en nuestra{' '}
          <Link href="/privacy" className="text-[var(--accent-primary)] hover:underline font-semibold">Política de Privacidad</Link>
          {' '}y gestionar tus preferencias en el banner de cookies.
        </>
      );
    }
    if (text.includes("@PortalDeTrabajo")) {
      return (
        <>
          Puedes suscribirte a notificaciones push desde el navegador (a través del botón que aparece en la esquina inferior derecha de la página, gestionado por OneSignal). También puedes seguir nuestro canal de Telegram{' '}
          <a href="https://t.me/PortalDeTrabajo" target="_blank" rel="noopener noreferrer" className="text-[var(--accent-primary)] hover:underline font-semibold font-sans">@PortalDeTrabajo</a>
          {' '}donde publicamos las nuevas vacantes en tiempo real.
        </>
      );
    }
    if (text.includes("Publicar Oferta")) {
      return (
        <>
          Accede a nuestra sección de{' '}
          <Link href="/publicar-oferta" className="text-[var(--accent-primary)] hover:underline font-semibold">Publicar Oferta</Link>
          {' '}para enviar los detalles de tu vacante. Las ofertas patrocinadas aparecen destacadas en la parte superior de los resultados y tienen mayor visibilidad ante candidatos cualificados activos. Consulta nuestros{' '}
          <Link href="/precios" className="text-[var(--accent-primary)] hover:underline font-semibold">planes y precios</Link>
          {' '}para más detalles.
        </>
      );
    }
    if (text.includes("contacto@portalempleoit.com")) {
      return (
        <>
          Sí. Si eres la empresa o el representante autorizado de la empresa que publicó la vacante y deseas que la retiremos de nuestro índice, escríbenos a{' '}
          <a href="mailto:contacto@portalempleoit.com" className="text-[var(--accent-primary)] hover:underline font-semibold">contacto@portalempleoit.com</a>
          {' '}indicando la URL de la oferta. Gestionaremos la baja en un plazo máximo de 48 horas laborables.
        </>
      );
    }
    if (text.includes("página de publicidad")) {
      return (
        <>
          Sí. Ofrecemos espacios de publicidad contextual y patrocinio de categorías para empresas que deseen aumentar su visibilidad ante un público de desarrolladores y profesionales IT en España. Consulta nuestra{' '}
          <Link href="/publicidad" className="text-[var(--accent-primary)] hover:underline font-semibold">página de publicidad</Link>
          {' '}o contáctanos directamente para recibir un presupuesto personalizado.
        </>
      );
    }
    return text;
  };

  return (
    <div className={`border rounded-xl overflow-hidden transition-all duration-200 ${isOpen ? 'border-[var(--accent-primary)] shadow-sm' : 'border-[var(--border-subtle)] hover:border-[var(--border-strong)]'}`}>
      <button
        onClick={onToggle}
        className="w-full flex items-center justify-between gap-4 px-5 py-4 text-left bg-[var(--bg-surface)] hover:bg-[var(--bg-canvas)] transition-colors"
        aria-expanded={isOpen}
      >
        <span className={`text-sm md:text-base font-semibold leading-snug ${isOpen ? 'text-[var(--accent-primary)]' : 'text-[var(--text-primary)]'}`}>
          {item.q}
        </span>
        <span className={`flex-shrink-0 flex items-center justify-center w-6 h-6 rounded-full border transition-all duration-200 ${isOpen ? 'bg-[var(--accent-primary)] border-[var(--accent-primary)] rotate-45' : 'bg-[var(--bg-surface)] border-[var(--border-subtle)]'}`}>
          <svg className={`w-3 h-3 transition-colors ${isOpen ? 'text-white' : 'text-[var(--text-muted)]'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
          </svg>
        </span>
      </button>
      {isOpen && (
        <div className="px-5 pb-5 pt-1 bg-[var(--bg-surface)] border-t border-[var(--border-subtle)]">
          <div className="text-sm md:text-base text-[var(--text-secondary)] leading-relaxed font-sans">
            {renderAnswer(item.plainText)}
          </div>
        </div>
      )}
    </div>
  );
}

export default function FaqClient({ categories, isEnglish = false }: { categories: any[]; isEnglish?: boolean }) {
  const [openItems, setOpenItems] = useState<Record<string, boolean>>({});

  const toggle = (key: string) => {
    setOpenItems(prev => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div className="space-y-10">
      {categories.map((category, catIdx) => (
        <section key={catIdx} className="space-y-3">
          <div className="flex items-center gap-3 mb-4">
            <span className="text-2xl">{category.icon}</span>
            <h2 className="text-xl font-bold text-[var(--text-primary)]">{category.title}</h2>
          </div>
          <div className="space-y-2">
            {category.items.map((item: any, itemIdx: number) => {
              const key = `${catIdx}-${itemIdx}`;
              return (
                <AccordionItem
                  key={key}
                  item={item}
                  isOpen={!!openItems[key]}
                  onToggle={() => toggle(key)}
                  isEnglish={isEnglish}
                />
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
