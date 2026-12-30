import Breadcrumbs from "@/components/Breadcrumbs";
import ProtectedLegalDisclosure from "@/components/ProtectedLegalDisclosure";
import { BASE_URL } from "@/lib/constants";
import { encodeLegalValue, LEGAL_CONFIG } from "@/lib/legalConfig";
import { Metadata } from "next";
import Link from "next/link";

type Props = {
  searchParams?: Promise<{ [key: string]: string | string[] | undefined }>;
};

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const resolvedSearch = searchParams ? await searchParams : {};
  const hasParams = Object.keys(resolvedSearch).some((k) => {
    const val = resolvedSearch[k];
    return typeof val === 'string' ? val.trim().length > 0 : Array.isArray(val) && val.length > 0;
  });

  return {
    title: 'Contacto',
    description: 'Ponte en contacto con el equipo de Portal Trabajo IT para sugerencias, soporte o publicidad.',
    alternates: {
      canonical: `${BASE_URL}/contacto`,
    },
    ...(hasParams ? { robots: { index: false, follow: false } } : {}),
  };
}

export default async function ContactoPage({ searchParams }: Props) {
  const resolvedSearch = searchParams ? await searchParams : {};
  const motivo = typeof resolvedSearch.motivo === 'string' ? resolvedSearch.motivo : '';
  const rawJobId = typeof resolvedSearch.job_id === 'string' ? resolvedSearch.job_id.trim() : '';
  const jobIdParam = /^[0-9a-f-]{1,64}$/i.test(rawJobId) ? rawJobId : rawJobId.replace(/[^0-9]/g, '').slice(0, 64);
  const isEnglish = resolvedSearch.lang === 'en';
  const isDsaWithdrawal = motivo === 'retirada-dsa';

  const breadcrumbItems = [
    { label: isEnglish ? 'Home' : 'Inicio', href: isEnglish ? '/en' : '/' },
    { label: isEnglish ? 'Contact' : 'Contacto' }
  ];

  const dsaSubject = jobIdParam
    ? `[Retirada de oferta verificada] ID: ${jobIdParam}`
    : '[Retirada de oferta verificada]';
  const dsaMailtoHref = `mailto:${LEGAL_CONFIG.email}?subject=${encodeURIComponent(dsaSubject)}`;

  return (
    <div className="container mx-auto px-4 py-8 pt-[calc(var(--nav)+24px)] max-w-3xl">
      <Breadcrumbs items={breadcrumbItems} />

      <h1 className="text-3xl md:text-4xl font-extrabold text-[var(--text-primary)] mb-6 tracking-tight">
        {isEnglish ? 'Contact Us' : 'Contacta con Nosotros'}
      </h1>

      {isDsaWithdrawal && (
        <div className="mb-6 p-5 rounded-[var(--r-lg)] bg-[var(--status-amber-tint)] border border-[var(--border-featured)] space-y-2.5 text-[14px] text-[var(--text-primary)]">
          <p className="font-medium m-0">
            {isEnglish
              ? `Verified listing removal / update request (DSA Art. 16)${jobIdParam ? ` · Job ID #${jobIdParam}` : ''}`
              : `Solicitud de retirada o actualización verificada (Reglamento UE 2022/2065 - DSA)${jobIdParam ? ` · Oferta #${jobIdParam}` : ''}`}
          </p>
          <p className="text-[var(--text-secondary)] m-0 leading-relaxed">
            {isEnglish
              ? `To process de-indexing from your company domain, write to ${LEGAL_CONFIG.email} including the job ID, your corporate email, and the reason (filled position or aggregator opt-out).`
              : 'Para tramitar la desindexación o actualización desde tu dominio corporativo oficial, escribe a '}
            {!isEnglish && (
              <>
                <code className="font-mono text-[13px] px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] select-all">
                  {LEGAL_CONFIG.email}
                </code>
                {' indicando el ID de la oferta'}
                {jobIdParam ? ` (#${jobIdParam})` : ''}
                {', tu correo corporativo y el motivo (puesto cubierto o exclusión).'}
              </>
            )}
          </p>
          <a
            href={dsaMailtoHref}
            className="inline-flex items-center text-[13px] font-medium text-[var(--accent-primary)] underline"
          >
            {isEnglish ? 'Open email client with prefilled subject →' : 'Abrir tu cliente de correo con asunto preconfigurado →'}
          </a>
        </div>
      )}

      <div className="ledger-card p-6 md:p-8 space-y-6 text-[var(--text-secondary)]">
        <p className="text-sm md:text-base leading-relaxed">
          ¿Tienes alguna duda, sugerencia o propuesta de colaboración? ¿Quieres anunciar las ofertas de tu empresa en el portal? Estaremos encantados de atenderte.
        </p>

        {/* Contact Info Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 my-6">
          <div className="p-5 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] flex flex-col justify-center">
            <span className="font-mono text-[13px] uppercase tracking-[0.04em] text-[var(--text-muted)] mb-1.5">Correo Electrónico</span>
            <a
              href={`mailto:${LEGAL_CONFIG.email}`}
              className="text-[var(--accent-primary)] hover:underline font-medium text-[15px] break-all min-h-[44px] flex items-center"
            >
              {LEGAL_CONFIG.email}
            </a>
            <span className="text-[13px] text-[var(--text-muted)] mt-1">Respondemos en menos de 24 horas laborables</span>
          </div>

          <div className="p-5 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] flex flex-col justify-center">
            <span className="font-mono text-[13px] uppercase tracking-[0.04em] text-[var(--text-muted)] mb-1.5">Canal de Telegram</span>
            <a
              href="https://t.me/PortalDeTrabajo"
              target="_blank"
              rel="noopener noreferrer"
              className="text-[var(--accent-primary)] hover:underline font-medium text-[15px] min-h-[44px] flex items-center"
            >
              @PortalDeTrabajo
            </a>
            <span className="text-[13px] text-[var(--text-muted)] mt-1">Únete a nuestra comunidad activa</span>
          </div>
        </div>

        {/* Content Guidelines info */}
        <div className="border-t border-[var(--border-subtle)] pt-6">
          <h3 className="font-medium text-[var(--text-primary)] text-[15px] mb-2">Para Empresas y Reclutadores</h3>
          <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed">
            Si deseas patrocinar una oferta de empleo para posicionarla en la parte superior del portal y recibir máxima visibilidad ante candidatos cualificados, puedes hacerlo directamente desde nuestra sección de <Link href="/publicar-oferta" className="text-[var(--accent-primary)] hover:underline font-medium">Publicar Oferta</Link>. Para planes personalizados de contratación de volumen, escríbenos un correo a la dirección de arriba.
          </p>
        </div>

        {/* Cláusula Informativa de Protección de Datos (RGPD Art. 13) */}
        <div className="border-t border-[var(--border-subtle)] pt-6">
          <div className="p-4 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[13px] text-[var(--text-secondary)] space-y-1.5 leading-relaxed">
            <h4 className="font-medium text-[var(--text-primary)] text-[13px]">
              Información Básica sobre Protección de Datos (RGPD / LOPDGDD)
            </h4>
            <div>
              <p>
                <strong>Responsable:</strong> {LEGAL_CONFIG.owner} ({LEGAL_CONFIG.email}).
              </p>
              <ProtectedLegalDisclosure
                encodedNif={encodeLegalValue(LEGAL_CONFIG.nif)}
                encodedAddress={encodeLegalValue(LEGAL_CONFIG.address)}
                summaryLabel="Ver datos identificativos completos (LSSI-CE Art. 10)"
                compact
              />
            </div>
            <p>
              <strong>Finalidad:</strong> Atender y resolver tus consultas, propuestas de colaboración, solicitudes comerciales o incidencias remitidas por correo electrónico.
            </p>
            <p>
              <strong>Legitimación:</strong> Tu consentimiento al remitir voluntariamente la consulta y el interés legítimo en atender las comunicaciones recibidas (Art. 6.1.a y 6.1.f RGPD).
            </p>
            <p>
              <strong>Destinatarios:</strong> No se cederán datos a terceros salvo imperativo legal o soporte técnico directo del servidor de correo.
            </p>
            <p>
              <strong>Plazo de conservación:</strong> Los datos se conservarán durante el tiempo indispensable para atender tu solicitud y cumplir con las responsabilidades legales aplicables.
            </p>
            <p>
              <strong>Derechos:</strong> Tienes derecho a acceder, rectificar, limitar y suprimir tus datos solicitándolo a través del propio correo de contacto o consultando nuestra{' '}
              <Link href="/privacy" className="text-[var(--accent-primary)] underline font-medium">
                Política de Privacidad
              </Link>.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
