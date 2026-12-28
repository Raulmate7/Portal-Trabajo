import Link from "next/link";
import type { Metadata } from "next";
import { encodeLegalValue, LEGAL_CONFIG } from "@/lib/legalConfig";
import CookiePreferencesButton from "@/components/CookiePreferencesButton";
import ProtectedLegalDisclosure from "@/components/ProtectedLegalDisclosure";

export const metadata: Metadata = {
  title: "Política de Privacidad",
  description: "Información legal y transparencia sobre el tratamiento de datos personales en Portal Trabajo IT de acuerdo con el RGPD y la LOPDGDD.",
  alternates: {
    canonical: "/privacy",
  },
  robots: {
    index: false,
    follow: true,
    noarchive: true,
    nosnippet: true,
  },
};

export default function PrivacyPage() {
  const { owner: legalOwner, nif: legalNif, address: legalAddress, email: legalEmail } = LEGAL_CONFIG;

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] py-12 px-4 md:px-8">
      <div className="max-w-3xl mx-auto ledger-card p-8">
        <Link href="/" className="link-arrow mb-6 inline-flex items-center min-h-[44px] font-medium text-[14px]">
          ← Volver al inicio
        </Link>
        
        <h1 className="text-3xl font-medium text-[var(--text-primary)] tracking-[-0.025em] mb-2">Política de Privacidad</h1>
        <p className="text-[var(--text-muted)] mb-8 text-[14px]">Última actualización: Diciembre de 2026 (Adaptada al RGPD y LOPDGDD)</p>
        
        <div className="prose text-[var(--text-secondary)] space-y-6 text-sm leading-relaxed font-sans">
          <section>
            <h2 className="text-lg font-medium text-[var(--text-primary)] mb-2">1. Responsable del Tratamiento de Datos (Art. 13.1.a RGPD)</h2>
            <p>
              En cumplimiento del Reglamento General de Protección de Datos (Reglamento UE 2016/679 - RGPD) y la Ley Orgánica 3/2018 (LOPDGDD), se informa que el responsable del tratamiento de los datos recopilados en este portal es:
            </p>
            <ul className="list-disc pl-5 mt-2 space-y-1">
              <li><strong>Identidad del Responsable:</strong> {legalOwner}</li>
              <li><strong>Contacto de Privacidad y Ejercicio de Derechos:</strong> {legalEmail}</li>
              <li><strong>Actividad principal:</strong> Agregador y metabuscador de empleo tecnológico en España, calculadora salarial y servicios de difusión para reclutadores.</li>
            </ul>
            <ProtectedLegalDisclosure
              encodedNif={encodeLegalValue(legalNif)}
              encodedAddress={encodeLegalValue(legalAddress)}
            />
          </section>

          <section>
            <h2 className="text-lg font-medium text-[var(--text-primary)] mb-2">2. Información que recopilamos, Finalidad y Base Jurídica</h2>
            <p>Recopilamos la siguiente información estrictamente necesaria según los servicios utilizados en la plataforma:</p>
            <ul className="list-disc pl-5 mt-2 space-y-2">
              <li>
                <strong>Suscripción a alertas y boletín de empleo:</strong> Dirección de correo electrónico y preferencias técnicas seleccionadas voluntariamente.
                <br />
                <em>Finalidad:</em> Envío periódico de vacantes personalizadas y medición técnica agregada de entrega y efectividad de las alertas mediante baliza gráfica transparente de 1×1 píxeles y enlaces con redirección segura (Art. 22.2 LSSI-CE y Directrices 02/2023 del EDPB). Esta medición permite depurar listas inactivas y evitar envíos desatendidos. Puedes evitarla deshabilitando la carga automática de imágenes remotas en tu cliente de correo (Gmail, Outlook, Apple Mail), activando la cabecera Do Not Track (DNT) / Sec-GPC o ejerciendo la baja instantánea con un clic en el pie de cada correo.
                <br />
                <em>Base legal:</em> Consentimiento expreso del interesado (Art. 6.1.a RGPD).
              </li>
              <li>
                <strong>Alertas Push en navegador (OneSignal):</strong> Identificador técnico anónimo asignado por el navegador tras solicitar permiso en pantalla.
                <br />
                <em>Base legal:</em> Consentimiento expreso otorgado en el navegador (Art. 6.1.a RGPD).
              </li>
              <li>
                <strong>Publicación y patrocinio de ofertas B2B:</strong> Nombre de la empresa, email de facturación/contacto y URL de postulación.
                <br />
                <em>Base legal:</em> Ejecución de la relación contractual o de servicio solicitada (Art. 6.1.b RGPD).
              </li>
              <li>
                <strong>Compras digitales (Informes de Mercado IT y Candidato Premium):</strong> Email de entrega y datos de transacción gestionados mediante Stripe Payments Europe Ltd. o PayPal (Europe) S.à r.l. et Cie, S.C.A.
                <br />
                <em>Base legal:</em> Ejecución contractual y cumplimiento de obligaciones fiscales y contables (Art. 6.1.b y 6.1.c RGPD).
              </li>
              <li>
                <strong>Opiniones y valoraciones de empresas (UGC):</strong> Alias o rol profesional y valoración cualitativa introducida voluntariamente por el usuario.
                <br />
                <em>Base legal:</em> Consentimiento expreso y libertad de expresión e información (Art. 6.1.a RGPD).
              </li>
            </ul>
          </section>

          <section>
            <h2 className="text-lg font-medium text-[var(--text-primary)] mb-2">3. Encargados del Tratamiento y Seguridad en el Flujo de Datos</h2>
            <p>
              De conformidad con el artículo 28 del RGPD y dentro de nuestro Registro de Actividades de Tratamiento (RAT), tus datos personales pueden ser procesados a través de proveedores de infraestructura que actúan como encargados de tratamiento bajo estrictas cláusulas de confidencialidad y seguridad:
            </p>
            <ul className="list-disc pl-5 mt-2 space-y-1.5">
              <li><strong>Pasarelas de Pagos:</strong> Stripe Payments Europe, Ltd. (sede en Irlanda, UE), certificada bajo el estándar de seguridad PCI-DSS, y PayPal (Europe) S.à r.l. et Cie, S.C.A. (sede en Luxemburgo, UE, entidad de crédito supervisada en el Espacio Económico Europeo).</li>
              <li><strong>Notificaciones Push en Navegador:</strong> OneSignal, Inc. (adherida al marco de privacidad Data Privacy Framework UE-EE.UU.), actuando únicamente si el usuario activa voluntariamente las alertas push.</li>
              <li><strong>Programas de Afiliación (Cursos y Recursos):</strong> Enlaces recomendados a plataformas educativas externas (Udemy Ireland Ltd., Coursera Inc., Domestika, Platzi y Amazon EU). Al hacer clic en un enlace de afiliado, el usuario es redirigido a la plataforma externa con parámetros de campaña sin que Portal Trabajo IT transmita datos de carácter personal.</li>
              <li><strong>Infraestructura de Alojamiento y Seguridad:</strong> Servidor dedicado propio en la Unión Europea (<code>ecosierraserver</code>) bajo túnel cifrado Cloudflare, MySQL 8, caché Redis local y copias de seguridad cifradas en origen.</li>
              <li><strong>Comunicaciones por Correo:</strong> Servidores SMTP y servicio transaccional (Resend Inc., bajo Cláusulas Contractuales Tipo de la UE) con políticas SPF, DKIM y DMARC activas.</li>
            </ul>
            <p className="mt-2 text-[13px] text-[var(--text-muted)]">
              No vendemos, cedemos ni transferimos datos personales a terceros comerciales ni a redes de compraventa de datos. Únicamente podrán comunicarse datos a autoridades públicas, fiscales, judiciales o laborales competentes (incluida la Inspección de Trabajo y los servicios públicos de empleo) cuando exista un requerimiento válido amparado en obligación legal (Art. 6.1.c RGPD).
            </p>
          </section>

          <section>
            <h2 className="text-lg font-medium text-[var(--text-primary)] mb-2">4. Analítica Web, Cookies y Consent Mode</h2>
            <p>
              Este sitio web opera bajo el protocolo <strong>Google Consent Mode v2</strong>. Las cookies analíticas (Google Analytics) y publicitarias (Google AdSense) permanecen estrictamente deshabilitadas por defecto hasta que el usuario manifieste su consentimiento activo en el banner de cookies. Puedes consultar el detalle de cada cookie o revocar tu consentimiento en cualquier momento en nuestra{' '}
              <Link href="/cookies" className="text-[var(--accent-primary)] hover:underline font-medium">Política de Cookies</Link> o pulsando el botón de configuración:
            </p>
            <div className="mt-2">
              <CookiePreferencesButton variant="button" />
            </div>
          </section>

          <section>
            <h2 className="text-lg font-medium text-[var(--text-primary)] mb-2">5. Plazos de Conservación de los Datos (Art. 13.2.a RGPD)</h2>
            <ul className="list-disc pl-5 mt-2 space-y-1.5">
              <li><strong>Suscriptores de alertas y boletín:</strong> Se conservan hasta que el usuario revoque su consentimiento en 1 clic o en <Link href="/darse-de-baja" className="underline text-[var(--accent-primary)]">/darse-de-baja</Link>. Las solicitudes no confirmadas (Double Opt-In) se purgan a los <strong>30 días</strong>. Tras la baja, se conserva únicamente un hash en lista de supresión bloqueada durante <strong>3 años</strong> (plazo de prescripción LOPDGDD) para evitar reenvíos accidentales.</li>
              <li><strong>Datos de facturación y compras comerciales:</strong> Se conservan debidamente bloqueados durante el plazo legal obligatorio de <strong>4 años</strong> (obligaciones tributarias, Art. 66 Ley General Tributaria) y <strong>6 años</strong> (libros de contabilidad y facturas, Art. 30 Código de Comercio).</li>
              <li><strong>Telemetría técnica y registros de entrega:</strong> Los registros granulares de apertura y clics (<code>email_tracking</code>) se agregan y purgan automáticamente transcurridos <strong>6 meses (180 días)</strong>.</li>
              <li><strong>Reseñas y moderación UGC:</strong> Mientras se mantenga la ficha de la empresa; los reportes cerrados (<code>review_reports</code>) se purgan a los <strong>12 meses</strong> de su resolución.</li>
            </ul>
          </section>

          <section>
            <h2 className="text-lg font-medium text-[var(--text-primary)] mb-2">5 bis. Encargados del Tratamiento y Transferencias Internacionales (Capítulo V RGPD)</h2>
            <p>
              Para operar el portal con garantías de seguridad y disponibilidad, contamos con proveedores tecnológicos sujetos a Acuerdos de Encargado del Tratamiento (DPA). Cuando alguno procesa datos fuera del Espacio Económico Europeo (EE.UU.), se ampara en la certificación vigente del <strong>EU-US Data Privacy Framework (DPF)</strong> o en <strong>Cláusulas Contractuales Tipo (SCC)</strong> aprobadas por la Comisión Europea:
            </p>
            <ul className="list-disc pl-5 mt-2 space-y-1">
              <li><strong>Infraestructura Propia en la UE (ecosierraserver):</strong> Ejecución nativa de Next.js, MySQL 8 y caché Redis local en la Unión Europea sin terceros intermediarios en la persistencia de sesiones.</li>
              <li><strong>Stripe Payments Europe, Ltd. / Stripe Inc.:</strong> Procesamiento seguro de pagos y facturación (Irlanda/EEE y EE.UU. bajo EU-US DPF y SCCs).</li>
              <li><strong>PayPal (Europe) S.à r.l. et Cie, S.C.A. / PayPal Inc.:</strong> Procesamiento alternativo de pagos y verificación de transacciones (Luxemburgo/EEE y EE.UU. amparado por Normas Corporativas Vinculantes aprobadas y SCCs).</li>
              <li><strong>Google Ireland / Google LLC:</strong> Analytics 4 previo consentimiento y API Gemini sin envío de PII ni entrenamiento con datos personales (Irlanda/EE.UU., EU-US DPF).</li>
              <li><strong>Proveedores LLM de respaldo en backend (Groq, NVIDIA NIM, OpenRouter):</strong> Clasificación y traducción exclusiva de textos públicos de vacantes y noticias técnicas, con filtro estricto de cero envío de PII (EE.UU., SCCs).</li>
              <li><strong>OneSignal Inc.:</strong> Notificaciones push previo consentimiento explícito (EE.UU., SCCs).</li>
              <li><strong>Cloudflare Inc.:</strong> Protección anti-bot Turnstile, túnel cifrado y almacenamiento cifrado R2 de copias de seguridad (UE/EE.UU., EU-US DPF).</li>
              <li><strong>Resend / Proveedor SMTP:</strong> Envío transaccional de alertas y confirmaciones (UE/EE.UU., SCCs).</li>
            </ul>
            <p className="mt-2 text-[13px] text-[var(--text-muted)]">
              Nota: Los logotipos de empresas se sirven a través de proxy interno cacheado en servidor (<code>/api/company-logo</code>) sin exponer la IP ni cabeceras del visitante a servicios externos como Clearbit. Las tipografías se sirven mediante <code>next/font</code> auto-alojado (sin peticiones en tiempo de visita a <code>fonts.googleapis.com</code> ni <code>fonts.gstatic.com</code>). La analítica propia agregada (<code>analytics_events_raw</code>) no emplea cookies ni almacena PII y se purga automáticamente a los <strong>30 días</strong>. Los servicios internos servidor-servidor de indexación pública (Google Indexing API, Search Console, IndexNow), tipos de cambio (Banco Central Europeo — ECB), noticias RSS (Xataka/Genbeta) y alertas internas de Telegram operan exclusivamente sobre datos públicos o técnicos sin transmitir PII de usuarios.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-medium text-[var(--text-primary)] mb-2">6. Ejercicio de Derechos (Acceso, Rectificación, Supresión y Oposición)</h2>
            <p>
              Cualquier usuario puede ejercer sus derechos de acceso, rectificación, supresión (derecho al olvido), limitación del tratamiento, portabilidad y oposición enviando un mensaje identificativo a: <strong>{legalEmail}</strong>.
            </p>
            <p className="mt-2">
              Asimismo, puedes cancelar de forma inmediata cualquier suscripción haciendo clic en el enlace &quot;Darse de baja&quot; presente al final de todos nuestros correos. Si consideras que tus derechos no han sido debidamente atendidos, tienes derecho a presentar una reclamación ante la Agencia Española de Protección de Datos (AEPD, <a href="https://www.aepd.es" target="_blank" rel="noopener noreferrer" className="text-[var(--accent-primary)] hover:underline">www.aepd.es</a>).
            </p>
          </section>

          <section>
            <h2 className="text-lg font-medium text-[var(--text-primary)] mb-2">7. Decisiones Automatizadas y Elaboración de Perfiles (Art. 22 RGPD)</h2>
            <p>
              De conformidad con el artículo 22 del RGPD, Portal Trabajo IT <strong>no adopta decisiones basadas exclusivamente en el tratamiento automatizado ni elabora perfiles discriminatorios</strong> (<em>profiling</em>) que produzcan efectos jurídicos sobre los candidatos o afecten de forma similar y significativa a sus derechos laborales. 
            </p>
            <p className="mt-2">
              Los sistemas de búsqueda y sugerencias de vacantes operan mediante filtrado objetivo y directo parametrizado por el propio usuario (tecnologías, ubicación o rangos retributivos). Cualquier proceso de valoración cualitativa en el programa de Talento Premium cuenta con intervención, contraste y supervisión de profesionales humanos.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-medium text-[var(--text-primary)] mb-2">8. Inteligencia Artificial y Transparencia Algorítmica (Reglamento UE 2024/1689 - AI Act)</h2>
            <p>
              En estricto cumplimiento de las exigencias de transparencia del Reglamento Europeo de Inteligencia Artificial (AI Act, Reglamento UE 2024/1689):
            </p>
            <ul className="list-disc pl-5 mt-2 space-y-1.5">
              <li><strong>Transparencia de contenidos (Art. 50.2 AI Act):</strong> En la redacción de informes sectoriales, estadísticas de mercado o artículos divulgativos del blog pueden utilizarse herramientas analíticas y de lenguaje asistido por IA. Todo contenido publicado es revisado, contrastado y avalado bajo la supervisión y responsabilidad editorial de un autor humano identificado.</li>
              <li><strong>Exclusión de sistemas de alto riesgo:</strong> La plataforma no utiliza algoritmos de IA clasificados como de alto riesgo bajo el Anexo III del AI Act para el descarte automático, análisis psicométrico o clasificación biométrica/conductual de solicitantes de empleo.</li>
              <li><strong>Prohibición de cesión a LLMs públicos:</strong> Los datos de carácter personal de candidatos, currículos, correos o datos de facturación no son enviados, comercializados ni utilizados para entrenar modelos fundacionales de inteligencia artificial de terceros.</li>
            </ul>
          </section>
        </div>
      </div>
    </main>
  );
}
