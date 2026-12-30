import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { CERTIFICATIONS, getCertificationGuide } from '@/lib/certificaciones';
import AdBanner from '@/components/AdBanner';
import SubscribeForm from '@/components/SubscribeForm';
import Breadcrumbs from '@/components/Breadcrumbs';
import CertRoiCalculator from '@/components/CertRoiCalculator';
import StickyDesktopAd from '@/components/StickyDesktopAd';
import pool from '@/lib/db';
import { BASE_URL, safeJsonLdString } from '@/lib/constants';
import { getJobSlug } from '@/lib/slug';
import { computeSalaryStatsSummary } from '@/lib/salary';

export const revalidate = 86400; // 24h

type Props = {
  params: Promise<{ slug: string }>;
};

async function getRelatedCertData(keywords: string[]) {
  const cleanKeywords = keywords.map((k) => k.trim().toLowerCase()).filter(Boolean);
  if (cleanKeywords.length === 0) {
    return { activeCount: 0, medianSalary: null as number | null, jobs: [] as any[] };
  }
  const client = await pool.connect();
  try {
    const modFilter = `(moderation_status IS NULL OR moderation_status NOT IN ('pending_ai','flagged_ai','manual_rejected'))`;
    const kwClauses = cleanKeywords
      .map((_, i) => `(title ILIKE $${i + 1} OR description_snippet ILIKE $${i + 1})`)
      .join(' OR ');
    const kwParams = cleanKeywords.map((k) => `%${k}%`);

    const [countRes, jobsRes, salRes] = await Promise.all([
      client.query(
        `SELECT COUNT(*) AS total FROM jobs WHERE is_active = TRUE AND ${modFilter} AND (${kwClauses})`,
        kwParams
      ),
      client.query(
        `SELECT id, title, title_es, company, location, salary
         FROM jobs
         WHERE is_active = TRUE
           AND ${modFilter}
           AND (${kwClauses})
         ORDER BY created_at DESC
         LIMIT 5`,
        kwParams
      ),
      client.query(
        `SELECT salary, salary_min, salary_max, salary_currency
         FROM jobs
         WHERE is_active = TRUE
           AND ${modFilter}
           AND (${kwClauses})
           AND ((salary_min IS NOT NULL AND salary_min > 0) OR (salary IS NOT NULL AND salary != 'Consultar' AND salary != ''))
         LIMIT 200`,
        kwParams
      ),
    ]);

    const summary = computeSalaryStatsSummary(salRes.rows, { minEur: 15000, maxEur: 180000 });
    return {
      activeCount: Number(countRes.rows?.[0]?.total || 0),
      medianSalary: summary.count >= 3 ? summary.median : null,
      jobs: jobsRes.rows,
    };
  } catch (error) {
    console.error("Error fetching jobs for certification:", error);
    return { activeCount: 0, medianSalary: null as number | null, jobs: [] as any[] };
  } finally {
    client.release();
  }
}

