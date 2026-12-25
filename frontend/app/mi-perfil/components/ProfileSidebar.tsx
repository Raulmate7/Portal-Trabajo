'use client';

import React from 'react';
import AdBanner from '@/components/AdBanner';
import ReferralShareActions from '@/components/ReferralShareActions';

export interface BillingSubscriptionStatus {
  status: string;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
}

interface ProfileSidebarProps {
  isEnglish: boolean;
  showAdminShortcut: boolean;
  authMode: 'none' | 'session' | 'magic';
  isPremium: boolean;
  hasBillingPortal: boolean;
  billingStatus?: BillingSubscriptionStatus | null;
  billingPortalLoading: boolean;
  billingPortalError: string;
  onOpenBillingPortal: () => void;
  streakCount: number;
  referralCount: number;
  referralUrl: string;
}

export default function ProfileSidebar({
  isEnglish,
  showAdminShortcut,
  authMode,
  isPremium,
  hasBillingPortal,
  billingStatus,
  billingPortalLoading,
  billingPortalError,
  onOpenBillingPortal,
  streakCount,
  referralCount,
  referralUrl,
}: ProfileSidebarProps) {
  return (
    <div className="lg:col-span-1 space-y-5">
      {showAdminShortcut && (
        <div className="ui-card rounded-xl p-5 space-y-3 border border-[var(--border-accent)] bg-[var(--accent-tint)]/30">
          <h3 className="font-semibold text-[var(--text-primary)] text-sm">🛡️ Administración Privada</h3>
          <p className="text-[13px] text-[var(--text-secondary)]">
            Acceso directo exclusivo para tu cuenta/dispositivo.
          </p>
          <div className="grid grid-cols-1 gap-2">
            <a
              href="/admin"
              className="inline-flex items-center justify-center min-h-[44px] px-4 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-white font-medium text-sm transition-colors"
            >
              Panel Admin →
            </a>
            <a
              href="/admin/oficina"
              className="inline-flex items-center justify-center min-h-[44px] px-4 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] text-[var(--text-primary)] font-medium text-sm transition-colors"
            >
              🏢 La Oficina 24/7
            </a>
            <a
              href="/admin/metricas"
              className="inline-flex items-center justify-center min-h-[44px] px-4 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] text-[var(--text-primary)] font-medium text-sm transition-colors"
            >
              📊 Métricas y Pagos
            </a>
          </div>
        </div>
      )}
      {authMode === 'session' && (isPremium || hasBillingPortal) && (
        <div
          className={`ui-card rounded-xl p-5 space-y-3 border ${
            billingStatus?.status === 'past_due'
              ? 'border-[var(--status-danger)] bg-[var(--status-danger-tint)]/40'
              : 'border-[var(--border-featured)] bg-[var(--status-amber-tint)]/30'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-semibold text-[var(--text-primary)] text-sm">Candidato Premium</h3>
            <span
              className={`font-mono text-[13px] px-2 py-0.5 rounded-[var(--r-sm)] ${
                billingStatus?.status === 'past_due'
                  ? 'bg-[var(--status-danger-tint)] text-[var(--status-danger)]'
                  : 'bg-[var(--status-emerald-tint)] text-[var(--status-emerald)]'
              }`}
            >
              {billingStatus?.status === 'past_due'
                ? 'Pago pendiente'
                : billingStatus?.cancelAtPeriodEnd
                  ? 'Cancelación programada'
                  : isPremium
                    ? 'Activo'
                    : 'Historial'}
            </span>
          </div>
          {billingStatus?.status === 'past_due' ? (
            <p className="text-[13px] text-[var(--status-danger)] font-medium leading-relaxed m-0">
              Hubo un fallo en el último cobro. Actualiza tu método de pago antes de perder tus alertas prioritarias.
            </p>
          ) : (
            <p className="text-[13px] text-[var(--text-secondary)] leading-relaxed m-0">
              {billingStatus?.currentPeriodEnd
                ? billingStatus.cancelAtPeriodEnd
                  ? `Acceso activo hasta el ${new Date(billingStatus.currentPeriodEnd).toLocaleDateString('es-ES')}.`
                  : `Próxima renovación automática: ${new Date(billingStatus.currentPeriodEnd).toLocaleDateString('es-ES')}.`
                : 'Gestiona tu método de pago, descarga facturas o cancela la renovación automática en cualquier momento sin permanencia.'}
            </p>
          )}
          {hasBillingPortal && (
            <button
              type="button"
              onClick={onOpenBillingPortal}
              disabled={billingPortalLoading}
              className={`w-full min-h-[44px] text-[13px] font-medium cursor-pointer disabled:opacity-60 ${
                billingStatus?.status === 'past_due' ? 'btn-primary' : 'btn-secondary'
              }`}
            >
              {billingPortalLoading
                ? 'Abriendo Stripe...'
                : billingStatus?.status === 'past_due'
                  ? 'Actualizar método de pago ahora →'
                  : 'Gestionar o cancelar suscripción →'}
            </button>
          )}
          {billingPortalError && (
            <p role="alert" className="text-[13px] text-[var(--status-danger)]">{billingPortalError}</p>
          )}
        </div>
      )}

      <div className="ui-card rounded-xl p-5 space-y-3.5">
        <h3 className="font-semibold text-[var(--text-primary)] text-sm">
          {isEnglish ? 'Daily Visit Streak' : 'Racha de Visitas Diarias'}
        </h3>
        <div className="flex items-baseline gap-2">
          <span className="font-mono tabular-nums text-3xl font-bold text-[var(--status-amber)]">{streakCount}</span>
          <span className="font-mono text-[13px] text-[var(--text-muted)] uppercase tracking-wider">
            {isEnglish ? 'Active days' : 'Días activos'}
          </span>
        </div>
        <div className="w-full bg-[var(--bg-subtle)] h-2 rounded-full overflow-hidden border border-[var(--border-subtle)]">
          <div
            className="bg-[var(--status-amber)] h-full rounded-full transition-all duration-300"
            style={{ width: `${Math.min(100, (streakCount / 7) * 100)}%` }}
          />
        </div>
        <p className="text-[13px] text-[var(--text-secondary)] leading-relaxed">
          {isEnglish
            ? 'Visit daily to keep your streak and unlock salary guides and resources.'
            : 'Visita diariamente para mantener tu racha y desbloquear guías de salarios y recursos.'}
        </p>
      </div>

      <div className="ui-card rounded-xl p-5 space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-semibold text-[var(--text-primary)] text-sm m-0">
            {isEnglish ? 'Referral Program' : 'Programa de Recomendación'}
          </h3>
          {referralCount >= 3 && (
            <span className="px-2 py-0.5 rounded-[var(--r-sm)] font-mono text-[11px] bg-[var(--status-emerald-tint)] text-[var(--status-emerald)]">
              {isEnglish ? 'Premium unlocked!' : '¡Premium desbloqueado!'}
            </span>
          )}
        </div>
        <div className="flex items-baseline gap-2">
          <span className="font-mono tabular-nums text-3xl font-bold text-[var(--accent-primary)]">{referralCount}</span>
          <span className="font-mono text-[13px] text-[var(--text-muted)] uppercase tracking-wider">
            {isEnglish ? `Friends subscribed (${Math.min(referralCount, 3)}/3)` : `Amigos suscritos (${Math.min(referralCount, 3)}/3)`}
          </span>
        </div>
        <div className="w-full h-1.5 rounded-full bg-[var(--bg-subtle)] overflow-hidden">
          <div
            className="h-full bg-[var(--accent-primary)] transition-all"
            style={{ width: `${Math.min(100, Math.round((referralCount / 3) * 100))}%` }}
          />
        </div>
        <div className="text-[13px] text-[var(--text-secondary)] leading-relaxed space-y-2.5">
          <p className="m-0">
            {isEnglish
              ? 'Invite 3 colleagues and unlock ad-free premium access.'
              : 'Consigue que 3 compañeros se unan y obtendrás acceso premium sin anuncios.'}
          </p>
          <div className="pt-1 space-y-2">
            <label
              htmlFor="referral-link-input"
              className="font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)] block"
            >
              {isEnglish ? 'Your exclusive link:' : 'Tu enlace exclusivo:'}
            </label>
            <input
              id="referral-link-input"
              type="text"
              readOnly
              value={referralUrl}
              onClick={(e) => (e.target as HTMLInputElement).select()}
              className="w-full px-3 py-2 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-[13px] font-mono text-[var(--text-primary)] select-all focus:outline-none"
            />
            {referralUrl && (
              <ReferralShareActions url={referralUrl} isEnglish={isEnglish} />
            )}
          </div>
        </div>
      </div>

      {/* R3-M02-016: Ocultar anuncios en usuarios isPremium */}
      {!isPremium && (
        <div className="sticky top-20">
          <AdBanner variant="sidebar" enableRefresh={true} />
        </div>
      )}
    </div>
  );
}
