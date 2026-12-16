'use client';

import { Fragment, useEffect, useState } from 'react';
import Link from 'next/link';

export interface FaqInlineLink {
  match: string;
  href: string;
  external?: boolean;
}

export interface FaqItem {
  q: string;
  plainText: string;
  links?: FaqInlineLink[];
}

export interface FaqCategory {
  icon: string;
  title: string;
  items: FaqItem[];
}

function renderStructuredAnswer(text: string, links?: FaqInlineLink[]): React.ReactNode {
  if (!links || links.length === 0) return text;

  const nodes: React.ReactNode[] = [];
  let cursor = 0;

  for (let i = 0; i < links.length; i++) {
    const itemLink = links[i];
    const foundIndex = text.indexOf(itemLink.match, cursor);
    if (foundIndex === -1) continue;

    if (foundIndex > cursor) {
      nodes.push(<Fragment key={`txt-${i}`}>{text.slice(cursor, foundIndex)}</Fragment>);
    }

    if (itemLink.href.startsWith('mailto:') || itemLink.external) {
      nodes.push(
        <a
          key={`lnk-${i}`}
          href={itemLink.href}
          target={itemLink.external ? '_blank' : undefined}
          rel={itemLink.external ? 'noopener noreferrer' : undefined}
          className="text-[var(--accent-primary)] hover:underline font-medium"
        >
          {itemLink.match}
        </a>
      );
    } else {
      nodes.push(
        <Link
          key={`lnk-${i}`}
          href={itemLink.href}
          className="text-[var(--accent-primary)] hover:underline font-medium"
        >
          {itemLink.match}
        </Link>
      );
    }

    cursor = foundIndex + itemLink.match.length;
  }

  if (cursor < text.length) {
    nodes.push(<Fragment key="txt-tail">{text.slice(cursor)}</Fragment>);
  }

  return nodes.length > 0 ? nodes : text;
}

function AccordionItem({
  item,
  itemId,
  isOpen,
  onToggle,
}: {
  item: FaqItem;
  itemId: string;
  isOpen: boolean;
  onToggle: () => void;
}) {
  return (
    <div id={itemId} className={`border rounded-[var(--r-lg)] overflow-hidden transition-all duration-200 scroll-mt-24 ${isOpen ? 'border-[var(--accent-primary)]' : 'border-[var(--border-subtle)] hover:border-[var(--border-strong)]'}`}>
      <button
        type="button"
        onClick={onToggle}
        className="w-full flex items-center justify-between gap-4 px-5 py-4 min-h-[44px] text-left bg-[var(--bg-surface)] hover:bg-[var(--bg-canvas)] transition-colors cursor-pointer"
        aria-expanded={isOpen}
      >
        <span className={`text-[15px] md:text-base font-medium leading-snug ${isOpen ? 'text-[var(--accent-primary)]' : 'text-[var(--text-primary)]'}`}>
          {item.q}
        </span>
        <span className={`flex-shrink-0 flex items-center justify-center w-6 h-6 rounded-full border transition-all duration-200 ${isOpen ? 'bg-[var(--accent-primary)] border-[var(--accent-primary)] rotate-45' : 'bg-[var(--bg-surface)] border-[var(--border-subtle)]'}`}>
          <svg className={`w-3 h-3 transition-colors ${isOpen ? 'text-white' : 'text-[var(--text-muted)]'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
          </svg>
        </span>
      </button>
      {isOpen && (
        <div className="px-5 pb-5 pt-2 bg-[var(--bg-surface)] border-t border-[var(--border-subtle)]">
          <div className="text-[15px] md:text-base text-[var(--text-secondary)] leading-relaxed font-sans">
            {renderStructuredAnswer(item.plainText, item.links)}
          </div>
        </div>
      )}
    </div>
  );
}

export default function FaqClient({ categories, isEnglish = false }: { categories: FaqCategory[]; isEnglish?: boolean }) {
  const [openItems, setOpenItems] = useState<Record<string, boolean>>({});
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    const hash = window.location.hash?.replace(/^#/, '');
    if (!hash) return;
    const matchKey = hash.startsWith('faq-') ? hash.slice(4) : hash;
    setOpenItems((prev) => ({ ...prev, [matchKey]: true }));
    const el = document.getElementById(hash);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, []);

  const toggle = (key: string) => {
    setOpenItems((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredCategories = categories
    .map((cat, catIdx) => {
      const items = (cat.items || [])
        .map((item, itemIdx) => ({ item, key: `${catIdx}-${itemIdx}` }))
        .filter(({ item }) => {
          if (!normalizedQuery) return true;
          const q = String(item.q || '').toLowerCase();
          const p = String(item.plainText || '').toLowerCase();
          return q.includes(normalizedQuery) || p.includes(normalizedQuery);
        });
      return { ...cat, catIdx, items };
    })
    .filter((cat) => cat.items.length > 0);

  const visibleKeys = filteredCategories.flatMap((c) => c.items.map((x) => x.key));
  const allOpen = visibleKeys.length > 0 && visibleKeys.every((k) => openItems[k]);

  const toggleAll = () => {
    const nextState: Record<string, boolean> = { ...openItems };
    for (const k of visibleKeys) {
      nextState[k] = !allOpen;
    }
    setOpenItems(nextState);
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center gap-3 p-4 rounded-[var(--r-lg)] bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
        <input
          type="search"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder={isEnglish ? 'Search questions (e.g. salary, remote, alerts)...' : 'Buscar preguntas (ej. salario, remoto, alertas)...'}
          aria-label={isEnglish ? 'Search FAQ' : 'Buscar preguntas frecuentes'}
          className="flex-1 min-h-[44px] rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2 text-[16px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)]"
        />
        <button
          type="button"
          onClick={toggleAll}
          className="min-h-[44px] px-4 py-2 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[13px] font-medium text-[var(--text-primary)] hover:border-[var(--accent-primary)] transition-colors shrink-0 cursor-pointer"
        >
          {allOpen
            ? (isEnglish ? 'Collapse all' : 'Cerrar todas')
            : (isEnglish ? 'Expand all' : 'Abrir todas')}
        </button>
      </div>

      {filteredCategories.length === 0 ? (
        <div className="p-8 text-center rounded-[var(--r-lg)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[14px] text-[var(--text-secondary)]">
          {isEnglish
            ? 'No FAQ matches your search.'
            : 'Ninguna pregunta coincide con tu búsqueda.'}
        </div>
      ) : (
        filteredCategories.map((category) => (
          <section key={category.catIdx} className="space-y-3">
            <div className="flex items-center gap-3 mb-4">
              <span className="text-xl" aria-hidden="true">{category.icon}</span>
              <h2 className="text-xl font-medium text-[var(--text-primary)]">{category.title}</h2>
            </div>
            <div className="space-y-2">
              {category.items.map(({ item, key }) => (
                <AccordionItem
                  key={key}
                  itemId={`faq-${key}`}
                  item={item}
                  isOpen={!!openItems[key] || Boolean(normalizedQuery)}
                  onToggle={() => toggle(key)}
                />
              ))}
            </div>
          </section>
        ))
      )}
    </div>
  );
}
