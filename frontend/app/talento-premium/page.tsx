import { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import PremiumForm from './PremiumForm';

export const metadata: Metadata = {
  title: 'Talento Premium — Accede a oportunidades exclusivas | Portal Trabajo IT',
  description:
    'Regístrate como desarrollador Mid/Senior y recibe ofertas de empleo exclusivas con salarios de +45K. Empresas top buscan tu perfil.',
  alternates: {
    canonical: '/talento-premium',
  },
  openGraph: {
    title: 'Talento Premium — Oportunidades exclusivas para Senior Devs',
    description:
      'Las mejores empresas tech de España buscan talento como el tuyo. Accede a ofertas que no se publican.',
  },
};

const BENEFITS = [
  {
    emoji: '💰',
    title: 'Salarios +45K',
    desc: 'Solo ofertas con bandas salariales competitivas para perfiles Mid y Senior.',
  },
  {
    emoji: '🤝',
    title: 'Contacto directo',
    desc: 'Te conectamos directamente con CTOs y hiring managers, sin intermediarios genéricos.',
  },
  {
    emoji: '🔒',
    title: '100% Confidencial',
    desc: 'Tu empresa actual no sabrá que estás buscando. Tus datos solo se comparten con tu permiso.',
  },
  {
    emoji: '⚡',
    title: 'Procesos ágiles',
    desc: 'Nuestros partners de reclutamiento se comprometen a darte feedback en menos de 72h.',
  },
];

const STACK_TAGS = [
  'Java', 'Python', 'React', 'Node.js', 'Go', 'Kubernetes',
  'AWS', 'TypeScript', 'Scala', 'Rust', 'Flutter', 'DevOps',
];

type Props = {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
};

export default async function TalentoPremiumPage({ searchParams }: Props) {
  // Desactivado temporalmente (sin borrar código para reactivarlo en el futuro)
  redirect('/');
  const resolvedSearchParams = await searchParams;
  const lang = resolvedSearchParams.lang === 'en' ? 'en' : 'es';
  const isEnglish = lang === 'en';
  const queryParam = isEnglish ? '?lang=en' : '';

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] pb-16">
      {/* Header */}
      <header className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] pt-8 pb-12">
        <div className="wrap">
          <Link
            href={`/${queryParam}`}
            className="inline-flex items-center gap-2 text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors text-[14px] font-medium min-h-[44px] mb-6"
          >
            ← {isEnglish ? 'Back to Portal' : 'Volver al Portal'}
          </Link>

          <span className="inline-flex items-center gap-2 px-3 py-1 mb-4 rounded-[var(--r-sm)] bg-[var(--accent-tint)] border border-[var(--border-subtle)] text-[var(--accent-primary)] font-mono text-[13px] font-medium">
            Programa exclusivo · Plazas limitadas
          </span>

          <h1 className="text-3xl md:text-5xl font-medium tracking-tight text-[var(--text-primary)] mb-4 leading-tight max-w-3xl">
            Las mejores empresas tech buscan tu talento
          </h1>

          <p className="text-[16px] text-[var(--text-secondary)] max-w-2xl mb-8 leading-relaxed">
            Regístrate como desarrollador/a Mid o Senior y accede a oportunidades exclusivas
            que <strong className="text-[var(--text-primary)] font-medium">no se publican en portales convencionales</strong>.
            Te conectamos con CTOs y headhunters de forma confidencial.
          </p>

          <a
            href="#registro"
            className="btn-primary inline-flex items-center justify-center min-h-[48px] px-7 text-[15px] font-medium"
          >
            Quiero acceder →
          </a>
        </div>
      </header>

      {/* Beneficios */}
      <section className="wrap py-12">
        <h2 className="text-2xl font-medium text-[var(--text-primary)] mb-6">
          ¿Por qué unirte al programa?
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {BENEFITS.map((b, idx) => (
            <div
              key={b.title}
              className="ledger-card p-6"
            >
              <span className="font-mono text-[13px] text-[var(--accent-primary)] font-medium block mb-2">
                0{idx + 1}
              </span>
              <h3 className="font-medium text-lg text-[var(--text-primary)] mb-1.5">{b.title}</h3>
              <p className="text-[var(--text-secondary)] text-[14px] leading-relaxed">{b.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Tecnologías */}
      <section className="wrap py-6">
        <h2 className="text-xl font-medium mb-4 text-[var(--text-primary)]">Perfiles más buscados</h2>
        <div className="flex flex-wrap gap-2">
          {STACK_TAGS.map((tag) => (
            <span
              key={tag}
              className="px-3.5 py-1.5 rounded-[var(--r-sm)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)] font-mono text-[13px] font-medium"
            >
              {tag}
            </span>
          ))}
        </div>
      </section>

      {/* Formulario de Registro */}
      <section id="registro" className="wrap py-10 max-w-2xl">
        <PremiumForm />
      </section>

      {/* Sección B2B para Empresas */}
      <section className="wrap py-8">
        <div className="ledger-card p-8 bg-[var(--bg-surface)]">
          <span className="inline-flex items-center px-3 py-1 rounded-[var(--r-sm)] bg-[var(--status-amber-tint)] border border-[var(--border-featured)] text-[var(--status-amber)] font-mono text-[13px] font-medium mb-4 uppercase tracking-wider">
            Soluciones para Empresas
          </span>
          <h2 className="text-2xl font-medium text-[var(--text-primary)] mb-3">
            ¿Buscas Talento Tecnológico Senior?
          </h2>
          <p className="text-[var(--text-secondary)] text-[15px] max-w-2xl mb-6 leading-relaxed">
            Accede de forma directa y confidencial a nuestra bolsa de candidatos pre-filtrados y con alta experiencia en React, Python, Java, Node.js y DevOps. Evita intermediarios y costes abusivos de headhunting.
          </p>
          <div className="flex flex-wrap gap-4">
            <a
              href="mailto:publicidad@portalempleoit.com?subject=Acceso%20Empresas%20-%20Talento%20Premium"
              className="btn-primary min-h-[44px] px-6 flex items-center text-[14px]"
            >
              Contactar con Soporte Empresas
            </a>
            <Link
              href="/publicidad"
              className="btn-secondary min-h-[44px] px-6 flex items-center text-[14px]"
            >
              Ver Formatos de Publicidad
            </Link>
          </div>
        </div>
      </section>
    </main>
  );
}
