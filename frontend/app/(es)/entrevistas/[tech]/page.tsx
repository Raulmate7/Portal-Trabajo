import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { ALL_INTERVIEW_TECHS, getExpandedInterviewTech, type InterviewQuestion, type InterviewTech } from '@/lib/entrevistas';
import AdBanner from '@/components/AdBanner';
import StickyDesktopAd from '@/components/StickyDesktopAd';
import Breadcrumbs from '@/components/Breadcrumbs';
import InterviewPracticeControls from '../InterviewPracticeControls';
import { BASE_URL, safeJsonLdString } from '@/lib/constants';
import { generateHowToSteps } from '@/lib/howto';
import { sanitizeMarkdownLinkUrl } from '@/lib/urlSafety';
import { getQuiz } from '@/lib/test-nivel';
import SafeHtml from '@/components/SafeHtml';

export const revalidate = 86400; // 24h

type Props = {
  params: Promise<{ tech: string }>;
};

export async function generateStaticParams() {
  return ALL_INTERVIEW_TECHS.map((t) => ({ tech: t.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { tech } = await params;
  const item = getExpandedInterviewTech(tech);
  if (!item) return { title: 'Preguntas de entrevista no encontradas' };

  const hasQuiz = Boolean(getQuiz(tech) || getQuiz(item.jobsSlug));
  const title = hasQuiz
    ? `${item.questions.length} Preguntas de Entrevista ${item.name} [2026] + Test`
    : `${item.questions.length} Preguntas de Entrevista ${item.name} [2026]`;
  const description = `Domina las ${item.questions.length} preguntas clave de ${item.name} (Junior, Mid y Senior) con respuestas prácticas${hasQuiz ? ', modo autoevaluación' : ''}, salario en España y ofertas activas.`;

  return {
    title: { absolute: title.length <= 48 ? `${title} | Portal Trabajo IT` : title },
    description,
    robots: {
      index: false,
      follow: true,
    },
    alternates: {
      canonical: `${BASE_URL}/entrevistas/${tech}`,
    },
    openGraph: {
      title,
      description,
      url: `${BASE_URL}/entrevistas/${tech}`,
      type: 'article',
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
    }
  };
}

const LEVEL_LABEL: Record<string, string> = {
  junior: 'Junior',
  mid: 'Mid / Intermedio',
  senior: 'Senior',
};

const LEVEL_COLOR: Record<string, string> = {
  junior: 'bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] border-[var(--border-featured)]',
  mid: 'bg-[var(--accent-tint)] text-[var(--accent-primary)] border-[var(--border-subtle)]',
  senior: 'bg-[var(--status-amber-tint)] text-[var(--status-amber)] border-[var(--border-subtle)]',
};

function formatAnswerLineHtml(line: string): string {
  const escaped = line
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
  return escaped
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/`([^`]+)`/g, '<code class="bg-[var(--bg-subtle)] px-1.5 py-0.5 rounded text-[var(--accent-primary)] text-[14px] font-mono">$1</code>')
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label, rawUrl) => {
      const { safeHref, isExternal } = sanitizeMarkdownLinkUrl(rawUrl || '');
      const relAttr = isExternal ? ' rel="nofollow ugc noopener noreferrer"' : '';
      return `<a href="${safeHref}" class="text-[var(--accent-primary)] hover:underline"${relAttr}>${label}</a>`;
    });
}

export default async function InterviewTechPage({ params }: Props) {
  const { tech } = await params;
  const item = getExpandedInterviewTech(tech);

  if (!item) notFound();

  const juniorQs = item.questions.filter((q: InterviewQuestion) => q.level === 'junior');
  const midQs = item.questions.filter((q: InterviewQuestion) => q.level === 'mid');
  const seniorQs = item.questions.filter((q: InterviewQuestion) => q.level === 'senior');

  // FAQ Schema — todas las preguntas
  const faqSchema = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: item.questions.map((q: InterviewQuestion) => ({
      '@type': 'Question',
      name: q.question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: q.answer.replace(/\*\*([^*]+)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1'),
      }
    }))
  };

  // Article Schema
  const articleSchema = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: `Preguntas de entrevista técnica de ${item.name} con respuestas [2026]`,
    description: item.description,
    url: `${BASE_URL}/entrevistas/${tech}`,
    datePublished: '2026-07-09',
    dateModified: '2026-12-20',
    author: { '@type': 'Organization', name: 'Portal Trabajo IT', url: BASE_URL },
    publisher: { '@type': 'Organization', name: 'Portal Trabajo IT', logo: { '@type': 'ImageObject', url: `${BASE_URL}/logo.png` } }
  };

  const otherTechs = ALL_INTERVIEW_TECHS.filter((t: InterviewTech) => t.slug !== tech).slice(0, 4);
  const matchingQuiz = getQuiz(tech) || getQuiz(item.jobsSlug);

  // Generate HowTo schema for interview steps
  const howtoSchema = generateHowToSteps(item);

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)]">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLdString(faqSchema) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLdString(articleSchema) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLdString(howtoSchema) }} />

      {/* Header */}
      <header className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] pt-[calc(var(--nav)+24px)] pb-8">
        <div className="wrap space-y-4">
          <Breadcrumbs items={[
            { label: 'Inicio', href: '/' },
            { label: 'Preguntas de Entrevista', href: '/entrevistas' },
            { label: item.name }
          ]} />
          <div>
            <span className="inline-flex items-center px-3 py-1 rounded-[var(--r-sm)] bg-[var(--accent-tint)] border border-[var(--border-subtle)] text-[var(--accent-primary)] font-mono text-[13px] font-medium uppercase tracking-wider mb-4">
              {item.category} · {item.questions.length} preguntas con respuesta
            </span>
            <h1 className="text-3xl md:text-4xl font-medium text-[var(--text-primary)] mb-3 tracking-tight leading-tight">
              Preguntas de Entrevista: {item.name} [2026]
            </h1>
            <p className="text-[var(--text-secondary)] text-[16px] max-w-2xl leading-relaxed">
              {item.description}
            </p>

            {/* Quick stats */}
            <div className="flex flex-wrap items-center gap-4 mt-5 font-mono text-[13px] text-[var(--text-muted)]">
              {juniorQs.length > 0 && <span><strong className="text-[var(--status-emerald)] font-medium">{juniorQs.length}</strong> Junior</span>}
              {midQs.length > 0 && <span>·</span>}
              {midQs.length > 0 && <span><strong className="text-[var(--accent-primary)] font-medium">{midQs.length}</strong> Mid</span>}
              {seniorQs.length > 0 && <span>·</span>}
              {seniorQs.length > 0 && <span><strong className="text-[var(--status-amber)] font-medium">{seniorQs.length}</strong> Senior</span>}
            </div>
          </div>
        </div>
      </header>

      <div className="wrap py-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">

        {/* Main content — questions */}
        <div className="lg:col-span-8 space-y-4">

          {/* Ad inline top */}
          <AdBanner variant="inline" />

          {/* M05-022: Filtro progresivo por nivel y modo autoevaluación */}
          <InterviewPracticeControls
            techSlug={item.slug}
            questionIds={item.questions.map((q: InterviewQuestion) => ({ id: q.id, level: q.level }))}
          />

          {/* Questions list */}
          {item.questions.map((q: InterviewQuestion, idx: number) => (
            <div key={q.id} id={`q-wrap-${q.id}`} className="w-full">
              {idx === 3 && (
                <div className="my-5 ledger-card p-5 bg-[var(--bg-surface)] border-[var(--border-accent)] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                  <div className="space-y-1">
                    <p className="font-mono text-[12px] uppercase tracking-wider text-[var(--accent-primary)] m-0">
                      Siguiente paso en España
                    </p>
                    <p className="text-[15px] font-medium text-[var(--text-primary)] m-0">
                      Consulta vacantes activas y salarios reales de {item.name}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2 shrink-0">
                    <Link href={`/trabajos/${item.jobsSlug}`} className="btn-primary text-[13px] min-h-[40px] px-4 inline-flex items-center">
                      Ofertas {item.name} →
                    </Link>
                    {item.salariesSlug && (
                      <Link href={`/salarios/${item.salariesSlug}`} className="btn-secondary text-[13px] min-h-[40px] px-4 inline-flex items-center">
                        Salario España
                      </Link>
                    )}
                    {matchingQuiz && (
                      <Link href={`/test-nivel/${matchingQuiz.slug}`} className="btn-secondary text-[13px] min-h-[40px] px-4 inline-flex items-center">
                        Test 5 min
                      </Link>
                    )}
                  </div>
                </div>
              )}
              {idx > 0 && idx % 4 === 0 && (
                <div className="my-4">
                  <AdBanner variant="inline" />
                </div>
              )}
              <details
                id={`q-${q.id}`}
                className="ledger-card overflow-hidden group"
              >
                <summary className="flex items-start gap-4 p-5 cursor-pointer list-none select-none hover:bg-[var(--bg-canvas)] transition-colors min-h-[44px]">
                  <span className="flex-shrink-0 w-7 h-7 rounded-[var(--r-sm)] bg-[var(--accent-tint)] border border-[var(--border-subtle)] text-[var(--accent-primary)] font-mono font-medium text-[13px] flex items-center justify-center mt-0.5 tabular-nums">
                    {idx + 1}
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 mb-1.5">
                      <span className={`font-mono text-[13px] font-medium uppercase tracking-wider px-2 py-0.5 rounded-[var(--r-sm)] border ${LEVEL_COLOR[q.level]}`}>
                        {LEVEL_LABEL[q.level]}
                      </span>
                    </div>
                    <p className="font-medium text-[var(--text-primary)] text-[15px] md:text-base leading-snug">{q.question}</p>
                  </div>
                  <span className="flex-shrink-0 text-[var(--text-muted)] group-open:rotate-180 transition-transform text-lg mt-0.5">▾</span>
                </summary>

                <div className="px-5 pb-6 pt-3 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                  <div className="measure text-[var(--text-primary)] text-[15px] leading-[1.7] space-y-2.5 max-w-none">
                    {q.answer.split('\n').map((line: string, i: number) => (
                      <SafeHtml as="p" key={i} html={formatAnswerLineHtml(line)} />
                    ))}
                  </div>
                </div>
              </details>
            </div>
          ))}

          {/* Ad inline after questions */}
          <div className="pt-4">
            <AdBanner variant="inline" />
          </div>

          {/* Multiplex al final */}
          <AdBanner variant="multiplex" />
        </div>

        {/* Sidebar */}
        <div className="lg:col-span-4 space-y-6">

          {/* Links rápidos por nivel */}
          <div className="ledger-card p-5">
            <h3 className="font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-3">Navegar por nivel</h3>
            <div className="space-y-2 text-[14px] font-medium">
              {juniorQs.length > 0 && (
                <a href={`#q-${juniorQs[0].id}`} className="flex items-center gap-2 text-[var(--status-emerald)] hover:underline min-h-[44px]">
                  Junior ({juniorQs.length})
                </a>
              )}
              {midQs.length > 0 && (
                <a href={`#q-${midQs[0].id}`} className="flex items-center gap-2 text-[var(--accent-primary)] hover:underline min-h-[44px]">
                  Mid ({midQs.length})
                </a>
              )}
              {seniorQs.length > 0 && (
                <a href={`#q-${seniorQs[0].id}`} className="flex items-center gap-2 text-[var(--status-amber)] hover:underline min-h-[44px]">
                  Senior ({seniorQs.length})
                </a>
              )}
            </div>
          </div>

          {/* CTA jobs */}
          <div className="ledger-card p-5 space-y-3">
            <h3 className="font-medium text-[var(--text-primary)] text-[15px]">Ofertas de {item.name}</h3>
            <p className="text-[13px] text-[var(--text-secondary)] leading-relaxed">Aplica a las mejores ofertas de {item.name} en España con salario transparente.</p>
            <Link href={`/trabajos/${item.jobsSlug}`} className="btn-primary min-h-[44px] flex items-center justify-center w-full text-[13px]">
              Ver ofertas de {item.name} →
            </Link>
            {item.salariesSlug && (
              <Link href={`/salarios/${item.salariesSlug}`} className="btn-secondary min-h-[44px] flex items-center justify-center w-full text-[13px]">
                Ver salarios de {item.name}
              </Link>
            )}
            {matchingQuiz && (
              <Link
                href={`/test-nivel/${matchingQuiz.slug}`}
                className="block rounded-[var(--r-md)] border border-[var(--border-featured)] bg-[var(--status-emerald-tint)] px-3.5 py-2.5 text-center text-[13px] font-medium text-[var(--status-emerald)] hover:opacity-90 transition-opacity"
              >
                Pon a prueba tu nivel de {item.name} en 5 min →
              </Link>
            )}
          </div>

          {/* Otras tecnologías */}
          <div className="ledger-card p-5">
            <h3 className="font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-3">Otras entrevistas</h3>
            <div className="space-y-1.5">
              {otherTechs.map((t: InterviewTech) => (
                <Link
                  key={t.slug}
                  href={`/entrevistas/${t.slug}`}
                  className="flex items-center justify-between text-[14px] text-[var(--text-primary)] hover:text-[var(--accent-primary)] hover:underline font-medium py-1.5 min-h-[44px]"
                >
                  <span>{t.name}</span>
                  <span className="text-[var(--text-muted)]">→</span>
                </Link>
              ))}
              <Link href="/entrevistas" className="link-arrow text-[13px] block pt-2 font-medium">
                Ver todas las entrevistas →
              </Link>
            </div>
          </div>

          {/* Sticky ad */}
          <div className="sticky top-24">
            <AdBanner variant="sidebar" enableRefresh={true} />
          </div>

        </div>
      </div>
      <StickyDesktopAd />
    </main>
  );
}
