'use client';

import React from 'react';
import { ActiveSessionInfo } from './types';

interface ProfileSecurityProps {
  isEnglish: boolean;
  activeSessions: ActiveSessionInfo[];
  sessionsLoading: boolean;
  onRevokeSessions: (targetId?: string) => void;
  currentPassword: string;
  setCurrentPassword: (val: string) => void;
  newPassword: string;
  setNewPassword: (val: string) => void;
  showCurrPwd: boolean;
  setShowCurrPwd: React.Dispatch<React.SetStateAction<boolean>>;
  showNewPwd: boolean;
  setShowNewPwd: React.Dispatch<React.SetStateAction<boolean>>;
  onChangePassword: (e: React.FormEvent) => void;
  passwordLoading?: boolean;
  passwordMsg: string;
  passwordErr: string;
  deletePassword: string;
  setDeletePassword: (val: string) => void;
  showDeletePwd: boolean;
  setShowDeletePwd: React.Dispatch<React.SetStateAction<boolean>>;
  confirmDeleteOpen: boolean;
  setConfirmDeleteOpen: (open: boolean) => void;
  deleteLoading: boolean;
  deleteError: string;
  setDeleteError: (err: string) => void;
  onDeleteAccount: (e: React.FormEvent) => void;
}

export default function ProfileSecurity({
  isEnglish,
  activeSessions,
  sessionsLoading,
  onRevokeSessions,
  currentPassword,
  setCurrentPassword,
  newPassword,
  setNewPassword,
  showCurrPwd,
  setShowCurrPwd,
  showNewPwd,
  setShowNewPwd,
  onChangePassword,
  passwordLoading = false,
  passwordMsg,
  passwordErr,
  deletePassword,
  setDeletePassword,
  showDeletePwd,
  setShowDeletePwd,
  confirmDeleteOpen,
  setConfirmDeleteOpen,
  deleteLoading,
  deleteError,
  setDeleteError,
  onDeleteAccount,
}: ProfileSecurityProps) {
  const [exportLoading, setExportLoading] = React.useState(false);
  const [exportError, setExportError] = React.useState('');

  // R3-M02-015: Descarga segura via fetch + Blob para no descargar JSON de error en 401/429/503
  const handleExportData = async () => {
    if (exportLoading) return;
    setExportLoading(true);
    setExportError('');
    try {
      const res = await fetch('/api/auth/export', { cache: 'no-store' });
      if (!res.ok) {
        const d = await res.json().catch(() => null);
        setExportError(
          d?.error ||
            (isEnglish
              ? 'Could not export your data right now. Please try again later.'
              : 'No se pudieron exportar tus datos ahora mismo. Inténtalo más tarde.')
        );
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'portalempleoit-mis-datos.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setExportError(
        isEnglish
          ? 'Network error exporting your data.'
          : 'Error de red al exportar tus datos.'
      );
    } finally {
      setExportLoading(false);
    }
  };

  return (
    <div className="ui-card rounded-xl p-6 md:p-7 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-[var(--text-primary)] m-0">
          {isEnglish ? 'Security & Data Control' : 'Seguridad de Cuenta y Privacidad'}
        </h2>
        <button
          type="button"
          onClick={handleExportData}
          disabled={exportLoading}
          className="btn-secondary min-h-[44px] px-4 inline-flex items-center text-[13px] font-medium cursor-pointer disabled:opacity-60"
        >
          {exportLoading
            ? (isEnglish ? 'Exporting...' : 'Exportando...')
            : (isEnglish ? 'Download my data (JSON)' : 'Descargar mis datos (JSON)')}
        </button>
      </div>
      {exportError && (
        <p role="alert" className="text-[13px] font-medium text-[var(--status-danger)] m-0">
          {exportError}
        </p>
      )}

      {activeSessions.length > 0 && (
        <div className="p-4 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-subtle)] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[var(--text-primary)] m-0">
              {isEnglish ? `Connected devices (${activeSessions.length})` : `Dispositivos conectados (${activeSessions.length})`}
            </h3>
            {activeSessions.some((s) => !s.isCurrent) && (
              <button
                type="button"
                disabled={sessionsLoading}
                onClick={() => onRevokeSessions()}
                className="text-[12px] font-medium text-[var(--status-danger)] hover:underline min-h-[44px] px-2 cursor-pointer disabled:opacity-50"
              >
                {isEnglish ? 'Sign out other devices' : 'Cerrar otros dispositivos'}
              </button>
            )}
          </div>
          <ul className="space-y-2 list-none p-0 m-0 text-[13px]">
            {activeSessions.map((sess) => (
              <li key={sess.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5 border-b border-[var(--border-subtle)] last:border-b-0">
                <div>
                  <span className="font-medium text-[var(--text-primary)]">{sess.device}</span>
                  {sess.isCurrent && (
                    <span className="ml-2 px-2 py-0.5 rounded-[var(--r-sm)] font-mono text-[11px] bg-[var(--status-emerald-tint)] text-[var(--status-emerald)]">
                      {isEnglish ? 'Current session' : 'Sesión actual'}
                    </span>
                  )}
                  {sess.createdAt && (
                    <span className="block text-[12px] text-[var(--text-muted)]">
                      {isEnglish ? `Started: ${sess.createdAt.slice(0, 10)}` : `Iniciada: ${sess.createdAt.slice(0, 10)}`}
                    </span>
                  )}
                </div>
                {!sess.isCurrent && (
                  <button
                    type="button"
                    disabled={sessionsLoading}
                    onClick={() => onRevokeSessions(sess.id)}
                    className="btn-secondary min-h-[44px] px-3 text-[12px] text-[var(--status-danger)] cursor-pointer disabled:opacity-50"
                  >
                    {isEnglish ? 'Sign out' : 'Cerrar sesión'}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      <form onSubmit={onChangePassword} className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
        <div>
          <label htmlFor="profile-curr-pwd" className="block font-mono text-[13px] font-medium uppercase text-[var(--text-muted)] mb-1.5">
            Contraseña actual
          </label>
          <div className="relative flex items-center">
            <input
              id="profile-curr-pwd"
              type={showCurrPwd ? 'text' : 'password'}
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full min-h-[44px] pl-3 pr-16 py-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--border-accent)]"
            />
            <button
              type="button"
              onClick={() => setShowCurrPwd((v) => !v)}
              className="absolute right-1 min-h-[44px] px-2 text-[12px] font-mono text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              {showCurrPwd ? 'Ocultar' : 'Ver'}
            </button>
          </div>
        </div>
        <div>
          <label htmlFor="profile-new-pwd" className="block font-mono text-[13px] font-medium uppercase text-[var(--text-muted)] mb-1.5">
            Nueva contraseña
          </label>
          <div className="relative flex items-center">
            <input
              id="profile-new-pwd"
              type={showNewPwd ? 'text' : 'password'}
              required
              minLength={8}
              maxLength={128}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full min-h-[44px] pl-3 pr-16 py-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--border-accent)]"
            />
            <button
              type="button"
              onClick={() => setShowNewPwd((v) => !v)}
              className="absolute right-1 min-h-[44px] px-2 text-[12px] font-mono text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              {showNewPwd ? 'Ocultar' : 'Ver'}
            </button>
          </div>
        </div>
        <button
          type="submit"
          disabled={passwordLoading}
          className="ui-btn-press min-h-[44px] py-2 px-4 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-white text-[13px] font-medium cursor-pointer transition-colors"
        >
          {passwordLoading ? (isEnglish ? 'Updating...' : 'Actualizando...') : (isEnglish ? 'Change password' : 'Cambiar contraseña')}
        </button>
      </form>
      {passwordMsg && <p role="status" className="text-[13px] font-medium text-[var(--status-emerald)]">{passwordMsg}</p>}
      {passwordErr && <p role="alert" className="text-[13px] font-medium text-[var(--status-danger)]">{passwordErr}</p>}

      <form
        onSubmit={onDeleteAccount}
        className="pt-4 border-t border-[var(--border-subtle)] space-y-3"
      >
        <p className="text-[12px] text-[var(--text-muted)] m-0">
          Esta acción eliminará permanentemente tu perfil, sesiones activas, ofertas guardadas y notas personales conforme al Art. 17 RGPD.
        </p>
        <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-end justify-between">
          <div className="flex-1 w-full sm:max-w-xs">
            <label htmlFor="profile-delete-pwd" className="block font-mono text-[13px] font-medium uppercase text-[var(--status-danger)] mb-1.5">
              Eliminar cuenta permanentemente (Art. 17 RGPD)
            </label>
            <div className="relative flex items-center">
              <input
                id="profile-delete-pwd"
                type={showDeletePwd ? 'text' : 'password'}
                required
                placeholder="Confirma tu contraseña"
                value={deletePassword}
                onChange={(e) => {
                  setDeletePassword(e.target.value);
                  if (deleteError) setDeleteError('');
                }}
                className="w-full min-h-[44px] pl-3 pr-16 py-2 rounded-lg border border-rose-500/30 bg-rose-500/5 text-sm text-[var(--text-primary)] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowDeletePwd((v) => !v)}
                className="absolute right-1 min-h-[44px] px-2 text-[12px] font-mono text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                {showDeletePwd ? 'Ocultar' : 'Ver'}
              </button>
            </div>
          </div>
          {!confirmDeleteOpen ? (
            <button
              type="submit"
              disabled={deleteLoading || !deletePassword.trim()}
              className="ui-btn-press min-h-[44px] py-2 px-4 rounded-lg border border-rose-500/40 text-[var(--status-danger)] hover:bg-rose-500/10 text-[13px] font-medium cursor-pointer transition-colors disabled:opacity-50"
            >
              Borrar mi cuenta
            </button>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                disabled={deleteLoading || !deletePassword.trim()}
                className="ui-btn-press min-h-[44px] py-2 px-4 rounded-lg bg-[var(--status-danger)] text-white text-[13px] font-medium cursor-pointer disabled:opacity-60"
              >
                {deleteLoading ? 'Eliminando...' : 'Confirmar borrado definitivo'}
              </button>
              <button
                type="button"
                onClick={() => setConfirmDeleteOpen(false)}
                className="ui-btn-press min-h-[44px] py-2 px-4 rounded-lg border border-[var(--border-subtle)] text-[var(--text-secondary)] text-[13px] font-medium cursor-pointer"
              >
                Cancelar
              </button>
            </div>
          )}
        </div>
        {deleteError && (
          <p role="alert" className="text-[13px] font-medium text-[var(--status-danger)]">
            {deleteError}
          </p>
        )}
      </form>
    </div>
  );
}
