'use client';

import { useState, useEffect, useCallback } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import type { OficinaPayload, AgentRecord, AgentRunRecord } from './types';
import { getSafeRedirectUrl } from '@/lib/urlSafety';

const OficinaPixelScene = dynamic(() => import('./OficinaPixelScene'), {
  ssr: false,
  loading: () => (
    <div className="ledger-card p-10 text-center font-mono text-[14px] text-[var(--text-muted)]">
      Cargando escena Pixel-Art de La Oficina...
    </div>
  ),
});

function formatStatusBadge(agent: AgentRecord): { label: string; cls: string } {
  if (!agent.is_enabled) {
    return {
      label: 'Pausado (Kill-Switch)',
      cls: 'bg-[var(--status-amber-tint)] text-[var(--status-amber)] border-[var(--border-subtle)]',
    };
  }
  switch (agent.status) {
    case 'running':
      return {
        label: 'Trabajando',
        cls: 'bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] border-[var(--border-featured)]',
      };
    case 'sleeping':
      return {
        label: 'Modo silencioso',
        cls: 'bg-[var(--accent-tint)] text-[var(--accent-primary)] border-[var(--border-subtle)]',
      };
    case 'error':
    case 'paused':
      return {
        label: agent.status === 'error' ? 'Alerta' : 'Circuit Breaker',
        cls: 'bg-[var(--status-danger-tint)] text-[var(--status-danger)] border-[var(--border-subtle)]',
      };
    default:
      return {
        label: 'En espera',
        cls: 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] border-[var(--border-subtle)]',
      };
  }
}

