'use client';

import type { ReactNode } from 'react';
import { sendSafeGAEvent, trackPortalMetric } from '@/lib/analytics';

interface TrackedAffiliateLinkProps {
  href: string;
  provider: string;
  trackingId: string;
  rel?: string;
  className?: string;
  children: ReactNode;
}

/**
 * M03-042: Micro-componente cliente reutilizable para atribuir clics comerciales
 * en telemetría propia sin cookies (trackPortalMetric) y GA4 condicionado (sendSafeGAEvent).
 */
export default function TrackedAffiliateLink({
  href,
  provider,
  trackingId,
  rel = 'noopener noreferrer sponsored',
  className = '',
  children,
}: TrackedAffiliateLinkProps) {
  const slug = `affiliate:${provider}:${trackingId}`.slice(0, 180);

  return (
    <a
      href={href}
      target="_blank"
      rel={rel}
      className={className}
      onClick={() => {
        trackPortalMetric({ eventType: 'cta_click', entitySlug: slug });
        sendSafeGAEvent({ event: 'affiliate_click', value: `${provider}_${trackingId}` });
      }}
    >
      {children}
    </a>
  );
}
