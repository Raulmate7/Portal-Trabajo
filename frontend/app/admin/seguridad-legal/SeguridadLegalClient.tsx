'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import Link from 'next/link';
import type {
  SecurityLegalFinding,
  FindingSeverity,
  FindingStatus,
  FindingActionType,
} from '@/lib/securityFindings';

interface PendingReviewReport {
  id: number;
  review_id: number | null;
  company_slug: string;
  reason: string;
  explanation?: string | null;
  status: string;
  created_at: string;
  rating: number | null;
  review_text: string | null;
  role: string | null;
}

interface ApiPayload {
  timestamp: string;
  legalConfigComplete?: boolean;
  openCounts: Record<FindingSeverity, number>;
  findings: SecurityLegalFinding[];
  total?: number;
  page?: number;
  totalPages?: number;
  pendingReviewReports?: PendingReviewReport[];
}

const SEV_BADGE: Record<FindingSeverity, string> = {
  critical: 'bg-[var(--status-danger-tint)] text-[var(--status-danger)] border-[var(--status-danger)]',
  high: 'bg-[var(--status-danger-tint)] text-[var(--status-danger)] border-[var(--border-subtle)]',
  medium: 'bg-[var(--status-amber-tint)] text-[var(--status-amber)] border-[var(--border-subtle)]',
  low: 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] border-[var(--border-subtle)]',
  info: 'bg-[var(--bg-subtle)] text-[var(--text-muted)] border-[var(--border-subtle)]',
};

const STATUS_LABEL: Record<FindingStatus, string> = {
  open: 'Abierto',
  resolved: 'Resuelto',
  accepted_risk: 'Riesgo aceptado',
  false_positive: 'Falso positivo',
};

const AGENT_OPTIONS = [
  'sec_perimeter',
  'sec_codeguard',
  'sec_threatwatch',
  'legal_sources',
  'legal_privacy',
  'legal_content',
];

