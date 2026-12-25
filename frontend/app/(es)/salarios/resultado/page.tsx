import { Metadata } from 'next';
import Link from 'next/link';
import Breadcrumbs from '@/components/Breadcrumbs';
import SalaryPercentileBar from '@/components/SalaryPercentileBar';
import { BASE_URL } from '@/lib/constants';
import { calculateSalaryStats, TECH_DETAILS } from '@/lib/salarios';
import { calculateSpanishNetSalary } from '@/lib/spanishTax';

export const revalidate = 600; // Cache de 10 min

interface Props {
  searchParams: Promise<{ tech?: string; location?: string; experience?: string }>;
}

const EXP_LABELS: Record<string, string> = {
  'junior': 'Junior (0-2 años)',
  'mid': 'Mid (2-5 años)',
  'senior': 'Senior (5+ años)',
};

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const resolvedParams = await searchParams;
  const tech = resolvedParams.tech || '';
  const location = resolvedParams.location || '';
  const experience = resolvedParams.experience || '';

  const techKey = tech.toLowerCase();
  const techNice = TECH_DETAILS[techKey]?.label || tech || 'IT';
  const locNice = location ? (location.charAt(0).toUpperCase() + location.slice(1)) : 'España';
  const expNice = EXP_LABELS[experience.toLowerCase()] || '';

  const stats = await calculateSalaryStats(tech, location, experience);
  const salaryText = stats && stats.average ? `${stats.average.toLocaleString('es-ES')}€` : 'Estimado';

  const rolePhrase = [techNice, expNice].filter(Boolean).join(' ');
  const title = `Sueldo de ${rolePhrase} en ${locNice} [${salaryText}]`;
  const description = `Consulta los detalles salariales para perfiles de ${rolePhrase} en ${locNice}. Sueldos medios brutos anuales actualizados en 2026.`;
  const ogQs = new URLSearchParams();
  if (tech) ogQs.set('tech', tech);
  if (location) ogQs.set('location', location);
  if (experience) ogQs.set('experience', experience);
  const ogImageUrl = `${BASE_URL}/api/og/salarios?${ogQs.toString()}`;

  return {
    title,
    description,
    robots: {
      index: false,
      follow: true,
    },
    alternates: {
      canonical: `${BASE_URL}/salarios`,
    },
    openGraph: {
      title,
      description,
      url: `${BASE_URL}/salarios`,
      images: [{ url: ogImageUrl, width: 1200, height: 630, alt: title }],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [ogImageUrl],
    }
  };
}

function formatEur(val: number | null): string {
  if (val === null) return 'N/D';
  return `${val.toLocaleString('es-ES')}€`;
}

