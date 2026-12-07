import { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Talento Premium — Programa en Lista de Espera',
  description:
    'El programa Talento Premium se encuentra temporalmente en pausa. Consulta alertas prioritarias y vacantes verificadas en Portal Trabajo IT.',
  robots: {
    index: false,
    follow: true,
  },
  alternates: {
    canonical: '/talento-premium',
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
  const resolvedSearchParams = await searchParams;
  const lang = resolvedSearchParams.lang === 'en' ? 'en' : 'es';
  const isEnglish = lang === 'en';
  const queryParam = isEnglish ? '?lang=en' : '';

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] pt-[calc(var(--nav)+24px)] pb-16">
      <div className="wrap max-w-2xl">
        <div className="ledger-card p-8 md:p-10 space-y-5 bg-[var(--bg-surface)]">
          <span className="inline-flex items-center px-3 py-1 rounded-[var(--r-sm)] bg-[var(--status-amber-tint)] border border-[var(--border-featured)] text-[var(--status-amber)] font-mono text-[13px] font-medium">
            {isEnglish ? 'Program paused · Waitlist closed' : 'Programa en pausa temporal'}
          </span>
          <h1 className="text-2xl md:text-3xl font-medium tracking-tight text-[var(--text-primary)] m-0">
            {isEnglish ? 'Talento Premium is currently paused' : 'Talento Premium está temporalmente pausado'}
          </h1>
          <p className="text-[15px] text-[var(--text-secondary)] leading-relaxed m-0">
            {isEnglish
              ? 'We are restructuring this confidential matching program. You can still subscribe to daily priority tech alerts or monitor market demand.'
              : 'Estamos reestructurando este programa de selección confidencial para mejorar su cobertura. Mientras tanto, puedes activar alertas diarias prioritarias o explorar el radar salarial del mercado.'}
          </p>
          <div className="flex flex-wrap gap-3 pt-2">
            <Link href="/precios" className="btn-primary min-h-[44px] px-5 inline-flex items-center text-[14px]">
              {isEnglish ? 'Priority Candidate Alerts →' : 'Ver Alertas Prioritarias →'}
            </Link>
            <Link href={`/alertas-mercado${queryParam}`} className="btn-secondary min-h-[44px] px-5 inline-flex items-center text-[14px]">
              {isEnglish ? 'Market Trends' : 'Ver Alertas de Mercado'}
            </Link>
            <Link href={`/${queryParam}`} className="link-arrow min-h-[44px] px-2 inline-flex items-center text-[14px]">
              {isEnglish ? '← Back to search' : '← Ir al buscador'}
            </Link>
          </div>
        </div>
      </div>
    </main>
  );
}