export default function SeguridadLegalClient() {
  const [data, setData] = useState<ApiPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [domainFilter, setDomainFilter] = useState<'all' | 'security' | 'legal'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | FindingStatus>('open');
  const [severityFilter, setSeverityFilter] = useState<'all' | FindingSeverity>('all');
  const [complexityFilter, setComplexityFilter] = useState<'all' | 'low' | 'medium' | 'high'>('all');
  const [agentFilter, setAgentFilter] = useState<string>('all');
  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);

  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [noteModal, setNoteModal] = useState<{ id: number; action: 'accept_risk' | 'false_positive' } | null>(null);
  const [noteInput, setNoteInput] = useState('');
  const noteTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const noteTriggerRef = useRef<HTMLButtonElement | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [toast, setToast] = useState<{ text: string; isError: boolean } | null>(null);

  // Estado ARSOLP / RGPD (ADM-026)
  const [gdprEmail, setGdprEmail] = useState('');
  const [gdprBusy, setGdprBusy] = useState(false);
  const [gdprResult, setGdprResult] = useState<any | null>(null);
  const [confirmErase, setConfirmErase] = useState(false);
  const [reportBusyId, setReportBusyId] = useState<number | null>(null);

  const loadFindings = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        limit: '50',
        domain: domainFilter,
        status: statusFilter,
        severity: severityFilter,
        complexity: complexityFilter,
        agent: agentFilter,
      });
      if (searchQuery.trim()) qs.set('q', searchQuery.trim());

      const res = await fetch(`/api/admin/seguridad-legal?${qs.toString()}`, { cache: 'no-store' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setLoadError(
          res.status === 401
            ? 'Sesión expirada. Vuelve a iniciar sesión en /admin.'
            : json.error || `Error cargando hallazgos (HTTP ${res.status}).`
        );
        return;
      }
      setLoadError(null);
      setData(json);
    } catch {
      setLoadError('Error de conexión con la API de seguridad y cumplimiento legal.');
    } finally {
      setLoading(false);
    }
  }, [page, domainFilter, statusFilter, severityFilter, complexityFilter, agentFilter, searchQuery]);

  useEffect(() => {
    if (!noteModal) return;
    const prevTrigger = noteTriggerRef.current;
    requestAnimationFrame(() => noteTextareaRef.current?.focus());
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setNoteModal(null);
        setNoteInput('');
        return;
      }
      if (e.key === 'Tab') {
        const dialog = document.querySelector<HTMLElement>(`[aria-labelledby="note-modal-title-${noteModal.id}"]`);
        if (!dialog) return;
        const focusables = Array.from(
          dialog.querySelectorAll<HTMLElement>('textarea:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex="-1"])')
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      prevTrigger?.focus();
    };
  }, [noteModal]);

  useEffect(() => {
    loadFindings();
  }, [loadFindings]);

  const submitAction = async (id: number, action: FindingActionType, note?: string) => {
    setBusyId(id);
    setToast(null);
    try {
      const res = await fetch('/api/admin/seguridad-legal/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, action, note }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setToast({ text: json.error || json.message || 'Error aplicando acción.', isError: true });
        return;
      }
      setToast({ text: json.message || 'Acción aplicada.', isError: false });
      setNoteModal(null);
      setNoteInput('');
      await loadFindings();
    } catch {
      setToast({ text: 'Error de red aplicando acción.', isError: true });
    } finally {
      setBusyId(null);
    }
  };

  const handleGdprExport = async () => {
    const clean = gdprEmail.trim().toLowerCase();
    if (!clean || !clean.includes('@')) {
      setToast({ text: 'Introduce un email válido para consultar ARSOLP.', isError: true });
      return;
    }
    setGdprBusy(true);
    setConfirmErase(false);
    setToast(null);
    try {
      const res = await fetch(`/api/admin/gdpr?email=${encodeURIComponent(clean)}`, { cache: 'no-store' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setToast({ text: json.error || `Error ARSOLP (HTTP ${res.status}).`, isError: true });
        return;
      }
      setGdprResult(json);
      setToast({ text: `Datos ARSOLP recopilados para ${clean}.`, isError: false });
    } catch {
      setToast({ text: 'Error de conexión consultando RGPD.', isError: true });
    } finally {
      setGdprBusy(false);
    }
  };

  const handleGdprDownloadJson = () => {
    if (!gdprResult) return;
    const blob = new Blob([JSON.stringify(gdprResult, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `arsolp_${(gdprResult.subject || 'sujeto').replace(/[^a-z0-9._-]/gi, '_')}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleGdprErase = async () => {
    const clean = gdprEmail.trim().toLowerCase();
    if (!clean || !clean.includes('@')) return;
    setGdprBusy(true);
    setToast(null);
    try {
      const res = await fetch('/api/admin/gdpr', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'erase', email: clean }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setToast({ text: json.error || `Error en supresión (HTTP ${res.status}).`, isError: true });
        return;
      }
      setConfirmErase(false);
      setGdprResult(null);
      setToast({ text: json.message || 'Supresión RGPD completada.', isError: false });
    } catch {
      setToast({ text: 'Error de red ejecutando supresión RGPD.', isError: true });
    } finally {
      setGdprBusy(false);
    }
  };

  const handleResolveReport = async (reportId: number, decision: 'hide_review' | 'dismiss') => {
    setReportBusyId(reportId);
    setToast(null);
    try {
      const res = await fetch('/api/admin/gdpr', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'resolve_report', reportId, decision }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setToast({ text: json.error || `No se pudo resolver el reporte (HTTP ${res.status}).`, isError: true });
        return;
      }
      setToast({
        text: decision === 'hide_review' ? 'Reseña ocultada y reporte cerrado.' : 'Reporte descartado.',
        isError: false,
      });
      await loadFindings();
    } catch {
      setToast({ text: 'Error de conexión resolviendo reporte.', isError: true });
    } finally {
      setReportBusyId(null);
    }
  };

  const openCounts = data?.openCounts || { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
  const findings = data?.findings || [];
  const totalFindings = data?.total ?? findings.length;
  const totalPages = data?.totalPages ?? 1;
  const pendingReports = data?.pendingReviewReports || [];

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] p-4 sm:p-6 md:p-8">
      <div className="max-w-7xl mx-auto space-y-6">
        <header className="ledger-card bg-[var(--bg-surface)] p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1">
            <span className="font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--accent-primary)]">
              Oficina de Cumplimiento
            </span>
            <h1 className="text-2xl sm:text-3xl font-medium tracking-tight">Seguridad y Cumplimiento Legal</h1>
            <p className="text-[14px] text-[var(--text-secondary)]">
              Vigilancia continua de vulnerabilidades, secretos, RGPD/ARSOLP, moderación de reseñas y AI Act.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={loadFindings}
              disabled={loading}
              className="btn-secondary min-h-[44px] px-4 text-[14px] cursor-pointer disabled:opacity-50"
            >
              ↻ Actualizar
            </button>
            <a
              href="/api/admin/seguridad-legal/export"
              className="btn-primary min-h-[44px] px-4 inline-flex items-center text-[14px]"
            >
              ⬇ Descargar pendientes complejos (.md)
            </a>
            <Link
              href="/admin/oficina"
              className="btn-secondary min-h-[44px] px-4 inline-flex items-center text-[14px]"
            >
              🏢 La Oficina 24/7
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
              Ir a /admin
            </Link>
          </div>
        )}

        {data?.legalConfigComplete === false && (
          <div
            role="alert"
            className="ledger-card bg-[var(--status-amber-tint)] border-[var(--border-featured)] px-4 py-3 text-[14px] font-medium text-[var(--text-primary)]"
          >
            Configuración legal LSSI-CE Art. 10 incompleta: falta definir NIF o domicilio fiscal válidos en entorno (`NEXT_PUBLIC_LEGAL_NIF` / `LEGAL_NIF`).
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

        {/* Contadores abiertos */}
        <section className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          {(['critical', 'high', 'medium', 'low', 'info'] as FindingSeverity[]).map((sev) => (
            <div key={sev} className="ledger-card p-4 space-y-1">
              <span className="font-mono text-[13px] text-[var(--text-muted)] uppercase">Abiertos · {sev}</span>
              <p className="font-mono text-2xl font-medium tabular-nums">{openCounts[sev] ?? 0}</p>
            </div>
          ))}
        </section>

        {/* Consola ARSOLP (RGPD) y Moderación de Reportes de Reseñas (ADM-026) */}
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="ledger-card p-5 space-y-4">
            <div>
              <h2 className="text-base font-medium text-[var(--text-primary)]">
                Derechos ARSOLP / RGPD (Exportación y Supresión)
              </h2>
              <p className="text-[13px] text-[var(--text-secondary)]">
                Consulta íntegra (Arts. 15/20) o supresión definitiva y bloqueo (Art. 17) por correo electrónico.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="email"
                value={gdprEmail}
                onChange={(e) => {
                  setGdprEmail(e.target.value);
                  setConfirmErase(false);
                }}
                placeholder="usuario@ejemplo.com"
                className="flex-1 min-h-[44px] px-3.5 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[14px]"
              />
              <button
                type="button"
                disabled={gdprBusy}
                onClick={handleGdprExport}
                className="btn-primary min-h-[44px] px-4 text-[13px] cursor-pointer disabled:opacity-50"
              >
                Consultar datos
              </button>
            </div>

            {gdprResult && (
              <div className="p-3.5 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
                  <span className="font-mono">
                    Sujeto: <strong>{gdprResult.subject}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={handleGdprDownloadJson}
                    className="btn-secondary min-h-[44px] px-3 text-[13px] cursor-pointer"
                  >
                    ⬇ Descargar JSON ARSOLP
                  </button>
                </div>
                <pre className="max-h-48 overflow-auto text-[12px] font-mono p-2.5 rounded-[var(--r-sm)] bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
                  {JSON.stringify(gdprResult.data, null, 2)}
                </pre>
                {!confirmErase ? (
                  <button
                    type="button"
                    disabled={gdprBusy}
                    onClick={() => setConfirmErase(true)}
                    className="min-h-[44px] px-4 rounded-[var(--r-md)] bg-[var(--status-danger-tint)] text-[var(--status-danger)] border border-[var(--status-danger)]/40 text-[13px] font-medium cursor-pointer"
                  >
                    Suprimir datos (Art. 17 RGPD)...
                  </button>
                ) : (
                  <div className="flex flex-wrap items-center gap-2 p-2.5 rounded-[var(--r-sm)] bg-[var(--status-danger-tint)] border border-[var(--status-danger)]/40">
                    <span className="text-[13px] font-medium text-[var(--status-danger)]">
                      ¿Confirmar supresión irreversible de {gdprResult.subject}?
                    </span>
                    <button
                      type="button"
                      disabled={gdprBusy}
                      onClick={handleGdprErase}
                      className="min-h-[44px] px-3 rounded-[var(--r-sm)] bg-[var(--status-danger)] text-white text-[13px] font-medium cursor-pointer"
                    >
                      Confirmar borrado
                    </button>
                    <button
                      type="button"
                      disabled={gdprBusy}
                      onClick={() => setConfirmErase(false)}
                      className="min-h-[44px] px-3 text-[13px] text-[var(--text-secondary)] cursor-pointer"
                    >
                      Cancelar
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="ledger-card p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-medium text-[var(--text-primary)]">
                  Reportes de Reseñas Pendientes ({pendingReports.length})
                </h2>
                <p className="text-[13px] text-[var(--text-secondary)]">
                  Moderación DSA de valoraciones reportadas en empresas.
                </p>
              </div>
            </div>
            {pendingReports.length === 0 ? (
              <p className="text-[13px] text-[var(--text-muted)] italic">
                No hay reportes de reseñas pendientes de moderación.
              </p>
            ) : (
              <div className="space-y-3 max-h-80 overflow-y-auto pr-1">
                {pendingReports.map((rep) => (
                  <div
                    key={rep.id}
                    className="p-3.5 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-2 text-[13px]"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 font-mono">
                      <span className="font-medium text-[var(--text-primary)]">
                        #{rep.id} · {rep.company_slug}
                      </span>
                      <span className="text-[var(--text-muted)]">
                        {rep.rating ? `★ ${rep.rating}/5` : 'Sin reseña'}
                      </span>
                    </div>
                    <p className="text-[var(--status-amber)] m-0">Motivo: {rep.reason}</p>
                    {rep.explanation && (
                      <p className="text-[var(--text-primary)] bg-[var(--bg-surface)] p-2 rounded border border-[var(--border-subtle)] m-0 text-[12.5px] leading-snug">
                        <span className="font-mono text-[11px] uppercase text-[var(--text-muted)] block mb-0.5">
                          Motivación Art. 16 DSA:
                        </span>
                        {rep.explanation}
                      </p>
                    )}
                    {rep.review_text && (
                      <p className="text-[var(--text-secondary)] bg-[var(--bg-surface)] p-2 rounded border border-[var(--border-subtle)] m-0 line-clamp-3">
                        &ldquo;{rep.review_text}&rdquo;
                      </p>
                    )}
                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        disabled={reportBusyId === rep.id}
                        onClick={() => handleResolveReport(rep.id, 'hide_review')}
                        className="btn-primary min-h-[44px] px-3 text-[13px] cursor-pointer disabled:opacity-50"
                      >
                        Ocultar reseña y resolver
                      </button>
                      <button
                        type="button"
                        disabled={reportBusyId === rep.id}
                        onClick={() => handleResolveReport(rep.id, 'dismiss')}
                        className="btn-secondary min-h-[44px] px-3 text-[13px] cursor-pointer disabled:opacity-50"
                      >
                        Descartar reporte
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Filtros y Buscador (ADM-030) */}
        <section className="ledger-card p-4 space-y-3">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setPage(1);
              setSearchQuery(searchInput);
            }}
            className="flex flex-col sm:flex-row gap-2"
          >
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Buscar por título, archivo target o check_id..."
              className="flex-1 min-h-[44px] px-3.5 rounded-[var(--r-sm)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-[14px]"
            />
            <button type="submit" className="btn-primary min-h-[44px] px-5 text-[14px] cursor-pointer">
              Buscar
            </button>
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchInput('');
                  setSearchQuery('');
                  setPage(1);
                }}
                className="btn-secondary min-h-[44px] px-4 text-[14px] cursor-pointer"
              >
                Limpiar
              </button>
            )}
          </form>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <label className="space-y-1 text-[13px]">
              <span className="font-mono text-[var(--text-muted)] uppercase">Dominio</span>
              <select
                value={domainFilter}
                onChange={(e) => {
                  setDomainFilter(e.target.value as any);
                  setPage(1);
                }}
                className="w-full min-h-[44px] px-3 rounded-[var(--r-sm)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-[14px]"
              >
                <option value="all">Todos</option>
                <option value="security">Ciberseguridad</option>
                <option value="legal">Cumplimiento Legal</option>
              </select>
            </label>

            <label className="space-y-1 text-[13px]">
              <span className="font-mono text-[var(--text-muted)] uppercase">Estado</span>
              <select
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value as any);
                  setPage(1);
                }}
                className="w-full min-h-[44px] px-3 rounded-[var(--r-sm)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-[14px]"
              >
                <option value="open">Abiertos</option>
                <option value="all">Todos</option>
                <option value="resolved">Resueltos</option>
                <option value="accepted_risk">Riesgo aceptado</option>
                <option value="false_positive">Falso positivo</option>
              </select>
            </label>

            <label className="space-y-1 text-[13px]">
              <span className="font-mono text-[var(--text-muted)] uppercase">Severidad</span>
              <select
                value={severityFilter}
                onChange={(e) => {
                  setSeverityFilter(e.target.value as any);
                  setPage(1);
                }}
                className="w-full min-h-[44px] px-3 rounded-[var(--r-sm)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-[14px]"
              >
                <option value="all">Todas</option>
                <option value="critical">Critical</option>
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
                <option value="info">Info</option>
              </select>
            </label>

            <label className="space-y-1 text-[13px]">
              <span className="font-mono text-[var(--text-muted)] uppercase">Agente</span>
              <select
                value={agentFilter}
                onChange={(e) => {
                  setAgentFilter(e.target.value);
                  setPage(1);
                }}
                className="w-full min-h-[44px] px-3 rounded-[var(--r-sm)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-[14px]"
              >
                <option value="all">Todos</option>
                {AGENT_OPTIONS.map((ag) => (
                  <option key={ag} value={ag}>
                    {ag}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1 text-[13px]">
              <span className="font-mono text-[var(--text-muted)] uppercase">Complejidad</span>
              <select
                value={complexityFilter}
                onChange={(e) => {
                  setComplexityFilter(e.target.value as any);
                  setPage(1);
                }}
                className="w-full min-h-[44px] px-3 rounded-[var(--r-sm)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-[14px]"
              >
                <option value="all">Todas</option>
                <option value="low">Baja (low)</option>
                <option value="medium">Media (medium)</option>
                <option value="high">Alta (high)</option>
              </select>
            </label>
          </div>
        </section>

        {/* Listado */}
        <section className="ledger-card overflow-hidden">
          {loading ? (
            <div className="p-8 text-center font-mono text-[14px] text-[var(--text-muted)]">
              Cargando hallazgos...
            </div>
          ) : findings.length === 0 ? (
            <div className="p-8 text-center font-mono text-[14px] text-[var(--text-muted)]">
              No hay hallazgos que coincidan con los filtros actuales.
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)]">
              {findings.map((item) => {
                const isExpanded = expandedId === item.id;
                const isBusy = busyId === item.id;
                return (
                  <div key={item.id} className="p-4 space-y-3">
                    <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`px-2 py-0.5 rounded-[var(--r-sm)] border font-mono text-[13px] uppercase font-medium ${SEV_BADGE[item.severity]}`}
                          >
                            {item.severity}
                          </span>
                          <span className="px-2 py-0.5 rounded-[var(--r-sm)] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] font-mono text-[13px]">
                            {item.domain === 'security' ? 'SEC' : 'LEGAL'} · {item.complexity}
                          </span>
                          <span className="px-2 py-0.5 rounded-[var(--r-sm)] border border-[var(--border-subtle)] font-mono text-[13px] text-[var(--text-secondary)]">
                            {STATUS_LABEL[item.status]}
                          </span>
                          <span className="font-mono text-[13px] text-[var(--text-muted)]">
                            {item.agent_key} · {item.check_id}
                          </span>
                        </div>
                        <p className="text-[15px] font-medium text-[var(--text-primary)]">{item.title}</p>
                        <p className="font-mono text-[13px] text-[var(--text-secondary)] break-all">
                          Target: {item.target} · {item.occurrences}x · Última vez:{' '}
                          {new Date(item.last_seen_at).toLocaleString('es-ES')}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setExpandedId(isExpanded ? null : item.id);
                            setNoteModal(null);
                            setNoteInput('');
                          }}
                          className="btn-secondary min-h-[44px] px-3 text-[13px] cursor-pointer"
                        >
                          {isExpanded ? 'Ocultar detalle' : 'Ver detalle'}
                        </button>
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="rounded-[var(--r-md)] bg-[var(--bg-subtle)] p-4 space-y-3 border border-[var(--border-subtle)]">
                        {item.remediation && (
                          <div className="space-y-1">
                            <span className="font-mono text-[13px] uppercase text-[var(--text-muted)]">
                              Remediación sugerida
                            </span>
                            <p className="text-[14px] text-[var(--text-primary)]">{item.remediation}</p>
                          </div>
                        )}
                        {item.resolution_note && (
                          <div className="space-y-1">
                            <span className="font-mono text-[13px] uppercase text-[var(--text-muted)]">
                              Nota de resolución
                            </span>
                            <p className="text-[14px] text-[var(--status-amber)]">{item.resolution_note}</p>
                          </div>
                        )}
                        {item.details && (
                          <div className="space-y-1">
                            <span className="font-mono text-[13px] uppercase text-[var(--text-muted)]">
                              Detalles técnicos
                            </span>
                            <pre className="text-[12px] font-mono overflow-x-auto p-3 rounded-[var(--r-sm)] bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
                              {JSON.stringify(item.details, null, 2)}
                            </pre>
                          </div>
                        )}

                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          {item.status === 'open' ? (
                            <>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => submitAction(item.id, 'resolve')}
                                className="btn-primary min-h-[44px] px-3 text-[13px] cursor-pointer disabled:opacity-50"
                              >
                                ✓ Marcar resuelto
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={(e) => {
                                  noteTriggerRef.current = e.currentTarget;
                                  setNoteModal({ id: item.id, action: 'accept_risk' });
                                  setNoteInput('');
                                }}
                                className="btn-secondary min-h-[44px] px-3 text-[13px] cursor-pointer disabled:opacity-50"
                              >
                                ⚠ Riesgo aceptado
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={(e) => {
                                  noteTriggerRef.current = e.currentTarget;
                                  setNoteModal({ id: item.id, action: 'false_positive' });
                                  setNoteInput('');
                                }}
                                className="btn-secondary min-h-[44px] px-3 text-[13px] cursor-pointer disabled:opacity-50"
                              >
                                ✕ Falso positivo
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => submitAction(item.id, 'reopen')}
                              className="btn-secondary min-h-[44px] px-3 text-[13px] cursor-pointer disabled:opacity-50"
                            >
                              ↺ Reabrir hallazgo
                            </button>
                          )}
                        </div>

                        {noteModal && noteModal.id === item.id && (
                          <div
                            role="dialog"
                            aria-modal="true"
                            aria-labelledby={`note-modal-title-${item.id}`}
                            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
                          >
                            <div className="w-full max-w-md p-5 rounded-[var(--r-md)] bg-[var(--bg-surface)] border border-[var(--border-strong)] shadow-xl space-y-3">
                              <p id={`note-modal-title-${item.id}`} className="text-[14px] font-medium text-[var(--text-primary)]">
                                {noteModal.action === 'accept_risk'
                                  ? 'Motivo para aceptar el riesgo (mínimo 5 caracteres):'
                                  : 'Justificación de falso positivo (mínimo 5 caracteres):'}
                              </p>
                              <textarea
                                ref={noteTextareaRef}
                                value={noteInput}
                                onChange={(e) => setNoteInput(e.target.value)}
                                maxLength={500}
                                rows={3}
                                className="w-full p-2.5 rounded-[var(--r-sm)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-[14px]"
                                placeholder="Explica brevemente por qué no requiere acción..."
                              />
                              <div className="flex items-center justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setNoteModal(null);
                                    setNoteInput('');
                                  }}
                                  className="btn-secondary min-h-[44px] px-4 text-[13px] cursor-pointer"
                                >
                                  Cancelar
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy || noteInput.trim().length < 5}
                                  onClick={() => submitAction(item.id, noteModal.action, noteInput.trim())}
                                  className="btn-primary min-h-[44px] px-4 text-[13px] cursor-pointer disabled:opacity-50"
                                >
                                  Confirmar
                                </button>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {totalPages > 1 && (
            <div className="p-4 border-t border-[var(--border-subtle)] flex items-center justify-between gap-3 text-[13px] font-mono">
              <span>
                Página {page} de {totalPages} ({totalFindings} hallazgos)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={page <= 1 || loading}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="btn-secondary min-h-[44px] px-3 text-[13px] cursor-pointer disabled:opacity-40"
                >
                  ← Anterior
                </button>
                <button
                  type="button"
                  disabled={page >= totalPages || loading}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="btn-secondary min-h-[44px] px-3 text-[13px] cursor-pointer disabled:opacity-40"
                >
                  Siguiente →
                </button>
              </div>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
