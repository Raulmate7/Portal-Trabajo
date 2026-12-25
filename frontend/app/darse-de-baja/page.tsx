'use client';

import { useState, useEffect, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import TurnstileWidget from '@/components/TurnstileWidget';

function UnsubscribeContent() {
  const searchParams = useSearchParams();
  const isEnglish = searchParams.get('lang') === 'en';
  const rawEmail = searchParams.get('email') || '';
  const rawToken = searchParams.get('token') || '';
  const successParam = searchParams.get('success') === 'true';

  const [email, setEmail] = useState(() => (rawToken ? rawEmail : ''));
  const [token, setToken] = useState(() => rawToken);
  const [confirmed, setConfirmed] = useState(successParam);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [manualEmail, setManualEmail] = useState('');
  const [manualLoading, setManualLoading] = useState(false);
  const [manualMessage, setManualMessage] = useState('');
  const [manualIsError, setManualIsError] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const [downgradedWeekly, setDowngradedWeekly] = useState(false);
  const [downgradeLoading, setDowngradeLoading] = useState(false);
  const [downgradeError, setDowngradeError] = useState('');

  // R3-M02-008: Cero auto-POST destructivo al montar (protege frente a escáneres Safe Links/Barracuda con JS).
  useEffect(() => {
    const targetEmail = rawToken ? rawEmail : '';
    const targetToken = rawToken;
    if (targetEmail && targetToken) {
      setEmail(targetEmail);
      setToken(targetToken);
    } else if (!confirmed && typeof window !== 'undefined') {
      try {
        const stored = sessionStorage.getItem('unsub_confirmed_email');
        if (stored) {
          setEmail(stored);
          setConfirmed(true);
        }
      } catch {}
    }
  }, [rawEmail, rawToken, confirmed]);

  const handleRequestLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualEmail.trim()) return;

    setManualLoading(true);
    setManualMessage('');
    setManualIsError(false);

    try {
      const res = await fetch('/api/unsubscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: manualEmail.trim(), action: 'request_link', turnstileToken }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        setManualIsError(false);
        setManualMessage(data.message || 'Te hemos enviado un enlace de cancelación a tu correo.');
      } else {
        setManualIsError(true);
        setManualMessage(data.error || 'No se pudo enviar el enlace de cancelación.');
        setTurnstileResetKey((k) => k + 1);
      }
    } catch {
      setManualIsError(true);
      setManualMessage('Error de conexión al solicitar el enlace.');
      setTurnstileResetKey((k) => k + 1);
    } finally {
      setManualLoading(false);
    }
  };

  const handleConfirmUnsubscribe = async () => {
    if (!email || !token) {
      setError('Faltan parámetros necesarios para confirmar la cancelación.');
      return;
    }

    setLoading(true);
    setError('');

    try {
      const res = await fetch('/api/unsubscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, token }),
      });

      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setConfirmed(true);
        if (typeof window !== 'undefined') {
          try {
            sessionStorage.setItem('unsub_confirmed_email', email);
          } catch {}
          const url = new URL(window.location.href);
          url.searchParams.delete('email');
          url.searchParams.delete('token');
          window.history.replaceState({}, '', url.pathname + (url.search ? url.search : ''));
        }
      } else {
        setError(data.error || (isEnglish ? 'Could not verify the unsubscribe link.' : 'No se pudo verificar el enlace de cancelación.'));
      }
    } catch {
      setError('Error de conexión al procesar la baja.');
    } finally {
      setLoading(false);
    }
  };

  const handleDowngradeWeekly = async () => {
    if (!email || !token || downgradeLoading) return;
    setDowngradeLoading(true);
    setDowngradeError('');
    try {
      const res = await fetch('/api/unsubscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, token, action: 'downgrade_weekly' }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        setDowngradedWeekly(true);
      } else {
        setDowngradeError(data?.error || 'No se pudo actualizar tu preferencia.');
      }
    } catch {
      setDowngradeError('Error de conexión al actualizar la frecuencia.');
    } finally {
      setDowngradeLoading(false);
    }
  };

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex items-center justify-center p-4">
      <div className="ledger-card max-w-md w-full bg-[var(--bg-surface)] p-8 md:p-10 text-center">
        {confirmed ? (
          <>
            <span className="inline-flex items-center px-3 py-1 rounded-[var(--r-sm)] bg-[var(--status-danger-tint)] text-[var(--status-danger)] font-mono text-[13px] font-medium mb-4">
              {downgradedWeekly
                ? (isEnglish ? 'Preference updated' : 'Preferencia actualizada')
                : (isEnglish ? 'Unsubscribed' : 'Baja confirmada')}
            </span>

            <h1 className="text-2xl md:text-3xl font-medium mb-4 tracking-tight text-[var(--text-primary)]">
              {downgradedWeekly
                ? (isEnglish ? 'Weekly digest enabled' : 'Resumen semanal activado')
                : (isEnglish ? 'Subscription cancelled' : 'Suscripción Cancelada')}
            </h1>

            <p className="text-[var(--text-secondary)] text-[14px] md:text-[15px] leading-relaxed mb-6">
              {downgradedWeekly
                ? (isEnglish
                    ? `We switched your alerts${email ? ` (${email})` : ''} to a single curated weekly digest.`
                    : `Hemos cambiado tus alertas${email ? ` (${email})` : ''} a un único resumen semanal seleccionado sin spam.`)
                : (isEnglish
                    ? `We are sorry to see you go${email ? ` (${email})` : ''}. Your email has been removed from our mailing list.`
                    : `Sentimos verte marchar${email ? ` (${email})` : ''}. Hemos eliminado tu dirección de correo electrónico de nuestra lista de envíos y ya no recibirás alertas de empleo.`)}
            </p>

            {!downgradedWeekly && email && token && (
              <div className="p-4 mb-6 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-left space-y-2">
                <p className="text-[13px] text-[var(--text-secondary)] m-0">
                  {isEnglish
                    ? 'Receiving too many emails? Switch to just 1 curated weekly digest.'
                    : '¿Recibías demasiados correos? Puedes pasar a recibir solo 1 resumen semanal con las mejores ofertas.'}
                </p>
                <button
                  type="button"
                  onClick={handleDowngradeWeekly}
                  disabled={downgradeLoading}
                  className="btn-secondary w-full min-h-[44px] text-[13px] cursor-pointer disabled:opacity-60"
                >
                  {downgradeLoading
                    ? (isEnglish ? 'Updating...' : 'Actualizando...')
                    : (isEnglish ? 'Switch to weekly digest →' : 'Cambiar a resumen semanal →')}
                </button>
                {downgradeError && (
                  <p role="alert" className="text-[12px] text-[var(--status-danger)] m-0">{downgradeError}</p>
                )}
              </div>
            )}

            <p className="text-[var(--text-muted)] text-[13px] mb-8 leading-relaxed">
              {isEnglish
                ? 'If you unsubscribed by mistake, you can subscribe again at any time from the homepage.'
                : 'Si te has dado de baja por error, puedes volver a suscribirte en cualquier momento desde la página de inicio.'}
            </p>

            <div className="flex flex-col gap-3">
              <Link
                href={isEnglish ? '/?lang=en' : '/'}
                className="btn-primary w-full min-h-[44px] flex items-center justify-center text-[14px]"
              >
                {isEnglish ? 'Go to job board' : 'Ir al Buscador General'}
              </Link>
            </div>
          </>
        ) : email && token ? (
          <>
            <span className="inline-flex items-center px-3 py-1 rounded-[var(--r-sm)] bg-[var(--status-amber-tint)] text-[var(--status-amber)] font-mono text-[13px] font-medium mb-4">
              {isEnglish ? 'Confirmation required' : 'Confirmación requerida'}
            </span>

            <h1 className="text-2xl md:text-3xl font-medium mb-4 tracking-tight text-[var(--text-primary)]">
              {isEnglish ? 'Confirm Unsubscribe' : 'Confirmar Cancelación'}
            </h1>

            <p className="text-[var(--text-secondary)] text-[14px] md:text-[15px] leading-relaxed mb-3">
              {isEnglish
                ? 'Are you sure you want to stop receiving job alerts for:'
                : '¿Estás seguro de que deseas cancelar la recepción de ofertas de empleo para:'}
            </p>
            <p className="text-[var(--accent-primary)] font-mono text-[14px] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] px-3 py-1.5 rounded-[var(--r-sm)] inline-block mb-6 break-all">
              {email}
            </p>

            {error && (
              <div role="alert" className="bg-[var(--status-danger-tint)] border border-[var(--border-subtle)] text-[var(--status-danger)] text-[13px] p-3.5 rounded-[var(--r-md)] mb-6">
                {error}
              </div>
            )}

            <div className="flex flex-col gap-3">
              <button
                onClick={handleConfirmUnsubscribe}
                disabled={loading}
                className="w-full min-h-[48px] bg-[var(--status-danger)] hover:opacity-90 disabled:opacity-50 text-white font-medium px-6 rounded-[var(--r-btn)] transition-opacity text-[14px] cursor-pointer"
              >
                {loading
                  ? (isEnglish ? 'Unsubscribing...' : 'Cancelando suscripción...')
                  : (isEnglish ? 'Yes, confirm unsubscribe' : 'Sí, confirmar baja definitiva')}
              </button>

              <Link
                href={isEnglish ? '/?lang=en' : '/'}
                className="btn-secondary w-full min-h-[44px] flex items-center justify-center text-[13px]"
              >
                {isEnglish ? 'No, keep my subscription' : 'No, mantener mi suscripción'}
              </Link>
            </div>
          </>
        ) : (
          <>
            <span className="inline-flex items-center px-3 py-1 rounded-[var(--r-sm)] bg-[var(--accent-tint)] text-[var(--accent-primary)] font-mono text-[13px] font-medium mb-4">
              Gestión de alertas
            </span>

            <h1 className="text-2xl font-medium mb-3 tracking-tight text-[var(--text-primary)]">
              Gestión de Baja de Alertas
            </h1>

            <p className="text-[var(--text-secondary)] text-[14px] leading-relaxed mb-6">
              Para cancelar tu suscripción con 1 clic, pulsa el enlace <strong className="text-[var(--text-primary)] font-medium">&quot;Darme de baja en 1 clic&quot;</strong> situado al pie de cualquiera de los correos recibidos.
            </p>

            <div className="p-4 bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded-[var(--r-md)] text-left space-y-3 mb-6">
              <p className="text-[13px] font-medium text-[var(--text-primary)]">
                ¿No tienes el enlace directo o quieres recibir un enlace de cancelación inmediata?
              </p>
              <form onSubmit={handleRequestLink} className="space-y-2.5">
                <input
                  type="email"
                  required
                  value={manualEmail}
                  onChange={(e) => setManualEmail(e.target.value)}
                  placeholder="tu@email.com"
                  className="w-full min-h-[48px] text-[16px] px-3.5 rounded-[var(--r-md)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)]"
                />
                <TurnstileWidget
                  onTokenChange={setTurnstileToken}
                  resetKey={turnstileResetKey}
                  className="flex justify-center"
                />
                <button
                  type="submit"
                  disabled={manualLoading}
                  className="w-full min-h-[44px] text-center bg-[var(--status-danger)] hover:opacity-90 disabled:opacity-50 text-white font-medium px-4 rounded-[var(--r-btn)] transition-opacity text-[14px] cursor-pointer"
                >
                  {manualLoading ? 'Enviando enlace...' : 'Enviar enlace de baja a mi email'}
                </button>
              </form>

              {manualMessage && (
                <p
                  role={manualIsError ? 'alert' : 'status'}
                  className={`text-[13px] border border-[var(--border-subtle)] p-3 rounded-[var(--r-md)] leading-relaxed ${
                    manualIsError
                      ? 'text-[var(--status-danger)] bg-[var(--status-danger-tint)]'
                      : 'text-[var(--accent-primary)] bg-[var(--accent-tint)]'
                  }`}
                >
                  {manualMessage}
                </p>
              )}

              <div className="pt-2 border-t border-[var(--border-subtle)]">
                <a
                  href={`mailto:contacto@portalempleoit.com?subject=${encodeURIComponent('Solicitud de baja de alertas de empleo')}&body=${encodeURIComponent(`Hola equipo de Portal Trabajo IT,\n\nSolicito la baja de mi suscripción de alertas de empleo para el correo: ${manualEmail || '[indica tu email aquí]'}.\n\nGracias.`)}`}
                  className="text-[13px] text-[var(--text-secondary)] hover:text-[var(--accent-primary)] underline block text-center"
                >
                  O solicitar baja manual escribiendo a soporte (contacto@portalempleoit.com)
                </a>
              </div>
              <p className="text-[13px] text-[var(--text-muted)] leading-snug">
                Conforme al Art. 21.2 LSSI y Art. 17 RGPD, la baja es inmediata, gratuita y no requiere justificación.
              </p>
            </div>

            <Link
              href="/"
              className="btn-primary w-full min-h-[44px] flex items-center justify-center text-[14px]"
            >
              Volver al Inicio
            </Link>
          </>
        )}
      </div>
    </main>
  );
}

export default function UnsubscribePage() {
  return (
    <Suspense fallback={
      <main className="min-h-screen bg-[var(--bg-canvas)] flex items-center justify-center p-4">
        <div className="w-8 h-8 border-2 border-[var(--accent-primary)] border-t-transparent rounded-full animate-spin" />
      </main>
    }>
      <UnsubscribeContent />
    </Suspense>
  );
}
