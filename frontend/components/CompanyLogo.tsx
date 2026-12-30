'use client';

import React, { useState } from 'react';
import Image from 'next/image';

const COMMON_DOMAINS: Record<string, string> = {
  idealista: 'idealista.com',
  indra: 'indracompany.com',
  glovo: 'glovoapp.com',
  cabify: 'cabify.com',
  mercadona: 'mercadona.es',
  adevinta: 'adevinta.com',
  wallapop: 'wallapop.com',
  fever: 'feverup.com',
  softonic: 'softonic.com',
  edreams: 'edreamsodigeo.com',
  ontruck: 'ontruck.com',
  bnext: 'bnext.es',
  singular: 'sngular.com',
  sngular: 'sngular.com',
  babel: 'babelgroup.com',
  gft: 'gft.com',
  capgemini: 'capgemini.com',
  accenture: 'accenture.com',
  deloitte: 'deloitte.com',
  ntt: 'nttdata.com',
  everis: 'nttdata.com',
  telefonica: 'telefonica.com',
  telefónica: 'telefonica.com',
  orange: 'orange.es',
  vodafone: 'vodafone.es',
  google: 'google.com',
  microsoft: 'microsoft.com',
  amazon: 'amazon.com',
  meta: 'meta.com',
  netflix: 'netflix.com',
  apple: 'apple.com',
  stripe: 'stripe.com',
  shopify: 'shopify.com',
  spotify: 'spotify.com',
  github: 'github.com',
  gitlab: 'gitlab.com',
  bbva: 'bbva.com',
  santander: 'santander.com',
  caixabank: 'caixabank.com',
  sabadell: 'bancsabadell.com',
  bankinter: 'bankinter.com',
  inditex: 'inditex.com',
  iberia: 'iberia.com',
  amadeus: 'amadeus.com',
  redhat: 'redhat.com',
  'red hat': 'redhat.com',
  datadog: 'datadoghq.com',
  celonis: 'celonis.com',
  travelperk: 'travelperk.com',
  typeform: 'typeform.com',
  factorial: 'factorialhr.com',
  playtomic: 'playtomic.io',
  holded: 'holded.com',
  clarity: 'clarity.ai',
  jobandtalent: 'jobandtalent.com',
  flywire: 'flywire.com',
  pccomponentes: 'pccomponentes.com',
  elcorteingles: 'elcorteingles.es',
  repsol: 'repsol.com',
  iberdrola: 'iberdrola.com',
  endesa: 'endesa.com',
  naturgy: 'naturgy.com',
  mapfre: 'mapfre.com',
  minsait: 'minsait.com',
  sopra: 'soprasteria.com',
  sopra_steria: 'soprasteria.com',
  cgi: 'cgi.com',
  dxc: 'dxc.com',
  kyndryl: 'kyndryl.com',
  atlassian: 'atlassian.com',
  cloudflare: 'cloudflare.com',
  mongodb: 'mongodb.com',
  snowflake: 'snowflake.com',
  sap: 'sap.com',
  oracle: 'oracle.com',
  ibm: 'ibm.com',
};

interface CompanyLogoProps {
  company: string;
  size?: number; // Tailwind class size (e.g. 10, 12, 16)
  domain?: string | null;
  logoUrl?: string | null;
  priority?: boolean;
}

const SIZE_MAP: Record<number, { tailwind: string; px: number }> = {
  10: { tailwind: 'w-10 h-10', px: 40 },
  12: { tailwind: 'w-12 h-12', px: 48 },
  16: { tailwind: 'w-16 h-16', px: 64 },
};

function getCompanyInitials(name: string): string {
  const cleaned = name
    .replace(/\b(S\.?L\.?U?\.?|S\.?A\.?|Inc\.?|Ltd\.?|GmbH|LLC|Corp\.?)\b/gi, '')
    .trim();
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'IT';
  const firstWord = words[0];
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    const segmenter = new Intl.Segmenter('es', { granularity: 'grapheme' });
    const firstGrapheme = (word: string) => Array.from(segmenter.segment(word))[0]?.segment || '';
    if (words.length === 1) {
      return Array.from(segmenter.segment(firstWord)).slice(0, 2).map((s) => s.segment).join('').toUpperCase();
    }
    return `${firstGrapheme(words[0])}${firstGrapheme(words[1])}`.toUpperCase();
  }
  if (words.length === 1) return firstWord.slice(0, 2).toUpperCase();
  return `${firstWord.charAt(0)}${words[1].charAt(0)}`.toUpperCase();
}

