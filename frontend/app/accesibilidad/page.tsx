import Breadcrumbs from "@/components/Breadcrumbs";
import { Metadata } from "next";
import Link from "next/link";
import { LEGAL_CONFIG } from "@/lib/legalConfig";

export const metadata: Metadata = {
  title: "Declaración de Accesibilidad",
  description: "Declaración oficial de accesibilidad web de Portal Trabajo IT conforme a la Ley 11/2023, la Directiva UE 2019/882 y las pautas WCAG 2.2 AA.",
  alternates: {
    canonical: "/accesibilidad",
  },
};

export default function AccesibilidadPage() {
  const { email: legalEmail } = LEGAL_CONFIG;
  const breadcrumbItems = [
    { label: "Inicio", href: "/" },
    { label: "Declaración de Accesibilidad" }
  ];

  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] py-10">
      <div className="wrap max-w-4xl">
        <Breadcrumbs items={breadcrumbItems} />

        <div className="ledger-card p-6 sm:p-10 space-y-6 text-[var(--text-secondary)] text-[15px] leading-[1.7] mt-4">
          <header className="border-b border-[var(--border-subtle)] pb-5">
            <h1 className="text-3xl font-medium text-[var(--text-primary)] tracking-[-0.025em] mb-2">
              Declaración de Accesibilidad Web
            </h1>
            <p className="text-[14px] text-[var(--text-muted)]">
              En cumplimiento de la Ley 11/2023, de 8 de mayo, la Directiva (UE) 2019/882 (Acta Europea de Accesibilidad) y las Pautas de Accesibilidad para el Contenido Web (WCAG 2.2 Nivel AA).
            </p>
            <p className="font-mono text-[13px] text-[var(--accent-primary)] font-medium mt-1.5">
              Última revisión y actualización técnica: <time dateTime="2026-12">diciembre de 2026</time>.
            </p>
          </header>

          <section className="space-y-3">
            <h2 className="text-lg font-medium text-[var(--text-primary)]">1. Compromiso con la Accesibilidad Universal</h2>
            <p>
              Portal Trabajo IT tiene el firme compromiso de garantizar que todos los desarrolladores, ingenieros y profesionales del sector tecnológico puedan acceder a nuestras ofertas de empleo, guías salariales y recursos informativos en igualdad de condiciones, sin que la edad, discapacidades visuales, auditivas, motrices o cognitivas supongan una barrera de acceso.
            </p>
            <p>
              Para ello, la arquitectura técnica de este portal ha sido diseñada y desarrollada siguiendo las pautas <strong>WCAG 2.2 en su nivel de conformidad AA</strong> y la norma técnica europea <strong>UNE-EN 301 549</strong>, incluyendo tamaño táctil mínimo (<code>&gt;=44px</code> en controles móviles) y reserva de scroll para foco visible (<em>Focus Not Obscured</em>).
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-medium text-[var(--text-primary)]">2. Estado de Cumplimiento Técnico</h2>
            <p>
              Este sitio web es <strong>parcialmente conforme con las pautas WCAG 2.2 nivel AA</strong> y la norma <strong>UNE-EN 301 549</strong> debido a las áreas en proceso de mejora continua detalladas en el apartado siguiente, contando con las siguientes medidas activas:
            </p>
            <ul className="list-disc pl-5 space-y-2 text-[13px] sm:text-sm">
              <li>
                <strong>Navegación completa por teclado:</strong> Todos los elementos interactivos (menús, botones de filtros, formularios, acordeones y enlaces de postulación) disponen de indicadores de foco visibles y pueden ser operados mediante el tabulador y las teclas estándar sin trampas de teclado (<em>keyboard traps</em>).
              </li>
              <li>
                <strong>Compatibilidad con lectores de pantalla (Screen Readers):</strong> Uso de HTML5 semántico (<code>&lt;header&gt;</code>, <code>&lt;nav&gt;</code>, <code>&lt;main&gt;</code>, <code>&lt;article&gt;</code>, <code>&lt;footer&gt;</code>), atributos ARIA descriptivos (<code>aria-label</code>, <code>aria-current</code>, <code>aria-hidden</code>) y etiquetado explícito de campos de formulario mediante <code>htmlFor</code> e <code>id</code>.
              </li>
              <li>
                <strong>Ratios de contraste cromático optimizados:</strong> Todo el texto estático y componentes de interfaz cumplen o superan el ratio mínimo de contraste de 4.5:1 para texto normal y 3:1 para textos grandes o iconos interactivos (contrastes adaptados tanto en modo claro como en modo oscuro).
              </li>
              <li>
                <strong>Alternativas textuales en imágenes y logotipos:</strong> Todas las imágenes corporativas y de contenido cuentan con atributos <code>alt</code> descriptivos y nominativos, omitiendo la carga de elementos decorativos redundantes en tecnologías de asistencia.
              </li>
              <li>
                <strong>Diseño adaptable y zoom sin pérdida:</strong> El diseño responsive permite ampliar el contenido hasta un 200% mediante el zoom del navegador sin truncamiento de textos ni solapamiento de contenedores.
              </li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-medium text-[var(--text-primary)]">3. Contenido No Accesible y Limitaciones Conocidas</h2>
            <p>
              Seguimos auditando componentes interactivos, contrastes en modo oscuro y anuncios dinámicos (<code>aria-live</code>). Actualmente existen las siguientes excepciones o limitaciones conocidas:
            </p>
            <ul className="list-disc pl-5 space-y-1.5 text-[13px] sm:text-sm">
              <li>
                <strong>Componentes de terceros y publicidad (AdSense / afiliación):</strong> Algunos bloques incrustados externos pueden introducir variaciones de contraste o desplazamiento visual en proceso de estabilización.
              </li>
              <li>
                <strong>Páginas web de destino de terceros:</strong> Al pulsar en &quot;Aplicar en la web original&quot;, el usuario es redirigido a las bolsas de trabajo, Applicant Tracking Systems (ATS) o portales de empleo de las empresas contratantes. Portal Trabajo IT no ostenta control técnico sobre la accesibilidad de dichas plataformas externas.
              </li>
              <li>
                <strong>Documentos PDF archivísticos generados con anterioridad</strong> a la entrada en vigor de los requerimientos técnicos de la Ley 11/2023.
              </li>
              <li>
                <strong>Atributo <code>lang</code> inicial en subrutas multilingües (WCAG 3.1.1):</strong> En las rutas <code>/en/*</code>, <code>/ca/*</code> y <code>/eu/*</code>, el idioma del documento se actualiza tras la hidratación en cliente mientras se planifica la migración a grupos de rutas SSR dedicados.
              </li>
              <li>
                <strong>Revisión continua de contraste no textual (WCAG 1.4.11):</strong> Se mantiene en auditoría el contraste de bordes de controles en componentes heredados de terceros.
              </li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-medium text-[var(--text-primary)]">4. Mecanismo de Notificación y Contacto de Accesibilidad</h2>
            <p>
              Si encuentras cualquier dificultad o barrera de acceso en nuestro sitio web, detectas un incumplimiento de accesibilidad o deseas solicitar información en un formato alternativo, puedes comunicarte directamente con nuestro equipo técnico y de cumplimiento:
            </p>
            <div className="p-4 bg-[var(--bg-canvas)] border border-[var(--border-strong)] border-l-[3px] border-l-[var(--accent-primary)] rounded-[var(--r-lg)] space-y-1.5 text-[14px]">
              <p><strong>Canal de Accesibilidad:</strong> Correo electrónico a <a href={`mailto:${legalEmail}?subject=Incidencia%20de%20Accesibilidad%20Web`} className="text-[var(--accent-primary)] font-medium underline">{legalEmail}</a></p>
              <p><strong>Asunto recomendado:</strong> &quot;Incidencia de Accesibilidad Web — [Breve descripción]&quot;</p>
              <p><strong>Plazo de respuesta:</strong> Nos comprometemos a responder y evaluar cualquier sugerencia o incidencia en un plazo inferior a <strong>5 días laborables</strong>.</p>
            </div>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-medium text-[var(--text-primary)]">5. Procedimiento de Reclamación</h2>
            <p>
              Si tras formular una queja o solicitud de información accesible la respuesta fuera desestimada o no estuvieras conforme con la resolución adoptada, podrás iniciar una reclamación de conformidad con los trámites previstos en la <strong>Ley 11/2023</strong> y el <strong>Real Decreto 1112/2018</strong> ante la autoridad ministerial o autonómica competente en materia de no discriminación y accesibilidad de servicios de la sociedad de la información.
            </p>
          </section>
        </div>
      </div>
    </main>
  );
}

