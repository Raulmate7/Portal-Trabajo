'use client';

import React, { useState, useEffect, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import TurnstileWidget from '@/components/TurnstileWidget';
import { buildAuthHref } from '@/lib/urlSafety';

const RESET_TOKEN_SESSION_KEY = 'portal_pwd_reset_token';

function RecuperarPasswordContent() {
  const searchParams = useSearchParams();
  const rawToken = searchParams.get('token') || '';
  const nextParam = searchParams.get('next') || '';
  const lang = searchParams.get('lang') === 'en' ? 'en' : 'es';
  const isEnglish = lang === 'en';
  const loginHref = buildAuthHref('/login', { lang, next: nextParam });

  const [token, setToken] = useState(rawToken);
  const [email, setEmail] = useState('');
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [resetCompleted, setResetCompleted] = useState(false);
  const [requestSent, setRequestSent] = useState(false);

  useEffect(() => {
    if (isEnglish) {
      document.title = 'Reset password | Portal Trabajo IT';
    }
  }, [isEnglish]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (rawToken) {
      setToken(rawToken);
      try {
        sessionStorage.setItem(RESET_TOKEN_SESSION_KEY, rawToken);
      } catch {}
      const url = new URL(window.location.href);
      url.searchParams.delete('token');
      window.history.replaceState({}, '', url.pathname + (url.search ? url.search : ''));
    } else {
      try {
        const stored = sessionStorage.getItem(RESET_TOKEN_SESSION_KEY);
        if (stored) setToken(stored);
      } catch {}
    }
  }, [rawToken]);

  async function handleRequestReset(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setStatusMsg('');
    setErrorMsg('');

    try {
      const res = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), turnstileToken }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setRequestSent(true);
        setStatusMsg(data.message);
      } else {
        setErrorMsg(data.error || 'No se pudo procesar la solicitud.');
        setTurnstileResetKey((k) => k + 1);
      }
    } catch {
      setErrorMsg('Error de red.');
      setTurnstileResetKey((k) => k + 1);
    } finally {
      setLoading(false);
    }
  }

  async function handleConfirmReset(e: React.FormEvent) {
    e.preventDefault();
    setStatusMsg('');
    setErrorMsg('');

    if (newPassword.length < 8 || !/[a-zA-Z]/.test(newPassword) || !/\d/.test(newPassword)) {
      setErrorMsg(
        isEnglish
          ? 'Password must be at least 8 characters and include a letter and a number.'
          : 'La contraseña debe tener al menos 8 caracteres e incluir una letra y un número.'
      );
      return;
    }

    if (newPassword !== confirmPassword) {
      setErrorMsg(isEnglish ? 'Passwords do not match.' : 'Las contraseñas no coinciden.');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, newPassword }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        try {
          sessionStorage.removeItem(RESET_TOKEN_SESSION_KEY);
        } catch {}
        setResetCompleted(true);
        setStatusMsg(data.message);
      } else {
        // R3-M02-019: Si el token caducó o ya se usó (400), limpiar sessionStorage para no atrapar al usuario
        if (res.status === 400) {
          try {
            sessionStorage.removeItem(RESET_TOKEN_SESSION_KEY);
          } catch {}
        }
        setErrorMsg(data.error || (isEnglish ? 'This link has expired or is invalid.' : 'El enlace ha caducado o no es válido.'));
      }
    } catch {
      setErrorMsg('Error de red.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] py-12 px-4 sm:px-6 lg:px-8 flex items-center justify-center">
      <div className="ledger-card w-full max-w-md bg-[var(--bg-surface)] p-6 sm:p-8 space-y-6">
        <div className="space-y-2">
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-[var(--r-sm)] bg-[var(--accent-tint)] text-[var(--accent-primary)] font-mono text-[13px] font-medium uppercase tracking-wider">
            {isEnglish ? 'Security' : 'Seguridad'}
          </span>
          <h1 className="text-2xl font-medium text-[var(--text-primary)] tracking-tight">
            {token
              ? isEnglish
                ? 'Set a new password'
                : 'Nueva contraseña'
              : isEnglish
              ? 'Reset password'
              : 'Recuperar contraseña'}
          </h1>
          <p className="text-[14px] text-[var(--text-secondary)]">
            {token
              ? isEnglish
                ? 'Choose a strong password for your account.'
                : 'Elige una contraseña segura para tu cuenta.'
              : isEnglish
              ? 'Enter your email and we will send you a reset link.'
              : 'Introduce tu correo y te enviaremos un enlace válido durante 30 minutos.'}
          </p>
        </div>

        {token ? (
          resetCompleted ? (
            <div className="p-4 rounded-[var(--r-md)] bg-[var(--status-emerald-tint)] border border-[var(--border-featured)] text-[14px] font-medium text-[var(--status-emerald)] space-y-3">
              <p className="m-0">{statusMsg || (isEnglish ? 'Your password has been updated.' : 'Tu contraseña ha sido actualizada.')}</p>
              <Link href={loginHref} rel="nofollow" className="btn-primary w-full min-h-[44px] inline-flex items-center justify-center text-[14px]">
                {isEnglish ? 'Sign in with my new password →' : 'Iniciar sesión con mi nueva contraseña →'}
              </Link>
            </div>
          ) : (
          <form onSubmit={handleConfirmReset} className="space-y-4">
            <div>
              <label htmlFor="reset-new-password" className="block font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
                {isEnglish ? 'New password' : 'Nueva contraseña'}
              </label>
              <div className="relative">
                <input
                  id="reset-new-password"
                  type={showNewPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  maxLength={128}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => {
                    setNewPassword(e.target.value);
                    if (errorMsg) setErrorMsg('');
                  }}
                  placeholder="••••••••"
                  className="w-full min-h-[48px] px-4 pr-20 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] text-[16px]"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPassword((v) => !v)}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[44px] px-2.5 text-[13px] font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
                >
                  {showNewPassword ? (isEnglish ? 'Hide' : 'Ocultar') : isEnglish ? 'Show' : 'Mostrar'}
                </button>
              </div>
              <p className="text-[12px] text-[var(--text-muted)] mt-1">
                {isEnglish ? 'Minimum 8 characters, at least 1 letter and 1 number.' : 'Mínimo 8 caracteres, incluyendo al menos una letra y un número.'}
              </p>
            </div>

            <div>
              <label htmlFor="reset-confirm-password" className="block font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
                {isEnglish ? 'Confirm password' : 'Repetir contraseña'}
              </label>
              <div className="relative">
                <input
                  id="reset-confirm-password"
                  type={showConfirmPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  maxLength={128}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    if (errorMsg) setErrorMsg('');
                  }}
                  placeholder="••••••••"
                  className="w-full min-h-[48px] px-4 pr-20 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] text-[16px]"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword((v) => !v)}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[44px] px-2.5 text-[13px] font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
                >
                  {showConfirmPassword ? (isEnglish ? 'Hide' : 'Ocultar') : isEnglish ? 'Show' : 'Mostrar'}
                </button>
              </div>
            </div>

            {errorMsg && (
              <div role="alert" className="p-3.5 rounded-[var(--r-md)] bg-[var(--status-danger-tint)] border border-[var(--border-subtle)] text-[13px] font-medium text-[var(--status-danger)] space-y-2.5">
                <p className="m-0">{errorMsg}</p>
                <button
                  type="button"
                  onClick={() => {
                    try {
                      sessionStorage.removeItem(RESET_TOKEN_SESSION_KEY);
                    } catch {}
                    setToken('');
                    setErrorMsg('');
                    setStatusMsg('');
                  }}
                  className="btn-secondary w-full min-h-[44px] px-4 text-[13px] cursor-pointer"
                >
                  {isEnglish ? 'Request a new recovery link' : 'Solicitar un nuevo enlace de recuperación'}
                </button>
              </div>
            )}
            {statusMsg && (
              <div className="p-3.5 rounded-[var(--r-md)] bg-[var(--status-emerald-tint)] border border-[var(--border-featured)] text-[13px] font-medium text-[var(--status-emerald)] space-y-2">
                <p>{statusMsg}</p>
                <Link href={loginHref} rel="nofollow" className="inline-block font-medium underline">
                  {isEnglish ? 'Go to Sign in →' : 'Ir a Iniciar sesión →'}
                </Link>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              aria-busy={loading}
              className="btn-primary w-full min-h-[48px] px-6 text-[14px] disabled:opacity-60 cursor-pointer"
            >
              {loading ? (isEnglish ? 'Saving...' : 'Guardando...') : (isEnglish ? 'Update password' : 'Actualizar contraseña')}
            </button>
          </form>
          )
        ) : (
          requestSent ? (
            <div className="p-4 rounded-[var(--r-md)] bg-[var(--status-emerald-tint)] border border-[var(--border-featured)] text-[14px] font-medium text-[var(--status-emerald)] space-y-3">
              <p className="m-0">{statusMsg || (isEnglish ? 'Check your inbox for the reset link.' : 'Revisa tu bandeja de entrada para restablecer la contraseña.')}</p>
              <Link href={loginHref} rel="nofollow" className="btn-primary w-full min-h-[44px] inline-flex items-center justify-center text-[14px]">
                {isEnglish ? 'Go to Sign in →' : 'Ir a Iniciar sesión →'}
              </Link>
            </div>
          ) : (
          <form onSubmit={handleRequestReset} className="space-y-4">
            <div>
              <label htmlFor="reset-email" className="block font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
                {isEnglish ? 'Email address' : 'Correo electrónico'}
              </label>
              <input
                id="reset-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="tu@email.com"
                className="w-full min-h-[48px] px-4 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] text-[16px]"
              />
            </div>

            <TurnstileWidget
              onTokenChange={setTurnstileToken}
              resetKey={turnstileResetKey}
              className="flex justify-center"
            />

            {errorMsg && (
              <div role="alert" className="p-3.5 rounded-[var(--r-md)] bg-[var(--status-danger-tint)] border border-[var(--border-subtle)] text-[13px] font-medium text-[var(--status-danger)] space-y-2.5">
                <p className="m-0">{errorMsg}</p>
                <button
                  type="button"
                  onClick={() => {
                    try {
                      sessionStorage.removeItem(RESET_TOKEN_SESSION_KEY);
                    } catch {}
                    setToken('');
                    setErrorMsg('');
                    setStatusMsg('');
                  }}
                  className="btn-secondary w-full min-h-[44px] px-4 text-[13px] cursor-pointer"
                >
                  {isEnglish ? 'Request a new recovery link' : 'Solicitar un nuevo enlace de recuperación'}
                </button>
              </div>
            )}
            {statusMsg && (
              <div className="p-3.5 rounded-[var(--r-md)] bg-[var(--status-emerald-tint)] border border-[var(--border-featured)] text-[13px] font-medium text-[var(--status-emerald)]">
                {statusMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              aria-busy={loading}
              className="btn-primary w-full min-h-[48px] px-6 text-[14px] disabled:opacity-60 cursor-pointer"
            >
              {loading ? (isEnglish ? 'Sending...' : 'Enviando...') : (isEnglish ? 'Send recovery link' : 'Enviar enlace de recuperación')}
            </button>
          </form>
          )
        )}

        <p className="text-center text-[13px] text-[var(--text-muted)]">
          <Link href={loginHref} rel="nofollow" className="font-medium text-[var(--accent-primary)] hover:underline">
            ← {isEnglish ? 'Back to Sign in' : 'Volver a Iniciar sesión'}
          </Link>
        </p>
      </div>
    </main>
  );
}

export default function RecuperarPasswordPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[var(--bg-canvas)] flex items-center justify-center">
          <div className="w-10 h-10 border-4 border-[var(--border-subtle)] border-t-[var(--accent-primary)] rounded-full animate-spin" />
        </div>
      }
    >
      <RecuperarPasswordContent />
    </Suspense>
  );
}
