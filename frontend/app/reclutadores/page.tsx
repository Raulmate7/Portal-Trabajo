import Link from 'next/link';
import { Metadata } from 'next';
import { BASE_URL, safeJsonLdString } from '@/lib/constants';
import { getB2BPortalMetrics } from '@/lib/b2bMetrics';

export const revalidate = 3600;

export const metadata: Metadata = {
  title: 'Publicar Ofertas de Empleo IT — Captación y Reclutamiento Tech',
  description: 'Publica tus vacantes tecnológicas en Portal Trabajo IT. Encuentra programadores, ingenieros cloud y DevOps con planes a tu medida.',
  alternates: {
    canonical: `${BASE_URL}/reclutadores`,
  },
  openGraph: {
    title: 'Publicar Ofertas de Empleo IT — Portal Trabajo IT',
    description: 'Encuentra el mejor talento tecnológico en España. Publica tus vacantes y llega a miles de desarrolladores.',
    url: `${BASE_URL}/reclutadores`,
  },
};

export default async function RecruitersLandingPage() {
  const b2bMetrics = await getB2BPortalMetrics();
  const faqSchema = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: [
      {
        '@type': 'Question',
        name: '¿Cuánto cuesta publicar una oferta de empleo?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: 'Disponemos de un plan básico 100% gratuito para que puedas probar la plataforma. Si necesitas mayor visibilidad, contamos con planes destacados desde 9€ (15 días), 19€ (Pro 30 días) y 49€ (Enterprise 30 días) + IVA.',
        },
      },
      {
        '@type': 'Question',
        name: '¿Cuánto tiempo tarda en aprobarse mi oferta?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: 'Las ofertas enviadas se revisan y aprueban en un plazo inferior a 24 horas laborables.',
        },
      },
      {
        '@type': 'Question',
        name: '¿A qué canales se difunden las ofertas patrocinadas?',
        acceptedAnswer: {
          '@type': 'Answer',
          text: 'Las ofertas patrocinadas y destacadas se publican con prioridad en el portal y, según el plan elegido (Pro o Enterprise), se incluyen en nuestro canal de Telegram y boletín semanal para programadores.',
        },
      },
    ],
  };

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] pb-16">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(faqSchema) }}
      />

      {/* Hero */}
      <header className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] pt-12 pb-12">
        <div className="wrap space-y-5">
          <span className="inline-flex items-center px-3 py-1 rounded-[var(--r-sm)] bg-[var(--accent-tint)] border border-[var(--border-subtle)] text-[var(--accent-primary)] font-mono text-[13px] font-medium uppercase tracking-wider">
            Para empresas y reclutadores IT
          </span>
          <h1 className="text-3xl md:text-5xl font-medium tracking-tight leading-tight text-[var(--text-primary)] max-w-3xl">
            Encuentra al mejor Talento Tecnológico
          </h1>
          <p className="text-[var(--text-secondary)] text-[16px] max-w-2xl leading-relaxed">
            Publica tus vacantes de programación y sistemas en el portal especializado IT de referencia en España. Conecta directamente con candidatos cualificados y activos.
          </p>
          <div className="pt-2">
            <Link
              id="cta-publish-hero"
              href="/publicar-oferta"
              className="btn-primary inline-flex items-center justify-center min-h-[48px] px-7 text-[15px] font-medium"
            >
              Publicar Oferta Ahora →
            </Link>
          </div>
        </div>
      </header>

      {/* Stats Section (M03-029: KPIs reales agregados desde MySQL) */}
      <section className="wrap py-10">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="ledger-card p-5">
            <p className="text-2xl md:text-3xl font-medium font-mono tabular-nums text-[var(--accent-primary)] mb-1">
              {b2bMetrics.monthlyPageViews > 0 ? b2bMetrics.monthlyPageViews.toLocaleString('es-ES') : '—'}
            </p>
            <p className="font-mono text-[13px] text-[var(--text-muted)] font-medium uppercase tracking-wider">Páginas Vistas (30d)</p>
          </div>
          <div className="ledger-card p-5">
            <p className="text-2xl md:text-3xl font-medium font-mono tabular-nums text-[var(--accent-primary)] mb-1">
              {b2bMetrics.activeJobs.toLocaleString('es-ES')}
            </p>
            <p className="font-mono text-[13px] text-[var(--text-muted)] font-medium uppercase tracking-wider">Ofertas Activas</p>
          </div>
          <div className="ledger-card p-5">
            <p className="text-2xl md:text-3xl font-medium font-mono tabular-nums text-[var(--accent-primary)] mb-1">
              {b2bMetrics.activeSubscribers.toLocaleString('es-ES')}
            </p>
            <p className="font-mono text-[13px] text-[var(--text-muted)] font-medium uppercase tracking-wider">Suscriptores Alertas</p>
          </div>
          <div className="ledger-card p-5">
            <p className="text-2xl md:text-3xl font-medium font-mono tabular-nums text-[var(--accent-primary)] mb-1">
              {b2bMetrics.indexedCompanies.toLocaleString('es-ES')}
            </p>
            <p className="font-mono text-[13px] text-[var(--text-muted)] font-medium uppercase tracking-wider">Empresas Indexadas</p>
          </div>
        </div>
        <p className="mt-3 font-mono text-[12px] text-[var(--text-muted)]">
          ✓ {b2bMetrics.updatedLabel} · Aprobación editorial &lt; 24 horas laborables
        </p>
      </section>

      {/* Benefits */}
      <section className="wrap py-8">
        <h2 className="text-2xl font-medium text-[var(--text-primary)] mb-6">
          ¿Por qué reclutar en Portal Trabajo IT?
        </h2>
        <div className="grid md:grid-cols-3 gap-6">
          <div className="ledger-card p-6">
            <span className="font-mono text-[13px] text-[var(--accent-primary)] font-medium block mb-3">01 · FILTRADO</span>
            <h3 className="text-lg font-medium text-[var(--text-primary)] mb-2">Público Altamente Filtrado</h3>
            <p className="text-[var(--text-secondary)] text-[14px] leading-relaxed">
              Evita recibir cientos de CVs que no encajan en el perfil. Nuestra audiencia está compuesta exclusivamente por desarrolladores, ingenieros cloud y analistas de datos activos en el sector IT.
            </p>
          </div>

          <div className="ledger-card p-6">
            <span className="font-mono text-[13px] text-[var(--accent-primary)] font-medium block mb-3">02 · ALCANCE</span>
            <h3 className="text-lg font-medium text-[var(--text-primary)] mb-2">Difusión Multicanal</h3>
            <p className="text-[var(--text-secondary)] text-[14px] leading-relaxed">
              No nos limitamos a mostrar tu vacante en la web. En planes Pro y Enterprise la difundimos en nuestro boletín semanal y en el canal de Telegram especializado por perfil técnico.
            </p>
          </div>

          <div className="ledger-card p-6">
            <span className="font-mono text-[13px] text-[var(--accent-primary)] font-medium block mb-3">03 · DIRECTO</span>
            <h3 className="text-lg font-medium text-[var(--text-primary)] mb-2">Candidatura Transparente</h3>
            <p className="text-[var(--text-secondary)] text-[14px] leading-relaxed">
              Tú decides cómo se postulan los candidatos: mediante tu ATS corporativo, tu email directo o tu página de empleo de origen. Cero intermediarios en tus comunicaciones.
            </p>
          </div>
        </div>
      </section>

      {/* Plans Highlight */}
      <section className="wrap py-8">
        <div className="ledger-card p-8 bg-[var(--bg-surface)] space-y-5">
          <h2 className="text-2xl font-medium text-[var(--text-primary)]">Empieza Gratis y Destaca Cuando lo Necesites</h2>
          <p className="text-[var(--text-secondary)] text-[15px] leading-relaxed max-w-2xl">
            Disponemos de un plan básico gratuito para que pruebes el portal sin compromisos. Si tienes prisa o necesitas máxima conversión, nuestros planes de destaque aumentarán significativamente tus respuestas.
          </p>
          <div className="pt-2 flex flex-col sm:flex-row gap-4">
            <Link
              id="cta-publish-free"
              href="/publicar-oferta"
              className="btn-secondary min-h-[44px] inline-flex items-center justify-center px-6 text-[14px]"
            >
              Publicar Oferta Gratis
            </Link>
            <Link
              id="cta-view-plans"
              href="/precios"
              className="btn-primary min-h-[44px] inline-flex items-center justify-center px-6 text-[14px]"
            >
              Ver todos los planes →
            </Link>
          </div>
        </div>
      </section>

      {/* Testimonials */}
      <section className="wrap py-8">
        <h2 className="text-2xl font-medium text-[var(--text-primary)] mb-6">
          Lo que dicen los reclutadores
        </h2>
        <div className="grid md:grid-cols-2 gap-6">
          <div className="ledger-card p-6 flex flex-col justify-between">
            <p className="text-[14px] text-[var(--text-secondary)] italic leading-relaxed">
              &quot;Publicamos un puesto destacado de React Senior y en menos de 48 horas recibimos perfiles muy alineados con los requisitos técnicos. Excelente portal para perfiles frontend.&quot;
            </p>
            <div className="mt-4 pt-3 border-t border-[var(--border-subtle)]">
              <p className="text-[14px] font-medium text-[var(--text-primary)]">Laura G. · Technical Recruiter</p>
              <p className="text-[13px] text-[var(--text-muted)]">Consultora de software</p>
            </div>
          </div>

          <div className="ledger-card p-6 flex flex-col justify-between">
            <p className="text-[14px] text-[var(--text-secondary)] italic leading-relaxed">
              &quot;El plan de difusión en Telegram y boletín nos ayudó a cubrir una vacante muy difícil de DevOps. La visibilidad que ofrece a bajo coste es insuperable.&quot;
            </p>
            <div className="mt-4 pt-3 border-t border-[var(--border-subtle)]">
              <p className="text-[14px] font-medium text-[var(--text-primary)]">Carlos M. · HR Manager</p>
              <p className="text-[13px] text-[var(--text-muted)]">Startup de producto</p>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
