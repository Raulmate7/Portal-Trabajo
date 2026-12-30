import Link from 'next/link';
import { Metadata } from 'next';
import Breadcrumbs from '@/components/Breadcrumbs';
import { BASE_URL } from '@/lib/constants';
import { MIN_JOBS_FOR_INDEX_COMPANY, MIN_JOBS_FOR_INDEX_ROLE, MIN_SALARIES_FOR_INDEX } from '@/lib/seoThresholds';

export const metadata: Metadata = {
  title: 'Metodología de Datos, Salarios y Transparencia',
  description:
    'Cómo recopilamos, verificamos, deduplicamos y calculamos las estadísticas salariales IT en España, separación geográfica, tipos de cambio y canal de retirada DSA.',
  alternates: {
    canonical: `${BASE_URL}/metodologia`,
  },
  openGraph: {
    title: 'Metodología de Datos — Portal Trabajo IT',
    description:
      'Explicación transparente del pipeline de datos, umbrales estadísticos y fuentes de Portal Trabajo IT.',
    url: `${BASE_URL}/metodologia`,
  },
};

export default function MetodologiaPage() {
  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] pb-16">
      <header className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] pt-[calc(var(--nav)+24px)] pb-8">
        <div className="wrap space-y-4">
          <Breadcrumbs
            items={[
              { label: 'Inicio', href: '/' },
              { label: 'Metodología de datos' },
            ]}
          />
          <div className="max-w-3xl space-y-2">
            <span className="font-mono text-[13px] font-medium text-[var(--accent-primary)] block">
              E-E-A-T · AUDITORÍA DE DATOS
            </span>
            <h1 className="text-[length:var(--t-h2)] font-medium leading-[1.08] tracking-[var(--display-tracking)] text-[var(--text-primary)] m-0">
              Metodología de datos y estadísticas salariales
            </h1>
            <p className="text-[16px] text-[var(--text-secondary)] leading-relaxed m-0">
              Documentación pública sobre cómo Portal Trabajo IT recopila ofertas, depura salarios, separa mercados geográficos y gestiona solicitudes de retirada (DSA).
            </p>
          </div>
        </div>
      </header>

      <div className="wrap py-8 max-w-4xl space-y-6">
        <section className="ledger-card p-6 md:p-8 space-y-3 text-[15px] text-[var(--text-secondary)] leading-relaxed">
          <h2 className="text-[20px] font-medium text-[var(--text-primary)] m-0">1. Fuentes, atribución y deduplicación</h2>
          <p className="m-0">
            Agregamos ofertas tecnológicas publicadas en bolsas y feeds públicos compatibles con sus términos de uso, además de vacantes publicadas directamente por empresas en{' '}
            <Link href="/publicar-oferta" className="text-[var(--accent-primary)] hover:underline">
              /publicar-oferta
            </Link>
            . Cuando una misma vacante aparece en varias fuentes, la fusionamos en una única ficha canónica comparando empresa normalizada y similitud de título, manteniendo las referencias de origen.
          </p>
        </section>

        <section className="ledger-card p-6 md:p-8 space-y-3 text-[15px] text-[var(--text-secondary)] leading-relaxed">
          <h2 className="text-[20px] font-medium text-[var(--text-primary)] m-0">2. Separación estricta en tres segmentos geográficos</h2>
          <p className="m-0">
            Para evitar que salarios en dólares de ofertas remotas internacionales distorsionen el mercado español, clasificamos cada oferta en:
          </p>
          <ul className="list-disc pl-5 space-y-1.5 m-0">
            <li><strong className="text-[var(--text-primary)]">España (Presencial / Híbrido):</strong> vacantes con ubicación o sede en España.</li>
            <li><strong className="text-[var(--text-primary)]">Remoto España / UE:</strong> teletrabajo explícitamente elegible desde España o la Unión Europea.</li>
            <li><strong className="text-[var(--text-primary)]">Remoto Global:</strong> ofertas mundiales o internacionales (separadas de las medias y medianas de España).</li>
          </ul>
        </section>

        <section className="ledger-card p-6 md:p-8 space-y-3 text-[15px] text-[var(--text-secondary)] leading-relaxed">
          <h2 className="text-[20px] font-medium text-[var(--text-primary)] m-0">3. Normalización salarial y umbrales mínimos</h2>
          <ul className="list-disc pl-5 space-y-1.5 m-0">
            <li>Conservamos el importe y la divisa originales junto con el equivalente estimado en EUR (fecha de tipo de cambio registrada en el pipeline).</li>
            <li>Convertimos importes mensuales (distinguiendo 12 vs 14 pagas cuando se indica), diarios, semanales y por hora a bruto anual.</li>
            <li>Excluimos prácticas/becas y valores atípicos fuera del rango <code className="font-mono text-[13px]">[15.000 €, 180.000 €]</code> de los agregados nacionales de España.</li>
            <li>No publicamos medianas, percentiles ni rankings cuando la muestra no alcanza al menos <strong className="text-[var(--text-primary)]">n={MIN_SALARIES_FOR_INDEX}</strong> ofertas válidas. Nunca inventamos cifras ni rellenamos huecos con valores fijos.</li>
            <li>Solo permitimos indexación en Google de roles/empresas con al menos <strong className="text-[var(--text-primary)]">{MIN_JOBS_FOR_INDEX_ROLE} ofertas activas</strong> ({MIN_JOBS_FOR_INDEX_COMPANY} en fichas de empresa sin reseñas).</li>
          </ul>
        </section>

        <section className="ledger-card p-6 md:p-8 space-y-3 text-[15px] text-[var(--text-secondary)] leading-relaxed">
          <h2 className="text-[20px] font-medium text-[var(--text-primary)] m-0">4. Indicadores editoriales RDL 39/2026</h2>
          <p className="m-0">
            El{' '}
            <Link href="/observatorio-transparencia-salarial" className="text-[var(--accent-primary)] hover:underline">
              Observatorio de Transparencia Salarial
            </Link>{' '}
            detecta automáticamente si una oferta española publica retribución inicial y menciona convenio colectivo. Estos indicadores son{' '}
            <em>estimaciones automatizadas informativas</em> y no constituyen asesoramiento legal.
          </p>
        </section>

        <section className="ledger-card p-6 md:p-8 space-y-3 text-[15px] text-[var(--text-secondary)] leading-relaxed">
          <h2 className="text-[20px] font-medium text-[var(--text-primary)] m-0">5. Responsable y canal de retirada (DSA)</h2>
          <p className="m-0">
            Portal Trabajo IT es un proyecto independiente mantenido por{' '}
            <Link href="/sobre-nosotros#raul-m" className="text-[var(--accent-primary)] hover:underline">
              Raúl M.
            </Link>
            . Si representas a una empresa o titular de derechos y deseas solicitar la rectificación o retirada de una oferta (Art. 16 DSA), utiliza el{' '}
            <Link href="/contacto?motivo=retirada-dsa" rel="nofollow" className="text-[var(--accent-primary)] hover:underline">
              canal de retirada DSA
            </Link>
            .
          </p>
          <div className="flex flex-wrap gap-3 pt-2">
            <Link href="/calculadora-sueldo-neto" className="btn-secondary inline-flex items-center min-h-[44px] px-4 text-[14px]">
              Calculadora bruto a neto →
            </Link>
            <Link href="/comparador-nomina-freelance" className="btn-secondary inline-flex items-center min-h-[44px] px-4 text-[14px]">
              Comparador nómina vs freelance →
            </Link>
          </div>
        </section>
      </div>
    </main>
  );
}
