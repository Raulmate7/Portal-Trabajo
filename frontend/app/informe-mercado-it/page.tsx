'use client';

import { useState, useEffect, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { subscribeUser } from '@/app/actions';
import { isSafeStripeRedirectUrl } from '@/lib/urlSafety';
import TurnstileWidget from '@/components/TurnstileWidget';

function InformeMercadoContent() {
  const searchParams = useSearchParams();
  const sessionId = searchParams.get('session_id') || '';
  const tokenParam = searchParams.get('token') || '';
  const checkoutCanceled = searchParams.get('checkout_canceled') === 'true';
  const initialPlanParam = (searchParams.get('plan') || searchParams.get('type') || '').toLowerCase();

  const [checkoutVerified, setCheckoutVerified] = useState(false);
  const [checkoutEmail, setCheckoutEmail] = useState('');
  const [checkoutPlan, setCheckoutPlan] = useState('full');
  const [downloadUrl, setDownloadUrl] = useState('');
  const [downloadsUsed, setDownloadsUsed] = useState<number>(0);
  const [maxDownloads, setMaxDownloads] = useState<number>(5);
  const [expiresAtIso, setExpiresAtIso] = useState<string | null>(null);
  const [showSamplePreview, setShowSamplePreview] = useState(false);
  const [verifyingPayment, setVerifyingPayment] = useState(false);
  const [verifyError, setVerifyError] = useState('');

  // Verificación segura en servidor del pago con Stripe o token HMAC (M03-010: PayPal PDT retirado)
  useEffect(() => {
    if (sessionId && sessionId.startsWith('cs_')) {
      setVerifyingPayment(true);
      setVerifyError('');
      fetch(`/api/checkout/report/verify?session_id=${encodeURIComponent(sessionId)}`)
        .then((res) => res.json())
        .then((data) => {
          if (data.valid) {
            setCheckoutVerified(true);
            setCheckoutEmail(data.email || '');
            setCheckoutPlan(data.plan || 'full');
            setDownloadUrl(data.downloadUrl || '');
            setDownloadsUsed(Number(data.downloadsUsed || 0));
            setMaxDownloads(Number(data.maxDownloads || 5));
            setExpiresAtIso(typeof data.expiresAtIso === 'string' ? data.expiresAtIso : null);
          } else {
            setVerifyError(data.error || 'No se pudo verificar el pago en la pasarela.');
          }
        })
        .catch(() => {
          setVerifyError('Error de red al comprobar el estado del pago con Stripe.');
        })
        .finally(() => {
          setVerifyingPayment(false);
        });
    } else if (tokenParam) {
      setVerifyingPayment(true);
      setVerifyError('');
      fetch(`/api/checkout/report/verify?token=${encodeURIComponent(tokenParam)}`, { cache: 'no-store' })
        .then((res) => res.json())
        .then((data) => {
          if (data.valid) {
            setCheckoutVerified(true);
            setCheckoutEmail(data.email || '');
            setCheckoutPlan(data.plan || 'full');
            setDownloadUrl(data.downloadUrl || `/api/checkout/report/download?token=${encodeURIComponent(tokenParam)}`);
            setDownloadsUsed(Number(data.downloadsUsed || 0));
            setMaxDownloads(Number(data.maxDownloads || 5));
            setExpiresAtIso(typeof data.expiresAtIso === 'string' ? data.expiresAtIso : null);
          } else {
            setVerifyError(data.error || 'El enlace de descarga es inválido o ha expirado.');
          }
        })
        .catch(() => {
          setVerifyError('No se pudo validar tu token de descarga en este momento.');
        })
        .finally(() => {
          setVerifyingPayment(false);
        });
    }
  }, [sessionId, tokenParam]);

  // Free report (lead magnet) states
  const [freeEmail, setFreeEmail] = useState('');
  const [freePrivacyAccepted, setFreePrivacyAccepted] = useState(false);
  const [freeTurnstileToken, setFreeTurnstileToken] = useState('');
  const [freeTurnstileResetKey, setFreeTurnstileResetKey] = useState(0);
  const [freeDownloadUrl, setFreeDownloadUrl] = useState('');
  const [freeLoading, setFreeLoading] = useState(false);
  const [freeSuccess, setFreeSuccess] = useState(false);
  const [freeError, setFreeError] = useState('');

  // Paid report states
  const [paidEmail, setPaidEmail] = useState('');
  const [companyNif, setCompanyNif] = useState('');
  const [companyFiscalAddress, setCompanyFiscalAddress] = useState('');
  const [paidPrivacyAccepted, setPaidPrivacyAccepted] = useState(false);
  const [liveSampleRows, setLiveSampleRows] = useState<Array<{ label: string; p25: number; p50: number; p75: number }>>([]);
  const [liveSampleCount, setLiveSampleCount] = useState<number | null>(null);

  // R3-M03-022: Cargar muestra salarial real desde MySQL (/api/salarios)
  useEffect(() => {
    let active = true;
    const techs = [
      { key: 'python', label: 'Python / Data AI' },
      { key: 'react', label: 'React / Frontend' },
      { key: 'aws', label: 'Cloud / AWS' },
    ];
    Promise.all(
      techs.map(async (t) => {
        const res = await fetch(`/api/salarios?tech=${encodeURIComponent(t.key)}`).catch(() => null);
        if (!res || !res.ok) return null;
        const d = await res.json().catch(() => null);
        if (!d || typeof d.median !== 'number' || d.median <= 0) return null;
        return {
          label: t.label,
          p25: Number(d.p25 || 0),
          p50: Number(d.median || 0),
          p75: Number(d.p75 || 0),
          count: Number(d.sampleSize || d.count || 0),
        };
      })
    ).then((results) => {
      if (!active) return;
      const valid = results.filter((r): r is { label: string; p25: number; p50: number; p75: number; count: number } => Boolean(r));
      if (valid.length > 0) {
        setLiveSampleRows(valid);
        const total = valid.reduce((acc, r) => acc + r.count, 0);
        if (total > 0) setLiveSampleCount(total);
      }
    });
    return () => {
      active = false;
    };
  }, []);
  const [reportType, setReportType] = useState<'full' | 'enterprise'>(
    initialPlanParam === 'enterprise' ? 'enterprise' : 'full'
  );
  const [waiverAccepted, setWaiverAccepted] = useState(false);
  const [paidTurnstileToken, setPaidTurnstileToken] = useState('');
  const [paidTurnstileResetKey, setPaidTurnstileResetKey] = useState(0);
  const [paidLoading, setPaidLoading] = useState(false);
  const [paidError, setPaidError] = useState('');

  useEffect(() => {
    if (initialPlanParam === 'enterprise') {
      setReportType('enterprise');
    }
  }, [initialPlanParam]);

  async function handleFreeSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!freeEmail.trim()) return;

    if (!freePrivacyAccepted) {
      setFreeError('Debes aceptar la Política de Privacidad para descargar el informe.');
      return;
    }

    if (process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY && !freeTurnstileToken) {
      setFreeError('Completando verificación de seguridad anti-bot, espera un segundo...');
      return;
    }

    setFreeLoading(true);
    setFreeError('');

    const formData = new FormData();
    formData.append('email', freeEmail.trim());
    formData.append('pathname', '/informe-mercado-it');
    formData.append('tech_keywords', 'reporte_mercado_2026');
    formData.append('privacy_accepted', 'true');
    if (freeTurnstileToken) {
      formData.append('turnstileToken', freeTurnstileToken);
    }

    try {
      const res: any = await subscribeUser(formData);
      if (res.success) {
        setFreeSuccess(true);
        if (typeof res.downloadUrl === 'string' && res.downloadUrl.startsWith('/')) {
          setFreeDownloadUrl(res.downloadUrl);
        }
      } else {
        setFreeError(res.message);
        setFreeTurnstileResetKey((k) => k + 1);
      }
    } catch {
      setFreeError('Error al procesar la suscripción.');
      setFreeTurnstileResetKey((k) => k + 1);
    } finally {
      setFreeLoading(false);
    }
  }

  async function handlePaidCheckout(e: React.FormEvent) {
    e.preventDefault();
    if (!paidEmail.trim()) return;

    if (!paidPrivacyAccepted) {
      setPaidError('Debes aceptar la Política de Privacidad antes de continuar.');
      return;
    }

    if (!waiverAccepted) {
      setPaidError('Debes aceptar expresamente la renuncia al derecho de desistimiento de 14 días para la descarga de contenido digital (Art. 103.m TRLGDCU).');
      return;
    }

    if (reportType === 'enterprise' && (companyNif.trim().length < 5 || companyFiscalAddress.trim().length < 5)) {
      setPaidError('Para el informe Enterprise debes indicar NIF/CIF y domicilio fiscal válidos (RD 1619/2012).');
      return;
    }

    if (process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY && !paidTurnstileToken) {
      setPaidError('Completando verificación de seguridad anti-bot, espera un segundo...');
      return;
    }

    setPaidLoading(true);
    setPaidError('');

    try {
      const response = await fetch('/api/checkout/report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: paidEmail.trim(),
          type: reportType,
          privacy_accepted: true,
          waiver_accepted: true,
          ...(reportType === 'enterprise'
            ? { company_nif: companyNif.trim(), company_fiscal_address: companyFiscalAddress.trim() }
            : {}),
          turnstileToken: paidTurnstileToken,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (response.ok && data?.url && isSafeStripeRedirectUrl(data.url)) {
        window.location.href = data.url;
        return;
      }
      setPaidError(data?.error || 'No se pudo iniciar la pasarela de pago en Stripe.');
      setPaidTurnstileResetKey((k) => k + 1);
      setPaidLoading(false);
    } catch {
      setPaidError('Error al redirigir a la pasarela de Stripe.');
      setPaidTurnstileResetKey((k) => k + 1);
      setPaidLoading(false);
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

          <span className="inline-flex items-center px-3 py-1 rounded-[var(--r-sm)] bg-[var(--status-amber-tint)] border border-[var(--border-featured)] text-[var(--status-amber)] font-mono text-[13px] font-medium mb-4 uppercase tracking-wider">
            Informe de Mercado IT 2026
          </span>
          <h1 className="text-3xl md:text-5xl font-medium text-[var(--text-primary)] mb-4 leading-tight tracking-tight max-w-3xl">
            Salarios y Tendencias de Contratación Tech en España
          </h1>
          <p className="text-[16px] text-[var(--text-secondary)] max-w-2xl leading-relaxed">
            Analizamos datos agregados de {liveSampleCount ? `cientos de ofertas IT activas (${liveSampleCount.toLocaleString('es-ES')} muestras en los stacks destacados)` : 'nuestra base de datos activa de empleo tecnológico'} en España para ofrecerte un mapa real del sector: salarios verificados, demanda de stacks, teletrabajo y hubs de contratación.
          </p>
        </div>
      </header>

      {/* Qué contiene el informe */}
      <section className="wrap py-10">
        <div className="grid md:grid-cols-3 gap-6">
          <div className="ledger-card p-6">
            <span className="font-mono text-[13px] font-medium text-[var(--accent-primary)] block mb-3">01 · COMPENSACIÓN</span>
            <h3 className="font-medium text-lg text-[var(--text-primary)] mb-2">Salarios Reales</h3>
            <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed">Comparativa detallada de sueldos brutos por tecnología (React, Node, Python, Java...) y experiencia (Junior, Mid, Senior).</p>
          </div>
          <div className="ledger-card p-6">
            <span className="font-mono text-[13px] font-medium text-[var(--accent-primary)] block mb-3">02 · UBICACIÓN</span>
            <h3 className="font-medium text-lg text-[var(--text-primary)] mb-2">Geografía y Remoto</h3>
            <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed">¿Dónde se contrata más? Análisis de Madrid, Barcelona, Valencia, hubs emergentes y el porcentaje real de teletrabajo 100%.</p>
          </div>
          <div className="ledger-card p-6">
            <span className="font-mono text-[13px] font-medium text-[var(--accent-primary)] block mb-3">03 · STACKS</span>
            <h3 className="font-medium text-lg text-[var(--text-primary)] mb-2">Tecnologías en Alza</h3>
            <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed">Los frameworks y lenguajes que más aumentan su sueldo y demanda este año, y cuáles están perdiendo cuota de mercado.</p>
          </div>
        </div>
      </section>

      {/* Opciones de descarga */}
      <section className="wrap py-6 grid md:grid-cols-2 gap-8 items-stretch">
        
        {/* Opción 1: Reporte Básico (Lead Magnet - Suscripción) */}
        <div className="ledger-card p-6 md:p-8 flex flex-col justify-between bg-[var(--bg-surface)]">
          <div className="space-y-4">
            <span className="inline-flex items-center px-3 py-1 rounded-[var(--r-sm)] bg-[var(--status-emerald-tint)] border border-[var(--border-featured)] text-[var(--status-emerald)] font-mono text-[13px] font-medium uppercase tracking-wider">
              Gratis
            </span>
            <h3 className="text-xl font-medium text-[var(--text-primary)]">Informe Resumido 2026</h3>
            <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed">
              Consigue el resumen ejecutivo del informe IT de forma gratuita a cambio de suscribirte a nuestra newsletter semanal. Recibirás el PDF al instante en tu bandeja de entrada.
            </p>
            
            <ul className="text-[13px] text-[var(--text-secondary)] space-y-2 list-disc list-inside pt-2">
              <li>Salarios medios nacionales de los 5 stacks clave</li>
              <li>Mediana general de teletrabajo en España</li>
              <li>Actualizaciones del portal 1 vez por mes</li>
            </ul>
          </div>

          <div className="pt-6 border-t border-[var(--border-subtle)] mt-6">
            {freeSuccess ? (
              <div className="p-4 bg-[var(--status-emerald-tint)] border border-[var(--border-featured)] text-[var(--status-emerald)] rounded-[var(--r-md)] text-center text-[14px] font-medium space-y-3">
                <p>Suscrito con éxito. Revisa tu bandeja de entrada para confirmar tu correo y descargar el informe resumido en PDF.</p>
                {freeDownloadUrl && (
                  <a
                    href={freeDownloadUrl}
                    className="btn-primary inline-flex items-center justify-center min-h-[44px] px-4 text-[13px]"
                  >
                    Descargar Resumen PDF →
                  </a>
                )}
              </div>
            ) : (
              <form onSubmit={handleFreeSubmit} className="space-y-3.5">
                <input
                  type="email"
                  required
                  placeholder="tu@email.com"
                  value={freeEmail}
                  onChange={(e) => setFreeEmail(e.target.value)}
                  className="w-full min-h-[48px] px-4 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)] transition-colors text-[16px]"
                />

                <label className="flex items-start gap-2.5 text-[13px] text-[var(--text-secondary)] cursor-pointer text-left min-h-[44px]">
                  <input
                    type="checkbox"
                    required
                    checked={freePrivacyAccepted}
                    onChange={(e) => setFreePrivacyAccepted(e.target.checked)}
                    className="mt-1 h-4 w-4 rounded border-[var(--border-subtle)] bg-[var(--bg-surface)] accent-[var(--status-emerald)] shrink-0"
                  />
                  <span className="leading-snug">
                    He leído y acepto la{' '}
                    <Link href="/privacy" target="_blank" className="text-[var(--accent-primary)] underline">
                      Política de Privacidad
                    </Link>{' '}
                    y consiento recibir el informe básico y novedades por email.*
                  </span>
                </label>

                {/* Primera capa informativa AEPD (RGPD Art. 13) */}
                <div className="p-3.5 bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded-[var(--r-md)] text-[13px] text-[var(--text-muted)] text-left space-y-1">
                  <p><strong>Responsable:</strong> Portal Trabajo IT.</p>
                  <p><strong>Finalidad:</strong> Envío del informe de mercado y boletín de novedades.</p>
                  <p><strong>Legitimación:</strong> Consentimiento expreso (Art. 6.1.a RGPD).</p>
                  <p><strong>Destinatarios:</strong> Plataforma de envío (Resend). No se ceden datos a terceros.</p>
                  <p><strong>Derechos:</strong> Baja inmediata en cada email o en <a href="mailto:contacto@portalempleoit.com" className="text-[var(--accent-primary)] underline">contacto@portalempleoit.com</a> (+ info en <Link href="/privacy" className="text-[var(--accent-primary)] underline">Política de Privacidad</Link>).</p>
                </div>

                <TurnstileWidget onTokenChange={setFreeTurnstileToken} resetKey={freeTurnstileResetKey} className="flex justify-center" />

                <button
                  type="submit"
                  disabled={freeLoading}
                  className="w-full min-h-[48px] bg-[var(--status-emerald)] hover:opacity-90 text-white font-medium rounded-[var(--r-btn)] transition-opacity text-[14px] disabled:opacity-60 cursor-pointer"
                >
                  {freeLoading ? 'Enviando...' : 'Obtener Informe Básico Gratis →'}
                </button>
              </form>
            )}
            {freeError && <p className="text-[var(--status-danger)] text-[13px] text-center mt-3 font-medium">{freeError}</p>}
          </div>
        </div>

        {/* Opción 2: Reporte Completo / Enterprise */}
        <div className="ledger-card p-6 md:p-8 flex flex-col justify-between bg-[var(--bg-surface)] border-2 border-[var(--accent-primary)]">
          <div className="space-y-4">
            <span className="inline-flex items-center px-3 py-1 rounded-[var(--r-sm)] bg-[var(--accent-tint)] border border-[var(--border-subtle)] text-[var(--accent-primary)] font-mono text-[13px] font-medium uppercase tracking-wider">
              Premium
            </span>
            
            <div className="flex gap-2 mb-4">
              <button
                type="button"
                onClick={() => setReportType('full')}
                className={`flex-1 min-h-[44px] px-3 rounded-[var(--r-md)] text-[13px] font-medium transition-colors border cursor-pointer ${
                  reportType === 'full' 
                    ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]' 
                    : 'bg-[var(--bg-canvas)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:text-[var(--text-primary)]'
                }`}
              >
                Completo (9,99€ IVA incl.)
              </button>
              <button
                type="button"
                onClick={() => setReportType('enterprise')}
                className={`flex-1 min-h-[44px] px-3 rounded-[var(--r-md)] text-[13px] font-medium transition-colors border cursor-pointer ${
                  reportType === 'enterprise' 
                    ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]' 
                    : 'bg-[var(--bg-canvas)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:text-[var(--text-primary)]'
                }`}
              >
                Empresa (49€ + IVA)
              </button>
            </div>

            <h3 className="text-xl font-medium text-[var(--text-primary)]">
              {reportType === 'full' ? 'Informe de Mercado IT Completo' : 'Informe Custom / Empresas'}
            </h3>
            
            <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed">
              {reportType === 'full' 
                ? 'Accede al dossier completo con datos pormenorizados de más de 20 tecnologías en España, segmentación por 7 ciudades, tablas de negociación laboral y consejos de contratación.'
                : 'Diseñado para departamentos de RRHH y reclutadores. Incluye el dataset completo en CSV con el histórico de salarios brutos de ofertas IT en España de los últimos 12 meses.'}
            </p>
          </div>

          <div className="pt-6 border-t border-[var(--border-subtle)] mt-6">
            {verifyingPayment ? (
              <div className="p-6 bg-[var(--accent-tint)] border border-[var(--border-subtle)] rounded-[var(--r-md)] text-center space-y-3">
                <div className="w-8 h-8 border-2 border-[var(--accent-primary)] border-t-transparent rounded-full animate-spin mx-auto" />
                <p className="text-[13px] text-[var(--accent-primary)]">Verificando compra segura con Stripe...</p>
              </div>
            ) : checkoutVerified ? (
              <div className="p-6 bg-[var(--status-emerald-tint)] border border-[var(--border-featured)] rounded-[var(--r-md)] text-center space-y-4">
                <span className="inline-flex items-center px-3 py-1 rounded-[var(--r-sm)] bg-[var(--bg-surface)] text-[var(--status-emerald)] font-mono text-[13px] font-medium">
                  ✓ Verificado
                </span>
                <h4 className="text-base font-medium text-[var(--text-primary)]">Pago verificado con éxito</h4>
                <p className="text-[13px] text-[var(--text-secondary)] leading-relaxed">
                  Hemos verificado tu compra en Stripe del <strong>Informe de Mercado IT ({checkoutPlan === 'enterprise' ? 'Empresa' : 'Completo'})</strong>.
                  {checkoutEmail && <> Se ha emitido la licencia a nombre de <strong>{checkoutEmail}</strong>.</>}
                </p>
                <div className="pt-2 flex flex-col sm:flex-row flex-wrap justify-center gap-2.5">
                  <a
                    href={downloadUrl}
                    onClick={() => setDownloadsUsed((u) => Math.min(maxDownloads, u + 1))}
                    className="btn-primary inline-flex items-center justify-center min-h-[44px] px-5 text-[14px]"
                  >
                    📥 Descargar Informe PDF →
                  </a>
                  {checkoutPlan === 'enterprise' && (
                    <a
                      href={`${downloadUrl}&format=csv`}
                      onClick={() => setDownloadsUsed((u) => Math.min(maxDownloads, u + 1))}
                      className="btn-secondary inline-flex items-center justify-center min-h-[44px] px-5 text-[14px]"
                    >
                      📊 Descargar Dataset CSV (12 meses) →
                    </a>
                  )}
                  <a
                    href={`${downloadUrl}&format=json`}
                    onClick={() => setDownloadsUsed((u) => Math.min(maxDownloads, u + 1))}
                    className="btn-secondary inline-flex items-center justify-center min-h-[44px] px-4 text-[13px] font-mono"
                  >
                    &#123; &#125; JSON estructurado
                  </a>
                </div>
                <p className="font-mono text-[12px] text-[var(--text-secondary)] pt-1 m-0">
                  Cuota restante: {Math.max(0, maxDownloads - downloadsUsed)}/{maxDownloads} descargas disponibles
                  {expiresAtIso ? ` · Enlace válido hasta ${new Date(expiresAtIso).toLocaleString('es-ES')}` : ' · Validez 48h desde la compra'}
                </p>
              </div>
            ) : (
              <form onSubmit={handlePaidCheckout} className="space-y-3.5">
                {checkoutCanceled && (
                  <div role="status" className="p-3 bg-[var(--status-amber-tint)] border border-[var(--border-featured)] text-[var(--status-amber)] rounded-[var(--r-md)] text-[13px]">
                    Has cancelado el pago en Stripe. Puedes reintentar la compra cuando quieras o descargar gratis el resumen ejecutivo en la tarjeta de la izquierda.
                  </div>
                )}
                <div className="border border-[var(--border-subtle)] rounded-[var(--r-md)] bg-[var(--bg-canvas)] overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowSamplePreview((v) => !v)}
                    aria-expanded={showSamplePreview}
                    className="w-full px-3.5 py-2.5 text-left font-mono text-[12px] font-medium text-[var(--accent-primary)] flex items-center justify-between cursor-pointer hover:bg-[var(--bg-subtle)] transition-colors"
                  >
                    <span>Ver muestra previa del dossier (3 filas reales)</span>
                    <span>{showSamplePreview ? '−' : '+'}</span>
                  </button>
                  {showSamplePreview && (
                    <div className="px-3.5 pb-3 pt-1 border-t border-[var(--border-subtle)] overflow-x-auto">
                      <table className="w-full text-left font-mono text-[12px] tabular-nums">
                        <thead>
                          <tr className="text-[var(--text-muted)] border-b border-[var(--border-subtle)]">
                            <th className="py-1.5 pr-2">Stack</th>
                            <th className="py-1.5 px-2">P25</th>
                            <th className="py-1.5 px-2">P50</th>
                            <th className="py-1.5 pl-2 text-right">P75</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border-subtle)] text-[var(--text-secondary)]">
                          {liveSampleRows.length > 0 ? (
                            liveSampleRows.map((row) => (
                              <tr key={row.label}>
                                <td className="py-1.5 pr-2 text-[var(--text-primary)]">{row.label}</td>
                                <td className="py-1.5 px-2">{row.p25 > 0 ? `${Math.round(row.p25).toLocaleString('es-ES')}€` : '—'}</td>
                                <td className="py-1.5 px-2 text-[var(--status-emerald)]">{Math.round(row.p50).toLocaleString('es-ES')}€</td>
                                <td className="py-1.5 pl-2 text-right">{row.p75 > 0 ? `${Math.round(row.p75).toLocaleString('es-ES')}€` : '—'}</td>
                              </tr>
                            ))
                          ) : (
                            <tr>
                              <td colSpan={4} className="py-2 text-center text-[var(--text-muted)]">
                                Cargando muestra real verificada desde la base de datos...
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                      <p className="text-[11px] text-[var(--text-muted)] mt-1.5 mb-0">
                        Muestra real verificada (EUR bruto anual) calculada en tiempo real desde Portal Trabajo IT.
                      </p>
                    </div>
                  )}
                </div>
                {verifyError && (
                  <div role="alert" className="p-3 bg-[var(--status-danger-tint)] border border-[var(--border-subtle)] text-[var(--status-danger)] rounded-[var(--r-md)] text-[13px] text-center mb-2">
                    {verifyError}
                  </div>
                )}
                <input
                  type="email"
                  required
                  placeholder="tu@email.com"
                  value={paidEmail}
                  onChange={(e) => setPaidEmail(e.target.value)}
                  className="w-full min-h-[48px] px-4 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)] transition-colors text-[16px]"
                />

                {reportType === 'enterprise' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      required
                      minLength={5}
                      placeholder="NIF / CIF (ej. B12345678)"
                      value={companyNif}
                      onChange={(e) => setCompanyNif(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-[14px]"
                    />
                    <input
                      type="text"
                      required
                      minLength={5}
                      placeholder="Domicilio fiscal completo"
                      value={companyFiscalAddress}
                      onChange={(e) => setCompanyFiscalAddress(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-[14px]"
                    />
                  </div>
                )}

                <label className="flex items-start gap-2.5 text-left text-[13px] text-[var(--text-secondary)] cursor-pointer">
                  <input
                    type="checkbox"
                    required
                    checked={paidPrivacyAccepted}
                    onChange={(e) => setPaidPrivacyAccepted(e.target.checked)}
                    className="mt-1 h-4 w-4 rounded accent-[var(--accent-primary)] shrink-0"
                  />
                  <span>
                    He leído y acepto la <Link href="/privacy" target="_blank" className="text-[var(--accent-primary)] underline">Política de Privacidad</Link> (Art. 13 RGPD).
                  </span>
                </label>

                <div className="p-3 bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded-[var(--r-md)] text-[12px] text-[var(--text-muted)] text-left leading-snug">
                  <strong>Responsable:</strong> Portal Trabajo IT · <strong>Finalidad:</strong> Entrega del informe y facturación (Art. 6.1.b RGPD). <strong>Derechos:</strong> contacto@portalempleoit.com.
                </div>

                {/* Cláusula y renuncia al desistimiento conforme al Art. 103.m TRLGDCU */}
                <div className="flex items-start gap-2.5 text-left bg-[var(--bg-canvas)] p-3.5 rounded-[var(--r-md)] border border-[var(--border-subtle)]">
                  <input
                    type="checkbox"
                    id="waiver-report"
                    required
                    checked={waiverAccepted}
                    onChange={(e) => setWaiverAccepted(e.target.checked)}
                    className="mt-1 h-4 w-4 rounded border-[var(--border-subtle)] bg-[var(--bg-surface)] accent-[var(--accent-primary)] cursor-pointer shrink-0"
                  />
                  <label htmlFor="waiver-report" className="text-[13px] text-[var(--text-secondary)] leading-snug cursor-pointer">
                    Solicito la entrega y descarga inmediata del informe digital en PDF y <strong className="text-[var(--text-primary)] font-medium">renuncio expresamente a mi derecho de desistimiento de 14 días</strong> al iniciar la descarga (Art. 103.m TRLGDCU). Acepto las <Link href="/aviso-legal" target="_blank" className="text-[var(--accent-primary)] underline">Condiciones de Contratación</Link> y la <Link href="/privacy" target="_blank" className="text-[var(--accent-primary)] underline">Política de Privacidad</Link>. {reportType === 'enterprise' ? 'Precio sujeto a +21% IVA aplicable en Stripe.' : 'Precio final con IVA incluido.'}
                  </label>
                </div>

                <TurnstileWidget onTokenChange={setPaidTurnstileToken} resetKey={paidTurnstileResetKey} className="flex justify-center" />

                <button
                  type="submit"
                  disabled={paidLoading}
                  className="btn-primary w-full min-h-[48px] font-medium text-[14px] disabled:opacity-60 cursor-pointer flex items-center justify-center gap-2"
                >
                  {paidLoading ? 'Redirigiendo a Stripe...' : `Pagar con Stripe (${reportType === 'full' ? '9,99€ IVA incl.' : '49€ + IVA'}) →`}
                </button>
              </form>
            )}
            {paidError && <p className="text-[var(--status-danger)] text-[13px] text-center mt-3 font-medium">{paidError}</p>}
          </div>
        </div>

      </section>

      {/* Recursos de Navegación y Herramientas SEO */}
      <section className="wrap py-8">
        <div className="ledger-card p-6 md:p-8 space-y-4 bg-[var(--bg-surface)]">
          <h3 className="font-mono text-[13px] font-medium text-[var(--accent-primary)] uppercase tracking-wider">
            Explora el Mercado IT en Tiempo Real
          </h3>
          <p className="text-[14px] text-[var(--text-secondary)]">
            Complementa este informe de mercado utilizando nuestras herramientas interactivas de análisis salarial y empleo:
          </p>
          <div className="flex flex-wrap gap-3 text-[13px] font-medium pt-2">
            <Link href="/salarios" className="btn-secondary min-h-[44px] inline-flex items-center px-4">
              Calculadora Salarial General →
            </Link>
            <Link href="/recursos/guia-salarios-it" className="btn-secondary min-h-[44px] inline-flex items-center px-4">
              Guía Completa de Salarios IT →
            </Link>
            <Link href="/empresas-remotas" className="btn-secondary min-h-[44px] inline-flex items-center px-4">
              Ranking de Empresas en Remoto →
            </Link>
            <Link href="/comparar/madrid-vs-barcelona" className="btn-secondary min-h-[44px] inline-flex items-center px-4">
              Comparativa Madrid vs Barcelona →
            </Link>
            <Link href="/glosario" className="btn-secondary min-h-[44px] inline-flex items-center px-4">
              Glosario de Términos IT →
            </Link>
          </div>
        </div>
      </section>
    </main>
  );
}

export default function InformeMercadoPage() {
  return (
    <Suspense fallback={
      <main className="min-h-screen bg-[var(--bg-canvas)] flex items-center justify-center text-[var(--text-muted)]">
        <div className="w-8 h-8 border-4 border-[var(--accent-primary)] border-t-transparent rounded-full animate-spin" />
      </main>
    }>
      <InformeMercadoContent />
    </Suspense>
  );
}
