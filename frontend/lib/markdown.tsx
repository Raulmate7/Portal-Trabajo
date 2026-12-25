import React from 'react';
import SafeHtml from '@/components/SafeHtml';
import { sanitizeMarkdownHtml } from '@/lib/htmlSanitize';
import { sanitizeMarkdownLinkUrl } from '@/lib/urlSafety';
import { slugify } from './slug';

export { sanitizeMarkdownHtml };

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export function parseInline(text: string): string {
  let escaped = escapeHtml(text);
  
  // 1. Negrita: **texto**
  escaped = escaped.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
  
  // 2. Código en línea: `código`
  escaped = escaped.replace(/`(.*?)`/g, '<code class="bg-[var(--bg-canvas)] text-[var(--accent-primary)] border border-[var(--border-subtle)] px-1.5 py-0.5 rounded text-sm font-mono font-medium">$1</code>');
  
  // 3. Enlaces: [texto](url) - Sanitizar protocolo y bloquear //protocol-relative XSS/phishing (SEC-2026-051)
  escaped = escaped.replace(/\[(.*?)\]\((.*?)\)/g, (_match, label, rawUrl) => {
    const { safeHref, isExternal } = sanitizeMarkdownLinkUrl(rawUrl || '');
    const safeLabel = label.replace(/[<>]/g, '');
    const relAttr = isExternal ? 'nofollow ugc noopener noreferrer' : 'noopener noreferrer';
    return `<a href="${safeHref}" class="text-[var(--accent-primary)] font-medium hover:underline" rel="${relAttr}">${safeLabel}</a>`;
  });
  
  return sanitizeMarkdownHtml(escaped);
}

const techsSorted = [
  'JavaScript', 'TypeScript', 'Node.js', 'Next.js',
  'Kubernetes', 'Flutter', 'Angular', 'React', 'Python',
  'Docker', 'Kotlin', 'Swift', 'Node', 'Java', 'Ruby',
  'HTML', 'CSS', 'AWS', 'PHP', 'C#', 'Go'
];

const techPatterns = techsSorted.map(t => {
  const escaped = t.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
  if (t === 'C#') {
    return '\\bC#';
  }
  if (t === 'Go') {
    return '\\bGo\\b';
  }
  return `\\b${escaped}\\b`;
});

const techRegex = new RegExp(`(${techPatterns.join('|')})`, 'g');

const techSlugMap: Record<string, string> = {
  'javascript': 'javascript',
  'typescript': 'typescript',
  'node.js': 'node',
  'next.js': 'nextjs',
  'kubernetes': 'kubernetes',
  'flutter': 'flutter',
  'angular': 'angular',
  'react': 'react',
  'python': 'python',
  'docker': 'docker',
  'kotlin': 'kotlin',
  'swift': 'swift',
  'node': 'node',
  'java': 'java',
  'ruby': 'ruby',
  'html': 'informatica-tecnologia',
  'css': 'informatica-tecnologia',
  'aws': 'aws',
  'php': 'php',
  'c#': 'csharp',
  'go': 'go'
};

