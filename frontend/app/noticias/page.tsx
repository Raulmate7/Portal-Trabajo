import { Metadata } from 'next';
import Link from 'next/link';
import Breadcrumbs from '@/components/Breadcrumbs';
import AdBanner from '@/components/AdBanner';
import pool from '@/lib/db';
import { BASE_URL , safeJsonLdString } from '@/lib/constants';
import { formatEsDate } from '@/lib/blog-helpers';

export const revalidate = 3600; // Cache 1 hora (ISR)

export const metadata: Metadata = {
  title: 'Noticias y Tendencias de Tecnología',
  description: 'Mantente al día con las últimas noticias del sector tech, novedades de lenguajes de programación e informes de empleo IT en España.',
  alternates: {
    canonical: '/noticias',
  },
};

interface NewsItem {
  title: string;
  link: string;
  description: string;
  pubDate: string;
  source: string;
  parsedDate: Date;
}

interface LocalNewsItem {
  slug: string;
  title: string;
  excerpt: string;
  date: string;
}

async function fetchLocalNews(): Promise<LocalNewsItem[]> {
  try {
    const res = await pool.query(
      `SELECT bp.slug, bp.title, bp.excerpt, bp.date 
       FROM blog_posts bp
       LEFT JOIN blog_tombstones bt ON bt.slug COLLATE utf8mb4_unicode_ci = bp.slug COLLATE utf8mb4_unicode_ci
       WHERE bt.slug IS NULL
         AND (bp.slug LIKE 'tendencias-%' OR bp.post_type = 'news' OR bp.author = 'Sistema de Tendencias IT')
       ORDER BY bp.date DESC LIMIT 8`
    );
    return res.rows.map((row: any) => ({
      slug: row.slug,
      title: row.title,
      excerpt: row.excerpt || '',
      date: row.date,
    }));
  } catch (error) {
    console.error("Error cargando noticias locales:", error);
    return [];
  }
}

async function fetchRssFeed(url: string, sourceName: string): Promise<NewsItem[]> {
  try {
    const res = await fetch(url, { next: { revalidate: 3600 }, signal: AbortSignal.timeout(3500) });
    if (!res.ok) throw new Error(`Fetch failed for ${url}`);
    
    const text = await res.text();
    const items: NewsItem[] = [];
    const itemRegex = /<item>([\s\S]*?)<\/item>/g;
    let match;

    while ((match = itemRegex.exec(text)) !== null) {
      const itemContent = match[1];

      const titleMatch = itemContent.match(/<title><!\[CDATA\[([\s\S]*?)\]\]><\/title>/) || itemContent.match(/<title>([\s\S]*?)<\/title>/);
      const linkMatch = itemContent.match(/<link><!\[CDATA\[([\s\S]*?)\]\]><\/link>/) || itemContent.match(/<link>([\s\S]*?)<\/link>/);
      const descMatch = itemContent.match(/<description><!\[CDATA\[([\s\S]*?)\]\]><\/description>/) || itemContent.match(/<description>([\s\S]*?)<\/description>/);
      const pubDateMatch = itemContent.match(/<pubDate>([\s\S]*?)<\/pubDate>/);

      const title = titleMatch ? titleMatch[1].trim() : '';
      const rawLink = linkMatch ? linkMatch[1].trim() : '';
      let safeLink = '';
      if (rawLink) {
        try {
          const parsedUrl = new URL(rawLink);
          if (parsedUrl.protocol === 'https:' || parsedUrl.protocol === 'http:') {
            safeLink = parsedUrl.toString();
          }
        } catch {}
      }
      
      let rawDesc = descMatch ? descMatch[1].trim() : '';
      rawDesc = rawDesc.replace(/<[^>]*>?/gm, '');
      const description = rawDesc.length > 180 ? rawDesc.substring(0, 180) + '...' : rawDesc;

      const pubDate = pubDateMatch ? pubDateMatch[1].trim() : '';
      const parsedDate = pubDate ? new Date(pubDate) : new Date();

      if (title && safeLink) {
        items.push({
          title,
          link: safeLink,
          description,
          pubDate,
          source: sourceName,
          parsedDate,
        });
      }
    }

    return items.slice(0, 15);
  } catch (error) {
    console.error(`Error al parsear RSS de ${sourceName}:`, error);
    return [];
  }
}

