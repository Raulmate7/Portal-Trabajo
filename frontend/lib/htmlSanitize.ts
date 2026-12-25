import DOMPurify from 'isomorphic-dompurify';
import { SAFE_MARKDOWN_URI_RE } from './urlSafety';

const UNSAFE_CLASS_TOKENS = new Set([
  'fixed',
  'absolute',
  'sticky',
  'inset-0',
  'inset-x-0',
  'inset-y-0',
  'top-0',
  'left-0',
  'right-0',
  'bottom-0',
  'w-screen',
  'h-screen',
  'sr-only',
  'opacity-0',
  'invisible',
  'pointer-events-none',
]);

const SAFE_CLASS_RE = /^(?:language-[a-z0-9_-]+|text-\[var\(--[a-z0-9-]+\)\]|bg-\[var\(--[a-z0-9-]+\)\]|border-\[var\(--[a-z0-9-]+\)\]|hover:underline|font-(?:medium|mono|normal)|text-(?:left|center|right|sm|xs|base|lg)|px-\d+(?:\.\d+)?|py-\d+(?:\.\d+)?|border|rounded(?:-[a-z0-9-]+)?)$/i;

let hookActive = false;
let hookRegistered = false;

function isExternalHref(href: string): boolean {
  if (!/^https?:\/\//i.test(href)) return false;
  try {
    const parsed = new URL(href);
    const host = parsed.hostname.toLowerCase();
    return host !== 'portalempleoit.com' && host !== 'www.portalempleoit.com';
  } catch {
    return true;
  }
}

function ensureLinkSecurityHook() {
  if (hookRegistered || typeof DOMPurify.addHook !== 'function') return;
  hookRegistered = true;
  DOMPurify.addHook('afterSanitizeAttributes', (node) => {
    if (!hookActive) return;
    if (node.hasAttribute && node.hasAttribute('class')) {
      const rawClass = node.getAttribute('class') || '';
      const kept = rawClass
        .split(/\s+/)
        .map((c) => c.trim())
        .filter((c) => c && !UNSAFE_CLASS_TOKENS.has(c.toLowerCase()) && !/^z-/i.test(c) && SAFE_CLASS_RE.test(c));
      if (kept.length > 0) {
        node.setAttribute('class', kept.join(' '));
      } else {
        node.removeAttribute('class');
      }
    }
    if (node.tagName === 'A') {
      const rawTarget = (node.getAttribute('target') || '').trim();
      if (rawTarget && rawTarget !== '_blank') {
        node.removeAttribute('target');
      }
      const href = (node.getAttribute('href') || '').trim();
      const isExternal = isExternalHref(href);
      if (node.getAttribute('target') === '_blank' || isExternal) {
        const existingRel = String(node.getAttribute('rel') || '')
          .split(/\s+/)
          .map((s) => s.trim())
          .filter(Boolean);
        const relSet = new Set(existingRel);
        relSet.add('noopener');
        relSet.add('noreferrer');
        if (isExternal) {
          relSet.add('nofollow');
          relSet.add('ugc');
        }
        node.setAttribute('rel', Array.from(relSet).join(' '));
      }
    }
  });
}

/**
 * Sanitiza HTML generado usando DOMPurify (WHATWG HTML5) para neutralizar XSS y mXSS (SEC-039).
 * R3-M04-015: Excluye <h1> (degradado a <h2>) y filtra clases CSS peligrosas anti UI-redressing.
 * R3-M09-029: No aplica nofollow/ugc a enlaces internos absolutos de portalempleoit.com y acota el hook.
 */
export function sanitizeMarkdownHtml(html: string): string {
  if (!html) return '';
  ensureLinkSecurityHook();
  const normalized = html.replace(/<(\/?)h1(\b[^>]*)>/gi, '<$1h2$2>');
  hookActive = true;
  try {
    return DOMPurify.sanitize(normalized, {
      ALLOWED_TAGS: [
        'p', 'br', 'strong', 'b', 'em', 'i', 'code', 'pre',
        'ul', 'ol', 'li', 'h2', 'h3', 'h4', 'blockquote', 'a', 'span',
      ],
      ALLOWED_ATTR: ['href', 'class', 'rel', 'target'],
      ADD_URI_SAFE_ATTR: ['target', 'rel'],
      ALLOW_DATA_ATTR: false,
      ALLOWED_URI_REGEXP: SAFE_MARKDOWN_URI_RE,
    });
  } finally {
    hookActive = false;
  }
}