export default function CompanyLogo({
  company,
  size = 12,
  domain,
  logoUrl: explicitLogoUrl,
  priority = false,
}: CompanyLogoProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const cleanCompany = company ? company.trim() : 'Empresa';
  const initials = getCompanyInitials(cleanCompany);

  // Intentar inferir el dominio (SEC-041: servido vía proxy propio cacheado sin exponer IP/Referer del usuario a terceros)
  let logoUrl: string | null = null;
  const DOMAIN_PATTERN = /^(?!-)[a-z0-9-]{1,63}(?<!-)(\.(?!-)[a-z0-9-]{1,63}(?<!-))*\.[a-z]{2,24}$/;
  const cleanDomainProp = typeof domain === 'string' ? domain.trim().toLowerCase() : '';
  const nameLower = cleanCompany.toLowerCase();

  if (typeof explicitLogoUrl === 'string' && explicitLogoUrl.startsWith('/api/company-logo')) {
    logoUrl = explicitLogoUrl;
  } else if (typeof explicitLogoUrl === 'string' && /^https?:\/\//i.test(explicitLogoUrl)) {
    try {
      const host = new URL(explicitLogoUrl).hostname.toLowerCase().replace(/^www\./, '');
      if (host && DOMAIN_PATTERN.test(host)) {
        logoUrl = `/api/company-logo?domain=${encodeURIComponent(host)}`;
      }
    } catch {}
  }
  if (!logoUrl && cleanDomainProp && DOMAIN_PATTERN.test(cleanDomainProp)) {
    logoUrl = `/api/company-logo?domain=${encodeURIComponent(cleanDomainProp)}`;
  } else if (!logoUrl && nameLower.includes('.') && !nameLower.includes(' ') && DOMAIN_PATTERN.test(nameLower)) {
    logoUrl = `/api/company-logo?domain=${encodeURIComponent(nameLower)}`;
  } else {
    // CAT-016: Coincidencia por límite de palabra completo para evitar falsos positivos ('orange' en 'Orange County')
    const matchedKey = Object.keys(COMMON_DOMAINS).find((key) => {
      const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(`(^|\\b|[^\\p{L}\\p{N}])${escaped}(?=\\b|[^\\p{L}\\p{N}]|$)`, 'iu').test(nameLower);
    });
    if (matchedKey) {
      logoUrl = `/api/company-logo?domain=${encodeURIComponent(COMMON_DOMAINS[matchedKey])}`;
    }
    // No realizar conjeturas ciegas de dominio .com para evitar colisión de marcas registradas ajenas
  }

  // Clases de tamaño estáticas y dimensiones fijas inline para evitar CLS
  const sizeConfig = SIZE_MAP[size] || { tailwind: 'w-12 h-12', px: 48 };
  const sizeClass = sizeConfig.tailwind;
  const containerStyle = { width: `${sizeConfig.px}px`, height: `${sizeConfig.px}px` };
  const textClass = size >= 16 ? 'text-lg' : size >= 12 ? 'text-sm' : 'text-[13px]';

  if (logoUrl && !imgFailed) {
    return (
      <div 
        style={containerStyle}
        title={`Signo distintivo referencial de ${cleanCompany} (Art. 37 Ley de Marcas)`}
        className={`relative ${sizeClass} rounded-[var(--r-md)] overflow-hidden border border-[var(--border-subtle)] shrink-0 bg-[var(--bg-surface)] flex items-center justify-center`}
      >
        <Image
          src={logoUrl}
          alt={`Logo referencial de ${cleanCompany} (uso nominativo)`}
          fill
          unoptimized
          priority={priority}
          sizes="(max-width: 768px) 40px, 48px"
          className="object-contain p-1.5"
          onError={() => setImgFailed(true)}
        />
      </div>
    );
  }

  return (
    <div
      style={containerStyle}
      className={`shrink-0 ${sizeClass} rounded-[var(--r-md)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-[var(--text-secondary)] font-mono font-medium tracking-tight flex items-center justify-center ${textClass} select-none uppercase`}
      aria-hidden="true"
    >
      {initials}
    </div>
  );
}
