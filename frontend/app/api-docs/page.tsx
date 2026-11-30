import { Metadata } from 'next';
import Link from 'next/link';
import AdBanner from '@/components/AdBanner';
import Breadcrumbs from '@/components/Breadcrumbs';
import StickyDesktopAd from '@/components/StickyDesktopAd';
import { BASE_URL } from '@/lib/constants';

export const revalidate = 86400; // 24h

export const metadata: Metadata = {
  title: 'Documentación de API Pública REST v1 | Portal Trabajo IT',
  description: 'Documentación oficial de la API pública REST de Portal Trabajo IT para desarrolladores. Consulta endpoints de vacantes, salarios y agregados.',
  alternates: {
    canonical: `${BASE_URL}/api-docs`,
  },
  openGraph: {
    title: 'API Pública REST IT | Portal Trabajo IT',
    description: 'Endpoints REST documentados para desarrolladores e integraciones de empleo.',
    url: `${BASE_URL}/api-docs`,
  }
};

const ENDPOINTS = [
  {
    method: 'GET',
    path: '/api/v1/jobs',
    description: 'Obtiene una lista paginada de ofertas activas con filtros opcionales por tecnología y ubicación.',
    params: [
      { name: 'tech', type: 'string', desc: 'Filtro por tecnología (ej: python, react, aws)' },
      { name: 'city', type: 'string', desc: 'Filtro por ciudad o remoto (ej: madrid, barcelona, remoto)' },
      { name: 'limit', type: 'integer', desc: 'Número máximo de resultados (1-100, default: 20)' },
      { name: 'page', type: 'integer', desc: 'Número de página (default: 1)' }
    ],
    responseExample: `{
  "total": 142,
  "page": 1,
  "limit": 20,
  "data": [
    {
      "id": "job-1024",
      "title": "Desarrollador Senior Python (FastAPI)",
      "company": "TechCorp",
      "location": "Madrid",
      "salary": "45.000€ - 55.000€",
      "url": "https://portalempleoit.com/job/desarrollador-senior-python-madrid-1024"
    }
  ]
}`
  },
  {
    method: 'GET',
    path: '/api/v1/salaries',
    description: 'Devuelve datos salariales agregados y estadísticas por tecnología y nivel de experiencia.',
    params: [
      { name: 'tech', type: 'string', desc: 'Clave de tecnología' },
      { name: 'level', type: 'string', desc: 'Nivel: junior, mid, senior' }
    ],
    responseExample: `{
  "technology": "Python",
  "level": "Senior",
  "averageSalary": 52000,
  "medianSalary": 50000,
  "currency": "EUR",
  "sampleSize": 85
}`
  }
];

export default function ApiDocsPage() {
  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] pb-16">
      {/* Hero Header */}
      <div className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] py-12 px-4">
        <div className="wrap">
          <span className="inline-flex items-center px-3 py-1 rounded-md bg-[var(--bg-subtle)] border border-[var(--border-subtle)] font-mono text-[13px] font-medium text-[var(--accent-primary)] uppercase tracking-[0.04em] mb-4">
            REST API v1.0 para Desarrolladores
          </span>
          <h1 className="text-3xl md:text-4xl font-medium mb-3 tracking-[-0.025em] leading-tight text-[var(--text-primary)]">
            Documentación de API Pública
          </h1>
          <p className="text-[var(--text-secondary)] text-[17px] max-w-2xl leading-[1.6]">
            Integra fácilmente los datos de empleo y tendencias salariales en tus aplicaciones, agregadores o proyectos personales.
          </p>
        </div>
      </div>

      <div className="wrap pt-6">
        <Breadcrumbs items={[
          { label: 'Inicio', href: '/' },
          { label: 'API Docs' }
        ]} />
      </div>

      <div className="wrap py-8 grid grid-cols-1 lg:grid-cols-3 gap-8">
        
        {/* Main Column */}
        <div className="lg:col-span-2 space-y-8">
          <AdBanner variant="inline" />

          {/* Intro Card */}
          <div className="ledger-card p-6 space-y-3">
            <h2 className="text-lg font-medium text-[var(--text-primary)]">Guía de Inicio Rápido</h2>
            <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed">
              La API REST de Portal Trabajo IT es gratuita para consultas públicas. Todos los endpoints devuelven objetos JSON formateados en UTF-8 y admiten cabeceras CORS.
            </p>
            <div className="p-3 bg-[var(--bg-inverse)] text-[var(--status-emerald)] font-mono text-[13px] rounded-lg">
              Base URL: {BASE_URL}
            </div>
          </div>

          {/* Endpoints */}
          <div className="space-y-6">
            <h2 className="text-xl font-medium text-[var(--text-primary)]">
              Endpoints Disponibles
            </h2>

            {ENDPOINTS.map((ep, idx) => (
              <div key={idx} className="ledger-card p-6 space-y-4">
                <div className="flex items-center gap-3">
                  <span className="px-2.5 py-1 bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] font-mono font-medium text-[13px] rounded">
                    {ep.method}
                  </span>
                  <code className="text-[15px] font-medium text-[var(--text-primary)] font-mono">{ep.path}</code>
                </div>

                <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed">{ep.description}</p>

                {ep.params.length > 0 && (
                  <div className="space-y-2 pt-2 border-t border-[var(--border-subtle)]">
                    <span className="text-[13px] font-medium text-[var(--text-primary)]">Parámetros de consulta (Query Params):</span>
                    <ul className="space-y-1.5">
                      {ep.params.map((p, pIdx) => (
                        <li key={pIdx} className="text-[14px] text-[var(--text-secondary)] flex flex-wrap items-center gap-2">
                          <code className="bg-[var(--bg-subtle)] px-2 py-0.5 rounded text-[var(--accent-primary)] font-mono text-[13px]">{p.name}</code>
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
              El nivel público gratuito permite hasta 100 peticiones por día por dirección IP. Si necesitas un volumen mayor o acceso sin límites para tu empresa, puedes solicitar una API Key.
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
