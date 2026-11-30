import { GLOSSARY_TERMS } from '@/lib/glosario';
import Link from 'next/link';
import AdBanner from '@/components/AdBanner';
import { Metadata } from 'next';
import { BASE_URL , safeJsonLdString } from '@/lib/constants';
import Breadcrumbs from '@/components/Breadcrumbs';

export const metadata: Metadata = {
  title: 'Glosario Tecnológico IT | Diccionario de Términos de Programación',
  description: 'Glosario de términos tecnológicos, lenguajes de programación, frameworks, metodologías de trabajo y herramientas del sector IT en España.',
  alternates: {
    canonical: `${BASE_URL}/glosario`,
  },
  openGraph: {
    title: 'Glosario Tecnológico IT | Portal Trabajo',
    description: 'Diccionario de términos del sector tecnológico y desarrollo de software para programadores.',
    url: `${BASE_URL}/glosario`,
  }
};

export default function GlossaryIndexPage() {
  // Agrupar términos por letra inicial
  const alphabet = Array.from(new Set(GLOSSARY_TERMS.map(t => t.letter))).sort();
  
  const groupedTerms: Record<string, typeof GLOSSARY_TERMS> = {};
  for (const term of GLOSSARY_TERMS) {
    if (!groupedTerms[term.letter]) {
      groupedTerms[term.letter] = [];
    }
    groupedTerms[term.letter].push(term);
  }
  
  // Ordenar los términos dentro de cada letra
  for (const letter of alphabet) {
    groupedTerms[letter].sort((a, b) => a.term.localeCompare(b.term));
  }

  // Schema DefinedTermSet
  const definedTermSetSchema = {
    '@context': 'https://schema.org',
    '@type': 'DefinedTermSet',
    'name': 'Glosario Tecnológico IT',
    'description': 'Diccionario de términos del sector tecnológico y desarrollo de software para programadores.',
    'url': `${BASE_URL}/glosario`,
    'hasDefinedTerm': GLOSSARY_TERMS.map(t => ({
      '@type': 'DefinedTerm',
      'name': t.term,
      'description': t.definition,
      'url': `${BASE_URL}/glosario/${t.slug}`
    }))
  };

  return (
    <main className="min-h-screen bg-gray-50">
      <script 
        type="application/ld+json" 
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(definedTermSetSchema) }} 
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: safeJsonLdString({
            '@context': 'https://schema.org',
            '@type': 'BreadcrumbList',
            itemListElement: [
              { '@type': 'ListItem', position: 1, name: 'Inicio', item: BASE_URL },
              { '@type': 'ListItem', position: 2, name: 'Glosario IT', item: `${BASE_URL}/glosario` },
            ],
          }),
        }}
      />
      {/* Header */}
      <header className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] pt-10 pb-8">
        <div className="wrap">
          <span className="inline-flex items-center px-3 py-1 rounded-[var(--r-sm)] bg-[var(--accent-tint)] border border-[var(--border-subtle)] text-[var(--accent-primary)] font-mono text-[13px] font-medium uppercase tracking-wider mb-4">
            Diccionario de desarrollo de software
          </span>
          <h1 className="text-3xl md:text-4xl font-medium text-[var(--text-primary)] mb-3 tracking-tight leading-tight">
            Glosario Tecnológico
          </h1>
          <p className="text-[var(--text-secondary)] text-[15px] max-w-2xl leading-relaxed mb-4">
            Domina el vocabulario del sector IT. Definiciones claras de herramientas, metodologías y tecnologías más buscadas por los reclutadores.
          </p>
          <div className="flex flex-wrap items-center gap-4 font-mono text-[13px] text-[var(--text-muted)]">
            <span>Actualizado: Hoy</span>
            <span>·</span>
            <span>Supervisor: <Link href="/sobre-nosotros" className="font-medium text-[var(--accent-primary)] hover:underline">Raúl M.</Link></span>
          </div>
        </div>
      </header>

      <div className="wrap pt-6">
        <Breadcrumbs items={[
          { label: 'Inicio', href: '/' },
          { label: 'Glosario' }
        ]} />
      </div>

      <div className="wrap py-6">
        
        {/* AdBanner unit */}
        <div className="mb-8">
          <AdBanner variant="inline" />
        </div>

        {/* Letras de navegación rápida */}
        <div className="ledger-card p-6 mb-10">
          <h3 className="font-mono text-[13px] font-medium text-[var(--text-muted)] uppercase tracking-wider mb-4">Índice Alfabético</h3>
          <div className="flex flex-wrap gap-2.5">
            {alphabet.map((letter) => (
              <a 
                key={letter}
                href={`#letter-${letter}`}
                className="w-11 h-11 flex items-center justify-center bg-[var(--accent-tint)] hover:bg-[var(--accent-primary)] text-[var(--accent-primary)] hover:text-white rounded-[var(--r-sm)] font-mono font-medium transition-colors text-[14px] border border-[var(--border-subtle)]"
              >
                {letter}
              </a>
            ))}
          </div>
        </div>

        {/* Listado de términos agrupados */}
        <div className="space-y-12">
          {alphabet.map((letter) => (
            <section key={letter} id={`letter-${letter}`} className="scroll-mt-24 space-y-4">
              <div className="flex items-center gap-4">
                <h2 className="text-2xl font-medium font-mono text-[var(--accent-primary)] bg-[var(--accent-tint)] border border-[var(--border-subtle)] w-12 h-12 flex items-center justify-center rounded-[var(--r-md)]">
                  {letter}
                </h2>
                <div className="h-px bg-[var(--border-subtle)] flex-1" />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {groupedTerms[letter].map((term) => (
                  <div 
                    key={term.slug}
                    className="ledger-card p-6 flex flex-col justify-between"
                  >
                    <div>
                      <h3 className="text-lg font-medium text-[var(--text-primary)] mb-2">
                        {term.term}
                      </h3>
                      <p className="text-[14px] text-[var(--text-secondary)] line-clamp-3 mb-4 leading-relaxed">
                        {term.definition}
                      </p>
                    </div>
                    
                    <div>
                      <Link 
                        href={`/glosario/${term.slug}`}
                        className="link-arrow text-[14px] font-medium min-h-[44px] inline-flex items-center gap-1.5"
                      >
                        Leer definición completa →
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>

        {/* AdBanner inferior */}
        <div className="mt-12">
          <AdBanner variant="inline" />
        </div>

      </div>
    </main>
  );
}
