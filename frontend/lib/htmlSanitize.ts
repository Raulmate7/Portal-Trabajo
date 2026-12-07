import DOMPurify from 'isomorphic-dompurify';
import { SAFE_MARKDOWN_URI_RE } from './urlSafety';

/**
 * Sanitiza HTML generado usando DOMPurify (WHATWG HTML5) para neutralizar XSS y mXSS (SEC-039).
 */
export function sanitizeMarkdownHtml(html: string): string {
  if (!html) return '';
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS: [
      'p', 'br', 'strong', 'b', 'em', 'i', 'code', 'pre',
      'ul', 'ol', 'li', 'h1', 'h2', 'h3', 'h4', 'blockquote', 'a', 'span',
    ],
    ALLOWED_ATTR: ['href', 'class', 'rel', 'target'],
    ALLOW_DATA_ATTR: false,
    ALLOWED_URI_REGEXP: SAFE_MARKDOWN_URI_RE,
  });
}
