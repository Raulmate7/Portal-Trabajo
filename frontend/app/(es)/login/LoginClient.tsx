'use client';

import React, { useState, useEffect, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { generateCandidateLoginLink } from '@/app/actions';
import TurnstileWidget from '@/components/TurnstileWidget';
import { syncLocalCandidateActionsToCloud } from '@/lib/savedJobsStorage';
import { buildAuthHref, sanitizeNextUrl } from '@/lib/urlSafety';

function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const lang = searchParams.get('lang') === 'en' ? 'en' : 'es';
  const isEnglish = lang === 'en';
  const queryParam = isEnglish ? '?lang=en' : '';

  const nextParam = searchParams.get('next') || '';
  const safeNext = sanitizeNextUrl(nextParam, `/mi-perfil${queryParam}`);

  useEffect(() => {
    if (isEnglish) {
      document.title = 'Sign in | Portal Trabajo IT';
    }
  }, [isEnglish]);
  const registerHref = buildAuthHref('/registro', { lang, next: nextParam });
  const forgotHref = buildAuthHref('/recuperar-password', { lang, next: nextParam });
  const verifiedParam = searchParams.get('verified');

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // Acceso alternativo con enlace mágico para antiguos suscriptores sin contraseña
  const [showMagicLink, setShowMagicLink] = useState(false);
  const [magicEmail, setMagicEmail] = useState('');
  const [magicTurnstileToken, setMagicTurnstileToken] = useState('');
  const [magicTurnstileReset, setMagicTurnstileReset] = useState(0);
  const [magicLoading, setMagicLoading] = useState(false);
  const [magicStatus, setMagicStatus] = useState('');
  const [resendEmail, setResendEmail] = useState('');
  const [resendTurnstileToken, setResendTurnstileToken] = useState('');
  const [resendTurnstileReset, setResendTurnstileReset] = useState(0);
  const [resendStatus, setResendStatus] = useState('');
  const [resendLoading, setResendLoading] = useState(false);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg('');
    setLoading(true);

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email.trim(),
          password,
          rememberMe,
        }),
      });
      const data = await res.json();

      if (!res.ok || !data.success) {
        setErrorMsg(
          data.error ||
            (isEnglish ? 'Invalid email or password.' : 'Correo o contraseña incorrectos.')
        );
        return;
      }

      // Sincronizar ofertas guardadas en localStorage + pendingAction nada más iniciar sesión (CAND-001)
      await syncLocalCandidateActionsToCloud().catch(() => {});

      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('auth_state_changed'));
      }
      router.push(safeNext);
      router.refresh();
    } catch {
      setErrorMsg(
        isEnglish
          ? 'Could not connect to the server.'
          : 'No se pudo conectar con el servidor.'
      );
    } finally {
      setLoading(false);
    }
  }

  async function handleMagicRequest(e: React.FormEvent) {
    e.preventDefault();
    if (!magicEmail.trim()) return;
    setMagicLoading(true);
    setMagicStatus('');
    setErrorMsg('');
    try {
      const res = await generateCandidateLoginLink(magicEmail.trim(), magicTurnstileToken);
      if (res.success) {
        setMagicStatus(res.message);
      } else {
        setErrorMsg(res.message || 'No se pudo enviar el enlace.');
        setMagicTurnstileReset((k) => k + 1);
      }
    } catch {
      setErrorMsg('Error de red.');
      setMagicTurnstileReset((k) => k + 1);
    } finally {
      setMagicLoading(false);
    }
  }

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] py-12 px-4 sm:px-6 lg:px-8 flex items-center justify-center">
      <div className="ledger-card w-full max-w-md bg-[var(--bg-surface)] p-6 sm:p-8 space-y-6">
        <div className="space-y-2">
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-[var(--r-sm)] bg-[var(--accent-tint)] text-[var(--accent-primary)] font-mono text-[13px] font-medium uppercase tracking-wider">
            {isEnglish ? 'Sign in' : 'Acceso'}
          </span>
          <h1 className="text-2xl sm:text-3xl font-medium text-[var(--text-primary)] tracking-tight">
            {isEnglish ? 'Sign in' : 'Iniciar sesión'}
          </h1>
          <p className="text-[14px] text-[var(--text-secondary)]">
            {isEnglish
              ? 'Access your saved jobs and email notification settings.'
              : 'Accede a tus ofertas guardadas y gestiona tus preferencias de correo.'}
          </p>
        </div>

        {verifiedParam === 'true' && (
          <div role="status" className="p-3.5 rounded-[var(--r-md)] bg-[var(--status-emerald-tint)] border border-[var(--border-featured)] text-[13px] font-medium text-[var(--status-emerald)]">
            {isEnglish ? 'Your email has been verified. You can now sign in.' : '¡Tu correo electrónico ha sido verificado! Ya puedes iniciar sesión.'}
          </div>
        )}
        {verifiedParam === 'error' && (
          <div role="alert" className="p-3.5 rounded-[var(--r-md)] bg-[var(--status-danger-tint)] border border-[var(--border-subtle)] text-[13px] font-medium text-[var(--status-danger)] space-y-3">
            <p>{isEnglish ? 'Verification link expired or invalid.' : 'El enlace de verificación ha caducado o ya fue utilizado.'}</p>
            <div className="space-y-2 text-[var(--text-primary)] font-normal">
              <input
                type="email"
                value={resendEmail || email}
                onChange={(e) => setResendEmail(e.target.value)}
                placeholder="tu@email.com"
                aria-label={isEnglish ? 'Email for verification resend' : 'Correo para reenviar verificación'}
                className="w-full min-h-[44px] px-3 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[14px]"
              />
              <TurnstileWidget onTokenChange={setResendTurnstileToken} resetKey={resendTurnstileReset} className="flex justify-center" />
              <button
                type="button"
                disabled={resendLoading}
                aria-busy={resendLoading}
                onClick={async () => {
                  const targetEmail = (resendEmail || email).trim();
                  if (!targetEmail) return;
                  setResendLoading(true);
                  setResendStatus('');
                  try {
                    const r = await fetch('/api/auth/resend-verification', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ email: targetEmail, turnstileToken: resendTurnstileToken }),
                    });
                    const d = await r.json().catch(() => ({}));
                    setResendTurnstileReset((k) => k + 1);
                    setResendStatus(d.message || d.error || '');
                  } catch {
                    setResendStatus(isEnglish ? 'Network error.' : 'Error de conexión.');
                  } finally {
                    setResendLoading(false);
                  }
                }}
                className="btn-secondary w-full min-h-[44px] text-[13px] cursor-pointer disabled:opacity-50"
              >
                {resendLoading
                  ? (isEnglish ? 'Sending...' : 'Enviando...')
                  : (isEnglish ? 'Resend verification link' : 'Reenviar enlace de verificación')}
              </button>
              {resendStatus && <p className="text-[12px] text-[var(--text-secondary)]">{resendStatus}</p>}
            </div>
          </div>
        )}

        <form onSubmit={handleLogin} className="space-y-4">
          <div>
            <label htmlFor="login-email" className="block font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
              {isEnglish ? 'Email address' : 'Correo electrónico'}
            </label>
            <input
              id="login-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="tu@email.com"
              className="w-full min-h-[48px] px-4 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)] text-[16px]"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="login-password" className="block font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                {isEnglish ? 'Password' : 'Contraseña'}
              </label>
              <Link
                href={forgotHref}
                rel="nofollow"
                className="text-[13px] font-medium text-[var(--accent-primary)] hover:underline"
              >
                {isEnglish ? 'Forgot password?' : '¿Olvidaste tu contraseña?'}
              </Link>
            </div>
            <div className="relative">
              <input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                required
                maxLength={128}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full min-h-[48px] px-4 pr-20 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)] text-[16px]"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[44px] px-2.5 text-[13px] font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
              >
                {showPassword ? (isEnglish ? 'Hide' : 'Ocultar') : isEnglish ? 'Show' : 'Mostrar'}
              </button>
            </div>
          </div>

          <label className="flex items-center gap-2.5 text-[13px] text-[var(--text-secondary)] cursor-pointer min-h-[44px]">
            <input
              type="checkbox"
              checked={rememberMe}
              onChange={(e) => setRememberMe(e.target.checked)}
              className="h-4 w-4 rounded border-[var(--border-subtle)] accent-[var(--accent-primary)] cursor-pointer"
            />
            <span>{isEnglish ? 'Keep me signed in (30 days)' : 'Mantener sesión iniciada (30 días)'}</span>
          </label>

          {errorMsg && (
            <div role="alert" className="p-3.5 rounded-[var(--r-md)] bg-[var(--status-danger-tint)] border border-[var(--border-subtle)] text-[13px] font-medium text-[var(--status-danger)]">
              {errorMsg}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            aria-busy={loading}
            className="btn-primary w-full min-h-[48px] px-6 text-[15px] disabled:opacity-60 cursor-pointer"
          >
            {loading
              ? isEnglish
                ? 'Signing in...'
                : 'Entrando...'
              : isEnglish
              ? 'Sign in'
              : 'Entrar en mi cuenta'}
          </button>
        </form>

        <div className="border-t border-[var(--border-subtle)] pt-4 text-center space-y-3">
          <p className="text-[14px] text-[var(--text-secondary)]">
            {isEnglish ? "Don't have an account yet? " : '¿Todavía no tienes cuenta? '}
            <Link
              href={registerHref}
              rel="nofollow"
              className="font-medium text-[var(--accent-primary)] hover:underline"
            >
              {isEnglish ? 'Create one free' : 'Regístrate gratis'}
            </Link>
          </p>

          <div>
            <button
              type="button"
              onClick={() => setShowMagicLink(!showMagicLink)}
              className="min-h-[44px] text-[13px] font-medium text-[var(--text-muted)] hover:text-[var(--accent-primary)] underline cursor-pointer"
            >
              {isEnglish
                ? 'Subscribed earlier without password? Request a magic link'
                : '¿Ya estabas suscrito al boletín sin contraseña? Entrar por enlace al correo'}
            </button>

            {showMagicLink && (
              <form onSubmit={handleMagicRequest} className="mt-3 space-y-2.5 text-left bg-[var(--bg-canvas)] p-4 rounded-[var(--r-md)] border border-[var(--border-subtle)]">
                <label
                  htmlFor="magic-login-email"
                  className="block font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)]"
                >
                  {isEnglish ? 'Subscription email' : 'Email de tu suscripción'}
                </label>
                <input
                  id="magic-login-email"
                  type="email"
                  required
                  value={magicEmail}
                  onChange={(e) => setMagicEmail(e.target.value)}
                  placeholder="tu@email.com"
                  className="w-full min-h-[44px] px-3.5 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[14px] text-[var(--text-primary)]"
                />
                <TurnstileWidget
                  onTokenChange={setMagicTurnstileToken}
                  resetKey={magicTurnstileReset}
                  className="flex justify-center"
                />
                <button
                  type="submit"
                  disabled={magicLoading}
                  aria-busy={magicLoading}
                  className="btn-primary w-full min-h-[44px] text-[13px] cursor-pointer"
                >
                  {magicLoading ? 'Enviando...' : 'Enviar enlace de acceso'}
                </button>
                {magicStatus && (
                  <p className="text-[13px] text-[var(--status-emerald)] font-medium">
                    {magicStatus}
                  </p>
                )}
              </form>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[var(--bg-canvas)] flex items-center justify-center">
          <div className="w-10 h-10 border-4 border-[var(--border-subtle)] border-t-[var(--accent-primary)] rounded-full animate-spin" />
        </div>
      }
    >
      <LoginContent />
    </Suspense>
  );
}
