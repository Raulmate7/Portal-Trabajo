'use client';

import { useState } from 'react';
import Link from 'next/link';
import AccessibleModal from './AccessibleModal';

export default function ShareButton({ title, company }: { title: string; company: string }) {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const [sharedInline, setSharedInline] = useState(false);
  const [showPopup, setShowPopup] = useState(false);

  const handleShare = async () => {
    setCopyError(false);
    if (navigator.share) {
      try {
        await navigator.share({
          title: `Oferta: ${title}`,
          text: `Mira esta oferta de trabajo en ${company}`,
          url: window.location.href,
        });
        setSharedInline(true);
      } catch {}
    } else {
      try {
        await navigator.clipboard.writeText(window.location.href);
        setCopied(true);
        setShowPopup(true);
        setTimeout(() => setCopied(false), 4000);
      } catch {
        setCopyError(true);
      }
    }
  };

  return (
    <div className="relative inline-block text-right">
      <span className="sr-only" role="status" aria-live="polite">
        {copied ? 'Enlace de la oferta copiado al portapapeles' : ''}
      </span>
      <button
        type="button"
        onClick={handleShare}
        aria-expanded={showPopup}
        className={`ui-btn-press min-h-[44px] flex items-center gap-2 px-4 py-2 rounded-[var(--r-md)] font-medium transition-colors duration-150 cursor-pointer text-[14px] border ${
          copied
            ? 'bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] border-[var(--status-emerald)]/30'
            : 'bg-[var(--bg-surface)] text-[var(--text-primary)] border-[var(--border-control)] hover:bg-[var(--bg-subtle)]'
        }`}
      >
        {copied ? (
          <>
            <svg className="w-[18px] h-[18px] text-[var(--status-emerald)]" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7" />
            </svg>
            <span>Enlace copiado</span>
          </>
        ) : (
          <>
            <svg className="w-[18px] h-[18px] text-[var(--text-muted)]" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.75" d="M8.684 10.742l4.885 2.502M9.62 17.518l4.885-2.502m-7.228-2.33a3 3 0 110-6 3 3 0 010 6zm8.8 5.48a3 3 0 110-6 3 3 0 010 6z" />
            </svg>
            <span>Compartir</span>
          </>
        )}
      </button>

      {copyError && (
        <p role="alert" className="mt-1.5 text-[13px] text-[var(--status-danger)] font-medium text-left">
          No se pudo copiar el enlace automáticamente.
        </p>
      )}

      {sharedInline && !showPopup && (
        <p className="mt-1.5 text-[13px] text-[var(--text-secondary)] text-left">
          Gracias por compartir.{' '}
          <Link href="/recursos/plantillas-cv" className="text-[var(--accent-primary)] hover:underline font-medium">
            Abrir Plantilla CV →
          </Link>
        </p>
      )}

      <AccessibleModal
        isOpen={showPopup}
        onClose={() => setShowPopup(false)}
        labelledBy="share-unlock-title"
        overlayClassName="fixed inset-0 flex items-center justify-center z-[100] bg-[#0b0c0e]/70 p-4 modal-backdrop-enter"
      >
        <div className="relative w-full max-w-md bg-[var(--bg-surface)] border border-[var(--border-control)] rounded-[var(--r-lg)] p-6 shadow-[var(--shadow-overlay)] text-left modal-panel-enter">
          <button
            type="button"
            onClick={() => setShowPopup(false)}
            className="absolute top-2 right-2 text-[var(--text-muted)] hover:text-[var(--text-primary)] w-11 h-11 flex items-center justify-center rounded-[var(--r-md)] hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
            title="Cerrar"
            aria-label="Cerrar"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>

          <div className="inline-flex items-center font-mono text-[13px] font-medium text-[var(--accent-primary)] bg-[var(--accent-tint)] px-2.5 py-1 rounded-[var(--r-sm)] border border-[var(--border-accent)] mb-3">
            Recurso desbloqueado
          </div>

          <h2 id="share-unlock-title" className="text-[18px] font-medium text-[var(--text-primary)] mb-1">
            Gracias por compartir
          </h2>

          <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed mb-4">
            Accede a nuestra <strong className="font-medium text-[var(--text-primary)]">Plantilla de CV Técnico</strong> (ATS-friendly) optimizada para perfiles de ingeniería.
          </p>

          <div className="bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded-[var(--r-md)] p-3.5 mb-4 flex items-center gap-3">
            <div className="bg-[var(--accent-primary)] text-[var(--p-action-ink)] p-2 rounded-[var(--r-sm)] shrink-0">
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.75" d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
              </svg>
            </div>
            <div className="min-w-0">
              <p className="text-[14px] font-medium text-[var(--text-primary)] truncate m-0">Plantilla CV IT</p>
              <p className="text-[13px] font-mono text-[var(--text-muted)] m-0">Formato ATS · Editable</p>
            </div>
          </div>

          <Link
            href="/recursos/plantillas-cv"
            onClick={() => setShowPopup(false)}
            className="btn-primary w-full flex items-center justify-center gap-2"
          >
            <span>Abrir Plantilla CV Técnico →</span>
          </Link>
        </div>
      </AccessibleModal>
    </div>
  );
}
