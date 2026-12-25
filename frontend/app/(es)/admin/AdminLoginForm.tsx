'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import TurnstileWidget from '@/components/TurnstileWidget';

interface ChallengeMeta {
  challengeToken: string;
  telegramDelivered: boolean;
  totpAvailable: boolean;
  expiresAtMs: number;
}

export default function AdminLoginForm() {
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [challenge, setChallenge] = useState<ChallengeMeta | null>(null);
  const [remainingSec, setRemainingSec] = useState(300);
  const [code, setCode] = useState('');
  const [trustDevice, setTrustDevice] = useState(false);
  const [requiresTurnstile, setRequiresTurnstile] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const router = useRouter();
  const baseId = useId();
  const otpInputRef = useRef<HTMLInputElement>(null);
  const step2HeadingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (!challenge) return;
    otpInputRef.current?.focus();
    const tick = () => {
      const left = Math.max(0, Math.ceil((challenge.expiresAtMs - Date.now()) / 1000));
      setRemainingSec(left);
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [challenge]);

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password) return;

    setLoading(true);
    setError('');

    try {
      const res = await fetch('/api/admin/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          password,
          ...(requiresTurnstile && turnstileToken ? { turnstileToken } : {}),
        }),
      });

      const data = await res.json();
      if (res.ok && data.success) {
        router.refresh();
        return;
      }

      if (res.ok && data.requires2FA && data.challengeToken) {
        const ttlSec = typeof data.expiresInSec === 'number' && data.expiresInSec > 0 ? data.expiresInSec : 300;
        setChallenge({
          challengeToken: data.challengeToken,
          telegramDelivered: Boolean(data.telegramDelivered),
          totpAvailable: Boolean(data.totpAvailable),
          expiresAtMs: Date.now() + ttlSec * 1000,
        });
        setRemainingSec(ttlSec);
        setCode('');
        return;
      }

      if (data.requiresTurnstile === true || res.status === 401) {
        setRequiresTurnstile(true);
        setTurnstileToken('');
        setTurnstileResetKey((k) => k + 1);
      }
      setError(data.error || 'Acceso denegado.');
    } catch {
      setTurnstileToken('');
      setTurnstileResetKey((k) => k + 1);
      setError('Error de comunicación con el servidor.');
    } finally {
      setLoading(false);
    }
  };

  const handleOtpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!challenge) return;

    const cleanCode = code.replace(/[\s-]+/g, '');
    if (!/^\d{6}$/.test(cleanCode)) {
      setError('Introduce un código de exactamente 6 dígitos.');
      otpInputRef.current?.focus();
      return;
    }

    setLoading(true);
    setError('');

    try {
      const res = await fetch('/api/admin/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          challengeToken: challenge.challengeToken,
          code: cleanCode,
          trustDevice,
        }),
      });

      const data = await res.json();
      if (res.ok && data.success) {
        router.refresh();
        return;
      }

      setError(data.error || 'Código inválido.');
      if (data.restartRequired) {
        setChallenge(null);
        setCode('');
        setTurnstileToken('');
        setTurnstileResetKey((k) => k + 1);
      } else {
        setCode('');
        otpInputRef.current?.focus();
      }
    } catch {
      setError('Error de comunicación con el servidor.');
    } finally {
      setLoading(false);
    }
  };

  const handleBackToPassword = () => {
    setChallenge(null);
    setCode('');
    setError('');
    setTurnstileToken('');
    setTurnstileResetKey((k) => k + 1);
  };

  const passwordId = `${baseId}-password`;
  const otpId = `${baseId}-otp`;
  const otpHintId = `${baseId}-otp-hint`;
  const trustDeviceId = `${baseId}-trust-device`;

  return (
    <main className="min-h-screen flex items-center justify-center bg-[var(--bg-canvas)] p-4">
      <div className="ledger-card w-full max-w-md bg-[var(--bg-surface)] p-8 space-y-6">
        <div className="space-y-2">
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-[var(--r-sm)] bg-[var(--accent-tint)] text-[var(--accent-primary)] font-mono text-[13px] font-medium uppercase tracking-wider">
            {challenge ? 'Paso 2 de 2 · Verificación' : 'Administración'}
          </span>
          <h1
            ref={step2HeadingRef}
            tabIndex={-1}
            className="text-2xl font-medium text-[var(--text-primary)] outline-none"
          >
            {challenge ? 'Código de verificación' : 'Acceso Administrador'}
          </h1>
          <p className="text-[14px] text-[var(--text-secondary)]">
            {challenge
              ? challenge.telegramDelivered
                ? 'Te hemos enviado un código de 6 dígitos por Telegram. Si no te llega, usa tu app autenticadora.'
                : 'Telegram no respondió en este momento. Introduce el código de 6 dígitos de tu app autenticadora (respaldo).'
              : 'Introduce la clave de acceso para verificar tu identidad y recibir el código 2FA.'}
          </p>
        </div>

        {error && (
          <div
            role="alert"
            aria-live="assertive"
            className="bg-[var(--status-danger-tint)] border border-[var(--border-subtle)] text-[var(--status-danger)] text-[13px] p-3.5 rounded-[var(--r-md)] font-medium text-center"
          >
            {error}
          </div>
        )}

        {!challenge ? (
          <form onSubmit={handlePasswordSubmit} method="POST" className="space-y-4">
            <div className="space-y-2">
              <label
                htmlFor={passwordId}
                className="block text-[13px] font-medium text-[var(--text-primary)]"
              >
                Contraseña de administración
              </label>
              <div className="relative">
                <input
                  id={passwordId}
                  type={showPassword ? 'text' : 'password'}
                  name="password"
                  required
                  autoComplete="current-password"
                  placeholder="Contraseña del panel"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (error) setError('');
                  }}
                  className="w-full min-h-[48px] pl-4 pr-20 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)] text-[16px] transition-colors"
                />
                <button
                  type="button"
                  aria-pressed={showPassword}
                  aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[44px] px-2.5 text-[13px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] rounded-[var(--r-sm)] cursor-pointer"
                >
                  {showPassword ? 'Ocultar' : 'Ver'}
                </button>
              </div>
            </div>
            {requiresTurnstile && (
              <div className="space-y-1.5">
                <TurnstileWidget
                  onTokenChange={setTurnstileToken}
                  resetKey={turnstileResetKey}
                  className="flex justify-center"
                />
                {!turnstileToken && (
                  <p className="text-[12px] text-[var(--text-muted)] text-center">
                    Completa la verificación anti-bot para habilitar el botón de acceso.
                  </p>
                )}
              </div>
            )}

            <button
              type="submit"
              disabled={loading || (requiresTurnstile && !turnstileToken)}
              className="btn-primary w-full min-h-[48px] disabled:opacity-50 text-[15px] cursor-pointer"
            >
              {loading ? 'Comprobando...' : 'Continuar →'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleOtpSubmit} method="POST" className="space-y-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor={otpId}
                  className="block text-[13px] font-medium text-[var(--text-primary)]"
                >
                  Código de 6 dígitos
                </label>
                <span className={`font-mono text-[12px] tabular-nums ${remainingSec <= 30 ? 'text-[var(--status-danger)] font-medium' : 'text-[var(--text-muted)]'}`}>
                  {String(Math.floor(remainingSec / 60)).padStart(2, '0')}:{String(remainingSec % 60).padStart(2, '0')}
                </span>
              </div>
              {remainingSec === 0 && (
                <p role="alert" className="text-[12px] text-[var(--status-danger)] font-medium">
                  El código ha caducado. Vuelve atrás para solicitar un nuevo reto 2FA (o usa tu app TOTP si tienes una configurada).
                </p>
              )}
              <p id={otpHintId} className="text-[12px] text-[var(--text-secondary)]">
                {challenge.telegramDelivered
                  ? challenge.totpAvailable
                    ? 'Caduca en 5 min (Telegram) · También válido cualquier código actual de tu app TOTP.'
                    : 'Caduca en 5 minutos (enviado por Telegram, máximo 3 intentos).'
                  : 'Usa el código de 6 dígitos generado por Google Authenticator, Aegis o Apple Contraseñas.'}
              </p>
              <input
                ref={otpInputRef}
                id={otpId}
                type="text"
                name="otp"
                inputMode="numeric"
                autoComplete="one-time-code"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                enterKeyHint="done"
                pattern="\d{6}"
                maxLength={6}
                required
                aria-describedby={otpHintId}
                aria-invalid={Boolean(error)}
                placeholder="000000"
                value={code}
                onChange={(e) => {
                  const digitsOnly = e.target.value.replace(/\D/g, '').slice(0, 6);
                  setCode(digitsOnly);
                  if (error) setError('');
                }}
                className="w-full min-h-[52px] px-4 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] font-mono text-[20px] tracking-[0.35em] text-center focus:outline-none focus:border-[var(--accent-primary)] transition-colors"
              />
            </div>

            <div className="flex items-start gap-3 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-3">
              <input
                id={trustDeviceId}
                name="trustDevice"
                type="checkbox"
                checked={trustDevice}
                onChange={(e) => setTrustDevice(e.target.checked)}
                className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--accent-primary)] cursor-pointer"
              />
              <div className="space-y-0.5">
                <label
                  htmlFor={trustDeviceId}
                  className="block text-[13px] font-medium text-[var(--text-primary)] cursor-pointer"
                >
                  Confiar en este dispositivo durante 30 días
                </label>
                <p className="text-[12px] text-[var(--text-secondary)]">
                  Seguirá pidiendo contraseña al entrar, pero no el código 2FA hasta pasados 30 días. Desmárcalo en equipos compartidos.
                </p>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading || (remainingSec === 0 && !challenge.totpAvailable)}
              className="btn-primary w-full min-h-[48px] disabled:opacity-50 text-[15px] cursor-pointer"
            >
              {loading ? 'Verificando código...' : 'Verificar y entrar →'}
            </button>

            <button
              type="button"
              onClick={handleBackToPassword}
              disabled={loading}
              className="w-full min-h-[44px] rounded-[var(--r-md)] border border-[var(--border-subtle)] text-[13px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
            >
              ← Volver a introducir contraseña
            </button>
          </form>
        )}
      </div>
    </main>
  );
}
