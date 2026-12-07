# Módulo 04 — UX/UI, Accesibilidad (WCAG 2.2 AA), Móvil, PWA y Rendimiento Web

> **Volver al índice:** [00_INDICE_MAESTRO_AUDITORIA.md](file:///home/raul/proyecto_empleo/docs/auditoria_funcional/00_INDICE_MAESTRO_AUDITORIA.md)  
> **Modo:** Solo lectura (`AUDIT ONLY`) sobre `HEAD` (`c1c80d7`) y verificación en vivo sobre `https://portalempleoit.com`.  
> **Alcance del módulo:** Auditoría en vivo de `https://portalempleoit.com` (1440×900 y 390×844) + código fuente: hidratación React `#418`, CSS/overlays (`CookieBanner`, `WelcomeToast`, `StickyMobileAd`), `Header`, `AdBanner`, `sw.js`, `manifest.json`, CSP y Core Web Vitals.

## Resumen Cuantitativo

| Total Hallazgos | P0 - Crítico | P1 - Alto | P2 - Medio | P3 - Mejora/Bajo |
| :---: | :---: | :---: | :---: | :---: |
| **24** | **5** | **11** | **8** | **0** |

---

## Hallazgos Verificados

### `UX-001` — [Severidad: P0] Error de hidratación React #418 (args[]=text) en todas las rutas por uso de hora/reloj en render SSR vs cliente
- **Categoría:** Funcional
- **Esfuerzo:** S
- **Ubicación:** [AdBanner.tsx](file:///home/raul/proyecto_empleo/frontend/components/AdBanner.tsx#L464-L468)
- **Diagnóstico verificado:** AdBanner ('use client') calcula `adIndex = new Date().getHours() % ADS.length` durante el render inicial (línea 465). En páginas con ISR/SSG o cuando la hora/zona horaria del servidor difiere de la del navegador, el título, descripción y CTA renderizados en SSR no coinciden con la hidratación en cliente, provocando `Minified React error #418; args[]=text` en todas las rutas públicas con AdBanner. Además, JobCard.tsx (líneas 60-73) evalúa `Date.now()` durante el renderizado inicial para calcular `relativeTime` (`hace Xh`), generando otro desajuste de texto frente al HTML cacheado (`revalidate = 300`).
- **Solución recomendada:** Inicializar `adIndex` de forma determinista en SSR (p.ej. `0` o hash del `pathname`) y actualizarlo por hora solo dentro de `useEffect` tras el montaje. En `frontend/components/JobCard.tsx`, mover el cálculo relativo con `Date.now()` a `useEffect` y mostrar una fecha determinista o placeholder neutro durante la hidratación inicial.

### `UX-002` — [Severidad: P0] Botón hamburguesa del Header recortado fuera del viewport en móvil (390px) porque `.btn-primary` sin `@layer` anula `hidden`
- **Categoría:** Accesibilidad/Móvil
- **Esfuerzo:** XS
- **Ubicación:** [globals.css](file:///home/raul/proyecto_empleo/frontend/app/globals.css#L282-L296)
- **Diagnóstico verificado:** En `Header.tsx:472`, el enlace "Publicar oferta" usa `className="hidden sm:inline-flex btn-primary whitespace-nowrap"`. Sin embargo, en `globals.css:282-296`, `.btn-primary` define `display: inline-flex;` fuera de `@layer components`. En Tailwind CSS v4, las reglas sin capa tienen mayor prioridad que `@layer utilities` (`hidden`), por lo que "Publicar oferta" permanece visible en `390px` y el ancho sumado (logo + CTA + hamburguesa dentro de `.wrap` de 342px) empuja el botón hamburguesa fuera del viewport (`left: 379px, right: 423px`).
- **Solución recomendada:** Envolver `.btn-primary`, `.btn-secondary` y las clases de componentes en `@layer components { ... }` en `frontend/app/globals.css` para que utilidades responsivas de Tailwind v4 (`hidden sm:inline-flex`) prevalezcan sobre `display: inline-flex` en `< 640px`.

### `UX-003` — [Severidad: P0] Colisión total entre `CookieBanner` (z-50) y `WelcomeToast` (z-[85]) que impide leer y pulsar el consentimiento RGPD
- **Categoría:** Accesibilidad/Móvil
- **Esfuerzo:** S
- **Ubicación:** [WelcomeToast.tsx](file:///home/raul/proyecto_empleo/frontend/components/WelcomeToast.tsx#L10-L34)
- **Diagnóstico verificado:** `WelcomeToast` se muestra tras 3s en `bottom-6 left-4 sm:left-6 z-[85]` sin verificar `document.documentElement.dataset.cookieBannerOpen` ni suscribirse al evento `cookie_banner_visibility`. Al abrirse encima de `CookieBanner` (`CookieBanner.tsx:250`, `bottom-0 z-50`), se solapan en desktop (`384x117px`) y colisionan por completo en móvil `390px` (`358x379px`), tapando el texto y bloqueando los botones de consentimiento RGPD.
- **Solución recomendada:** Comprobar `document.documentElement.dataset.cookieBannerOpen !== '1'` y la existencia de `cookies_consent` antes de mostrar `WelcomeToast` (y `InAppNotification`), escuchando `cookie_banner_visibility` para diferir el toast hasta que el usuario haya cerrado el banner de cookies.

### `UX-004` — [Severidad: P0] Barra sticky "Solicitar empleo" en `/job/[id]` (z-40) queda 100% oculta tras `StickyMobileAd` (z-50) en móvil
- **Categoría:** UX/Conversión
- **Esfuerzo:** S
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/job/[id]/page.tsx#L1368-L1376)
- **Diagnóstico verificado:** En la vista de detalle `/job/[id]`, la barra fija de acciones rápidas para móvil (`sm:hidden fixed bottom-0 z-40`) no aplica `--bottom-sticky-offset` ni coordina su visibilidad con `StickyMobileAd` (`StickyMobileAd.tsx:90`, `fixed bottom-0 z-50`), que además no incluye `/job` en `EXCLUDED_PREFIXES`. Cuando el anuncio móvil inferior está visible, oculta al 100% el botón principal "Solicitar empleo" y "Guardar".
- **Solución recomendada:** Añadir `/job/` a `EXCLUDED_PREFIXES` en `frontend/components/StickyMobileAd.tsx` o desplazar verticalmente la barra sticky de `/job/[id]` mediante `style={{ bottom: 'var(--bottom-sticky-offset, 0px)' }}` con `z-[55]` para evitar oclusión mutua.

### `UX-005` — [Severidad: P0] Script `email-decode.min.js` de Cloudflare bloqueado por CSP `'strict-dynamic'` y mutación de texto SSR
- **Categoría:** Seguridad/RGPD
- **Esfuerzo:** S
- **Ubicación:** [middleware.ts](file:///home/raul/proyecto_empleo/frontend/middleware.ts#L16-L18)
- **Diagnóstico verificado:** `buildDefaultCsp` impone `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' ...` sin permitir scripts `/cdn-cgi/scripts/`. Cuando Cloudflare Email Address Obfuscation detecta direcciones `@portalempleoit.com` en el HTML SSR, reescribe los nodos a `__cf_email__` e inyecta `/cdn-cgi/scripts/5c5dd728/cloudflare-static/email-decode.min.js` sin nonce, provocando el bloqueo CSP en consola, dejando el texto roto como `[email protected]` y provocando desajustes de hidratación si afecta a componentes cliente.
- **Solución recomendada:** Desactivar Email Address Obfuscation en la configuración/Page Rules de Cloudflare para `portalempleoit.com` (evitando la reescritura del HTML SSR y la inyección de `email-decode.min.js` sin nonce) y ensamblar enlaces `mailto:` sensibles en cliente tras hidratación si se desea protección anti-scraper.

### `UX-006` — [Severidad: P1] Doble `POST /api/streak` en cada carga por montaje duplicado de `UserStreak` en Header causando HTTP 429
- **Categoría:** Rendimiento/CWV
- **Esfuerzo:** S
- **Ubicación:** [Header.tsx](file:///home/raul/proyecto_empleo/frontend/components/Header.tsx#L332-L468)
- **Diagnóstico verificado:** `Header.tsx` monta simultáneamente `<UserStreak lang={lang} />` en la barra desktop (`332`, `hidden lg:flex`) y en la barra tablet (`467`, `hidden sm:block`), además de una tercera instancia en el menú móvil (`649`). Al ocultarse solo por CSS (`display: none`), las instancias desktop y tablet ejecutan `useEffect` (`UserStreak.tsx:49`) en cada carga de página lanzando dos `POST /api/streak` idénticos y simultáneos, disparando `429 Too Many Requests` en `actionsRateLimiter` tras navegar varias páginas.
- **Solución recomendada:** Extraer la llamada `POST /api/streak` a una promesa singleton compartida a nivel de módulo en `UserStreak.tsx` (con caché diaria en `sessionStorage`/`portal_streak_data` para evitar repetir el `POST` en cada navegación intra-sesión) y mostrar la lectura desde estado compartido en todas las instancias.

### `UX-007` — [Severidad: P1] Doble flecha `→ →` en todos los CTAs de bloques patrocinados/afiliados de `AdBanner`
- **Categoría:** UX/Conversión
- **Esfuerzo:** XS
- **Ubicación:** [AdBanner.tsx](file:///home/raul/proyecto_empleo/frontend/components/AdBanner.tsx#L614-L652)
- **Diagnóstico verificado:** En `AdBanner.tsx`, todos los items de `ADS` (`74-138`) y `TECH_COURSE_MAP` (`477-549`) incluyen `" →"` al final de `cta` (ej. `'Ver Cursos →'`), pero las plantillas JSX de las variantes `inline` (`621`), `multiplex` (`650`), `infeed` (`709`) y `sidebar` (`750`) renderizan `{ad.cta} →`, duplicando la flecha (`"Ver Cursos → →"`, `"Empezar ahora → →"`).
- **Solución recomendada:** Eliminar la flecha literal de las cadenas `cta` en `ADS` y `TECH_COURSE_MAP` (o retirar el ` →` duplicado en las líneas `621, 650, 709, 750`) y renderizar una única flecha decorativa `<span aria-hidden="true">→</span>`.

### `UX-008` — [Severidad: P1] `Permissions-Policy` con directiva `browsing-topics` no reconocida y bloqueos CSP en Turnstile
- **Categoría:** Seguridad/RGPD
- **Esfuerzo:** S
- **Ubicación:** [middleware.ts](file:///home/raul/proyecto_empleo/frontend/middleware.ts#L316-L340)
- **Diagnóstico verificado:** `middleware.ts` (líneas 316 y 340) incluye `browsing-topics=()` en la cabecera `Permissions-Policy` (además de divergir de la configuración de cabeceras en `next.config.ts`), lo que genera advertencias de feature no reconocida (`Unrecognized feature: 'browsing-topics'`) en navegadores sin soporte de Topics API. Asimismo, la CSP de `buildDefaultCsp` (`17`) con `script-src ... 'strict-dynamic'` sin `'unsafe-eval'` produce errores CSP en consola cuando scripts de Cloudflare Turnstile (`challenges.cloudflare.com`) intentan evaluación dinámica o carga en entornos sin soporte de nonce propagado.
- **Solución recomendada:** Eliminar `browsing-topics=()` de `Permissions-Policy` en `frontend/middleware.ts` manteniendo directivas estándar (`camera=(), microphone=(), geolocation=(), usb=()`), y validar que `TurnstileWidget.tsx` cargue únicamente desde `https://challenges.cloudflare.com/turnstile/v0/api.js` con contenedor sandboxed limpio sin eval en el documento padre.

### `UX-009` — [Severidad: P1] `text-[var(--t-h1)]` / `text-[var(--t-h2)]` en Tailwind v4 compilan como `color` y degradan los `<h1>` a `16px`
- **Categoría:** Accesibilidad/Móvil
- **Esfuerzo:** S
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/empresas/page.tsx#L194-L196)
- **Diagnóstico verificado:** `globals.css` declara los tokens tipográficos `--t-h1`, `--t-h2`, `--t-h3`, `--t-lead` y `--t-stat` (`84-92`), usados en JSX como `text-[var(--t-h2)]` (`empresas/page.tsx:194`, `app/page.tsx:396,564,588,758,863`, `salarios/page.tsx:161`, `comparar-ofertas/page.tsx:71`, `comparar/page.tsx:117`). En Tailwind CSS v4 (`@import "tailwindcss";`), `text-[var(--...)]` sin indicación `length:` compila a `color: var(--t-h2)` en vez de `font-size`, dejando el `<h1>` de `/empresas` y de la Home en `16px` heredados de `body`.
- **Solución recomendada:** Sustituir `text-[var(--t-*)]` por `text-[length:var(--t-*)]` en todos los archivos afectados (o mapear `--text-h1`, `--text-h2`, `--text-h3`, `--text-lead`, `--text-stat` dentro de `@theme inline` en `frontend/app/globals.css`).

### `UX-010` — [Severidad: P1] Contraste 0:1 (texto oscuro sobre fondo `#0b0c0e`) por variables CSS indefinidas `--text-inverse` y `--text-muted-inverse`
- **Categoría:** Accesibilidad/Móvil
- **Esfuerzo:** XS
- **Ubicación:** [PushSubscribe.tsx](file:///home/raul/proyecto_empleo/frontend/components/PushSubscribe.tsx#L71-L106)
- **Diagnóstico verificado:** `PushSubscribe.tsx` (`71, 83, 101`), `app/newsletter/page.tsx` (`186, 188, 194`), `app/publicidad/page.tsx` (`247, 249`), `app/eventos-it/page.tsx` (`123, 125`) y `app/noticias/page.tsx` (`259, 261`) aplican `text-[var(--text-inverse)]` y `text-[var(--text-muted-inverse)]` sobre `bg-[var(--bg-inverse)]` (`#0b0c0e`). Ninguna de estas dos variables CSS existe en `globals.css` (que usa `--p-inv-ink` y `--p-inv-muted`), por lo que el texto hereda `#0b0c0e` sobre `#0b0c0e` (contraste 0:1).
- **Solución recomendada:** Añadir alias `--text-inverse: var(--p-inv-ink);` y `--text-muted-inverse: var(--p-inv-muted);` en `:root` dentro de `frontend/app/globals.css` y verificar contraste >= 4.5:1 en todos los bloques oscuros.

### `UX-011` — [Severidad: P1] Botones de filtro rápido en Home y chips interactivos miden 36px de alto (<44px mínimo táctil)
- **Categoría:** Accesibilidad/Móvil
- **Esfuerzo:** XS
- **Ubicación:** [SearchFilters.tsx](file:///home/raul/proyecto_empleo/frontend/app/components/SearchFilters.tsx#L313-L356)
- **Diagnóstico verificado:** Los chips de filtro rápido en Home (`SearchFilters.tsx:321,336,349`: React, Node, Python, DevOps, Remoto, Con sueldo) y los chips rápidos del Hero (`app/page.tsx:463`) tienen `min-h-[36px]`, por debajo del tamaño táctil mínimo de `44px` exigido por WCAG 2.2 (2.5.8/2.5.5) y `DESIGN.md:189`. Lo mismo ocurre en `registro/page.tsx:286` y `SubscribeForm.tsx:204` (`36px`) y `SubscribeForm.tsx:240,261` (`40px`).
- **Solución recomendada:** Cambiar `min-h-[36px]` y `min-h-[40px]` a `min-h-[44px]` en los filtros interactivos de `SearchFilters.tsx`, `app/page.tsx`, `registro/page.tsx` y `SubscribeForm.tsx`.

### `UX-012` — [Severidad: P1] `/comparar-ofertas` muestra títulos en inglés y salarios USD en lugar de `title_es` y EUR como en la Home
- **Categoría:** Bug Lógico
- **Esfuerzo:** S
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/comparar-ofertas/page.tsx#L46-L51)
- **Diagnóstico verificado:** La consulta SQL en `app/comparar-ofertas/page.tsx:47` solo selecciona `id, title, company, location, salary, description_snippet, category, created_at`, omitiendo `title_es`, `salary_min` y `salary_max`. Por ello, `CompareClientHelper.tsx:85,98` muestra títulos originales en inglés y salarios crudos en USD mientras la Home muestra `title_es` y conversión a EUR mediante `formatSalaryEur`.
- **Solución recomendada:** Incluir `title_es, salary_min, salary_max` en el `SELECT` de `app/comparar-ofertas/page.tsx` y utilizar `title_es || title` y `formatSalaryEur()` en `frontend/app/comparar-ofertas/CompareClientHelper.tsx`.

### `UX-013` — [Severidad: P1] En `/job/[id]` móvil, las acciones de postular/guardar/comparar quedan sepultadas tras >11 bloques patrocinados
- **Categoría:** UX/Conversión
- **Esfuerzo:** M
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/job/[id]/page.tsx#L1054-L1316)
- **Diagnóstico verificado:** En `app/job/[id]/page.tsx`, la columna principal (`lg:col-span-8`) inserta `AdBanner variant="inline"` (`1054`), `CourseAffiliate` (2 bloques patrocinados), `AmazonBooksWidget` (2-3 enlaces afiliados) y `AdBanner variant="multiplex"` (`1188`, que renderiza los 9 elementos de `ADS` en `AdBanner.tsx:634`) antes de que aparezca el `<aside>` (`1255`) con la tarjeta de candidatura, Guardar, Comparar y Reacciones. En móvil `390px`, esto hunde los controles principales por debajo de >11 bloques comerciales (`top: ~7487px`).
- **Solución recomendada:** Colocar una tarjeta compacta con el salario y las acciones principales (`ApplyButton`, `SaveJobButton`, `CompareJobButton`, `ReactionButton`) inmediatamente tras la cabecera de la oferta en móvil (`lg:hidden`), y limitar `AdBanner variant="multiplex"` a 3 tarjetas tras la descripción y reseñas.

### `UX-014` — [Severidad: P1] `/job/[id]` compara salarios USD crudos frente a la mediana IT española en EUR (`+242%`) sin convertir divisa
- **Categoría:** Bug Lógico
- **Esfuerzo:** S
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/job/[id]/page.tsx#L820-L825)
- **Diagnóstico verificado:** En `app/job/[id]/page.tsx:820-825`, `jobMidSalary` se calcula usando directamente `job.salary_min` y `job.salary_max` sin aplicar conversión según `job.salary_currency` (ni desde `job.salary` si viene en USD). Después, `SalaryPercentileBar` (`999-1003`) compara ese número en dólares (p.ej. `107k-180k USD`) directamente contra `benchmarkP50` en euros (`42.000€`), mostrando porcentajes distorsionados como `+242% vs mediana nacional`.
- **Solución recomendada:** Normalizar `jobMidSalary` a EUR aplicando `FX_TO_EUR` según `job.salary_currency` (y detectando USD/GBP en `job.salary`), y en ofertas fuera de España/EUR indicar claramente que se trata de compensación internacional convertida a EUR.

### `UX-015` — [Severidad: P1] Contradicción salarial en `/salarios` entre cifras globales superiores (~84k-90k€) y tabla de stacks inferior (38k-48k€)
- **Categoría:** Bug Lógico
- **Esfuerzo:** M
- **Ubicación:** [salarios.ts](file:///home/raul/proyecto_empleo/frontend/lib/salarios.ts#L146-L197)
- **Diagnóstico verificado:** En `/salarios`, `calculateSalaryStats('', '', '')` (`lib/salarios.ts:100-197`) consulta todas las vacantes activas sin filtrar por España ni excluir salarios remotos internacionales en USD (convertidos hasta `150.000€`), elevando la media y mediana global mostradas arriba (`~84k–90k €`). En contraste, la tabla inferior (`salarios/page.tsx:200-221`) muestra los promedios por stack específico o sus fallbacks españoles (`38k–48k €`), generando una contradicción numérica evidente dentro de la misma página.
- **Solución recomendada:** Segmentar o filtrar por defecto el mercado España/EUR en `calculateSalaryStats()` (excluyendo ofertas restringidas a EE.UU./USD salvo selección explícita de remoto internacional) y unificar las fuentes de datos entre la ficha principal y la tabla comparativa.

### `UX-016` — [Severidad: P1] Rutas `/empresas`, `/empresas/[slug]` y `/blog` carecen de landmark semántico `<main>`
- **Categoría:** Accesibilidad/Móvil
- **Esfuerzo:** XS
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/empresas/page.tsx#L176-L180)
- **Diagnóstico verificado:** `app/empresas/page.tsx:177`, `app/empresas/[slug]/page.tsx:530` y `app/blog/page.tsx:40` utilizan un `<div>` como contenedor raíz en lugar de `<main>`, dejando estas rutas principales sin landmark `<main>` para lectores de pantalla y tecnologías de asistencia (WCAG 1.3.1 / 2.4.1).
- **Solución recomendada:** Cambiar el contenedor raíz `<div>` por `<main>` en `frontend/app/empresas/page.tsx`, `frontend/app/empresas/[slug]/page.tsx` y `frontend/app/blog/page.tsx`.

### `UX-017` — [Severidad: P2] `/guardados`, `/publicar`, `/calculadora-sueldo-neto` y `/preferencias` devuelven 404 genérico de oferta caducada
- **Categoría:** Funcional
- **Esfuerzo:** S
- **Ubicación:** [not-found.tsx](file:///home/raul/proyecto_empleo/frontend/app/not-found.tsx#L30-L33)
- **Diagnóstico verificado:** Rutas intuitivas como `/guardados`, `/publicar`, `/calculadora-sueldo-neto` y `/preferencias` no existen ni tienen redirecciones configuradas en `next.config.ts` (las reales son `/ofertas-guardadas`, `/publicar-oferta` y `/salarios`, y en `Header.tsx:322,454` el acceso a guardadas se oculta sin sesión). Todas caen en `app/not-found.tsx:31`, cuyo mensaje dice que "la oferta de empleo ha caducado" aunque no se trate de una vacante.
- **Solución recomendada:** Añadir redirecciones permanentes 301 en `frontend/next.config.ts` (`/guardados` -> `/ofertas-guardadas`, `/publicar` -> `/publicar-oferta`, `/calculadora-sueldo-neto` -> `/salarios`), implementar `/preferencias` (o redirigir a `/mi-perfil` con manejo claro cuando falta token) y generalizar el copy de `not-found.tsx`.

### `UX-018` — [Severidad: P2] Breadcrumbs debajo del `<h1>` en `/test-nivel` y saltos de jerarquía `<h1>` → `<h3>` sin `<h2>`
- **Categoría:** Accesibilidad/Móvil
- **Esfuerzo:** XS
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/test-nivel/page.tsx#L29-L48)
- **Diagnóstico verificado:** En `app/test-nivel/page.tsx:29-48`, `app/test-nivel/[tech]/page.tsx:58-74`, `/glosario`, `/entrevistas` y `/newsletter/archivo`, `<Breadcrumbs>` se coloca debajo del `<header>` que contiene el `<h1>`, invirtiendo la jerarquía visual y de lectura esperada. Adicionalmente, `app/blog/page.tsx` (`59` → `81`), `app/not-found.tsx` (`27` → `54`) y `app/test-nivel/[tech]/page.tsx` (`63` → `117`) saltan de `<h1>` directamente a `<h3>` sin ningún `<h2>` intermedio.
- **Solución recomendada:** Mover `<Breadcrumbs>` dentro del `<header>` por encima del `<h1>` en `/test-nivel`, `/test-nivel/[tech]`, `/glosario`, `/entrevistas` y `/newsletter/archivo`, y corregir los encabezados `<h3>` huérfanos a `<h2>` en `/blog`, `/not-found` y `/test-nivel/[tech]`.

### `UX-019` — [Severidad: P2] Modales y popups carecen de focus trap, retorno de foco y atributos ARIA/Escape completos
- **Categoría:** Accesibilidad/Móvil
- **Esfuerzo:** M
- **Ubicación:** [ApplyButton.tsx](file:///home/raul/proyecto_empleo/frontend/components/ApplyButton.tsx#L127-L136)
- **Diagnóstico verificado:** Los modales `ApplyButton.tsx:128` y `ExitIntentPopup.tsx:126` omiten `role="dialog"`, `aria-modal="true"` y manejo de tecla `Escape`. Ninguno de los diálogos modales (`ApplyButton`, `ExitIntentPopup`, `UserStreak.tsx:126`, `CookieBanner.tsx:246`) implementa focus trap con `Tab`/`Shift+Tab`, desplazamiento de foco inicial al abrir ni restauración de foco al botón disparador al cerrar (WCAG 2.1.2 / 2.4.3).
- **Solución recomendada:** Encapsular los modales en un componente/hook `AccessibleModal` compartido (o elemento nativo `<dialog>` con `.showModal()`) que aplique `aria-modal="true"`, cierre con `Escape`, focus trap y retorno automático del foco al disparador.

### `UX-020` — [Severidad: P2] Uso de `alert()` y `window.confirm()` nativos bloqueantes en perfil, comparador y widget
- **Categoría:** Accesibilidad/Móvil
- **Esfuerzo:** S
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/mi-perfil/page.tsx#L322-L398)
- **Diagnóstico verificado:** Varios flujos de interfaz usan diálogos nativos bloqueantes `alert()` y `window.confirm()`: `CompareJobButton.tsx:54`, `app/mi-perfil/page.tsx:322,338,342,374,395,398` y `app/herramientas/widget-empleo/page.tsx:117`. Bloquean el hilo del navegador, son inconsistentes en iOS/Android PWA y carecen de estilos del sistema de diseño.
- **Solución recomendada:** Sustituir todas las llamadas a `alert()`/`confirm()` por banners inline con `role="alert"` / `role="status"`, feedback en botón ("Copiado") y un diálogo de confirmación accesible integrado en la UI.

### `UX-021` — [Severidad: P2] Textos de 12px (`text-xs`) en `AdBanner`, `offline` y widgets incumplen el suelo mínimo de 13px
- **Categoría:** Accesibilidad/Móvil
- **Esfuerzo:** XS
- **Ubicación:** [AdBanner.tsx](file:///home/raul/proyecto_empleo/frontend/components/AdBanner.tsx#L588-L750)
- **Diagnóstico verificado:** Múltiples componentes renderizan texto a `12px` (`text-xs` o `text-[12px]`), incumpliendo el suelo mínimo de `13px` establecido en `DESIGN.md:148`: `AdBanner.tsx` (`588, 612, 618, 641, 647, 673, 697, 706, 723, 742, 747`), `app/offline/page.tsx:35`, `Widgets.tsx:85` y `SubscribeForm.tsx:150, 155, 292`.
- **Solución recomendada:** Reemplazar `text-xs` y `text-[12px]` por `text-[13px]` (o `text-[14px]` en botones y cuerpo) en `AdBanner.tsx`, `app/offline/page.tsx`, `Widgets.tsx` y `SubscribeForm.tsx`.

### `UX-022` — [Severidad: P2] Service Worker sin fallback ante caché ausente ni assets estáticos, y `/offline` lee clave `localStorage` inexistente
- **Categoría:** Funcional
- **Esfuerzo:** S
- **Ubicación:** [sw.js](file:///home/raul/proyecto_empleo/frontend/public/sw.js#L26-L52)
- **Diagnóstico verificado:** En `public/sw.js`: (1) si `cache.addAll(['/offline'])` falla en `install` (silenciado por `.catch(() => {})`, línea 7), `caches.match('/offline')` en el manejador `fetch` (`31`) devuelve `undefined`, rechazando `event.respondWith` con `TypeError`; (2) `sw.js` no cachea CSS/JS de `/_next/static/`, dejando `/offline` sin estilos ni hidratación sin red; (3) `app/offline/page.tsx:19` lee `localStorage.getItem('portal_saved_jobs_cache')`, clave que ningún archivo del proyecto escribe jamás; (4) `manifest.json:10-11` usa `#0F172A` distinto de `#ffffff`/`#0a0d14` de `layout.tsx`.
- **Solución recomendada:** Devolver un `new Response(...)` HTML inline de emergencia cuando `caches.match('/offline')` falle, cachear assets `style`/`script` de `/_next/static/`, sincronizar `portal_saved_jobs_cache` desde `ofertas-guardadas`/`SaveJobButton` (o leer `recently-viewed-jobs`) y alinear `manifest.json` con la paleta del tema.

### `UX-023` — [Severidad: P2] Preconexiones ociosas a Google Fonts, `<meta>` duplicado en `layout.tsx` y falta de `loading.tsx`/`error.tsx` locales
- **Categoría:** Rendimiento/CWV
- **Esfuerzo:** XS
- **Ubicación:** [layout.tsx](file:///home/raul/proyecto_empleo/frontend/app/layout.tsx#L148-L155)
- **Diagnóstico verificado:** `app/layout.tsx` (`152-154`) incluye `preconnect` y `dns-prefetch` a `fonts.googleapis.com` y `fonts.gstatic.com`, pero `Geist` y `Geist_Mono` se cargan con `next/font/google` (`12-25`), que autohospeda las fuentes en build sin contactar a Google en runtime, desperdiciando conexiones en móvil. Además, duplica `<meta name="impact-site-verification">` en `<head>` (`148`) y `metadata.other` (`119`), y rutas pesadas (`empresas/`, `salarios/`, `comparar-ofertas/`) carecen de `loading.tsx`/`error.tsx` propios.
- **Solución recomendada:** Eliminar los `<link>` de preconexión a Google Fonts y el `<meta>` duplicado en `frontend/app/layout.tsx`, y añadir archivos `loading.tsx` y `error.tsx` específicos en `app/empresas/`, `app/salarios/` y `app/comparar-ofertas/`.

### `UX-024` — [Severidad: P2] Botón "Buscar /" del Header apunta a selectores (`#search-q`, `input[name="q"]`) inexistentes en `SearchFilters`
- **Categoría:** Funcional
- **Esfuerzo:** XS
- **Ubicación:** [Header.tsx](file:///home/raul/proyecto_empleo/frontend/components/Header.tsx#L126-L136)
- **Diagnóstico verificado:** El botón "Buscar /" del Header (`Header.tsx:126-136, 309-319`) busca un input con selector `'input[name="q"], input[type="search"], #search-q'` y en rutas externas redirige a `/#search-q`. Sin embargo, el campo principal en `SearchFilters.tsx:131-136` tiene `id="search-tech-input"` y `type="text"` sin `name="q"`, por lo que pulsar "Buscar /" en el Header nunca enfoca el buscador ni hace scroll al input.
- **Solución recomendada:** Añadir `name="q"` (y/o `id="search-q"`) al input de búsqueda en `SearchFilters.tsx` o actualizar el selector en `Header.tsx:128` para incluir `#search-tech-input` y un ancla `#explorador` consistente.
