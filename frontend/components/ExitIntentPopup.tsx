"use client";

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { subscribeUser } from '@/app/actions';
import AccessibleModal from '@/components/AccessibleModal';

export default function ExitIntentPopup() {
  const [visible, setVisible] = useState(false);
  const [email, setEmail] = useState('');
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);

  // Garantizar que solo se muestre una única vez por persona de por vida
  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      !window.matchMedia?.('(hover: hover) and (pointer: fine)').matches
    ) {
      return;
    }

    // 1. Si ya se mostró antes o la persona ya está suscrita, no hacer nada jamás
    try {
      const alreadyShown = localStorage.getItem('exit_popup_already_shown');
      const alreadySubscribed = localStorage.getItem('newsletter_subscribed');
      const sessionShown = sessionStorage.getItem('exit_popup_session_shown');

      if (alreadyShown === 'true' || alreadySubscribed === 'true' || sessionShown === 'true') {
        return;
      }
    } catch {
      return;
    }

    // 2. Tiempo mínimo de permanencia en la web (12 segundos) antes de activar la detección.
    // Esto evita que salte nada más entrar si el usuario mueve el ratón hacia las pestañas o buscador.
    let isEligible = false;
    const dwellTimer = setTimeout(() => {
      isEligible = true;
    }, 12000);

    const handleMouseLeave = (e: MouseEvent) => {
      if (!isEligible) return;
      // R3-M04-013: No apilar ni quemar localStorage sobre CookieBanner, menú móvil u otro modal
      if (
        document.documentElement.dataset.cookieBannerOpen === '1' ||
        document.documentElement.dataset.mobileMenuOpen === 'true' ||
        Boolean(document.querySelector('[role="dialog"]'))
      ) {
        return;
      }

      // El usuario mueve el cursor hacia arriba fuera de la ventana del navegador
      if (e.clientY <= 0) {
        try {
          // Doble verificación defensiva
          if (
            localStorage.getItem('exit_popup_already_shown') === 'true' ||
            localStorage.getItem('newsletter_subscribed') === 'true'
          ) {
            return;
          }

          // Marcar de inmediato en localStorage para que NUNCA vuelva a salir a esta persona
          localStorage.setItem('exit_popup_already_shown', 'true');
          sessionStorage.setItem('exit_popup_session_shown', 'true');
        } catch {}

        setVisible(true);
      }
    };

    document.addEventListener('mouseleave', handleMouseLeave);
    return () => {
      clearTimeout(dwellTimer);
      document.removeEventListener('mouseleave', handleMouseLeave);
    };
  }, []);

  const handleClose = () => {
    setVisible(false);
    try {
      localStorage.setItem('exit_popup_already_shown', 'true');
    } catch {}
  };

  const validateEmail = (value: string) => {
    const re = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
    return re.test(value);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateEmail(email)) {
      setError('Por favor, introduce un correo electrónico válido');
      return;
    }

    if (!privacyAccepted) {
      setError('Debes aceptar la Política de Privacidad para suscribirte.');
      return;
    }

    setError('');
    setLoading(true);

    try {
      const formData = new FormData();
      formData.set('email', email);
      formData.set('pathname', typeof window !== 'undefined' ? window.location.pathname : '/');
      formData.set('tech_keywords', 'frontend, backend, react, node, python');
      formData.set('frequency', 'weekly');
      formData.set('privacy_accepted', 'true');

      const result = await subscribeUser(formData);

      if (result.success) {
        setSuccess(true);
        try {
          localStorage.setItem('newsletter_subscribed', 'true');
          localStorage.setItem('exit_popup_already_shown', 'true');
        } catch {}
        setTimeout(() => {
          setVisible(false);
        }, 1800);
      } else {
        setError(result.message || 'Hubo un error al suscribirte.');
      }
    } catch {
      setError('No pudimos conectar con el servidor. Inténtalo más tarde.');
    } finally {
      setLoading(false);
    }
  };

  if (!visible) return null;

  return (
    <AccessibleModal
      isOpen={visible}
      onClose={handleClose}
      labelledBy="exit-intent-modal-title"
      overlayClassName="fixed inset-0 flex items-center justify-center z-[100] bg-[#0b0c0e]/70 p-4 modal-backdrop-enter"
    >
      <div className="bg-[var(--bg-surface)] rounded-[var(--r-lg)] shadow-[var(--shadow-overlay)] max-w-md w-full max-h-[90dvh] overflow-y-auto overscroll-y-contain p-6 sm:p-8 relative border border-[var(--border-subtle)] modal-panel-enter">
        
        {/* Botón Cerrar */}
        <button
          className="absolute top-3 right-3 w-11 h-11 rounded-full bg-[var(--bg-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)] flex items-center justify-center transition-colors cursor-pointer text-lg font-medium"
          onClick={handleClose}
          aria-label="Cerrar ventana emergente"
        >
          ×
        </button>

        {success ? (
          <div className="text-center py-6 space-y-3">
            <h2 id="exit-intent-modal-title" className="text-2xl font-medium text-[var(--text-primary)]">
              Suscripción completada
            </h2>
            <p className="text-[14px] text-[var(--text-secondary)]">
              Recibirás las mejores ofertas y tendencias IT directamente en tu bandeja de entrada.
            </p>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-3 mb-4 pr-8">
              <span className="font-mono text-[13px] font-medium text-[var(--accent-primary)] bg-[var(--accent-tint)] px-3 py-1 rounded-[var(--r-sm)] border border-[var(--border-subtle)]">
                Alerta de empleo IT
              </span>
            </div>

            <h2 id="exit-intent-modal-title" className="text-2xl font-medium mb-2 text-[var(--text-primary)] tracking-tight">
              Alertas Semanales de Empleo Tech
            </h2>
            <p className="text-[14px] text-[var(--text-secondary)] mb-5 leading-relaxed">
              Recibe un resumen periódico con las <strong className="text-[var(--text-primary)] font-medium">ofertas tecnológicas destacadas</strong> en España y salarios actualizados. Suscripción voluntaria y cancelable en 1 clic.
            </p>

              <form onSubmit={handleSubmit} className="flex flex-col gap-3">
              <label htmlFor="exit-intent-email" className="text-[14px] font-medium text-[var(--text-primary)] text-left">
                Correo electrónico
              </label>
              <input
                id="exit-intent-email"
                type="email"
                autoComplete="email"
                inputMode="email"
                spellCheck={false}
                placeholder="tu@email.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={loading}
                aria-invalid={Boolean(error)}
                aria-describedby={error ? 'exit-intent-error' : undefined}
                className="w-full min-h-[48px] border border-[var(--border-control)] bg-[var(--bg-canvas)] rounded-[var(--r-md)] px-4 text-[16px] text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-[var(--accent-primary)] focus-visible:outline-offset-1 transition-colors"
                required
              />

              <label className="flex items-start gap-2.5 text-[13px] text-[var(--text-secondary)] cursor-pointer text-left min-h-[44px]">
                <input
                  type="checkbox"
                  checked={privacyAccepted}
                  onChange={(e) => setPrivacyAccepted(e.target.checked)}
                  required
                  className="mt-1 h-4 w-4 rounded border-[var(--border-control)] accent-[var(--accent-primary)] shrink-0 focus-visible:outline-2 focus-visible:outline-[var(--accent-primary)] focus-visible:outline-offset-2"
                />
                <span>
                  He leído y acepto la{' '}
                  <Link href="/privacy" target="_blank" className="text-[var(--accent-primary)] underline">
                    Política de Privacidad
                  </Link>{' '}
                  y consiento recibir alertas semanales de empleo IT.*
                </span>
              </label>

              {/* Primera capa informativa AEPD (RGPD Art. 13) */}
              <div className="p-3 bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded-[var(--r-md)] text-[13px] text-[var(--text-muted)] text-left space-y-1">
                <p><strong>Responsable:</strong> Portal Trabajo IT.</p>
                <p><strong>Finalidad:</strong> Envío de newsletter y alertas laborales semanales.</p>
                <p><strong>Legitimación:</strong> Tu consentimiento expreso (Art. 6.1.a RGPD).</p>
                <p><strong>Destinatarios:</strong> Plataforma de envío (Resend). No se cede a terceros.</p>
                <p><strong>Derechos:</strong> Baja en 1 clic en cada email o escribiendo a <a href="mailto:contacto@portalempleoit.com" className="text-[var(--accent-primary)] underline">contacto@portalempleoit.com</a> (+ info en <Link href="/privacy" className="text-[var(--accent-primary)] underline">Política de Privacidad</Link>).</p>
              </div>

              {error && (
                <p id="exit-intent-error" role="alert" className="text-[13px] text-[var(--status-danger)] font-medium">{error}</p>
              )}

              <button
                type="submit"
                disabled={loading}
                className="btn-primary w-full cursor-pointer disabled:opacity-50"
              >
                {loading ? 'Suscribiendo...' : 'Suscribirme gratis'}
              </button>

              {/* Opción de rechazo simétrica y neutral (Directrices EDPB 03/2022 y Art. 25 DSA) */}
              <button
                type="button"
                onClick={handleClose}
                className="btn-secondary w-full cursor-pointer text-center"
              >
                No, gracias — continuar navegando
              </button>
            </form>

            <p className="text-[13px] text-[var(--text-muted)] mt-3 text-center">
              Sin spam. Baja inmediata en cada email. Consulta nuestra{' '}
              <Link href="/privacy" className="underline hover:text-[var(--accent-primary)]">
                Política de Privacidad
              </Link>.
            </p>
          </>
        )}
      </div>
    </AccessibleModal>
  );
}
