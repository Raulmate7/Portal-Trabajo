'use client';

import { useState, useEffect, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { isSafeStripeRedirectUrl } from '@/lib/urlSafety';
import TurnstileWidget from '@/components/TurnstileWidget';
import type { B2BPortalMetrics } from '@/lib/b2bMetrics';

interface PublicidadClientProps {
  metrics: B2BPortalMetrics;
  availableDates: string[];
}

function PublicidadContent({ metrics, availableDates }: PublicidadClientProps) {
  const searchParams = useSearchParams();
  const isSuccess = searchParams.get('success') === 'true';
  const isDisplaySuccess = searchParams.get('display_success') === 'true';
  const isCanceled = searchParams.get('canceled') === 'true';
  const sponsorId = searchParams.get('sponsor_id') || '';
  const sessionId = searchParams.get('session_id') || '';
  const [paymentVerified, setPaymentVerified] = useState<'idle' | 'checking' | 'paid' | 'unpaid'>('idle');

  useEffect(() => {
    if (!isSuccess && !isDisplaySuccess) return;
    if (!sessionId || !sessionId.startsWith('cs_')) {
      setPaymentVerified('unpaid');
      return;
    }
    let active = true;
    setPaymentVerified('checking');
    const verifyUrl = isDisplaySuccess
      ? `/api/checkout/verify?session_id=${encodeURIComponent(sessionId)}`
      : `/api/checkout/newsletter/verify?session_id=${encodeURIComponent(sessionId)}`;
    fetch(verifyUrl, { cache: 'no-store' })
      .then((r) => r.json().catch(() => ({})))
      .then((d) => {
        if (!active) return;
        setPaymentVerified(d?.paid ? 'paid' : 'unpaid');
      })
      .catch(() => {
        if (!active) return;
        setPaymentVerified('unpaid');
      });
    return () => {
      active = false;
    };
  }, [isSuccess, isDisplaySuccess, sessionId]);

  // Newsletter checkout form states (M03-011: incluye NIF/CIF y domicilio fiscal RD 1619/2012)
  const [companyName, setCompanyName] = useState('');
  const [companyEmail, setCompanyEmail] = useState('');
  const [companyNif, setCompanyNif] = useState('');
  const [companyFiscalAddress, setCompanyFiscalAddress] = useState('');
  const [scheduledEditionDate, setScheduledEditionDate] = useState(availableDates[0] || '');
  const [nlHeadline, setNlHeadline] = useState('');
  const [nlCopy, setNlCopy] = useState('');
  const [nlTargetUrl, setNlTargetUrl] = useState('');
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // Display sponsor self-service form states (M03-030)
  const [dispCompany, setDispCompany] = useState('');
  const [dispEmail, setDispEmail] = useState('');
  const [dispNif, setDispNif] = useState('');
  const [dispFiscalAddress, setDispFiscalAddress] = useState('');
  const [dispHeadline, setDispHeadline] = useState('');
  const [dispDesc, setDispDesc] = useState('');
  const [dispCta, setDispCta] = useState('Descubrir más');
  const [dispUrl, setDispUrl] = useState('');
  const [dispSlot, setDispSlot] = useState<'leaderboard' | 'sidebar' | 'inline'>('leaderboard');
  const [dispPrivacy, setDispPrivacy] = useState(false);
  const [dispTurnstile, setDispTurnstile] = useState('');
  const [dispTurnstileReset, setDispTurnstileReset] = useState(0);
  const [dispLoading, setDispLoading] = useState(false);
  const [dispError, setDispError] = useState('');

  async function handleSponsorCheckout(e: React.FormEvent) {
    e.preventDefault();
    if (!companyName.trim() || !companyEmail.trim()) return;

    if (companyNif.trim().length < 5 || companyFiscalAddress.trim().length < 5) {
      setErrorMsg('Indica un NIF/CIF y domicilio fiscal válidos para facturación legal (RD 1619/2012).');
      return;
    }
    if (!privacyAccepted) {
      setErrorMsg('Debes aceptar las Condiciones de Contratación y la Política de Privacidad.');
      return;
    }
    if (process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY && !turnstileToken) {
      setErrorMsg('Completando verificación de seguridad anti-bot, espera un segundo...');
      return;
    }

    setLoading(true);
    setErrorMsg('');

    try {
      const response = await fetch('/api/checkout/newsletter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          company_name: companyName.trim(),
          company_email: companyEmail.trim().toLowerCase(),
          company_nif: companyNif.trim(),
          company_fiscal_address: companyFiscalAddress.trim(),
          headline: nlHeadline.trim(),
          ad_copy: nlCopy.trim(),
          target_url: nlTargetUrl.trim(),
          scheduled_edition_date: scheduledEditionDate,
          privacy_accepted: true,
          turnstileToken,
        }),
      });

      const data = await response.json();
      if (response.ok && data.url && isSafeStripeRedirectUrl(data.url)) {
        window.location.href = data.url;
      } else {
        setErrorMsg(data.error || 'Ocurrió un error al procesar la reserva o la URL devuelta no es válida.');
        setTurnstileResetKey((k) => k + 1);
      }
    } catch {
      setErrorMsg('Error de red. Inténtalo de nuevo.');
      setTurnstileResetKey((k) => k + 1);
    } finally {
      setLoading(false);
    }
  }

  async function handleDisplaySponsorCheckout(e: React.FormEvent) {
    e.preventDefault();
    if (!dispPrivacy) {
      setDispError('Debes aceptar las Condiciones de Contratación y la Política de Privacidad.');
      return;
    }
    if (process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY && !dispTurnstile) {
      setDispError('Completando verificación de seguridad anti-bot, espera un segundo...');
      return;
    }
    setDispLoading(true);
    setDispError('');
    try {
      const response = await fetch('/api/checkout/display-sponsor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          company_name: dispCompany.trim(),
          company_email: dispEmail.trim().toLowerCase(),
          company_nif: dispNif.trim(),
          company_fiscal_address: dispFiscalAddress.trim(),
          headline: dispHeadline.trim(),
          description: dispDesc.trim(),
          cta_text: dispCta.trim() || 'Ver más',
          target_url: dispUrl.trim(),
          slot_type: dispSlot,
          privacy_accepted: true,
          turnstileToken: dispTurnstile,
        }),
      });
      const data = await response.json();
      if (response.ok && data.url && isSafeStripeRedirectUrl(data.url)) {
        window.location.href = data.url;
      } else {
        setDispError(data.error || 'Error iniciando la suscripción Display en Stripe.');
        setDispTurnstileReset((k) => k + 1);
      }
    } catch {
      setDispError('Error de red al conectar con Stripe.');
      setDispTurnstileReset((k) => k + 1);
    } finally {
      setDispLoading(false);
    }
  }

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] pb-16">
      {/* Header */}
      <header className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] pt-10 pb-10">
        <div className="wrap">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors mb-6 text-[14px] min-h-[44px]"
          >
            ← Volver al buscador
          </Link>

          <span className="block font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--accent-primary)] mb-3">
            Media Kit &amp; Patrocinios B2B
          </span>
          <h1 className="text-3xl md:text-5xl font-medium tracking-tight text-[var(--text-primary)] mb-4 leading-tight max-w-3xl">
            Anúnciate ante una comunidad de desarrolladores activos
          </h1>
          <p className="text-[16px] text-[var(--text-secondary)] max-w-2xl leading-relaxed">
            Portal Trabajo IT es el portal de empleo tecnológico especializado en España.
            Conectamos marcas de software, formación, IDEs y reclutadores directamente con programadores e ingenieros de sistemas altamente cualificados.
          </p>
        </div>
      </header>

      {/* M03-029: Métricas clave reales agregadas desde MySQL */}
      <section className="wrap py-10">
        <div className="flex flex-wrap items-baseline justify-between gap-2 mb-6">
          <h2 className="text-xl font-medium text-[var(--text-primary)]">Nuestra Audiencia en Cifras</h2>
          <span className="font-mono text-[12px] text-[var(--text-muted)]">✓ {metrics.updatedLabel}</span>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {[
            {
              metric: metrics.monthlyPageViews > 0 ? metrics.monthlyPageViews.toLocaleString('es-ES') : 'SEO Tech',
              label: 'Páginas Vistas (30d)',
              desc: 'Lecturas directas de desarrolladores e ingenieros en España',
            },
            {
              metric: metrics.activeSubscribers > 0 ? metrics.activeSubscribers.toLocaleString('es-ES') : 'Semanal',
              label: 'Suscriptores Verificados',
              desc: 'Base activa Double Opt-In para alertas y newsletter tech',
            },
            {
              metric: metrics.activeJobs > 0 ? metrics.activeJobs.toLocaleString('es-ES') : 'Directo',
              label: 'Ofertas Tech Activas',
              desc: 'Catálogo vivo moderado diariamente sin ruido ni spam',
            },
            {
              metric: metrics.indexedCompanies > 0 ? metrics.indexedCompanies.toLocaleString('es-ES') : '100% IT',
              label: 'Empresas Tech',
              desc: 'Empresas y equipos de ingeniería contratando en el portal',
            },
          ].map((stat, idx) => (
            <div key={idx} className="ledger-card p-5">
              <span className="text-2xl md:text-3xl font-medium font-mono tabular-nums text-[var(--accent-primary)] block mb-2">
                {stat.metric}
              </span>
              <span className="block text-[14px] font-medium text-[var(--text-primary)] mb-1">{stat.label}</span>
              <span className="block text-[13px] text-[var(--text-secondary)] leading-normal">{stat.desc}</span>
            </div>
          ))}
        </div>
      </section>

      {/* Formatos de Publicidad B2B */}
      <section className="wrap py-6">
        <h2 className="text-xl font-medium mb-6 text-[var(--text-primary)]">Formatos y Canales de Patrocinio</h2>
        <div className="grid md:grid-cols-3 gap-6 items-stretch mb-12">
          {/* Formato 1: Ofertas Destacadas */}
          <div className="ledger-card p-6 flex flex-col justify-between">
            <div>
              <span className="inline-block font-mono text-[13px] text-[var(--status-amber)] font-medium mb-3">01 · SAAS</span>
              <h3 className="text-lg font-medium text-[var(--text-primary)] mb-2">Ofertas Destacadas (SaaS)</h3>
              <p className="text-[var(--text-secondary)] text-[14px] leading-relaxed mb-5">
                Fija tu vacante en la cabecera del buscador. Aumenta el volumen de candidatos y obtén difusión automatizada en la newsletter semanal y Telegram.
              </p>
              <ul className="text-[13px] text-[var(--text-secondary)] space-y-2 mb-6 list-disc list-inside">
                <li>Básico (9€ + IVA) — 15 días destacado</li>
                <li>Pro (19€ + IVA) — 30 días destacado + Newsletter</li>
                <li>Enterprise (49€ + IVA) — Destaque 30d + Newsletter + Social push</li>
              </ul>
            </div>
            <Link href="/precios" className="btn-primary min-h-[44px] flex items-center justify-center w-full text-[14px]">
              Ver Planes de Publicación →
            </Link>
          </div>

          {/* Formato 2: Newsletter Patrocinada */}
          <div className="ledger-card p-6 flex flex-col justify-between border-[var(--border-featured)]">
            <div>
              <span className="inline-block font-mono text-[13px] text-[var(--accent-primary)] font-medium mb-3">02 · NEWSLETTER</span>
              <h3 className="text-lg font-medium text-[var(--text-primary)] mb-2">Newsletter Patrocinada</h3>
              <p className="text-[var(--text-secondary)] text-[14px] leading-relaxed mb-5">
                Promociona bootcamps, cursos, eventos o SaaS directamente en la bandeja de entrada de nuestra comunidad semanal de profesionales IT.
              </p>
              <ul className="text-[13px] text-[var(--text-secondary)] space-y-2 mb-6 list-disc list-inside">
                <li>Bloque editorial exclusivo + Botón CTA</li>
                <li>49€ (+21% IVA) por envío único</li>
                <li>Alta tasa de apertura y clic técnico</li>
              </ul>
            </div>
            <a href="#comprar-newsletter" className="btn-secondary min-h-[44px] flex items-center justify-center w-full text-[14px]">
              Reservar Espacio (49€) ↓
            </a>
          </div>

          {/* Formato 3: Banners de Marca (M03-030: Autoservicio Stripe) */}
          <div className="ledger-card p-6 flex flex-col justify-between border-[var(--border-accent)]">
            <div>
              <span className="inline-block font-mono text-[13px] text-[var(--status-emerald)] font-medium mb-3">03 · DISPLAY NATIVO</span>
              <h3 className="text-lg font-medium text-[var(--text-primary)] mb-2">Banners de Marca</h3>
              <p className="text-[var(--text-secondary)] text-[14px] leading-relaxed mb-5">
                Coloca tu creatividad nativa en listados, sidebar o fichas de salario sin bloqueo de ad-blockers ni cookies de terceros.
              </p>
              <ul className="text-[13px] text-[var(--text-secondary)] space-y-2 mb-6 list-disc list-inside">
                <li>Inmune a ad-blockers (HTML nativo propio)</li>
                <li>Prioridad sobre AdSense + tracking UTM</li>
                <li>Tarifa plana mensual (79€/mes + IVA)</li>
              </ul>
            </div>
            <a href="#comprar-display" className="btn-primary min-h-[44px] flex items-center justify-center w-full text-[14px]">
              Contratar Banner (79€/mes) ↓
            </a>
          </div>
        </div>

        {isDisplaySuccess && (
          <div role="status" className="max-w-3xl mx-auto mb-8 p-4 rounded-[var(--r-md)] bg-[var(--status-emerald-tint)] border border-[var(--border-featured)] text-[var(--status-emerald)] text-[14px]">
            ✓ Suscripción de Banner Display registrada {sponsorId ? `(Ref. #${sponsorId})` : ''}. Tu creatividad pasará a rotación inmediata tras confirmarse el webhook Stripe.
          </div>
        )}

        <div className="grid lg:grid-cols-2 gap-8 items-start">
          {/* Formulario 1: Compra Directa Newsletter (49€) */}
          <div id="comprar-newsletter" className="ledger-card p-6 md:p-8 scroll-mt-24 bg-[var(--bg-surface)]">
            <h3 className="text-xl font-medium text-[var(--text-primary)] mb-2">
              Compra Directa: Patrocinio de Newsletter (49€ + IVA)
            </h3>
            <p className="text-[var(--text-secondary)] text-[14px] mb-6">
              Completa tus datos de contacto y facturación RD 1619/2012. Te redirigiremos a Stripe (49€ + 21% IVA aplicable).
            </p>

            {isSuccess && paymentVerified === 'checking' && (
              <div role="status" className="mb-6 p-4 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-secondary)] text-[14px]">
                Verificando confirmación del pago en Stripe...
              </div>
            )}
            {isSuccess && paymentVerified === 'paid' && (
              <div role="status" className="mb-6 p-4 rounded-[var(--r-md)] bg-[var(--status-emerald-tint)] border border-[var(--border-featured)] text-[var(--status-emerald)] text-[14px] space-y-1">
                <p className="font-medium m-0">✓ Reserva de patrocinio confirmada {sponsorId ? `(Ref. #${sponsorId})` : ''}</p>
                <p className="text-[var(--text-secondary)] text-[13px] m-0">
                  Hemos recibido tu pago correctamente. En menos de 24 horas laborables contactaremos contigo para coordinar la publicación.
                </p>
              </div>
            )}
            {isSuccess && paymentVerified === 'unpaid' && (
              <div role="alert" className="mb-6 p-4 rounded-[var(--r-md)] bg-[var(--status-amber-tint)] border border-[var(--border-featured)] text-[var(--status-amber)] text-[14px]">
                Pago pendiente o no verificado todavía en Stripe.
              </div>
            )}
            {isCanceled && (
              <div role="alert" className="mb-6 p-4 rounded-[var(--r-md)] bg-[var(--status-amber-tint)] border border-[var(--border-featured)] text-[var(--status-amber)] text-[14px]">
                El pago ha sido cancelado en Stripe. Puedes intentarlo de nuevo cuando desees.
              </div>
            )}

            <form onSubmit={handleSponsorCheckout} className="space-y-4">
              <div>
                <label htmlFor="sponsor-company-name" className="block font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-1.5">Nombre de la Empresa</label>
                <input
                  id="sponsor-company-name"
                  type="text"
                  required
                  placeholder="Empresa Tech S.L."
                  value={companyName}
                  onChange={e => setCompanyName(e.target.value)}
                  className="w-full min-h-[48px] px-4 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[16px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)] transition-colors"
                />
              </div>
              <div>
                <label htmlFor="sponsor-company-email" className="block font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-1.5">Email de Contacto</label>
                <input
                  id="sponsor-company-email"
                  type="email"
                  required
                  placeholder="contacto@empresa.com"
                  value={companyEmail}
                  onChange={e => setCompanyEmail(e.target.value)}
                  className="w-full min-h-[48px] px-4 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[16px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)] transition-colors"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="sponsor-company-nif" className="block font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-1.5">NIF / CIF *</label>
                  <input
                    id="sponsor-company-nif"
                    type="text"
                    required
                    minLength={5}
                    placeholder="B12345678"
                    value={companyNif}
                    onChange={e => setCompanyNif(e.target.value)}
                    className="w-full min-h-[48px] px-4 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[16px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)] transition-colors"
                  />
                </div>
                <div>
                  <label htmlFor="sponsor-fiscal-address" className="block font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-1.5">Domicilio Fiscal *</label>
                  <input
                    id="sponsor-fiscal-address"
                    type="text"
                    required
                    minLength={5}
                    placeholder="Calle, Nº, CP, Ciudad"
                    value={companyFiscalAddress}
                    onChange={e => setCompanyFiscalAddress(e.target.value)}
                    className="w-full min-h-[48px] px-4 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[16px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)] transition-colors"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="nl-edition-date" className="block font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-1.5">Edición Disponible</label>
                  <select
                    id="nl-edition-date"
                    value={scheduledEditionDate}
                    onChange={(e) => setScheduledEditionDate(e.target.value)}
                    className="w-full min-h-[48px] px-3 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[14px] text-[var(--text-primary)]"
                  >
                    {availableDates.map((d) => (
                      <option key={d} value={d}>
                        {new Date(`${d}T12:00:00Z`).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' })} (Hueco único)
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="nl-target-url" className="block font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-1.5">URL Destino / UTM</label>
                  <input
                    id="nl-target-url"
                    type="url"
                    maxLength={500}
                    placeholder="https://tuempresa.com/?utm_source=newsletter_it"
                    value={nlTargetUrl}
                    onChange={(e) => setNlTargetUrl(e.target.value)}
                    className="w-full min-h-[48px] px-4 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[15px] text-[var(--text-primary)]"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="nl-headline" className="block font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-1.5">Titular del Bloque Editorial</label>
                <input
                  id="nl-headline"
                  type="text"
                  maxLength={120}
                  placeholder="Ej: Escala tus despliegues Kubernetes sin fricción"
                  value={nlHeadline}
                  onChange={(e) => setNlHeadline(e.target.value)}
                  className="w-full min-h-[44px] px-4 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[15px] text-[var(--text-primary)]"
                />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="nl-copy" className="block font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)] m-0">Texto del Patrocinio</label>
                  <span className="font-mono text-[11px] text-[var(--text-muted)]">{nlCopy.length}/240</span>
                </div>
                <textarea
                  id="nl-copy"
                  rows={2}
                  maxLength={240}
                  placeholder="Mensaje breve para el bloque destacado de la newsletter..."
                  value={nlCopy}
                  onChange={(e) => setNlCopy(e.target.value)}
                  className="w-full p-3 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[14px] text-[var(--text-primary)] resize-none"
                />
              </div>
              {(nlHeadline || nlCopy) && (
                <div className="p-3.5 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-featured)] text-left space-y-1">
                  <span className="font-mono text-[11px] uppercase text-[var(--status-amber)]">Vista previa en email · Patrocinado</span>
                  <p className="font-medium text-[14px] text-[var(--text-primary)] m-0">{nlHeadline || companyName || 'Tu titular'}</p>
                  {nlCopy && <p className="text-[13px] text-[var(--text-secondary)] m-0">{nlCopy}</p>}
                </div>
              )}

              <label className="flex items-start gap-2.5 text-[13px] text-[var(--text-secondary)] cursor-pointer text-left min-h-[44px]">
                <input
                  type="checkbox"
                  required
                  checked={privacyAccepted}
                  onChange={e => setPrivacyAccepted(e.target.checked)}
                  className="mt-1 h-4 w-4 rounded border-[var(--border-subtle)] bg-[var(--bg-surface)] accent-[var(--accent-primary)] shrink-0"
                />
                <span className="leading-snug">
                  Acepto las <Link href="/aviso-legal" target="_blank" className="text-[var(--accent-primary)] underline">Condiciones</Link> y la{' '}
                  <Link href="/privacy" target="_blank" className="text-[var(--accent-primary)] underline">Política de Privacidad</Link> (Art. 103.m TRLGDCU).*
                </span>
              </label>

              <TurnstileWidget onTokenChange={setTurnstileToken} resetKey={turnstileResetKey} className="flex justify-center" />

              <button
                type="submit"
                disabled={loading}
                className="btn-primary w-full min-h-[48px] text-[14px] disabled:opacity-60 cursor-pointer"
              >
                {loading ? 'Redirigiendo a Stripe...' : 'Contratar con obligación de pago (49€ + 21% IVA = 59,29€) →'}
              </button>
            </form>

            {errorMsg && <p role="alert" className="text-[var(--status-danger)] text-[13px] text-center mt-4 font-medium">{errorMsg}</p>}
          </div>

          {/* Formulario 2: M03-030 Suscripción Autoservicio Banners Display (79€/mes) */}
          <div id="comprar-display" className="ledger-card p-6 md:p-8 scroll-mt-24 bg-[var(--bg-surface)] border-[var(--border-accent)]">
            <h3 className="text-xl font-medium text-[var(--text-primary)] mb-2">
              Autoservicio: Banner Display Nativo (79€/mes + IVA)
            </h3>
            <p className="text-[var(--text-secondary)] text-[14px] mb-6">
              Activa tu creatividad nativa sin ad-blockers en rotación directa por todo el portal con renovación mensual Stripe.
            </p>

            <form onSubmit={handleDisplaySponsorCheckout} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="disp-company" className="block font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-1.5">Empresa *</label>
                  <input id="disp-company" type="text" required placeholder="DevCloud S.L." value={dispCompany} onChange={e => setDispCompany(e.target.value)} className="w-full min-h-[44px] px-3.5 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[15px] text-[var(--text-primary)]" />
                </div>
                <div>
                  <label htmlFor="disp-email" className="block font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-1.5">Email *</label>
                  <input id="disp-email" type="email" required placeholder="mkt@empresa.com" value={dispEmail} onChange={e => setDispEmail(e.target.value)} className="w-full min-h-[44px] px-3.5 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[15px] text-[var(--text-primary)]" />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="disp-nif" className="block font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-1.5">NIF / CIF *</label>
                  <input id="disp-nif" type="text" required minLength={5} placeholder="B12345678" value={dispNif} onChange={e => setDispNif(e.target.value)} className="w-full min-h-[44px] px-3.5 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[15px] text-[var(--text-primary)]" />
                </div>
                <div>
                  <label htmlFor="disp-fiscal" className="block font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-1.5">Domicilio Fiscal *</label>
                  <input id="disp-fiscal" type="text" required minLength={5} placeholder="Calle, CP, Ciudad" value={dispFiscalAddress} onChange={e => setDispFiscalAddress(e.target.value)} className="w-full min-h-[44px] px-3.5 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[15px] text-[var(--text-primary)]" />
                </div>
              </div>
              <div>
                <label htmlFor="disp-headline" className="block font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-1.5">Titular del Banner *</label>
                <input id="disp-headline" type="text" required minLength={5} maxLength={120} placeholder="Despliega Kubernetes en 30 segundos" value={dispHeadline} onChange={e => setDispHeadline(e.target.value)} className="w-full min-h-[44px] px-3.5 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[15px] text-[var(--text-primary)]" />
              </div>
              <div>
                <label htmlFor="disp-desc" className="block font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-1.5">Descripción breve *</label>
                <input id="disp-desc" type="text" required minLength={10} maxLength={240} placeholder="Infraestructura cloud europea sin vendor lock-in. Crédito inicial gratis." value={dispDesc} onChange={e => setDispDesc(e.target.value)} className="w-full min-h-[44px] px-3.5 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[15px] text-[var(--text-primary)]" />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label htmlFor="disp-url" className="block font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-1.5">URL destino (https://) *</label>
                  <input id="disp-url" type="url" required placeholder="https://tuempresa.com/?utm_source=portalempleo" value={dispUrl} onChange={e => setDispUrl(e.target.value)} className="w-full min-h-[44px] px-3.5 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[15px] text-[var(--text-primary)]" />
                </div>
                <div>
                  <label htmlFor="disp-slot" className="block font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-1.5">Ubicación</label>
                  <select id="disp-slot" value={dispSlot} onChange={e => setDispSlot(e.target.value as any)} className="w-full min-h-[44px] px-3 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[14px] text-[var(--text-primary)]">
                    <option value="leaderboard">Leaderboard</option>
                    <option value="sidebar">Sidebar</option>
                    <option value="inline">Inline Feed</option>
                  </select>
                </div>
              </div>
              <div>
                <label htmlFor="disp-cta" className="block font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-1.5">Texto Botón CTA</label>
                <input id="disp-cta" type="text" maxLength={40} value={dispCta} onChange={e => setDispCta(e.target.value)} className="w-full min-h-[44px] px-3.5 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[15px] text-[var(--text-primary)]" />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="nl-edition-date" className="block font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-1.5">Edición Disponible</label>
                  <select
                    id="nl-edition-date"
                    value={scheduledEditionDate}
                    onChange={(e) => setScheduledEditionDate(e.target.value)}
                    className="w-full min-h-[48px] px-3 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[14px] text-[var(--text-primary)]"
                  >
                    {availableDates.map((d) => (
                      <option key={d} value={d}>
                        {new Date(`${d}T12:00:00Z`).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' })} (Hueco único)
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="nl-target-url" className="block font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-1.5">URL Destino / UTM</label>
                  <input
                    id="nl-target-url"
                    type="url"
                    maxLength={500}
                    placeholder="https://tuempresa.com/?utm_source=newsletter_it"
                    value={nlTargetUrl}
                    onChange={(e) => setNlTargetUrl(e.target.value)}
                    className="w-full min-h-[48px] px-4 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[15px] text-[var(--text-primary)]"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="nl-headline" className="block font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-1.5">Titular del Bloque Editorial</label>
                <input
                  id="nl-headline"
                  type="text"
                  maxLength={120}
                  placeholder="Ej: Escala tus despliegues Kubernetes sin fricción"
                  value={nlHeadline}
                  onChange={(e) => setNlHeadline(e.target.value)}
                  className="w-full min-h-[44px] px-4 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[15px] text-[var(--text-primary)]"
                />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="nl-copy" className="block font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)] m-0">Texto del Patrocinio</label>
                  <span className="font-mono text-[11px] text-[var(--text-muted)]">{nlCopy.length}/240</span>
                </div>
                <textarea
                  id="nl-copy"
                  rows={2}
                  maxLength={240}
                  placeholder="Mensaje breve para el bloque destacado de la newsletter..."
                  value={nlCopy}
                  onChange={(e) => setNlCopy(e.target.value)}
                  className="w-full p-3 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[14px] text-[var(--text-primary)] resize-none"
                />
              </div>
              {(nlHeadline || nlCopy) && (
                <div className="p-3.5 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-featured)] text-left space-y-1">
                  <span className="font-mono text-[11px] uppercase text-[var(--status-amber)]">Vista previa en email · Patrocinado</span>
                  <p className="font-medium text-[14px] text-[var(--text-primary)] m-0">{nlHeadline || companyName || 'Tu titular'}</p>
                  {nlCopy && <p className="text-[13px] text-[var(--text-secondary)] m-0">{nlCopy}</p>}
                </div>
              )}

              <label className="flex items-start gap-2.5 text-[13px] text-[var(--text-secondary)] cursor-pointer text-left min-h-[44px]">
                <input type="checkbox" required checked={dispPrivacy} onChange={e => setDispPrivacy(e.target.checked)} className="mt-1 h-4 w-4 rounded border-[var(--border-subtle)] accent-[var(--accent-primary)] shrink-0" />
                <span className="leading-snug">
                  Acepto las <Link href="/aviso-legal" target="_blank" className="text-[var(--accent-primary)] underline">Condiciones</Link>,{' '}
                  <Link href="/privacy" target="_blank" className="text-[var(--accent-primary)] underline">Privacidad</Link> y suscripción mensual cancelable en cualquier momento.*
                </span>
              </label>

              <TurnstileWidget onTokenChange={setDispTurnstile} resetKey={dispTurnstileReset} className="flex justify-center" />

              <button
                type="submit"
                disabled={dispLoading}
                className="btn-primary w-full min-h-[48px] text-[14px] disabled:opacity-60 cursor-pointer"
              >
                {dispLoading ? 'Abriendo Stripe...' : 'Activar Banner Mensual (79€/mes + IVA = 95,59€) →'}
              </button>
            </form>
            {dispError && <p role="alert" className="text-[var(--status-danger)] text-[13px] text-center mt-4 font-medium">{dispError}</p>}
          </div>
        </div>
      </section>

      {/* CTA final de contacto */}
      <section className="wrap py-10 max-w-3xl text-center">
        <div className="bg-[var(--bg-inverse)] text-[var(--text-inverse)] rounded-[var(--r-lg)] p-8 md:p-10">
          <h2 className="text-2xl font-medium mb-3">¿Quieres nuestro Media Kit completo en PDF?</h2>
          <p className="text-[var(--text-muted-inverse)] text-[14px] max-w-md mx-auto mb-6 leading-relaxed">
            Escríbenos directamente para paquetes multi-mes, patrocinio anual o campañas por tecnología. Te responderemos en menos de 24 horas.
          </p>
          <a
            href="mailto:publicidad@portalempleoit.com?subject=Solicitud%20de%20Media%20Kit%20Portal%20Trabajo%20IT"
            className="inline-flex items-center justify-center min-h-[44px] px-7 bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] text-[var(--text-primary)] font-medium rounded-[var(--r-btn)] transition-colors text-[14px] cursor-pointer"
          >
            Solicitar Dossier de Tarifas →
          </a>
        </div>
      </section>
    </main>
  );
}

export default function PublicidadClient({ metrics, availableDates }: PublicidadClientProps) {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[var(--bg-canvas)]" />}>
      <PublicidadContent metrics={metrics} availableDates={availableDates} />
    </Suspense>
  );
}
