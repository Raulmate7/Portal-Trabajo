import React from 'react';
import { sanitizeMarkdownHtml } from '@/lib/htmlSanitize';

type AllowedTag = 'p' | 'li' | 'th' | 'td' | 'h1' | 'h2' | 'h3' | 'div' | 'span';

export default function SafeHtml({
  html,
  as: Tag = 'div',
  className,
  id,
}: {
  html: string;
  as?: AllowedTag;
  className?: string;
  id?: string;
}) {
  const sanitized = sanitizeMarkdownHtml(html);
  const mergedClassName = ['break-words [overflow-wrap:anywhere]', className].filter(Boolean).join(' ');
  return <Tag id={id} className={mergedClassName} dangerouslySetInnerHTML={{ __html: sanitized }} />;
}
