'use client';

import { useEffect, useState } from 'react';
import AdBanner from '@/components/AdBanner';
import Link from 'next/link';
import { sendSafeGAEvent } from '@/lib/analytics';
import { getSafeRedirectUrl } from '@/lib/urlSafety';
import ReportBrokenLinkButton from '@/components/ReportBrokenLinkButton';

interface Props {
  jobId?: number | string;
  url: string;
  company: string;
  title: string;
  lang: string;
  fast?: boolean;
}

export default function RedirectClient({ jobId, url, company, title, lang, fast = false }: Props) {
  const initialSeconds = fast ? 1 : 2;
  const [countdown, setCountdown] = useState(initialSeconds);
  const [redirected, setRedirected] = useState(false);
  const isEnglish = lang === 'en';
  const safeTargetUrl = getSafeRedirectUrl(url);

  const getDestinationHost = (rawUrl: string): string => {
    try {
      const parsed = new URL(rawUrl);
      return parsed.hostname;
    } catch {
      return '';
    }
  };

  const destinationHost = getDestinationHost(url);

  useEffect(() => {
    sendSafeGAEvent({ event: 'redirect_page_view', company, job_title: title, destination: destinationHost });
  }, [company, title, destinationHost]);

  // Temporizador de seguridad de 1-2 segundos (Vector 22: Transparencia y prevención de phishing ciego)
  useEffect(() => {
    if (countdown > 0) {
      const timer = setTimeout(() => {
        setCountdown((prev) => prev - 1);
      }, 1000);
      return () => clearTimeout(timer);
    } else if (countdown === 0 && !redirected) {
      setRedirected(true);
      sendSafeGAEvent({ event: 'redirect_auto', company, job_title: title, destination: destinationHost, transport_type: 'beacon' });
      const t = setTimeout(() => {
        window.location.replace(safeTargetUrl);
      }, 80);
      return () => clearTimeout(t);
    }
  }, [countdown, redirected, safeTargetUrl, company, title, destinationHost]);

  const handleManualRedirect = () => {
    sendSafeGAEvent({ event: 'redirect_manual', company, job_title: title, destination: destinationHost, transport_type: 'beacon' });
    setRedirected(true);
    setTimeout(() => {
      window.location.replace(safeTargetUrl);
    }, 80);
  };

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col items-center justify-center px-4 py-12 pt-[calc(var(--nav)+32px)]">
      {/* Card principal */}
      <div className="w-full max-w-lg ledger-card p-8 md:p-10 text-center">
        {/* Indicador de progreso */}
        <div className="flex justify-center mb-6">
          <div className="relative w-16 h-16">
            <svg
              className="w-16 h-16 -rotate-90"
              viewBox="0 0 64 64"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
            >
              <circle
                cx="32" cy="32" r="26"
                stroke="var(--border-subtle)"
                strokeWidth="5"
              />
              <circle
                cx="32" cy="32" r="26"
                stroke="var(--accent-primary)"
                strokeWidth="5"
                strokeLinecap="round"
                strokeDasharray={`${((initialSeconds - countdown) / initialSeconds) * 163.4} 163.4`}
                className="transition-all duration-1000 ease-linear"
              />
            </svg>
            <span className="absolute inset-0 flex items-center justify-center text-[22px] font-mono tabular-nums font-medium text-[var(--text-primary)]">
              {countdown > 0 ? countdown : '✓'}
            </span>
          </div>
        </div>

        <h1 className="text-[24px] font-medium tracking-[-0.025em] text-[var(--text-primary)] mb-2 leading-snug">
          {isEnglish
            ? `Redirecting you to ${company}...`
            : `Redirigiéndote a la oferta en ${company}...`}
        </h1>

        {destinationHost && (
          <div className="mb-4 inline-flex items-center gap-2 px-3 py-1 rounded-[var(--r-sm)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-[var(--text-secondary)] text-[13px] font-mono">
            <span>Destino:</span>
            <span className="font-medium text-[var(--text-primary)]">{destinationHost}</span>
          </div>
        )}

        <p className="text-[var(--text-secondary)] text-[14px] mb-6 leading-relaxed">
          {redirected ? (
            <a
              href={safeTargetUrl}
              rel="noopener noreferrer nofollow"
              referrerPolicy="no-referrer"
              className="text-[var(--accent-primary)] underline font-medium"
            >
              {isEnglish
                ? `Didn't open automatically? Open ${destinationHost || 'external posting'} →`
                : `¿No se abrió automáticamente? Abrir ${destinationHost || 'oferta externa'} →`}
            </a>
          ) : isEnglish
            ? `You will be automatically redirected in ${countdown > 0 ? countdown : 0} second${countdown !== 1 ? 's' : ''}.`
            : `Serás redirigido automáticamente en ${countdown > 0 ? countdown : 0} segundo${countdown !== 1 ? 's' : ''}.`}
        </p>

        {/* Botón acción directa */}
        <button
          onClick={handleManualRedirect}
          className="btn-primary min-h-[48px] px-8 mb-4 text-[15px]"
        >
          {isEnglish ? `Go to ${destinationHost || 'job'} now →` : `Ir a ${destinationHost || 'la oferta'} ahora →`}
        </button>

        <noscript>
          <div className="mb-4 p-3 rounded-[var(--r-md)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)]">
            <a
              href={safeTargetUrl}
              rel="noopener noreferrer nofollow"
              className="text-[14px] font-medium text-[var(--accent-primary)] underline"
            >
              {isEnglish ? 'JavaScript is disabled: open external job posting →' : 'JavaScript desactivado: abrir oferta original →'}
            </a>
          </div>
        </noscript>

        <p className="text-[var(--text-muted)] text-[13px] m-0">
          {isEnglish
            ? 'You will leave our site and go to the company\'s official external job posting.'
            : 'Accederás al portal de empleo externo oficial de la empresa anunciante.'}
        </p>

        {jobId && (
          <div className="mt-4 pt-3 border-t border-[var(--border-subtle)]">
            <ReportBrokenLinkButton jobId={jobId} lang={lang} />
          </div>
        )}
      </div>

      {/* Anuncio inline centrado — impresión monetizada durante la espera */}
      <div className="w-full max-w-lg mt-8">
        <p className="text-[var(--text-muted)] font-mono text-[13px] text-center mb-2">Patrocinado</p>
        <AdBanner variant="inline" />
      </div>

      {/* Enlace de regreso */}
      <Link
        href="/"
        className="link-arrow mt-8 text-[14px] text-[var(--text-secondary)] min-h-[44px]"
      >
        ← {isEnglish ? 'Back to job listings' : 'Volver al listado de ofertas'}
      </Link>
    </main>
  );
}
