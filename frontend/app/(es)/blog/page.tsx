import { Metadata } from 'next';
import Link from 'next/link';
import { getBlogPosts } from '@/lib/blog';
import { BLOG_CLUSTERS, classifyPostCluster } from '@/lib/blog-clusters';
import { BASE_URL, safeJsonLdString } from '@/lib/constants';
import { isNewsPost, isOrganizationalAuthor, toSafeIsoString } from '@/lib/blog-helpers';
import Breadcrumbs from '@/components/Breadcrumbs';
import AdBanner from '@/components/AdBanner';

export async function generateMetadata({
  searchParams,
}: {
  searchParams?: Promise<{ [key: string]: string | string[] | undefined }>;
}): Promise<Metadata> {
  const resolved = (searchParams ? await searchParams : {}) as Record<string, string | string[] | undefined>;
  const topicParam = typeof resolved.topic === 'string' ? resolved.topic.trim().toLowerCase() : '';
  const hasTopicFilter = Boolean(topicParam);

  return {
    title: 'Blog de Empleo Tech',
    description: 'Consejos, guías salariales y recursos para encontrar trabajo como programador en España.',
    alternates: {
      canonical: `${BASE_URL}/blog`,
    },
    ...(hasTopicFilter
      ? {
          robots: {
            index: false,
            follow: true,
          },
        }
      : {}),
  };
}

