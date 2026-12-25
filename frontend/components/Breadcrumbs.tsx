import Link from 'next/link';
import { BASE_URL, safeJsonLdString } from '@/lib/constants';

interface BreadcrumbItem {
  label: string;
  href?: string;
}

interface Props {
  items: BreadcrumbItem[];
  lang?: 'es' | 'en';
}

export default function Breadcrumbs({ items, lang = 'es' }: Props) {
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.label,
      ...(item.href
        ? {
            item: item.href.startsWith('http')
              ? item.href
              : `${BASE_URL}${item.href.startsWith('/') ? '' : '/'}${item.href}`,
          }
        : {}),
    })),
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(jsonLd) }}
      />
      <nav
        className="mb-6 font-mono text-[13px] font-medium text-[var(--text-muted)]"
        aria-label={lang === 'en' ? 'Breadcrumb' : 'Ruta de navegación'}
      >
        <ol className="flex flex-nowrap sm:flex-wrap items-center gap-y-1 overflow-x-auto sm:overflow-visible whitespace-nowrap sm:whitespace-normal [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {items.map((item, index) => {
            const isLast = index === items.length - 1;
            return (
              <li key={`${item.label}-${index}`} className="inline-flex items-center min-w-0 shrink-0 sm:shrink">
                {index > 0 && (
                  <span className="mx-2 text-[var(--text-muted)] select-none" aria-hidden="true">
                    /
                  </span>
                )}
                {isLast || !item.href ? (
                  <span
                    className="text-[var(--text-primary)] sm:break-words"
                    aria-current="page"
                  >
                    {item.label}
                  </span>
                ) : (
                  <Link
                    href={item.href}
                    className="inline-flex items-center min-h-[44px] lg:min-h-[36px] [@media(pointer:coarse)]:min-h-[44px] py-1 text-[var(--text-muted)] hover:text-[var(--accent-primary)] transition-colors sm:break-words"
                  >
                    {item.label}
                  </Link>
                )}
              </li>
            );
          })}
        </ol>
      </nav>
    </>
  );
}
