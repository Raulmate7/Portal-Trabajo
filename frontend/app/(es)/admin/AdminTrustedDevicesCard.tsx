'use client';

import { useState, useEffect, useCallback } from 'react';
import type { AdminTrustedDeviceRecord, AdminAuditLogRecord } from '@/lib/adminAuth';

export default function AdminTrustedDevicesCard() {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busyDeviceId, setBusyDeviceId] = useState<string | null>(null);
  const [confirmDeviceId, setConfirmDeviceId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState('');
  const [devices, setDevices] = useState<AdminTrustedDeviceRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLogRecord[]>([]);
  const [error, setError] = useState('');

  const loadSecurityInfo = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/admin/auth', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error cargando auditoría de accesos');
      setDevices(Array.isArray(data.devices) ? data.devices : []);
      setAuditLogs(Array.isArray(data.auditLogs) ? data.auditLogs : []);
    } catch (err: any) {
      setError(err?.message || 'Error consultando dispositivos confiables');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      void loadSecurityInfo();
    }
  }, [open, loadSecurityInfo]);

  const handleRevokeDevice = async (deviceId: string) => {
    setBusyDeviceId(deviceId);
    setError('');
    setStatusMsg('');
    try {
      const res = await fetch(`/api/admin/auth?deviceId=${encodeURIComponent(deviceId)}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo revocar el dispositivo');
      setDevices((prev) => prev.filter((d) => d.deviceId !== deviceId));
      setConfirmDeviceId(null);
      setStatusMsg('Dispositivo revocado correctamente.');
    } catch (err: any) {
      setError(err?.message || 'Error al revocar dispositivo');
    } finally {
      setBusyDeviceId(null);
    }
  };

  return (
    <section className="ledger-card overflow-hidden">
      <div className="p-5 flex items-center justify-between gap-4 border-b border-[var(--border-subtle)]">
        <div>
          <h2 className="text-lg font-medium text-[var(--text-primary)]">
            Seguridad de Acceso y Dispositivos Confiables
          </h2>
          <p className="text-[13px] text-[var(--text-secondary)]">
            Gestiona navegadores con token 2FA confiable (30 días) y últimos eventos de auditoría.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="btn-secondary min-h-[44px] px-4 text-[13px] shrink-0 cursor-pointer"
        >
          {open ? 'Ocultar' : 'Inspeccionar accesos'}
        </button>
      </div>

      {open && (
        <div className="p-5 space-y-6">
          {error && (
            <div role="alert" className="p-3 rounded-[var(--r-md)] bg-[var(--status-danger-tint)] text-[var(--status-danger)] text-[13px]">
              {error}
            </div>
          )}
          {statusMsg && (
            <div role="status" className="p-3 rounded-[var(--r-md)] bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] text-[13px]">
              {statusMsg}
            </div>
          )}

          {loading ? (
            <p className="text-[13px] text-[var(--text-muted)]">Cargando dispositivos y registros…</p>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="space-y-3">
                <h3 className="font-mono text-[13px] uppercase text-[var(--text-muted)]">
                  Dispositivos Activos ({devices.length})
                </h3>
                {devices.length === 0 ? (
                  <p className="text-[13px] text-[var(--text-muted)] italic">
                    No hay dispositivos confiables activos registrados.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {devices.map((d) => (
                      <div
                        key={d.deviceId}
                        className="p-3 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] flex items-center justify-between gap-3"
                      >
                        <div className="space-y-0.5 text-[12.5px]">
                          <p className="font-mono font-medium text-[var(--text-primary)] m-0">
                            ID {d.devicePrefix} {d.userAgentHashPrefix ? `· UA:${d.userAgentHashPrefix}` : ''}
                          </p>
                          <p className="text-[var(--text-secondary)] m-0">
                            Último uso: {d.lastUsedAt ? new Date(d.lastUsedAt).toLocaleString('es-ES') : 'Reciente'} · Caduca:{' '}
                            {d.expiresAt ? new Date(d.expiresAt).toLocaleDateString('es-ES') : '-'}
                          </p>
                        </div>
                        {confirmDeviceId === d.deviceId ? (
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={busyDeviceId === d.deviceId}
                              onClick={() => handleRevokeDevice(d.deviceId)}
                              className="min-h-[44px] px-3 rounded-[var(--r-btn)] bg-[var(--status-danger)] text-white text-[12px] font-medium cursor-pointer disabled:opacity-50"
                            >
                              {busyDeviceId === d.deviceId ? 'Revocando…' : 'Confirmar'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeviceId(null)}
                              className="min-h-[44px] px-3 rounded-[var(--r-btn)] border border-[var(--border-subtle)] text-[var(--text-secondary)] text-[12px] cursor-pointer"
                            >
                              Cancelar
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={busyDeviceId === d.deviceId}
                            onClick={() => setConfirmDeviceId(d.deviceId)}
                            className="min-h-[44px] px-3 rounded-[var(--r-btn)] bg-[var(--status-danger-tint)] text-[var(--status-danger)] border border-[var(--border-subtle)] text-[12px] font-medium shrink-0 cursor-pointer disabled:opacity-50"
                          >
                            Revocar
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-3">
                <h3 className="font-mono text-[13px] uppercase text-[var(--text-muted)]">
                  Auditoría Reciente (últimos 15 eventos)
                </h3>
                {auditLogs.length === 0 ? (
                  <p className="text-[13px] text-[var(--text-muted)] italic">
                    Sin eventos recientes en admin_audit_logs.
                  </p>
                ) : (
                  <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                    {auditLogs.map((log) => (
                      <div
                        key={log.id}
                        className="p-2.5 rounded-[var(--r-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[12px] space-y-0.5"
                      >
                        <div className="flex items-center justify-between gap-2 font-mono">
                          <span className={log.success ? 'text-[var(--status-emerald)]' : 'text-[var(--status-danger)]'}>
                            {log.eventType}
                          </span>
                          <span className="text-[var(--text-muted)]">
                            {log.createdAt ? new Date(log.createdAt).toLocaleString('es-ES') : ''}
                          </span>
                        </div>
                        {log.details && <p className="text-[var(--text-secondary)] m-0">{log.details}</p>}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
