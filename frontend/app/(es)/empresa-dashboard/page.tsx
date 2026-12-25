'use client';

import { useState, useEffect, useRef, Suspense } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  generateRecruiterLoginLink,
  getRecruiterJobs,
  logoutRecruiterSession,
  toggleRecruiterJobStatus,
} from '@/app/actions';
import TurnstileWidget from '@/components/TurnstileWidget';
import { getJobSlug } from '@/lib/slug';
import { isSafeStripeRedirectUrl } from '@/lib/urlSafety';
import { escapeCsvCell } from '@/lib/paymentsLedgerPure';

interface JobMetric {
  id: string;
  title: string;
  title_es?: string | null;
  company: string;
  location?: string | null;
  plan?: string | null;
  is_featured?: boolean | number | null;
  featured_expires_at?: string | null;
  created_at: string;
  is_active: boolean | number;
  archived_reason?: string | null;
  moderation_status?: string | null;
  impressions_count: number | null;
  clicks_count: number | null;
}

interface SponsoredRequest {
  id: number;
  company_name: string;
  job_title: string;
  plan: string;
  status: string;
  stripe_session_id?: string | null;
  stripe_invoice_id?: string | null;
  created_at: string;
}

interface DailyMetricPoint {
  date: string;
  views: number;
  clicks: number;
}

function EmpresaDashboardContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  
  const emailParam = searchParams.get('email') || '';
  const tokenParam = searchParams.get('token') || '';
  const renewedParam = searchParams.get('renewed') === '1';
  const renewSessionId = searchParams.get('session_id') || '';

  const [activeEmail, setActiveEmail] = useState(emailParam);
  const [emailInput, setEmailInput] = useState('');
  const [turnstileToken, setTurnstileToken] = useState('');
  const [loading, setLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [renewPlans, setRenewPlans] = useState<Record<string, string>>({});
  const [renewingAction, setRenewingAction] = useState<{ jobId: string; kind: 'boost' | 'renew' } | null>(null);
  const [togglingJobId, setTogglingJobId] = useState<string | null>(null);
  const [renewBanner, setRenewBanner] = useState<'idle' | 'checking' | 'paid' | 'unpaid'>('idle');
  const [rangeFilter, setRangeFilter] = useState<'7d' | '30d' | 'all'>('30d');
  const [dailySeries, setDailySeries] = useState<DailyMetricPoint[]>([]);
  const [benchmarkCtr, setBenchmarkCtr] = useState<number>(3.2);
  const [creditsRemaining, setCreditsRemaining] = useState<number>(0);
  const [creditPacks, setCreditPacks] = useState<Array<{ id: number; plan: string; targetJobPlan: string; creditsRemaining: number; expiresAt: string | null }>>([]);

  // Dashboard stats
  const [authenticated, setAuthenticated] = useState(false);
  const [jobs, setJobs] = useState<JobMetric[]>([]);
  const [sponsoredJobs, setSponsoredJobs] = useState<SponsoredRequest[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);

  // Paginación
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 10;

  const magicHandledRef = useRef<string | null>(null);

  useEffect(() => {
    const key = emailParam && tokenParam ? `${emailParam}:${tokenParam}` : '';
    if (key) {
      if (magicHandledRef.current === key) return;
      magicHandledRef.current = key;
      loadDashboard(emailParam!, tokenParam!);
    } else if (magicHandledRef.current === null) {
      magicHandledRef.current = '';
      loadDashboard();
    }
  }, [emailParam, tokenParam]);

  useEffect(() => {
    if (!renewedParam) return;
    if (!renewSessionId || !renewSessionId.startsWith('cs_')) {
      setRenewBanner('unpaid');
      return;
    }
    let active = true;
    setRenewBanner('checking');
    fetch(`/api/checkout/verify?session_id=${encodeURIComponent(renewSessionId)}`, { cache: 'no-store' })
      .then((r) => r.json().catch(() => ({})))
      .then((d) => {
        if (!active) return;
        setRenewBanner(d?.paid ? 'paid' : 'unpaid');
        if (d?.paid) loadDashboard();
      })
      .catch(() => {
        if (!active) return;
        setRenewBanner('unpaid');
      });
    return () => {
      active = false;
    };
  }, [renewedParam, renewSessionId]);

  async function handleOneClickRenew(jobId: string, overridePlan?: string, kind: 'boost' | 'renew' = 'renew') {
    const chosenPlan = overridePlan || renewPlans[jobId] || 'destacado_pro';
    setRenewingAction({ jobId, kind });
    setErrorMsg('');
    try {
      const res = await fetch('/api/checkout/renew', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jobId, plan: chosenPlan }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.url && isSafeStripeRedirectUrl(data.url)) {
        window.location.href = data.url;
        return;
      }
      setErrorMsg(data?.error || 'No se pudo iniciar la renovación.');
    } catch {
      setErrorMsg('Error de red al iniciar la renovación.');
    } finally {
      setRenewingAction(null);
    }
  }

  async function loadDashboard(email?: string, token?: string) {
    setLoadingData(true);
    setErrorMsg('');
    try {
      const res = await getRecruiterJobs(email, token);
      if (res.success) {
        setActiveEmail(res.email || email || '');
        setJobs(res.jobs || []);
        setSponsoredJobs(res.sponsoredJobs || []);
        setDailySeries(res.dailySeries || []);
        setBenchmarkCtr(typeof res.benchmarkCtr === 'number' ? res.benchmarkCtr : 3.2);
        setAuthenticated(true);
        fetch('/api/recruiter/credits', { cache: 'no-store' })
          .then((r) => (r.ok ? r.json() : null))
          .then((cred) => {
            if (cred && typeof cred.creditsRemaining === 'number') {
              setCreditsRemaining(cred.creditsRemaining);
              setCreditPacks(Array.isArray(cred.packs) ? cred.packs : []);
            }
          })
          .catch(() => {});
        if (email && token && typeof window !== 'undefined') {
          const url = new URL(window.location.href);
          url.searchParams.delete('token');
          url.searchParams.delete('email');
          window.history.replaceState({}, '', url.pathname + (url.search ? url.search : ''));
        }
      } else {
        if (email && token) {
          setEmailInput(email);
          setErrorMsg(
            `${res.error || 'Acceso denegado.'} El enlace mágico caduca tras 1 uso o 15 minutos. Pulsa "Obtener Enlace de Acceso" debajo para recibir uno nuevo en ${email}.`
          );
          if (typeof window !== 'undefined') {
            const url = new URL(window.location.href);
            url.searchParams.delete('token');
            url.searchParams.delete('email');
            window.history.replaceState({}, '', url.pathname + (url.search ? url.search : ''));
          }
        }
        setAuthenticated(false);
      }
    } catch {
      if (email && token) {
        setErrorMsg('Error de red al cargar el panel de empresa.');
      }
      setAuthenticated(false);
    } finally {
      setLoadingData(false);
    }
  }

  async function handleLoginRequest(e: React.FormEvent) {
    e.preventDefault();
    if (!emailInput.trim()) return;

    setLoading(true);
    setStatusMsg('');
    setErrorMsg('');

    try {
      const res = await generateRecruiterLoginLink(emailInput.trim(), turnstileToken);
      if (res.success) {
        setStatusMsg(res.message);
      } else {
        setErrorMsg(res.message || 'Error al procesar.');
        setTurnstileResetKey((k) => k + 1);
      }
    } catch (_e) {
      setErrorMsg('Error de conexión.');
      setTurnstileResetKey((k) => k + 1);
    } finally {
      setLoading(false);
    }
  }

  const handleLogout = async () => {
    await logoutRecruiterSession().catch(() => {});
    router.push('/empresa-dashboard');
    setActiveEmail('');
    setAuthenticated(false);
    setJobs([]);
    setSponsoredJobs([]);
    setEmailInput('');
    setStatusMsg('');
  };

  async function handleToggleJobStatus(jobId: string, nextActive: boolean) {
    setTogglingJobId(jobId);
    setErrorMsg('');
    try {
      const res = await toggleRecruiterJobStatus(jobId, nextActive);
      if (res.success) {
        setJobs((prev) =>
          prev.map((j) =>
            j.id === jobId
              ? { ...j, is_active: nextActive, archived_reason: nextActive ? null : 'filled_by_recruiter' }
              : j
          )
        );
      } else if (res.error) {
        setErrorMsg(res.error);
      }
    } catch {
      setErrorMsg('Error al actualizar el estado de la oferta.');
    } finally {
      setTogglingJobId(null);
    }
  }

  // Metricas globales
  const visibleSeries =
    rangeFilter === '7d' ? dailySeries.slice(-7) : dailySeries;
  const totalImpressions =
    rangeFilter === 'all'
      ? jobs.reduce((sum, j) => sum + (j.impressions_count || 0), 0)
      : visibleSeries.reduce((s, p) => s + p.views, 0) || jobs.reduce((sum, j) => sum + (j.impressions_count || 0), 0);
  const totalClicks =
    rangeFilter === 'all'
      ? jobs.reduce((sum, j) => sum + (j.clicks_count || 0), 0)
      : visibleSeries.reduce((s, p) => s + p.clicks, 0) || jobs.reduce((sum, j) => sum + (j.clicks_count || 0), 0);
  const avgCtrNum = totalImpressions > 0 ? (totalClicks / totalImpressions) * 100 : 0;
  const avgCtr = avgCtrNum.toFixed(2);
  const maxSeriesViews = Math.max(1, ...visibleSeries.map((p) => p.views));

  if (loadingData) {
    return (
      <main className="min-h-screen bg-[var(--bg-canvas)] flex flex-col items-center justify-center py-16 gap-3">
        <div className="w-8 h-8 border-2 border-[var(--border-subtle)] border-t-[var(--accent-primary)] rounded-full animate-spin" />
        <p className="text-xs font-mono text-[var(--text-muted)]">Cargando panel de reclutador...</p>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] py-10 px-4 md:px-8">
      <div className="max-w-6xl mx-auto">

        {/* Header */}
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 mb-8 pb-6 border-b border-[var(--border-subtle)]">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-[var(--text-primary)] tracking-tight">
              Área de Empresas y Reclutadores
            </h1>
            <p className="text-[var(--text-secondary)] text-sm mt-1">
              Consulta el rendimiento de tus ofertas de empleo y tus solicitudes patrocinadas.
            </p>
          </div>
          {authenticated && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[12px] px-2.5 py-1 rounded-[var(--r-sm)] bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] border border-[var(--status-emerald)]/25">
                Sesión válida · 12h
              </span>
              <button
                onClick={handleLogout}
                className="ui-card ui-card-interactive ui-btn-press px-3.5 py-2 rounded-lg text-xs font-medium text-[var(--text-primary)] cursor-pointer"
              >
                Cerrar sesión ({activeEmail || emailParam})
              </button>
            </div>
          )}
        </div>

        {/* Auth Error Box */}
        {errorMsg && !authenticated && (
          <div role="alert" className="bg-rose-500/10 border border-rose-500/25 text-rose-600 dark:text-rose-400 p-4 rounded-xl mb-8 text-sm font-medium">
            {errorMsg}
          </div>
        )}

        {/* 1. Login Panel (no autenticado) */}
        {!authenticated ? (
          <div className="max-w-md mx-auto ui-card rounded-xl p-6 sm:p-8 mt-8">
            <h2 className="text-lg font-semibold text-[var(--text-primary)] mb-2">Ingresar a mi panel</h2>
            <p className="text-[var(--text-secondary)] text-xs mb-6 leading-relaxed">
              Introduce el correo electrónico que utilizaste para publicar ofertas de empleo en nuestro portal. Te proporcionaremos un enlace de acceso seguro.
            </p>

            <form onSubmit={handleLoginRequest} className="space-y-4">
              <div>
                <label htmlFor="recruiter-email" className="block font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
                  Email de Contacto
                </label>
                <input
                  id="recruiter-email"
                  type="email"
                  required
                  placeholder="empresa@correo.com"
                  value={emailInput}
                  onChange={e => setEmailInput(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--border-accent)] focus:ring-2 focus:ring-[var(--accent-tint)] transition-colors text-sm"
                />
              </div>

              <TurnstileWidget onTokenChange={setTurnstileToken} resetKey={turnstileResetKey} className="flex justify-center" />

              <button
                type="submit"
                disabled={loading}
                className="ui-btn-press w-full bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-white font-medium py-2.5 px-5 rounded-lg transition-colors disabled:opacity-60 text-sm cursor-pointer"
              >
                {loading ? 'Generando...' : 'Obtener Enlace de Acceso →'}
              </button>
            </form>

            {statusMsg && (
              <div className="mt-5 p-4 bg-[var(--status-emerald-tint)] border border-[var(--status-emerald)]/25 text-[var(--status-emerald)] rounded-xl text-xs space-y-1.5">
                <p className="font-semibold">{statusMsg}</p>
                <p className="text-[var(--text-secondary)] text-[13px]">
                  Por motivos de seguridad, el enlace no se muestra en pantalla. Haz clic en el enlace recibido en tu bandeja de entrada para iniciar sesión.
                </p>
              </div>
            )}
          </div>
        ) : (

          // 2. Dashboard View (autenticado)
          <div className="space-y-6">

            {/* M03-019: Bolsa de créditos B2B */}
            <div className="ui-card rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border border-[var(--border-accent)] bg-[var(--accent-tint)]/25">
              <div className="space-y-1">
                <span className="font-mono text-[12px] uppercase tracking-wider text-[var(--accent-primary)] font-medium block">
                  Bolsa de Créditos B2B
                </span>
                <p className="text-[16px] font-medium text-[var(--text-primary)] m-0">
                  {creditsRemaining > 0
                    ? `Tienes ${creditsRemaining} ${creditsRemaining === 1 ? 'crédito disponible' : 'créditos disponibles'} para vacantes destacadas`
                    : 'Ahorra hasta un 21% comprando un Pack Multi-Vacante (3×, 5× o 10×)'}
                </p>
                {creditPacks.length > 0 && creditPacks[0]?.expiresAt && (
                  <p className="font-mono text-[12px] text-[var(--text-muted)] m-0">
                    Próximo vencimiento: {new Date(creditPacks[0].expiresAt).toLocaleDateString('es-ES')} · Plan:{' '}
                    {creditPacks[0].targetJobPlan === 'destacado_enterprise' ? 'Enterprise' : 'Destacado Pro'}
                  </p>
                )}
              </div>
              <div className="flex flex-wrap gap-2.5 shrink-0">
                {creditsRemaining > 0 ? (
                  <Link href="/publicar-oferta" className="btn-primary min-h-[44px] inline-flex items-center px-4 text-[13px] font-medium">
                    Publicar usando 1 crédito →
                  </Link>
                ) : (
                  <Link href="/precios#packs-b2b" className="btn-secondary min-h-[44px] inline-flex items-center px-4 text-[13px] font-medium">
                    Ver Packs Multi-Vacante →
                  </Link>
                )}
              </div>
            </div>

            {/* Global Stats Cards + Selector rango M03-018 */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="font-mono text-xs text-[var(--text-muted)] uppercase tracking-wider">
                Rendimiento de campaña · Benchmark portal: {benchmarkCtr.toFixed(2)}% CTR
              </span>
              <div className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5 text-xs font-mono">
                {(['7d', '30d', 'all'] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setRangeFilter(r)}
                    className={`px-3 py-1 rounded-md cursor-pointer transition-colors ${
                      rangeFilter === r
                        ? 'bg-[var(--accent-primary)] text-white'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {r === 'all' ? 'Total' : r}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="ui-card rounded-xl p-5">
                <span className="font-mono text-[13px] text-[var(--text-muted)] uppercase tracking-wider block">
                  Impresiones ({rangeFilter === 'all' ? 'Histórico' : rangeFilter})
                </span>
                <span className="font-mono tabular-nums text-3xl font-bold text-[var(--text-primary)] block mt-1.5">
                  {totalImpressions.toLocaleString('es-ES')}
                </span>
              </div>
              <div className="ui-card rounded-xl p-5">
                <span className="font-mono text-[13px] text-[var(--text-muted)] uppercase tracking-wider block">
                  Clics de Candidatos
                </span>
                <span className="font-mono tabular-nums text-3xl font-bold text-[var(--accent-primary)] block mt-1.5">
                  {totalClicks.toLocaleString('es-ES')}
                </span>
              </div>
              <div className="ui-card rounded-xl p-5">
                <span className="font-mono text-[13px] text-[var(--text-muted)] uppercase tracking-wider block">
                  Tu CTR vs Media ({benchmarkCtr.toFixed(2)}%)
                </span>
                <div className="flex items-baseline gap-2 mt-1.5">
                  <span className="font-mono tabular-nums text-3xl font-bold text-[var(--status-emerald)]">
                    {avgCtr}%
                  </span>
                  {benchmarkCtr > 0 && (
                    <span className="font-mono text-xs text-[var(--text-muted)]">
                      ({avgCtrNum >= benchmarkCtr ? '+' : ''}{(avgCtrNum - benchmarkCtr).toFixed(2)} pp)
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* M03-018: Evolución diaria SVG/CSS ligera */}
            {visibleSeries.length > 0 && (
              <div className="ui-card rounded-xl p-5">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                  <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                    Evolución diaria de impresiones y clics ({rangeFilter === '7d' ? 'Últimos 7 días' : 'Últimos 30 días'})
                  </h2>
                  <span className="font-mono text-[11px] text-[var(--text-muted)]">
                    Las ofertas destacadas multiplican hasta ~3x su visibilidad
                  </span>
                </div>
                <div className="flex items-end gap-1.5 h-28 pt-2">
                  {visibleSeries.map((pt) => {
                    const heightPct = Math.max(6, Math.round((pt.views / maxSeriesViews) * 100));
                    return (
                      <div
                        key={pt.date}
                        title={`${pt.date}: ${pt.views} vistas · ${pt.clicks} clics`}
                        className="flex-1 flex flex-col items-center justify-end h-full group"
                      >
                        <div
                          className="w-full max-w-[18px] rounded-t bg-[var(--accent-primary)]/80 group-hover:bg-[var(--accent-primary)] transition-all"
                          style={{ height: `${heightPct}%` }}
                        />
                        <span className="font-mono text-[9px] text-[var(--text-muted)] mt-1 truncate max-w-full">
                          {pt.date.slice(5)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Ofertas Activas y Métricas */}
            <div className="ui-card rounded-xl p-6 md:p-7">
              <div className="flex flex-wrap items-start justify-between gap-3 mb-5">
                <div>
                  <h2 className="text-base sm:text-lg font-semibold text-[var(--text-primary)] mb-1">
                    Tus ofertas de empleo publicadas <span className="font-mono text-sm text-[var(--text-muted)]">({jobs.length})</span>
                  </h2>
                  <p className="text-xs text-[var(--text-secondary)] m-0">
                    Métricas de visualización y clics recopiladas en tiempo real en nuestro portal.
                  </p>
                </div>
                {jobs.length > 0 && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const headers = [
                          'Título', 'Empresa', 'Fecha Publicación', 'Estado', 'Plan', 'Expira Destaque', 'Impresiones', 'Clics', 'CTR (%)',
                        ];
                        const rows = jobs.map((j) => {
                          const imp = Number(j.impressions_count || 0);
                          const cli = Number(j.clicks_count || 0);
                          const ctr = imp > 0 ? ((cli / imp) * 100).toFixed(2) : '0.00';
                          const statusStr = j.is_active ? 'Activo' : j.archived_reason === 'filled_by_recruiter' ? 'Cubierta' : 'Expirado';
                          return [
                            escapeCsvCell(j.title_es || j.title),
                            escapeCsvCell(j.company),
                            escapeCsvCell(String(j.created_at).slice(0, 10)),
                            escapeCsvCell(statusStr),
                            escapeCsvCell(j.plan || (j.is_featured ? 'destacado' : 'basico')),
                            escapeCsvCell(j.featured_expires_at ? String(j.featured_expires_at).slice(0, 10) : ''),
                            escapeCsvCell(imp),
                            escapeCsvCell(cli),
                            escapeCsvCell(ctr),
                          ].join(',');
                        });
                        const csv = `\uFEFF${headers.map(escapeCsvCell).join(',')}\n${rows.join('\n')}`;
                        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement('a');
                        a.href = url;
                        a.download = `campana-ofertas-${new Date().toISOString().slice(0, 10)}.csv`;
                        a.click();
                        URL.revokeObjectURL(url);
                      }}
                      className="btn-secondary min-h-[36px] px-3 text-xs font-mono cursor-pointer"
                    >
                      Exportar CSV
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const payload = jobs.map((j) => {
                          const imp = Number(j.impressions_count || 0);
                          const cli = Number(j.clicks_count || 0);
                          return {
                            id: j.id,
                            title: j.title_es || j.title,
                            company: j.company,
                            plan: j.plan || (j.is_featured ? 'destacado' : 'basico'),
                            isActive: Boolean(j.is_active),
                            impressions: imp,
                            clicks: cli,
                            ctrPct: imp > 0 ? Number(((cli / imp) * 100).toFixed(2)) : 0,
                          };
                        });
                        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement('a');
                        a.href = url;
                        a.download = `campana-ofertas-${new Date().toISOString().slice(0, 10)}.json`;
                        a.click();
                        URL.revokeObjectURL(url);
                      }}
                      className="btn-secondary min-h-[36px] px-3 text-xs font-mono cursor-pointer"
                    >
                      Exportar JSON
                    </button>
                  </div>
                )}
              </div>

              {renewBanner === 'checking' && (
                <div role="status" className="mb-4 p-3 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)]">
                  Verificando renovación en Stripe...
                </div>
              )}
              {renewBanner === 'paid' && (
                <div role="status" className="mb-4 p-3 rounded-lg bg-[var(--status-emerald-tint)] border border-[var(--border-featured)] text-xs font-medium text-[var(--status-emerald)]">
                  ✓ Renovación confirmada. La fecha de destacado de tu oferta ha sido extendida manteniendo la misma URL.
                </div>
              )}
              {renewBanner === 'unpaid' && (
                <div role="alert" className="mb-4 p-3 rounded-lg bg-[var(--status-amber-tint)] border border-[var(--border-featured)] text-xs text-[var(--status-amber)]">
                  No se pudo confirmar todavía el pago de la renovación en Stripe.
                </div>
              )}
              {errorMsg && (
                <div role="alert" className="mb-4 p-3 rounded-lg bg-[var(--status-danger-tint)] border border-[var(--border-subtle)] text-xs text-[var(--status-danger)]">
                  {errorMsg}
                </div>
              )}

              {jobs.length === 0 ? (
                <div className="text-center py-12 bg-[var(--bg-subtle)] rounded-xl border border-dashed border-[var(--border-strong)]">
                  <p className="text-sm text-[var(--text-primary)] font-medium">No se encontraron ofertas activas en la base de datos principal.</p>
                  <p className="text-xs text-[var(--text-muted)] mt-1">Las ofertas cargadas mediante patrocinio aparecerán aquí una vez activadas.</p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[var(--border-subtle)] font-mono text-[13px] font-semibold uppercase text-[var(--text-muted)] tracking-wider">
                        <th className="pb-3 pr-4">Título del puesto</th>
                        <th className="pb-3 px-4">Fecha Publicación</th>
                        <th className="pb-3 px-4 text-center">Estado / Destaque</th>
                        <th className="pb-3 px-4 text-right">Impresiones</th>
                        <th className="pb-3 px-4 text-right">Clics</th>
                        <th className="pb-3 pl-4 text-right">CTR</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)] text-sm text-[var(--text-secondary)]">
                      {jobs.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage).map((job) => {
                        const imp = job.impressions_count || 0;
                        const cli = job.clicks_count || 0;
                        const ctr = imp > 0 ? ((cli / imp) * 100).toFixed(2) : '0.00';
                        const jobSlug = getJobSlug({
                          id: job.id,
                          title: job.title,
                          title_es: job.title_es,
                          location: job.location || '',
                          company: job.company,
                        });
                        const expiresLabel = job.featured_expires_at
                          ? new Date(job.featured_expires_at).toLocaleDateString('es-ES', { day: '2-digit', month: 'short' })
                          : null;
                        return (
                          <tr key={job.id} className="hover:bg-[var(--bg-subtle)] transition-colors">
                            <td className="py-3.5 pr-4 font-medium text-[var(--text-primary)] max-w-xs">
                              <Link href={`/job/${jobSlug}`} className="hover:text-[var(--accent-primary)] hover:underline block truncate">
                                {job.title_es || job.title}
                              </Link>
                              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                                {!Boolean(job.is_featured) && Boolean(job.is_active) && (
                                  <button
                                    type="button"
                                    onClick={() => handleOneClickRenew(job.id, 'destacado_basico', 'boost')}
                                    disabled={renewingAction?.jobId === job.id}
                                    className="min-h-[32px] px-2.5 py-1 rounded-[var(--r-sm)] bg-[var(--status-amber-tint)] border border-[var(--border-featured)] font-mono text-[11px] font-medium text-[var(--status-amber)] hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-50"
                                  >
                                    {renewingAction?.jobId === job.id && renewingAction.kind === 'boost'
                                      ? 'Abriendo Stripe...'
                                      : 'Impulsar esta oferta ahora (9€ / 15 días) →'}
                                  </button>
                                )}
                                <select
                                  aria-label={`Plan de renovación para ${job.title_es || job.title}`}
                                  value={
                                    renewPlans[job.id] ||
                                    (['destacado_basico', 'destacado_pro', 'destacado_enterprise'].includes(String(job.plan || ''))
                                      ? String(job.plan)
                                      : 'destacado_pro')
                                  }
                                  onChange={(e) => setRenewPlans((prev) => ({ ...prev, [job.id]: e.target.value }))}
                                  className="min-h-[32px] px-2 py-1 rounded-[var(--r-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] font-mono text-[11px] text-[var(--text-primary)]"
                                >
                                  <option value="destacado_basico">Básico · 9€ (15d)</option>
                                  <option value="destacado_pro">Pro · 19€ (30d)</option>
                                  <option value="destacado_enterprise">Enterprise · 49€ (30d)</option>
                                </select>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleOneClickRenew(
                                      job.id,
                                      renewPlans[job.id] ||
                                        (['destacado_basico', 'destacado_pro', 'destacado_enterprise'].includes(String(job.plan || ''))
                                          ? String(job.plan)
                                          : 'destacado_pro'),
                                      'renew'
                                    )
                                  }
                                  disabled={renewingAction?.jobId === job.id}
                                  className="min-h-[32px] px-2.5 py-1 rounded-[var(--r-sm)] bg-[var(--accent-tint)] border border-[var(--border-accent)] font-mono text-[11px] font-medium text-[var(--accent-primary)] hover:bg-[var(--accent-primary)] hover:text-white transition-colors cursor-pointer disabled:opacity-50"
                                >
                                  {renewingAction?.jobId === job.id && renewingAction.kind === 'renew'
                                    ? 'Abriendo Stripe...'
                                    : 'Renovar 1 clic →'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleToggleJobStatus(job.id, !Boolean(job.is_active))}
                                  disabled={togglingJobId === job.id}
                                  className="min-h-[32px] px-2.5 py-1 rounded-[var(--r-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] font-mono text-[11px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] transition-colors cursor-pointer disabled:opacity-50"
                                >
                                  {togglingJobId === job.id
                                    ? 'Guardando...'
                                    : Boolean(job.is_active)
                                    ? 'Pausar / Cubierta'
                                    : 'Reactivar'}
                                </button>
                                <Link
                                  href={`/publicar-oferta?clone=${encodeURIComponent(job.id)}`}
                                  className="min-h-[32px] px-2.5 py-1 rounded-[var(--r-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] font-mono text-[11px] text-[var(--text-secondary)] hover:text-[var(--accent-primary)] inline-flex items-center"
                                >
                                  Duplicar oferta
                                </Link>
                              </div>
                            </td>
                            <td className="py-3.5 px-4 font-mono tabular-nums text-xs text-[var(--text-muted)]">
                              {new Date(job.created_at).toLocaleDateString('es-ES', { year: 'numeric', month: 'short', day: 'numeric' })}
                            </td>
                            <td className="py-3.5 px-4 text-center">
                              <div className="flex flex-col items-center gap-1">
                                <span className={`inline-flex items-center px-2 py-0.5 rounded-md font-mono text-[13px] font-medium border ${
                                  job.moderation_status === 'pending_ai' || job.moderation_status === 'flagged_ai'
                                    ? 'bg-[var(--status-amber-tint)] text-[var(--status-amber)] border-[var(--border-featured)]'
                                    : job.is_active
                                    ? 'bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] border-[var(--status-emerald)]/25'
                                    : 'bg-[var(--bg-subtle)] text-[var(--text-muted)] border-[var(--border-subtle)]'
                                }`}>
                                  {job.moderation_status === 'pending_ai'
                                    ? 'En revisión IA'
                                    : job.moderation_status === 'flagged_ai'
                                    ? 'Requiere revisión'
                                    : job.is_active
                                    ? 'Activa'
                                    : job.archived_reason === 'filled_by_recruiter'
                                    ? 'Cubierta'
                                    : 'Expirado'}
                                </span>
                                {(!job.is_featured || job.plan === 'basico') && (
                                  <span className="font-mono text-[11px] text-[var(--text-muted)]">
                                    Plan Básico (gratuito)
                                  </span>
                                )}
                                {Boolean(job.is_featured) && expiresLabel && (
                                  <span className="font-mono text-[11px] text-[var(--status-amber)]">
                                    Destacada hasta {expiresLabel}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-3.5 px-4 text-right font-mono tabular-nums text-xs text-[var(--text-primary)]">{imp.toLocaleString('es-ES')}</td>
                            <td className="py-3.5 px-4 text-right font-mono tabular-nums text-xs text-[var(--accent-primary)]">{cli.toLocaleString('es-ES')}</td>
                            <td className="py-3.5 pl-4 text-right font-mono tabular-nums font-semibold text-xs text-[var(--status-emerald)]">{ctr}%</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Controles de Paginación */}
              {jobs.length > itemsPerPage && (
                <div className="flex items-center justify-between mt-5 pt-4 border-t border-[var(--border-subtle)]">
                  <p className="font-mono text-xs text-[var(--text-muted)] tabular-nums">
                    Mostrando {(currentPage - 1) * itemsPerPage + 1}–{Math.min(currentPage * itemsPerPage, jobs.length)} de {jobs.length}
                  </p>
                  <div className="flex gap-2">
                    <button
                      onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                      disabled={currentPage === 1}
                      className="ui-card ui-btn-press px-3 py-1.5 rounded-lg text-xs font-medium disabled:opacity-50 text-[var(--text-primary)] cursor-pointer"
                    >
                      Anterior
                    </button>
                    <button
                      onClick={() => setCurrentPage(p => p + 1)}
                      disabled={currentPage >= Math.ceil(jobs.length / itemsPerPage)}
                      className="ui-card ui-btn-press px-3 py-1.5 rounded-lg text-xs font-medium disabled:opacity-50 text-[var(--text-primary)] cursor-pointer"
                    >
                      Siguiente
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Solicitudes Patrocinadas (Stripe) */}
            <div className="ui-card rounded-xl p-6 md:p-7">
              <h2 className="text-base sm:text-lg font-semibold text-[var(--text-primary)] mb-1">
                Historial de compras y planes patrocinados <span className="font-mono text-sm text-[var(--text-muted)]">({sponsoredJobs.length})</span>
              </h2>
              <p className="text-xs text-[var(--text-secondary)] mb-5">Estado de tus solicitudes de publicación destacada.</p>

              {sponsoredJobs.length === 0 ? (
                <div className="text-center py-8 bg-[var(--bg-subtle)] rounded-xl border border-dashed border-[var(--border-strong)] text-[var(--text-muted)] text-xs">
                  No tienes solicitudes de patrocinio cargadas.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[var(--border-subtle)] font-mono text-[13px] font-semibold uppercase text-[var(--text-muted)] tracking-wider">
                        <th className="pb-3 pr-4">Puesto Solicitado</th>
                        <th className="pb-3 px-4">Fecha Solicitud</th>
                        <th className="pb-3 px-4">Plan Adquirido</th>
                        <th className="pb-3 px-4 text-right">Estado</th>
                        <th className="pb-3 pl-4 text-right">Factura</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)] text-sm text-[var(--text-secondary)]">
                      {sponsoredJobs.map((sj) => (
                        <tr key={sj.id} className="hover:bg-[var(--bg-subtle)] transition-colors">
                          <td className="py-3.5 pr-4 font-medium text-[var(--text-primary)]">{sj.job_title}</td>
                          <td className="py-3.5 px-4 font-mono tabular-nums text-xs text-[var(--text-muted)]">
                            {new Date(sj.created_at).toLocaleDateString('es-ES', { year: 'numeric', month: 'short', day: 'numeric' })}
                          </td>
                          <td className="py-3.5 px-4 font-mono text-xs uppercase text-[var(--accent-primary)]">
                            {sj.plan.replace('_', ' ')}
                          </td>
                          <td className="py-3.5 px-4 text-right">
                            <span className={`inline-flex items-center px-2 py-0.5 rounded-md font-mono text-[13px] font-medium border ${
                              sj.status === 'aprobado'
                                ? 'bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] border-[var(--status-emerald)]/25'
                                : 'bg-[var(--status-amber-tint)] text-[var(--status-amber)] border-[var(--border-featured)]'
                            }`}>
                              {sj.status}
                            </span>
                          </td>
                          <td className="py-3.5 pl-4 text-right">
                            {sj.status === 'aprobado' && sj.stripe_session_id && sj.stripe_session_id.startsWith('cs_') ? (
                              <a
                                href={`/api/recruiter/invoice?session_id=${encodeURIComponent(sj.stripe_session_id)}&redirect=1`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center px-2.5 py-1 rounded-[var(--r-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] font-mono text-[11px] font-medium text-[var(--accent-primary)] hover:border-[var(--accent-primary)]"
                              >
                                Factura PDF ↓
                              </a>
                            ) : (
                              <span className="font-mono text-[11px] text-[var(--text-muted)]">—</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* CTA to post new jobs */}
            <div className="bg-[#090C10] text-white border border-white/[0.08] rounded-xl p-6 sm:p-7 flex flex-col md:flex-row justify-between items-center gap-5">
              <div>
                <h3 className="text-lg font-semibold mb-1 text-white">¿Necesitas contratar más desarrolladores?</h3>
                <p className="text-slate-400 text-xs max-w-lg leading-relaxed">
                  Publica tus nuevas ofertas de empleo IT y destácalas en las tecnologías con más tráfico para recibir más clics.
                </p>
              </div>
              <Link
                href="/publicar-oferta"
                className="ui-btn-press shrink-0 bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-white font-medium px-5 py-2.5 rounded-lg text-xs sm:text-sm transition-colors"
              >
                Publicar Nueva Oferta →
              </Link>
            </div>

          </div>
        )}
      </div>
    </main>
  );
}

export default function EmpresaDashboardPage() {
  return (
    <Suspense fallback={
      <main className="min-h-screen bg-[var(--bg-canvas)] flex flex-col items-center justify-center py-16 gap-3">
        <div className="w-8 h-8 border-2 border-[var(--border-subtle)] border-t-[var(--accent-primary)] rounded-full animate-spin" />
        <p className="text-xs font-mono text-[var(--text-muted)]">Cargando panel de reclutador...</p>
      </main>
    }>
      <EmpresaDashboardContent />
    </Suspense>
  );
}
