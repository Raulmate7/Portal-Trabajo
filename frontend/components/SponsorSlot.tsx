'use client';

import { getMonetizationFlags } from '@/lib/monetizationFlags';
import { trackConversionEvent, trackPortalMetric } from '@/lib/analytics';

export type SponsorSlotPosition =
  | 'listing_mid'
  | 'job_sidebar'
  | 'newsletter_header'
  | 'telegram_footer';

export interface SponsorCreative {
  id: string | number;
  sponsorName: string;
  headline: string;
  description?: string;
  ctaLabel: string;
  targetUrl: string;
  position: SponsorSlotPosition;
}

const MIN_HEIGHT_BY_POSITION: Record<SponsorSlotPosition, string> = {
  listing_mid: 'min-h-[92px]',
  job_sidebar: 'min-h-[160px]',
  newsletter_header: 'min-h-[76px]',
  telegram_footer: 'min-h-[64px]',
};

/**
 * Espacio reservado reutilizable y sin CLS para patrocinios nativos propios.
 * Devuelve null si la flag está desactivada o no hay campaña activa asignada.
 */
export default function SponsorSlot({
  position,
  creative,
}: {
  position: SponsorSlotPosition;
  creative: SponsorCreative | null;
}) {
  const flags = getMonetizationFlags();
  if (!flags.nativeSponsorsEnabled || !creative) {
    return null;
  }

  const handleClick = () => {
    trackPortalMetric({
      eventType: 'cta_click',
      entitySlug: `sponsor_slot:${position}:${creative.id}`.slice(0, 180),
    });
    trackConversionEvent('sponsor_page_view', {
      sponsor_id: String(creative.id),
      position,
    });
  };

  return (
    <aside
      aria-label={`Patrocinado por ${creative.sponsorName}`}
      data-sponsor-position={position}
      className={`relative overflow-hidden ledger-card border-[var(--border-accent)] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${MIN_HEIGHT_BY_POSITION[position]}`}
    >
      <span aria-hidden="true" className="absolute inset-y-0 left-0 w-[3px] bg-[var(--accent-primary)]" />
      <div className="min-w-0 flex-1 space-y-1">
        <span className="font-mono text-[12px] uppercase tracking-wider text-[var(--accent-primary)] font-medium block">
          Patrocinado · {creative.sponsorName}
        </span>
        <p className="text-[15px] font-medium text-[var(--text-primary)] m-0 leading-snug">
          {creative.headline}
        </p>
        {creative.description && (
          <p className="text-[13px] text-[var(--text-secondary)] m-0 line-clamp-2">
            {creative.description}
          </p>
        )}
      </div>
      <a
        href={creative.targetUrl}
        target="_blank"
        rel="sponsored nofollow noopener noreferrer"
        onClick={handleClick}
        className="btn-primary shrink-0 inline-flex items-center justify-center min-h-[44px] px-4 text-[13px]"
      >
        {creative.ctaLabel}
      </a>
    </aside>
  );
}
