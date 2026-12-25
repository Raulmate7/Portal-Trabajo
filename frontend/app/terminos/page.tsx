import Breadcrumbs from "@/components/Breadcrumbs";
import ProtectedLegalDisclosure from "@/components/ProtectedLegalDisclosure";
import { Metadata } from "next";
import Link from "next/link";
import { encodeLegalValue, LEGAL_CONFIG } from "@/lib/legalConfig";

export const metadata: Metadata = {
  title: "Términos y Condiciones Generales de Contratación",
  description: "Términos del servicio, condiciones de contratación de publicaciones para empresas, planes premium y desistimiento en Portal Trabajo IT.",
  alternates: {
    canonical: "/terminos",
  },
  robots: {
    index: false,
    follow: true,
    noarchive: true,
    nosnippet: true,
  },
};

export default function TerminosPage() {
  const breadcrumbItems = [
    { label: "Inicio", href: "/" },
    { label: "Términos y Condiciones" }
  ];

  const { owner: legalOwner, nif: legalNif, address: legalAddress, email: legalEmail, registry: legalRegistry, domain } = LEGAL_CONFIG;

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] py-10 px-4 sm:px-6 lg:px-8">
      <div className="max-w-4xl mx-auto">
        <Breadcrumbs items={breadcrumbItems} />

        <div className="ledger-card p-6 sm:p-10 space-y-6 text-[var(--text-secondary)] text-[15px] leading-[1.7] mt-4">
          <header className="border-b border-[var(--border-subtle)] pb-5">
            <h1 className="text-3xl font-medium text-[var(--text-primary)] tracking-[-0.025em] mb-2">
              Términos y Condiciones Generales de Contratación
            </h1>
            <p className="text-[14px] text-[var(--text-muted)]">
              Regulación aplicable a los servicios digitales, metabuscador, suscripciones de candidatos y contratación de publicaciones empresariales en Portal Trabajo IT (TRLGDCU, LSSI-CE y Ley 15/2022).
            </p>
            <p className="font-mono text-[13px] text-[var(--accent-primary)] font-medium mt-1.5">
              Última actualización: Diciembre de 2026.
            </p>
          </header>

          <section className="space-y-3">
            <h2 className="text-lg font-medium text-[var(--text-primary)]">1. Objeto y Datos del Prestador</h2>
            <p>
              Las presentes Condiciones Generales regulan el acceso, uso y contratación de los servicios prestados a través del sitio web <strong>{domain}</strong> por su titular:
            </p>
            <ul className="list-disc pl-5 space-y-1 text-[13px] sm:text-sm">
              <li><strong>Titular:</strong> {legalOwner}</li>
              <li><strong>Correo Electrónico:</strong> {legalEmail}</li>
            </ul>
            <ProtectedLegalDisclosure
              encodedNif={encodeLegalValue(legalNif)}
              encodedAddress={encodeLegalValue(legalAddress)}
              registry={legalRegistry}
            />
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-medium text-[var(--text-primary)]">2. Servicios para Candidatos y Profesionales IT</h2>
            <p>
              El acceso al buscador de empleo, visualización de vacantes, calculadora salarial y guías de carrera es completamente <strong>gratuito e incondicional</strong> para los usuarios particulares.
            </p>
            <p>
              El servicio voluntario de <strong>Candidato Premium</strong> permite el acceso a recomendaciones exclusivas y priorización en ofertas mediante suscripción mensual (4,99 €/mes, IVA incluido). El usuario puede cancelar la suscripción en cualquier momento sin penalización ni permanencia desde su correo de confirmación o escribiendo a <strong>{legalEmail}</strong>.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-medium text-[var(--text-primary)]">3. Contratación de Publicaciones y Patrocinios para Empresas (B2B)</h2>
            <p>
              Las empresas, consultoras y agencias de selección pueden contratar planes de difusión destacados (Básico, Pro o Enterprise), <strong>packs de créditos B2B (<code>recruiter_credits</code>)</strong>, patrocinios de newsletter y banners <strong>Display recurrentes (79 €/mes + IVA, cancelables en cualquier momento antes de la siguiente renovación)</strong>. Los pagos se procesan mediante <strong>Stripe Payments Europe, Ltd.</strong> o <strong>PayPal (Europe) S.à r.l. et Cie, S.C.A.</strong> Los precios B2B se indican sin IVA (+21% legal aplicable) y se expide factura reglamentaria con arreglo al RD 1619/2012.
            </p>
            <p>
              Los créditos adquiridos en packs B2B tienen una validez de <strong>12 meses</strong> desde su compra y pueden canjearse por vacantes destacadas desde el panel de empresa; en caso de reembolso o disputa de pago, los créditos no usados y las vacantes asociadas quedan revocados automáticamente.
            </p>
            <p>
              Toda empresa contratante garantiza bajo su responsabilidad que la oferta de empleo es veraz, se ajusta a la legislación laboral y <strong>no contiene criterios discriminatorios</strong> prohibidos por la Ley 15/2022 o la Directiva (UE) 2023/970 de Transparencia Salarial.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-medium text-[var(--text-primary)]">4. Excepción al Derecho de Desistimiento (Art. 103.m TRLGDCU)</h2>
            <p>
              En la adquisición de contenidos digitales sin soporte material (tales como el Informe de Mercado IT descargable de forma inmediata) o servicios cuya ejecución comienza instantáneamente con el previo consentimiento expreso del comprador, no será de aplicación el derecho de desistimiento de 14 días conforme al Art. 103 letra m) del TRLGDCU.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-medium text-[var(--text-primary)]">5. Resolución de Litigios y Jurisdicción</h2>
            <p>
              Para consultar el clausulado completo de intermediación neutral, protocolo de retirada DSA o propiedad intelectual, puedes remitirte a nuestro{" "}
              <Link href="/aviso-legal" className="text-[var(--accent-primary)] font-medium underline">
                Aviso Legal
              </Link>.
            </p>
            <p>
              <strong>Resolución extrajudicial de litigios de consumo (Ley 7/2017 y Directiva 2013/11/UE):</strong> Tras la clausura de la antigua plataforma europea ODR dispuesta por el Reglamento (UE) 2024/3228, puedes dirigir cualquier reclamación directa a nuestro servicio de atención en <strong>{legalEmail}</strong> (con respuesta en un plazo máximo de 15 días), así como acudir a las Juntas Arbitrales de Consumo competentes en España o a las entidades acreditadas de resolución alternativa de litigios en materia de consumo conforme a la Ley 7/2017.
            </p>
          </section>
        </div>
      </div>
    </main>
  );
}

