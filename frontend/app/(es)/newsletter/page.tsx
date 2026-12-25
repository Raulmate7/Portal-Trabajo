import { Metadata } from 'next';
import { BASE_URL , safeJsonLdString } from '@/lib/constants';
import SubscribeForm from '@/components/SubscribeForm';
import AdBanner from '@/components/AdBanner';
import Breadcrumbs from '@/components/Breadcrumbs';
import Link from 'next/link';
import pool from '@/lib/db';
import { getNewsletterEditions, NEWSLETTER_EDITIONS } from '@/lib/newsletter-archive';

export const revalidate = 3600;

export const metadata: Metadata = {
  title: 'Newsletter de Empleo IT — Alertas de Ofertas Tech en España',
  description: 'Suscríbete gratis a la newsletter semanal de empleos IT más valorada en España. Recibe las mejores ofertas de React, Python, Java y DevOps directamente en tu bandeja de entrada.',
  alternates: {
    canonical: `${BASE_URL}/newsletter`,
    languages: {
      'es-ES': `${BASE_URL}/newsletter`,
      'x-default': `${BASE_URL}/newsletter`,
    }
  },
  openGraph: {
    title: 'Newsletter IT — Las mejores ofertas tech de España cada semana',
    description: 'Únete a miles de desarrolladores que ya reciben las mejores ofertas de empleo IT en España. Sin spam, solo oportunidades reales.',
    url: `${BASE_URL}/newsletter`,
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Newsletter de Empleo IT en España',
    description: 'Recibe las mejores ofertas de React, Python, Java, DevOps y más cada semana. Gratis.',
  }
};

const BENEFITS = [
  {
    icon: '⚡',
    title: 'Primero en saber',
    desc: 'Recibe las mejores ofertas con salario transparente antes que nadie, directamente en tu bandeja de entrada.'
  },
  {
    icon: '🎯',
    title: 'Sólo lo relevante',
    desc: 'Filtramos por tecnología, ciudad y nivel. Sin ruido, sin spam. Solo ofertas que encajan con tu perfil.'
  },
  {
    icon: '📊',
    title: 'Datos del mercado',
    desc: 'Informe semanal con las tecnologías más demandadas, salarios medios y tendencias del sector IT español.'
  },
  {
    icon: '🔒',
    title: 'Sin compromiso',
    desc: 'Puedes darte de baja en cualquier momento con un clic. Sin preguntas, sin trucos, sin letra pequeña.'
  },
];

const TECHNOLOGIES = [
  { name: 'React', slug: 'react', emoji: '⚛️' },
  { name: 'Python', slug: 'python', emoji: '🐍' },
  { name: 'Java', slug: 'java', emoji: '☕' },
  { name: 'Node.js', slug: 'node', emoji: '🟢' },
  { name: 'TypeScript', slug: 'typescript', emoji: '📘' },
  { name: 'AWS / Cloud', slug: 'aws', emoji: '☁️' },
  { name: 'Docker / DevOps', slug: 'docker', emoji: '🐳' },
  { name: 'Angular', slug: 'angular', emoji: '🔴' },
];

const jsonLd = {
  '@context': 'https://schema.org',
  '@type': 'WebPage',
  name: 'Newsletter Empleo IT España',
  description: 'Suscríbete a la newsletter de ofertas de empleo IT en España. Recibe alertas personalizadas por tecnología y ciudad.',
  url: `${BASE_URL}/newsletter`,
  provider: {
    '@type': 'Organization',
    name: 'Portal Trabajo IT',
    url: BASE_URL,
  }
};

async function getVerifiedSubscribersCount(): Promise<number | null> {
  try {
    const res = await pool.query(`SELECT COUNT(*) AS cnt FROM subscribers WHERE status = 'active' AND is_active = TRUE`);
    const cnt = Number(res.rows?.[0]?.cnt || 0);
    return cnt >= 10 ? Math.floor(cnt / 10) * 10 : null;
  } catch {
    return null;
  }
}

