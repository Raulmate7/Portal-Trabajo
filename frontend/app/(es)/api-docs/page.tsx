import { Metadata } from 'next';
import Link from 'next/link';
import AdBanner from '@/components/AdBanner';
import ApiPlayground from '@/components/ApiPlayground';
import Breadcrumbs from '@/components/Breadcrumbs';
import StickyDesktopAd from '@/components/StickyDesktopAd';
import { PUBLIC_API_ENDPOINTS } from '@/lib/apiSpec';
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

const ENDPOINTS = PUBLIC_API_ENDPOINTS;

export default function ApiDocsPage() {
  return (
    <main className="min-h-screen bg-[var(--bg-primary)] text-[var(--text-primary)] pt-[calc(var(--nav)+24px)] pb-12 px-4 sm:px-6 lg:px-8">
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
