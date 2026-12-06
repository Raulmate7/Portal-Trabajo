'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import type {
  SecurityLegalFinding,
  FindingSeverity,
  FindingStatus,
  FindingActionType,
} from '@/lib/securityFindings';

interface ApiPayload {
  timestamp: string;
  openCounts: Record<FindingSeverity, number>;
  findings: SecurityLegalFinding[];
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
  const [domainFilter, setDomainFilter] = useState<'all' | 'security' | 'legal'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | FindingStatus>('open');
  const [severityFilter, setSeverityFilter] = useState<'all' | FindingSeverity>('all');
  const [agentFilter, setAgentFilter] = useState<string>('all');
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [noteModal, setNoteModal] = useState<{ id: number; action: 'accept_risk' | 'false_positive' } | null>(null);
  const [noteInput, setNoteInput] = useState('');
  const [busyId, setBusyId] = useState<number | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const loadFindings = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/seguridad-legal', { cache: 'no-store' });
      if (res.ok) {
        const json = await res.json();
        setData(json);
      }
    } catch {
      // silencioso
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadFindings();
  }, [loadFindings]);

  const filtered = useMemo(() => {
    if (!data) return [];
    return data.findings.filter((f) => {
      if (domainFilter !== 'all' && f.domain !== domainFilter) return false;
      if (statusFilter !== 'all' && f.status !== statusFilter) return false;
      if (severityFilter !== 'all' && f.severity !== severityFilter) return false;
      if (agentFilter !== 'all' && f.agent_key !== agentFilter) return false;
      return true;
    });
  }, [data, domainFilter, statusFilter, severityFilter, agentFilter]);

  const submitAction = async (id: number, action: FindingActionType, note?: string) => {
    setBusyId(id);
    setToast(null);
    try {
      const res = await fetch('/api/admin/seguridad-legal/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, action, note }),
      });
      const json = await res.json();
      setToast(json.message || json.error || 'Acción aplicada.');
      if (res.ok) {
        setNoteModal(null);
        setNoteInput('');
        await loadFindings();
      }
    } catch {
      setToast('Error de red aplicando acción.');
    } finally {
      setBusyId(null);
    }
  };

  const openCounts = data?.openCounts || { critical: 0, high: 0, medium: 0, low: 0, info: 0 };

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
              Vigilancia continua de vulnerabilidades, secretos, RGPD, AI Act, TDM y normativa laboral.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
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

        {toast && (
          <div
            role="status"
            className="ledger-card bg-[var(--accent-tint)] border-[var(--accent-primary)] px-4 py-3 text-[14px] font-medium text-[var(--text-primary)]"
          >
            {toast}
          </div>
        )}

        {/* Contadores abiertos */}
        <section className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          {(['critical', 'high', 'medium', 'low', 'info'] as FindingSeverity[]).map((sev) => (
            <div key={sev} className="ledger-card p-4 space-y-1">
              <span className="font-mono text-[12px] text-[var(--text-muted)] uppercase">Abiertos · {sev}</span>
              <p className="font-mono text-2xl font-medium tabular-nums">{openCounts[sev] ?? 0}</p>
            </div>
          ))}
        </section>

        {/* Filtros */}
        <section className="ledger-card p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <label className="space-y-1 text-[13px]">
            <span className="font-mono text-[var(--text-muted)] uppercase">Dominio</span>
            <select
              value={domainFilter}
              onChange={(e) => setDomainFilter(e.target.value as any)}
              className="w-full min-h-[42px] px-3 rounded-[var(--r-sm)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-[14px]"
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
              onChange={(e) => setStatusFilter(e.target.value as any)}
              className="w-full min-h-[42px] px-3 rounded-[var(--r-sm)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-[14px]"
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
              onChange={(e) => setSeverityFilter(e.target.value as any)}
              className="w-full min-h-[42px] px-3 rounded-[var(--r-sm)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-[14px]"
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
              onChange={(e) => setAgentFilter(e.target.value)}
              className="w-full min-h-[42px] px-3 rounded-[var(--r-sm)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-[14px]"
            >
              <option value="all">Todos</option>
              {AGENT_OPTIONS.map((ag) => (
                <option key={ag} value={ag}>
                  {ag}
                </option>
              ))}
            </select>
          </label>
        </section>

        {/* Listado */}
        <section className="ledger-card overflow-hidden">
          {loading ? (
            <div className="p-8 text-center font-mono text-[14px] text-[var(--text-muted)]">
              Cargando hallazgos...
            </div>
          ) : filtered.length === 0 ? (
            <div className="p-8 text-center font-mono text-[14px] text-[var(--text-muted)]">
              No hay hallazgos que coincidan con los filtros actuales.
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)]">
              {filtered.map((item) => {
                const isExpanded = expandedId === item.id;
                const isBusy = busyId === item.id;
                return (
                  <div key={item.id} className="p-4 space-y-3">
                    <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`px-2 py-0.5 rounded-[var(--r-sm)] border font-mono text-[12px] uppercase font-medium ${SEV_BADGE[item.severity]}`}
                          >
                            {item.severity}
                          </span>
                          <span className="px-2 py-0.5 rounded-[var(--r-sm)] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] font-mono text-[12px]">
                            {item.domain === 'security' ? 'SEC' : 'LEGAL'} · {item.complexity}
                          </span>
                          <span className="px-2 py-0.5 rounded-[var(--r-sm)] border border-[var(--border-subtle)] font-mono text-[12px] text-[var(--text-secondary)]">
                            {STATUS_LABEL[item.status]}
                          </span>
                          <span className="font-mono text-[12px] text-[var(--text-muted)]">
                            {item.agent_key} · {item.check_id}
                          </span>
                        </div>
                        <p className="text-[15px] font-medium text-[var(--text-primary)]">{item.title}</p>
                        <p className="font-mono text-[12px] text-[var(--text-secondary)] break-all">
                          Target: {item.target} · {item.occurrences}x · Última vez:{' '}
                          {new Date(item.last_seen_at).toLocaleString('es-ES')}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => setExpandedId(isExpanded ? null : item.id)}
                          className="btn-secondary min-h-[38px] px-3 text-[13px]"
                        >
                          {isExpanded ? 'Ocultar detalle' : 'Ver detalle'}
                        </button>
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="rounded-[var(--r-md)] bg-[var(--bg-subtle)] p-4 space-y-3 border border-[var(--border-subtle)]">
                        {item.remediation && (
                          <div className="space-y-1">
                            <span className="font-mono text-[12px] uppercase text-[var(--text-muted)]">
                              Remediación sugerida
                            </span>
                            <p className="text-[14px] text-[var(--text-primary)]">{item.remediation}</p>
                          </div>
                        )}
                        {item.resolution_note && (
                          <div className="space-y-1">
                            <span className="font-mono text-[12px] uppercase text-[var(--text-muted)]">
                              Nota de resolución
                            </span>
                            <p className="text-[14px] text-[var(--status-amber)]">{item.resolution_note}</p>
                          </div>
                        )}
                        {item.details && (
                          <div className="space-y-1">
                            <span className="font-mono text-[12px] uppercase text-[var(--text-muted)]">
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
                                className="btn-primary min-h-[38px] px-3 text-[13px]"
                              >
                                ✓ Marcar resuelto
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => {
                                  setNoteModal({ id: item.id, action: 'accept_risk' });
                                  setNoteInput('');
                                }}
                                className="btn-secondary min-h-[38px] px-3 text-[13px]"
                              >
                                ⚠ Riesgo aceptado
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => {
                                  setNoteModal({ id: item.id, action: 'false_positive' });
                                  setNoteInput('');
                                }}
                                className="btn-secondary min-h-[38px] px-3 text-[13px]"
                              >
                                ✕ Falso positivo
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => submitAction(item.id, 'reopen')}
                              className="btn-secondary min-h-[38px] px-3 text-[13px]"
                            >
                              ↺ Reabrir hallazgo
                            </button>
                          )}
                        </div>

                        {noteModal && noteModal.id === item.id && (
                          <div className="p-3 rounded-[var(--r-sm)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-2">
                            <p className="text-[13px] font-medium">
                              {noteModal.action === 'accept_risk'
                                ? 'Motivo para aceptar el riesgo (mínimo 5 caracteres):'
                                : 'Justificación de falso positivo (mínimo 5 caracteres):'}
                            </p>
                            <textarea
                              value={noteInput}
                              onChange={(e) => setNoteInput(e.target.value)}
                              maxLength={500}
                              rows={2}
                              className="w-full p-2 rounded-[var(--r-sm)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-[14px]"
                              placeholder="Explica brevemente por qué no requiere acción..."
                            />
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={isBusy || noteInput.trim().length < 5}
                                onClick={() => submitAction(item.id, noteModal.action, noteInput.trim())}
                                className="btn-primary min-h-[36px] px-3 text-[13px]"
                              >
                                Confirmar
                              </button>
                              <button
                                type="button"
                                onClick={() => setNoteModal(null)}
                                className="btn-secondary min-h-[36px] px-3 text-[13px]"
                              >
                                Cancelar
                              </button>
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
        </section>
      </div>
    </main>
  );
}
