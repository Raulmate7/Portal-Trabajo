import { Metadata } from 'next';
import Link from 'next/link';
import AdBanner from '@/components/AdBanner';
import SubscribeForm from '@/components/SubscribeForm';
import Breadcrumbs from '@/components/Breadcrumbs';
import { BASE_URL , safeJsonLdString } from '@/lib/constants';
import { slugify } from '@/lib/slug';
import { getJobStatsByCcaa } from '@/lib/ccaaStats';
import { pickCcaaColorClass } from '@/lib/ccaaPure';
import { MIN_SALARIES_FOR_INDEX } from '@/lib/seoThresholds';
import SpainEmploymentMap from '@/components/SpainEmploymentMap';

export const revalidate = 86400; // Cache de 24h (ISR)

export const metadata: Metadata = {
  title: 'Mapa del Empleo IT en España 2026 | Estadísticas y Salarios',
  description: 'Descubre en qué comunidades autónomas y ciudades hay más ofertas de empleo tecnológico en España. Consulta salarios medios y vacantes activas.',
  alternates: {
    canonical: `${BASE_URL}/mapa-empleo`,
  }
};

export default async function MapaEmpleoPage() {
  const isEnglish = false;
  const stats = await getJobStatsByCcaa().catch(() => []);
  const totalActiveJobs = stats.reduce((sum, s) => sum + s.count, 0);

  const datasetJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Dataset',
    'name': 'Distribución Geográfica del Empleo IT en España 2026',
    'description': 'Datos agregados sobre vacantes activas e ingresos promedio de programadores y técnicos por comunidad autónoma en España.',
    'url': `${BASE_URL}/mapa-empleo`,
    'license': 'https://creativecommons.org/licenses/by/4.0/',
    'isAccessibleForFree': true,
    'creator': {
      '@type': 'Organization',
      'name': 'Portal Trabajo IT'
    },
    'distribution': [
      {
        '@type': 'DataDownload',
        'encodingFormat': 'application/json',
        'contentUrl': `${BASE_URL}/api/stats/ccaa`
      }
    ]
  };

  const faqJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    'mainEntity': [
      {
        '@type': 'Question',
        'name': '¿Dónde hay más ofertas de empleo tecnológico en España?',
        'acceptedAnswer': {
          '@type': 'Answer',
          'text': 'La Comunidad de Madrid y Cataluña (principalmente Barcelona) concentran más del 60% de las ofertas de empleo IT en España, seguidas de la modalidad de teletrabajo (100% remoto) y la Comunidad Valenciana.'
        }
      },
      {
        '@type': 'Question',
        'name': '¿Cuál es el salario medio de un programador en Madrid comparado con remoto?',
        'acceptedAnswer': {
          '@type': 'Answer',
          'text': 'Las ofertas en modalidad 100% remota y en Madrid registran los salarios promedio más altos del país, superando habitualmente la mediana nacional debido a la competencia por perfiles experimentados.'
        }
      }
    ]
  };

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] pb-16">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(datasetJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(faqJsonLd) }}
      />

      {/* Cabecera Operativa */}
      <header className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] pt-[calc(var(--nav)+24px)] pb-8">
        <div className="wrap space-y-4">
          <Breadcrumbs items={[
            { label: 'Inicio', href: '/' },
            { label: 'Recursos', href: '/recursos' },
            { label: 'Mapa de empleo IT' }
          ]} />
          <div className="max-w-3xl space-y-2">
            <span className="font-mono text-[13px] font-medium text-[var(--accent-primary)] block">
              GEOGRAFÍA DEL MERCADO TECH · ESPAÑA 2026
            </span>
            <h1 className="text-[length:var(--t-h2)] font-medium leading-[1.08] tracking-[var(--display-tracking)] text-[var(--text-primary)] m-0">
              Mapa de empleo IT y salarios en España
            </h1>
            <p className="text-[16px] text-[var(--text-secondary)] leading-relaxed m-0">
              Distribución de vacantes activas y medianas salariales por comunidad autónoma, separando <strong className="font-medium text-[var(--text-primary)]">Remoto (España / UE)</strong> de <strong className="font-medium text-[var(--text-primary)]">Remoto Global</strong>. Solo se muestran cifras salariales con muestra <span className="font-mono">n≥{MIN_SALARIES_FOR_INDEX}</span>.{' '}
              <Link href="/metodologia" className="text-[var(--accent-primary)] hover:underline font-medium">Ver metodología</Link>.
            </p>
          </div>
        </div>
      </header>

      <div className="wrap py-8 space-y-8">
        <AdBanner variant="inline" />

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Mapa Visual Interactivo + Cuadrícula + Tabla CCAA */}
          <div className="lg:col-span-8 space-y-6">
            <SpainEmploymentMap initialStats={stats} />
            <div className="ledger-card p-6 md:p-8 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-[20px] font-medium tracking-[-0.02em] text-[var(--text-primary)] m-0">
                  Distribución de oportunidades activas
                </h2>
                <span className="font-mono tabular-nums text-[13px] text-[var(--text-muted)]">
                  Total: {totalActiveJobs.toLocaleString('es-ES')} vacantes
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5">
                {(() => {
                  const maxCount = Math.max(1, ...stats.map((item) => item.count));
                  return stats.slice(0, 9).map((s) => (
                  <div
                    key={s.name}
                    className={`p-4 rounded-[var(--r-md)] border flex flex-col justify-between gap-2 ${pickCcaaColorClass(s.count, maxCount)}`}
                  >
                    <div className="flex justify-between items-center gap-2">
                      <span className="text-[13px] font-medium truncate">{s.name}</span>
                      <span className="font-mono text-[13px] opacity-80 shrink-0">{s.code}</span>
                    </div>
                    <div>
                      <span className="font-mono tabular-nums text-[24px] font-medium block leading-none">{s.count}</span>
                      <span className="text-[13px] opacity-80">{s.count === 1 ? 'Oferta' : 'Ofertas activas'}</span>
                    </div>
                    {s.medianSalary && s.salarySampleCount >= MIN_SALARIES_FOR_INDEX ? (
                      <span className="font-mono tabular-nums text-[13px] font-medium pt-1.5 border-t border-current/15 block">
                        {s.medianSalary.toLocaleString('es-ES')}€ {isEnglish ? 'med' : 'P50'} (n={s.salarySampleCount})
                      </span>
                    ) : (
                      <span className="font-mono text-[12px] opacity-75 pt-1.5 border-t border-current/15 block">
                        Datos insuf. (n={s.salarySampleCount ?? 0})
                      </span>
                    )}
                  </div>
                  ));
                })()}
              </div>

              <p className="text-[13px] text-[var(--text-muted)] m-0">
                Escala coroplética de densidad: Cobalt Blueprint (&gt;400 vacantes), Tintado (150–400), Superficie (50–149) y Piedra (&lt;50).
              </p>
            </div>

            {/* Tabla de Datos de CCAA */}
            <div className="ledger-card overflow-hidden">
              <div className="p-5 border-b border-[var(--border-subtle)]">
                <h3 className="text-[18px] font-medium text-[var(--text-primary)] m-0">Estadísticas completas por región</h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[14px] border-collapse">
                  <thead>
                    <tr className="bg-[var(--bg-subtle)] text-[var(--text-secondary)] font-mono text-[13px] border-b border-[var(--border-strong)]">
                      <th className="p-4 pl-6 font-medium">Comunidad Autónoma</th>
                      <th className="p-4 font-medium text-right">Vacantes activas</th>
                      <th className="p-4 font-medium text-right">Mediana P50</th>
                      <th className="p-4 font-medium text-right">Media</th>
                      <th className="p-4 font-medium text-right">Muestra (n=)</th>
                      <th className="p-4 pr-6 font-medium text-right">Explorar</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {stats.map((s) => {
                      const hasSal = s.salarySampleCount >= MIN_SALARIES_FOR_INDEX;
                      return (
                      <tr key={s.name} className="hover:bg-[var(--bg-canvas)] transition-colors">
                        <td className="p-4 font-medium text-[var(--text-primary)] pl-6">{s.name}</td>
                        <td className="p-4 font-mono tabular-nums text-right text-[var(--text-secondary)]">{s.count.toLocaleString('es-ES')}</td>
                        <td className="p-4 font-mono tabular-nums text-right font-medium text-[var(--status-emerald)]">
                          {hasSal && s.medianSalary ? `${s.medianSalary.toLocaleString('es-ES')}€` : <span className="text-[var(--text-muted)] font-normal">Datos insuf.</span>}
                        </td>
                        <td className="p-4 font-mono tabular-nums text-right text-[var(--text-secondary)]">
                          {hasSal && s.averageSalary ? `${s.averageSalary.toLocaleString('es-ES')}€` : '—'}
                        </td>
                        <td className="p-4 font-mono tabular-nums text-right text-[var(--text-muted)]">
                          n={s.salarySampleCount ?? 0}
                        </td>
                        <td className="p-4 pr-6 text-right">
                          <Link
                            href={
                              s.name === 'Remoto' || s.name === 'Remoto (España / UE)' || s.name === 'Remoto Global'
                                ? '/trabajo-remoto'
                                : s.name === 'Nacional / Multi-sede' || s.name === 'Otros'
                                  ? '/ofertas'
                                  : ['madrid', 'barcelona', 'valencia', 'malaga', 'sevilla', 'bilbao', 'zaragoza'].includes(slugify(s.name))
                                    ? `/trabajo-${slugify(s.name)}`
                                    : `/trabajos/informatica-tecnologia-en-${slugify(s.name)}`
                            }
                            className="link-arrow text-[14px] text-[var(--accent-primary)]"
                          >
                            Ver vacantes →
                          </Link>
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Sidebar */}
          <aside className="lg:col-span-4 space-y-5 lg:sticky lg:top-[88px]">
            <SubscribeForm location="España (Mapa de Empleo)" />

            <div className="ledger-card p-6 space-y-3">
              <h3 className="text-[17px] font-medium text-[var(--text-primary)] m-0">Datos clave detectados</h3>
              <ul className="text-[14px] text-[var(--text-secondary)] space-y-2.5 list-disc pl-4 m-0">
                <li>El <strong className="font-medium text-[var(--text-primary)]">teletrabajo</strong> (Remoto) es el segundo foco con más ofertas activas.</li>
                <li><strong className="font-medium text-[var(--text-primary)]">Madrid</strong> y <strong className="font-medium text-[var(--text-primary)]">Cataluña</strong> concentran la mayor variedad presencial.</li>
                <li>Andalucía (Málaga) y Comunidad Valenciana registran crecimientos sostenidos en datos y DevOps.</li>
              </ul>
            </div>

            <AdBanner variant="sidebar" />
          </aside>
        </div>
      </div>
    </main>
  );
}



