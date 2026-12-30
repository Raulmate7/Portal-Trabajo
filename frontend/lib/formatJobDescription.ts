import { TECH_TAXONOMY } from './techTaxonomy';
import { stripSourcePrefix } from './seoThresholds';

interface AutoLinkKeyword {
  name: string;
  slug: string;
  caseSensitive?: boolean;
}

const AUTO_LINK_KEYWORDS: AutoLinkKeyword[] = (() => {
  const base: AutoLinkKeyword[] = [
    { name: 'Node.js', slug: 'node' },
    { name: 'Nodejs', slug: 'node' },
    { name: 'Next.js', slug: 'nextjs' },
    { name: 'Nextjs', slug: 'nextjs' },
    { name: 'Spring Boot', slug: 'java' },
    { name: 'Google Cloud', slug: 'gcp' },
    { name: 'Ciberseguridad', slug: 'cybersecurity' },
    { name: 'Cybersecurity', slug: 'cybersecurity' },
    { name: 'PostgreSQL', slug: 'sql' },
    { name: 'MySQL', slug: 'sql' },
    { name: 'DevOps', slug: 'cloud' },
    { name: 'C++', slug: 'cpp' },
    { name: 'C#', slug: 'csharp' },
    { name: '.NET', slug: 'csharp' },
    { name: 'Golang', slug: 'go' },
    { name: 'Go', slug: 'go', caseSensitive: true },
    { name: 'Kafka', slug: 'data' },
  ];
  const seen = new Set(base.map((b) => b.name.toLowerCase()));
  for (const entry of TECH_TAXONOMY) {
    if (seen.has(entry.displayName.toLowerCase())) continue;
    if (entry.displayName.includes('/')) continue;
    seen.add(entry.displayName.toLowerCase());
    base.push({
      name: entry.displayName,
      slug: entry.jobsSlug,
      caseSensitive: entry.canonicalSlug === 'go',
    });
  }
  return base.sort((a, b) => b.name.length - a.name.length);
})();

const SECTION_HEADING_RE = /^(?:requisitos|ofrecemos|beneficios|responsabilidades|funciones|sobre la empresa|perfil buscado|lo que ofrecemos|qué ofrecemos|valoramos|se valora|requirements|responsibilities|benefits|what we offer|nice to have|about us|about the role|qualifications|tech stack|stack tecnológico)\s*:?$/i;

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/**
 * R3-M01-025: Escapa HTML primero (cero-XSS), enlaza stacks desde techTaxonomy.ts
 * (case-sensitive para 'Go', evitando Java en JavaScript) y estructura encabezados, <ul> y <ol>.
 */
export function autoLinkDescription(desc: string | null | undefined, _isEnglish: boolean): string {
  const cleanedDesc = stripSourcePrefix(desc);
  if (!cleanedDesc) return '';

  let escaped = escapeHtml(cleanedDesc);
  const queryParam = '';
  const placed: Array<{ placeholder: string; html: string }> = [];

  for (let i = 0; i < AUTO_LINK_KEYWORDS.length; i++) {
    const kw = AUTO_LINK_KEYWORDS[i];
    const flags = kw.caseSensitive ? '' : 'i';
    const rawName = escapeHtml(kw.name);
    const lookaheadExtra = kw.name.toLowerCase() === 'java' ? '(?!script)' : '';
    const pattern = `(?<![\\w\\-/])${escapeRegex(rawName)}${lookaheadExtra}(?![\\w\\-/])`;
    const regex = new RegExp(pattern, flags);
    const match = escaped.match(regex);
    if (!match) continue;
    // Evitar reemplazar dentro de un placeholder previo
    if (match.index !== undefined && escaped.slice(Math.max(0, match.index - 12), match.index).includes('___LINK_')) {
      continue;
    }
    const placeholder = `___LINK_TOK_${i}___`;
    const href = `/trabajos/${kw.slug}${queryParam}`;
    placed.push({
      placeholder,
      html: `<a href="${href}" class="text-[var(--accent-primary)] font-medium border-b border-[var(--border-accent)] hover:border-[var(--accent-primary)] transition-colors">${match[0]}</a>`,
    });
    escaped = escaped.replace(regex, placeholder);
  }

  for (const item of placed) {
    escaped = escaped.replace(item.placeholder, item.html);
  }

  const lines = escaped.split(/\r?\n/);
  const blocks: string[] = [];
  let listType: 'ul' | 'ol' | null = null;
  let listItems: string[] = [];

  const flushList = () => {
    if (listItems.length > 0 && listType) {
      const cls = listType === 'ol'
        ? 'list-decimal pl-5 space-y-1.5 my-3'
        : 'list-disc pl-5 space-y-1.5 my-3';
      blocks.push(`<${listType} class="${cls}">${listItems.join('')}</${listType}>`);
      listItems = [];
      listType = null;
    }
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      flushList();
      continue;
    }
    const bulletMatch = trimmed.match(/^(?:-|•|\*)\s+(.+)$/);
    const numMatch = trimmed.match(/^\d+[.)]\s+(.+)$/);
    const isShortHeading = trimmed.length <= 60 && !trimmed.includes('___') && (
      SECTION_HEADING_RE.test(trimmed) ||
      (/^[A-ZÁÉÍÓÚÑ][^.:;]{2,42}:$/.test(trimmed) && !/^https?:/i.test(trimmed))
    );

    if (bulletMatch) {
      if (listType !== 'ul') flushList();
      listType = 'ul';
      listItems.push(`<li>${bulletMatch[1]}</li>`);
    } else if (numMatch) {
      if (listType !== 'ol') flushList();
      listType = 'ol';
      listItems.push(`<li>${numMatch[1]}</li>`);
    } else if (isShortHeading) {
      flushList();
      blocks.push(`<h4 class="text-[15px] font-medium text-[var(--text-primary)] mt-4 mb-2">${trimmed}</h4>`);
    } else {
      flushList();
      blocks.push(`<p class="mb-3 last:mb-0">${trimmed}</p>`);
    }
  }
  flushList();

  return blocks.join('\n');
}
