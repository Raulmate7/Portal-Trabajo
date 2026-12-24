'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';

type RangeKey = 'today' | '7d' | '14d' | '30d' | '90d';
type TabKey = 'traffic' | 'content' | 'funnels' | 'payments';

interface MetricasPayload {
  range: RangeKey;
  routeGroup: string;
  kpis: {
    views: number;
    prevViews: number;
    uniques: number;
    applyClicks: number;
    grossEur: number;
    feesEur: number;
    netEur: number;
    txCount: number;
    refundsCount: number;
    activeJobs: number;
    activeSubscribers: number;
    newSubscribers: number;
  };
  funnels: {
    jobViews: number;
    applyClicks: number;
    applyRatePct: number;
    monetizationViews: number;
    checkoutStarts: number;
    paidOrders: number;
  };
  dailySeries: Array<{ date: string; views: number; uniques: number; applyClicks: number }>;
  topPages: Array<{ path: string; routeGroup: string; views: number; uniques: number; applyClicks: number }>;
  topSources: Array<{ source: string; views: number; uniques: number }>;
  devices: Array<{ device: string; views: number }>;
  topSearches: Array<{ query: string; searches: number; zeroResults: number }>;
  zeroResultGaps: Array<{ query: string; searches: number; zeroResults: number }>;
  gscTopPosts: Array<{
    slug: string;
    title: string;
    post_type: string;
    views_count: number;
    cta_clicks_count: number;
    gsc_impressions_28d: number;
    gsc_clicks_28d: number;
    gsc_position_28d: string | number | null;
  }>;
  ledgerByProduct: Array<{
    provider: string;
    productLine: string;
    txCount: number;
    grossEur: number;
    netEur: number;
  }>;
  ledgerRows: Array<{
    id: number;
    provider: string;
    productLine: string;
    grossEur: number;
    feeEur: number;
    netEur: number;
    currency: string;
    status: string;
    occurredAt: string;
  }>;
}

const ROUTE_GROUP_OPTIONS = [
  { key: 'all', label: 'Todas las secciones' },
  { key: 'home', label: 'Portada (home)' },
  { key: 'job', label: 'Ofertas' },
  { key: 'companies', label: 'Empresas' },
  { key: 'pseo_jobs', label: 'pSEO Empleo' },
  { key: 'editorial', label: 'Blog y Noticias' },
  { key: 'salaries', label: 'Salarios' },
  { key: 'glossary', label: 'Glosario' },
  { key: 'resources', label: 'Recursos y Herramientas' },
  { key: 'monetization', label: 'Monetización' },
  { key: 'other', label: 'Otras' },
];

const RANGE_OPTIONS: Array<{ key: RangeKey; label: string }> = [
  { key: 'today', label: 'Hoy' },
  { key: '7d', label: '7d' },
  { key: '14d', label: '14d' },
  { key: '30d', label: '30d' },
  { key: '90d', label: '90d' },
];

