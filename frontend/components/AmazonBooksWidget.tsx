import React from 'react';
import { getAmazonBookUrl } from '@/lib/affiliates';
import TrackedAffiliateLink from '@/components/TrackedAffiliateLink';

interface BookItem {
  title: string;
  author: string;
  reason: string;
  asin: string;
}

const DEFAULT_BOOKS: BookItem[] = [
  {
    title: 'Clean Code (Código Limpio)',
    author: 'Robert C. Martin',
    reason: 'Estándar imprescindible en entrevistas técnicas.',
    asin: '8441532109',
  },
  {
    title: 'El Programador Pragmático',
    author: 'David Thomas & Andrew Hunt',
    reason: 'Arquitectura, criterio y buenas prácticas reales.',
    asin: '8441542694',
  },
  {
    title: 'Designing Data-Intensive Applications',
    author: 'Martin Kleppmann',
    reason: 'La referencia en sistemas distribuidos y backend.',
    asin: '1449373321',
  },
];

function selectBooks(contextTitle?: string): BookItem[] {
  if (!contextTitle) return DEFAULT_BOOKS;
  const t = contextTitle.toLowerCase();

  if (t.includes('python') || t.includes('data') || t.includes('sql') || t.includes('ml')) {
    return [
      {
        title: 'Designing Data-Intensive Applications',
        author: 'Martin Kleppmann',
        reason: 'Clave para ingeniería de datos y escalabilidad.',
        asin: '1449373321',
      },
      {
        title: 'Clean Code (Código Limpio)',
        author: 'Robert C. Martin',
        reason: 'Código mantenible y preparación de pruebas técnicas.',
        asin: '8441532109',
      },
    ];
  }

  if (t.includes('devops') || t.includes('cloud') || t.includes('aws') || t.includes('kubernetes')) {
    return [
      {
        title: 'The Phoenix Project',
        author: 'Gene Kim',
        reason: 'Cultura DevOps, CI/CD y entregas sin fricción.',
        asin: '1942788290',
      },
      {
        title: 'Designing Data-Intensive Applications',
        author: 'Martin Kleppmann',
        reason: 'Tolerancia a fallos, colas y sistemas distribuidos.',
        asin: '1449373321',
      },
    ];
  }

  return DEFAULT_BOOKS.slice(0, 2);
}

export default function AmazonBooksWidget({
  contextTitle,
  lang = 'es',
}: {
  contextTitle?: string;
  lang?: string;
}) {
  const isEnglish = lang === 'en';
  const books = selectBooks(contextTitle);

  return (
    <div className="relative ledger-card p-5 overflow-hidden">
      <span aria-hidden="true" className="absolute inset-y-0 left-0 w-0.5 bg-[var(--status-amber)]" />
      <div className="flex items-center justify-between gap-2 mb-3">
        <span className="text-[14px] font-medium text-[var(--text-primary)]">
          {isEnglish ? 'Recommended Tech Books' : 'Lecturas recomendadas'}
        </span>
        <span className="font-mono text-[13px] uppercase tracking-wider text-[var(--status-amber)]">
          [LIBRO] · Amazon
        </span>
      </div>

      <div className="space-y-2.5">
        {books.map((book) => {
          const href = getAmazonBookUrl(book.asin);
          return (
            <TrackedAffiliateLink
              key={book.asin}
              href={href}
              provider="amazon"
              trackingId={`book_${book.asin}`}
              rel="sponsored noopener noreferrer"
              className="group block p-3.5 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:border-[var(--accent-primary)] transition-colors min-h-[44px]"
            >
              <div className="flex items-start justify-between gap-2">
                <p className="text-[14px] font-medium text-[var(--text-primary)] group-hover:text-[var(--accent-primary)] transition-colors leading-snug">
                  {book.title}
                </p>
                <span className="text-[13px] font-mono text-[var(--text-muted)] group-hover:text-[var(--accent-primary)] shrink-0">
                  ↗
                </span>
              </div>
              <p className="text-[13px] text-[var(--text-muted)] mt-0.5">{book.author}</p>
              <p className="text-[13px] text-[var(--text-secondary)] mt-1 leading-snug">
                {book.reason}
              </p>
            </TrackedAffiliateLink>
          );
        })}
      </div>
    </div>
  );
}
