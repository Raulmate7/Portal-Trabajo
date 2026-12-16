import pool from '@/lib/db';
import Link from 'next/link';
import { cookies } from 'next/headers';
import { verifyAdminSessionTokenAsync } from '@/lib/adminAuth';
import { readCookieWithLegacyFallback } from '@/lib/cookieNames';
import AdminLoginForm from './AdminLoginForm';
import AdminLogoutButton from './AdminLogoutButton';
import PendingJobsModeration, { PendingJobItem } from './PendingJobsModeration';
import AdminTrustedDevicesCard from './AdminTrustedDevicesCard';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Panel de Administración',
  robots: { index: false, follow: false },
};

export default async function AdminPage() {
  const cookieStore = await cookies();
  const sessionToken = readCookieWithLegacyFallback((n) => cookieStore.get(n)?.value, 'admin_session');
  const isAuthorized = await verifyAdminSessionTokenAsync(sessionToken);

  if (!isAuthorized) {
    return <AdminLoginForm />;
  }

  // Fetch real statistics from database
  let totalSubscribers = 0;
  let dailySubscribers = 0;
  let weeklySubscribers = 0;
  let activeJobsCount = 0;
  let totalSponsoredJobs = 0;
  let sponsoredJobs: any[] = [];
  let newsletterSponsors: any[] = [];
  let totalEmailOpens = 0;
  let opensByCampaign: any[] = [];
  let pendingJobs: PendingJobItem[] = [];
  let totalPendingCount = 0;
  let dbWarning = false;

  const client = await pool.connect();
  try {
    const [
      subResSettled,
      freqResSettled,
      activeResSettled,
      spCountResSettled,
      spResSettled,
      nlResSettled,
      openResSettled,
      pendingCountResSettled,
      pendingResSettled,
      campResSettled,
    ] = await Promise.allSettled([
      client.query('SELECT COUNT(*) as count FROM subscribers'),
      client.query('SELECT frequency, COUNT(*) as count FROM subscribers GROUP BY frequency'),
      client.query('SELECT COUNT(*) as count FROM jobs WHERE is_active = TRUE'),
      client.query('SELECT COUNT(*) as count FROM sponsored_jobs'),
      client.query('SELECT company_name, job_title, plan, status, created_at FROM sponsored_jobs ORDER BY created_at DESC LIMIT 6'),
      client.query('SELECT id, company_name, plan, status, sent_at, created_at FROM newsletter_sponsors ORDER BY created_at DESC LIMIT 6'),
      client.query('SELECT COUNT(*) as count FROM email_tracking'),
      client.query("SELECT COUNT(*) AS count FROM jobs WHERE moderation_status IN ('pending_ai', 'flagged_ai')"),
      client.query(
        `SELECT id, title, company, location, salary, category, moderation_status, moderation_notes, url_source, description_snippet, created_at
         FROM jobs
         WHERE moderation_status IN ('pending_ai', 'flagged_ai')
         ORDER BY created_at DESC
         LIMIT 50`
      ),
      client.query('SELECT campaign, COUNT(*) as count FROM email_tracking GROUP BY campaign ORDER BY count DESC LIMIT 6'),
    ]);

    const settledList = [
      subResSettled,
      freqResSettled,
      activeResSettled,
      spCountResSettled,
      spResSettled,
      openResSettled,
      pendingCountResSettled,
      pendingResSettled,
      campResSettled,
    ];
    if (settledList.some((r) => r.status === 'rejected')) {
      dbWarning = true;
    }

    if (subResSettled.status === 'fulfilled') {
      totalSubscribers = parseInt(subResSettled.value.rows[0]?.count || '0', 10);
    }
    if (freqResSettled.status === 'fulfilled') {
      for (const r of freqResSettled.value.rows || []) {
        if (r.frequency === 'daily') dailySubscribers = parseInt(r.count, 10);
        if (r.frequency === 'weekly') weeklySubscribers = parseInt(r.count, 10);
      }
    }
    if (activeResSettled.status === 'fulfilled') {
      activeJobsCount = parseInt(activeResSettled.value.rows[0]?.count || '0', 10);
    }
    if (spCountResSettled.status === 'fulfilled') {
      totalSponsoredJobs = parseInt(spCountResSettled.value.rows[0]?.count || '0', 10);
    }
    if (spResSettled.status === 'fulfilled') {
      sponsoredJobs = spResSettled.value.rows || [];
    }
    if (nlResSettled.status === 'fulfilled') {
      newsletterSponsors = nlResSettled.value.rows || [];
    }
    if (openResSettled.status === 'fulfilled') {
      totalEmailOpens = parseInt(openResSettled.value.rows[0]?.count || '0', 10);
    }
    if (pendingCountResSettled.status === 'fulfilled') {
      totalPendingCount = parseInt(pendingCountResSettled.value.rows[0]?.count || '0', 10);
    }
    if (pendingResSettled.status === 'fulfilled') {
      pendingJobs = (pendingResSettled.value.rows || []).map((row: any) => ({
        id: String(row.id),
        title: String(row.title || ''),
        company: String(row.company || ''),
        location: row.location ? String(row.location) : null,
        salary: row.salary ? String(row.salary) : null,
        category: row.category ? String(row.category) : null,
        moderation_status: row.moderation_status ? String(row.moderation_status) : null,
        moderation_notes: row.moderation_notes ? String(row.moderation_notes) : null,
        url_source: row.url_source ? String(row.url_source) : null,
        description_snippet: row.description_snippet ? String(row.description_snippet) : null,
        created_at: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
      }));
    }
    if (campResSettled.status === 'fulfilled') {
      opensByCampaign = campResSettled.value.rows || [];
    }
  } catch (err) {
    dbWarning = true;
    console.error("Error cargando estadísticas de administración:", err);
  } finally {
    client.release();
  }

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] p-6 md:p-10">
      <div className="wrap space-y-8">
        {dbWarning && (
          <div
            role="alert"
            className="ledger-card border-[var(--status-danger)]/40 bg-[var(--status-danger-tint)] p-4 text-[14px] font-medium text-[var(--status-danger)]"
          >
            Advertencia: Algunas consultas de métricas a MySQL fallaron en este render; los valores mostrados pueden estar incompletos.
          </div>
        )}
        
        {/* Header */}
        <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-4 ledger-card bg-[var(--bg-surface)] p-6">
          <div className="space-y-1">
            <span className="font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--accent-primary)]">
              Administración
            </span>
            <h1 className="text-2xl font-medium tracking-tight text-[var(--text-primary)]">Panel de Control IT</h1>
            <p className="text-[var(--text-secondary)] text-[14px]">Consolidado en tiempo real de monetización, registros e email tracking.</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Link href="/admin/metricas" className="btn-primary min-h-[44px] px-5 flex items-center text-[13px]">
              📊 Métricas y Pagos
            </Link>
            <Link href="/admin/oficina" className="btn-secondary min-h-[44px] px-5 flex items-center text-[13px]">
              🏢 La Oficina 24/7
            </Link>
            <Link href="/admin/seguridad-legal" className="btn-secondary min-h-[44px] px-5 flex items-center text-[13px]">
              🛡️ Seguridad y Legal
            </Link>
            <Link href="/" className="btn-secondary min-h-[44px] px-5 flex items-center text-[13px]">
              Volver al Portal
            </Link>
            <AdminLogoutButton />
          </div>
        </div>

        {/* Mallas de Métricas */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          
          {/* Card 1: Subscribers */}
          <div className="ledger-card p-6 flex flex-col justify-between space-y-4">
            <span className="font-mono text-[13px] font-medium text-[var(--text-muted)] uppercase tracking-wider">Boletín Suscriptores</span>
            <div>
              <p className="text-3xl font-medium font-mono tabular-nums text-[var(--text-primary)]">{totalSubscribers.toLocaleString('es-ES')}</p>
              <div className="flex gap-3 mt-2 text-[13px] text-[var(--text-secondary)] font-mono tabular-nums">
                <span>{dailySubscribers} diarios</span>
                <span>·</span>
                <span>{weeklySubscribers} semanales</span>
              </div>
            </div>
          </div>

          {/* Card 2: Ofertas Activas / Pendientes */}
          <div className="ledger-card p-6 flex flex-col justify-between space-y-4">
            <span className="font-mono text-[13px] font-medium text-[var(--text-muted)] uppercase tracking-wider">Ofertas Activas</span>
            <div>
              <p className="text-3xl font-medium font-mono tabular-nums text-[var(--text-primary)]">{activeJobsCount.toLocaleString('es-ES')}</p>
              <span className="font-mono text-[13px] bg-[var(--status-amber-tint)] text-[var(--status-amber)] px-2.5 py-0.5 rounded-[var(--r-sm)] font-medium inline-block mt-2">
                {totalPendingCount.toLocaleString('es-ES')} pendientes de revisión
              </span>
            </div>
          </div>

          {/* Card 3: Sponsored Jobs */}
          <div className="ledger-card p-6 flex flex-col justify-between space-y-4">
            <span className="font-mono text-[13px] font-medium text-[var(--text-muted)] uppercase tracking-wider">Ofertas Patrocinadas</span>
            <div>
              <p className="text-3xl font-medium font-mono tabular-nums text-[var(--text-primary)]">{totalSponsoredJobs.toLocaleString('es-ES')}</p>
              <span className="font-mono text-[13px] bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] px-2.5 py-0.5 rounded-[var(--r-sm)] font-medium inline-block mt-2 border border-[var(--border-featured)]">Solicitudes</span>
            </div>
          </div>

          {/* Card 4: Email Opens */}
          <div className="ledger-card p-6 flex flex-col justify-between space-y-4">
            <span className="font-mono text-[13px] font-medium text-[var(--text-muted)] uppercase tracking-wider">Aperturas Trackeadas</span>
            <div>
              <p className="text-3xl font-medium font-mono tabular-nums text-[var(--text-primary)]">{totalEmailOpens.toLocaleString('es-ES')}</p>
              <span className="font-mono text-[13px] bg-[var(--accent-tint)] text-[var(--accent-primary)] px-2.5 py-0.5 rounded-[var(--r-sm)] font-medium inline-block mt-2">Aperturas Totales</span>
            </div>
          </div>

        </div>

        {/* Moderación de ofertas pendientes */}
        <PendingJobsModeration initialJobs={pendingJobs} initialTotal={totalPendingCount} />

        {/* Dispositivos confiables y auditoría */}
        <AdminTrustedDevicesCard />

        {/* Tablas de Detalles */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          
          {/* Solicitudes de Patrocinio */}
          <div className="ledger-card overflow-hidden">
            <div className="p-5 border-b border-[var(--border-subtle)]">
              <h2 className="text-lg font-medium text-[var(--text-primary)]">
                Patrocinios Recientes
              </h2>
            </div>
            {/* Móvil <640px: Card-Stack | >=640px: Tabla */}
            <div className="sm:hidden divide-y divide-[var(--border-subtle)]">
              {sponsoredJobs.length > 0 ? (
                sponsoredJobs.map((j: any, idx: number) => (
                  <div key={idx} className="p-4 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-medium text-[var(--text-primary)] text-[15px]">{j.company_name}</p>
                        <p className="text-[13px] text-[var(--text-secondary)]">{j.job_title}</p>
                      </div>
                      <span className={`shrink-0 inline-block px-2.5 py-0.5 rounded-[var(--r-sm)] font-mono text-[12px] font-medium ${
                        j.status === 'aprobado'
                          ? 'bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] border border-[var(--border-featured)]'
                          : 'bg-[var(--status-amber-tint)] text-[var(--status-amber)] border border-[var(--border-subtle)]'
                      }`}>
                        {j.status}
                      </span>
                    </div>
                    <p className="font-mono text-[12px] text-[var(--accent-primary)] capitalize">Plan: {j.plan}</p>
                  </div>
                ))
              ) : (
                <p className="p-6 text-center text-[var(--text-muted)] italic text-[14px]">No hay solicitudes de patrocinio aún.</p>
              )}
            </div>
            <div className="hidden sm:block overflow-x-auto">
              <table className="w-full text-left text-[14px] border-collapse">
                <thead>
                  <tr className="bg-[var(--bg-canvas)] text-[var(--text-muted)] font-medium border-b border-[var(--border-subtle)]">
                    <th className="p-4 text-[13px] font-medium">Empresa</th>
                    <th className="p-4 text-[13px] font-medium">Puesto</th>
                    <th className="p-4 text-[13px] font-medium">Plan</th>
                    <th className="p-4 text-[13px] font-medium text-center">Estado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {sponsoredJobs.length > 0 ? (
                    sponsoredJobs.map((j: any, idx: number) => (
                      <tr key={idx} className="h-[52px] hover:bg-[var(--bg-canvas)] transition-colors">
                        <td className="p-4 font-medium text-[var(--text-primary)]">{j.company_name}</td>
                        <td className="p-4 text-[var(--text-secondary)] text-[13px]">{j.job_title}</td>
                        <td className="p-4 font-mono text-[13px] font-medium text-[var(--accent-primary)] capitalize">{j.plan}</td>
                        <td className="p-4 text-center">
                          <span className={`inline-block px-2.5 py-0.5 rounded-[var(--r-sm)] font-mono text-[13px] font-medium ${
                            j.status === 'aprobado' 
                              ? 'bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] border border-[var(--border-featured)]' 
                              : 'bg-[var(--status-amber-tint)] text-[var(--status-amber)] border border-[var(--border-subtle)]'
                          }`}>
                            {j.status}
                          </span>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={4} className="p-8 text-center text-[var(--text-muted)] italic">No hay solicitudes de patrocinio aún.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Aperturas de Campañas */}
          <div className="ledger-card overflow-hidden">
            <div className="p-5 border-b border-[var(--border-subtle)]">
              <h2 className="text-lg font-medium text-[var(--text-primary)]">
                Aperturas por Campaña
              </h2>
            </div>
            <div className="sm:hidden divide-y divide-[var(--border-subtle)]">
              {newsletterSponsors.length > 0 ? (
                newsletterSponsors.map((s: any) => (
                  <div key={`m-${String(s.id)}`} className="p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-[var(--text-primary)]">{s.company_name}</span>
                      <span className={`inline-block px-2.5 py-0.5 rounded-[var(--r-sm)] font-mono text-[12px] font-medium ${
                        s.status === 'aprobado'
                          ? 'bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] border border-[var(--border-featured)]'
                          : 'bg-[var(--status-amber-tint)] text-[var(--status-amber)] border border-[var(--border-subtle)]'
                      }`}>
                        {s.status}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[13px] font-mono text-[var(--text-secondary)]">
                      <span className="text-[var(--accent-primary)]">{s.plan || 'newsletter_sponsor'}</span>
                      <span>{s.sent_at ? `Enviado (${new Date(s.sent_at).toLocaleDateString('es-ES')})` : 'Pendiente de próximo envío'}</span>
                    </div>
                  </div>
                ))
              ) : (
                <p className="p-6 text-center text-[var(--text-muted)] italic">No hay patrocinios de newsletter registrados aún.</p>
              )}
            </div>
            <div className="hidden sm:block overflow-x-auto">
              <table className="w-full text-left text-[14px] border-collapse">
                <thead>
                  <tr className="bg-[var(--bg-canvas)] text-[var(--text-muted)] font-medium border-b border-[var(--border-subtle)]">
                    <th className="p-4 text-[13px] font-medium">Campaña</th>
                    <th className="p-4 text-[13px] font-medium text-right">Aperturas</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {opensByCampaign.length > 0 ? (
                    opensByCampaign.map((c: any, idx: number) => (
                      <tr key={idx} className="h-[52px] hover:bg-[var(--bg-canvas)] transition-colors">
                        <td className="p-4 font-mono text-[13px] text-[var(--text-secondary)]">{c.campaign}</td>
                        <td className="p-4 font-mono tabular-nums font-medium text-[var(--text-primary)] text-right">{parseInt(c.count, 10).toLocaleString('es-ES')}</td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={2} className="p-8 text-center text-[var(--text-muted)] italic">No hay datos de tracking de aperturas de email.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Patrocinios de Newsletter */}
          <div className="ledger-card overflow-hidden lg:col-span-2">
            <div className="p-5 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2">
              <h2 className="text-lg font-medium text-[var(--text-primary)]">
                Patrocinios de Newsletter Recientes
              </h2>
              <span className="font-mono text-[13px] text-[var(--text-muted)]">newsletter_sponsors</span>
            </div>
            <div className="sm:hidden divide-y divide-[var(--border-subtle)]">
              {newsletterSponsors.length > 0 ? (
                newsletterSponsors.map((s: any) => (
                  <div key={`m-${String(s.id)}`} className="p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-[var(--text-primary)]">{s.company_name}</span>
                      <span className={`inline-block px-2.5 py-0.5 rounded-[var(--r-sm)] font-mono text-[12px] font-medium ${
                        s.status === 'aprobado'
                          ? 'bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] border border-[var(--border-featured)]'
                          : 'bg-[var(--status-amber-tint)] text-[var(--status-amber)] border border-[var(--border-subtle)]'
                      }`}>
                        {s.status}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[13px] font-mono text-[var(--text-secondary)]">
                      <span className="text-[var(--accent-primary)]">{s.plan || 'newsletter_sponsor'}</span>
                      <span>{s.sent_at ? `Enviado (${new Date(s.sent_at).toLocaleDateString('es-ES')})` : 'Pendiente de próximo envío'}</span>
                    </div>
                  </div>
                ))
              ) : (
                <p className="p-6 text-center text-[var(--text-muted)] italic">No hay patrocinios de newsletter registrados aún.</p>
              )}
            </div>
            <div className="hidden sm:block overflow-x-auto">
              <table className="w-full text-left text-[14px] border-collapse">
                <thead>
                  <tr className="bg-[var(--bg-canvas)] text-[var(--text-muted)] font-medium border-b border-[var(--border-subtle)]">
                    <th className="p-4 text-[13px] font-medium">Empresa</th>
                    <th className="p-4 text-[13px] font-medium">Plan</th>
                    <th className="p-4 text-[13px] font-medium">Estado</th>
                    <th className="p-4 text-[13px] font-medium text-right">Envío en Boletín</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {newsletterSponsors.length > 0 ? (
                    newsletterSponsors.map((s: any) => (
                      <tr key={String(s.id)} className="h-[52px] hover:bg-[var(--bg-canvas)] transition-colors">
                        <td className="p-4 font-medium text-[var(--text-primary)]">{s.company_name}</td>
                        <td className="p-4 font-mono text-[13px] text-[var(--accent-primary)]">{s.plan || 'newsletter_sponsor'}</td>
                        <td className="p-4">
                          <span className={`inline-block px-2.5 py-0.5 rounded-[var(--r-sm)] font-mono text-[13px] font-medium ${
                            s.status === 'aprobado'
                              ? 'bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] border border-[var(--border-featured)]'
                              : 'bg-[var(--status-amber-tint)] text-[var(--status-amber)] border border-[var(--border-subtle)]'
                          }`}>
                            {s.status}
                          </span>
                        </td>
                        <td className="p-4 text-right font-mono text-[13px] text-[var(--text-secondary)]">
                          {s.sent_at ? `Enviado (${new Date(s.sent_at).toLocaleDateString('es-ES')})` : 'Pendiente de próximo envío'}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={4} className="p-6 text-center text-[var(--text-muted)] italic">No hay patrocinios de newsletter registrados aún.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

        </div>

      </div>
    </main>
  );
}