export default async function SalaryResultPage({ searchParams }: Props) {
  const resolvedParams = await searchParams;
  const tech = resolvedParams.tech || '';
  const location = resolvedParams.location || '';
  const experience = resolvedParams.experience || '';

  const techKey = tech.toLowerCase();
  const techNice = TECH_DETAILS[techKey]?.label || tech || 'IT';
  const locNice = location ? (location.charAt(0).toUpperCase() + location.slice(1)) : 'España';
  const expNice = EXP_LABELS[experience.toLowerCase()] || 'Cualquier experiencia';

  const stats = await calculateSalaryStats(tech, location, experience);

  // R3-M05-009: Sin cifras sintéticas silenciosas cuando la muestra real es < 3
  const hasRealSample = Boolean(stats && stats.count >= 3 && stats.average !== null);
  const avg = hasRealSample && stats ? stats.average : null;
  const med = hasRealSample && stats ? stats.median : null;
  const minVal = hasRealSample && stats ? stats.min : null;
  const maxVal = hasRealSample && stats ? stats.max : null;
  const p25Val = hasRealSample && stats ? stats.p25 : null;
  const p75Val = hasRealSample && stats ? stats.p75 : null;
  const totalCount = stats ? stats.count : 0;
  const netMonthlyEst =
    med !== null
      ? calculateSpanishNetSalary({ grossAnnual: med, region: 'general', payments: 12 }).netMonthly
      : null;

  const breadcrumbItems = [
    { label: 'Inicio', href: '/' },
    { label: 'Calculadora de Salarios', href: '/salarios' },
    { label: 'Resultado' }
  ];

  // R3-M05-018: Consolidar comparticiones y backlinks en la URL canónica indexable /salarios
  const shareQs = new URLSearchParams();
  if (tech) shareQs.set('tech', tech);
  if (location) shareQs.set('location', location);
  if (experience) shareQs.set('experience', experience);
  const shareUrl = `${BASE_URL}/salarios${shareQs.toString() ? `?${shareQs.toString()}` : ''}`;
  const shareText = avg !== null
    ? `El sueldo medio estimado para un programador ${techNice} (${expNice}) en ${locNice} es de ${formatEur(avg)} brutos anuales según Portal Trabajo IT. ¡Calcula el tuyo aquí!`
    : `Consulta los salarios actualizados de ${techNice} (${expNice}) en ${locNice} en Portal Trabajo IT.`;
  const twitterShareUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(shareUrl)}`;
  const whatsappShareUrl = `https://wa.me/?text=${encodeURIComponent(`${shareText} ${shareUrl}`)}`;
  const linkedinShareUrl = `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(shareUrl)}`;

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] pt-[calc(var(--nav)+24px)] pb-16">
      <div className="wrap max-w-3xl space-y-6">
        <Breadcrumbs items={breadcrumbItems} />

        <div className="ledger-card overflow-hidden">
          <div className="p-6 md:p-8 border-b border-[var(--border-subtle)] space-y-2">
            <span className="font-mono text-[13px] font-medium text-[var(--accent-primary)] block">
              RESULTADO DEL CÁLCULO SALARIAL
            </span>
            <h1 className="text-[28px] md:text-[34px] font-medium tracking-[-0.025em] text-[var(--text-primary)] m-0">
              Sueldo estimado para {techNice}
            </h1>
            <p className="text-[14px] text-[var(--text-secondary)] m-0">
              Experiencia: <strong className="font-medium text-[var(--text-primary)]">{expNice}</strong> · Ubicación:{' '}
              <strong className="font-medium text-[var(--text-primary)]">{locNice}</strong>
            </p>
          </div>

          <div className="p-6 md:p-8 space-y-8" data-assumed={hasRealSample ? 'false' : 'true'}>
            <div className="bg-[var(--bg-canvas)] rounded-[var(--r-lg)] p-6 border border-[var(--border-subtle)] flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div>
                <h2 className="font-mono text-[13px] font-medium text-[var(--text-muted)] mb-1 m-0">
                  Promedio anual real
                </h2>
                <p className="font-mono tabular-nums text-[length:var(--t-stat)] font-medium text-[var(--text-primary)] leading-none m-0">
                  {avg !== null ? formatEur(avg) : 'En análisis'}
                </p>
                {netMonthlyEst !== null && (
                  <p className="font-mono tabular-nums text-[13px] text-[var(--status-emerald)] mt-2 mb-0">
                    Neto mensual orientativo (12 pagas): ~{netMonthlyEst.toLocaleString('es-ES')} €/mes
                  </p>
                )}
              </div>
              <span className="font-mono text-[13px] text-[var(--text-secondary)]">
                {hasRealSample
                  ? `Muestra: ${totalCount} ofertas`
                  : `Muestra insuficiente (${totalCount} ofertas; mínimo 3 requeridas)`}
              </span>
            </div>

            {hasRealSample && p25Val !== null && med !== null && p75Val !== null ? (
              <SalaryPercentileBar
                p25={p25Val}
                p50={med}
                p75={p75Val}
                min={minVal ?? undefined}
                max={maxVal ?? undefined}
              />
            ) : (
              <p className="text-[14px] text-[var(--text-secondary)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded-[var(--r-md)] p-4 m-0">
                No mostramos percentiles ni medias estimadas hasta reunir al menos 3 ofertas activas con salario declarado para este filtro. Prueba ampliando la ciudad o el nivel de experiencia en la calculadora.
              </p>
            )}

            <div className="grid grid-cols-2 gap-3">
              {[
                { label: 'Junior (P25)', val: p25Val, desc: 'Sueldo de entrada típico' },
                { label: 'Mediana (P50)', val: med, desc: 'Sueldo típico de mercado' },
                { label: 'Senior (P75)', val: p75Val, desc: 'Perfiles experimentados' },
                { label: 'Máximo', val: maxVal, desc: 'Límite superior detectado' },
              ].map((item) => (
                <div key={item.label} className="p-4 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
                  <p className="font-mono text-[13px] text-[var(--text-muted)] m-0">{item.label}</p>
                  <p className="font-mono tabular-nums text-[20px] font-medium text-[var(--text-primary)] mt-1 mb-0.5">{formatEur(item.val)}</p>
                  <p className="text-[13px] text-[var(--text-secondary)] m-0">{item.desc}</p>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap gap-2.5 pt-4 border-t border-[var(--border-subtle)]">
              <a
                href={whatsappShareUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-primary flex-1 min-w-[130px] text-[14px]"
              >
                WhatsApp
              </a>
              <a
                href={linkedinShareUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-secondary flex-1 min-w-[130px] text-[14px]"
              >
                LinkedIn
              </a>
              <a
                href={twitterShareUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-secondary flex-1 min-w-[130px] text-[14px]"
              >
                Compartir en X
              </a>
              <Link href="/salarios" className="btn-secondary flex-1 min-w-[150px] text-[14px]">
                Realizar nuevo cálculo
              </Link>
            </div>
          </div>
        </div>

        <div className="relative ledger-card border-[var(--border-featured)] p-6 pl-7 overflow-hidden flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <span aria-hidden="true" className="absolute inset-y-0 left-0 w-[3px] bg-[var(--status-amber)]" />
          <div>
            <span className="font-mono text-[13px] text-[var(--status-amber)] block mb-1">Patrocinado · Formación</span>
            <h4 className="font-medium text-[var(--text-primary)] text-[16px] m-0">¿Quieres aumentar tu sueldo de {techNice}?</h4>
            <p className="text-[var(--text-secondary)] text-[14px] mt-1 mb-0">
              Mejora tus habilidades con cursos certificados en programación y DevOps.
            </p>
          </div>
          <a
            href={`https://trk.udemy.com/9VMAEj?ulp=${encodeURIComponent(`https://www.udemy.com/courses/search/?q=${techNice}`)}`}
            target="_blank"
            rel="noopener noreferrer sponsored"
            className="btn-secondary shrink-0 text-[14px]"
          >
            Ver cursos →
          </a>
        </div>
      </div>
    </main>
  );
}
