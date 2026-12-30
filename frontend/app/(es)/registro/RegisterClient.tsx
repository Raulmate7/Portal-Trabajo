'use client';

import React, { useState, useEffect, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { LEGAL_CONFIG } from '@/lib/legalConfig';
import TurnstileWidget from '@/components/TurnstileWidget';
import { buildAuthHref, sanitizeNextUrl } from '@/lib/urlSafety';
import { SHARED_TECH_OPTIONS } from '@/lib/techOptions';

const TECH_OPTIONS = SHARED_TECH_OPTIONS;

function RegisterContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const lang = searchParams.get('lang') === 'en' ? 'en' : 'es';
  const isEnglish = lang === 'en';
  const queryParam = isEnglish ? '?lang=en' : '';
  const nextParam = searchParams.get('next') || '';
  const safeNext = sanitizeNextUrl(nextParam, `/mi-perfil${queryParam}`);

  useEffect(() => {
    if (isEnglish) {
      document.title = 'Create account | Portal Trabajo IT';
    }
  }, [isEnglish]);
  const loginHref = buildAuthHref('/login', { lang, next: nextParam });

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [role, setRole] = useState<'candidate' | 'company' | 'recruiter'>('candidate');
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const [privacyError, setPrivacyError] = useState(false);
  const [wantsEmails, setWantsEmails] = useState(false);
  const [selectedTechs, setSelectedTechs] = useState<string[]>([]);
  const [operator, setOperator] = useState<'OR' | 'AND'>('OR');
  const [frequency, setFrequency] = useState<'weekly' | 'daily'>('weekly');
  const [remoteOnly, setRemoteOnly] = useState(false);

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [verificationRequired, setVerificationRequired] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);

  const passwordHasLength = password.length >= 8;
  const passwordHasLetterAndNumber = /[a-zA-Z]/.test(password) && /\d/.test(password);
  const strengthScore =
    (passwordHasLength ? 1 : 0) +
    (passwordHasLetterAndNumber ? 1 : 0) +
    (password.length >= 12 ? 1 : 0);

  const toggleTech = (tech: string) => {
    setSelectedTechs((prev) =>
      prev.includes(tech) ? prev.filter((t) => t !== tech) : [...prev, tech]
    );
  };

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg('');
    setInfoMsg('');

    if (!privacyAccepted) {
      setPrivacyError(true);
      setErrorMsg(
        isEnglish
          ? 'You must accept the Privacy Policy and Terms of Use.'
          : 'Debes aceptar la Política de Privacidad y los Términos de Uso.'
      );
      return;
    }
    setPrivacyError(false);

    setLoading(true);
    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: fullName.trim(),
          email: email.trim(),
          password,
          role,
          privacyAccepted: true,
          wantsEmails,
          techKeywords: selectedTechs.length > 0 ? selectedTechs.join(',') : 'todas',
          techKeywordsJson: JSON.stringify({ techs: selectedTechs, operator, customKeywords: [] }),
          locationPref: remoteOnly ? 'remoto' : 'Remoto/España',
          frequency,
          next: safeNext,
          turnstileToken,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setErrorMsg(
          data.error ||
            (isEnglish ? 'Could not create your account.' : 'No se pudo completar el registro.')
        );
        setTurnstileResetKey((k) => k + 1);
        return;
      }

      if (data.verificationRequired) {
        setTurnstileResetKey((k) => k + 1);
        setVerificationRequired(true);
        setInfoMsg(
          data.message ||
            (isEnglish
              ? 'We have sent a confirmation link to your email. Please verify it to activate your account.'
              : 'Te hemos enviado un enlace de verificación a tu correo. Revisa tu bandeja de entrada para activar tu cuenta.')
        );
        return;
      }

      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('auth_state_changed'));
      }
      router.push(safeNext);
      router.refresh();
    } catch {
      setErrorMsg(
        isEnglish
          ? 'Network error while connecting to the server.'
          : 'Error de conexión con el servidor.'
      );
      setTurnstileResetKey((k) => k + 1);
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] py-12 px-4 sm:px-6 lg:px-8 flex items-center justify-center">
      <div className="ledger-card w-full max-w-lg bg-[var(--bg-surface)] p-6 sm:p-8 space-y-6">
        <div className="space-y-2">
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-[var(--r-sm)] bg-[var(--accent-tint)] text-[var(--accent-primary)] font-mono text-[13px] font-medium uppercase tracking-wider">
            {isEnglish ? 'Register' : 'Registro'}
          </span>
          <h1 className="text-2xl sm:text-3xl font-medium text-[var(--text-primary)] tracking-tight">
            {isEnglish ? 'Create your account' : 'Crear cuenta en Portal Trabajo IT'}
          </h1>
          <p className="text-[14px] text-[var(--text-secondary)]">
            {isEnglish
              ? 'Save jobs in the cloud, sync your streak and manage email alerts.'
              : 'Guarda ofertas en la nube, sincroniza tu actividad y controla si quieres recibir correos.'}
          </p>
        </div>

        {verificationRequired && infoMsg ? (
          <div role="status" className="p-5 rounded-[var(--r-lg)] bg-[var(--bg-canvas)] border border-[var(--border-featured)] space-y-4">
            <div className="space-y-1.5">
              <h2 className="text-[18px] font-medium text-[var(--text-primary)] m-0">
                {isEnglish ? 'Check your inbox' : 'Revisa tu bandeja de entrada'}
              </h2>
              <p className="text-[14px] text-[var(--text-secondary)] m-0">{infoMsg}</p>
              <p className="text-[13px] text-[var(--text-muted)] m-0">
                {isEnglish
                  ? 'If you do not see it within a minute, check your Spam or Promotions folder.'
                  : 'Si no lo ves en un minuto, revisa la carpeta de Spam o Promociones.'}
              </p>
            </div>

            {errorMsg && (
              <div role="alert" className="p-3 rounded-[var(--r-md)] bg-[var(--status-danger-tint)] border border-[var(--border-subtle)] text-[13px] font-medium text-[var(--status-danger)]">
                {errorMsg}
              </div>
            )}

            <TurnstileWidget
              onTokenChange={setTurnstileToken}
              resetKey={turnstileResetKey}
              className="flex justify-center"
            />

            <div className="flex flex-wrap items-center gap-3 text-[13px]">
              <button
                type="button"
                disabled={loading}
                aria-busy={loading}
                onClick={async () => {
                  if (!email.trim()) return;
                  setLoading(true);
                  setErrorMsg('');
                  try {
                    const r = await fetch('/api/auth/resend-verification', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ email: email.trim(), turnstileToken }),
                    });
                    const d = await r.json().catch(() => ({}));
                    setTurnstileResetKey((k) => k + 1);
                    if (r.ok && d.success) {
                      setInfoMsg(d.message);
                    } else {
                      setErrorMsg(d.error || (isEnglish ? 'Could not resend verification.' : 'No se pudo reenviar el enlace.'));
                    }
                  } catch {
                    setErrorMsg(isEnglish ? 'Network error.' : 'Error de conexión.');
                  } finally {
                    setLoading(false);
                  }
                }}
                className="btn-secondary min-h-[44px] px-4 cursor-pointer disabled:opacity-50"
              >
                {isEnglish ? 'Resend verification email' : 'Reenviar enlace de verificación'}
              </button>
              <Link href={loginHref} rel="nofollow" className="btn-primary min-h-[44px] px-4 inline-flex items-center">
                {isEnglish ? 'Go to Sign in →' : 'Ir a Iniciar sesión →'}
              </Link>
            </div>

            <div className="pt-2 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2 text-[13px]">
              <Link href={buildAuthHref('/recuperar-password', { lang, next: nextParam })} rel="nofollow" className="text-[var(--accent-primary)] hover:underline font-medium">
                {isEnglish ? 'Already had an account? Recover password' : '¿Ya tenías cuenta? Recuperar contraseña'}
              </Link>
              <button
                type="button"
                onClick={() => {
                  setVerificationRequired(false);
                  setInfoMsg('');
                  setErrorMsg('');
                }}
                className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline min-h-[44px] cursor-pointer"
              >
                {isEnglish ? 'Use another email' : 'Usar otro correo'}
              </button>
            </div>
          </div>
        ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="reg-fullname" className="block font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
              {isEnglish ? 'Full name' : 'Nombre completo'}
            </label>
            <input
              id="reg-fullname"
              type="text"
              required
              autoComplete="name"
              minLength={2}
              maxLength={120}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Laura García"
              className="w-full min-h-[48px] px-4 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)] text-[16px]"
            />
          </div>

          <div>
            <label htmlFor="reg-email" className="block font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
              {isEnglish ? 'Email address' : 'Correo electrónico'}
            </label>
            <input
              id="reg-email"
              type="email"
              required
              autoComplete="email"
              maxLength={255}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="tu@email.com"
              className="w-full min-h-[48px] px-4 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)] text-[16px]"
            />
          </div>

          <div>
            <label htmlFor="reg-password" className="block font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
              {isEnglish ? 'Password' : 'Contraseña'}
            </label>
            <div className="relative">
              <input
                id="reg-password"
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="new-password"
                minLength={8}
                maxLength={128}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full min-h-[48px] px-4 pr-20 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)] text-[16px]"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[44px] px-2 text-[13px] font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
              >
                {showPassword ? (isEnglish ? 'Hide' : 'Ocultar') : isEnglish ? 'Show' : 'Mostrar'}
              </button>
            </div>
            {password.length > 0 && (
              <div className="mt-2 space-y-1">
                <div className="flex gap-1.5">
                  {[1, 2, 3].map((step) => (
                    <div
                      key={step}
                      className={`h-1.5 flex-1 rounded-full transition-colors ${
                        strengthScore >= step
                          ? strengthScore === 3
                            ? 'bg-[var(--status-emerald)]'
                            : strengthScore === 2
                            ? 'bg-[var(--status-amber)]'
                            : 'bg-[var(--status-danger)]'
                          : 'bg-[var(--border-subtle)]'
                      }`}
                    />
                  ))}
                </div>
                <p className="text-[13px] text-[var(--text-muted)]">
                  {isEnglish
                    ? 'Minimum 8 characters, including letters and numbers.'
                    : 'Mínimo 8 caracteres, incluyendo letras y números.'}
                </p>
              </div>
            )}
          </div>

          <div>
            <span
              id="reg-profile-type-label"
              className="block font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-1.5"
            >
              {isEnglish ? 'Account profile' : 'Tipo de perfil'}
            </span>
            <div role="group" aria-labelledby="reg-profile-type-label" className="grid grid-cols-3 gap-2">
              {[
                { id: 'candidate', label: isEnglish ? 'Candidate' : 'Candidato' },
                { id: 'company', label: isEnglish ? 'Company' : 'Empresa' },
                { id: 'recruiter', label: isEnglish ? 'Recruiter' : 'Reclutador' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={role === opt.id}
                  onClick={() => setRole(opt.id as 'candidate' | 'company' | 'recruiter')}
                  className={`min-h-[44px] px-3 rounded-[var(--r-md)] text-[13px] font-medium border transition-colors cursor-pointer ${
                    role === opt.id
                      ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                      : 'bg-[var(--bg-canvas)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:border-[var(--text-muted)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Opción marcable por el usuario para recibir o no correos electrónicos */}
          <div className="rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--accent-tint)] p-4 space-y-3">
            <label className="flex items-start gap-3 cursor-pointer min-h-[44px]">
              <input
                type="checkbox"
                checked={wantsEmails}
                onChange={(e) => setWantsEmails(e.target.checked)}
                className="mt-1 h-4 w-4 rounded border-[var(--border-subtle)] accent-[var(--accent-primary)] shrink-0 cursor-pointer"
              />
              <span className="text-[14px] text-[var(--text-primary)] leading-snug">
                <strong className="font-medium">
                  {isEnglish
                    ? 'I want to receive emails with IT job alerts, weekly digest and updates (optional)'
                    : 'Quiero recibir correos electrónicos con alertas de empleo IT, boletín semanal y novedades (opcional)'}
                </strong>
                <span className="block text-[13px] text-[var(--text-secondary)] mt-0.5">
                  {isEnglish
                    ? 'Leave unchecked if you only want an account without emails. You can change this anytime in your profile.'
                    : 'Déjala desmarcada si solo quieres crear tu cuenta sin recibir correos. Podrás activarlo o desactivarlo cuando quieras desde tu perfil.'}
                </span>
              </span>
            </label>

            {wantsEmails && (
              <div className="pt-3 border-t border-[var(--border-subtle)] space-y-3">
                <div>
                  <p className="text-[13px] font-medium text-[var(--text-primary)] mb-1.5">
                    {isEnglish ? 'Technologies of interest (optional):' : 'Tecnologías de interés (opcional):'}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {TECH_OPTIONS.map((tech) => {
                      const active = selectedTechs.includes(tech.value);
                      return (
                        <button
                          key={tech.value}
                          type="button"
                          onClick={() => toggleTech(tech.value)}
                          aria-pressed={active}
                          className={`px-3 py-2 min-h-[44px] rounded-[var(--r-sm)] text-[13px] font-medium border transition-colors cursor-pointer ${
                            active
                              ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                              : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
                          }`}
                        >
                          {tech.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
                  <div className="flex items-center gap-2">
                    <label htmlFor="reg-frequency" className="font-medium text-[var(--text-primary)]">
                      {isEnglish ? 'Frequency:' : 'Frecuencia:'}
                    </label>
                    <select
                      id="reg-frequency"
                      value={frequency}
                      onChange={(e) => setFrequency(e.target.value as 'weekly' | 'daily')}
                      className="min-h-[44px] px-3 rounded-[var(--r-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] text-[13px] font-medium"
                    >
                      <option value="weekly">{isEnglish ? 'Weekly' : 'Semanal'}</option>
                      <option value="daily">{isEnglish ? 'Daily' : 'Diaria'}</option>
                    </select>
                  </div>

                  <label className="flex items-center gap-2 cursor-pointer text-[var(--text-primary)] font-medium min-h-[44px]">
                    <input
                      type="checkbox"
                      checked={remoteOnly}
                      onChange={(e) => setRemoteOnly(e.target.checked)}
                      className="h-4 w-4 rounded accent-[var(--accent-primary)]"
                    />
                    {isEnglish ? 'Remote only' : 'Solo remoto'}
                  </label>
                </div>

                <div className="flex items-center gap-2 text-[13px]">
                  <span className="font-medium text-[var(--text-primary)]">
                    {isEnglish ? 'Match rule:' : 'Coincidencia:'}
                  </span>
                  {(['OR', 'AND'] as const).map((op) => (
                    <button
                      key={op}
                      type="button"
                      onClick={() => setOperator(op)}
                      aria-pressed={operator === op}
                      className={`px-3 min-h-[44px] rounded-[var(--r-sm)] border font-medium cursor-pointer ${
                        operator === op
                          ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                          : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
                      }`}
                    >
                      {op === 'OR' ? (isEnglish ? 'Any (OR)' : 'Alguna (OR)') : (isEnglish ? 'All (AND)' : 'Todas (AND)')}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Casilla obligatoria de Privacidad y Términos */}
          <label
            htmlFor="reg-privacy"
            className="flex items-start gap-2.5 text-[13px] text-[var(--text-secondary)] cursor-pointer pt-1 min-h-[44px]"
          >
            <input
              id="reg-privacy"
              type="checkbox"
              checked={privacyAccepted}
              aria-invalid={privacyError || undefined}
              aria-describedby={privacyError ? 'reg-privacy-error' : undefined}
              onChange={(e) => {
                setPrivacyAccepted(e.target.checked);
                if (e.target.checked) setPrivacyError(false);
              }}
              className="mt-1 h-4 w-4 rounded border-[var(--border-subtle)] accent-[var(--accent-primary)] shrink-0 cursor-pointer"
            />
            <span className="leading-snug">
              {isEnglish ? 'I have read and accept the ' : 'He leído y acepto la '}
              <Link href="/privacy" target="_blank" className="text-[var(--accent-primary)] underline font-medium">
                {isEnglish ? 'Privacy Policy' : 'Política de Privacidad'}
              </Link>
              {isEnglish ? ' and ' : ' y los '}
              <Link href="/terminos" target="_blank" className="text-[var(--accent-primary)] underline font-medium">
                {isEnglish ? 'Terms of Use' : 'Términos de Uso'}
              </Link>
              . *
            </span>
          </label>

          {errorMsg && (
            <div
              id={privacyError ? 'reg-privacy-error' : undefined}
              role="alert"
              className="p-3.5 rounded-[var(--r-md)] bg-[var(--status-danger-tint)] border border-[var(--border-subtle)] text-[13px] font-medium text-[var(--status-danger)]"
            >
              {errorMsg}
            </div>
          )}

          <TurnstileWidget
            onTokenChange={setTurnstileToken}
            resetKey={turnstileResetKey}
            className="flex justify-center"
          />

          <button
            type="submit"
            disabled={loading}
            aria-busy={loading}
            className="btn-primary w-full min-h-[48px] px-6 text-[15px] disabled:opacity-60 cursor-pointer"
          >
            {loading
              ? isEnglish
                ? 'Creating account...'
                : 'Creando cuenta...'
              : isEnglish
              ? 'Create account'
              : 'Crear mi cuenta'}
          </button>
        </form>
        )}

        <div className="p-3.5 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[13px] text-[var(--text-muted)] leading-relaxed">
          <p>
            <strong>Responsable:</strong> {LEGAL_CONFIG.owner} ({LEGAL_CONFIG.email}).{' '}
            <strong>Finalidad:</strong> Gestión de tu cuenta de usuario (Art. 6.1.b RGPD) y, únicamente si marcas la casilla opcional, envío de alertas y boletín IT (Art. 6.1.a RGPD).
          </p>
        </div>

        <p className="text-center text-[14px] text-[var(--text-secondary)]">
          {isEnglish ? 'Already have an account? ' : '¿Ya tienes cuenta? '}
          <Link href={loginHref} rel="nofollow" className="font-medium text-[var(--accent-primary)] hover:underline">
            {isEnglish ? 'Sign in' : 'Iniciar sesión'}
          </Link>
        </p>
      </div>
    </main>
  );
}

export default function RegistroPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[var(--bg-canvas)] flex items-center justify-center">
          <div className="w-10 h-10 border-4 border-[var(--border-subtle)] border-t-[var(--accent-primary)] rounded-full animate-spin" />
        </div>
      }
    >
      <RegisterContent />
    </Suspense>
  );
}
