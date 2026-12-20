'use client';

import React from 'react';
import Link from 'next/link';
import TurnstileWidget from '@/components/TurnstileWidget';
import { buildAuthHref } from '@/lib/urlSafety';

interface ProfileAuthGateProps {
  lang: 'es' | 'en';
  isEnglish: boolean;
  queryParam: string;
  emailInput: string;
  setEmailInput: (value: string) => void;
  authLoading: boolean;
  statusMsg: string;
  onMagicLoginSubmit: (e: React.FormEvent) => void;
  onMagicTurnstileChange: (token: string) => void;
  magicTurnstileReset: number;
}

export default function ProfileAuthGate({
  lang,
  isEnglish,
  queryParam,
  emailInput,
  setEmailInput,
  authLoading,
  statusMsg,
  onMagicLoginSubmit,
  onMagicTurnstileChange,
  magicTurnstileReset,
}: ProfileAuthGateProps) {
  return (
    <div className="max-w-lg mx-auto space-y-5 mt-4">
      <div className="ui-card rounded-xl p-6 sm:p-8 text-center space-y-4">
        <h2 className="text-lg font-semibold text-[var(--text-primary)]">
          {isEnglish ? 'Sign in to access your profile' : 'Accede a tu cuenta'}
        </h2>
        <p className="text-sm text-[var(--text-secondary)]">
          {isEnglish
            ? 'Create a free account or sign in to save jobs and decide whether you want to receive emails.'
            : 'Inicia sesión o crea tu cuenta gratuita para guardar ofertas en la nube y elegir si quieres recibir correos.'}
        </p>
        <div className="grid grid-cols-2 gap-3 pt-1">
          <Link
            href={buildAuthHref('/login', { lang, next: `/mi-perfil${queryParam}` })}
            rel="nofollow"
            className="ui-btn-press min-h-[44px] flex items-center justify-center py-2.5 px-4 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-white font-medium text-sm transition-colors"
          >
            {isEnglish ? 'Sign in' : 'Iniciar sesión'}
          </Link>
          <Link
            href={buildAuthHref('/registro', { lang, next: `/mi-perfil${queryParam}` })}
            rel="nofollow"
            className="ui-btn-press min-h-[44px] flex items-center justify-center py-2.5 px-4 rounded-lg bg-[var(--bg-subtle)] hover:border-[var(--border-strong)] border border-[var(--border-subtle)] text-[var(--text-primary)] font-medium text-sm transition-colors"
          >
            {isEnglish ? 'Create account' : 'Crear cuenta'}
          </Link>
        </div>
      </div>

      <div className="ui-card rounded-xl p-6">
        <h3 className="text-sm font-semibold text-[var(--text-primary)] mb-1">
          {isEnglish ? 'Newsletter subscriber without password?' : '¿Suscrito al boletín sin contraseña?'}
        </h3>
        <p className="text-[var(--text-secondary)] text-[13px] mb-4 leading-relaxed">
          {isEnglish
            ? 'Enter your subscription email and we will send you a temporary access link.'
            : 'Introduce tu correo de suscripción y te enviaremos un enlace temporal de acceso.'}
        </p>

        <form onSubmit={onMagicLoginSubmit} className="space-y-3">
          <div className="flex flex-col sm:flex-row gap-2">
            <label htmlFor="magic-login-email" className="sr-only">
              {isEnglish ? 'Subscription email' : 'Correo de suscripción'}
            </label>
            <input
              id="magic-login-email"
              type="email"
              required
              placeholder="nombre@correo.com"
              value={emailInput}
              onChange={(e) => setEmailInput(e.target.value)}
              className="flex-1 min-h-[44px] px-3.5 py-2 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--border-accent)] focus:ring-2 focus:ring-[var(--accent-tint)] text-sm"
            />
            <button
              type="submit"
              disabled={authLoading}
              aria-busy={authLoading}
              className="ui-btn-press min-h-[44px] bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-white font-medium py-2 px-4 rounded-lg text-[13px] cursor-pointer transition-colors"
            >
              {authLoading ? (isEnglish ? 'Sending...' : 'Enviando...') : isEnglish ? 'Send link' : 'Enviar enlace'}
            </button>
          </div>
          <TurnstileWidget
            onTokenChange={onMagicTurnstileChange}
            resetKey={magicTurnstileReset}
            className="flex justify-start"
          />
        </form>

        {statusMsg && (
          <p className="mt-3 text-[13px] font-medium text-[var(--status-emerald)]">
            {statusMsg}
          </p>
        )}
      </div>
    </div>
  );
}
