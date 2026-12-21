'use client';

import { useEffect, useRef, useState } from 'react';
import { fetchJson } from '@/lib/fetchJson';

type ReportReason = 'broken_link' | 'closed' | 'other';

interface ReportBrokenLinkButtonProps {
  jobId: number | string;
  lang?: string;
  className?: string;
}

export default function ReportBrokenLinkButton({ jobId, lang = 'es', className = '' }: ReportBrokenLinkButtonProps) {
  const [status, setStatus] = useState<'idle' | 'confirm' | 'sending' | 'sent' | 'error'>('idle');
  const [reason, setReason] = useState<ReportReason>('broken_link');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const isEnglish = lang === 'en';

  useEffect(() => {
    if (status !== 'confirm' && status !== 'error') return;
    const handleOutside = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setStatus('idle');
        setErrorMsg(null);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setStatus('idle');
        setErrorMsg(null);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [status]);

  const handleConfirmReport = async () => {
    if (status === 'sending' || status === 'sent') return;
    setStatus('sending');
    setErrorMsg(null);
    const res = await fetchJson('/api/jobs/report-link', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jobId, reason }),
    });
    if (res.ok) {
      setStatus('sent');
    } else {
      setErrorMsg(res.error || (isEnglish ? 'Could not send report.' : 'No se pudo enviar el aviso.'));
      setStatus('error');
    }
  };

  if (status === 'sent') {
    return (
      <span className={`font-mono text-[13px] text-[var(--status-emerald)] ${className}`}>
        {isEnglish ? 'Thanks, we will review it!' : 'Gracias, lo revisamos'}
      </span>
    );
  }

  return (
    <div ref={popoverRef} className={`relative inline-block ${className}`}>
      <button
        type="button"
        onClick={() => {
          if (status === 'sending') return;
          setErrorMsg(null);
          setStatus((prev) => (prev === 'confirm' ? 'idle' : 'confirm'));
        }}
        aria-expanded={status === 'confirm' || status === 'error'}
        className="text-[13px] font-medium text-[var(--text-muted)] hover:text-[var(--accent-primary)] underline underline-offset-2 cursor-pointer transition-colors disabled:opacity-60"
      >
        {isEnglish ? 'Broken link? Report' : '¿Enlace roto? Avisar'}
      </button>

      {(status === 'confirm' || status === 'sending' || status === 'error') && (
        <div
          role="dialog"
          aria-label={isEnglish ? 'Report job link issue' : 'Avisar problema con la oferta'}
          className="absolute right-0 sm:left-0 sm:right-auto bottom-full mb-2 z-[70] w-64 rounded-[var(--r-md)] border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3.5 shadow-[var(--shadow-overlay)] text-left space-y-2.5"
        >
          <p className="text-[13px] font-medium text-[var(--text-primary)] m-0">
            {isEnglish ? 'What happened?' : '¿Qué ocurre con esta oferta?'}
          </p>
          <fieldset className="space-y-1.5 m-0 p-0 border-0">
            <legend className="sr-only">{isEnglish ? 'Reason' : 'Motivo'}</legend>
            {([
              ['broken_link', isEnglish ? 'Broken link / 404' : 'Enlace caído / 404'],
              ['closed', isEnglish ? 'Job already closed' : 'Oferta ya cerrada'],
              ['other', isEnglish ? 'Other issue' : 'Otro problema'],
            ] as const).map(([value, label]) => (
              <label key={value} className="flex items-center gap-2 text-[13px] text-[var(--text-secondary)] cursor-pointer">
                <input
                  type="radio"
                  name={`report-reason-${String(jobId)}`}
                  value={value}
                  checked={reason === value}
                  onChange={() => setReason(value)}
                  disabled={status === 'sending'}
                  className="accent-[var(--accent-primary)]"
                />
                <span>{label}</span>
              </label>
            ))}
          </fieldset>

          {errorMsg && (
            <p className="text-[12px] text-[var(--status-rose)] m-0" role="alert">
              {errorMsg}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                setStatus('idle');
                setErrorMsg(null);
              }}
              disabled={status === 'sending'}
              className="px-2.5 py-1 text-[12px] rounded-[var(--r-sm)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
            >
              {isEnglish ? 'Cancel' : 'Cancelar'}
            </button>
            <button
              type="button"
              onClick={handleConfirmReport}
              disabled={status === 'sending'}
              className="px-2.5 py-1 text-[12px] font-medium rounded-[var(--r-sm)] bg-[var(--accent-primary)] text-white hover:opacity-90 disabled:opacity-60 cursor-pointer"
            >
              {status === 'sending'
                ? (isEnglish ? 'Sending...' : 'Enviando...')
                : status === 'error'
                  ? (isEnglish ? 'Retry' : 'Reintentar')
                  : (isEnglish ? 'Send report' : 'Enviar aviso')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
