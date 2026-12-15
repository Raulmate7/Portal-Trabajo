'use client';

import { useState, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { isSafeStripeRedirectUrl } from '@/lib/urlSafety';
import { PREMIUM_CANDIDATE_PLANS, type PremiumCandidateInterval } from '@/lib/pricingPlans';
import TurnstileWidget from '@/components/TurnstileWidget';

function PreciosContent() {
  const searchParams = useSearchParams();
  const checkoutCanceled = searchParams.get('checkout_canceled') === 'true';

  const [candidateEmail, setCandidateEmail] = useState('');
  const [candidateInterval, setCandidateInterval] = useState<PremiumCandidateInterval>('monthly');
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const [b2cLoading, setB2cLoading] = useState(false);
  const [b2cError, setB2cError] = useState('');

  async function handleCandidateSubscribe(e: React.FormEvent) {
    e.preventDefault();
    if (!candidateEmail.trim()) return;

    if (!termsAccepted) {
      setB2cError('Debes aceptar las Condiciones de Contratación y la Política de Privacidad.');
      return;
    }

    setB2cLoading(true);
    setB2cError('');

    try {
      const response = await fetch('/api/checkout/premium-candidate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: candidateEmail.trim(),
          interval: candidateInterval,
          privacy_accepted: true,
          turnstileToken,
        }),
      });

      const data = await response.json();
      // VULN-20: Validación de URL antes de la redirección contra Open Redirect
      if (response.ok && data.url && isSafeStripeRedirectUrl(data.url)) {
        window.location.href = data.url;
      } else {
        setB2cError(data.error || 'Ocurrió un error al procesar el pago o la URL devuelta no es válida.');
        setTurnstileResetKey((k) => k + 1);
      }
    } catch {
      setB2cError('Error de red. Inténtalo de nuevo.');
      setTurnstileResetKey((k) => k + 1);
    } finally {
      setB2cLoading(false);
    }
  }

  const activePlan = PREMIUM_CANDIDATE_PLANS[candidateInterval];

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] pb-16">
      {/* Cabecera a la izquierda (.wrap) */}
      <header className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] pt-10 pb-10">
        <div className="wrap">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors mb-6 text-[14px] min-h-[44px]"
          >
            ← Volver al buscador
          </Link>

          <span className="block font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--accent-primary)] mb-2">
            Planes B2B &amp; Candidatos
          </span>
          <h1 className="text-3xl md:text-5xl font-medium tracking-tight text-[var(--text-primary)] mb-4 leading-tight">
            Planes de difusión para equipos de ingeniería.
          </h1>
          <p className="text-[16px] text-[var(--text-secondary)] max-w-2xl leading-relaxed">
            Consigue el mejor talento de programación y tecnología en España.
            Elige el plan de difusión y visibilidad que se adapte a tus necesidades de contratación.
          </p>
        </div>
      </header>

      {/* Pantalla 1: Planes Grid (B2B Empresas) */}
      <section className="wrap py-10">
        <div className="mb-8">
          <h2 className="text-xl font-medium text-[var(--text-primary)]">Para Empresas y Reclutadores</h2>
          <p className="text-[13px] text-[var(--text-muted)] mt-1">
            Precios netos para empresas (+21% IVA aplicable). Emisión de factura legal con NIF/CIF en el checkout de pago.
          </p>
        </div>
        
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 items-stretch mb-16">
          
          {/* Plan Básico (Gratis) */}
          <div className="ledger-card p-6 flex flex-col">
            <div className="mb-5">
              <span className="font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)] block mb-1">Plan Regular</span>
              <h2 className="text-xl font-medium text-[var(--text-primary)]">Básico</h2>
              <div className="flex items-end gap-1 mt-3">
                <span className="text-3xl font-medium font-mono tabular-nums text-[var(--text-primary)]">Gratis</span>
              </div>
            </div>
            <p className="text-[var(--text-secondary)] text-[14px] mb-6 leading-relaxed">
              Ideal para startups en fase inicial o equipos que prueban la plataforma por primera vez.
            </p>
            <ul className="space-y-3 text-[13px] text-[var(--text-secondary)] flex-1 border-t border-[var(--border-subtle)] pt-5">
              <li className="flex items-start gap-2">
                <span className="text-[var(--status-emerald)] font-medium">✓</span>
                Publicación estándar por 30 días
              </li>
              <li className="flex items-start gap-2">
                <span className="text-[var(--status-emerald)] font-medium">✓</span>
                Indexación en buscadores y sector IT
              </li>
              <li className="flex items-start gap-2">
                <span className="text-[var(--status-emerald)] font-medium">✓</span>
                Enlace directo a tu ATS
              </li>
              <li className="flex items-start gap-2 text-[var(--text-muted)]">
                <span>✗</span>
                Sin prioridad de orden (destacado)
              </li>
              <li className="flex items-start gap-2 text-[var(--text-muted)]">
                <span>✗</span>
                Sin boletín ni canales de Telegram
              </li>
            </ul>
            <Link
              href="/publicar-oferta?plan=basico"
              className="btn-secondary mt-6 min-h-[44px] flex items-center justify-center text-[14px] font-medium"
            >
              Publicar Gratis →
            </Link>
          </div>

          {/* Plan Destacado Básico (9€) */}
          <div className="ledger-card p-6 flex flex-col">
            <div className="mb-5">
              <span className="font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--status-amber)] block mb-1">Destaque Corto</span>
              <h2 className="text-xl font-medium text-[var(--text-primary)]">Destacado Básico</h2>
              <div className="flex items-end gap-1 mt-3">
                <span className="text-3xl font-medium font-mono tabular-nums text-[var(--text-primary)]">9€</span>
                <span className="text-[var(--text-muted)] font-mono text-[13px] ml-1.5 mb-1">/ 15 días</span>
              </div>
            </div>
            <p className="text-[var(--text-secondary)] text-[14px] mb-6 leading-relaxed">
              Visibilidad destacada temporal para captación rápida a bajo coste.
            </p>
            <ul className="space-y-3 text-[13px] text-[var(--text-secondary)] flex-1 border-t border-[var(--border-subtle)] pt-5">
              <li className="flex items-start gap-2">
                <span className="text-[var(--status-emerald)] font-medium">✓</span>
                <span><strong className="text-[var(--text-primary)] font-medium">Fijada arriba</strong> en el buscador por 15 días</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="text-[var(--status-emerald)] font-medium">✓</span>
                Diseño destacado con borde lateral de prioridad
              </li>
              <li className="flex items-start gap-2">
                <span className="text-[var(--status-emerald)] font-medium">✓</span>
                Etiqueta visual &quot;Destacada&quot;
              </li>
              <li className="flex items-start gap-2 text-[var(--text-muted)]">
                <span>✗</span>
                Sin envío a Newsletter semanal
              </li>
            </ul>
            <Link
              href="/publicar-oferta?plan=destacado_basico"
              className="btn-secondary mt-6 min-h-[44px] flex items-center justify-center text-[14px] font-medium"
            >
              Destacar 9€ (+IVA) →
            </Link>
          </div>

          {/* Plan Destacado Pro (19€) */}
          <div className="relative bg-[var(--bg-surface)] border-2 border-[var(--accent-primary)] rounded-[var(--r-lg)] p-6 flex flex-col">
            <div className="mb-5">
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--accent-primary)]">Mayor Conversión</span>
                <span className="font-mono text-[13px] font-medium px-2.5 py-0.5 rounded-[var(--r-sm)] bg-[var(--accent-tint)] text-[var(--accent-primary)]">
                  Más elegido
                </span>
              </div>
              <h2 className="text-xl font-medium text-[var(--text-primary)]">Destacado Pro</h2>
              <div className="flex items-end gap-1 mt-3">
                <span className="text-3xl font-medium font-mono tabular-nums text-[var(--accent-primary)]">19€</span>
                <span className="text-[var(--text-muted)] font-mono text-[13px] ml-1.5 mb-1">/ 30 días</span>
              </div>
            </div>
            <p className="text-[var(--text-secondary)] text-[14px] mb-6 leading-relaxed">
              Consigue la mayor visibilidad del portal sumando difusión directa por email.
            </p>
            <ul className="space-y-3 text-[13px] text-[var(--text-secondary)] flex-1 border-t border-[var(--border-subtle)] pt-5">
              <li className="flex items-start gap-2">
                <span className="text-[var(--accent-primary)] font-medium">✓</span>
                <span><strong className="text-[var(--text-primary)] font-medium">Fijada arriba</strong> en el buscador por 30 días</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="text-[var(--accent-primary)] font-medium">✓</span>
                Inclusión en la <strong className="text-[var(--text-primary)] font-medium">Newsletter semanal para devs</strong>
              </li>
              <li className="flex items-start gap-2">
                <span className="text-[var(--accent-primary)] font-medium">✓</span>
                Diseño destacado prioritario y mayor visibilidad
              </li>
              <li className="flex items-start gap-2">
                <span className="text-[var(--accent-primary)] font-medium">✓</span>
                Etiqueta &quot;Destacada&quot; en todo el portal
              </li>
            </ul>
            <Link
              href="/publicar-oferta?plan=destacado_pro"
              className="btn-primary mt-6 min-h-[44px] flex items-center justify-center text-[14px] font-medium"
            >
              Destacar 19€ (+IVA) →
            </Link>
          </div>

          {/* Plan Destacado Enterprise (49€) */}
          <div className="ledger-card p-6 flex flex-col">
            <div className="mb-5">
              <span className="font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)] block mb-1">Cobertura Total</span>
              <h2 className="text-xl font-medium text-[var(--text-primary)]">Enterprise</h2>
              <div className="flex items-end gap-1 mt-3">
                <span className="text-3xl font-medium font-mono tabular-nums text-[var(--text-primary)]">49€</span>
                <span className="text-[var(--text-muted)] font-mono text-[13px] ml-1.5 mb-1">/ 30 días</span>
              </div>
            </div>
            <p className="text-[var(--text-secondary)] text-[14px] mb-6 leading-relaxed">
              Máxima difusión omnicanal y branding personalizado para reclutamiento intensivo.
            </p>
            <ul className="space-y-3 text-[13px] text-[var(--text-secondary)] flex-1 border-t border-[var(--border-subtle)] pt-5">
              <li className="flex items-start gap-2">
                <span className="text-[var(--status-emerald)] font-medium">✓</span>
                <span><strong className="text-[var(--text-primary)] font-medium">Fijada arriba</strong> en el buscador por 30 días</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="text-[var(--status-emerald)] font-medium">✓</span>
                Inclusión destacada en Newsletter semanal
              </li>
              <li className="flex items-start gap-2">
                <span className="text-[var(--status-emerald)] font-medium">✓</span>
                Difusión prioritaria en <strong className="text-[var(--text-primary)] font-medium">Canal Telegram y Portal Web</strong>
              </li>
              <li className="flex items-start gap-2">
                <span className="text-[var(--status-emerald)] font-medium">✓</span>
                Badge de empresa verificada
              </li>
            </ul>
            <Link
              href="/publicar-oferta?plan=destacado_enterprise"
              className="btn-secondary mt-6 min-h-[44px] flex items-center justify-center text-[14px] font-medium"
            >
              Contratar 49€ (+IVA) →
            </Link>
          </div>
        </div>

        {/* Pantalla 2: B2C Plan Candidato Premium (Split 6/6) */}
        <div className="ledger-card p-6 md:p-10 bg-[var(--bg-surface)]">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-6 space-y-4">
              <span className="inline-flex items-center px-3 py-1 rounded-[var(--r-sm)] bg-[var(--accent-tint)] text-[var(--accent-primary)] font-mono text-[13px] font-medium uppercase tracking-wider">
                Para Candidatos (B2C)
              </span>
              <h3 className="text-2xl md:text-3xl font-medium tracking-tight leading-tight text-[var(--text-primary)]">
                Acceso Candidato Premium
              </h3>
              <p className="text-[15px] text-[var(--text-secondary)] leading-relaxed">
                Acelera tu búsqueda de empleo tecnológico. Suscríbete para recibir alertas diarias prioritarias con las mejores vacantes verificadas y gestionar tu suscripción en un clic desde tu perfil.
              </p>
              
              <ul className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[14px] text-[var(--text-primary)] pt-2">
                <li className="flex items-center gap-2">
                  <span className="text-[var(--status-emerald)] font-medium">✓</span> Alertas diarias prioritarias
                </li>
                <li className="flex items-center gap-2">
                  <span className="text-[var(--status-emerald)] font-medium">✓</span> Resumen semanal y radar salarial
                </li>
                <li className="flex items-center gap-2">
                  <span className="text-[var(--status-emerald)] font-medium">✓</span> Portal de autocancelación 1 clic
                </li>
                <li className="flex items-center gap-2">
                  <span className="text-[var(--status-emerald)] font-medium">✓</span> Sin permanencia ni comisiones
                </li>
              </ul>
            </div>

            <div className="lg:col-span-6 bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded-[var(--r-lg)] p-6 space-y-4">
              {checkoutCanceled && (
                <div
                  role="status"
                  className="p-3.5 rounded-[var(--r-md)] bg-[var(--status-amber-tint)] border border-[var(--border-featured)] text-[13px] text-[var(--status-amber)]"
                >
                  Has cancelado el pago en Stripe. Puedes retomar tu suscripción cuando quieras o{' '}
                  <Link href="/#alertas" className="underline font-medium">
                    probar nuestras alertas gratuitas
                  </Link>
                  .
                </div>
              )}

              <div className="grid grid-cols-2 gap-2 p-1 rounded-[var(--r-md)] bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
                <button
                  type="button"
                  onClick={() => setCandidateInterval('monthly')}
                  className={`min-h-[40px] px-3 py-1.5 rounded-[var(--r-sm)] text-[13px] font-medium transition-colors cursor-pointer ${
                    candidateInterval === 'monthly'
                      ? 'bg-[var(--accent-primary)] text-white'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  Mensual (4,99€/mes)
                </button>
                <button
                  type="button"
                  onClick={() => setCandidateInterval('yearly')}
                  className={`min-h-[40px] px-3 py-1.5 rounded-[var(--r-sm)] text-[13px] font-medium transition-colors cursor-pointer ${
                    candidateInterval === 'yearly'
                      ? 'bg-[var(--accent-primary)] text-white'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  Anual (39,90€ · -33%)
                </button>
              </div>

              <div className="flex items-baseline gap-1.5">
                <span className="text-4xl font-medium font-mono tabular-nums text-[var(--accent-primary)]">
                  {candidateInterval === 'yearly' ? '39.90€' : '4.99€'}
                </span>
                <span className="text-[var(--text-muted)] font-mono text-[13px] font-medium">
                  {candidateInterval === 'yearly' ? '/ año (IVA incluido · ahorra 33%)' : '/ mes (IVA incluido)'}
                </span>
              </div>

              <form onSubmit={handleCandidateSubscribe} className="space-y-3.5">
                <div>
                  <label htmlFor="premium-candidate-email" className="block font-mono text-[12px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
                    Tu correo electrónico de alertas
                  </label>
                  <input
                    id="premium-candidate-email"
                    type="email"
                    required
                    placeholder="tu@email.com"
                    value={candidateEmail}
                    onChange={(e) => setCandidateEmail(e.target.value)}
                    className="w-full min-h-[48px] px-4 rounded-[var(--r-md)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[16px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)] transition-colors"
                  />
                </div>

                <label className="flex items-start gap-2.5 text-[13px] text-[var(--text-secondary)] cursor-pointer text-left min-h-[44px]">
                  <input
                    type="checkbox"
                    required
                    checked={termsAccepted}
                    onChange={(e) => setTermsAccepted(e.target.checked)}
                    className="mt-1 h-4 w-4 rounded border-[var(--border-subtle)] bg-[var(--bg-surface)] accent-[var(--accent-primary)] cursor-pointer shrink-0"
                  />
                  <span className="leading-snug">
                    Acepto las <Link href="/aviso-legal" target="_blank" className="text-[var(--accent-primary)] underline">Condiciones de Contratación</Link> y la <Link href="/privacy" target="_blank" className="text-[var(--accent-primary)] underline">Política de Privacidad</Link>. Solicito la activación inmediata del servicio (incluyendo alertas prioritarias diarias por email) y reconozco que con el inicio inmediato de la ejecución pierdo mi derecho de desistimiento de 14 días (Art. 103.m TRLGDCU).*
                  </span>
                </label>

                <div className="p-3.5 rounded-[var(--r-md)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[13px] text-[var(--text-secondary)] text-left leading-relaxed space-y-1">
                  <p className="font-medium text-[var(--text-primary)]">Información básica sobre protección de datos (RGPD Art. 13):</p>
                  <p><strong>Responsable:</strong> Portal Trabajo IT (<Link href="/aviso-legal" className="underline text-[var(--accent-primary)]">ver datos</Link>). <strong>Finalidad:</strong> Gestión de la suscripción Candidato Premium, envío de alertas prioritarias y facturación. <strong>Legitimación:</strong> Ejecución de contrato (Art. 6.1.b RGPD). <strong>Destinatarios:</strong> Stripe Payments Europe Ltd. <strong>Derechos:</strong> Acceso, rectificación, supresión y baja en contacto@portalempleoit.com o <Link href="/darse-de-baja" className="underline text-[var(--accent-primary)]">/darse-de-baja</Link>.</p>
                </div>

                <p className="text-[13px] text-[var(--text-muted)] text-left leading-normal">
                  {candidateInterval === 'yearly'
                    ? 'Suscripción anual de 39,90 €/año (IVA incluido). Renovación anual automática sin permanencia. Cancela en cualquier momento con 1 clic desde '
                    : 'Suscripción de 4,99 €/mes (IVA incluido). Renovación mensual automática sin permanencia. Cancela en cualquier momento con 1 clic desde '}
                  <Link href="/mi-perfil" className="underline text-[var(--accent-primary)]">Mi Perfil</Link> o escribiendo a contacto@portalempleoit.com (Art. 108 bis TRLGDCU).
                </p>

                <TurnstileWidget onTokenChange={setTurnstileToken} resetKey={turnstileResetKey} className="flex justify-center" />

                <button
                  type="submit"
                  disabled={b2cLoading}
                  className="btn-primary w-full min-h-[48px] px-4 text-[14px] disabled:opacity-60 cursor-pointer"
                >
                  {b2cLoading
                    ? 'Procesando...'
                    : `Suscribirme con obligación de pago (${activePlan.id === 'yearly' ? '39,90€/año' : '4,99€/mes'}) →`}
                </button>
              </form>
              
              {b2cError && <p role="alert" className="text-[var(--status-danger)] text-[13px] font-medium leading-relaxed">{b2cError}</p>}
            </div>
          </div>
        </div>

      </section>
    </main>
  );
}

export default function PreciosPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[var(--bg-canvas)]" />}>
      <PreciosContent />
    </Suspense>
  );
}
