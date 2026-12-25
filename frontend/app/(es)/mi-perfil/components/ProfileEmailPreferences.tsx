'use client';

import React from 'react';

interface ProfileEmailPreferencesProps {
  isEnglish: boolean;
  emailVerified: boolean;
  resendingVerif: boolean;
  verifMsg: string;
  onResendVerification: () => void;
  fullName: string;
  setFullName: (value: string) => void;
  userRole: string;
  profileSaveLoading: boolean;
  onSaveFullName: () => void;
  emailNotificationsEnabled: boolean;
  emailConsentUpdatedAt: string | null;
  saveLoading: boolean;
  onToggleEmailOpt: (checked: boolean) => void;
}

export default function ProfileEmailPreferences({
  isEnglish,
  emailVerified,
  resendingVerif,
  verifMsg,
  onResendVerification,
  fullName,
  setFullName,
  userRole,
  profileSaveLoading,
  onSaveFullName,
  emailNotificationsEnabled,
  emailConsentUpdatedAt,
  saveLoading,
  onToggleEmailOpt,
}: ProfileEmailPreferencesProps) {
  return (
    <div className="ui-card rounded-xl p-6 md:p-7 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-[var(--text-primary)]">
            {isEnglish ? 'Email Preferences' : 'Preferencias de Correos Electrónicos'}
          </h2>
          <p className="text-[13px] text-[var(--text-secondary)] mt-1">
            {isEnglish
              ? 'Choose whether you want to receive job alerts and our weekly newsletter.'
              : 'Marca o desmarca esta casilla en cualquier momento para recibir o dejar de recibir correos.'}
          </p>
        </div>
        <span
          className={`font-mono px-2.5 py-1 rounded-md text-[13px] font-medium border ${
            emailNotificationsEnabled
              ? 'bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] border-[var(--status-emerald)]/25'
              : 'bg-[var(--bg-subtle)] text-[var(--text-muted)] border-[var(--border-subtle)]'
          }`}
        >
          {emailNotificationsEnabled
            ? isEnglish
              ? 'Emails Active'
              : 'Correos Activados'
            : isEnglish
              ? 'Emails Off'
              : 'Correos Desactivados'}
        </span>
      </div>

      {!emailVerified && (
        <div className="p-4 rounded-lg border border-[var(--border-featured)] bg-[var(--status-amber-tint)] space-y-2.5">
          <p className="text-sm font-medium text-[var(--text-primary)]">
            {isEnglish
              ? 'Verify your email address to enable email job alerts and security features.'
              : 'Tu correo electrónico aún no está verificado. Verifícalo para poder activar las alertas por correo.'}
          </p>
          <button
            type="button"
            onClick={onResendVerification}
            disabled={resendingVerif}
            aria-busy={resendingVerif}
            className="btn-primary min-h-[44px] px-4 text-[13px] font-medium cursor-pointer disabled:opacity-60"
          >
            {resendingVerif
              ? isEnglish
                ? 'Sending...'
                : 'Reenviando...'
              : isEnglish
                ? 'Resend verification email'
                : 'Reenviar enlace de verificación'}
          </button>
          {verifMsg && (
            <p role="status" className="text-[13px] font-medium text-[var(--status-emerald)]">
              {verifMsg}
            </p>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSaveFullName();
          }}
        >
          <label htmlFor="profile-fullname" className="block font-mono text-[13px] font-medium uppercase text-[var(--text-muted)] mb-1.5">
            {isEnglish ? 'Full name' : 'Nombre completo'}
          </label>
          <div className="flex gap-2">
            <input
              id="profile-fullname"
              type="text"
              value={fullName}
              maxLength={120}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full min-h-[44px] px-3.5 py-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--border-accent)]"
            />
            <button
              type="submit"
              disabled={profileSaveLoading}
              aria-busy={profileSaveLoading}
              className="btn-secondary min-h-[44px] px-4 text-[13px] font-medium shrink-0 cursor-pointer disabled:opacity-60"
            >
              {profileSaveLoading ? '...' : isEnglish ? 'Save' : 'Guardar nombre'}
            </button>
          </div>
        </form>
        <div>
          <span className="block font-mono text-[13px] font-medium uppercase text-[var(--text-muted)] mb-1.5">
            {isEnglish ? 'Account type' : 'Perfil'}
          </span>
          <div className="min-h-[44px] flex items-center px-3.5 py-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-sm font-mono text-[var(--text-secondary)]">
            {userRole === 'candidate'
              ? isEnglish
                ? 'Candidate'
                : 'Candidato/a'
              : userRole === 'company'
                ? isEnglish
                  ? 'Company'
                  : 'Empresa'
                : userRole === 'recruiter'
                  ? isEnglish
                    ? 'Recruiter'
                    : 'Reclutador/a'
                  : userRole}
          </div>
        </div>
      </div>

      <label htmlFor="profile-email-opt" className="flex items-start gap-3 p-4 rounded-lg border border-[var(--border-accent)] bg-[var(--accent-tint)] cursor-pointer min-h-[44px]">
        <input
          id="profile-email-opt"
          type="checkbox"
          checked={emailNotificationsEnabled}
          onChange={(e) => onToggleEmailOpt(e.target.checked)}
          disabled={saveLoading || (!emailVerified && !emailNotificationsEnabled)}
          className="mt-0.5 h-4 w-4 rounded border-[var(--border-strong)] text-[var(--accent-primary)] focus:ring-[var(--accent-primary)] shrink-0 cursor-pointer disabled:cursor-not-allowed"
        />
        <span className="text-sm text-[var(--text-primary)]">
          <strong className="font-semibold block">
            {isEnglish
              ? 'Yes, send me IT job alerts and the weekly newsletter by email'
              : 'Sí, quiero recibir correos electrónicos con alertas de empleo IT y boletín semanal'}
          </strong>
          <span className="text-[13px] text-[var(--text-secondary)]">
            {emailConsentUpdatedAt
              ? `${isEnglish ? 'Last updated:' : 'Última actualización:'} ${new Date(
                  emailConsentUpdatedAt
                ).toLocaleString()}`
              : isEnglish
                ? 'You can toggle this option anytime.'
                : 'Puedes activar o desactivar esta opción al instante.'}
          </span>
        </span>
      </label>
    </div>
  );
}
