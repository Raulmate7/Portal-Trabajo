import { Metadata } from 'next';
import Link from 'next/link';
import { BASE_URL , safeJsonLdString } from '@/lib/constants';
import Breadcrumbs from '@/components/Breadcrumbs';
import AdBanner from '@/components/AdBanner';

export const revalidate = 86400; // Cache 24h

export const metadata: Metadata = {
  title: 'Directorio de Comparativas Tech y Salarios | Portal Trabajo IT',
  description: 'Compara salarios, demanda laboral, teletrabajo y futuro profesional entre los principales lenguajes de programación, frameworks, herramientas cloud y ciudades de España.',
  alternates: {
    canonical: `${BASE_URL}/comparar`,
  },
  openGraph: {
    title: 'Directorio de Comparativas Tecnológicas y Geográficas | Portal Trabajo',
    description: 'Compara tecnologías (React vs Angular, Python vs Java) y ciudades (Madrid vs Barcelona) en volumen de empleo y salarios brutos.',
    url: `${BASE_URL}/comparar`,
    images: [
      {
        url: `${BASE_URL}/og-image.png`,
        width: 1200,
        height: 630,
        alt: 'Directorio de Comparativas Tech',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Directorio de Comparativas Tech y Salarios | Portal Trabajo IT',
    description: 'Compara lenguajes, frameworks y ciudades en ofertas reales de empleo.',
    images: [`${BASE_URL}/og-image.png`],
  },
};

const COMPARISONS_DATA = [
  // Frameworks Frontend & Web
  { slug: 'react-vs-angular', title: 'React vs Angular', category: 'Frontend', desc: 'Comparativa de empleo, salarios y ofertas de trabajo entre React y Angular en España.' },
  { slug: 'vue-vs-react', title: 'Vue vs React', category: 'Frontend', desc: 'Análisis de demanda laboral y flexibilidad remota para desarrolladores Vue y React.' },
  { slug: 'react-vs-vue', title: 'React vs Vue', category: 'Frontend', desc: 'Comparación retributiva y cuota de mercado laboral en España.' },
  { slug: 'vue-vs-angular', title: 'Vue vs Angular', category: 'Frontend', desc: 'Ecosistema de ofertas de empleo y curva de adopción corporativa.' },
  { slug: 'nextjs-vs-react', title: 'Next.js vs React', category: 'Frontend', desc: 'La evolución del desarrollo web en ofertas de trabajo Fullstack.' },

  // Backend & Lenguajes
  { slug: 'python-vs-java', title: 'Python vs Java', category: 'Backend', desc: 'Dos gigantes del backend: salarios de referencia y volumen de contratación.' },
  { slug: 'javascript-vs-typescript', title: 'JavaScript vs TypeScript', category: 'Backend & Frontend', desc: 'La transición al tipado fuerte en ofertas de empleo en España.' },
  { slug: 'node-vs-python', title: 'Node.js vs Python', category: 'Backend', desc: 'Rendimiento en contrataciones de startups y empresas consolidadas.' },
  { slug: 'go-vs-rust', title: 'Go vs Rust', category: 'Sistemas & Backend', desc: 'Los lenguajes modernos de mayor proyección salarial y demanda.' },
  { slug: 'php-vs-node', title: 'PHP vs Node.js', category: 'Backend', desc: 'Comparativa de sueldos y ofertas activas en desarrollo backend.' },
  { slug: 'csharp-vs-java', title: 'C# (.NET) vs Java', category: 'Enterprise', desc: 'Los dos pilares del desarrollo empresarial corporativo en España.' },
  { slug: 'java-vs-kotlin', title: 'Java vs Kotlin', category: 'Backend & Mobile', desc: 'Evolución en desarrollo backend Spring Boot y aplicaciones Android.' },
  { slug: 'php-vs-laravel', title: 'PHP vs Laravel', category: 'Backend', desc: 'Ofertas de empleo y salarios en el ecosistema web PHP.' },
  { slug: 'elixir-vs-ruby', title: 'Elixir vs Ruby', category: 'Backend', desc: 'Comparativa de tecnologías funcionales y salarios de nicho.' },
  { slug: 'scala-vs-java', title: 'Scala vs Java', category: 'Big Data & Backend', desc: 'Retribución media en perfiles de datos e infraestructura masiva.' },

  // Cloud, DevOps & Infraestructura
  { slug: 'aws-vs-kubernetes', title: 'AWS vs Kubernetes', category: 'Cloud & DevOps', desc: 'Demanda de perfiles Cloud Architect y DevOps Engineer.' },
  { slug: 'docker-vs-kubernetes', title: 'Docker vs Kubernetes', category: 'DevOps', desc: 'Contenedores y orquestación en vacantes de empleo IT.' },
  { slug: 'aws-vs-azure', title: 'AWS vs Microsoft Azure', category: 'Cloud', desc: 'La batalla de los proveedores cloud en puestos de infraestructura.' },
  { slug: 'devops-vs-sre', title: 'DevOps vs SRE', titleAlt: 'Site Reliability Engineering', category: 'DevOps', desc: 'Comparativa entre dos de los roles mejor pagados de la industria tech.' },
  { slug: 'terraform-vs-ansible', title: 'Terraform vs Ansible', category: 'DevOps', desc: 'Infraestructura como código (IaC) y automatización en vacantes activas.' },

  // Móvil & Multiplataforma
  { slug: 'react-native-vs-flutter', title: 'React Native vs Flutter', category: 'Mobile', desc: 'Desarrollo móvil multiplataforma: sueldos y cuota de empleo.' },
  { slug: 'kotlin-vs-swift', title: 'Kotlin (Android) vs Swift (iOS)', category: 'Mobile', desc: 'Comparación entre el mercado nativo de Android e iOS en España.' },

  // Bases de Datos & Data
  { slug: 'sql-vs-nosql', title: 'SQL vs NoSQL', category: 'Data', desc: 'Bases de datos relacionales frente a documentos en puestos de empleo.' },
  { slug: 'mysql-vs-postgresql', title: 'MySQL vs PostgreSQL', category: 'Data', desc: 'Análisis de demanda en puestos de administradores de bases de datos y backend.' },
  { slug: 'mongodb-vs-postgresql', title: 'MongoDB vs PostgreSQL', category: 'Data', desc: 'Persistencia de datos en startups y empresas tradicionales.' },

  // Geográficas / Hubs de Empleo
  { slug: 'madrid-vs-barcelona', title: 'Madrid vs Barcelona', category: 'Geografía IT', desc: 'Comparativa de los dos principales hubs tecnológicos de España en volumen y salarios.' },
  { slug: 'valencia-vs-malaga', title: 'Valencia vs Málaga', category: 'Geografía IT', desc: 'Los dos grandes polos emergentes de contratación tech en el Mediterráneo.' },
  { slug: 'madrid-vs-remoto', title: 'Madrid vs Teletrabajo Remoto', category: 'Geografía IT', desc: '¿Merece la pena el salario presencial en Madrid frente al trabajo 100% remoto?' },
];

export default function CompararIndexPage() {
  const collectionJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: 'Directorio de Comparativas Tecnológicas y Geográficas IT',
    description: 'Compara salarios, demanda laboral y teletrabajo entre tecnologías y ciudades en España.',
    url: `${BASE_URL}/comparar`,
    mainEntity: {
      '@type': 'ItemList',
      numberOfItems: COMPARISONS_DATA.length,
      itemListElement: COMPARISONS_DATA.map((c, idx) => ({
        '@type': 'ListItem',
        position: idx + 1,
        url: `${BASE_URL}/comparar/${c.slug}`,
        name: c.title
      }))
    }
  };

  const categories = Array.from(new Set(COMPARISONS_DATA.map(c => c.category)));

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] pb-16">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdString(collectionJsonLd) }}
      />

      {/* Cabecera Operativa */}
      <header className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] pt-[calc(var(--nav)+24px)] pb-8">
        <div className="wrap space-y-4">
          <Breadcrumbs items={[
            { label: 'Inicio', href: '/' },
            { label: 'Comparativas' }
          ]} />
          <div className="max-w-3xl space-y-2">
            <span className="font-mono text-[13px] font-medium text-[var(--accent-primary)] block">
              ANÁLISIS COMPARATIVO · ESPAÑA 2026
            </span>
            <h1 className="text-[var(--t-h2)] font-medium leading-[1.08] tracking-[var(--display-tracking)] text-[var(--text-primary)] m-0">
              Directorio de comparativas tech
            </h1>
            <p className="text-[16px] text-[var(--text-secondary)] leading-relaxed m-0">
              Compara salarios reales, demanda de ofertas activas y porcentaje de teletrabajo entre lenguajes, frameworks y ciudades de España.
            </p>
          </div>
        </div>
      </header>

      <div className="wrap py-8 space-y-12">
        <AdBanner variant="inline" />

        {/* Listado por Categorías */}
        {categories.map((category) => {
          const items = COMPARISONS_DATA.filter(c => c.category === category);
          return (
            <section key={category} className="space-y-5">
              <div className="flex items-center gap-4">
                <h2 className="text-[22px] font-medium tracking-[-0.02em] text-[var(--text-primary)] m-0 shrink-0">
                  {category}
                </h2>
                <div className="h-px bg-[var(--border-subtle)] flex-grow" />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {items.map((item) => (
                  <Link
                    key={item.slug}
                    href={`/comparar/${item.slug}`}
                    className="ledger-card ledger-card-interactive p-6 flex flex-col justify-between group"
                  >
                    <div>
                      <span className="font-mono text-[13px] font-medium text-[var(--accent-primary)] bg-[var(--accent-tint)] px-2.5 py-0.5 rounded-[var(--r-sm)] border border-[var(--border-accent)] inline-block mb-3">
                        {item.category}
                      </span>
                      <h3 className="text-[18px] font-medium text-[var(--text-primary)] group-hover:text-[var(--accent-primary)] transition-colors mb-2 mt-0">
                        {item.title}
                      </h3>
                      <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed mb-4 mt-0">
                        {item.desc}
                      </p>
                    </div>

                    <span className="text-[14px] font-medium text-[var(--accent-primary)] inline-flex items-center gap-1">
                      Ver informe comparativo →
                    </span>
                  </Link>
                ))}
              </div>
            </section>
          );
        })}

        <div className="pt-4">
          <AdBanner variant="multiplex" />
        </div>
      </div>
    </main>
  );
}
