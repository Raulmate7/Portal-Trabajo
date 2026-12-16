import React from 'react';

interface Props {
  className?: string;
  size?: 'sm' | 'md';
  isEnglish?: boolean;
  compact?: boolean;
}

export default function VerifiedBadge({
  className = '',
  size = 'sm',
  isEnglish = false,
  compact = false,
}: Props) {
  const sizeClasses = size === 'sm' ? 'text-[12px] px-2 py-0.5' : 'text-[13px] px-2.5 py-1';
  const label = isEnglish ? 'Verified' : 'Verificada';
  const titleText = isEnglish
    ? 'Verified corporate domain and direct employer listings'
    : 'Dominio corporativo verificado y ofertas directas';

  return (
    <span
      className={`inline-flex items-center gap-1 bg-[var(--accent-tint)] text-[var(--accent-primary)] border border-[var(--border-accent)] font-semibold rounded-[var(--r-sm)] ${sizeClasses} ${className}`}
      title={titleText}
    >
      <svg className="w-3.5 h-3.5 shrink-0 fill-current" viewBox="0 0 20 20" aria-hidden="true">
        <path fillRule="evenodd" d="M6.267 3.455a3.066 3.066 0 001.745-.723 3.066 3.066 0 013.976 0 3.066 3.066 0 001.745.723 3.066 3.066 0 012.812 2.812c.051.643.304 1.254.723 1.745a3.066 3.066 0 010 3.976 3.066 3.066 0 00-.723 1.745 3.066 3.066 0 01-2.812 2.812 3.066 3.066 0 00-1.745.723 3.066 3.066 0 01-3.976 0 3.066 3.066 0 00-1.745-.723 3.066 3.066 0 01-2.812-2.812 3.066 3.066 0 00-.723-1.745 3.066 3.066 0 010-3.976 3.066 3.066 0 00.723-1.745 3.066 3.066 0 012.812-2.812zm7.44 5.252a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
      </svg>
      {!compact && <span>{label}</span>}
    </span>
  );
}
