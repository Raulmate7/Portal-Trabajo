'use client';

import { useState, useEffect, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  getRecruiterAffiliateSession,
  logoutRecruiterSession,
  registerRecruiterAffiliate,
  requestAffiliatePayout,
} from '@/app/actions';
import TurnstileWidget from '@/components/TurnstileWidget';

function AfiliadosEmpresaContent() {
  const searchParams = useSearchParams();
  const emailParam = searchParams.get('email') || '';
  const tokenParam = searchParams.get('token') || '';

  const [email, setEmail] = useState(emailParam);
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [result, setResult] = useState<{
    code: string;
    email?: string;
    referrals: Array<{
      referred_company_name: string;
      plan?: string | null;
      commission_cents?: number | null;
      commission_paid: boolean;
      payout_requested_at?: string | null;
      created_at: string;
    }>;
    authenticated?: boolean;
  } | null>(null);
  const [copied, setCopied] = useState(false);
  const [payoutMethod, setPayoutMethod] = useState('');
  const [payoutLoading, setPayoutLoading] = useState(false);
  const [payoutMsg, setPayoutMsg] = useState('');

  useEffect(() => {
    if (emailParam && tokenParam) {
      setLoading(true);
      registerRecruiterAffiliate(emailParam, tokenParam)
        .then((res) => {
          if (res.success && res.code) {
            setResult({
              code: res.code,
              referrals: res.referrals || [],
              authenticated: !!res.authenticated,
            });
          } else if (res.error) {
            setErrorMsg(res.error);
          }
        })
        .catch(() => setErrorMsg('Error al verificar tu sesión de afiliado.'))
        .finally(() => {
          setLoading(false);
          if (typeof window !== 'undefined') {
            const url = new URL(window.location.href);
            url.searchParams.delete('email');
            url.searchParams.delete('token');
            window.history.replaceState({}, '', url.pathname + (url.search ? url.search : ''));
          }
        });
    } else {
      getRecruiterAffiliateSession()
        .then((sess) => {
          if (sess?.authenticated && sess.code) {
            setResult({
              code: sess.code,
              email: sess.email,
              referrals: sess.referrals || [],
              authenticated: true,
            });
          }
        })
        .catch(() => {});
    }
  }, [emailParam, tokenParam]);

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim()) return;

    if (!privacyAccepted) {
      setErrorMsg('Debes aceptar la Política de Privacidad y las condiciones de afiliación.');
      return;
    }

    // R3-M03-024: Validar token Turnstile cuando el widget está configurado
    if (process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY && !turnstileToken) {
      setErrorMsg('Completa la verificación de seguridad anti-bot antes de continuar.');
      return;
    }

    setLoading(true);
    setErrorMsg('');
    setResult(null);

    try {
      const res = await registerRecruiterAffiliate(email.trim(), undefined, turnstileToken);
      if (res.success && res.code) {
        setResult({
          code: res.code,
          referrals: res.referrals || [],
          authenticated: !!res.authenticated,
        });
      } else {
        setErrorMsg(res.error || 'Ocurrió un error al unirse al programa.');
        setTurnstileResetKey((k) => k + 1);
      }
    } catch {
      setErrorMsg('Error de red. Inténtalo de nuevo.');
      setTurnstileResetKey((k) => k + 1);
    } finally {
      setLoading(false);
    }
  }

  function getAffiliateLink() {
    if (!result) return '';
    const baseUrl = typeof window !== 'undefined' ? window.location.origin : 'https://portalempleoit.com';
    return `${baseUrl}/publicar-oferta?ref=${result.code}`;
  }

  async function handleCopy() {
    const link = getAffiliateLink();
    if (!link) return;
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(link);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
        return;
      }
      throw new Error('clipboard unavailable');
    } catch {
      setErrorMsg('No se pudo copiar automáticamente. Selecciona y copia el enlace manualmente.');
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
            Programa de Afiliados B2B
          </span>
          <h1 className="text-3xl md:text-5xl font-medium tracking-tight text-[var(--text-primary)] mb-4 leading-tight max-w-3xl">
            Gana un 20% de comisión recomendando empresas
          </h1>
          <p className="text-[16px] text-[var(--text-secondary)] max-w-2xl leading-relaxed">
            ¿Conoces empresas que busquen desarrolladores? Invítalas a publicar sus ofertas de trabajo destacadas en Portal Trabajo IT. Te pagamos el 20% de cada publicación realizada bajo tu recomendación.
          </p>
        </div>
      </header>

      {/* Cómo funciona */}
      <section className="wrap py-10">
        <h2 className="text-xl font-medium mb-6 text-[var(--text-primary)]">¿Cómo Funciona el Programa?</h2>
        <div className="grid md:grid-cols-3 gap-6 mb-10">
          <div className="ledger-card p-6 space-y-2">
            <span className="font-mono text-[13px] font-medium text-[var(--accent-primary)] block">01</span>
            <h3 className="font-medium text-lg text-[var(--text-primary)]">Consigue tu Enlace</h3>
            <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed">Registra tu correo electrónico abajo para generar al instante tu código promocional y enlace personalizado de afiliado.</p>
          </div>
          <div className="ledger-card p-6 space-y-2">
            <span className="font-mono text-[13px] font-medium text-[var(--accent-primary)] block">02</span>
            <h3 className="font-medium text-lg text-[var(--text-primary)]">Recomienda a Empresas</h3>
            <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed">Comparte tu enlace con departamentos de recursos humanos, founders o reclutadores que estén contratando personal tecnológico.</p>
          </div>
          <div className="ledger-card p-6 space-y-2">
            <span className="font-mono text-[13px] font-medium text-[var(--accent-primary)] block">03</span>
            <h3 className="font-medium text-lg text-[var(--text-primary)]">Recibe tus Comisiones</h3>
            <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed">Cuando una empresa recomendada adquiera un plan destacado (Pro a 19€ o Enterprise a 49€), recibirás tu comisión vía PayPal/Stripe.</p>
          </div>
        </div>

        {/* Registro / Formulario */}
        <div className="max-w-xl mx-auto ledger-card p-6 md:p-8 bg-[var(--bg-surface)]">
          {!result ? (
            <div className="space-y-6">
              <div>
                <h3 className="text-lg font-medium text-[var(--text-primary)]">Únete al Programa</h3>
                <p className="text-[var(--text-secondary)] text-[14px] mt-1">Introduce tu correo para obtener tu panel de afiliado y empezar a recomendar.</p>
              </div>

              <form onSubmit={handleRegister} className="space-y-4">
                <div>
                  <label htmlFor="affiliate-recruiter-email" className="block font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)] mb-1.5 text-left">
                    Correo corporativo o profesional
                  </label>
                  <input
                    id="affiliate-recruiter-email"
                    type="email"
                    required
                    placeholder="tu@email.com"
                    value={email}
                    onChange={e => setEmail(e.target.value)}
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
                    He leído y acepto la{' '}
                    <Link href="/privacy" target="_blank" className="text-[var(--accent-primary)] underline">
                      Política de Privacidad
                    </Link>{' '}
                    y las condiciones del programa de recomendación B2B.*
                  </span>
                </label>

                {/* Primera capa informativa AEPD */}
                <div className="p-3.5 bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded-[var(--r-md)] text-[13px] text-[var(--text-muted)] text-left space-y-1">
                  <p><strong>Responsable:</strong> Portal Trabajo IT.</p>
                  <p><strong>Finalidad:</strong> Registro, generación de enlace de afiliado y liquidación de comisiones.</p>
                  <p><strong>Legitimación:</strong> Ejecución del acuerdo y consentimiento expreso (Art. 6.1.a y b RGPD).</p>
                  <p><strong>Destinatarios:</strong> No se ceden datos a terceros salvo imperativo legal.</p>
                  <p><strong>Derechos:</strong> Acceso, rectificación o supresión en <a href="mailto:contacto@portalempleoit.com" className="text-[var(--accent-primary)] underline">contacto@portalempleoit.com</a> (+ info en <Link href="/privacy" className="text-[var(--accent-primary)] underline">Política de Privacidad</Link>).</p>
                </div>

                <TurnstileWidget onTokenChange={setTurnstileToken} resetKey={turnstileResetKey} className="flex justify-center" />

                <button
                  type="submit"
                  disabled={loading}
                  className="btn-primary w-full min-h-[48px] text-[14px] disabled:opacity-60 cursor-pointer"
                >
                  {loading ? 'Generando código...' : 'Unirme al Programa →'}
                </button>
              </form>

              {errorMsg && <p role="alert" className="text-[var(--status-danger)] text-[13px] text-center font-medium">{errorMsg}</p>}
            </div>
          ) : (
            <div className="space-y-6 text-center">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="text-left">
                  <span className="font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--status-emerald)]">Afiliado B2B Activo</span>
                  <h3 className="text-lg font-medium text-[var(--text-primary)] mt-1">Tu Código: {result.code}</h3>
                </div>
                {result.authenticated && (
                  <button
                    type="button"
                    onClick={async () => {
                      await logoutRecruiterSession().catch(() => {});
                      setResult(null);
                    }}
                    className="btn-secondary px-3.5 py-2 text-[12px] cursor-pointer"
                  >
                    Cerrar sesión
                  </button>
                )}
              </div>

              {result.authenticated && (() => {
                const earnedCents = result.referrals.reduce((s, r) => s + Number(r.commission_cents || 0), 0);
                const paidCents = result.referrals.reduce((s, r) => s + (r.commission_paid ? Number(r.commission_cents || 0) : 0), 0);
                const pendingCents = earnedCents - paidCents;
                const alreadyRequested = result.referrals.some((r) => !r.commission_paid && r.payout_requested_at);
                return (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-left">
                      <div className="p-3.5 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
                        <span className="block font-mono text-[11px] text-[var(--text-muted)] uppercase">Total Ganado</span>
                        <span className="font-mono tabular-nums text-xl font-semibold text-[var(--text-primary)]">{(earnedCents / 100).toFixed(2)} €</span>
                      </div>
                      <div className="p-3.5 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
                        <span className="block font-mono text-[11px] text-[var(--text-muted)] uppercase">Pendiente de cobro</span>
                        <span className="font-mono tabular-nums text-xl font-semibold text-[var(--status-amber)]">{(pendingCents / 100).toFixed(2)} €</span>
                      </div>
                      <div className="p-3.5 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
                        <span className="block font-mono text-[11px] text-[var(--text-muted)] uppercase">Liquidado</span>
                        <span className="font-mono tabular-nums text-xl font-semibold text-[var(--status-emerald)]">{(paidCents / 100).toFixed(2)} €</span>
                      </div>
                    </div>

                    {pendingCents >= 2000 && !alreadyRequested && (
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          setPayoutLoading(true);
                          setPayoutMsg('');
                          const r = await requestAffiliatePayout(payoutMethod);
                          setPayoutMsg(r.message || r.error || '');
                          setPayoutLoading(false);
                          // R3-M03-024: Refrescar estado de comisiones tras solicitar liquidación
                          if (r.success) {
                            const refreshed = await getRecruiterAffiliateSession().catch(() => null);
                            if (refreshed?.authenticated && refreshed.code) {
                              setResult({
                                code: refreshed.code,
                                referrals: refreshed.referrals || [],
                                authenticated: true,
                              });
                            }
                          }
                        }}
                        className="p-4 rounded-[var(--r-md)] bg-[var(--accent-tint)] border border-[var(--border-accent)] flex flex-col sm:flex-row items-stretch sm:items-center gap-2 text-left"
                      >
                        <input
                          type="text"
                          required
                          placeholder="IBAN / PayPal / email facturación para el abono"
                          value={payoutMethod}
                          onChange={(e) => setPayoutMethod(e.target.value)}
                          className="flex-1 min-h-[40px] px-3 rounded-[var(--r-sm)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[13px] text-[var(--text-primary)]"
                        />
                        <button
                          type="submit"
                          disabled={payoutLoading}
                          className="btn-primary min-h-[40px] px-4 text-[12px] whitespace-nowrap cursor-pointer disabled:opacity-50"
                        >
                          {payoutLoading ? 'Enviando...' : 'Solicitar liquidación →'}
                        </button>
                      </form>
                    )}
                    {alreadyRequested && pendingCents >= 2000 && (
                      <p className="text-[12px] font-mono text-[var(--status-emerald)] text-left">
                        ✓ Liquidación en curso para tus comisiones pendientes.
                      </p>
                    )}
                    {payoutMsg && <p role="status" className="text-[12px] text-[var(--text-secondary)] text-left">{payoutMsg}</p>}
                  </div>
                );
              })()}

              <div className="bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded-[var(--r-md)] p-4 space-y-3">
                <span className="block font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--text-muted)]">Enlace personalizado a compartir</span>
                <input
                  type="text"
                  readOnly
                  value={getAffiliateLink()}
                  className="w-full text-center bg-transparent text-[var(--accent-primary)] font-mono text-[13px] focus:outline-none"
                />
                <button
                  onClick={handleCopy}
                  className="btn-primary min-h-[44px] px-5 text-[13px] cursor-pointer"
                >
                  {copied ? 'Copiado ✓' : 'Copiar Enlace'}
                </button>
              </div>

              {/* Estadísticas de referidos */}
              <div className="border-t border-[var(--border-subtle)] pt-6 space-y-4">
                <h4 className="font-mono text-[13px] font-medium text-[var(--text-muted)] uppercase tracking-wider">Historial de Ventas y Comisiones</h4>
                {!result.authenticated ? (
                  <div className="p-4 bg-[var(--accent-tint)] border border-[var(--border-subtle)] rounded-[var(--r-md)] text-[13px] text-[var(--text-secondary)] text-center">
                    Para proteger la confidencialidad comercial, el desglose de comisiones y empresas referidas está disponible en tu{' '}
                    <Link href="/empresa-dashboard" className="underline font-medium text-[var(--accent-primary)]">
                      Panel de Empresa
                    </Link>.
                  </div>
                ) : result.referrals.length === 0 ? (
                  <p className="text-[13px] text-[var(--text-muted)] italic">Aún no has referido a ninguna empresa pagadora. Comparte tu enlace para empezar.</p>
                ) : (
                  <div className="overflow-hidden border border-[var(--border-subtle)] rounded-[var(--r-md)]">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-[var(--bg-canvas)] font-mono text-[13px] font-medium text-[var(--text-muted)] border-b border-[var(--border-subtle)]">
                          <th className="p-3">Empresa Referida</th>
                          <th className="p-3">Fecha</th>
                          <th className="p-3 text-right">Comisión (20%)</th>
                        </tr>
                      </thead>
                      <tbody className="text-[13px] text-[var(--text-primary)]">
                        {result.referrals.map((ref, idx) => (
                          <tr key={idx} className="border-b border-[var(--border-subtle)] last:border-b-0">
                            <td className="p-3 font-medium">
                              {ref.referred_company_name}
                              {ref.plan && <span className="ml-2 font-mono text-[11px] text-[var(--text-muted)]">({ref.plan})</span>}
                            </td>
                            <td className="p-3 font-mono tabular-nums text-[var(--text-muted)]">{new Date(ref.created_at).toLocaleDateString('es-ES')}</td>
                            <td className="p-3 text-right">
                              <span className={`inline-block px-2.5 py-0.5 rounded-[var(--r-sm)] font-mono text-[13px] font-medium ${ref.commission_paid ? 'bg-[var(--status-emerald-tint)] text-[var(--status-emerald)]' : 'bg-[var(--status-amber-tint)] text-[var(--status-amber)]'}`}>
                                {typeof ref.commission_cents === 'number' && ref.commission_cents > 0 ? `${(ref.commission_cents / 100).toFixed(2)}€ · ` : ''}
                                {ref.commission_paid ? 'Pagada ✓' : 'Pendiente'}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}

export default function AfiliadosEmpresaPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[var(--bg-canvas)] flex items-center justify-center">
          <div className="w-8 h-8 border-2 border-[var(--border-subtle)] border-t-[var(--accent-primary)] rounded-full animate-spin" />
        </div>
      }
    >
      <AfiliadosEmpresaContent />
    </Suspense>
  );
}
