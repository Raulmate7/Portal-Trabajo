'use client';

import React, { useState, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { LEGAL_CONFIG } from '@/lib/legalConfig';
import TurnstileWidget from '@/components/TurnstileWidget';

const TECH_OPTIONS = [
  'React',
  'Node.js',
  'Python',
  'Java',
  'Cloud / DevOps',
  'TypeScript',
  'PHP / Laravel',
  'SQL',
  'C# / .NET',
  'Go',
];

function RegisterContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const lang = searchParams.get('lang') === 'en' ? 'en' : 'es';
  const isEnglish = lang === 'en';
  const queryParam = isEnglish ? '?lang=en' : '';

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [role, setRole] = useState<'candidate' | 'company' | 'recruiter'>('candidate');
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const [wantsEmails, setWantsEmails] = useState(false);
  const [selectedTechs, setSelectedTechs] = useState<string[]>([]);
  const [frequency, setFrequency] = useState<'weekly' | 'daily'>('weekly');
  const [remoteOnly, setRemoteOnly] = useState(false);

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [turnstileToken, setTurnstileToken] = useState('');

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

    if (!privacyAccepted) {
      setErrorMsg(
        isEnglish
          ? 'You must accept the Privacy Policy and Terms of Use.'
          : 'Debes aceptar la Política de Privacidad y los Términos de Uso.'
      );
      return;
    }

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
          locationPref: remoteOnly ? 'remoto' : 'Remoto/España',
          frequency,
          turnstileToken,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setErrorMsg(
          data.error ||
            (isEnglish ? 'Could not create your account.' : 'No se pudo completar el registro.')
        );
        return;
      }

      if (data.verificationRequired) {
        setInfoMsg(
          data.message ||
            (isEnglish
              ? 'If your email is eligible, we have sent you a confirmation link.'
              : 'Si tu correo es elegible, te hemos enviado un enlace de verificación.')
        );
        return;
      }

      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('auth_state_changed'));
      }
      router.push(`/mi-perfil${queryParam}`);
      router.refresh();
    } catch {
      setErrorMsg(
        isEnglish
          ? 'Network error while connecting to the server.'
          : 'Error de conexión con el servidor.'
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] py-12 px-4 sm:px-6 lg:px-8 flex items-center justify-center">
      <div className="ledger-card w-full max-w-lg bg-[var(--bg-surface)] p-6 sm:p-8 space-y-6">
        <div className="space-y-2">
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-[var(--r-sm)] bg-[var(--accent-tint)] text-[var(--accent-primary)] font-mono text-[13px] font-medium uppercase tracking-wider">
            Registro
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

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
              {isEnglish ? 'Full name' : 'Nombre completo'}
            </label>
            <input
              type="text"
              required
              minLength={2}
              maxLength={120}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder={isEnglish ? 'Laura García' : 'Laura García'}
              className="w-full min-h-[48px] px-4 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)] text-[16px]"
            />
          </div>

          <div>
            <label className="block font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
              {isEnglish ? 'Email address' : 'Correo electrónico'}
            </label>
            <input
              type="email"
              required
              maxLength={255}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="tu@email.com"
              className="w-full min-h-[48px] px-4 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)] text-[16px]"
            />
          </div>

          <div>
            <label className="block font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
              {isEnglish ? 'Password' : 'Contraseña'}
            </label>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                required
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
                className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[40px] px-2 text-[13px] font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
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
            <label className="block font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
              {isEnglish ? 'Account profile' : 'Tipo de perfil'}
            </label>
            <div className="grid grid-cols-3 gap-2">
              {[
                { id: 'candidate', label: isEnglish ? 'Candidate' : 'Candidato' },
                { id: 'company', label: isEnglish ? 'Company' : 'Empresa' },
                { id: 'recruiter', label: isEnglish ? 'Recruiter' : 'Reclutador' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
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
                      const active = selectedTechs.includes(tech);
                      return (
                        <button
                          key={tech}
                          type="button"
                          onClick={() => toggleTech(tech)}
                          className={`px-3 py-1.5 min-h-[36px] rounded-[var(--r-sm)] text-[13px] font-medium border transition-colors cursor-pointer ${
                            active
                              ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                              : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
                          }`}
                        >
                          {tech}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-[var(--text-primary)]">
                      {isEnglish ? 'Frequency:' : 'Frecuencia:'}
                    </span>
                    <select
                      value={frequency}
                      onChange={(e) => setFrequency(e.target.value as 'weekly' | 'daily')}
                      className="min-h-[40px] px-3 rounded-[var(--r-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] text-[13px] font-medium"
                    >
                      <option value="weekly">{isEnglish ? 'Weekly' : 'Semanal'}</option>
                      <option value="daily">{isEnglish ? 'Daily' : 'Diaria'}</option>
                    </select>
                  </div>

                  <label className="flex items-center gap-2 cursor-pointer text-[var(--text-primary)] font-medium min-h-[40px]">
                    <input
                      type="checkbox"
                      checked={remoteOnly}
                      onChange={(e) => setRemoteOnly(e.target.checked)}
                      className="h-4 w-4 rounded accent-[var(--accent-primary)]"
                    />
                    {isEnglish ? 'Remote only' : 'Solo remoto'}
                  </label>
                </div>
              </div>
            )}
          </div>

          {/* Casilla obligatoria de Privacidad y Términos */}
          <label className="flex items-start gap-2.5 text-[13px] text-[var(--text-secondary)] cursor-pointer pt-1 min-h-[44px]">
            <input
              type="checkbox"
              required
              checked={privacyAccepted}
              onChange={(e) => setPrivacyAccepted(e.target.checked)}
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
            <div role="alert" className="p-3.5 rounded-[var(--r-md)] bg-[var(--status-danger-tint)] border border-[var(--border-subtle)] text-[13px] font-medium text-[var(--status-danger)]">
              {errorMsg}
            </div>
          )}
          {infoMsg && (
            <div role="status" className="p-3.5 rounded-[var(--r-md)] bg-[var(--status-emerald-tint)] border border-[var(--border-featured)] text-[13px] font-medium text-[var(--status-emerald)]">
              {infoMsg}
            </div>
          )}

          <TurnstileWidget onTokenChange={setTurnstileToken} className="flex justify-center" />

          <button
            type="submit"
            disabled={loading}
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

        <div className="p-3.5 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[13px] text-[var(--text-muted)] leading-relaxed">
          <p>
            <strong>Responsable:</strong> {LEGAL_CONFIG.owner} ({LEGAL_CONFIG.email}).{' '}
            <strong>Finalidad:</strong> Gestión de tu cuenta de usuario (Art. 6.1.b RGPD) y, únicamente si marcas la casilla opcional, envío de alertas y boletín IT (Art. 6.1.a RGPD).
          </p>
        </div>

        <p className="text-center text-[14px] text-[var(--text-secondary)]">
          {isEnglish ? 'Already have an account? ' : '¿Ya tienes cuenta? '}
          <Link href={`/login${queryParam}`} className="font-medium text-[var(--accent-primary)] hover:underline">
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