export default async function NoticiasPage() {
  const [localNews, xatakaNews, genbetaNews] = await Promise.all([
    fetchLocalNews(),
    fetchRssFeed('https://feeds.weblogssl.com/xataka2', 'Xataka'),
    fetchRssFeed('https://feeds.weblogssl.com/genbeta', 'Genbeta')
  ]);

  const allExternalNews = [...xatakaNews, ...genbetaNews].sort(
    (a, b) => b.parsedDate.getTime() - a.parsedDate.getTime()
  );

  const newsJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    'name': 'Noticias Tech y Tendencias IT',
    'description': 'Informes de mercado tecnológico y análisis propios de actualidad laboral IT en España.',
    'numberOfItems': localNews.length,
    'itemListElement': localNews.map((news, idx) => ({
      '@type': 'ListItem',
      'position': idx + 1,
      'url': `${BASE_URL}/noticias/${news.slug}`,
      'name': news.title
    })),
  };

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] py-10">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(newsJsonLd) }}
      />
      
      <div className="wrap">
        <Breadcrumbs items={[{ label: 'Inicio', href: '/' }, { label: 'Noticias Tech' }]} />
        <div className="mb-8 max-w-3xl">
          <span className="inline-flex items-center px-3 py-1 rounded-[var(--r-sm)] bg-[var(--accent-tint)] text-[var(--accent-primary)] font-mono text-[13px] font-medium mb-3 border border-[var(--border-subtle)] uppercase tracking-wider">
            Actualidad Tech y Análisis de Mercado IT
          </span>
          <h1 className="text-3xl md:text-4xl font-medium text-[var(--text-primary)] mb-3 tracking-tight leading-tight">
            Noticias y Tendencias Tecnológicas
          </h1>
          <p className="text-[var(--text-secondary)] text-[16px] leading-relaxed">
            Mantente al día con los últimos informes de empleo IT de nuestra base de datos y la actualidad del sector de desarrollo de software e inteligencia artificial.
          </p>
        </div>

        {/* AdBanner en cabecera */}
        <div className="mb-8">
          <AdBanner variant="inline" />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Main Content Feed */}
          <div className="lg:col-span-8 space-y-10">
            
            {/* Sección 1: Noticias Internas / Informes de Tendencias */}
            {localNews.length > 0 && (
              <div className="space-y-5">
                <h2 className="text-2xl font-medium text-[var(--text-primary)] border-b border-[var(--border-subtle)] pb-2">
                  Informes de Tendencias IT y Salarios
                </h2>
                <div className="grid grid-cols-1 gap-5">
                  {localNews.map((news) => (
                    <div key={news.slug} className="ledger-card ledger-card-interactive p-6 flex flex-col justify-between">
                      <div>
                        <span className="font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--accent-primary)] block mb-2">
                          Tendencias del Portal
                        </span>
                        <h3 className="text-xl font-medium text-[var(--text-primary)] hover:text-[var(--accent-primary)] transition-colors leading-snug mb-2">
                          <Link href={`/noticias/${news.slug}`} className="hover:underline">
                            {news.title}
                          </Link>
                        </h3>
                        <p className="text-[var(--text-secondary)] text-[14px] leading-relaxed mb-4">
                          {news.excerpt}
                        </p>
                      </div>
                      <div className="flex justify-between items-center mt-2 border-t border-[var(--border-subtle)] pt-4">
                        <span className="font-mono text-[13px] text-[var(--text-muted)] tabular-nums">{formatEsDate(news.date)}</span>
                        <Link 
                          href={`/noticias/${news.slug}`} 
                          className="link-arrow text-[14px] font-medium min-h-[44px] inline-flex items-center"
                        >
                          Leer informe completo &rarr;
                        </Link>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* AdSense In-feed */}
            <div className="my-6">
              <AdBanner variant="inline" />
            </div>

            {/* Sección 2: RSS Feed Externo */}
            <div className="space-y-5">
              <h2 className="text-2xl font-medium text-[var(--text-primary)] border-b border-[var(--border-subtle)] pb-2">
                Actualidad Tecnológica Externa
              </h2>
              {allExternalNews.length === 0 ? (
                <div className="ledger-card p-10 text-center">
                  <p className="text-[14px] text-[var(--text-secondary)]">No se pudieron recuperar las fuentes externas en este momento.</p>
                </div>
              ) : (
                <div className="space-y-5">
                  {allExternalNews.map((item, idx) => (
                    <div key={`${idx}-${item.title}`} className="ledger-card p-6">
                      <div className="flex items-center gap-2 mb-3">
                        <span className={`font-mono text-[13px] font-medium uppercase tracking-wider px-2.5 py-0.5 rounded-[var(--r-sm)] border ${
                          item.source === 'Genbeta' 
                            ? 'bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] border-[var(--border-featured)]' 
                            : 'bg-[var(--status-amber-tint)] text-[var(--status-amber)] border-[var(--border-subtle)]'
                        }`}>
                          {item.source}
                        </span>
                        <span className="font-mono text-[13px] text-[var(--text-muted)] tabular-nums">
                          · {item.parsedDate.toLocaleDateString('es-ES', { 
                              day: '2-digit', 
                              month: 'short', 
                              hour: '2-digit', 
                              minute: '2-digit' 
                            })}
                        </span>
                      </div>
                      <h3 className="text-lg font-medium text-[var(--text-primary)] mb-2 hover:text-[var(--accent-primary)] transition-colors leading-snug">
                        <a href={item.link} target="_blank" rel="noopener noreferrer" className="hover:underline block">
                          {item.title}
                        </a>
                      </h3>
                      <p className="text-[var(--text-secondary)] text-[14px] leading-relaxed mb-4">
                        {item.description}
                      </p>
                      <a 
                        href={item.link} 
                        target="_blank" 
                        rel="noopener noreferrer" 
                        className="link-arrow text-[14px] font-medium min-h-[44px] inline-flex items-center gap-1"
                      >
                        Leer en {item.source} &rarr;
                      </a>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Sidebar Column */}
          <div className="lg:col-span-4 space-y-6">
            <div className="bg-[var(--bg-inverse)] text-[var(--text-inverse)] rounded-[var(--r-lg)] p-6">
              <h3 className="font-medium text-lg mb-2">Buscador de Empleo IT</h3>
              <p className="text-[var(--text-muted-inverse)] text-[14px] leading-relaxed mb-5">
                Accede a las últimas vacantes de desarrollo de software y sistemas publicadas y actualizadas de forma transparente.
              </p>
              <Link 
                href="/trabajos/informatica-tecnologia"
                className="inline-flex items-center justify-center min-h-[44px] w-full bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] text-[var(--text-primary)] font-medium rounded-[var(--r-btn)] text-[14px] transition-colors"
              >
                Explorar Ofertas →
              </Link>
            </div>

            <div className="sticky top-24">
              <AdBanner variant="sidebar" />
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
