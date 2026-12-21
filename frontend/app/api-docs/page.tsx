import { Metadata } from 'next';
import Link from 'next/link';
import AdBanner from '@/components/AdBanner';
import ApiPlayground from '@/components/ApiPlayground';
import Breadcrumbs from '@/components/Breadcrumbs';
import StickyDesktopAd from '@/components/StickyDesktopAd';
import { BASE_URL } from '@/lib/constants';

export const revalidate = 86400;

export const metadata: Metadata = {
  title: 'Documentación de API Pública REST — Portal Trabajo IT',
  description:
    'Documentación oficial de la API pública REST de Portal Trabajo IT: salarios en España, métricas por Comunidad Autónoma, conteo de vacantes y widget embebible.',
  alternates: {
    canonical: `${BASE_URL}/api-docs`,
  },
  openGraph: {
    title: 'API Pública REST IT | Portal Trabajo IT',
    description:
      'Endpoints públicos gratuitos con CORS habilitado y especificación OpenAPI 3.1.',
    url: `${BASE_URL}/api-docs`,
  },
};

interface EndpointDoc {
  method: string;
  path: string;
  sampleQuery: string;
  description: string;
  params: Array<{ name: string; type: string; desc: string }>;
  responseExample: string;
}

const ENDPOINTS: EndpointDoc[] = [
  {
    method: 'GET',
    path: '/api/salarios',
    sampleQuery: '?tech=python&location=madrid&experience=senior',
    description:
      'Devuelve estadísticas salariales en EUR brutos anuales (media, mediana, percentiles P25 y P75) filtradas por tecnología, ubicación y experiencia.',
    params: [
      { name: 'tech', type: 'string', desc: 'Tecnología o stack (ej. python, react, aws, node).' },
      { name: 'location', type: 'string', desc: 'Ciudad o modalidad (ej. madrid, barcelona, remoto). Acepta alias ?city=.' },
      { name: 'experience', type: 'string', desc: 'Nivel de experiencia opcional (junior o senior).' },
    ],
    responseExample: `{
  "count": 84,
  "average": 54200,
  "median": 52000,
  "min": 36000,
  "max": 85000,
  "p25": 45000,
  "p75": 62000
}`,
  },
  {
    method: 'GET',
    path: '/api/widget/vacantes-count',
    sampleQuery: '',
    description:
      'Devuelve el número actualizado de vacantes IT activas agrupadas en las 5 tecnologías principales para badges e integraciones ligeras.',
    params: [],
    responseExample: `{
  "python": 312,
  "react": 248,
  "nodejs": 185,
  "java": 420,
  "devops": 194
}`,
  },
  {
    method: 'GET',
    path: '/api/stats/ccaa',
    sampleQuery: '',
    description:
      'Devuelve el número de vacantes activas y el salario medio anual por Comunidad Autónoma en España.',
    params: [],
    responseExample: `{
  "updatedAt": "2026-12-15T10:00:00.000Z",
  "totalActiveJobs": 2140,
  "regions": [
    {
      "name": "Comunidad de Madrid",
      "code": "MD",
      "activeJobs": 890,
      "averageAnnualSalaryEur": 46500
    }
  ]
}`,
  },
  {
    method: 'GET',
    path: '/api/widget',
    sampleQuery: '?tech=python&city=madrid&theme=light&format=json',
    description:
      'Sirve un widget HTML autosuficiente para iframe (por defecto) o un JSON estructurado con las 5 últimas ofertas activas moderadas.',
    params: [
      { name: 'tech', type: 'string', desc: 'Slug de tecnología (ej. python, react, aws) o "all".' },
      { name: 'city', type: 'string', desc: 'Slug de ciudad (ej. madrid, barcelona, remoto) o "all".' },
      { name: 'theme', type: 'light | dark', desc: 'Tema visual del iframe (por defecto light).' },
      { name: 'mode', type: 'full | compact', desc: 'Altura completa (5 vacantes) o compacta (2 vacantes).' },
      { name: 'format', type: 'html | json', desc: 'Devuelve documento HTML seguro para iframe o payload JSON.' },
    ],
    responseExample: `{
  "tech": "python",
  "techLabel": "Python",
  "city": "madrid",
  "cityLabel": "Madrid",
  "count": 124,
  "jobs": [
    {
      "id": 9123,
      "slug": "senior-python-engineer-madrid-9123",
      "title": "Senior Python Engineer",
      "company": "Empresa IT",
      "location": "Madrid",
      "salaryText": "55.000€",
      "isRemote": false,
      "url": "https://portalempleoit.com/job/senior-python-engineer-madrid-9123?utm_source=widget&utm_medium=iframe"
    }
  ]
}`,
  },
];

