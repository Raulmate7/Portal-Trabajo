import Link from 'next/link';
import type { Metadata } from 'next';
import CookiePreferencesButton from '@/components/CookiePreferencesButton';

export const metadata: Metadata = {
  title: 'Política de Cookies y Tecnologías Similares',
  description: 'Información legal transparente sobre el uso de cookies, balizas web y tecnologías de almacenamiento en Portal Trabajo IT.',
  alternates: {
    canonical: '/cookies',
  },
};

export default function CookiesPage() {
  return (
    <main className="min-h-screen bg-[var(--bg-canvas)] py-12 px-4 md:px-8">
      <div className="max-w-3xl mx-auto ledger-card p-8">
        <Link href="/" className="link-arrow mb-6 inline-flex items-center min-h-[44px] font-medium text-[14px]">
          ← Volver al inicio
        </Link>

        <h1 className="text-3xl font-medium text-[var(--text-primary)] tracking-[-0.025em] mb-2">Política de Cookies y Tecnologías de Seguimiento</h1>
        <p className="text-[var(--text-muted)] mb-8 text-[14px]">Última actualización: Diciembre de 2026 (Adaptada a las directrices AEPD y EDPB)</p>

        <div className="mb-6 p-4 bg-[var(--bg-canvas)] border border-[var(--border-featured)] rounded-lg flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
          <div>
            <p className="text-[14px] text-[var(--text-primary)] font-medium">¿Deseas modificar o revocar tu consentimiento?</p>
            <p className="text-[13px] text-[var(--text-secondary)]">Puedes cambiar tus preferencias de cookies en cualquier momento con efecto inmediato.</p>
          </div>
          <div className="shrink-0">
            <CookiePreferencesButton variant="button" />
          </div>
        </div>

        <div className="prose text-[var(--text-secondary)] space-y-6 text-sm leading-relaxed">
          <section>
            <h2 className="text-lg font-medium text-[var(--text-primary)] mb-2">1. ¿Qué son las cookies y tecnologías similares?</h2>
            <p>
              Una cookie es un pequeño fichero de texto que un sitio web almacena en tu navegador al visitarlo. Además de las cookies tradicionales, esta política abarca tecnologías similares sujetas al artículo 22.2 de la Ley 34/2002 (LSSI-CE), tales como balizas web (<em>web beacons</em>), píxeles invisibles de seguimiento de apertura en correos electrónicos y almacenamiento local (<em>localStorage</em> y <em>sessionStorage</em>).
            </p>
          </section>

          <section>
            <h2 className="text-lg font-medium text-[var(--text-primary)] mb-2">2. Categorías de cookies utilizadas en este portal</h2>
            <p>Clasificamos las tecnologías de almacenamiento y recuperación de datos en cuatro categorías claras:</p>

            <div className="space-y-3 mt-3">
              <div className="p-3.5 bg-[var(--bg-subtle)] rounded-lg border border-[var(--border-subtle)]">
                <h3 className="font-medium text-[var(--text-primary)] text-sm mb-1">A. Cookies Técnicas y Esenciales (Exentas de consentimiento)</h3>
                <p className="text-[13px] text-[var(--text-secondary)]">
                  Son indispensables para que la web funcione correctamente y no pueden desactivarse en nuestros sistemas. Permiten mantener tus sesiones autenticadas, recordar la preferencia de tema visual (<code>theme</code>) y almacenar el estado de consentimiento que has otorgado (<code>cookies_consent</code>).
                </p>
              </div>

              <div className="p-3.5 bg-[var(--bg-subtle)] rounded-lg border border-[var(--border-subtle)]">
                <h3 className="font-medium text-[var(--text-primary)] text-sm mb-1">B. Cookies Analíticas y de Rendimiento (Google Analytics 4)</h3>
                <p className="text-[13px] text-[var(--text-secondary)]">
                  Nos permiten cuantificar de forma agregada el número de visitantes, fuentes de tráfico y las secciones de empleo más consultadas. Se ejecutan con el protocolo <strong>Google Consent Mode v2</strong>, permaneciendo bloqueadas de forma predeterminada hasta que el usuario otorga su consentimiento expreso mediante el banner de cookies.
                </p>
              </div>

              <div className="p-3.5 bg-[var(--bg-subtle)] rounded-lg border border-[var(--border-subtle)]">
                <h3 className="font-medium text-[var(--text-primary)] text-sm mb-1">C. Cookies de Publicidad Contextual (Google AdSense)</h3>
                <p className="text-[13px] text-[var(--text-secondary)]">
                  Permiten sostener económicamente este portal público y gratuito para candidatos. Google y sus socios publicitarios pueden utilizar cookies para mostrar anuncios relevantes según tu interacción o intereses generales. Solo se instalan con tu autorización expresa.
                </p>
              </div>

              <div className="p-3.5 bg-[var(--bg-subtle)] rounded-lg border border-[var(--border-subtle)]">
                <h3 className="font-medium text-[var(--text-primary)] text-sm mb-1">D. Notificaciones Push en Navegador (OneSignal)</h3>
                <p className="text-[13px] text-[var(--text-secondary)]">
                  Permiten recibir avisos en tiempo real cuando se publican vacantes relevantes. Su SDK se carga exclusivamente cuando activas el permiso de notificaciones tanto en el panel de privacidad como en el diálogo del navegador.
                </p>
              </div>
            </div>

            {/* Inventario detallado de cookies conforme a la Guía AEPD */}
            <h3 className="font-medium text-[var(--text-primary)] text-sm mt-5 mb-2">Tabla de Inventario de Tecnologías y Cookies Utilizadas</h3>
            <div className="overflow-x-auto mt-2 border border-[var(--border-subtle)] rounded-lg">
              <table className="w-full text-left text-[13px]">
                <thead className="bg-[var(--bg-subtle)] text-[var(--text-primary)] font-mono font-medium uppercase text-[13px] tracking-[0.04em] border-b border-[var(--border-subtle)]">
                  <tr>
                    <th className="p-2.5">Identificador</th>
                    <th className="p-2.5">Titular</th>
                    <th className="p-2.5">Tipo</th>
                    <th className="p-2.5">Finalidad</th>
                    <th className="p-2.5">Caducidad</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)] text-[var(--text-secondary)] bg-[var(--bg-surface)]">
                  <tr className="hover:bg-[var(--bg-canvas)]">
                    <td className="p-2.5 font-mono text-[13px] font-medium text-[var(--text-primary)]">theme</td>
                    <td className="p-2.5">Propia</td>
                    <td className="p-2.5"><span className="px-2 py-0.5 rounded bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] text-[13px] font-medium">Técnica</span></td>
                    <td className="p-2.5">Recordar la preferencia de tema visual (claro u oscuro) en localStorage.</td>
                    <td className="p-2.5">Persistente</td>
                  </tr>
                  <tr className="hover:bg-[var(--bg-canvas)]">
                    <td className="p-2.5 font-mono text-[13px] font-medium text-[var(--text-primary)]">cookies_consent</td>
                    <td className="p-2.5">Propia</td>
                    <td className="p-2.5"><span className="px-2 py-0.5 rounded bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] text-[13px] font-medium">Técnica</span></td>
                    <td className="p-2.5">Almacenar las opciones de consentimiento otorgadas por el usuario en localStorage.</td>
                    <td className="p-2.5">1 año</td>
                  </tr>
                  <tr className="hover:bg-[var(--bg-canvas)]">
                    <td className="p-2.5 font-mono text-[13px] font-medium text-[var(--text-primary)]">saved_jobs / compared_jobs</td>
                    <td className="p-2.5">Propia</td>
                    <td className="p-2.5"><span className="px-2 py-0.5 rounded bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] text-[13px] font-medium">Técnica</span></td>
                    <td className="p-2.5">Guardar y comparar vacantes seleccionadas localmente en el navegador.</td>
                    <td className="p-2.5">Persistente</td>
                  </tr>
                  <tr className="hover:bg-[var(--bg-canvas)]">
                    <td className="p-2.5 font-mono text-[13px] font-medium text-[var(--text-primary)]">__Host-user_session</td>
                    <td className="p-2.5">Propia</td>
                    <td className="p-2.5"><span className="px-2 py-0.5 rounded bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] text-[13px] font-medium">Técnica</span></td>
                    <td className="p-2.5">Cookie httpOnly firmada de sesión autenticada de candidato en `/mi-perfil` y `/ofertas-guardadas` (en desarrollo local sin TLS: `user_session`).</td>
                    <td className="p-2.5">30 días</td>
                  </tr>
                  <tr className="hover:bg-[var(--bg-canvas)]">
                    <td className="p-2.5 font-mono text-[13px] font-medium text-[var(--text-primary)]">__Host-recruiter_session</td>
                    <td className="p-2.5">Propia</td>
                    <td className="p-2.5"><span className="px-2 py-0.5 rounded bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] text-[13px] font-medium">Técnica</span></td>
                    <td className="p-2.5">Cookie httpOnly firmada de sesión para el panel B2B de empresas y afiliados (en desarrollo local: `recruiter_session`).</td>
                    <td className="p-2.5">12 horas</td>
                  </tr>
                  <tr className="hover:bg-[var(--bg-canvas)]">
                    <td className="p-2.5 font-mono text-[13px] font-medium text-[var(--text-primary)]">__Host-admin_session</td>
                    <td className="p-2.5">Propia</td>
                    <td className="p-2.5"><span className="px-2 py-0.5 rounded bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] text-[13px] font-medium">Técnica</span></td>
                    <td className="p-2.5">Cookie httpOnly de autenticación exclusiva para administración en `/admin` (en desarrollo local: `admin_session`).</td>
                    <td className="p-2.5">8 horas</td>
                  </tr>
                  <tr className="hover:bg-[var(--bg-canvas)]">
                    <td className="p-2.5 font-mono text-[13px] font-medium text-[var(--text-primary)]">__Host-admin_trusted_device</td>
                    <td className="p-2.5">Propia</td>
                    <td className="p-2.5"><span className="px-2 py-0.5 rounded bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] text-[13px] font-medium">Técnica</span></td>
                    <td className="p-2.5">Cookie httpOnly vinculada al navegador para recordar dispositivo de confianza 2FA en `/admin` (en desarrollo local: `admin_trusted_device`).</td>
                    <td className="p-2.5">30 días</td>
                  </tr>
                  <tr className="hover:bg-[var(--bg-canvas)]">
                    <td className="p-2.5 font-mono text-[13px] font-medium text-[var(--text-primary)]">_ga, _ga_*</td>
                    <td className="p-2.5">Google LLC</td>
                    <td className="p-2.5"><span className="px-2 py-0.5 rounded bg-[var(--bg-subtle)] text-[var(--accent-primary)] text-[13px] font-medium">Analítica</span></td>
                    <td className="p-2.5">Métricas de tráfico agregadas. Sujeta a Google Consent Mode v2 denegado por defecto.</td>
                    <td className="p-2.5">Hasta 2 años</td>
                  </tr>
                  <tr className="hover:bg-[var(--bg-canvas)]">
                    <td className="p-2.5 font-mono text-[13px] font-medium text-[var(--text-primary)]">__gads, __gpi, IDE</td>
                    <td className="p-2.5">Google LLC</td>
                    <td className="p-2.5"><span className="px-2 py-0.5 rounded bg-[var(--bg-subtle)] text-[var(--text-primary)] text-[13px] font-medium">Publicidad</span></td>
                    <td className="p-2.5">Impresión de anuncios y prevención de fraude publicitario en AdSense. Bloqueadas hasta consentimiento.</td>
                    <td className="p-2.5">13 meses</td>
                  </tr>
                  <tr className="hover:bg-[var(--bg-canvas)]">
                    <td className="p-2.5 font-mono text-[13px] font-medium text-[var(--text-primary)]">__os_* / OneSignal</td>
                    <td className="p-2.5">OneSignal Inc.</td>
                    <td className="p-2.5"><span className="px-2 py-0.5 rounded bg-[var(--status-amber-tint)] text-[var(--status-amber)] text-[13px] font-medium">Funcional</span></td>
                    <td className="p-2.5">Token push en IndexedDB/localStorage. Bloqueado estrictamente hasta consentimiento de notificaciones y permiso del navegador.</td>
                    <td className="p-2.5">Hasta revocación</td>
                  </tr>
                  <tr className="hover:bg-[var(--bg-canvas)]">
                    <td className="p-2.5 font-mono text-[13px] font-medium text-[var(--text-primary)]">referrer_email</td>
                    <td className="p-2.5">Propia</td>
                    <td className="p-2.5"><span className="px-2 py-0.5 rounded bg-[var(--status-amber-tint)] text-[var(--status-amber)] text-[13px] font-medium">Funcional</span></td>
                    <td className="p-2.5">Cookie httpOnly firmada para atribuir el programa de referidos cuando accedes desde un enlace de invitación (<code>/ref/[code]</code>).</td>
                    <td className="p-2.5">7 días</td>
                  </tr>
                  <tr className="hover:bg-[var(--bg-canvas)]">
                    <td className="p-2.5 font-mono text-[13px] font-medium text-[var(--text-primary)]">portal_streak_data / portal_streak_sig</td>
                    <td className="p-2.5">Propia</td>
                    <td className="p-2.5"><span className="px-2 py-0.5 rounded bg-[var(--status-amber-tint)] text-[var(--status-amber)] text-[13px] font-medium">Funcional</span></td>
                    <td className="p-2.5">Almacenamiento local y cookie httpOnly firmada para registrar la racha diaria de visitas (purgable al rechazar cookies opcionales).</td>
                    <td className="p-2.5">90 días</td>
                  </tr>
                  <tr className="hover:bg-[var(--bg-canvas)]">
                    <td className="p-2.5 font-mono text-[13px] font-medium text-[var(--text-primary)]">affiliate_cta_variant / newsletter_cta_variant</td>
                    <td className="p-2.5">Propia</td>
                    <td className="p-2.5"><span className="px-2 py-0.5 rounded bg-[var(--bg-subtle)] text-[var(--accent-primary)] text-[13px] font-medium">Analítica</span></td>
                    <td className="p-2.5">Claves de <code>localStorage</code> para consistencia visual de variantes de CTA (purgables al denegar analítica).</td>
                    <td className="p-2.5">Hasta revocación</td>
                  </tr>
                  <tr className="hover:bg-[var(--bg-canvas)]">
                    <td className="p-2.5 font-mono text-[13px] font-medium text-[var(--text-primary)]">sessionStorage (métricas propias)</td>
                    <td className="p-2.5">Propia</td>
                    <td className="p-2.5"><span className="px-2 py-0.5 rounded bg-[var(--status-emerald-tint)] text-[var(--status-emerald)] text-[13px] font-medium">Técnica</span></td>
                    <td className="p-2.5">Identificador efímero de sesión de pestaña para evitar doble conteo en analítica propia sin cookies.</td>
                    <td className="p-2.5">Sesión</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          <section>
            <h2 className="text-lg font-medium text-[var(--text-primary)] mb-2">3. Píxeles de seguimiento en comunicaciones por email</h2>
            <p>
              De conformidad con las Directrices 02/2023 del Comité Europeo de Protección de Datos (EDPB) y el criterio de la AEPD, te informamos de que nuestros boletines y alertas de empleo por correo electrónico pueden incorporar un píxel gráfico transparente e invisible de 1×1 píxeles (<code>track-open</code>).
            </p>
            <p className="mt-2 text-[13px] text-[var(--text-secondary)]">
              <strong>Finalidad y tratamiento:</strong> Esta baliza técnica permite medir de manera agregada la tasa de apertura de los boletines informativos y la efectividad de las alertas para evitar enviar comunicaciones a cuentas inactivas. Si no deseas que se realice esta medición, puedes deshabilitar la carga automática de imágenes en la configuración de tu cliente de correo (como Gmail, Outlook o Apple Mail), activar DNT/Sec-GPC o revocar tu suscripción en cualquier momento haciendo clic en el enlace de &quot;Darse de baja&quot; incluido al pie de cada correo.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-medium text-[var(--text-primary)] mb-2">4. Cómo gestionar, desactivar o eliminar cookies</h2>
            <p>
              Puedes rechazar o ajustar en cualquier momento las cookies opcionales a través de nuestro botón de configuración disponible en el pie de página de todo el sitio web o configurando tu propio navegador web:
            </p>
            <ul className="list-disc pl-5 mt-2 space-y-1 text-[13px]">
              <li><strong>Google Chrome:</strong> Configuración &gt; Privacidad y seguridad &gt; Cookies y otros datos de sitios.</li>
              <li><strong>Mozilla Firefox:</strong> Ajustes &gt; Privacidad &amp; Seguridad &gt; Cookies y datos del sitio.</li>
              <li><strong>Apple Safari:</strong> Preferencias &gt; Privacidad &gt; Bloquear todas las cookies.</li>
              <li><strong>Microsoft Edge:</strong> Configuración &gt; Permisos del sitio &gt; Cookies y datos almacenados.</li>
            </ul>
          </section>
        </div>
      </div>
    </main>
  );
}
