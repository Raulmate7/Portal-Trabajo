import { Metadata } from 'next';
import Link from 'next/link';
import AdBanner from '@/components/AdBanner';
import SubscribeForm from '@/components/SubscribeForm';
import Breadcrumbs from '@/components/Breadcrumbs';
import StickyDesktopAd from '@/components/StickyDesktopAd';
import pool from '@/lib/db';
import { BASE_URL , safeJsonLdString } from '@/lib/constants';
import { extractAnnualSalaryEur } from '@/lib/salary';
import { ACTIVE_MODERATED_JOB_SQL, RELEVANT_IT_SCOPE_SQL } from '@/lib/jobFiltersSql';

export const revalidate = 7200; // 2 horas

export async function generateMetadata(): Promise<Metadata> {
  const currentYear = new Date().getFullYear();
  return {
    title: `Alertas de Mercado IT [${currentYear}] | Cambios de Demanda y Salarios en España`,
    description: 'Monitoriza las variaciones semanales reales del mercado laboral IT: tecnologías en alza, teletrabajo y sueldos detectados en España.',
    alternates: {
      canonical: `${BASE_URL}/alertas-mercado`,
    },
    openGraph: {
      title: `Alertas de Mercado IT [${currentYear}] | Tendencias de Empleo`,
      description: 'Alertas objetivas calculadas sobre vacantes reales publicadas en España.',
      url: `${BASE_URL}/alertas-mercado`,
    },
  };
}

interface DynamicMarketAlert {
  id: number;
  badge: string;
  title: string;
  description: string;
  href: string;
  date: string;
}