export async function generateStaticParams() {
  return Object.keys(CERTIFICATIONS).map((slug) => ({
    slug,
  }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const cert = getCertificationGuide(slug);

  if (!cert) {
    return { title: 'Certificación no encontrada' };
  }

  return {
    title: `${cert.title} [2026] | Temario, Precio y Sueldo`,
    description: cert.description,
    robots: {
      index: false,
      follow: true,
    },
    alternates: {
      canonical: `${BASE_URL}/certificaciones/${slug}`,
    },
    openGraph: {
      title: `${cert.title} [Examen 2026]`,
      description: cert.description,
      url: `${BASE_URL}/certificaciones/${slug}`,
    }
  };
}

export default async function CertificationDetailPage({ params }: Props) {
  const { slug } = await params;
  const cert = getCertificationGuide(slug);

  if (!cert) {
    notFound();
  }

  const matchKeywords = cert.jobMatchKeywords?.length ? cert.jobMatchKeywords : [cert.techKey];
  const certData = await getRelatedCertData(matchKeywords);
  const relatedJobs = certData.jobs;

  const courseJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Course',
    name: cert.title,
    description: cert.description,
    provider: {
      '@type': 'Organization',
      name: cert.provider,
      sameAs: BASE_URL
    }
  };

  const faqJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: cert.faq.map(item => ({
      '@type': 'Question',
      name: item.question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: item.answer
      }
    }))
  };

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] pb-16">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLdString(courseJsonLd) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLdString(faqJsonLd) }} />

      {/* Header */}
      <header className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] pt-[calc(var(--nav)+24px)] pb-8">
        <div className="wrap space-y-4">
          <Breadcrumbs items={[
            { label: 'Inicio', href: '/' },
            { label: 'Certificaciones IT', href: '/certificaciones' },
            { label: cert.title }
          ]} />
          <div>
            <span className="inline-flex items-center bg-[var(--status-emerald-tint)] border border-[var(--border-featured)] text-[var(--status-emerald)] font-mono text-[13px] font-medium px-3 py-1 rounded-[var(--r-sm)] mb-4 uppercase tracking-wider">
              {cert.provider} · {cert.category}
            </span>
            <h1 className="text-3xl md:text-4xl font-medium text-[var(--text-primary)] mb-3 tracking-tight leading-tight">
              {cert.title}
            </h1>
            <p className="text-[var(--text-secondary)] text-[16px] leading-relaxed max-w-2xl">
              {cert.description}
            </p>
          </div>
        </div>
      </header>

      <div className="wrap py-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">

        {/* Main Column */}
        <div className="lg:col-span-8 space-y-6">
          <AdBanner variant="inline" />

          {/* Ficha técnica del examen */}
          <div className="ledger-card p-6 space-y-4">
            <h2 className="text-lg font-medium text-[var(--text-primary)]">
              Detalle Oficial del Examen
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4 text-[13px]">
              <div className="p-3.5 bg-[var(--bg-canvas)] rounded-[var(--r-md)] border border-[var(--border-subtle)]">
                <span className="font-mono text-[var(--text-muted)] font-medium block mb-0.5">Precio Examen</span>
                <strong className="text-[15px] font-mono tabular-nums font-medium text-[var(--text-primary)]">{cert.examDetails.price}</strong>
              </div>
              <div className="p-3.5 bg-[var(--bg-canvas)] rounded-[var(--r-md)] border border-[var(--border-subtle)]">
                <span className="font-mono text-[var(--text-muted)] font-medium block mb-0.5">Duración</span>
                <strong className="text-[15px] font-mono tabular-nums font-medium text-[var(--text-primary)]">{cert.examDetails.duration}</strong>
              </div>
              <div className="p-3.5 bg-[var(--bg-canvas)] rounded-[var(--r-md)] border border-[var(--border-subtle)]">
                <span className="font-mono text-[var(--text-muted)] font-medium block mb-0.5">Nota Aprobado</span>
                <strong className="text-[15px] font-mono tabular-nums font-medium text-[var(--text-primary)]">{cert.examDetails.passingScore}</strong>
              </div>
              <div className="p-3.5 bg-[var(--bg-canvas)] rounded-[var(--r-md)] border border-[var(--border-subtle)]">
                <span className="font-mono text-[var(--text-muted)] font-medium block mb-0.5">Validez</span>
                <strong className="text-[15px] font-mono font-medium text-[var(--text-primary)]">{cert.examDetails.validity}</strong>
              </div>
              <div className="p-3.5 bg-[var(--status-emerald-tint)] rounded-[var(--r-md)] border border-[var(--border-featured)] col-span-1 sm:col-span-2">
                <span className="font-mono text-[var(--status-emerald)] font-medium block mb-0.5">Sueldo Estimado con Certificación</span>
                <strong className="text-[15px] font-mono tabular-nums font-medium text-[var(--status-emerald)]">
                  {cert.salaryImpact.averageSalaryWithCert} ({cert.salaryImpact.salaryBoostPercentage})
                </strong>
                <span className="block text-[12px] text-[var(--text-secondary)] mt-1">
                  Demanda activa en portal: <strong className="font-mono tabular-nums">{certData.activeCount}</strong> vacantes
                  {certData.medianSalary ? ` · Mediana real observada: ${certData.medianSalary.toLocaleString('es-ES')}€` : ''}
                </span>
              </div>
            </div>
          </div>

          <CertRoiCalculator
            certTitle={cert.title}
            defaultExamCostEur={cert.examCostEur ?? 180}
          />

          {/* Temario del Examen */}
          <div className="ledger-card p-6 md:p-8 space-y-5 bg-[var(--bg-surface)]">
            <h2 className="text-xl font-medium text-[var(--text-primary)]">
              Temario y Peso por Dominios
            </h2>
            <div className="space-y-3">
              {cert.syllabus.map((domain, idx) => (
                <div key={idx} className="p-4 bg-[var(--bg-canvas)] rounded-[var(--r-md)] border border-[var(--border-subtle)] space-y-1">
                  <div className="flex justify-between items-center gap-2 text-[14px] font-medium text-[var(--text-primary)]">
                    <span>{domain.domain}</span>
                    <span className="font-mono text-[13px] bg-[var(--accent-tint)] text-[var(--accent-primary)] px-2.5 py-0.5 rounded-[var(--r-sm)] shrink-0 tabular-nums">{domain.weight}</span>
                  </div>
                  <p className="text-[13px] text-[var(--text-secondary)] leading-relaxed">{domain.description}</p>
                </div>
              ))}
            </div>
          </div>

          {/* FAQs */}
          {cert.faq.length > 0 && (
            <div className="ledger-card p-6 space-y-4">
              <h2 className="text-lg font-medium text-[var(--text-primary)]">
                Preguntas Frecuentes del Examen
              </h2>
              <div className="space-y-4 divide-y divide-[var(--border-subtle)]">
                {cert.faq.map((item, idx) => (
                  <div key={idx} className={idx > 0 ? "pt-3" : ""}>
                    <h3 className="text-[15px] font-medium text-[var(--text-primary)] mb-1">{item.question}</h3>
                    <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed">{item.answer}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Cursos afiliados de Udemy (Native Technical Ledger Card) */}
          <div className="relative ledger-card p-6 overflow-hidden">
            <span aria-hidden="true" className="absolute inset-y-0 left-0 w-0.5 bg-[var(--status-amber)]" />
            <span className="inline-block font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--status-amber)] bg-[var(--status-amber-tint)] px-2.5 py-0.5 rounded-[var(--r-sm)] mb-2">
              [CERTIFICACIÓN] · Patrocinado · Udemy
            </span>
            <h3 className="text-lg font-medium text-[var(--text-primary)] mb-1.5">Curso de Preparación en Udemy</h3>
            <p className="text-[var(--text-secondary)] text-[14px] leading-relaxed mb-4">
              Prepara este examen de certificación oficial con cursos prácticos y simulacros de test en Udemy.
            </p>
            <a
              href={`https://trk.udemy.com/9VMAEj?ulp=https%3A%2F%2Fwww.udemy.com%2Fcourses%2Fsearch%2F%3Fq%3D${encodeURIComponent(cert.udemySearchQuery)}`}
              target="_blank"
              rel="noopener noreferrer sponsored"
              className="btn-secondary min-h-[44px] inline-flex items-center px-5 text-[14px] font-medium"
            >
              Ver Cursos de Preparación en Udemy &rarr;
            </a>
          </div>

          <AdBanner variant="multiplex" />
        </div>

        {/* Sidebar */}
        <aside className="lg:col-span-4 space-y-6">
          <SubscribeForm location={cert.title} />

          {/* Jobs related */}
          {relatedJobs.length > 0 && (
            <div className="ledger-card p-5 space-y-3">
              <h3 className="text-[14px] font-medium text-[var(--text-primary)]">
                Ofertas que Valoran esta Certificación ({certData.activeCount})
              </h3>
              <div className="space-y-2.5">
                {relatedJobs.map((j: any) => (
                  <div key={j.id} className="text-[13px] p-3.5 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
                    <Link href={`/job/${getJobSlug(j)}`} className="font-medium text-[var(--text-primary)] hover:text-[var(--accent-primary)] hover:underline block leading-snug">
                      {j.title_es || j.title}
                    </Link>
                    <span className="text-[var(--text-secondary)] mt-1 block">{j.company} · {j.location}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="sticky top-24">
            <AdBanner variant="sidebar" />
          </div>
        </aside>

      </div>
      <StickyDesktopAd />
    </main>
  );
}
