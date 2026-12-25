import { Metadata } from 'next';
import Link from 'next/link';
import { IT_EVENTS } from '@/lib/eventos';
import { BASE_URL , safeJsonLdString } from '@/lib/constants';
import Breadcrumbs from '@/components/Breadcrumbs';
import AdBanner from '@/components/AdBanner';

export const revalidate = 86400; // 24h

export async function generateMetadata(): Promise<Metadata> {
  const currentYear = new Date().getFullYear();
  return {
    title: `Eventos y Conferencias IT en España [${currentYear}–${currentYear + 1}] | Meetups y Hackathons`,
    description: 'Descubre las mejores conferencias de tecnología, congresos de software, meetups de programación y eventos IT en España.',
    alternates: {
      canonical: `${BASE_URL}/eventos-it`,
    },
    openGraph: {
      title: `Conferencias y Eventos IT en España ${currentYear}`,
      description: 'Calendario de eventos tecnológicos, congresos de desarrollo de software y meetups en España.',
      url: `${BASE_URL}/eventos-it`,
    },
  };
}

export default function EventsPage() {
  const now = new Date();
  const upcomingEvents = IT_EVENTS.filter((e) => new Date(e.endDate) >= now);
  const pastEvents = IT_EVENTS.filter((e) => new Date(e.endDate) < now);

  const formatMadridIso = (dateStr: string, hour: string) => {
    const clean = dateStr.trim();
    if (/T\d{2}:\d{2}/.test(clean)) return clean;
    const month = Number(clean.slice(5, 7));
    const offset = month >= 4 && month <= 10 ? '+02:00' : '+01:00';
    return `${clean}T${hour}${offset}`;
  };

  const eventsJsonLd = upcomingEvents.map((event) => ({
    '@context': 'https://schema.org',
    '@type': 'Event',
    name: event.name,
    url: event.url,
    image: `${BASE_URL}/og-image.png`,
    startDate: formatMadridIso(event.startDate, '09:00:00'),
    endDate: formatMadridIso(event.endDate, '19:00:00'),
    eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
    eventStatus: 'https://schema.org/EventScheduled',
    location: {
      '@type': 'Place',
      name: event.locationName,
      address: {
        '@type': 'PostalAddress',
        addressLocality: event.city,
        addressCountry: 'ES'
      }
    },
    description: event.description,
    organizer: {
      '@type': 'Organization',
      name: event.organizer,
      url: event.url
    },
    performer: {
      '@type': 'Organization',
      name: event.organizer,
      url: event.url
    },
    offers: {
      '@type': 'Offer',
      url: event.url,
      priceCurrency: 'EUR',
      availability: 'https://schema.org/InStock',
      validFrom: formatMadridIso(new Date().toISOString().slice(0, 10), '00:00:00')
    }
  }));

  const renderEventCard = (event: (typeof IT_EVENTS)[number], isPast: boolean) => (
    <div key={event.slug} className="ledger-card p-6 flex flex-col justify-between">
      <div>
        <div className="flex justify-between items-center gap-3 mb-3">
          <span className="font-mono text-[13px] font-medium bg-[var(--accent-tint)] text-[var(--accent-primary)] px-3 py-1 rounded-[var(--r-sm)] border border-[var(--border-subtle)]">
            {event.city}
          </span>
          <span className="font-mono text-[13px] text-[var(--text-muted)] font-medium tabular-nums">
            {new Date(event.startDate).toLocaleDateString('es-ES', { year: 'numeric', month: 'short', day: 'numeric' })}
            {isPast ? ' · Finalizado' : ''}
          </span>
        </div>
        <h2 className="text-xl font-medium text-[var(--text-primary)] mb-2">
          {event.name}
        </h2>
        <p className="text-[13px] text-[var(--text-muted)] font-medium mb-3">
          Organiza: {event.organizer} · {event.locationName}
        </p>
        <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed mb-4">
          {event.description}
        </p>
        <div className="flex flex-wrap gap-1.5 mb-6">
          {event.topics.map((t) => (
            <span key={t} className="font-mono text-[13px] bg-[var(--bg-subtle)] text-[var(--text-secondary)] font-medium px-2.5 py-0.5 rounded-[var(--r-sm)]">
              {t}
            </span>
          ))}
        </div>
      </div>
      <a
        href={event.url}
        target="_blank"
        rel="noopener noreferrer"
        className="btn-primary w-full min-h-[44px] flex items-center justify-center text-[14px]"
      >
        Sitio Web Oficial del Evento →
      </a>
    </div>
  );

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] pb-12">
      {eventsJsonLd.map((schema, idx) => (
        <script
          key={`event-schema-${idx}`}
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: safeJsonLdString(schema) }}
        />
      ))}

      {/* Operate Header */}
      <header className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] pt-10 pb-8">
        <div className="wrap">
          <span className="inline-flex items-center px-3 py-1 rounded-[var(--r-sm)] bg-[var(--accent-tint)] border border-[var(--border-subtle)] text-[var(--accent-primary)] font-mono text-[13px] font-medium uppercase tracking-wider mb-4">
            Calendario Tecnológico España {now.getFullYear()}
          </span>
          <h1 className="text-3xl md:text-4xl font-medium text-[var(--text-primary)] tracking-tight leading-tight mb-3">
            Eventos y Conferencias IT
          </h1>
          <p className="text-[var(--text-secondary)] text-[15px] max-w-2xl leading-relaxed">
            Conecta con la comunidad de desarrollo de software en España. Las mejores conferencias, hackathons y meetups técnicos.
          </p>
        </div>
      </header>

      <div className="wrap pt-6">
        <Breadcrumbs items={[
          { label: 'Inicio', href: '/' },
          { label: 'Eventos IT' }
        ]} />
      </div>

      <div className="wrap py-8 space-y-8">
        <AdBanner variant="inline" />

        {upcomingEvents.length > 0 && (
          <section className="space-y-4">
            <h2 className="text-[20px] font-medium text-[var(--text-primary)] m-0">
              Próximos eventos y ediciones {upcomingEvents[0]?.startDate.slice(0, 4)}
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {upcomingEvents.map((event) => renderEventCard(event, false))}
            </div>
          </section>
        )}

        {pastEvents.length > 0 && (
          <section className="space-y-4">
            <h2 className="text-[20px] font-medium text-[var(--text-secondary)] m-0">
              Archivo de ediciones celebradas
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 opacity-90">
              {pastEvents.map((event) => renderEventCard(event, true))}
            </div>
          </section>
        )}

        <div className="bg-[var(--bg-inverse)] text-[var(--text-inverse)] p-8 rounded-[var(--r-lg)] text-center space-y-4">
          <h3 className="text-2xl font-medium">¿Organizas un evento o meetup tecnológico?</h3>
          <p className="text-[14px] text-[var(--text-muted-inverse)] max-w-lg mx-auto">
            Publica tu conferencia o encuentro de la comunidad en nuestro portal para llegar a miles de desarrolladores en toda España.
          </p>
          <Link
            href="/contacto"
            className="inline-flex items-center justify-center min-h-[44px] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] text-[var(--text-primary)] font-medium text-[14px] px-6 rounded-[var(--r-btn)] transition-colors"
          >
            Anunciar Evento Gratis →
          </Link>
        </div>
      </div>
    </main>
  );
}
