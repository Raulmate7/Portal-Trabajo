import { Metadata } from 'next';
import Link from 'next/link';
import { LEGAL_CONFIG } from '@/lib/legalConfig';

export const metadata: Metadata = {
  title: 'Información del Rastreador (PortalEmpleoITBot) | Portal Trabajo IT',
  description:
    'Información técnica y canal de exclusión (opt-out) para el bot indexador PortalEmpleoITBot conforme a la Directiva (UE) 2019/790 (TDM).',
  robots: { index: true, follow: true },
};

export default function BotInfoPage() {
  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] py-12 px-4 sm:px-6">
      <div className="max-w-3xl mx-auto ledger-card p-8 space-y-6">
        <div className="space-y-2 border-b border-[var(--border-subtle)] pb-4">
          <h1 className="text-2xl font-medium text-[var(--text-primary)]">
            Información sobre PortalEmpleoITBot / PortalTrabajoITBot
          </h1>
          <p className="text-[14px] text-[var(--text-secondary)]">
            Agente técnico de agregación de metadatos de empleo tecnológico · {LEGAL_CONFIG.brandName}
          </p>
        </div>

        <section className="space-y-2 text-[15px] text-[var(--text-secondary)] leading-[1.7]">
          <h2 className="text-base font-medium text-[var(--text-primary)]">1. Finalidad y alcance</h2>
          <p>
            <strong>PortalEmpleoITBot/1.0</strong> recopila exclusivamente metadatos factuales mínimos
            de vacantes tecnológicas (título, empresa, ubicación, rango salarial público y enlace
            directo a la fuente original) respetando estrictamente <code>robots.txt</code> y las
            cabeceras de reserva TDM (<code>TDM-Reservation: 1</code>) conforme al artículo 4.3 de
            la Directiva (UE) 2019/790.
          </p>
        </section>

        <section className="space-y-2 text-[15px] text-[var(--text-secondary)] leading-[1.7]">
          <h2 className="text-base font-medium text-[var(--text-primary)]">2. Cómo excluir un dominio (Opt-out inmediato)</h2>
          <pre className="bg-[var(--bg-inverse)] text-white p-4 rounded-lg font-mono text-[13px] overflow-x-auto">
{`User-agent: PortalEmpleoITBot
Disallow: /

User-agent: PortalTrabajoITBot
Disallow: /`}
          </pre>
          <p>
            También puedes solicitar la retirada inmediata o exclusión permanente escribiendo a{' '}
            <a href={`mailto:${LEGAL_CONFIG.email}`} className="text-[var(--accent-primary)] underline">
              {LEGAL_CONFIG.email}
            </a>
            .
          </p>
        </section>

        <div className="pt-4 border-t border-[var(--border-subtle)] text-[14px] text-[var(--text-muted)] flex gap-4">
          <Link href="/aviso-legal" className="hover:underline min-h-[44px] inline-flex items-center">Aviso Legal</Link>
          <Link href="/privacy" className="hover:underline min-h-[44px] inline-flex items-center">Política de Privacidad</Link>
        </div>
      </div>
    </main>
  );
}
