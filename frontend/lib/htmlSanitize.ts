import DOMPurify from 'isomorphic-dompurify';
import { SAFE_MARKDOWN_URI_RE } from './urlSafety';

let hookRegistered = false;
function ensureLinkSecurityHook() {
  if (hookRegistered || typeof DOMPurify.addHook !== 'function') return;
  hookRegistered = true;
  DOMPurify.addHook('afterSanitizeAttributes', (node) => {
    if (node.tagName === 'A') {
      const rawTarget = (node.getAttribute('target') || '').trim();
      if (rawTarget && rawTarget !== '_blank') {
        node.removeAttribute('target');
      }
      const href = (node.getAttribute('href') || '').trim();
      const isExternal = /^https?:\/\//i.test(href);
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
 */
export function sanitizeMarkdownHtml(html: string): string {
  if (!html) return '';
  ensureLinkSecurityHook();
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS: [
      'p', 'br', 'strong', 'b', 'em', 'i', 'code', 'pre',
      'ul', 'ol', 'li', 'h1', 'h2', 'h3', 'h4', 'blockquote', 'a', 'span',
    ],
    ALLOWED_ATTR: ['href', 'class', 'rel', 'target'],
    ADD_URI_SAFE_ATTR: ['target', 'rel'],
    ALLOW_DATA_ATTR: false,
    ALLOWED_URI_REGEXP: SAFE_MARKDOWN_URI_RE,
  });
}