export default async function NewsletterPage() {
  const [verifiedCount, recentEditions] = await Promise.all([
    getVerifiedSubscribersCount(),
    getNewsletterEditions().catch(() => NEWSLETTER_EDITIONS),
  ]);
  const topEditions = recentEditions.slice(0, 3);

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)]">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLdString(jsonLd) }} />

      {/* Header */}
      <header className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] pt-[calc(var(--nav)+24px)] pb-12">
        <div className="wrap space-y-5">
          <Breadcrumbs items={[{ label: 'Inicio', href: '/' }, { label: 'Newsletter IT' }]} />
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-7 space-y-4">
              <span className="inline-flex items-center px-3 py-1 rounded-[var(--r-sm)] bg-[var(--accent-tint)] border border-[var(--border-subtle)] text-[var(--accent-primary)] font-mono text-[13px] font-medium uppercase tracking-wider">
                Gratuita · Sin spam · Baja en 1 clic
              </span>

              <h1 className="text-3xl md:text-5xl font-medium text-[var(--text-primary)] tracking-tight leading-[1.08]">
                Las mejores ofertas IT en tu bandeja de entrada
              </h1>

              <p className="text-[var(--text-secondary)] text-[16px] max-w-2xl leading-relaxed">
                Únete a desarrolladores en España que cada semana reciben una selección curada de ofertas de empleo tech con salario transparente, modalidad de trabajo y stack tecnológico.
              </p>

              <div className="flex flex-wrap items-center gap-4 pt-2 font-mono text-[13px] text-[var(--text-muted)]">
                <span>
                  <strong className="text-[var(--text-primary)] font-medium">
                    {verifiedCount ? `+${verifiedCount.toLocaleString('es-ES')}` : 'Envío semanal'}
                  </strong>{' '}
                  {verifiedCount ? 'suscriptores verificados' : 'curado'}
                </span>
                <span>·</span>
                <span><strong className="text-[var(--text-primary)] font-medium">Datos reales</strong> MySQL</span>
                <span>·</span>
                <span><strong className="text-[var(--text-primary)] font-medium">0%</strong> spam</span>
              </div>
            </div>

            <div className="lg:col-span-5">
              <div className="ledger-card p-6 bg-[var(--bg-canvas)]">
                <SubscribeForm location="España" />
              </div>
            </div>
          </div>
        </div>
      </header>

      <div className="wrap py-12">

        {/* Beneficios */}
        <div className="mb-8">
          <h2 className="text-2xl font-medium text-[var(--text-primary)] mb-2">¿Por qué suscribirse?</h2>
          <p className="text-[var(--text-secondary)] text-[14px]">Una newsletter diseñada por y para profesionales del sector IT.</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-12">
          {BENEFITS.map((b, idx) => (
            <div key={b.title} className="ledger-card p-6 flex gap-4 items-start">
              <span className="font-mono text-[13px] font-medium text-[var(--accent-primary)] shrink-0 mt-1">0{idx + 1}</span>
              <div>
                <h3 className="font-medium text-[var(--text-primary)] mb-1 text-[16px]">{b.title}</h3>
                <p className="text-[var(--text-secondary)] text-[14px] leading-relaxed">{b.desc}</p>
              </div>
            </div>
          ))}
        </div>

        {/* Ad Banner */}
        <div className="mb-12">
          <AdBanner variant="inline" />
        </div>

        {/* Tecnologías cubiertas */}
        <div className="ledger-card p-6 md:p-8 mb-12 bg-[var(--bg-surface)]">
          <div className="mb-6">
            <h2 className="text-xl md:text-2xl font-medium text-[var(--text-primary)] mb-1">Tecnologías que cubrimos</h2>
            <p className="text-[var(--text-secondary)] text-[14px]">Filtramos y cubrimos las tecnologías con más demanda en el mercado español.</p>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {TECHNOLOGIES.map((tech) => (
              <Link
                key={tech.slug}
                href={`/trabajos/${tech.slug}`}
                className="flex items-center justify-between p-3.5 min-h-[44px] rounded-[var(--r-md)] border border-[var(--border-subtle)] hover:border-[var(--accent-primary)] hover:bg-[var(--bg-canvas)] transition-colors group"
              >
                <span className="font-medium text-[var(--text-primary)] text-[14px] group-hover:text-[var(--accent-primary)] transition-colors">{tech.name}</span>
                <span className="text-[var(--text-muted)] group-hover:text-[var(--accent-primary)]">→</span>
              </Link>
            ))}
          </div>
        </div>

        {/* Qué incluye cada edición */}
        <div className="ledger-card p-6 md:p-8 mb-12 bg-[var(--bg-surface)]">
          <h2 className="text-xl md:text-2xl font-medium text-[var(--text-primary)] mb-6">¿Qué incluye cada edición?</h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div>
              <span className="font-mono text-[13px] font-medium text-[var(--accent-primary)] block mb-2">01 · OFERTAS</span>
              <h3 className="font-medium text-[var(--text-primary)] mb-1 text-[15px]">Top 5 ofertas de la semana</h3>
              <p className="text-[var(--text-secondary)] text-[13px] leading-relaxed">Las mejores vacantes con salario visible, curadas por nuestro equipo editorial.</p>
            </div>
            <div>
              <span className="font-mono text-[13px] font-medium text-[var(--accent-primary)] block mb-2">02 · DATOS</span>
              <h3 className="font-medium text-[var(--text-primary)] mb-1 text-[15px]">Pulso del mercado IT</h3>
              <p className="text-[var(--text-secondary)] text-[13px] leading-relaxed">Tecnologías más demandadas esa semana, variaciones salariales y datos frescos de la BD.</p>
            </div>
            <div>
              <span className="font-mono text-[13px] font-medium text-[var(--accent-primary)] block mb-2">03 · GUÍA</span>
              <h3 className="font-medium text-[var(--text-primary)] mb-1 text-[15px]">Recurso de la semana</h3>
              <p className="text-[var(--text-secondary)] text-[13px] leading-relaxed">Un artículo, herramienta o consejo para mejorar tu carrera en el sector tecnológico.</p>
            </div>
          </div>
        </div>

        {/* Últimas ediciones publicadas */}
        {topEditions.length > 0 && (
          <div className="ledger-card p-6 md:p-8 mb-12 bg-[var(--bg-surface)] space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-xl md:text-2xl font-medium text-[var(--text-primary)] m-0">Últimas ediciones publicadas</h2>
                <p className="text-[var(--text-secondary)] text-[14px] mt-1 mb-0">
                  Inspecciona el archivo histórico semanal antes de suscribirte.
                </p>
              </div>
              <Link href="/newsletter/archivo" className="btn-secondary text-[13px]">
                Ver archivo completo →
              </Link>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {topEditions.map((ed) => (
                <Link
                  key={ed.slug}
                  href={`/newsletter/archivo/${ed.slug}`}
                  className="p-4 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:border-[var(--accent-primary)] transition-colors space-y-2 block"
                >
                  <span className="font-mono text-[12px] text-[var(--text-muted)] block">{ed.date}</span>
                  <h3 className="text-[15px] font-medium text-[var(--text-primary)] m-0 leading-snug line-clamp-2">
                    {ed.title}
                  </h3>
                  <p className="text-[13px] text-[var(--text-secondary)] m-0 line-clamp-2">{ed.summary}</p>
                </Link>
              ))}
            </div>
          </div>
        )}

        {/* CTA final */}
        <div className="bg-[var(--bg-inverse)] rounded-[var(--r-lg)] p-8 md:p-10 text-center text-[var(--text-inverse)]">
          <h2 className="text-2xl md:text-3xl font-medium mb-3">¿A qué esperas?</h2>
          <p className="text-[var(--text-muted-inverse)] mb-8 text-[14px] leading-relaxed max-w-lg mx-auto">
            Miles de profesionales del sector ya están recibiendo las mejores oportunidades de empleo tech cada semana. Únete gratis en menos de 30 segundos.
          </p>
          <div className="max-w-md mx-auto text-left">
            <SubscribeForm location="España" />
          </div>
          <p className="text-[var(--text-muted-inverse)] text-[13px] mt-6">
            Sin tarjeta de crédito. Sin compromisos.{' '}
            <Link href="/darse-de-baja" className="hover:text-white underline">Darse de baja</Link> en cualquier momento.
          </p>
        </div>

      </div>
    </main>
  );
}
