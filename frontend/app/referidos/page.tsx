'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { getReferralStats, getReferralLink, generateCandidateLoginLink } from '@/app/actions';
import { getSharedAuthState } from '@/lib/clientAuthState';
import TurnstileWidget from '@/components/TurnstileWidget';
import ReferralShareActions from '@/components/ReferralShareActions';
import { buildAuthHref } from '@/lib/urlSafety';

export default function ReferidosPage() {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [isAuthenticatedSession, setIsAuthenticatedSession] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const [neutralNotice, setNeutralNotice] = useState('');
  const [stats, setStats] = useState<{ count: number; success: boolean; authenticated?: boolean } | null>(null);
  const [referralLink, setReferralLink] = useState('');
  const [copied, setCopied] = useState(false);
  const [activeTab, setActiveTab] = useState<'candidato' | 'reclutador'>('candidato');

  // CAND-031 + M02-041: Cargar estadísticas según tipo candidato vs reclutador/empresa
  useEffect(() => {
    let active = true;
    getSharedAuthState().then(async (authState) => {
      if (!active || !authState.authenticated || !authState.user?.email) return;
      setIsAuthenticatedSession(true);
      const userEmail = authState.user.email;
      setEmail(userEmail);
      setLoading(true);
      try {
        const [link, res] = await Promise.all([
          getReferralLink(userEmail),
          getReferralStats(userEmail, undefined, activeTab),
        ]);
        if (!active) return;
        if (link) {
          setReferralLink(activeTab === 'reclutador' ? `${link}?type=b2b` : link);
        }
        setStats(res);
      } catch {
      } finally {
        if (active) setLoading(false);
      }
    });
    return () => {
      active = false;
    };
  }, [activeTab]);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!email.trim()) return;

    setLoading(true);
    setStats(null);
    setNeutralNotice('');
    setCopied(false);

    try {
      if (isAuthenticatedSession) {
        const [link, res] = await Promise.all([
          getReferralLink(email.trim()),
          getReferralStats(email.trim(), undefined, activeTab),
        ]);
        if (link) {
          setReferralLink(activeTab === 'reclutador' ? `${link}?type=b2b` : link);
        }
        setStats(res);
      } else {
        await generateCandidateLoginLink(email.trim(), turnstileToken);
        setTurnstileResetKey((k) => k + 1);
        setNeutralNotice(
          'Para generar tu enlace personalizado y ver tus referidos por seguridad, inicia sesión o revisa tu bandeja de entrada si hemos enviado un enlace mágico a tu correo.'
        );
      }
    } catch (err) {
      console.error(err);
      setNeutralNotice(
        'Para generar tu enlace personalizado y ver tus referidos por seguridad, inicia sesión en tu Área Personal.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = () => {
    if (!referralLink) return;
    navigator.clipboard.writeText(referralLink);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] pb-16">
      <header className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] pt-10 pb-8">
        <div className="wrap">
          <Link href="/" className="inline-flex items-center gap-2 text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors mb-4 text-[14px] min-h-[44px]">
            ← Volver al buscador
          </Link>
          <h1 className="text-3xl md:text-4xl font-medium mb-3 tracking-tight text-[var(--text-primary)]">
            Programa de Referidos IT
          </h1>
          <p className="text-[var(--text-secondary)] text-[15px] max-w-2xl">
            {activeTab === 'candidato'
              ? "Comparte tu enlace con otros programadores. Si 3 amigos se suscriben, conseguiréis acceso prioritario y ventajas premium."
              : "Comparte tu enlace con otros reclutadores o empresas. Si 3 empresas se registran, obtendrás una oferta destacada gratis (valorada en 149€)."}
          </p>
        </div>
      </header>

      <div className="wrap py-10">
        {/* Tabs Selector */}
        <div className="max-w-sm mx-auto mb-8 bg-[var(--bg-surface)] p-1.5 rounded-[var(--r-md)] border border-[var(--border-subtle)] flex gap-1">
          <button
            onClick={() => {
              setActiveTab('candidato');
              setStats(null);
              setReferralLink("");
            }}
            className={`flex-1 min-h-[44px] text-[13px] font-medium rounded-[var(--r-sm)] transition-colors cursor-pointer ${
              activeTab === 'candidato'
                ? 'bg-[var(--accent-primary)] text-white'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-canvas)]'
            }`}
          >
            Para Candidatos
          </button>
          <button
            onClick={() => {
              setActiveTab('reclutador');
              setStats(null);
              setReferralLink("");
            }}
            className={`flex-1 min-h-[44px] text-[13px] font-medium rounded-[var(--r-sm)] transition-colors cursor-pointer ${
              activeTab === 'reclutador'
                ? 'bg-[var(--accent-primary)] text-white'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-canvas)]'
            }`}
          >
            Para Empresas
          </button>
        </div>

        <div className="max-w-xl mx-auto ledger-card p-6 md:p-8 bg-[var(--bg-surface)]">
          <h2 className="text-xl font-medium mb-6 text-[var(--text-primary)]">Consigue tu enlace de referido</h2>
          
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="ref-email" className="block font-mono text-[13px] font-medium text-[var(--text-muted)] uppercase mb-2">
                {activeTab === 'candidato' ? "Tu Email de Suscriptor" : "Tu Email de Reclutador / Empresa"}
              </label>
              <input
                id="ref-email"
                type="email"
                required
                placeholder="tu@email.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full min-h-[48px] px-4 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)] transition-colors text-[16px]"
              />
            </div>
            
            {!isAuthenticatedSession && (
              <TurnstileWidget onTokenChange={setTurnstileToken} resetKey={turnstileResetKey} className="flex justify-center" />
            )}

            <button
              type="submit"
              disabled={loading}
              className="btn-primary w-full min-h-[48px] px-6 text-[14px] disabled:opacity-50 cursor-pointer"
            >
              {loading ? "Consultando..." : isAuthenticatedSession ? "Actualizar Enlace" : "Solicitar Enlace Seguro"}
            </button>

            <p className="text-[13px] text-[var(--text-muted)] text-center leading-normal mt-2">
              Tratamos tu email para calcular y gestionar tu enlace de referidos. Consulta nuestra{' '}
              <Link href="/privacy" className="text-[var(--accent-primary)] underline">
                Política de Privacidad
              </Link>.
            </p>
          </form>

          {neutralNotice && (
            <div className="mt-6 p-4 bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded-[var(--r-md)] text-left text-[13px] text-[var(--text-secondary)] space-y-2">
              <p>{neutralNotice}</p>
              <Link href={buildAuthHref('/login', { next: '/referidos' })} rel="nofollow" className="inline-block text-[var(--accent-primary)] underline font-medium">
                Iniciar sesión y volver a Referidos →
              </Link>
            </div>
          )}

          {stats && (
            <div className="mt-8 pt-8 border-t border-[var(--border-subtle)] space-y-6">
              {stats.success ? (
                <>
                  {stats.authenticated ? (
                    <div className="p-4 border border-[var(--border-subtle)] rounded-[var(--r-md)] flex items-center justify-between bg-[var(--bg-canvas)]">
                      <div className="text-left">
                        <span className="font-mono text-[13px] font-medium uppercase tracking-wider block text-[var(--accent-primary)]">
                          {activeTab === 'candidato' ? "Amigos Invitados" : "Empresas Invitadas"}
                        </span>
                        <span className="text-3xl font-medium font-mono tabular-nums text-[var(--text-primary)] block mt-1">{stats.count}</span>
                      </div>
                      <div className="text-right">
                        <span className="font-mono text-[13px] text-[var(--status-amber)] font-medium uppercase tracking-wider block">Estado de Recompensa</span>
                        <span className="text-[14px] font-medium block mt-1 text-[var(--text-primary)]">
                          {activeTab === 'candidato'
                            ? (stats.count >= 3 ? "PREMIUM ACTIVADO" : `${stats.count}/3 registrados`)
                            : (stats.count >= 3 ? "OFERTA DESTACADA GRATIS" : `${stats.count}/3 registradas`)
                          }
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="p-4 bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded-[var(--r-md)] text-left text-[13px] text-[var(--text-secondary)]">
                      <p>
                        Por seguridad y privacidad, para ver tu enlace y recuento de referidos,{' '}
                        <Link href={buildAuthHref('/login', { next: '/referidos' })} rel="nofollow" className="text-[var(--accent-primary)] underline font-medium">
                          inicia sesión en tu Área Personal
                        </Link>.
                      </p>
                    </div>
                  )}

                  {referralLink && (
                    <div className="space-y-3 text-left">
                      <span className="block font-mono text-[13px] font-medium text-[var(--text-muted)] uppercase">
                        {activeTab === 'reclutador' ? 'Tu Enlace B2B para Empresas' : 'Tu Enlace Personal'}
                      </span>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          readOnly
                          value={referralLink}
                          onClick={(e) => (e.target as HTMLInputElement).select()}
                          className="flex-1 min-h-[44px] px-4 rounded-[var(--r-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--accent-primary)] font-mono text-[13px] select-all outline-none"
                        />
                        <button
                          onClick={handleCopy}
                          type="button"
                          className="btn-secondary min-h-[44px] px-4 text-[13px] shrink-0 cursor-pointer"
                        >
                          {copied ? "Copiado ✓" : "Copiar"}
                        </button>
                      </div>
                      <ReferralShareActions
                        url={referralLink}
                        text={
                          activeTab === 'reclutador'
                            ? 'Publica ofertas IT en Portal Trabajo IT'
                            : 'Ofertas de empleo IT en España con salarios claros'
                        }
                      />
                    </div>
                  )}
                </>
              ) : (
                <div className="p-4 bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded-[var(--r-md)] text-left text-[13px] text-[var(--text-secondary)]">
                  <p>
                    Para generar tu enlace personalizado y ver tus referidos por seguridad,{' '}
                    <Link href={buildAuthHref('/login', { next: '/referidos' })} rel="nofollow" className="text-[var(--accent-primary)] underline font-medium">
                      inicia sesión en tu Área Personal
                    </Link>.
                  </p>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="max-w-xl mx-auto mt-10 grid grid-cols-1 md:grid-cols-3 gap-6 text-[13px] text-[var(--text-secondary)]">
          <div className="ledger-card p-5">
            <h4 className="font-medium text-[var(--text-primary)] mb-1">1. Comparte</h4>
            <p>Envía tu enlace personalizado a compañeros de profesión o a contactos de otras empresas tech.</p>
          </div>
          <div className="ledger-card p-5">
            <h4 className="font-medium text-[var(--text-primary)] mb-1">2. Registro</h4>
            <p>
              {activeTab === 'candidato'
                ? "Tus amigos se suscriben gratis para recibir ofertas IT filtradas por stack."
                : "Las empresas recomendadas se registran para publicar sus vacantes tech en el portal."}
            </p>
          </div>
          <div className="ledger-card p-5">
            <h4 className="font-medium text-[var(--text-primary)] mb-1">3. Gana</h4>
            <p>
              {activeTab === 'candidato'
                ? "Cuando llegues a 3 referidos, activamos el estatus destacado y ventajas premium para todos."
                : "Cuando 3 empresas se registren, recibirás un cupón de 149€ para publicar una oferta destacada gratis."}
            </p>
          </div>
        </div>
      </div>
    </main>
  );
}
