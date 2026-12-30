'use client';

import { useState } from 'react';
import Link from 'next/link';
import { trackConversionEvent } from '@/lib/analytics';
import { readFirstTouchUtm } from '@/lib/utmAttribution';
import TurnstileWidget from '@/components/TurnstileWidget';

const CONSENT_TEXT_SNAPSHOT =
  'Acepto recibir cada lunes el resumen gratuito de ofertas IT con salario publicado conforme a la Política de Privacidad (DOI requerido).';

export default function AlertsLandingForm() {
  const [email, setEmail] = useState('');
  const [techKeywords, setTechKeywords] = useState('');
  const [modalityPref, setModalityPref] = useState('remoto_es');
  const [levelPref, setLevelPref] = useState('todos');
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const [status, setStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [message, setMessage] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!privacyAccepted) {
      setStatus('error');
      setMessage('Debes aceptar la Política de Privacidad para continuar.');
      return;
    }

    setStatus('loading');
    setMessage('');
    const utms = readFirstTouchUtm();
    trackConversionEvent('newsletter_signup_started', {
      source: 'alertas_landing',
      utm_source: utms.utm_source || 'direct',
    });

    try {
      const res = await fetch('/api/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email.trim(),
          tech_keywords: techKeywords.trim() || 'todas',
          location_pref: modalityPref === 'remoto_es' ? 'Remoto España / UE' : 'España',
          modality_pref: modalityPref,
          level_pref: levelPref,
          frequency: 'weekly',
          source: 'alertas_landing',
          privacy_accepted: true,
          marketing_accepted: false,
          consent_text_snapshot: CONSENT_TEXT_SNAPSHOT,
          turnstileToken,
          ...utms,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        setStatus('error');
        setTurnstileResetKey((k) => k + 1);
        setMessage(data?.error || 'No se pudo procesar tu solicitud. Inténtalo de nuevo.');
        return;
      }
      setStatus('success');
      setMessage(
        data?.message ||
          'Revisa tu bandeja de entrada: te hemos enviado un correo sin publicidad para confirmar tu suscripción.'
      );
      setEmail('');
    } catch {
      setStatus('error');
      setMessage('Error de conexión. Inténtalo de nuevo en unos segundos.');
    }
  };

  if (status === 'success') {
    return (
      <div
        role="status"
        className="p-6 rounded-[var(--r-md)] bg-[var(--status-emerald-tint)] border border-[var(--status-emerald)]/30 space-y-2"
      >
        <p className="text-[16px] font-medium text-[var(--status-emerald)] m-0">
          ¡Casi listo! Confirma tu correo electrónico
        </p>
        <p className="text-[14px] text-[var(--text-primary)] m-0 leading-relaxed">{message}</p>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div>
        <label htmlFor="alertas-email" className="block text-[14px] font-medium text-[var(--text-primary)] mb-1.5">
          Tu correo electrónico
        </label>
        <input
          id="alertas-email"
          type="email"
          required
          autoComplete="email"
          placeholder="tu@correo.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          disabled={status === 'loading'}
          className="w-full min-h-[48px] px-4 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-strong)] text-[16px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)]"
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label htmlFor="alertas-stack" className="block text-[13px] font-medium text-[var(--text-primary)] mb-1">
            Stack / rol (opcional)
          </label>
          <input
            id="alertas-stack"
            type="text"
            placeholder="Python, React, DevOps..."
            value={techKeywords}
            onChange={(e) => setTechKeywords(e.target.value)}
            disabled={status === 'loading'}
            className="w-full min-h-[44px] px-3 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[14px] text-[var(--text-primary)]"
          />
        </div>
        <div>
          <label htmlFor="alertas-modality" className="block text-[13px] font-medium text-[var(--text-primary)] mb-1">
            Modalidad
          </label>
          <select
            id="alertas-modality"
            value={modalityPref}
            onChange={(e) => setModalityPref(e.target.value)}
            disabled={status === 'loading'}
            className="w-full min-h-[44px] px-3 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[14px] text-[var(--text-primary)]"
          >
            <option value="remoto_es">Remoto España / UE</option>
            <option value="hibrido">Híbrido / Presencial ES</option>
            <option value="todas">Cualquiera</option>
          </select>
        </div>
        <div>
          <label htmlFor="alertas-level" className="block text-[13px] font-medium text-[var(--text-primary)] mb-1">
            Nivel
          </label>
          <select
            id="alertas-level"
            value={levelPref}
            onChange={(e) => setLevelPref(e.target.value)}
            disabled={status === 'loading'}
            className="w-full min-h-[44px] px-3 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[14px] text-[var(--text-primary)]"
          >
            <option value="todos">Todos los niveles</option>
            <option value="junior">Junior / Prácticas</option>
            <option value="mid">Mid</option>
            <option value="senior">Senior / Lead</option>
          </select>
        </div>
      </div>

      <label className="flex items-start gap-2.5 text-[13px] text-[var(--text-secondary)] cursor-pointer leading-snug">
        <input
          type="checkbox"
          required
          checked={privacyAccepted}
          onChange={(e) => setPrivacyAccepted(e.target.checked)}
          className="mt-0.5 h-4 w-4 accent-[var(--accent-primary)] shrink-0"
        />
        <span>
          {CONSENT_TEXT_SNAPSHOT}{' '}
          <Link href="/privacy" target="_blank" className="text-[var(--accent-primary)] underline">
            Ver Política de Privacidad
          </Link>
          . Baja en 1 clic en cualquier correo.
        </span>
      </label>

      {status === 'error' && (
        <p role="alert" className="text-[13px] text-[var(--status-danger)] m-0">
          {message}
        </p>
      )}

      <TurnstileWidget onTokenChange={setTurnstileToken} resetKey={turnstileResetKey} />

      <button
        type="submit"
        disabled={status === 'loading'}
        className="btn-primary w-full min-h-[48px] text-[15px] font-medium cursor-pointer disabled:opacity-60"
      >
        {status === 'loading' ? 'Enviando confirmación…' : 'Recibir el resumen del lunes (gratis)'}
      </button>
    </form>
  );
}