export function autoLinkHtml(
  html: string, 
  isEnglish: boolean, 
  context?: { linkCounts: Record<string, number>; totalLinks: number; maxTotal: number; allowedSlugs?: Set<string> }
): string {
  const tokens = html.split(/(<\/?[a-zA-Z0-9]+(?:\s+[^>]*)?>)/);
  let inLink = false;
  let inCode = false;
  
  const prefix = isEnglish ? '/en/trabajos' : '/trabajos';
  const localCounts = context?.linkCounts || {};
  const maxTotal = context?.maxTotal ?? 4;
  const allowedSlugs = context?.allowedSlugs;
  const PARENT_FALLBACK: Record<string, string> = {
    'next.js': 'react',
    kotlin: 'mobile',
    swift: 'mobile',
    ruby: 'backend',
    flutter: 'mobile',
  };

  const processed = tokens.map(token => {
    if (token.startsWith('<') && token.endsWith('>')) {
      const lowerTag = token.toLowerCase();
      if (/^<(a|link)(\s|>|$)/.test(lowerTag)) {
        inLink = true;
      } else if (/^<\/(a|link)(\s|>|$)/.test(lowerTag)) {
        inLink = false;
      } else if (/^<(code|pre)(\s|>|$)/.test(lowerTag)) {
        inCode = true;
      } else if (/^<\/(code|pre)(\s|>|$)/.test(lowerTag)) {
        inCode = false;
      }
      return token;
    }
    
    if (inLink || inCode) {
      return token;
    }
    
    return token.replace(techRegex, (matched) => {
      const lowerMatched = matched.toLowerCase();
      const rawSlug = techSlugMap[lowerMatched];
      if (rawSlug) {
        const slug =
          allowedSlugs && !allowedSlugs.has(rawSlug)
            ? PARENT_FALLBACK[lowerMatched] || 'informatica-tecnologia'
            : rawSlug;
        // Si no hay contexto global, permitimos enlazar libremente (mantiene compatibilidad anterior)
        if (!context) {
          return `<a href="${prefix}/${slug}" class="text-[var(--accent-primary)] hover:underline">${matched}</a>`;
        }
        
        // Con contexto global: máx. 1 enlace por tecnología y máx. total de 4 enlaces
        const currentCount = localCounts[lowerMatched] || 0;
        if (currentCount < 1 && context.totalLinks < maxTotal) {
          localCounts[lowerMatched] = currentCount + 1;
          context.totalLinks++;
          return `<a href="${prefix}/${slug}" class="text-[var(--accent-primary)] hover:underline">${matched}</a>`;
        }
      }
      return matched;
    });
  });

  return processed.join('');
}