export default function ApiDocsPage() {
  return (
    <main className="min-h-screen bg-[var(--bg-primary)] text-[var(--text-primary)] py-10 px-4 sm:px-6 lg:px-8">
      <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-3 gap-8 items-start">
        <div className="lg:col-span-2 space-y-8">
          <Breadcrumbs
            items={[
              { label: 'Inicio', href: '/' },
              { label: 'API Docs' },
            ]}
          />

          <header className="space-y-3">
            <span className="font-mono text-xs font-semibold uppercase tracking-wider text-[var(--accent-primary)]">
              Open Data &amp; Developer Platform
            </span>
            <h1 className="text-3xl md:text-4xl font-medium tracking-[-0.025em] leading-tight text-[var(--text-primary)]">
              API Pública REST de Empleo IT
            </h1>
            <p className="text-[15px] text-[var(--text-secondary)] leading-relaxed">
              Todos los endpoints listados a continuación admiten cabeceras CORS (<code className="font-mono text-xs">Access-Control-Allow-Origin: *</code>) y respuestas cacheadas para integraciones, blogs y estudios de mercado.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <a
                href="/api-docs/openapi.json"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold border border-[var(--border-default)] hover:border-[var(--accent-primary)] text-[var(--text-primary)]"
              >
                Descargar OpenAPI 3.1 (JSON) ↗
              </a>
              <Link
                href="/herramientas/widget-empleo"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[var(--bg-secondary)] border border-[var(--border-subtle)] text-[var(--accent-primary)]"
              >
                Generador visual de Widget →
              </Link>
            </div>
          </header>

          <div className="space-y-6">
            {ENDPOINTS.map((ep) => (
              <div key={ep.path} className="ledger-card p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="px-2.5 py-1 rounded bg-[var(--accent-primary)] text-[var(--accent-ink)] font-mono text-xs font-bold">
                      {ep.method}
                    </span>
                    <code className="font-mono text-base font-semibold text-[var(--text-primary)]">
                      {ep.path}
                    </code>
                  </div>
                </div>

                <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed">
                  {ep.description}
                </p>

                {ep.params.length > 0 && (
                  <div className="space-y-2">
                    <span className="text-[13px] font-medium text-[var(--text-primary)] block">
                      Parámetros query:
                    </span>
                    <ul className="space-y-1.5 text-[13px] text-[var(--text-secondary)]">
                      {ep.params.map((p) => (
                        <li key={p.name} className="flex flex-wrap gap-1.5 items-baseline">
                          <code className="font-mono font-semibold text-[var(--text-primary)]">{p.name}</code>
                          <span className="text-[var(--text-muted)] font-mono text-[13px]">({p.type})</span>
                          <span>— {p.desc}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="space-y-1.5 pt-2">
                  <span className="text-[13px] font-medium text-[var(--text-primary)]">Respuesta de ejemplo (200 OK):</span>
                  <pre className="p-3 bg-[var(--bg-inverse)] text-[var(--status-emerald)] font-mono text-[13px] rounded-lg overflow-x-auto">
                    {ep.responseExample}
                  </pre>
                </div>

                <ApiPlayground path={ep.path} sampleQuery={ep.sampleQuery} />
              </div>
            ))}
          </div>

          <AdBanner variant="multiplex" />
        </div>

        {/* Sidebar */}
        <aside className="lg:col-span-1 space-y-6">
          <div className="ledger-card p-5 space-y-3">
            <h3 className="text-[15px] font-medium text-[var(--text-primary)]">Rate Limits &amp; Autenticación</h3>
            <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed">
              Los endpoints públicos de lectura permiten uso sin clave sujeto a límite por IP (hasta 30 peticiones/minuto según endpoint). Si necesitas un volumen mayor o acceso programático dedicado para tu empresa, solicita una API Key.
            </p>
            <Link href="/contacto" className="link-arrow text-[14px] font-medium inline-flex items-center min-h-[44px]">
              Solicitar API Key Empresarial &rarr;
            </Link>
          </div>

          <div className="sticky top-24">
            <AdBanner variant="sidebar" />
          </div>
        </aside>
      </div>
      <StickyDesktopAd />
    </main>
  );
}
