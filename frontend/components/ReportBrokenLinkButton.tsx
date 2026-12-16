'use client';

import { useState } from 'react';

interface ReportBrokenLinkButtonProps {
  jobId: number | string;
  lang?: string;
  className?: string;
}

export default function ReportBrokenLinkButton({ jobId, lang = 'es', className = '' }: ReportBrokenLinkButtonProps) {
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const isEnglish = lang === 'en';

  const handleReport = async () => {
    if (status === 'sending' || status === 'sent') return;
    setStatus('sending');
    try {
      const res = await fetch('/api/jobs/report-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jobId }),
      });
      if (res.ok) {
        setStatus('sent');
      } else {
        setStatus('error');
      }
    } catch {
      setStatus('error');
    }
  };

  if (status === 'sent') {
    return (
      <span className={`font-mono text-[13px] text-[var(--status-emerald)] ${className}`}>
        {isEnglish ? 'Broken link reported. Thanks!' : 'Aviso enviado. ¡Gracias por reportarlo!'}
      </span>
    );
  }

  return (
    <button
      type="button"
      onClick={handleReport}
      disabled={status === 'sending'}
      className={`text-[13px] font-medium text-[var(--text-muted)] hover:text-[var(--accent-primary)] underline underline-offset-2 cursor-pointer transition-colors disabled:opacity-60 ${className}`}
    >
      {status === 'sending'
        ? (isEnglish ? 'Reporting...' : 'Enviando aviso...')
        : status === 'error'
          ? (isEnglish ? 'Could not report — retry' : 'Error al avisar · Reintentar')
          : (isEnglish ? 'Broken link? Report' : '¿Enlace roto? Avisar')}
    </button>
  );
}