async function getMarketAlertsData() {
  const client = await pool.connect();
  try {
    const scopeWhere = `${ACTIVE_MODERATED_JOB_SQL} AND ${RELEVANT_IT_SCOPE_SQL}`;
    const totalSql = `SELECT COUNT(*) as total, MAX(created_at) as latest_created FROM jobs WHERE ${scopeWhere}`;
    const remoteSql = `SELECT COUNT(*) as remote FROM jobs WHERE ${scopeWhere} AND (work_mode = 'remote' OR location ILIKE '%remoto%' OR location ILIKE '%teletrabajo%' OR location ILIKE '%remote%')`;
    const weeklySql = `
        SELECT title, salary, salary_min, salary_max, salary_currency, location, work_mode, created_at
        FROM jobs
        WHERE ${scopeWhere}
          AND created_at >= DATE_SUB(NOW(), INTERVAL 14 DAY)
        ORDER BY created_at DESC
        LIMIT 1200
      `;
    const [totalJobsRes, remoteRes, weeklyRowsRes] = await Promise.all([
      client.query(totalSql),
      client.query(remoteSql),
      client.query(weeklySql),
    ]);

    const totalJobs = parseInt(totalJobsRes.rows[0]?.total || '0', 10);
    const latestCreatedRaw = totalJobsRes.rows[0]?.latest_created;
    const latestCreatedDate = latestCreatedRaw ? new Date(latestCreatedRaw) : null;
    const hasValidLatest = Boolean(latestCreatedDate && !Number.isNaN(latestCreatedDate.getTime()));
    const remoteJobs = parseInt(remoteRes.rows[0]?.remote || '0', 10);
    const remotePct = totalJobs > 0 ? Math.round((remoteJobs / totalJobs) * 100) : 0;

    const nowMs = Date.now();
    const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
    const stackCounts7d: Record<string, { label: string; slug: string; cur: number; prev: number }> = {
      python: { label: 'Python / AI', slug: 'python', cur: 0, prev: 0 },
      react: { label: 'React / Frontend', slug: 'react', cur: 0, prev: 0 },
      java: { label: 'Java / Backend', slug: 'java', cur: 0, prev: 0 },
      aws: { label: 'AWS / Cloud', slug: 'aws', cur: 0, prev: 0 },
      docker: { label: 'Docker / Kubernetes', slug: 'docker', cur: 0, prev: 0 },
    };

    const salariesRecent: number[] = [];
    let remote7d = 0;
    let total7d = 0;

    for (const row of weeklyRowsRes.rows || []) {
      const createdMs = row.created_at ? new Date(row.created_at).getTime() : 0;
      const isLast7d = nowMs - createdMs <= sevenDaysMs;
      const titleLower = String(row.title || '').toLowerCase();

      if (isLast7d) {
        total7d++;
        const loc = `${row.location || ''} ${row.work_mode || ''}`.toLowerCase();
        if (row.work_mode === 'remote' || loc.includes('remoto') || loc.includes('teletrabajo') || loc.includes('remote')) {
          remote7d++;
        }
        const eur = extractAnnualSalaryEur(row, { minEur: 14000, maxEur: 180000 });
        if (eur !== null) salariesRecent.push(eur);
      }

      const bucket = isLast7d ? 'cur' : 'prev';
      if (titleLower.includes('python')) stackCounts7d.python[bucket]++;
      if (titleLower.includes('react')) stackCounts7d.react[bucket]++;
      if (/\bjava\b/.test(titleLower)) stackCounts7d.java[bucket]++;
      if (titleLower.includes('aws')) stackCounts7d.aws[bucket]++;
      if (titleLower.includes('docker') || titleLower.includes('kubernetes')) stackCounts7d.docker[bucket]++;
    }

    const alerts: DynamicMarketAlert[] = [];
    const sortedStacks = Object.values(stackCounts7d)
      .filter((s) => s.cur > 0)
      .sort((a, b) => (b.cur - b.prev) - (a.cur - a.prev));

    if (sortedStacks.length > 0) {
      const top = sortedStacks[0];
      const deltaPct = top.prev > 0 ? Math.round(((top.cur - top.prev) / top.prev) * 100) : null;
      alerts.push({
        id: 1,
        badge: '🚀 Tendencia semanal',
        title: deltaPct !== null && deltaPct > 0
          ? `${top.label} registra +${deltaPct}% en los últimos 7 días (${top.cur} nuevas vacantes)`
          : `${top.label} lidera la actividad reciente con ${top.cur} nuevas vacantes`,
        description: `Actividad medida sobre ofertas activas y moderadas publicadas durante la última semana frente a los 7 días anteriores.`,
        href: `/trabajos/${top.slug}`,
        date: 'Últimos 7 días',
      });
    }

    if (salariesRecent.length > 0) {
      const avgSal = Math.round(salariesRecent.reduce((a, b) => a + b, 0) / salariesRecent.length);
      alerts.push({
        id: 2,
        badge: '💰 Referencia salarial',
        title: `Media salarial semanal observada: ${avgSal.toLocaleString('es-ES')}€ brutos anuales`,
        description: `Calculado en euros anuales (con conversión FX automática) sobre ${salariesRecent.length} vacantes con banda salarial publicada en los últimos 7 días.`,
        href: '/trabajos/informatica-tecnologia',
        date: 'Últimos 7 días',
      });
    }

    if (total7d > 0) {
      const rem7dPct = Math.round((remote7d / total7d) * 100);
      alerts.push({
        id: 3,
        badge: '📍 Teletrabajo',
        title: `El ${rem7dPct}% de las vacantes publicadas esta semana permiten trabajo remoto`,
        description: `De ${total7d} ofertas recientes en los últimos 7 días, ${remote7d} incluyen modalidad 100% remota o teletrabajo.`,
        href: '/trabajo-remoto',
        date: 'Últimos 7 días',
      });
    }

    return {
      totalJobs,
      remotePct,
      dateModifiedIso: hasValidLatest && latestCreatedDate ? latestCreatedDate.toISOString().split('T')[0] : undefined,
      updatedDate: hasValidLatest && latestCreatedDate
        ? latestCreatedDate.toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' })
        : 'Reciente',
      alerts,
    };
  } catch (error) {
    console.error("Error fetching market alerts data:", error);
    return { totalJobs: 0, remotePct: 0, dateModifiedIso: undefined, updatedDate: 'Reciente', alerts: [] as DynamicMarketAlert[] };
  } finally {
    client.release();
  }
}