export function Markdown({
  content,
  isEnglish = false,
  autoLink = false,
  allowedSlugs,
}: {
  content: string;
  isEnglish?: boolean;
  autoLink?: boolean;
  allowedSlugs?: Set<string>;
}) {
  const lines = content.split('\n');
  const blocks: React.ReactNode[] = [];
  
  let currentBlockType: 'p' | 'ul' | 'ol' | 'table' | 'blockquote' | null = null;
  let currentLines: string[] = [];

  // Contexto de enlaces compartido para evitar sobre-enlazado en todo el documento Markdown
  const linkContext = {
    linkCounts: {} as Record<string, number>,
    totalLinks: 0,
    maxTotal: 4,
    allowedSlugs,
  };

  const flushBlock = (key: string | number) => {
    if (currentLines.length === 0) return;
    
    if (currentBlockType === 'p') {
      const textContent = currentLines.join('\n').trim();
      if (textContent) {
        let htmlContent = parseInline(textContent);
        if (autoLink) {
          htmlContent = autoLinkHtml(htmlContent, isEnglish, linkContext);
        }
        blocks.push(
          <SafeHtml
            key={key}
            as="p"
            className="mb-4 text-[var(--text-secondary)] leading-relaxed text-lg"
            html={htmlContent}
          />
        );
      }
    } else if (currentBlockType === 'ul') {
      blocks.push(
        <ul key={key} className="list-disc pl-6 mb-6 space-y-2 text-[var(--text-secondary)] text-lg">
          {currentLines.map((line, idx) => {
            const cleanLine = line.replace(/^[\*\-]\s+/, '');
            let htmlContent = parseInline(cleanLine);
            if (autoLink) {
              htmlContent = autoLinkHtml(htmlContent, isEnglish, linkContext);
            }
            return <SafeHtml key={idx} as="li" html={htmlContent} />;
          })}
        </ul>
      );
    } else if (currentBlockType === 'ol') {
      blocks.push(
        <ol key={key} className="list-decimal pl-6 mb-6 space-y-2 text-[var(--text-secondary)] text-lg">
          {currentLines.map((line, idx) => {
            const cleanLine = line.replace(/^\d+\.\s+/, '');
            let htmlContent = parseInline(cleanLine);
            if (autoLink) {
              htmlContent = autoLinkHtml(htmlContent, isEnglish, linkContext);
            }
            return <SafeHtml key={idx} as="li" html={htmlContent} />;
          })}
        </ol>
      );
    } else if (currentBlockType === 'table') {
      const tableRows = currentLines.map(line => {
        const parts = line.split('|');
        if (parts[0].trim() === '') parts.shift();
        if (parts[parts.length - 1]?.trim() === '') parts.pop();
        return parts.map(p => p.trim());
      }).filter(row => {
        return !row.every(cell => cell.match(/^[\s\-\:]+$/));
      });

      if (tableRows.length > 0) {
        const headers = tableRows[0];
        const bodyRows = tableRows.slice(1);
        blocks.push(
          <div key={key} className="overflow-x-auto my-8 rounded-[var(--r-lg)] border border-[var(--border-subtle)]">
            <table className="min-w-full divide-y divide-[var(--border-subtle)]">
              <thead className="bg-[var(--bg-canvas)]">
                <tr>
                  {headers.map((header, idx) => (
                    <th
                      key={idx}
                      scope="col"
                      className="px-6 py-3.5 text-left text-sm font-medium text-[var(--text-primary)] uppercase tracking-wider border-b border-[var(--border-subtle)]"
                    >
                      <SafeHtml as="span" html={parseInline(header)} />
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="bg-[var(--bg-surface)] divide-y divide-[var(--border-subtle)]">
                {bodyRows.map((row, rowIdx) => (
                  <tr key={rowIdx} className={rowIdx % 2 === 0 ? 'bg-[var(--bg-surface)]' : 'bg-[var(--bg-canvas)]'}>
                    {row.map((cell, cellIdx) => (
                      <SafeHtml
                        key={cellIdx}
                        as="td"
                        className="px-6 py-4 text-sm text-[var(--text-secondary)] whitespace-nowrap"
                        html={parseInline(cell)}
                      />
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }
    } else if (currentBlockType === 'blockquote') {
      const joined = currentLines.join('\n').trim();
      const firstLine = currentLines[0] || '';
      const alertMatch = firstLine.match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/i);
      
      if (alertMatch) {
        const type = alertMatch[1].toUpperCase();
        const remainingContent = currentLines.slice(1).join('\n').trim();
        
        let bgColor = 'bg-[var(--accent-tint)] border-[var(--border-subtle)] text-[var(--text-primary)]';
        let icon = 'ℹ️';
        let label = 'Nota';
        
        if (type === 'TIP') {
          bgColor = 'bg-[var(--status-emerald-tint)] border-[var(--border-featured)] text-[var(--text-primary)]';
          icon = '💡';
          label = 'Consejo';
        } else if (type === 'IMPORTANT') {
          bgColor = 'bg-[var(--accent-tint)] border-[var(--accent-primary)] text-[var(--text-primary)]';
          icon = '✨';
          label = 'Importante';
        } else if (type === 'WARNING') {
          bgColor = 'bg-[var(--status-amber-tint)] border-[var(--border-featured)] text-[var(--text-primary)]';
          icon = '⚠️';
          label = 'Advertencia';
        } else if (type === 'CAUTION') {
          bgColor = 'bg-[var(--status-amber-tint)] border-[var(--status-amber)] text-[var(--text-primary)]';
          icon = '🚨';
          label = 'Precaución';
        }

        blocks.push(
          <div key={key} className={`p-5 rounded-[var(--r-lg)] border ${bgColor} my-6 flex items-start gap-4`}>
            <span className="text-2xl shrink-0">{icon}</span>
            <div>
              <h4 className="font-medium text-sm uppercase tracking-wider mb-1 text-[var(--text-primary)]">{label}</h4>
              <SafeHtml as="p" className="text-sm leading-relaxed m-0 text-[var(--text-secondary)]" html={parseInline(remainingContent)} />
            </div>
          </div>
        );
      } else {
        blocks.push(
          <blockquote key={key} className="pl-4 border-l-4 border-[var(--accent-primary)] italic text-[var(--text-secondary)] my-4 py-1 text-lg">
            <SafeHtml as="p" html={parseInline(joined)} />
          </blockquote>
        );
      }
    }
    
    currentLines = [];
    currentBlockType = null;
  };

  let blockIdx = 0;
  let inCodeBlock = false;
  let codeLang = '';
  let codeBuffer: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    if (trimmed.startsWith('```')) {
      if (!inCodeBlock) {
        flushBlock(blockIdx++);
        inCodeBlock = true;
        codeLang = trimmed.slice(3).trim();
        codeBuffer = [];
      } else {
        blocks.push(
          <pre
            key={blockIdx++}
            className="my-5 p-4 rounded-[var(--r-md)] bg-[#0f172a] text-[#e2e8f0] overflow-x-auto text-[13px] font-mono leading-relaxed border border-[var(--border-subtle)]"
          >
            <code data-lang={codeLang || undefined}>{codeBuffer.join('\n')}</code>
          </pre>
        );
        inCodeBlock = false;
        codeLang = '';
        codeBuffer = [];
      }
      continue;
    }

    if (inCodeBlock) {
      codeBuffer.push(line);
      continue;
    }

    if (trimmed === '') {
      flushBlock(blockIdx++);
      continue;
    }

    if (/^(?:---+|___+|\*\*\*+)$/.test(trimmed)) {
      flushBlock(blockIdx++);
      blocks.push(<hr key={blockIdx++} className="my-8 border-t border-[var(--border-subtle)]" />);
      continue;
    }

    if (trimmed.startsWith('#')) {
      flushBlock(blockIdx++);
      const level = trimmed.match(/^#+/)?.[0].length || 1;
      const text = trimmed.replace(/^#+\s+/, '');
      const cleanText = parseInline(text);
      
      if (level === 1) {
        blocks.push(<SafeHtml key={blockIdx++} as="h2" className="text-2xl md:text-3xl font-medium text-[var(--text-primary)] mt-10 mb-4 pb-2 border-b border-[var(--border-subtle)] leading-tight" html={cleanText} />);
      } else if (level === 2) {
        const cleanTextStr = text.replace(/<[^>]*>?/gm, '');
        const headingId = slugify(cleanTextStr);

        blocks.push(
          <SafeHtml
            key={blockIdx++}
            as="h2"
            id={headingId}
            className="text-2xl font-medium text-[var(--text-primary)] mt-8 mb-4 leading-tight scroll-mt-24"
            html={cleanText}
          />
        );
      } else {
        blocks.push(<SafeHtml key={blockIdx++} as="h3" className="text-xl font-medium text-[var(--text-primary)] mt-6 mb-3 leading-tight" html={cleanText} />);
      }
      continue;
    }

    if (trimmed.startsWith('>')) {
      if (currentBlockType !== 'blockquote') {
        flushBlock(blockIdx++);
        currentBlockType = 'blockquote';
      }
      const cleanLine = line.replace(/^\s*>\s?/, '');
      currentLines.push(cleanLine);
      continue;
    }

    if (trimmed.startsWith('|')) {
      if (currentBlockType !== 'table') {
        flushBlock(blockIdx++);
        currentBlockType = 'table';
      }
      currentLines.push(line);
      continue;
    }

    if (trimmed.startsWith('* ') || trimmed.startsWith('- ')) {
      if (currentBlockType !== 'ul') {
        flushBlock(blockIdx++);
        currentBlockType = 'ul';
      }
      currentLines.push(trimmed);
      continue;
    }

    if (trimmed.match(/^\d+\.\s+/)) {
      if (currentBlockType !== 'ol') {
        flushBlock(blockIdx++);
        currentBlockType = 'ol';
      }
      currentLines.push(trimmed);
      continue;
    }

    if (currentBlockType !== 'p') {
      flushBlock(blockIdx++);
      currentBlockType = 'p';
    }
    currentLines.push(line);
  }

  if (inCodeBlock && codeBuffer.length > 0) {
    blocks.push(
      <pre
        key={blockIdx++}
        className="my-5 p-4 rounded-[var(--r-md)] bg-[#0f172a] text-[#e2e8f0] overflow-x-auto text-[13px] font-mono leading-relaxed border border-[var(--border-subtle)]"
      >
        <code data-lang={codeLang || undefined}>{codeBuffer.join('\n')}</code>
      </pre>
    );
  }

  flushBlock(blockIdx++);

  return <div className="markdown-content">{blocks}</div>;
}