export default function MetricasClient() {
  const [range, setRange] = useState<RangeKey>('14d');
  const [routeGroup, setRouteGroup] = useState<string>('all');
  const [tab, setTab] = useState<TabKey>('traffic');
  const [data, setData] = useState<MetricasPayload | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string>('');
  const [toast, setToast] = useState<string>('');

  // Formulario apunte manual (AdSense / Afiliados / Otros)
  const [provider, setProvider] = useState<'adsense' | 'affiliate' | 'manual' | 'stripe'>('adsense');
  const [productLine, setProductLine] = useState<
    | 'adsense'
    | 'affiliate'
    | 'sponsored_job'
    | 'newsletter_sponsor'
    | 'display_sponsor'
    | 'market_report'
    | 'premium_candidate'
    | 'other'
  >('adsense');
  const [amountEur, setAmountEur] = useState<string>('');
  const [feeEur, setFeeEur] = useState<string>('0');
  const [occurredDate, setOccurredDate] = useState<string>('');
  const [note, setNote] = useState<string>('');
  const [savingLedger, setSavingLedger] = useState<boolean>(false);

  const loadData = useCallback(async (fresh = false) => {
    setLoading(true);
    setError('');
    try {
      const freshParam = fresh ? '&fresh=1' : '';
      const res = await fetch(
        `/api/admin/metricas?range=${encodeURIComponent(range)}&routeGroup=${encodeURIComponent(routeGroup)}${freshParam}`,
        { cache: 'no-store' }
      );
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const json = (await res.json()) as MetricasPayload;
      setData(json);
    } catch {
      setError('No se pudieron cargar las métricas privadas.');
    } finally {
      setLoading(false);
    }
  }, [range, routeGroup]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const downloadCsv = async (exportType: 'csv_pages' | 'csv_ledger') => {
    setToast('');
    const url =
      exportType === 'csv_pages'
        ? `/api/admin/metricas?range=${encodeURIComponent(range)}&routeGroup=${encodeURIComponent(routeGroup)}&export=csv_pages`
        : `/api/admin/metricas?range=${encodeURIComponent(range)}&export=csv_ledger`;
    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (res.status === 401) {
        setToast('Sesión expirada. Redirigiendo a /admin...');
        window.location.href = '/admin';
        return;
      }
      if (res.status === 429) {
        setToast('Demasiadas descargas seguidas. Espera unos segundos e inténtalo de nuevo.');
        return;
      }
      if (!res.ok) {
        setToast(`No se pudo exportar el CSV (HTTP ${res.status}).`);
        return;
      }
      const blob = await res.blob();
      const dlUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = dlUrl;
      a.download =
        exportType === 'csv_pages'
          ? `portalempleoit_paginas_${range}_${routeGroup}.csv`
          : `portalempleoit_pagos_${range}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(dlUrl);
      if (res.headers.get('x-export-truncated') === 'true') {
        setToast('Aviso: La exportación se ha limitado a los primeros 2.000 registros del rango.');
      }
    } catch {
      setToast('Error de red al descargar el CSV.');
    }
  };

  const handleManualLedgerSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const numAmount = Number(amountEur.replace(',', '.'));
    const numFee = Number((feeEur || '0').replace(',', '.'));
    if (!Number.isFinite(numAmount)) {
      setToast('Importe inválido.');
      return;
    }

    setSavingLedger(true);
    setToast('');
    try {
      const res = await fetch('/api/admin/metricas/ledger', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider,
          productLine,
          amountEur: numAmount,
          feeEur: Number.isFinite(numFee) ? numFee : 0,
          status: numAmount < 0 ? 'refunded' : 'succeeded',
          occurredDate: occurredDate || undefined,
          note: note.trim() || undefined,
        }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || 'Error guardando apunte');
      }
      setAmountEur('');
      setFeeEur('0');
      setNote('');
      setToast('Apunte guardado en payments_ledger.');
      await loadData(true);
    } catch (err: any) {
      setToast(err?.message || 'No se pudo guardar el apunte.');
    } finally {
      setSavingLedger(false);
    }
  };

  const viewsDeltaPct = useMemo(() => {
    if (!data) return null;
    const { views, prevViews } = data.kpis;
    if (!prevViews) return null;
    return Math.round(((views - prevViews) / prevViews) * 100);
  }, [data]);

  const maxChartViews = useMemo(() => {
    if (!data?.dailySeries?.length) return 1;
    return Math.max(1, ...data.dailySeries.map((d) => d.views));
  }, [data]);

  return (
    <main className="min-h-dvh bg-[var(--bg-canvas)] text-[var(--text-primary)] p-4 sm:p-6 md:p-10">
      <div className="wrap space-y-6">
        {/* Cabecera */}
        <header className="ledger-card bg-[var(--bg-surface)] p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1">
            <span className="font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--accent-primary)]">
              Analítica Privada · Sin Cookies · Sin PII
            </span>
            <h1 className="text-2xl sm:text-3xl font-medium tracking-tight">Métricas, Contenidos y Pagos</h1>
            <p className="text-[14px] text-[var(--text-secondary)]">
              Datos propios de visitas, búsquedas, clics en Aplicar, Search Console y libro contable Stripe/AdSense.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-[var(--r-md)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)] p-1">
              {RANGE_OPTIONS.map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setRange(opt.key)}
                  className={`min-h-[40px] px-3 rounded-[var(--r-sm)] text-[13px] font-medium cursor-pointer transition-colors ${
                    range === opt.key
                      ? 'bg-[var(--bg-surface)] text-[var(--accent-primary)] shadow-sm'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => void loadData()}
              className="btn-secondary min-h-[44px] px-3.5 text-[13px] cursor-pointer"
            >
              ↻ Actualizar
            </button>
            <Link href="/admin/oficina" className="btn-secondary min-h-[44px] px-4 inline-flex items-center text-[13px]">
              🏢 La Oficina
            </Link>
            <Link href="/admin" className="btn-secondary min-h-[44px] px-4 inline-flex items-center text-[13px]">
              ← Panel Admin
            </Link>
          </div>
        </header>

        {error && (
          <div role="alert" className="ledger-card p-4 bg-[var(--status-danger-tint)] text-[var(--status-danger)] text-[14px]">
            {error}
          </div>
        )}

        {toast && (
          <div role="status" className="ledger-card p-3.5 bg-[var(--accent-tint)] border-[var(--accent-primary)] text-[14px] font-medium">
            {toast}
          </div>
        )}

        {/* KPIs principales */}
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="ledger-card p-5 space-y-2">
            <span className="font-mono text-[12px] uppercase text-[var(--text-muted)]">Visitas Humanas</span>
            <div className="flex items-baseline gap-2.5">
              <p className="text-3xl font-mono tabular-nums font-medium">
                {loading && !data ? '—' : (data?.kpis.views || 0).toLocaleString('es-ES')}
              </p>
              {viewsDeltaPct !== null && (
                <span
                  className={`font-mono text-[12px] px-2 py-0.5 rounded-[var(--r-sm)] ${
                    viewsDeltaPct >= 0
                      ? 'bg-[var(--status-emerald-tint)] text-[var(--status-emerald)]'
                      : 'bg-[var(--status-amber-tint)] text-[var(--status-amber)]'
                  }`}
                >
                  {viewsDeltaPct >= 0 ? `+${viewsDeltaPct}%` : `${viewsDeltaPct}%`}
                </span>
              )}
            </div>
            <p className="text-[12px] text-[var(--text-secondary)]">
              {(data?.kpis.uniques || 0).toLocaleString('es-ES')} únicos diarios acumulados
            </p>
          </div>

          <div className="ledger-card p-5 space-y-2">
            <span className="font-mono text-[12px] uppercase text-[var(--text-muted)]">Clics en Aplicar</span>
            <p className="text-3xl font-mono tabular-nums font-medium text-[var(--accent-primary)]">
              {loading && !data ? '—' : (data?.kpis.applyClicks || 0).toLocaleString('es-ES')}
            </p>
            <p className="text-[12px] text-[var(--text-secondary)]">
              Ratio sobre ofertas vistas: {data?.funnels.applyRatePct ?? 0} %
            </p>
          </div>

          <div className="ledger-card p-5 space-y-2">
            <span className="font-mono text-[12px] uppercase text-[var(--text-muted)]">Ingresos Netos ({range})</span>
            <p className="text-3xl font-mono tabular-nums font-medium text-[var(--status-emerald)]">
              {loading && !data
                ? '—'
                : `${(data?.kpis.netEur || 0).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`}
            </p>
            <p className="text-[12px] text-[var(--text-secondary)]">
              Bruto {(data?.kpis.grossEur || 0).toFixed(2)} € · {data?.kpis.txCount || 0} cobros
            </p>
          </div>

          <div className="ledger-card p-5 space-y-2">
            <span className="font-mono text-[12px] uppercase text-[var(--text-muted)]">Base Activa</span>
            <p className="text-3xl font-mono tabular-nums font-medium">
              {loading && !data ? '—' : (data?.kpis.activeJobs || 0).toLocaleString('es-ES')}
            </p>
            <p className="text-[12px] text-[var(--text-secondary)]">
              Ofertas activas · {(data?.kpis.activeSubscribers || 0).toLocaleString('es-ES')} suscriptores (+{data?.kpis.newSubscribers || 0})
            </p>
          </div>
        </section>

        {/* Navegación por pestañas */}
        <div className="flex flex-wrap gap-2">
          {(
            [
              ['traffic', '📈 Tráfico y Fuentes'],
              ['content', '🔥 Lo Más Visto + GSC'],
              ['funnels', '🔎 Búsquedas y Embudos'],
              ['payments', '💳 Pagos e Ingresos'],
            ] as Array<[TabKey, string]>
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`min-h-[44px] px-4 rounded-[var(--r-md)] border text-[14px] font-medium cursor-pointer transition-colors ${
                tab === key
                  ? 'bg-[var(--accent-primary)] border-[var(--accent-primary)] text-white'
                  : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* TAB 1: TRÁFICO */}
        {tab === 'traffic' && (
          <div className="space-y-6">
            <section className="ledger-card p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-medium">Evolución Diaria de Visitas</h2>
                <span className="font-mono text-[12px] text-[var(--text-muted)]">
                  {data?.dailySeries.length || 0} días con actividad
                </span>
              </div>

              {!data?.dailySeries.length ? (
                <p className="text-sm text-[var(--text-secondary)] py-6 text-center">
                  Todavía no hay datos en este intervalo.
                </p>
              ) : (
                <div className="space-y-2">
                  <div className="w-full overflow-x-auto pb-2">
                    <div className="min-w-[520px] h-48 flex items-end gap-1.5 px-2 pt-4 border-b border-[var(--border-subtle)]">
                      {data.dailySeries.map((pt) => {
                        const pct = Math.max(4, Math.round((pt.views / maxChartViews) * 100));
                        return (
                          <div key={pt.date} className="flex-1 flex flex-col items-center gap-1 group h-full justify-end">
                            <span className="font-mono text-[11px] text-[var(--text-muted)] opacity-0 group-hover:opacity-100 transition-opacity">
                              {pt.views}
                            </span>
                            <div
                              title={`${pt.date}: ${pt.views} vistas · ${pt.uniques} únicos · ${pt.applyClicks} aplicar`}
                              style={{ height: `${pct}%` }}
                              className="w-full max-w-[34px] rounded-t-[4px] bg-[var(--accent-primary)]/85 hover:bg-[var(--accent-primary)] transition-all"
                            />
                            <span className="font-mono text-[10px] text-[var(--text-muted)]">
                              {pt.date.slice(5)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </section>

            <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="ledger-card p-5 space-y-3">
                <h3 className="font-medium text-base">Fuentes de Adquisición</h3>
                <div className="space-y-2">
                  {(data?.topSources || []).map((s) => (
                    <div key={s.source} className="flex items-center justify-between text-[14px] py-1.5 border-b border-[var(--border-subtle)] last:border-0">
                      <span className="font-mono text-[13px] truncate pr-2">{s.source || 'direct'}</span>
                      <span className="font-mono tabular-nums text-[var(--text-secondary)]">
                        {s.views.toLocaleString('es-ES')} vistas · {s.uniques.toLocaleString('es-ES')} ún.
                      </span>
                    </div>
                  ))}
                  {!data?.topSources.length && <p className="text-sm text-[var(--text-muted)]">Sin datos de fuentes aún.</p>}
                </div>
              </div>

              <div className="ledger-card p-5 space-y-3">
                <h3 className="font-medium text-base">Dispositivos</h3>
                <div className="space-y-2.5">
                  {(data?.devices || []).map((d) => {
                    const totalDev = Math.max(1, (data?.devices || []).reduce((a, b) => a + b.views, 0));
                    const pct = Math.round((d.views / totalDev) * 100);
                    return (
                      <div key={d.device} className="space-y-1">
                        <div className="flex justify-between text-[13px]">
                          <span className="capitalize font-medium">{d.device}</span>
                          <span className="font-mono tabular-nums text-[var(--text-secondary)]">
                            {d.views.toLocaleString('es-ES')} ({pct}%)
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-[var(--bg-subtle)] overflow-hidden">
                          <div className="h-full bg-[var(--accent-primary)]" style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    );
                  })}
                  {!data?.devices.length && <p className="text-sm text-[var(--text-muted)]">Sin datos de dispositivos aún.</p>}
                </div>
              </div>
            </section>
          </div>
        )}

        {/* TAB 2: LO MÁS VISTO */}
        {tab === 'content' && (
          <div className="space-y-6">
            <section className="ledger-card p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-medium">Páginas Más Vistas</h2>
                  <select
                    aria-label="Filtrar por sección"
                    value={routeGroup}
                    onChange={(e) => setRouteGroup(e.target.value)}
                    className="min-h-[40px] px-3 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[13px]"
                  >
                    {ROUTE_GROUP_OPTIONS.map((o) => (
                      <option key={o.key} value={o.key}>{o.label}</option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  onClick={() => void downloadCsv('csv_pages')}
                  className="btn-secondary min-h-[44px] px-3.5 inline-flex items-center text-[13px] cursor-pointer"
                >
                  ⬇ Exportar CSV
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-[13px]">
                  <thead>
                    <tr className="border-b border-[var(--border-subtle)] text-[var(--text-muted)] font-mono text-[12px]">
                      <th className="py-2 pr-3">Ruta</th>
                      <th className="py-2 pr-3">Sección</th>
                      <th className="py-2 pr-3 text-right">Vistas</th>
                      <th className="py-2 pr-3 text-right">Únicos</th>
                      <th className="py-2 text-right">Clics Aplicar</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(data?.topPages || []).map((row) => (
                      <tr key={row.path} className="border-b border-[var(--border-subtle)]/60 last:border-0">
                        <td className="py-2 pr-3 font-mono text-[12px] max-w-[260px] sm:max-w-[420px] truncate">{row.path}</td>
                        <td className="py-2 pr-3 text-[var(--text-secondary)]">{row.routeGroup}</td>
                        <td className="py-2 pr-3 text-right font-mono tabular-nums font-medium">{row.views.toLocaleString('es-ES')}</td>
                        <td className="py-2 pr-3 text-right font-mono tabular-nums text-[var(--text-secondary)]">{row.uniques.toLocaleString('es-ES')}</td>
                        <td className="py-2 text-right font-mono tabular-nums text-[var(--accent-primary)]">{row.applyClicks}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="ledger-card p-5 sm:p-6 space-y-3">
              <h3 className="text-base font-medium">Artículos y Noticias + Google Search Console (28d)</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[13px]">
                  <thead>
                    <tr className="border-b border-[var(--border-subtle)] text-[var(--text-muted)] font-mono text-[12px]">
                      <th className="py-2 pr-3">Título</th>
                      <th className="py-2 pr-3 text-right">Lecturas</th>
                      <th className="py-2 pr-3 text-right">CTAs</th>
                      <th className="py-2 pr-3 text-right">Impresiones GSC</th>
                      <th className="py-2 pr-3 text-right">Clics GSC</th>
                      <th className="py-2 text-right">Pos.</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(data?.gscTopPosts || []).map((post) => (
                      <tr key={post.slug} className="border-b border-[var(--border-subtle)]/60 last:border-0">
                        <td className="py-2 pr-3 max-w-[340px] truncate">{post.title}</td>
                        <td className="py-2 pr-3 text-right font-mono tabular-nums">{post.views_count}</td>
                        <td className="py-2 pr-3 text-right font-mono tabular-nums">{post.cta_clicks_count}</td>
                        <td className="py-2 pr-3 text-right font-mono tabular-nums">{post.gsc_impressions_28d}</td>
                        <td className="py-2 pr-3 text-right font-mono tabular-nums text-[var(--status-emerald)]">{post.gsc_clicks_28d}</td>
                        <td className="py-2 text-right font-mono tabular-nums">{post.gsc_position_28d ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}

        {/* TAB 3: BÚSQUEDAS Y EMBUDOS */}
        {tab === 'funnels' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="ledger-card p-5 space-y-3">
              <h2 className="text-base font-medium">Búsquedas Más Frecuentes</h2>
              <div className="space-y-2">
                {(data?.topSearches || []).map((s) => (
                  <div key={s.query} className="flex items-center justify-between text-[13px] py-1.5 border-b border-[var(--border-subtle)] last:border-0">
                    <span className="font-mono">{s.query}</span>
                    <span className="font-mono tabular-nums text-[var(--text-secondary)]">
                      {s.searches} búsquedas {s.zeroResults > 0 ? `· ${s.zeroResults} sin oferta` : ''}
                    </span>
                  </div>
                ))}
                {!data?.topSearches.length && <p className="text-sm text-[var(--text-muted)]">Sin búsquedas registradas todavía.</p>}
              </div>
            </section>

            <section className="space-y-6">
              <div className="ledger-card p-5 space-y-3 border-[var(--status-amber)]/40">
                <h2 className="text-base font-medium">Huecos Sin Resultados (Oportunidades SEO/Scraping)</h2>
                <div className="space-y-2">
                  {(data?.zeroResultGaps || []).map((g) => (
                    <div key={g.query} className="flex items-center justify-between text-[13px] py-1 border-b border-[var(--border-subtle)] last:border-0">
                      <span className="font-mono text-[var(--status-amber)]">{g.query}</span>
                      <span className="font-mono tabular-nums">{g.zeroResults} fallos / {g.searches}</span>
                    </div>
                  ))}
                  {!data?.zeroResultGaps.length && (
                    <p className="text-sm text-[var(--text-muted)]">Ninguna búsqueda fallida detectada en este rango.</p>
                  )}
                </div>
              </div>

              <div className="ledger-card p-5 space-y-2">
                <h3 className="text-base font-medium">Resumen de Embudos</h3>
                <p className="text-[13px] text-[var(--text-secondary)]">
                  • Ofertas vistas: <strong className="font-mono text-[var(--text-primary)]">{data?.funnels.jobViews || 0}</strong> → Clics Aplicar:{' '}
                  <strong className="font-mono text-[var(--accent-primary)]">{data?.funnels.applyClicks || 0}</strong> ({data?.funnels.applyRatePct || 0}%)
                </p>
                <p className="text-[13px] text-[var(--text-secondary)]">
                  • Páginas de monetización vistas: <strong className="font-mono text-[var(--text-primary)]">{data?.funnels.monetizationViews || 0}</strong> → Checkouts ({range}):{' '}
                  <strong className="font-mono">{data?.funnels.checkoutStarts || 0}</strong> → Pagos confirmados:{' '}
                  <strong className="font-mono text-[var(--status-emerald)]">{data?.funnels.paidOrders || 0}</strong>
                </p>
              </div>
            </section>
          </div>
        )}

        {/* TAB 4: PAGOS E INGRESOS */}
        {tab === 'payments' && (
          <div className="space-y-6">
            <section className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="ledger-card p-5 space-y-3 lg:col-span-1">
                <h2 className="text-base font-medium">Añadir Ingreso Externo / Ajuste</h2>
                <p className="text-[12px] text-[var(--text-secondary)]">
                  Los cobros de Stripe entran solos vía webhook. Usa este bloque para registrar AdSense, afiliados o ajustes manuales.
                </p>
                <form onSubmit={handleManualLedgerSubmit} className="space-y-3">
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      aria-label="Proveedor"
                      value={provider}
                      onChange={(e) => setProvider(e.target.value as any)}
                      className="min-h-[44px] px-3 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[13px]"
                    >
                      <option value="adsense">AdSense</option>
                      <option value="affiliate">Afiliados</option>
                      <option value="manual">Manual</option>
                      <option value="stripe">Stripe</option>
                    </select>
                    <select
                      aria-label="Línea de producto"
                      value={productLine}
                      onChange={(e) => setProductLine(e.target.value as any)}
                      className="min-h-[44px] px-3 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[13px]"
                    >
                      <option value="adsense">AdSense</option>
                      <option value="affiliate">Afiliados</option>
                      <option value="sponsored_job">Oferta patrocinada</option>
                      <option value="newsletter_sponsor">Sponsor newsletter</option>
                      <option value="display_sponsor">Banner Display</option>
                      <option value="market_report">Informe mercado</option>
                      <option value="premium_candidate">Candidato premium</option>
                      <option value="other">Otro</option>
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="number"
                      step="0.01"
                      required
                      placeholder="Bruto EUR (ej: 24.50)"
                      value={amountEur}
                      onChange={(e) => setAmountEur(e.target.value)}
                      className="min-h-[44px] px-3 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[16px]"
                    />
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="Comisión EUR"
                      value={feeEur}
                      onChange={(e) => setFeeEur(e.target.value)}
                      className="min-h-[44px] px-3 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[16px]"
                    />
                  </div>

                  <input
                    type="date"
                    value={occurredDate}
                    onChange={(e) => setOccurredDate(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[16px]"
                  />

                  <input
                    type="text"
                    maxLength={180}
                    placeholder="Nota breve (ej: AdSense Noviembre)"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[16px]"
                  />

                  <button
                    type="submit"
                    disabled={savingLedger}
                    className="btn-primary w-full min-h-[44px] text-[14px] cursor-pointer disabled:opacity-50"
                  >
                    {savingLedger ? 'Guardando...' : 'Registrar apunte'}
                  </button>
                </form>
              </div>

              <div className="ledger-card p-5 space-y-4 lg:col-span-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-medium">Libro Contable (`payments_ledger`)</h2>
                  <button
                    type="button"
                    onClick={() => void downloadCsv('csv_ledger')}
                    className="btn-secondary min-h-[44px] px-3.5 inline-flex items-center text-[13px] cursor-pointer"
                  >
                    ⬇ Exportar CSV Fiscal
                  </button>
                </div>

                {Boolean(data?.ledgerByProduct.length) && (
                  <div className="flex flex-wrap gap-2">
                    {data?.ledgerByProduct.map((b) => (
                      <span
                        key={`${b.provider}-${b.productLine}`}
                        className="font-mono text-[12px] px-2.5 py-1 rounded-[var(--r-sm)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)]"
                      >
                        {b.provider}/{b.productLine}: <strong>{b.netEur.toFixed(2)} €</strong> ({b.txCount})
                      </span>
                    ))}
                  </div>
                )}

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-[13px]">
                    <thead>
                      <tr className="border-b border-[var(--border-subtle)] text-[var(--text-muted)] font-mono text-[12px]">
                        <th className="py-2 pr-3">Fecha</th>
                        <th className="py-2 pr-3">Proveedor / Producto</th>
                        <th className="py-2 pr-3">Estado</th>
                        <th className="py-2 pr-3 text-right">Bruto</th>
                        <th className="py-2 pr-3 text-right">Comisión</th>
                        <th className="py-2 text-right">Neto</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(data?.ledgerRows || []).map((tx) => (
                        <tr key={tx.id} className="border-b border-[var(--border-subtle)]/60 last:border-0">
                          <td className="py-2 pr-3 font-mono text-[12px]">
                            {String(tx.occurredAt || '').slice(0, 10)}
                          </td>
                          <td className="py-2 pr-3 font-mono text-[12px]">{tx.provider}/{tx.productLine}</td>
                          <td className="py-2 pr-3">{tx.status}</td>
                          <td className="py-2 pr-3 text-right font-mono tabular-nums">{tx.grossEur.toFixed(2)} €</td>
                          <td className="py-2 pr-3 text-right font-mono tabular-nums text-[var(--text-muted)]">{tx.feeEur.toFixed(2)} €</td>
                          <td className="py-2 text-right font-mono tabular-nums font-medium text-[var(--status-emerald)]">
                            {tx.netEur.toFixed(2)} €
                          </td>
                        </tr>
                      ))}
                      {!data?.ledgerRows.length && (
                        <tr>
                          <td colSpan={6} className="py-6 text-center text-[var(--text-muted)]">
                            Aún no hay movimientos registrados en payments_ledger.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>
          </div>
        )}
      </div>
    </main>
  );
}
