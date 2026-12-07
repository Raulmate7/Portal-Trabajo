'use client';

import { useState, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { isSafeStripeRedirectUrl } from '@/lib/urlSafety';
import TurnstileWidget from '@/components/TurnstileWidget';

function PublicidadContent() {
  const searchParams = useSearchParams();
  const isSuccess = searchParams.get('success') === 'true';
  const isCanceled = searchParams.get('canceled') === 'true';
  const sponsorId = searchParams.get('sponsor_id') || '';

  // Form newsletter sponsor states
  const [companyName, setCompanyName] = useState('');
  const [companyEmail, setCompanyEmail] = useState('');
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  async function handleSponsorCheckout(e: React.FormEvent) {
    e.preventDefault();
    if (!companyName.trim() || !companyEmail.trim()) return;

    if (!privacyAccepted) {
      setErrorMsg('Debes aceptar las Condiciones de Contratación y la Política de Privacidad.');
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
          privacy_accepted: true,
          turnstileToken,
        }),
      });

      const data = await response.json();
      // VULN-20: Verificación estricta de dominio oficial de Stripe para redirección
      if (response.ok && data.url && isSafeStripeRedirectUrl(data.url)) {
        window.location.href = data.url;
      } else {
        setErrorMsg(data.error || 'Ocurrió un error al procesar la reserva o la URL devuelta no es válida.');
        setTurnstileResetKey((k) => k + 1);
      }
    } catch (err) {
      setErrorMsg('Error de red. Inténtalo de nuevo.');
      setTurnstileResetKey((k) => k + 1);
    } finally {
      setLoading(false);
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

      {/* Métricas clave actualizadas */}
      <section className="wrap py-10">
        <h2 className="text-xl font-medium mb-6 text-[var(--text-primary)]">Nuestra Audiencia en Cifras</h2>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {[
            { metric: 'SEO Tech', label: 'Tráfico Orgánico', desc: 'Búsquedas activas de empleo tecnológico en España' },
            { metric: 'Semanal', label: 'Suscriptores Tech', desc: 'Newsletter de desarrolladores segmentados' },
            { metric: 'Directo', label: 'Bandeja de Entrada', desc: 'Impacto directo en perfiles técnicos activos' },
            { metric: '100% IT', label: 'Público Especializado', desc: 'Solo desarrolladores, ingenieros de sistemas y datos' },
          ].map((stat, idx) => (
            <div key={idx} className="ledger-card p-5">
              <span className="text-2xl md:text-3xl font-medium font-mono text-[var(--accent-primary)] block mb-2">{stat.metric}</span>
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
                Fija tu vacante en la cabecera del buscador.
                Aumenta el volumen de candidatos y obtén difusión automatizada en la newsletter semanal y redes sociales.
              </p>
              <ul className="text-[13px] text-[var(--text-secondary)] space-y-2 mb-6 list-disc list-inside">
                <li>Básico (9€) — 15 días destacado</li>
                <li>Pro (19€) — 30 días destacado + Newsletter</li>
                <li>Enterprise (49€) — Destaque 30d + Newsletter exclusiva + Social push</li>
              </ul>
            </div>
            <Link
              href="/precios"
              className="btn-primary min-h-[44px] flex items-center justify-center w-full text-[14px]"
            >
              Ver Planes de Publicación →
            </Link>
          </div>

          {/* Formato 2: Newsletter Patrocinada */}
          <div className="ledger-card p-6 flex flex-col justify-between border-[var(--border-featured)]">
            <div>
              <span className="inline-block font-mono text-[13px] text-[var(--accent-primary)] font-medium mb-3">02 · NEWSLETTER</span>
              <h3 className="text-lg font-medium text-[var(--text-primary)] mb-2">Newsletter Patrocinada</h3>
              <p className="text-[var(--text-secondary)] text-[14px] leading-relaxed mb-5">
                Promociona bootcamps, cursos, eventos, herramientas SaaS o servicios de tu marca directamente en la bandeja de entrada de nuestra comunidad semanal de profesionales de la tecnología.
              </p>
              <ul className="text-[13px] text-[var(--text-secondary)] space-y-2 mb-6 list-disc list-inside">
                <li>Bloque de texto editorial exclusivo + Botón CTA</li>
                <li>49€ por envío único</li>
                <li>Excelente tasa de click-through (CTR) de programadores</li>
              </ul>
            </div>
            <a
              href="#comprar-newsletter"
              className="btn-secondary min-h-[44px] flex items-center justify-center w-full text-[14px]"
            >
              Reservar Espacio (49€) ↓
            </a>
          </div>

          {/* Formato 3: Banners de Marca */}
          <div className="ledger-card p-6 flex flex-col justify-between">
            <div>
              <span className="inline-block font-mono text-[13px] text-[var(--text-muted)] font-medium mb-3">03 · DISPLAY NATIVO</span>
              <h3 className="text-lg font-medium text-[var(--text-primary)] mb-2">Banners de Marca</h3>
              <p className="text-[var(--text-secondary)] text-[14px] leading-relaxed mb-5">
                Consigue impresiones directas colocando banners estáticos en el sidebar lateral o entre las ofertas de las páginas con más tráfico orgánico como la calculadora de salarios o guías del blog.
              </p>
              <ul className="text-[13px] text-[var(--text-secondary)] space-y-2 mb-6 list-disc list-inside">
                <li>Visibilidad continua sin ad-blockers (anuncios nativos)</li>
                <li>Enlace directo con UTM de tracking</li>
                <li>Tarifa plana mensual (79€/mes)</li>
              </ul>
            </div>
            <a
              href="mailto:publicidad@portalempleoit.com?subject=Interés%20en%20Banners%20Nativos"
              className="btn-secondary min-h-[44px] flex items-center justify-center w-full text-[14px]"
            >
              Contratar Banner (79€/mes)
            </a>
          </div>
        </div>

        {/* Formulario de Compra Directa: Newsletter Patrocinada (G1) */}
        <div id="comprar-newsletter" className="max-w-xl mx-auto ledger-card p-6 md:p-8 scroll-mt-24 bg-[var(--bg-surface)]">
          <h3 className="text-xl font-medium text-[var(--text-primary)] mb-2">
            Compra Directa: Patrocinio de Newsletter
          </h3>
          <p className="text-[var(--text-secondary)] text-[14px] mb-6">
            Introduce el nombre de tu empresa y correo de contacto. Te redirigiremos de forma segura a la pasarela Stripe para completar el pago de 49€ (+21% IVA). Una vez completado, nos pondremos en contacto contigo para redactar el anuncio.
          </p>

          {isSuccess && (
            <div role="status" className="mb-6 p-4 rounded-[var(--r-md)] bg-[var(--status-emerald-tint)] border border-[var(--border-featured)] text-[var(--status-emerald)] text-[14px] space-y-1">
              <p className="font-medium m-0">✓ Reserva de patrocinio confirmada {sponsorId ? `(Ref. #${sponsorId})` : ''}</p>
              <p className="text-[var(--text-secondary)] text-[13px] m-0">
                Hemos recibido tu pago correctamente. En menos de 24 horas laborables contactaremos contigo por email para coordinar la publicación en la próxima edición de la newsletter.
              </p>
            </div>
          )}

          {isCanceled && (
            <div role="alert" className="mb-6 p-4 rounded-[var(--r-md)] bg-[var(--status-amber-tint)] border border-[var(--border-featured)] text-[var(--status-amber)] text-[14px]">
              El pago del patrocinio ha sido cancelado en Stripe. Puedes intentarlo de nuevo cuando lo desees.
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

            <label className="flex items-start gap-2.5 text-[13px] text-[var(--text-secondary)] cursor-pointer text-left min-h-[44px]">
              <input
                type="checkbox"
                required
                checked={privacyAccepted}
                onChange={e => setPrivacyAccepted(e.target.checked)}
                className="mt-1 h-4 w-4 rounded border-[var(--border-subtle)] bg-[var(--bg-surface)] accent-[var(--accent-primary)] shrink-0"
              />
              <span className="leading-snug">
                He leído y acepto las{' '}
                <Link href="/aviso-legal" target="_blank" className="text-[var(--accent-primary)] underline">
                  Condiciones de Contratación
                </Link>{' '}
                y la{' '}
                <Link href="/privacy" target="_blank" className="text-[var(--accent-primary)] underline">
                  Política de Privacidad
                </Link>, solicito la reserva inmediata del bloque publicitario y reconozco la excepción al derecho de desistimiento una vez iniciada la ejecución (Art. 103.m TRLGDCU).*
              </span>
            </label>

            <div className="p-3.5 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[13px] text-[var(--text-secondary)] text-left leading-relaxed space-y-1">
              <p className="font-medium text-[var(--text-primary)]">Información básica sobre protección de datos (RGPD Art. 13):</p>
              <p><strong>Responsable:</strong> Portal Trabajo IT (<Link href="/aviso-legal" className="underline text-[var(--accent-primary)]">ver datos</Link>). <strong>Finalidad:</strong> Gestión de la contratación publicitaria, cobro y facturación fiscal. <strong>Legitimación:</strong> Ejecución de contrato (Art. 6.1.b RGPD) y obligación tributaria (Art. 6.1.c RGPD). <strong>Destinatarios:</strong> Stripe Payments Europe Ltd. y Administración Tributaria. <strong>Derechos:</strong> Acceso, rectificación y supresión en contacto@portalempleoit.com.</p>
            </div>

            <TurnstileWidget onTokenChange={setTurnstileToken} resetKey={turnstileResetKey} className="flex justify-center" />

            <button
              type="submit"
              disabled={loading}
              className="btn-primary w-full min-h-[48px] text-[14px] disabled:opacity-60 cursor-pointer"
            >
              {loading ? 'Redirigiendo a Stripe...' : 'Contratar con obligación de pago (49€ + 21% IVA) →'}
            </button>
          </form>

          {errorMsg && <p role="alert" className="text-[var(--status-danger)] text-[13px] text-center mt-4 font-medium">{errorMsg}</p>}
        </div>
      </section>

      {/* CTA final de contacto */}
      <section className="wrap py-10 max-w-3xl text-center">
        <div className="bg-[var(--bg-inverse)] text-[var(--text-inverse)] rounded-[var(--r-lg)] p-8 md:p-10">
          <h2 className="text-2xl font-medium mb-3">¿Quieres nuestro Media Kit completo en PDF?</h2>
          <p className="text-[var(--text-muted-inverse)] text-[14px] max-w-md mx-auto mb-6 leading-relaxed">
            Escríbenos directamente o haz clic en el botón para solicitar tarifas personalizadas y estadísticas detalladas por tecnología. Te responderemos en menos de 24 horas.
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

export default function PublicidadPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[var(--bg-canvas)]" />}>
      <PublicidadContent />
    </Suspense>
  );
}
