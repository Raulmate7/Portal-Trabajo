'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

export default function AdminLogoutButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmScopeAll, setConfirmScopeAll] = useState(false);

  const runLogout = async (query: string = '') => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await fetch(`/api/admin/auth${query}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || `No se pudo completar la acción (HTTP ${res.status}).`);
        return;
      }
      setConfirmScopeAll(false);
      router.refresh();
    } catch {
      setError('Error de conexión al revocar la sesión.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => runLogout('')}
          disabled={busy}
          className="min-h-[44px] px-4 bg-[var(--status-danger-tint)] hover:opacity-90 text-[var(--status-danger)] border border-[var(--border-subtle)] font-medium text-[13px] rounded-[var(--r-md)] transition-opacity cursor-pointer disabled:opacity-50"
        >
          Cerrar sesión
        </button>
        <button
          type="button"
          onClick={() => runLogout('?forgetDevice=true')}
          disabled={busy}
          title="Cierra sesión y revoca la confianza 2FA de 30 días en este navegador"
          className="min-h-[44px] px-4 bg-[var(--status-amber-tint)] hover:opacity-90 text-[var(--status-amber)] border border-[var(--border-featured)] font-medium text-[13px] rounded-[var(--r-md)] transition-opacity cursor-pointer disabled:opacity-50"
        >
          Olvidar dispositivo
        </button>
        {!confirmScopeAll ? (
          <button
            type="button"
            onClick={() => setConfirmScopeAll(true)}
            disabled={busy}
            title="Revoca todas las sesiones y todos los dispositivos confiables activos"
            className="min-h-[44px] px-4 bg-[var(--bg-surface)] hover:bg-[var(--status-danger-tint)] text-[var(--text-primary)] hover:text-[var(--status-danger)] border border-[var(--border-strong)] font-medium text-[13px] rounded-[var(--r-md)] transition-colors cursor-pointer disabled:opacity-50"
          >
            Revocar todo
          </button>
        ) : (
          <div className="flex items-center gap-2 bg-[var(--status-danger-tint)] border border-[var(--status-danger)]/40 rounded-[var(--r-md)] px-2.5 py-1">
            <span className="text-[13px] font-medium text-[var(--status-danger)]">¿Revocar todas?</span>
            <button
              type="button"
              onClick={() => runLogout('?scope=all')}
              disabled={busy}
              className="min-h-[44px] px-3 bg-[var(--status-danger)] text-white text-[13px] font-medium rounded-[var(--r-sm)] cursor-pointer disabled:opacity-50"
            >
              Confirmar
            </button>
            <button
              type="button"
              onClick={() => setConfirmScopeAll(false)}
              disabled={busy}
              className="min-h-[44px] px-3 text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-[13px] font-medium cursor-pointer"
            >
              Cancelar
            </button>
          </div>
        )}
      </div>

      {error && (
        <p role="alert" className="text-[13px] font-medium text-[var(--status-danger)] m-0">
          {error}
        </p>
      )}
    </div>
  );
}