export default async function MarketAlertsPage() {
  const marketStats = await getMarketAlertsData();

  const datasetJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Dataset',
    name: 'Alertas y Estadísticas del Mercado Laboral IT en España',
    description: 'Alertas automatizadas sobre demanda tecnológica, salarios medios y volumen de contratación.',
    url: `${BASE_URL}/alertas-mercado`,
    license: 'https://creativecommons.org/licenses/by/4.0/',
    isAccessibleForFree: true,
    creator: {
      '@type': 'Organization',
      name: 'Portal Trabajo IT',
      url: BASE_URL,
    },
    spatialCoverage: {
      '@type': 'Place',
      name: 'España',
      address: { '@type': 'PostalAddress', addressCountry: 'ES' },
    },
    temporalCoverage: `${new Date().getFullYear() - 1}/${new Date().getFullYear()}`,
    ...(marketStats.dateModifiedIso ? { dateModified: marketStats.dateModifiedIso } : {}),
    distribution: [
      {
        '@type': 'DataDownload',
        encodingFormat: 'text/markdown',
        contentUrl: `${BASE_URL}/llms-full.txt`,
      },
    ],
    variableMeasured: ['Vacantes activas IT', 'Salario bruto anual EUR', 'Porcentaje de teletrabajo'],
    keywords: ['empleo IT', 'salarios programación', 'alertas mercado laboral', 'teletrabajo España']
  };

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] pb-16">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLdString(datasetJsonLd) }} />

      {/* Operate Header */}
      <header className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] pt-10 pb-8">
        <div className="wrap">
          <span className="inline-flex items-center px-3 py-1 rounded-[var(--r-sm)] bg-[var(--accent-tint)] border border-[var(--border-subtle)] text-[var(--accent-primary)] font-mono text-[13px] font-medium uppercase tracking-wider mb-4">
            Monitor de Tendencias en Tiempo Real
          </span>
          <h1 className="text-3xl md:text-4xl font-medium text-[var(--text-primary)] mb-3 tracking-tight leading-tight">
            Alertas de Mercado IT
          </h1>
          <p className="text-[var(--text-secondary)] text-[15px] max-w-2xl leading-relaxed">
            Analizamos continuamente miles de ofertas activas para detectar variaciones salariales, picos de demanda y oportunidades estratégicas.
          </p>
        </div>
      </header>

      <div className="wrap pt-6">
        <Breadcrumbs items={[
          { label: 'Inicio', href: '/' },
          { label: 'Alertas de Mercado' }
        ]} />
      </div>

      <div className="wrap py-8 grid grid-cols-1 lg:grid-cols-3 gap-8">
        
        {/* Main Column */}
        <div className="lg:col-span-2 space-y-8">
          <AdBanner variant="inline" />

          {/* Stats Bar */}
          <div className="ledger-card p-6 grid grid-cols-1 sm:grid-cols-3 gap-4 text-center">
            <div>
              <span className="font-mono text-[13px] text-[var(--text-muted)] font-medium block uppercase">Ofertas Monitorizadas</span>
              <strong className="text-2xl font-medium font-mono tabular-nums text-[var(--accent-primary)]">{marketStats.totalJobs.toLocaleString('es-ES')}</strong>
            </div>
            <div>
              <span className="font-mono text-[13px] text-[var(--text-muted)] font-medium block uppercase">% Teletrabajo Activo</span>
              <strong className="text-2xl font-medium font-mono tabular-nums text-[var(--status-emerald)]">{marketStats.remotePct}%</strong>
            </div>
            <div>
              <span className="font-mono text-[13px] text-[var(--text-muted)] font-medium block uppercase">Última Actualización</span>
              <strong className="text-[15px] font-medium text-[var(--text-primary)]">{marketStats.updatedDate}</strong>
            </div>
          </div>

          {/* Lista de Alertas */}
          <div className="space-y-4">
            <h2 className="text-xl font-medium text-[var(--text-primary)]">
              Últimas Alertas Detectadas
            </h2>

            {marketStats.alerts.length === 0 ? (
              <div className="ledger-card p-6 text-[14px] text-[var(--text-secondary)]">
                No hay suficientes ofertas publicadas en la ventana de los últimos 14 días para emitir nuevas señales estadísticas.
              </div>
            ) : marketStats.alerts.map((alert) => (
              <div key={alert.id} className="ledger-card p-6 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[13px] font-medium px-3 py-1 rounded-[var(--r-sm)] bg-[var(--accent-tint)] text-[var(--accent-primary)] border border-[var(--border-subtle)]">
                    {alert.badge}
                  </span>
                  <span className="font-mono text-[13px] text-[var(--text-muted)]">{alert.date}</span>
                </div>

                <h3 className="text-lg font-medium text-[var(--text-primary)] leading-snug">
                  {alert.title}
                </h3>

                <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed">
                  {alert.description}
                </p>

                <div className="pt-2">
                  <Link href={alert.href} className="link-arrow text-[14px] font-medium min-h-[44px] inline-flex items-center">
                    Ver ofertas relacionadas →
                  </Link>
                </div>
              </div>
            ))}
          </div>

          <AdBanner variant="multiplex" />
        </div>

        {/* Sidebar */}
        <aside className="lg:col-span-1 space-y-6">
          <SubscribeForm location="Alertas de Mercado" />

          <div className="sticky top-24">
            <AdBanner variant="sidebar" />
          </div>
        </aside>

      </div>
      <StickyDesktopAd />
    </main>
  );
}