export default async function BlogPage({
  searchParams,
}: {
  searchParams?: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const resolvedSearchParams = (searchParams ? await searchParams : {}) as Record<string, string | string[] | undefined>;
  const topicParam = typeof resolvedSearchParams.topic === 'string' ? resolvedSearchParams.topic.trim().toLowerCase() : '';
  const activeCluster = BLOG_CLUSTERS.find((c) => c.id === topicParam) || null;
  const allPosts = await getBlogPosts();
  const blogOnlyPosts = allPosts.filter((p) => !isNewsPost(p));
  const posts = activeCluster
    ? blogOnlyPosts.filter((p) => classifyPostCluster(p.slug, p.title, (p as { clusterId?: string | null }).clusterId).id === activeCluster.id)
    : blogOnlyPosts;
  const currentYear = new Date().getFullYear();
  
  const blogJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Blog',
    'name': 'Blog de Empleo Tech — Portal Trabajo IT',
    'description': 'Consejos, guías salariales y recursos para encontrar trabajo como programador en España.',
    'url': `${BASE_URL}/blog`,
    'blogPost': posts.map((post) => {
      const safeDate = toSafeIsoString(post.date);
      const isOrg = isOrganizationalAuthor(post.author);
      return {
        '@type': 'BlogPosting',
        'headline': post.title,
        'description': post.excerpt,
        ...(safeDate ? { 'datePublished': safeDate } : {}),
        'url': `${BASE_URL}/blog/${post.slug}`,
        'image': `${BASE_URL}/blog/${post.slug}/opengraph-image`,
        'author': {
          '@type': isOrg ? 'Organization' : 'Person',
          'name': /^equipo portal empleo$/i.test(post.author || '') ? 'Raúl M.' : (post.author || 'Equipo Portal Trabajo IT')
        }
      };
    })
  };

  return (
    <main className="container mx-auto px-4 py-12 max-w-5xl min-h-screen">
      <link 
        rel="alternate" 
        type="application/rss+xml" 
        title="Portal Trabajo IT — Blog y Guías IT" 
        href={`${BASE_URL}/feed.xml?type=editorial`} 
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(blogJsonLd) }}
      />

      <Breadcrumbs items={[
        { label: 'Inicio', href: '/' },
        { label: 'Blog' },
      ]} />
      
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8 border-b border-[var(--border-subtle)] pb-8">
        <div>
          <h1 className="text-3xl md:text-4xl font-medium text-[var(--text-primary)] tracking-tight mb-2">
            Blog de Empleo Tech
          </h1>
          <p className="text-[16px] text-[var(--text-secondary)]">
            Recursos, guías y consejos para potenciar tu carrera en tecnología.
          </p>
        </div>
        <a 
          href="/feed.xml?type=editorial" 
          target="_blank" 
          rel="nofollow noopener noreferrer"
          className="btn-secondary min-h-[44px] inline-flex items-center gap-2 px-4 text-[13px] font-medium self-start md:self-center shrink-0 cursor-pointer"
        >
          Suscribirse por RSS
        </a>
      </div>

      {/* Widget de Tendencias & Herramientas de Conversión */}
      <div className="mb-10 p-6 ledger-card bg-[var(--bg-surface)] flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
        <div className="space-y-2 text-left">
          <span className="inline-block font-mono text-[13px] font-medium uppercase tracking-wider text-[var(--status-amber)] bg-[var(--status-amber-tint)] border border-[var(--border-featured)] px-2.5 py-0.5 rounded-[var(--r-sm)]">
            Tendencias &amp; Salarios {currentYear}
          </span>
          <h2 className="text-xl font-medium text-[var(--text-primary)]">¿Estás cobrando acorde a tu mercado?</h2>
          <p className="text-[14px] text-[var(--text-secondary)] max-w-xl">
            Compara tu retribución con datos en tiempo real de vacantes activas en España en nuestra calculadora salarial gratuita.
          </p>
        </div>
        <div className="flex flex-wrap gap-3 shrink-0">
          <Link href="/salarios" className="btn-primary min-h-[44px] px-4 flex items-center text-[13px] font-medium">
            Calculadora Salarial →
          </Link>
          <Link href="/empresas-remotas" className="btn-secondary min-h-[44px] px-4 flex items-center text-[13px] font-medium">
            Empresas Remoto
          </Link>
        </div>
      </div>

      <section className="mb-8 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-medium text-[var(--text-primary)] m-0">Guías por temática (Clusters)</h2>
          {activeCluster && (
            <Link href="/blog" className="text-[13px] text-[var(--accent-primary)] hover:underline font-medium">
              Ver todos los artículos ({blogOnlyPosts.length}) →
            </Link>
          )}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {BLOG_CLUSTERS.map((cluster) => {
            const isSelected = activeCluster?.id === cluster.id;
            const count = blogOnlyPosts.filter((p) => classifyPostCluster(p.slug, p.title).id === cluster.id).length;
            return (
              <div
                key={cluster.id}
                className={`ledger-card p-5 space-y-2.5 transition-colors ${
                  isSelected ? 'border-[var(--accent-primary)] bg-[var(--accent-tint)]/30' : 'bg-[var(--bg-surface)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[12px] text-[var(--accent-primary)] font-medium">
                    {cluster.topic}
                  </span>
                  <span className="font-mono tabular-nums text-[12px] text-[var(--text-muted)]">
                    {count} guías
                  </span>
                </div>
                <h3 className="text-[16px] font-medium text-[var(--text-primary)] m-0">
                  <Link href={`/blog?topic=${cluster.id}`} className="hover:text-[var(--accent-primary)] hover:underline">
                    {cluster.pillarTitle}
                  </Link>
                </h3>
                <p className="text-[13px] text-[var(--text-secondary)] m-0 line-clamp-2">{cluster.description}</p>
                <div className="pt-1 flex items-center justify-between gap-2 text-[12px] font-medium">
                  <Link href={`/blog/${cluster.pillarSlug}`} className="text-[var(--accent-primary)] hover:underline">
                    Leer guía pilar →
                  </Link>
                  <Link href={cluster.hubHref} className="text-[var(--text-muted)] hover:text-[var(--text-primary)]">
                    {cluster.hubLabel}
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {posts.flatMap((post, index) => {
          const card = (
            <Link key={post.slug} href={`/blog/${post.slug}`} className="group">
              <div className="ledger-card ledger-card-interactive p-6 h-full flex flex-col">
                <div className="flex items-center gap-3 mb-3 font-mono text-[13px]">
                  <time dateTime={post.date} className="text-[var(--accent-primary)] font-medium">
                    {new Date(post.date).toLocaleDateString('es-ES', { year: 'numeric', month: 'long', day: 'numeric' })}
                  </time>
                  <span className="text-[var(--text-muted)]">·</span>
                  <span className="text-[var(--text-muted)]">{post.author || 'Equipo Portal Empleo'}</span>
                </div>
                <h2 className="text-xl font-medium text-[var(--text-primary)] mb-3 group-hover:text-[var(--accent-primary)] transition-colors leading-snug">
                  {post.title}
                </h2>
                <p className="text-[var(--text-secondary)] text-[14px] mb-6 flex-grow leading-relaxed">{post.excerpt}</p>
                <div className="link-arrow font-medium text-[14px] inline-flex items-center gap-1">
                  Leer artículo <span aria-hidden="true">→</span>
                </div>
              </div>
            </Link>
          );
          if (index === 3) {
            return [
              card,
              <div key="ad-blog-inline" className="col-span-full my-4">
                <AdBanner variant="inline" />
              </div>
            ];
          }
          return [card];
        })}
      </div>
    </main>
  );
}
