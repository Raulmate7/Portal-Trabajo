"use client"; // Esto es obligatorio para botones interactivos

import { useState } from "react";

export default function ShareButton({ title, company }: { title: string, company: string }) {
  const [copied, setCopied] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const [showPopup, setShowPopup] = useState(false);

  const handleShare = async () => {
    // Si es un móvil, abrimos el menú nativo de compartir
    if (navigator.share) {
      try {
        await navigator.share({
          title: `Oferta: ${title}`,
          text: `Mira esta oferta de trabajo en ${company}`,
          url: window.location.href,
        });
        setUnlocked(true);
        setShowPopup(true);
      } catch (err) {
        // Si el usuario cancela, no pasa nada
      }
    } else {
      // Si es un PC, copiamos al portapapeles
      try {
        await navigator.clipboard.writeText(window.location.href);
        setCopied(true);
        setUnlocked(true);
        setShowPopup(true);
        setTimeout(() => setCopied(false), 2000);
      } catch (err) {
        console.error("Error al copiar", err);
      }
    }
  };

  return (
    <div className="relative inline-block text-right">
      <button
        onClick={handleShare}
        className={`ui-btn-press min-h-[44px] flex items-center gap-2 px-4 py-2 rounded-[var(--r-md)] font-medium transition-colors duration-150 cursor-pointer text-[14px] border ${
          copied
            ? 'bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] border-[var(--status-emerald)]/30'
            : 'bg-[var(--bg-surface)] text-[var(--text-primary)] border-[var(--border-subtle)] hover:bg-[var(--bg-subtle)] hover:border-[var(--border-strong)]'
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

      {unlocked && showPopup && (
        <div className="absolute right-0 mt-2 z-50 w-80 sm:w-96 bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-[var(--r-lg)] p-5 shadow-[var(--shadow-overlay)] text-left">
          <button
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

          <h4 className="text-[16px] font-medium text-[var(--text-primary)] mb-1">
            Gracias por compartir
          </h4>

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
              <p className="text-[13px] font-mono text-[var(--text-muted)] m-0">Google Docs · Editable</p>
            </div>
          </div>

          <a
            href="https://docs.google.com/document/d/1v3H3X3Q5m_88n-s4Y23V8k4Y23V/copy"
            target="_blank"
            rel="noopener noreferrer"
            className="btn-primary w-full text-[14px]"
          >
            <span>Crear copia en Google Docs</span>
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.75" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
            </svg>
          </a>
        </div>
      )}
    </div>
  );
}

