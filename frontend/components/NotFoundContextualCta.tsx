'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { KNOWN_TECH_SLUGS } from '@/lib/searchIntent';

const STOP_SEGMENTS = new Set(['job', 'jobs', 'trabajos', 'trabajo', 'ofertas', 'en', 'de', 'para', 'con', 'senior', 'junior', 'mid', 'remote', 'remoto', 'spain', 'espana']);
const IGNORED_TECH_PATHS_RE = /^\/?(?:api|admin|_next|wp-[\w-]+|favicon|robots|sitemap|static|assets)\b|\.(?:php|env|xml|json|map|ico|txt|sql|bak|log)$/i;

export function extractContextualQuery(pathname: string | null): { query: string; techSlug: string | null; isEnglish: boolean } | null {
  if (!pathname) return null;
  const isEnglish = pathname === '/en' || pathname.startsWith('/en/');
  const withoutLang = isEnglish ? pathname.slice(3) || '/' : pathname;
  if (IGNORED_TECH_PATHS_RE.test(withoutLang)) return null;
  const cleaned = withoutLang.toLowerCase().replace(/\d{4,}/g, ' ').replace(/[-_/]+/g, ' ').trim();
  if (!cleaned) return null;
  const tokens = cleaned
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !STOP_SEGMENTS.has(t));
  if (tokens.length === 0) return null;

  const techMatch = tokens.find((tok) => Object.prototype.hasOwnProperty.call(KNOWN_TECH_SLUGS, tok));
  const query = techMatch || tokens.slice(0, 2).join(' ');
  const techSlug = techMatch ? KNOWN_TECH_SLUGS[techMatch] : null;
  return { query, techSlug, isEnglish };
}

export default function NotFoundContextualCta() {
  const pathname = usePathname();
  const context = extractContextualQuery(pathname);
  if (!context) return null;

  const baseHref = context.techSlug
    ? `/trabajos/${encodeURIComponent(context.techSlug)}`
    : `/?q=${encodeURIComponent(context.query)}`;
  const href = context.isEnglish
    ? `${baseHref}${baseHref.includes('?') ? '&' : '?'}lang=en`
    : baseHref;

  return (
    <div className="pt-2">
      <Link
        href={href}
        className="btn-primary min-h-[44px] px-5 inline-flex items-center justify-center gap-2 text-[14px] font-medium"
      >
        <span>{context.isEnglish ? `Search ${context.query} jobs` : `Buscar ofertas de ${context.query}`}</span>
        <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 12h14m-6-6l6 6-6 6" />
        </svg>
      </Link>
    </div>
  );
}
