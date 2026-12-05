'use client';

import React, { useState, useEffect, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import TurnstileWidget from '@/components/TurnstileWidget';

function RecuperarPasswordContent() {
  const searchParams = useSearchParams();
  const rawToken = searchParams.get('token') || '';
  const lang = searchParams.get('lang') === 'en' ? 'en' : 'es';
  const isEnglish = lang === 'en';
  const queryParam = isEnglish ? '?lang=en' : '';

  const [token, setToken] = useState(rawToken);
  const [email, setEmail] = useState('');
  const [turnstileToken, setTurnstileToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (rawToken) {
      setToken(rawToken);
      if (typeof window !== 'undefined') {
        const url = new URL(window.location.href);
        url.searchParams.delete('token');
        window.history.replaceState({}, '', url.pathname + (url.search ? url.search : ''));
      }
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
        setStatusMsg(data.message);
      } else {
        setErrorMsg(data.error || 'No se pudo procesar la solicitud.');
      }
    } catch {
      setErrorMsg('Error de red.');
    } finally {
      setLoading(false);
    }
  }

  async function handleConfirmReset(e: React.FormEvent) {
    e.preventDefault();
    setStatusMsg('');
    setErrorMsg('');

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
        setStatusMsg(data.message);
      } else {
        setErrorMsg(data.error || 'El enlace ha caducado o no es válido.');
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
            Seguridad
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
          <form onSubmit={handleConfirmReset} className="space-y-4">
            <div>
              <label className="block font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
                {isEnglish ? 'New password' : 'Nueva contraseña'}
              </label>
              <input
                type="password"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full min-h-[48px] px-4 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] text-[16px]"
              />
            </div>

            <div>
              <label className="block font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
                {isEnglish ? 'Confirm password' : 'Repetir contraseña'}
              </label>
              <input
                type="password"
                required
                minLength={8}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full min-h-[48px] px-4 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] text-[16px]"
              />
            </div>

            {errorMsg && (
              <div role="alert" className="p-3.5 rounded-[var(--r-md)] bg-[var(--status-danger-tint)] border border-[var(--border-subtle)] text-[13px] font-medium text-[var(--status-danger)]">
                {errorMsg}
              </div>
            )}
            {statusMsg && (
              <div className="p-3.5 rounded-[var(--r-md)] bg-[var(--status-emerald-tint)] border border-[var(--border-featured)] text-[13px] font-medium text-[var(--status-emerald)] space-y-2">
                <p>{statusMsg}</p>
                <Link href={`/login${queryParam}`} className="inline-block font-medium underline">
                  {isEnglish ? 'Go to Sign in →' : 'Ir a Iniciar sesión →'}
                </Link>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="btn-primary w-full min-h-[48px] px-6 text-[14px] disabled:opacity-60 cursor-pointer"
            >
              {loading ? 'Guardando...' : 'Actualizar contraseña'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleRequestReset} className="space-y-4">
            <div>
              <label className="block font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
                {isEnglish ? 'Email address' : 'Correo electrónico'}
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="tu@email.com"
                className="w-full min-h-[48px] px-4 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] text-[16px]"
              />
            </div>

            <TurnstileWidget
              onTokenChange={setTurnstileToken}
              className="flex justify-center"
            />

            {errorMsg && (
              <div role="alert" className="p-3.5 rounded-[var(--r-md)] bg-[var(--status-danger-tint)] border border-[var(--border-subtle)] text-[13px] font-medium text-[var(--status-danger)]">
                {errorMsg}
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
              className="btn-primary w-full min-h-[48px] px-6 text-[14px] disabled:opacity-60 cursor-pointer"
            >
              {loading ? 'Enviando...' : 'Enviar enlace de recuperación'}
            </button>
          </form>
        )}

        <p className="text-center text-[13px] text-[var(--text-muted)]">
          <Link href={`/login${queryParam}`} className="font-medium text-[var(--accent-primary)] hover:underline">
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
