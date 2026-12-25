'use client';

import { useRef, useState, useEffect } from 'react';
import { usePathname } from 'next/navigation';
import Link from 'next/link';
import { subscribeUser } from '@/app/actions';
import { sendSafeGAEvent, hasAnalyticsConsent } from '@/lib/analytics';
import { syncOneSignalNonPiiTags } from '@/lib/oneSignalTags';
import RgpdFirstLayerNotice from '@/components/RgpdFirstLayerNotice';
import TurnstileWidget from '@/components/TurnstileWidget';


const TECH_OPTIONS = [
  { value: 'react', label: 'React / Frontend' },
  { value: 'node', label: 'Node.js / Backend' },
  { value: 'python', label: 'Python / Data' },
  { value: 'java', label: 'Java / Spring' },
  { value: 'aws', label: 'Cloud / DevOps' },
  { value: 'flutter', label: 'Mobile' },
];

export default function SubscribeForm({ 
  location,
  defaultTech,
  defaultLocation
}: { 
  location: string;
  defaultTech?: string;
  defaultLocation?: string;
}) {
  const pathname = usePathname();
  const [status, setStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [message, setMessage] = useState('');
  const [showOptions, setShowOptions] = useState(!!defaultTech || !!defaultLocation);
  
  const [selectedTech, setSelectedTech] = useState<string[]>(() => {
    if (defaultTech) {
      const val = defaultTech.toLowerCase().trim();
      const option = TECH_OPTIONS.find(o => o.value === val || val.includes(o.value) || o.value.includes(val));
      return option ? [option.value] : [];
    }
    return [];
  });

  const [remoteOnly, setRemoteOnly] = useState(() => {
    if (defaultLocation) {
      const val = defaultLocation.toLowerCase();
      return val.includes('remoto') || val.includes('remote') || val.includes('teletrabajo');
    }
    return location.toLowerCase().includes('remoto') || location.toLowerCase().includes('remote') || location.toLowerCase().includes('teletrabajo');
  });

  const [frequency, setFrequency] = useState<'daily' | 'weekly'>('weekly');
  const [operator, setOperator] = useState<'OR' | 'AND'>('OR');
  const emailRef = useRef<HTMLInputElement>(null);
  const [ctaVariant, setCtaVariant] = useState<'A' | 'B'>('A');
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const [matchingCount, setMatchingCount] = useState<number | null>(null);

  useEffect(() => {
    if (!showOptions) return;
    if (selectedTech.length === 0 && !remoteOnly) {
      setMatchingCount(null);
      return;
    }
    let active = true;
    const timer = setTimeout(() => {
      const params = new URLSearchParams({ countOnly: '1', op: operator });
      if (selectedTech.length > 0) params.set('techs', selectedTech.join(','));
      if (remoteOnly) params.set('remote', '1');
      fetch(`/api/jobs?${params.toString()}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (active && typeof d?.count === 'number') {
            setMatchingCount(d.count);
          }
        })
        .catch(() => {});
    }, 350);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [showOptions, selectedTech, remoteOnly, operator]);

  useEffect(() => {
    // R3-M02-021: Mantener variante 'A' sin consentimiento para evitar flicker A/B tras la hidratación
    if (hasAnalyticsConsent()) {
      const savedVariant = localStorage.getItem('newsletter_cta_variant');
      if (savedVariant === 'A' || savedVariant === 'B') {
        setCtaVariant(savedVariant);
      } else {
        const chosenVariant = Math.random() < 0.5 ? 'A' : 'B';
        localStorage.setItem('newsletter_cta_variant', chosenVariant);
        setCtaVariant(chosenVariant);
      }
    }
  }, []);

  async function handleSubmit(formData: FormData) {
    setStatus('loading');
    formData.append('pathname', pathname);
    formData.append('tech_keywords', selectedTech.join(','));
    const resolvedLocationPref = remoteOnly
      ? 'remoto'
      : (defaultLocation || (location && location !== 'España' ? location : ''));
    formData.append('location_pref', resolvedLocationPref);
    formData.append('frequency', frequency);
    formData.append('operator', operator);
    if (turnstileToken && !formData.get('turnstileToken')) {
      formData.append('turnstileToken', turnstileToken);
    }

    const result = await subscribeUser(formData);

    if (result.success) {
      setStatus('success');
      setMessage(result.message);
      if (emailRef.current) emailRef.current.value = '';
      const isPendingDoi = Boolean((result as any)?.doubleOptInPending);
      syncOneSignalNonPiiTags({ techs: selectedTech, remoteOnly, persistLocal: !isPendingDoi });
      sendSafeGAEvent({ event: 'newsletter_signup', value: ctaVariant });

      if (isPendingDoi) {
        // R3-M02-021: No marcar portal_subscribed='1' antes de confirmar Double Opt-In
        return;
      }
      try {
        localStorage.setItem('subscriber_tech_keywords', selectedTech.join(','));
        localStorage.setItem('portal_subscribed', '1');
      } catch {}
      window.location.href = '/gracias';
    } else {
      setStatus('error');
      setMessage(result.message);
      setTurnstileResetKey((k) => k + 1);
    }
  }

  const hasFilter = !!defaultTech || !!defaultLocation;
  
  let displayTitle = hasFilter ? 'Alertas para esta búsqueda' : 'Alertas de empleo';
  let displaySubtitle = (
    <>
      Resumen semanal de <strong className="text-[var(--text-primary)] font-medium">{location}</strong> en tu correo.
    </>
  );
  let displayButtonText = 'Suscribirme';

  if (ctaVariant === 'B') {
    displayTitle = 'Alertas de empleo IT';
    displaySubtitle = (
      <>
        Nuevas ofertas en <strong className="text-[var(--text-primary)] font-medium">{location}</strong> sin spam.
      </>
    );
    displayButtonText = 'Recibir alertas →';
  }

  return (
    <div className="ui-card p-4 rounded-xl">
      <div className="flex items-center gap-2 mb-1">
        <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent-primary)] shrink-0" aria-hidden="true" />
        <h3 className="font-semibold text-sm tracking-tight text-[var(--text-primary)]">{displayTitle}</h3>
      </div>
      <p className="text-[var(--text-secondary)] text-[13px] mb-3 leading-relaxed">
        {displaySubtitle}
      </p>

      {status === 'success' ? (
        <div role="status" className="bg-emerald-500/10 border border-emerald-500/25 text-emerald-600 dark:text-emerald-400 p-2.5 rounded-lg text-[13px] text-center font-medium">
          {message}
        </div>
      ) : (
        <form action={handleSubmit} className="space-y-2.5">
          <input
            ref={emailRef}
            id="subscribe-email-input"
            name="email"
            type="email"
            required
            onChange={() => {
              if (status === 'error') {
                setStatus('idle');
                setMessage('');
              }
            }}
            placeholder="tu@email.com"
            className="w-full min-h-[48px] px-3.5 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[16px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)] transition-colors"
          />

          {/* Botón para mostrar opciones de personalización */}
          <button
            type="button"
            aria-expanded={showOptions}
            aria-controls="subscribe-filter-panel"
            onClick={() => setShowOptions(!showOptions)}
            className="w-full min-h-[44px] text-[13px] text-[var(--text-muted)] hover:text-[var(--accent-primary)] flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <svg
              className={`w-3.5 h-3.5 transition-transform duration-150 ${showOptions ? 'rotate-180' : ''}`}
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" />
            </svg>
            {showOptions ? 'Ocultar filtros' : 'Filtrar alertas (opcional)'}
          </button>

          {showOptions && (
            <div id="subscribe-filter-panel" className="space-y-3 p-3.5 bg-[var(--bg-canvas)] rounded-[var(--r-md)] border border-[var(--border-subtle)]">
              {/* Selección de stack tecnológico */}
              <div>
                <label className="font-mono text-[13px] uppercase tracking-wider text-[var(--text-muted)] font-medium mb-1.5 block">Tecnología</label>
                <div className="flex flex-wrap gap-1.5">
                  {TECH_OPTIONS.map((tech) => (
                    <button
                      key={tech.value}
                      type="button"
                      aria-pressed={selectedTech.includes(tech.value)}
                      onClick={() => {
                        setSelectedTech(prev =>
                          prev.includes(tech.value)
                            ? prev.filter((v) => v !== tech.value)
                            : [...prev, tech.value]
                        );
                      }}
                      className={`font-mono text-[13px] px-3 py-1.5 min-h-[44px] rounded-[var(--r-sm)] border font-medium transition-colors cursor-pointer inline-flex items-center ${
                        selectedTech.includes(tech.value)
                          ? 'bg-[var(--accent-primary)] border-[var(--accent-primary)] text-white'
                          : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--text-muted)]'
                      }`}
                    >
                      {tech.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Filtro remoto */}
              <div className="flex items-center gap-1 min-h-[44px]">
                <button
                  type="button"
                  role="switch"
                  aria-checked={remoteOnly}
                  onClick={() => setRemoteOnly(!remoteOnly)}
                  id="remote-toggle"
                  className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] -ml-1 cursor-pointer"
                >
                  <span
                    className={`w-9 h-5 rounded-full border transition-colors relative block ${
                      remoteOnly ? 'bg-[var(--accent-primary)] border-[var(--accent-primary)]' : 'bg-[var(--bg-surface)] border-[var(--border-subtle)]'
                    }`}
                  >
                    <span className={`absolute top-0.5 w-3.5 h-3.5 rounded-full bg-white shadow-xs transition-all ${remoteOnly ? 'left-4' : 'left-0.5'}`} />
                  </span>
                </button>
                <label htmlFor="remote-toggle" className="text-[13px] text-[var(--text-secondary)] cursor-pointer py-2">Solo remoto</label>
              </div>

              {/* Lógica de filtrado */}
              <div>
                <label className="font-mono text-[13px] uppercase tracking-wider text-[var(--text-muted)] font-medium mb-1.5 block">Coincidencia</label>
                <div className="flex gap-1.5">
                  {['OR', 'AND'].map((op) => (
                    <button
                      key={op}
                      type="button"
                      aria-pressed={operator === op}
                      onClick={() => setOperator(op as 'OR' | 'AND')}
                      className={`flex-1 min-h-[44px] text-[13px] rounded-[var(--r-sm)] border font-medium transition-colors cursor-pointer ${
                        operator === op
                          ? 'bg-[var(--accent-primary)] border-[var(--accent-primary)] text-white'
                          : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--text-muted)]'
                      }`}
                    >
                      {op === 'OR' ? 'Alguna (OR)' : 'Todas (AND)'}
                    </button>
                  ))}
                </div>
              </div>

              {/* Frecuencia */}
              <div>
                <label className="font-mono text-[13px] uppercase tracking-wider text-[var(--text-muted)] font-medium mb-1.5 block">Frecuencia</label>
                <div className="flex gap-1.5">
                  {['daily', 'weekly'].map((f) => (
                    <button
                      key={f}
                      type="button"
                      aria-pressed={frequency === f}
                      onClick={() => setFrequency(f as 'daily' | 'weekly')}
                      className={`flex-1 min-h-[44px] text-[13px] rounded-[var(--r-sm)] border font-medium transition-colors cursor-pointer ${
                        frequency === f
                          ? 'bg-[var(--accent-primary)] border-[var(--accent-primary)] text-white'
                          : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--text-muted)]'
                      }`}
                    >
                      {f === 'daily' ? 'Diario' : 'Semanal'}
                    </button>
                  ))}
                </div>
              </div>
              {/* Previsualización en vivo (M02-028) */}
              {matchingCount !== null && (
                <div className="pt-1 space-y-1">
                  <p className="text-[12px] font-mono text-[var(--text-secondary)] m-0">
                    ~{matchingCount} ofertas activas esta semana cumplen estos criterios
                  </p>
                  {matchingCount === 0 && operator === 'AND' && (
                    <p className="text-[12px] text-[var(--status-amber)] m-0">
                      Con &apos;Todas (AND)&apos; no hay vacantes activas ahora; prueba &apos;Alguna (OR)&apos; para recibir más oportunidades.
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          <RgpdFirstLayerNotice
            purpose="Envío de alertas de empleo tech y, si lo autorizas expresamente, comunicaciones formativas o comerciales."
            includeMarketingCheckbox={true}
            dark={true}
          />

          <TurnstileWidget onTokenChange={setTurnstileToken} resetKey={turnstileResetKey} className="flex justify-center" />

          <button
            type="submit"
            disabled={status === 'loading'}
            className="btn-primary w-full min-h-[44px] text-[14px] flex items-center justify-center disabled:opacity-60 cursor-pointer"
          >
            {status === 'loading' ? 'Guardando...' : displayButtonText}
          </button>

          {status === 'error' && (
            <p role="alert" className="text-rose-500 text-[13px] text-center mt-1">{message}</p>
          )}
        </form>
      )}
    </div>
  );
}
