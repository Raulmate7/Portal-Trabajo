'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { subscribeUser } from '@/app/actions';
import { sendSafeGAEvent, trackPortalMetric } from '@/lib/analytics';
import { getSharedAuthState } from '@/lib/clientAuthState';
import TurnstileWidget from '@/components/TurnstileWidget';
import AccessibleModal from '@/components/AccessibleModal';
import { extractJobTechs } from '@/lib/techExtract';
import { markLocalJobApplied } from '@/lib/savedJobsStorage';


interface ApplyButtonProps {
  url: string;
  company: string;
  title: string;
  lang?: string;
  jobId?: string | number;
  detectedTech?: string | null;
  modalRole?: 'standalone' | 'trigger' | 'host-only';
}

export default function ApplyButton({
  url,
  company,
  title,
  lang,
  jobId,
  detectedTech: detectedTechProp,
  modalRole = 'standalone',
}: ApplyButtonProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const [status, setStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [message, setMessage] = useState('');
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const [hasSubscribedOrAuth, setHasSubscribedOrAuth] = useState(false);
  const successCtaRef = useRef<HTMLAnchorElement>(null);
  const applyMetricTrackedRef = useRef(false);

  const isEnglish = lang === 'en';
  const fastTargetHref = jobId
    ? `/redirect/${jobId}?fast=1${isEnglish ? '&lang=en' : ''}`
    : url;

  useEffect(() => {
    let active = true;
    try {
      if (localStorage.getItem('portal_subscribed') === '1') {
        setHasSubscribedOrAuth(true);
      }
    } catch {}
    getSharedAuthState()
      .then((authState) => {
        if (active && authState.authenticated) {
          setHasSubscribedOrAuth(true);
        }
      })
      .catch(() => {});
    const onOpenEvent = (event: Event) => {
      if (modalRole !== 'host-only') return;
      const custom = event as CustomEvent<{ jobId?: string | number }>;
      if (custom.detail?.jobId !== undefined && String(custom.detail.jobId) !== String(jobId ?? '')) {
        return;
      }
      setIsOpen(true);
    };
    const onSubscribedEvent = () => {
      if (active) setHasSubscribedOrAuth(true);
    };
    if (modalRole === 'host-only') {
      window.addEventListener('portal:open-apply-modal', onOpenEvent);
    }
    window.addEventListener('portal:apply-subscribed', onSubscribedEvent);
    return () => {
      active = false;
      if (modalRole === 'host-only') {
        window.removeEventListener('portal:open-apply-modal', onOpenEvent);
      }
      window.removeEventListener('portal:apply-subscribed', onSubscribedEvent);
    };
  }, [modalRole, jobId]);

  useEffect(() => {
    if (status === 'success') {
      window.requestAnimationFrame(() => {
        successCtaRef.current?.focus();
      });
    }
  }, [status]);

  const handleTrackDirectClick = () => {
    markLocalJobApplied(jobId);
    if (!applyMetricTrackedRef.current) {
      applyMetricTrackedRef.current = true;
      trackPortalMetric({
        eventType: 'apply_click',
        entitySlug: jobId ? String(jobId) : undefined,
      });
    }
    sendSafeGAEvent({ event: 'click_apply', value: 'direct', company, job_title: title });
  };

  const handleOpenModal = (e: React.MouseEvent) => {
    e.preventDefault();
    if (modalRole === 'trigger') {
      window.dispatchEvent(new CustomEvent('portal:open-apply-modal', { detail: { jobId } }));
      return;
    }
    setIsOpen(true);
  };

  const handleCloseModal = () => {
    setIsOpen(false);
    setStatus('idle');
    setEmail('');
    setPrivacyAccepted(false);
    setMessage('');
  };

  const handleDirectRedirect = () => {
    markLocalJobApplied(jobId);
    trackPortalMetric({
      eventType: 'apply_click',
      entitySlug: jobId ? String(jobId) : undefined,
    });
    sendSafeGAEvent({ event: 'click_apply', value: 'direct', company, job_title: title });
    if (jobId) {
      window.open(fastTargetHref, '_blank', 'noopener,noreferrer');
    } else {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
    handleCloseModal();
  };

  const handleSubscribeAndRedirect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email) return;

    if (!privacyAccepted) {
      setStatus('error');
      setMessage(isEnglish ? 'You must accept the Privacy Policy to subscribe.' : 'Debes aceptar la Política de Privacidad para suscribirte.');
      return;
    }

    setStatus('loading');

    // Preparar datos de suscripción basados en la oferta actual
    const formData = new FormData();
    formData.append('email', email);
    formData.append('pathname', typeof window !== 'undefined' ? window.location.pathname : '');
    formData.append('privacy_accepted', 'true');
    
    // Inferir tecnología usando prop o catálogo ampliado de techExtract
    const titleLower = title.toLowerCase();
    const resolvedTech = detectedTechProp || extractJobTechs({ title })[0]?.query || '';
    if (resolvedTech) {
      formData.append('tech_keywords', resolvedTech);
    }
    
    // Si la oferta dice remoto, preconfigurar remoto
    const isRemote = titleLower.includes('remoto') || titleLower.includes('remote') || titleLower.includes('teletrabajo');
    if (isRemote) {
      formData.append('location_pref', 'remoto');
    }
    formData.append('turnstileToken', turnstileToken);

    const result = await subscribeUser(formData);

    if (result.success) {
      setStatus('success');
      setHasSubscribedOrAuth(true);
      markLocalJobApplied(jobId);
      try {
        localStorage.setItem('portal_subscribed', '1');
      } catch {}
      window.dispatchEvent(new CustomEvent('portal:apply-subscribed'));
      setMessage(
        isEnglish
          ? 'Subscribed successfully! Click below to open the job offer in a new tab.'
          : '¡Suscrito correctamente! Haz clic abajo para abrir la oferta en una nueva pestaña.'
      );
      if (!applyMetricTrackedRef.current) {
        applyMetricTrackedRef.current = true;
        trackPortalMetric({
          eventType: 'apply_click',
          entitySlug: jobId ? String(jobId) : undefined,
        });
      }
      // Disparar eventos de conversión en GA4 con consentimiento verificado
      sendSafeGAEvent({ event: 'newsletter_signup', value: 'apply_modal', company, job_title: title });
      sendSafeGAEvent({ event: 'generate_lead', value: 'apply_modal', company, job_title: title });
    } else {
      setStatus('error');
      setMessage(result.message);
      setTurnstileResetKey((k) => k + 1);
    }
  };

  return (
    <>
      {modalRole !== 'host-only' && (hasSubscribedOrAuth ? (
        <a
          href={fastTargetHref}
          target="_blank"
          rel="nofollow noopener noreferrer"
          onClick={handleTrackDirectClick}
          className="btn-primary w-full min-h-[48px] text-[15px] inline-flex items-center justify-center text-center"
        >
          {isEnglish ? `Go directly to job at ${company} →` : `Ir directo a la oferta en ${company} →`}
        </a>
      ) : (
        <button
          onClick={handleOpenModal}
          className="btn-primary w-full min-h-[48px] text-[15px]"
        >
          {isEnglish ? `Apply at ${company} →` : `Solicitar empleo en ${company} →`}
        </button>
      ))}

      {modalRole !== 'trigger' && (
      <AccessibleModal
        isOpen={isOpen}
        onClose={handleCloseModal}
        labelledBy="apply-modal-title"
        overlayClassName="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60"
      >
        {/* Modal Container */}
        <div className="relative w-full max-w-md ledger-card border-[var(--border-strong)] shadow-[var(--shadow-overlay)] p-6 overflow-hidden text-[var(--text-primary)]">
            {/* Botón cerrar (44x44px) */}
            <button
              onClick={handleCloseModal}
              className="absolute top-2.5 right-2.5 w-11 h-11 rounded-[var(--r-md)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer transition-colors"
              title={isEnglish ? 'Close' : 'Cerrar'}
              aria-label={isEnglish ? 'Close' : 'Cerrar'}
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>

            {/* Icono de Alerta */}
            <div className="flex justify-center mb-4">
              <div className="w-12 h-12 bg-[var(--accent-tint)] border border-[var(--border-accent)] text-[var(--accent-primary)] rounded-[var(--r-lg)] flex items-center justify-center">
                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.75" d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                </svg>
              </div>
            </div>

            {/* Título */}
            <h3 id="apply-modal-title" className="text-[20px] font-medium tracking-[-0.02em] text-center mb-2 leading-tight">
              {isEnglish
                ? 'Don\'t miss similar opportunities'
                : 'No dejes pasar ofertas similares'}
            </h3>

            {/* Subtítulo */}
            <p className="text-[14px] text-[var(--text-secondary)] text-center mb-5 leading-relaxed">
              {isEnglish
                ? `Before applying at ${company}, subscribe to receive new tech alerts matching your profile.`
                : `Antes de ir a la web de ${company}, suscríbete para recibir alertas de nuevos empleos tech.`}
            </p>

            {status === 'success' ? (
              <div className="space-y-4">
                <div className="bg-[var(--status-emerald-tint)] border border-[var(--status-emerald)]/30 text-[var(--status-emerald)] p-4 rounded-[var(--r-md)] text-center font-medium text-[14px]">
                  {message}
                </div>
                <a
                  ref={successCtaRef}
                  href={fastTargetHref}
                  target="_blank"
                  rel="nofollow noopener noreferrer"
                  onClick={() => {
                    if (!applyMetricTrackedRef.current) {
                      applyMetricTrackedRef.current = true;
                      trackPortalMetric({
                        eventType: 'apply_click',
                        entitySlug: jobId ? String(jobId) : undefined,
                      });
                    }
                    handleCloseModal();
                  }}
                  className="btn-primary w-full min-h-[48px] text-[15px] inline-flex items-center justify-center text-center"
                >
                  {isEnglish ? `Go directly to job at ${company} →` : `Ir directo a la oferta en ${company} →`}
                </a>
              </div>
            ) : (
              <form onSubmit={handleSubscribeAndRedirect} className="space-y-4">
                <div>
                  <label htmlFor="apply-modal-email" className="block text-[14px] font-medium text-[var(--text-primary)] mb-1.5">
                    {isEnglish ? 'Email address' : 'Correo electrónico'}
                  </label>
                  <input
                    id="apply-modal-email"
                    type="email"
                    required
                    placeholder="tu@email.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full min-h-[48px] px-3.5 py-2.5 rounded-[var(--r-md)] bg-[var(--bg-surface)] border border-[var(--border-strong)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)] text-[16px]"
                  />
                </div>

                <label className="flex items-start gap-2.5 text-[13px] text-[var(--text-secondary)] cursor-pointer text-left">
                  <input
                    type="checkbox"
                    required
                    checked={privacyAccepted}
                    onChange={(e) => setPrivacyAccepted(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded-[var(--r-sm)] border-[var(--border-strong)] text-[var(--accent-primary)]"
                  />
                  <span>
                    {isEnglish ? 'I have read and accept the ' : 'He leído y acepto la '}
                    <Link href="/privacy" target="_blank" className="text-[var(--accent-primary)] underline">
                      {isEnglish ? 'Privacy Policy' : 'Política de Privacidad'}
                    </Link>
                    {isEnglish ? ' and agree to receive job alerts.*' : ' y consiento recibir alertas de ofertas tech.*'}
                  </span>
                </label>

                {/* Primera capa informativa AEPD (RGPD Art. 13, >=13px) */}
                <div className="p-3 bg-[var(--bg-subtle)] border border-[var(--border-subtle)] rounded-[var(--r-md)] text-[13px] text-[var(--text-muted)] text-left space-y-1">
                  <p className="m-0"><strong className="font-medium text-[var(--text-secondary)]">Responsable:</strong> Portal Trabajo IT.</p>
                  <p className="m-0"><strong className="font-medium text-[var(--text-secondary)]">Finalidad:</strong> {isEnglish ? 'Sending tech job alerts.' : 'Envío de alertas de empleo tech.'}</p>
                  <p className="m-0"><strong className="font-medium text-[var(--text-secondary)]">Legitimación:</strong> {isEnglish ? 'Your express consent (Art. 6.1.a GDPR).' : 'Tu consentimiento expreso (Art. 6.1.a RGPD).'}</p>
                  <p className="m-0"><strong className="font-medium text-[var(--text-secondary)]">Destinatarios:</strong> {isEnglish ? 'No third-party transfer except technical delivery.' : 'Plataforma de envío (Resend). Sin cesión a terceros.'}</p>
                  <p className="m-0"><strong className="font-medium text-[var(--text-secondary)]">Derechos:</strong> {isEnglish ? 'Access, rectification, erasure and 1-click unsubscribe (' : 'Acceso, rectificación, supresión y baja en 1 clic ('}<Link href="/privacy" className="text-[var(--accent-primary)] underline">{isEnglish ? 'Privacy Policy' : 'Política de Privacidad'}</Link>).</p>
                </div>

                <TurnstileWidget
                  onTokenChange={setTurnstileToken}
                  resetKey={turnstileResetKey}
                  className="flex justify-center"
                />

                <div className="flex flex-col gap-2.5">
                  <button
                    type="submit"
                    disabled={status === 'loading'}
                    className="btn-primary w-full min-h-[48px] text-[15px] disabled:opacity-60"
                  >
                    {status === 'loading'
                      ? (isEnglish ? 'Subscribing...' : 'Suscribiendo...')
                      : (isEnglish ? 'Subscribe and apply →' : 'Suscribirme y ver oferta →')}
                  </button>

                  <button
                    type="button"
                    onClick={handleDirectRedirect}
                    className="btn-secondary w-full min-h-[44px] text-[14px]"
                  >
                    {isEnglish ? 'Continue directly without subscribing →' : 'Continuar directamente sin suscribirme →'}
                  </button>
                </div>

                {status === 'error' && (
                  <p className="text-[var(--status-danger)] text-[13px] text-center mt-2 leading-relaxed">{message}</p>
                )}
              </form>
            )}
        </div>
      </AccessibleModal>
      )}
    </>
  );
}