const madridDateTimeFmt = new Intl.DateTimeFormat('es-ES', {
  timeZone: 'Europe/Madrid',
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

function formatMadridTimestamp(raw: string | null | undefined): string {
  if (!raw) return '—';
  const normalized = raw.includes('T') ? raw : `${raw.replace(' ', 'T')}Z`;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return String(raw).slice(0, 16);
  return madridDateTimeFmt.format(d);
}

export default function OficinaClient({ initialData }: { initialData: OficinaPayload | null }) {
  const [data, setData] = useState<OficinaPayload | null>(initialData);
  const [viewMode, setViewMode] = useState<'ops' | 'pixel'>('ops');
  const [selectedAgentKey, setSelectedAgentKey] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; isError: boolean } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [severityFilter, setSeverityFilter] = useState<'all' | 'critical_p0' | 'error' | 'warn'>('all');
  const [eventSearch, setEventSearch] = useState<string>('');

  const refreshData = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/oficina', { cache: 'no-store' });
      if (!res.ok) {
        if (res.status === 401) {
          setLoadError('Tu sesión administrativa ha caducado. Recarga o vuelve a iniciar sesión.');
        } else {
          setLoadError(`Error al actualizar La Oficina (HTTP ${res.status}).`);
        }
        return;
      }
      const json = await res.json();
      setLoadError(null);
      setData(json);
    } catch {
      setLoadError('Sin conexión temporal con la API de La Oficina.');
    }
  }, []);

  useEffect(() => {
    refreshData();
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      refreshData();
    }, 6000);
    const onVisibility = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        refreshData();
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibility);
    }
    return () => {
      clearInterval(timer);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibility);
      }
    };
  }, [refreshData]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedAgentKey(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const triggerAction = async (payload: Record<string, any>, busyId: string) => {
    setBusyKey(busyId);
    setToast(null);
    try {
      const res = await fetch('/api/admin/oficina/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setToast({
          text: json.error || json.message || `No se pudo aplicar la acción (HTTP ${res.status}).`,
          isError: true,
        });
        return;
      }
      setToast({
        text: json.message || 'Acción aplicada.',
        isError: false,
      });
      await refreshData();
    } catch {
      setToast({
        text: 'Error de conexión al ejecutar la acción.',
        isError: true,
      });
    } finally {
      setBusyKey(null);
    }
  };

  const triggerRunNow = async (agent: AgentRecord, busyId: string) => {
    if (!agent.is_enabled) {
      setToast({
        text: `El agente ${agent.display_name} está pausado (kill-switch activo). Reactívalo antes de ejecutarlo.`,
        isError: true,
      });
      return;
    }
    if (agent.agent_key === 'messenger' && typeof window !== 'undefined') {
      const ok = window.confirm(
        '¿Ejecutar messenger manualmente ahora? Procesará la cola de Telegram Admin (sin emails masivos genéricos).'
      );
      if (!ok) return;
    }
    await triggerAction({ action: 'run_now', agentKey: agent.agent_key }, busyId);
  };

  const selectedAgent = data?.agents.find((a) => a.agent_key === selectedAgentKey) || null;
  const selectedAgentRuns: AgentRunRecord[] = (data?.recentRuns || []).filter(
    (r) => r.agent_key === selectedAgentKey
  );
  const allReviewEvents = (data?.events || []).filter(
    (ev) => Boolean(ev.requires_human_review) && ev.review_status === 'pending'
  );
  const normalizedSearch = eventSearch.trim().toLowerCase();
  const reviewEvents = allReviewEvents.filter((ev) => {
    if (severityFilter !== 'all' && ev.severity !== severityFilter) return false;
    if (!normalizedSearch) return true;
    return (
      String(ev.title || '').toLowerCase().includes(normalizedSearch) ||
      String(ev.agent_key || '').toLowerCase().includes(normalizedSearch) ||
      String(ev.event_type || '').toLowerCase().includes(normalizedSearch)
    );
  });

  const health = data?.systemHealth;

  return (
    <main className="min-h-dvh bg-[var(--bg-canvas)] text-[var(--text-primary)] p-4 sm:p-6 md:p-10">
      <div className="wrap space-y-6">
        {/* Cabecera + Selector de Vista */}
        <header className="ledger-card bg-[var(--bg-surface)] p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1">
            <span className="font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--accent-primary)]">
              Oficina Autónoma 24/7
            </span>
            <h1 className="text-2xl sm:text-3xl font-medium tracking-tight">La Oficina — Control SRE y SEO</h1>
            <p className="text-[14px] text-[var(--text-secondary)]">
              Estado en vivo de los 16 agentes, presupuesto 0,00 €, cuarentena IA y Pixel-Art en tiempo real.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="inline-flex rounded-[var(--r-md)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)] p-1">
              <button
                type="button"
                onClick={() => setViewMode('ops')}
                className={`min-h-[44px] px-4 rounded-[var(--r-sm)] text-[14px] font-medium cursor-pointer transition-colors ${
                  viewMode === 'ops'
                    ? 'bg-[var(--bg-surface)] text-[var(--accent-primary)] shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                Mando Operativo
              </button>
              <button
                type="button"
                onClick={() => setViewMode('pixel')}
                className={`min-h-[44px] px-4 rounded-[var(--r-sm)] text-[14px] font-medium cursor-pointer transition-colors ${
                  viewMode === 'pixel'
                    ? 'bg-[var(--bg-surface)] text-[var(--accent-primary)] shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                La Oficina Pixel-Art
              </button>
            </div>
            <Link
              href="/admin/seguridad-legal"
              className="btn-secondary min-h-[44px] px-4 inline-flex items-center text-[14px]"
            >
              🛡️ Seguridad y Legal
            </Link>
            <Link
              href="/admin/metricas"
              className="btn-secondary min-h-[44px] px-4 inline-flex items-center text-[14px]"
            >
              📊 Métricas
            </Link>
            <Link
              href="/admin"
              className="btn-secondary min-h-[44px] px-4 inline-flex items-center text-[14px]"
            >
              ← Panel Admin
            </Link>
          </div>
        </header>

        {loadError && (
          <div
            role="alert"
            className="ledger-card bg-[var(--status-danger-tint)] border-[var(--status-danger)]/40 px-4 py-3 text-[14px] font-medium text-[var(--status-danger)] flex flex-wrap items-center justify-between gap-2"
          >
            <span>{loadError}</span>
            <Link href="/admin" className="underline text-[var(--text-primary)]">
              Ir a acceso admin
            </Link>
          </div>
        )}

        {toast && (
          <div
            role={toast.isError ? 'alert' : 'status'}
            className={`ledger-card px-4 py-3 text-[14px] font-medium ${
              toast.isError
                ? 'bg-[var(--status-danger-tint)] border-[var(--status-danger)]/40 text-[var(--status-danger)]'
                : 'bg-[var(--accent-tint)] border-[var(--accent-primary)] text-[var(--text-primary)]'
            }`}
          >
            {toast.text}
          </div>
        )}

        {/* Semáforo Global de Infraestructura */}
        <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <div className="ledger-card p-4 space-y-1">
            <span className="font-mono text-[12px] text-[var(--text-muted)] uppercase">Web + Túnel</span>
            <p className="font-mono text-[15px] font-medium">
              {health?.web?.local_ok && health?.public_ok ? '🟢 Online' : health ? '🔴 Alerta' : '⏳ Pendiente'}
            </p>
          </div>
          <div className="ledger-card p-4 space-y-1">
            <span className="font-mono text-[12px] text-[var(--text-muted)] uppercase">MySQL 8</span>
            <p className="font-mono text-[15px] font-medium tabular-nums">
              🟢 {data?.dbLatencyMs ?? '—'} ms
            </p>
          </div>
          <div className="ledger-card p-4 space-y-1">
            <span className="font-mono text-[12px] text-[var(--text-muted)] uppercase">Redis 7</span>
            <p className="font-mono text-[15px] font-medium">
              {health?.redis_ok ? '🟢 PONG' : health ? '🔴 Sin PONG' : '⏳ —'}
            </p>
          </div>
          <div className="ledger-card p-4 space-y-1">
            <span className="font-mono text-[12px] text-[var(--text-muted)] uppercase">Backup R2</span>
            <p className="font-mono text-[15px] font-medium">
              {health?.backups?.local_age_ok && health?.backups?.r2_26h_ok ? '🟢 <26h OK' : health ? '⚠️ Revisar' : '⏳ —'}
            </p>
          </div>
          <div className="ledger-card p-4 space-y-1">
            <span className="font-mono text-[12px] text-[var(--text-muted)] uppercase">Ofertas Activas</span>
            <p className="font-mono text-[15px] font-medium tabular-nums">
              {(data?.activeJobsCount ?? 0).toLocaleString('es-ES')}
            </p>
          </div>
          <div className="ledger-card p-4 space-y-1">
            <span className="font-mono text-[12px] text-[var(--text-muted)] uppercase">Gasto APIs IA</span>
            <p className="font-mono text-[15px] font-medium text-[var(--status-emerald)]">0,00 €</p>
          </div>
          <div className="ledger-card p-4 space-y-1 col-span-2 sm:col-span-3 lg:col-span-6 flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-[12px] text-[var(--text-muted)] uppercase">Último Metrics Rollup (Europe/Madrid)</span>
            <span className="font-mono text-[13px] font-medium text-[var(--text-primary)] tabular-nums">
              {formatMadridTimestamp(data?.lastRollupAt)} · {data?.lastRollupStatus || 'sin registro'}
            </span>
          </div>
        </section>

        {/* Vista 2: La Oficina Pixel-Art (cargada con next/dynamic) */}
        {viewMode === 'pixel' && data && (
          <OficinaPixelScene
            agents={data.agents}
            selectedAgentKey={selectedAgentKey}
            onSelectAgent={(key) => setSelectedAgentKey(key)}
          />
        )}

        {/* Vista 1: Mando Operativo (tarjetas táctiles de los 16 agentes) */}
        {viewMode === 'ops' && (
          <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
            {(data?.agents || []).map((agent) => {
              const badge = formatStatusBadge(agent);
              const enabled = Boolean(agent.is_enabled);
              const levelNum = Math.max(1, Number(agent.level || 1));
              const prevLvlXp = Math.pow(levelNum - 1, 2) * 100;
              const nextLvlXp = Math.pow(levelNum, 2) * 100;
              const totalXpNum = Number(agent.total_xp || 0);
              const xpPct = Math.max(
                0,
                Math.min(100, Math.round(((totalXpNum - prevLvlXp) / Math.max(100, nextLvlXp - prevLvlXp)) * 100))
              );

              return (
                <div key={agent.agent_key} className="ledger-card p-5 flex flex-col justify-between gap-4">
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-mono text-[12px] text-[var(--text-muted)] uppercase">{agent.desk_zone}</p>
                        <h2 className="text-base font-medium text-[var(--text-primary)]">{agent.display_name}</h2>
                      </div>
                      <span className={`shrink-0 px-2 py-0.5 rounded-[var(--r-sm)] border font-mono text-[12px] font-medium ${badge.cls}`}>
                        {badge.label}
                      </span>
                    </div>

                    <p className="text-[13px] text-[var(--text-secondary)]">{agent.role_title}</p>

                    <div className="space-y-1 pt-1">
                      <div className="flex justify-between font-mono text-[12px] text-[var(--text-muted)]">
                        <span>Nivel {agent.level}</span>
                        <span className="tabular-nums">{agent.total_xp} XP</span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-[var(--bg-subtle)] overflow-hidden">
                        <div className="h-full bg-[var(--accent-primary)]" style={{ width: `${xpPct}%` }} />
                      </div>
                    </div>

                    <p className="font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
                      Último OK: {formatMadridTimestamp(agent.last_success_at)}
                    </p>
                    {agent.current_task && (
                      <p className="font-mono text-[12px] text-[var(--accent-primary)] truncate">
                        ▸ {agent.current_task}
                      </p>
                    )}
                    {agent.last_error_message && (
                      <p className="font-mono text-[12px] text-[var(--status-danger)] line-clamp-2">
                        ⚠ {agent.last_error_message}
                      </p>
                    )}
                  </div>

                  <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[var(--border-subtle)]">
                    <button
                      type="button"
                      disabled={busyKey === `toggle:${agent.agent_key}`}
                      onClick={() =>
                        triggerAction(
                          { action: 'toggle_enabled', agentKey: agent.agent_key, isEnabled: !enabled },
                          `toggle:${agent.agent_key}`
                        )
                      }
                      className="min-h-[44px] px-2 rounded-[var(--r-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-subtle)] text-[13px] font-medium cursor-pointer"
                    >
                      {enabled ? 'Pausar' : 'Activar'}
                    </button>
                    <button
                      type="button"
                      disabled={!enabled || busyKey === `run:${agent.agent_key}`}
                      title={!enabled ? 'Agente pausado por kill-switch' : 'Ejecutar agente manualmente'}
                      onClick={() => triggerRunNow(agent, `run:${agent.agent_key}`)}
                      className="min-h-[44px] px-2 rounded-[var(--r-sm)] bg-[var(--accent-primary)] text-white text-[13px] font-medium cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      Ejecutar
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedAgentKey(agent.agent_key)}
                      className="min-h-[44px] px-2 rounded-[var(--r-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] text-[13px] font-medium cursor-pointer"
                    >
                      Logs
                    </button>
                  </div>
                </div>
              );
            })}
          </section>
        )}

        {/* Bandeja de Cuarentena IA, PRs Modo A y Resumen SEO/GSC */}
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Cuarentena + Incidencias Modo A */}
          <div className="ledger-card overflow-hidden">
            <div className="p-5 border-b border-[var(--border-subtle)] space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-lg font-medium">Bandeja de Cuarentena y Modo A</h2>
                <span className="font-mono text-[13px] text-[var(--text-muted)]">
                  {(data?.quarantineJobs.length || 0) + reviewEvents.length} pendientes
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Filtrar eventos por severidad"
                  value={severityFilter}
                  onChange={(e) => setSeverityFilter(e.target.value as 'all' | 'critical_p0' | 'error' | 'warn')}
                  className="min-h-[38px] px-2.5 rounded-[var(--r-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[13px]"
                >
                  <option value="all">Todas las severidades</option>
                  <option value="critical_p0">Solo P0</option>
                  <option value="error">Solo Error</option>
                  <option value="warn">Solo Warn</option>
                </select>
                <input
                  type="search"
                  value={eventSearch}
                  onChange={(e) => setEventSearch(e.target.value)}
                  placeholder="Buscar agente o evento..."
                  aria-label="Buscar en la bandeja de incidencias"
                  className="flex-1 min-w-[160px] min-h-[38px] px-3 rounded-[var(--r-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[13px]"
                />
              </div>
            </div>

            <div className="divide-y divide-[var(--border-subtle)]">
              {data?.quarantineJobs.map((job) => (
                <div key={job.id} className="p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-medium text-[15px]">{job.title}</p>
                      <p className="text-[13px] text-[var(--text-secondary)]">
                        {job.company} · {job.moderation_status}
                      </p>
                    </div>
                  </div>
                  {job.moderation_notes && (
                    <p className="text-[13px] text-[var(--status-amber)]">{job.moderation_notes}</p>
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={busyKey === `app:${job.id}`}
                      onClick={() => triggerAction({ action: 'approve_job', jobId: job.id }, `app:${job.id}`)}
                      className="min-h-[44px] px-3 rounded-[var(--r-sm)] bg-[var(--status-emerald)] text-white text-[13px] font-medium cursor-pointer"
                    >
                      ✓ Aprobar
                    </button>
                    <button
                      type="button"
                      disabled={busyKey === `rej:${job.id}`}
                      onClick={() => triggerAction({ action: 'reject_job', jobId: job.id }, `rej:${job.id}`)}
                      className="min-h-[44px] px-3 rounded-[var(--r-sm)] bg-[var(--status-danger-tint)] text-[var(--status-danger)] text-[13px] font-medium cursor-pointer"
                    >
                      ✕ Descartar
                    </button>
                  </div>
                </div>
              ))}

              {reviewEvents.map((ev) => {
                const sevCls =
                  ev.severity === 'critical_p0'
                    ? 'bg-[var(--status-danger-tint)] text-[var(--status-danger)] border-[var(--status-danger)]/40'
                    : ev.severity === 'error'
                      ? 'bg-[var(--status-amber-tint)] text-[var(--status-amber)] border-[var(--border-subtle)]'
                      : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] border-[var(--border-subtle)]';
                return (
                <div key={ev.id} className="p-4 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2 mb-0.5">
                        <span className={`px-1.5 py-0.5 rounded-[var(--r-sm)] border font-mono text-[11px] font-medium uppercase ${sevCls}`}>
                          {ev.severity}
                        </span>
                        <span className="font-mono text-[12px] text-[var(--accent-primary)]">{ev.event_type}</span>
                      </div>
                      <p className="font-medium text-[14px]">{ev.title}</p>
                    </div>
                  </div>
                  {ev.details?.pr_url && getSafeRedirectUrl(String(ev.details.pr_url), '') !== '' && (
                    <a
                      href={getSafeRedirectUrl(String(ev.details.pr_url), '#')}
                      target="_blank"
                      rel="noopener noreferrer"
                      referrerPolicy="no-referrer"
                      className="inline-block text-[13px] text-[var(--accent-primary)] underline"
                    >
                      Abrir Pull Request en GitHub ↗
                    </a>
                  )}
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={busyKey !== null}
                      onClick={() => triggerAction({ action: 'resolve_event', eventId: ev.id, decision: 'approved' }, `ev:${ev.id}`)}
                      className="min-h-[44px] px-4 rounded-[var(--r-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[13px] font-medium cursor-pointer disabled:opacity-50"
                    >
                      {busyKey === `ev:${ev.id}` ? 'Aplicando...' : 'Marcar revisada'}
                    </button>
                  </div>
                </div>
                );
              })}

              {(data?.quarantineJobs.length || 0) === 0 && reviewEvents.length === 0 && (
                <p className="p-6 text-center text-[14px] text-[var(--text-muted)] italic">
                  Sin falsos negativos ni incidencias pendientes de revisión humana.
                </p>
              )}
            </div>
          </div>

          {/* Resumen SEO / GSC y Cuotas LLM */}
          <div className="space-y-6">
            <div className="ledger-card p-5 space-y-4">
              <h2 className="text-lg font-medium">Rendimiento Blog & Search Console (28d)</h2>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono">
                <div className="p-3 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
                  <span className="text-[12px] text-[var(--text-muted)] block">Artículos</span>
                  <span className="text-lg font-medium">{data?.blogSummary?.total_posts ?? 0}</span>
                </div>
                <div className="p-3 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
                  <span className="text-[12px] text-[var(--text-muted)] block">Lecturas</span>
                  <span className="text-lg font-medium">{data?.blogSummary?.total_views ?? 0}</span>
                </div>
                <div className="p-3 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
                  <span className="text-[12px] text-[var(--text-muted)] block">Impr. GSC</span>
                  <span className="text-lg font-medium">{data?.blogSummary?.total_gsc_impressions ?? 0}</span>
                </div>
                <div className="p-3 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
                  <span className="text-[12px] text-[var(--text-muted)] block">Clics GSC</span>
                  <span className="text-lg font-medium">{data?.blogSummary?.total_gsc_clicks ?? 0}</span>
                </div>
              </div>
              <div className="divide-y divide-[var(--border-subtle)]">
                {(data?.blogSummary?.topPosts || []).slice(0, 4).map((p) => (
                  <div key={p.slug} className="py-2.5 flex items-center justify-between gap-3 text-[13px]">
                    <span className="truncate font-medium text-[var(--text-primary)]">{p.title}</span>
                    <span className="shrink-0 font-mono text-[var(--text-muted)] tabular-nums">
                      {p.gsc_impressions_28d} impr · {p.views_count} v
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="ledger-card p-5 space-y-3">
              <h2 className="text-lg font-medium">Cuotas IA Hoy (Capa Gratuita)</h2>
              {(data?.llmBudgets || []).length > 0 ? (
                <div className="space-y-2">
                  {data?.llmBudgets.map((b) => (
                    <div key={b.scope_key} className="flex items-center justify-between font-mono text-[13px]">
                      <span className="text-[var(--text-secondary)] truncate">{b.scope_key.replace('llm:', '')}</span>
                      <span className="tabular-nums text-[var(--text-primary)] shrink-0">
                        {b.used_requests}/{b.max_requests} req · {b.used_tokens.toLocaleString('es-ES')} tok
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[13px] text-[var(--text-muted)] italic">Sin llamadas LLM registradas hoy todavía.</p>
              )}
            </div>
          </div>
        </section>
      </div>

      {/* Drawer lateral / táctil para inspeccionar un agente */}
      {selectedAgent && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex justify-end"
          onClick={() => setSelectedAgentKey(null)}
        >
          <aside
            className="w-full max-w-md bg-[var(--bg-surface)] h-full overflow-y-auto overscroll-y-contain border-l border-[var(--border-subtle)] p-6 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="font-mono text-[12px] uppercase text-[var(--accent-primary)]">
                  {selectedAgent.desk_zone} · {selectedAgent.motor_type}
                </span>
                <h2 className="text-xl font-medium">{selectedAgent.display_name}</h2>
                <p className="text-[13px] text-[var(--text-secondary)]">{selectedAgent.role_title}</p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedAgentKey(null)}
                aria-label="Cerrar panel de agente"
                className="w-11 h-11 rounded-[var(--r-md)] border border-[var(--border-subtle)] flex items-center justify-center cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 font-mono text-[13px]">
              <div className="p-3 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
                <span className="text-[var(--text-muted)] block text-[12px]">Nivel / XP</span>
                <span className="font-medium">Nv.{selectedAgent.level} ({selectedAgent.total_xp} XP)</span>
              </div>
              <div className="p-3 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
                <span className="text-[var(--text-muted)] block text-[12px]">Ejecuciones</span>
                <span className="font-medium">{selectedAgent.total_runs}</span>
              </div>
              <div className="p-3 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
                <span className="text-[var(--text-muted)] block text-[12px]">Última ejecución</span>
                <span className="font-medium tabular-nums">{formatMadridTimestamp(selectedAgent.last_run_at)}</span>
              </div>
              <div className="p-3 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
                <span className="text-[var(--text-muted)] block text-[12px]">Último OK</span>
                <span className="font-medium tabular-nums">{formatMadridTimestamp(selectedAgent.last_success_at)}</span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={busyKey !== null}
                onClick={() =>
                  triggerAction(
                    {
                      action: 'toggle_enabled',
                      agentKey: selectedAgent.agent_key,
                      isEnabled: !Boolean(selectedAgent.is_enabled),
                    },
                    `drawer-toggle:${selectedAgent.agent_key}`
                  )
                }
                className="min-h-[44px] px-4 rounded-[var(--r-md)] border border-[var(--border-subtle)] font-medium text-[14px] cursor-pointer disabled:opacity-50"
              >
                {Boolean(selectedAgent.is_enabled) ? 'Pausar agente' : 'Reactivar agente'}
              </button>
              <button
                type="button"
                disabled={!Boolean(selectedAgent.is_enabled) || busyKey !== null}
                onClick={() => triggerRunNow(selectedAgent, `drawer-run:${selectedAgent.agent_key}`)}
                className="min-h-[44px] px-4 rounded-[var(--r-md)] bg-[var(--accent-primary)] text-white font-medium text-[14px] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Ejecutar ahora
              </button>
              {(selectedAgent.status === 'paused' || Number(selectedAgent.consecutive_failures || 0) >= 3) && (
                <button
                  type="button"
                  disabled={busyKey !== null}
                  onClick={() =>
                    triggerAction(
                      { action: 'reset_circuit_breaker', agentKey: selectedAgent.agent_key },
                      `drawer-reset:${selectedAgent.agent_key}`
                    )
                  }
                  className="col-span-2 min-h-[44px] px-4 rounded-[var(--r-md)] bg-[var(--status-amber-tint)] text-[var(--status-amber)] border border-[var(--border-subtle)] font-medium text-[14px] cursor-pointer disabled:opacity-50"
                >
                  Reiniciar Circuit Breaker
                </button>
              )}
              {selectedAgent.agent_key === 'watchdog_maintainer' && (
                <button
                  type="button"
                  disabled={busyKey !== null}
                  onClick={() =>
                    triggerAction(
                      { action: 'autofix_dryrun', agentKey: 'watchdog_maintainer' },
                      `drawer-dryrun:${selectedAgent.agent_key}`
                    )
                  }
                  className="col-span-2 min-h-[44px] px-4 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] font-medium text-[14px] cursor-pointer disabled:opacity-50"
                >
                  Ejecutar Dry-Run Autofix
                </button>
              )}
            </div>

            <div className="space-y-2.5">
              <h3 className="font-mono text-[13px] uppercase text-[var(--text-muted)]">Últimas ejecuciones</h3>
              {selectedAgentRuns.length > 0 ? (
                <div className="space-y-2">
                  {selectedAgentRuns.slice(0, 10).map((run) => (
                    <div key={run.id} className="p-3 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[13px] space-y-1.5">
                      <div className="flex justify-between font-mono">
                        <span className="font-medium">{run.status} ({run.trigger_type})</span>
                        <span className="text-[var(--text-muted)]">{run.duration_ms ?? 0} ms</span>
                      </div>
                      <div className="flex justify-between text-[var(--text-secondary)] text-[12px] font-mono">
                        <span>Items: {run.items_succeeded}/{run.items_processed}</span>
                        <span>
                          {run.llm_provider
                            ? `${run.llm_provider}:${run.llm_model} (${run.tokens_in || 0}↗/${run.tokens_out || 0}↘)`
                            : '0 tokens'}
                        </span>
                      </div>
                      {run.error_trace && (
                        <details className="text-[12px] font-mono text-[var(--status-danger)]">
                          <summary className="cursor-pointer select-none">Ver traza de error</summary>
                          <pre className="mt-1 p-2 rounded bg-[var(--bg-subtle)] overflow-x-auto whitespace-pre-wrap text-[11px]">
                            {run.error_trace}
                          </pre>
                        </details>
                      )}
                      {run.metrics && (
                        <details className="text-[12px] font-mono text-[var(--text-muted)]">
                          <summary className="cursor-pointer select-none">Inspeccionar métricas JSON</summary>
                          <pre className="mt-1 p-2 rounded bg-[var(--bg-subtle)] overflow-x-auto whitespace-pre-wrap text-[11px]">
                            {JSON.stringify(run.metrics, null, 2)}
                          </pre>
                        </details>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[13px] text-[var(--text-muted)] italic">Sin ejecuciones recientes registradas.</p>
              )}
            </div>
          </aside>
        </div>
      )}
    </main>
  );
}
