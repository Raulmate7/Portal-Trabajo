'use client';

import { useState } from 'react';

interface ReferralShareActionsProps {
  url: string;
  title?: string;
  text?: string;
  isEnglish?: boolean;
}

export default function ReferralShareActions({
  url,
  title = 'Portal Trabajo IT',
  text = 'Ofertas de empleo tecnológico en España con salarios transparentes',
  isEnglish = false,
}: ReferralShareActionsProps) {
  const [copied, setCopied] = useState(false);
  const [canNativeShare] = useState(() => typeof navigator !== 'undefined' && typeof navigator.share === 'function');

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {}
  };

  const handleNativeShare = async () => {
    if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') return;
    try {
      await navigator.share({ title, text, url });
    } catch {}
  };

  const encodedUrl = encodeURIComponent(url);
  const encodedText = encodeURIComponent(`${text}: ${url}`);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={handleCopy}
        className="btn-secondary min-h-[44px] px-3.5 text-[13px] font-medium cursor-pointer"
      >
        {copied ? (isEnglish ? 'Copied!' : '¡Enlace copiado!') : (isEnglish ? 'Copy link' : 'Copiar enlace')}
      </button>

      {canNativeShare && (
        <button
          type="button"
          onClick={handleNativeShare}
          className="btn-primary min-h-[44px] px-3.5 text-[13px] font-medium cursor-pointer"
        >
          {isEnglish ? 'Share...' : 'Compartir...'}
        </button>
      )}

      <a
        href={`https://wa.me/?text=${encodedText}`}
        target="_blank"
        rel="noopener noreferrer"
        className="btn-secondary min-h-[44px] px-3 text-[13px] inline-flex items-center"
      >
        WhatsApp
      </a>

      <a
        href={`https://t.me/share/url?url=${encodedUrl}&text=${encodeURIComponent(text)}`}
        target="_blank"
        rel="noopener noreferrer"
        className="btn-secondary min-h-[44px] px-3 text-[13px] inline-flex items-center"
      >
        Telegram
      </a>

      <a
        href={`https://www.linkedin.com/sharing/share-offsite/?url=${encodedUrl}`}
        target="_blank"
        rel="noopener noreferrer"
        className="btn-secondary min-h-[44px] px-3 text-[13px] inline-flex items-center"
      >
        LinkedIn
      </a>
    </div>
  );
}
