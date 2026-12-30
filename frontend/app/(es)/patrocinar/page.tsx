import { Metadata } from 'next';
import Link from 'next/link';
import pool from '@/lib/db';
import Breadcrumbs from '@/components/Breadcrumbs';
import { BASE_URL } from '@/lib/constants';
import { ACTIVE_MODERATED_JOB_SQL } from '@/lib/jobFiltersSql';

export const revalidate = 3600;

export const metadata: Metadata = {
  title: 'Patrocinar y Media Kit en Vivo — Portal Trabajo IT',
  description:
    'Llega a desarrolladores y perfiles IT en España mediante ofertas destacadas y patrocinios nativos en web, newsletter y Telegram. Métricas reales en vivo.',
  alternates: {
    canonical: `${BASE_URL}/patrocinar`,
  },
  openGraph: {
    title: 'Patrocinar — Portal Trabajo IT',
    description: 'Media kit dinámico generado con métricas reales de la base de datos.',
    url: `${BASE_URL}/patrocinar`,
  },
};

interface MediaKitMetrics {
  activeJobs: number | null;
  jobsLast7d: number | null;
  confirmedSubscribers: number | null;
  dbAvailable: boolean;
}

async function getLiveMediaKitMetrics(): Promise<MediaKitMetrics> {
  let client;
  try {
    client = await pool.connect();
    const [jobsRes, weekRes, subRes] = await Promise.all([
      client.query(`SELECT COUNT(*) AS cnt FROM jobs WHERE ${ACTIVE_MODERATED_JOB_SQL}`),
      client.query(
        `SELECT COUNT(*) AS cnt FROM jobs WHERE ${ACTIVE_MODERATED_JOB_SQL} AND created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY)`
      ),
      client.query(`SELECT COUNT(*) AS cnt FROM subscribers WHERE is_active = TRUE AND confirmed_at IS NOT NULL`),
    ]);
    return {
      activeJobs: Number(jobsRes.rows?.[0]?.cnt ?? 0),
      jobsLast7d: Number(weekRes.rows?.[0]?.cnt ?? 0),
      confirmedSubscribers: Number(subRes.rows?.[0]?.cnt ?? 0),
      dbAvailable: true,
    };
  } catch (error) {
    console.error('Error loading media kit metrics:', error);
    return { activeJobs: null, jobsLast7d: null, confirmedSubscribers: null, dbAvailable: false };
  } finally {
    client?.release();
  }
}

export default async function PatrocinarPage() {
  const metrics = await getLiveMediaKitMetrics();
  const fmt = (val: number | null) => (val !== null ? val.toLocaleString('es-ES') : 'No disponible');

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] pb-16">
      <header className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] pt-[calc(var(--nav)+24px)] pb-8">
        <div className="wrap space-y-4">
          <Breadcrumbs
            items={[
              { label: 'Inicio', href: '/' },
              { label: 'Patrocinar' },
            ]}
          />
          <div className="max-w-3xl space-y-2">
            <span className="font-mono text-[13px] font-medium text-[var(--accent-primary)] block">
              MEDIA KIT EN VIVO · SIN MÉTRICAS INVENTADAS
            </span>
            <h1 className="text-[length:var(--t-h2)] font-medium leading-[1.08] tracking-[var(--display-tracking)] text-[var(--text-primary)] m-0">
              Patrocina Portal Trabajo IT
            </h1>
            <p className="text-[16px] text-[var(--text-secondary)] leading-relaxed m-0">
              Conecta tu marca tecnológica o tus vacantes con perfiles de desarrollo en España mediante formatos nativos, sin popups ni scripts intrusivos.
            </p>
          </div>
          <div className="flex flex-wrap gap-3 pt-1">
            <Link href="/publicar-oferta" className="btn-primary inline-flex items-center min-h-[44px] px-5 text-[14px]">
              Publicar oferta destacada →
            </Link>
            <Link href="/contacto?motivo=patrocinio" rel="nofollow" className="btn-secondary inline-flex items-center min-h-[44px] px-5 text-[14px]">
              Solicitar disponibilidad
            </Link>
          </div>
        </div>
      </header>

      <div className="wrap py-8 max-w-5xl space-y-8">
        <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="ledger-card p-6 space-y-1">
            <span className="font-mono text-[12px] text-[var(--text-muted)] uppercase">Vacantes activas hoy</span>
            <p className="font-mono tabular-nums text-[30px] font-medium text-[var(--text-primary)] m-0">
              {fmt(metrics.activeJobs)}
            </p>
          </div>
          <div className="ledger-card p-6 space-y-1">
            <span className="font-mono text-[12px] text-[var(--text-muted)] uppercase">Publicadas últimos 7 días</span>
            <p className="font-mono tabular-nums text-[30px] font-medium text-[var(--status-emerald)] m-0">
              {fmt(metrics.jobsLast7d)}
            </p>
          </div>
          <div className="ledger-card p-6 space-y-1">
            <span className="font-mono text-[12px] text-[var(--text-muted)] uppercase">Suscriptores confirmados (DOI)</span>
            <p className="font-mono tabular-nums text-[30px] font-medium text-[var(--accent-primary)] m-0">
              {fmt(metrics.confirmedSubscribers)}
            </p>
          </div>
        </section>

        {!metrics.dbAvailable && (
          <p className="text-[13px] text-[var(--text-muted)] m-0">
            Nota: los contadores en vivo se mostrarán cuando la conexión con la base de datos esté disponible. No utilizamos estimaciones ni cifras ficticias.
          </p>
        )}

        <section className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="ledger-card p-6 space-y-3">
            <span className="font-mono text-[12px] text-[var(--accent-primary)] uppercase font-medium">Pilar 1 · B2B</span>
            <h2 className="text-[18px] font-medium text-[var(--text-primary)] m-0">Ofertas destacadas</h2>
            <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed m-0">
              Prioridad visual en listados con insignia clara &quot;Destacada&quot; o &quot;Patrocinada&quot;, enlaces <code className="font-mono text-[12px]">rel=&quot;sponsored&quot;</code>, 30 días de duración y recordatorio RDL 39/2026.
            </p>
            <Link href="/publicar-oferta" className="text-[14px] font-medium text-[var(--accent-primary)] hover:underline inline-block">
              Ver planes →
            </Link>
          </div>

          <div className="ledger-card p-6 space-y-3">
            <span className="font-mono text-[12px] text-[var(--accent-primary)] uppercase font-medium">Pilar 2 · Nativo</span>
            <h2 className="text-[18px] font-medium text-[var(--text-primary)] m-0">Patrocinio en web</h2>
            <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed m-0">
              Bloques nativos sin ad-blockers ni CLS en posiciones definidas (<code className="font-mono text-[12px]">listing_mid</code>, <code className="font-mono text-[12px]">job_sidebar</code>), con métricas internas de clics e impresiones.
            </p>
          </div>

          <div className="ledger-card p-6 space-y-3">
            <span className="font-mono text-[12px] text-[var(--accent-primary)] uppercase font-medium">Pilar 3 · Canales</span>
            <h2 className="text-[18px] font-medium text-[var(--text-primary)] m-0">Newsletter y Telegram</h2>
            <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed m-0">
              Mención editorial patrocinada en cabecera del resumen semanal (DOI) y pie del canal público de Telegram con etiquetado UTM dedicado.
            </p>
          </div>
        </section>
      </div>
    </main>
  );
}
