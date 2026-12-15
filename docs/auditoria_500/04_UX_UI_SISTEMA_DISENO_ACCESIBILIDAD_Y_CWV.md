# Auditoría 04 — UX/UI, Sistema de Diseño, Accesibilidad y Core Web Vitals (CWV)

**Proyecto:** `portalempleoit.com` (`/home/raul/proyecto_empleo`)  
**Entorno de producción:** `ecosierraserver` (Cloudflare DNS/CDN → `cloudflared` → `nginx` → PM2 Next.js 15 `127.0.0.1:3000` ↔ MySQL 8 + Redis 7)  
**Modo:** `AUDIT ONLY` (solo lectura sobre el código fuente; cero modificaciones aplicadas)  
**Línea base anti-duplicados:** Verificada contra [`TASKS_PROGRESO.md`](file:///home/raul/proyecto_empleo/docs/auditoria_funcional/TASKS_PROGRESO.md#L24-L35) (`UX-001`..`UX-024`)  
**Total de mejoras únicas:** **50** (`M04-001`..`M04-050`)

---

## Resumen Ejecutivo

La revisión integral de la capa transversal de interfaz (`layout.tsx`, `globals.css`, `Header.tsx`, `Footer.tsx`, modales/toasts globales, PWA/`sw.js`, `manifest.json`, `/offline`, `/accesibilidad`, `DESIGN.md` y `.impeccable/`) muestra que el sistema visual **Cobalt Blueprint / Cool Paper** está bien definido en papel, pero arrastra brechas críticas de contraste en modo oscuro, conflictos de ciclo de vida en Service Workers y overlays flotantes, deuda de accesibilidad WCAG 2.2 AA en navegación y diálogos, y cuellos de botella de Core Web Vitals (LCP/INP/CLS/TTFB):

1. **Fallos críticos de contraste WCAG 2.2 AA (`P0`):** `Header.tsx` y `offline/page.tsx` aplican `text-white` sobre `bg-[var(--accent-primary)]` (contraste **2.15:1** en `.dark`, donde `--accent-primary` es `#5ab9fc`), y el anillo `:focus-visible` en bandas oscuras invertidas (`Footer.tsx`, `InAppNotification.tsx`) usa `#1f2de6` sobre `#0b0c0e` (**2.40:1**, por debajo del 3:1 mínimo).
2. **Cuellos de botella de CWV y caché (`P0`/`P1`):** `RootLayout` invoca `await headers()` en todas las rutas (impidiendo Static/ISR y caché HTML en Cloudflare), serializa ~155 líneas JS de carga de terceros en `<head>` con timers a 2000ms, y `next.config.ts` configura `Cache-Control` sobre `/public/:path*` (ruta que nunca coincide en Next.js).
3. **Conflictos PWA y colisiones flotantes (`P0`):** `/sw.js` y `OneSignalSDKWorker.js` compiten por el mismo scope `/` (sobrescribiéndose mutuamente), mientras `WelcomeToast` e `InAppNotification` comparten exactamente `fixed left-4 z-[85]` sin coordinación mutua.
4. **Accesibilidad WCAG 2.2 AA incompleta (`P0`/`P1`):** Aunque `UX-019` creó `AccessibleModal.tsx`, el drawer móvil de `Header.tsx` carece de `role="dialog"`, focus trap y retorno de foco; el mega-menú "Recursos" solo abre por ratón/táctil; `ShareButton.tsx` declara `aria-modal="true"` sin trap de teclado; y `AccessibleModal.tsx` usa `offsetParent !== null` (omitirá hijos `fixed`).

### Distribución del Módulo (50 Mejoras)

| Dimensión | Conteo | IDs representativos |
|---|---:|---|
| **Prioridad `P0` (Crítica)** | 6 | `M04-001`..`M04-006` |
| **Prioridad `P1` (Alta)** | 19 | `M04-007`..`M04-025` |
| **Prioridad `P2` (Media)** | 21 | `M04-026`..`M04-046` |
| **Prioridad `P3` (Baja / Gobernanza)** | 4 | `M04-047`..`M04-050` |
| **Esfuerzo `XS (<1h)`** | 5 | `M04-014`, `M04-028`, `M04-031`, `M04-035`, `M04-044` |
| **Esfuerzo `S (1-3h)`** | 40 | `M04-002`, `M04-004`, `M04-005`, `M04-007`..`M04-024`, `M04-026`..`M04-050` |
| **Esfuerzo `M (0.5-1d)`** | 4 | `M04-001`, `M04-006`, `M04-008`, `M04-025` |
| **Esfuerzo `L (2-3d)`** | 1 | `M04-003` |

---

## Catálogo de Mejoras (`M04-001` .. `M04-020`)

### [M04-001] Corregir contraste 2.15:1 en modo oscuro por uso de `text-white` sobre `--accent-primary`
- **Prioridad:** `P0` | **Impacto:** `UX` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [Header.tsx](file:///home/raul/proyecto_empleo/frontend/components/Header.tsx#L490-L494), [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/offline/page.tsx#L48-L54), [globals.css](file:///home/raul/proyecto_empleo/frontend/app/globals.css#L144-L148)
- **Situación actual (Evidencia verificada):** En `.dark` ([globals.css](file:///home/raul/proyecto_empleo/frontend/app/globals.css#L144-L162)), `--accent-primary` adopta el azul claro `--p-accent: #5ab9fc` y define correctamente el texto de contraste `--p-action-ink: #0a0d14` (ratio **9.05:1**). Sin embargo, el badge móvil de ofertas guardadas en [Header.tsx](file:///home/raul/proyecto_empleo/frontend/components/Header.tsx#L491) y el CTA principal `"Reintentar conexión"` en [offline/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/offline/page.tsx#L51) fuerzan `text-white` sobre `bg-[var(--accent-primary)]`, produciendo `#ffffff` sobre `#5ab9fc` (**2.15:1**, incumpliendo WCAG 2.2 AA 1.4.3 de 4.5:1).
- **Propuesta de implementación:**
  1. Reemplazar `text-white` por `text-[var(--p-action-ink)]` en [Header.tsx](file:///home/raul/proyecto_empleo/frontend/components/Header.tsx#L491) y usar la clase `.btn-primary` (o `text-[var(--p-action-ink)]`) en [offline/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/offline/page.tsx#L51).
  2. Definir el token explícito `--accent-ink: var(--p-accent-ink)` en `:root` y `.dark` en `globals.css` para que cualquier badge o chip sobre fondo `--accent-primary` use `text-[var(--accent-ink)]`.
  3. Auditar mediante búsqueda estática en el frontend (`grep -rn "bg-\[var(--accent-primary)\].*text-white"`) para prevenir regresiones en otros componentes.
- **KPI / Resultado esperado:** Contraste del badge y botón primario en `.dark` sube de **2.15:1** a **9.05:1** (WCAG AAA) y 0 incidencias de legibilidad en modo oscuro.

### [M04-002] Corregir contraste de `:focus-visible` y enlaces en bandas oscuras invertidas (`2.40:1` → `9.11:1`)
- **Prioridad:** `P0` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Hardening`
- **Archivos exactos:** [globals.css](file:///home/raul/proyecto_empleo/frontend/app/globals.css#L53-L58), [globals.css](file:///home/raul/proyecto_empleo/frontend/app/globals.css#L257-L260), [Footer.tsx](file:///home/raul/proyecto_empleo/frontend/components/Footer.tsx#L148-L150), [InAppNotification.tsx](file:///home/raul/proyecto_empleo/frontend/components/InAppNotification.tsx#L67)
- **Situación actual (Evidencia verificada):** La regla global `:focus-visible` en [globals.css](file:///home/raul/proyecto_empleo/frontend/app/globals.css#L257-L260) pinta `outline: 2px solid var(--accent-primary)`. En modo claro, `--accent-primary` es `#1f2de6`. Sin embargo, las superficies invertidas (`Footer.tsx` `bg-[var(--p-inv-bg)]` y `InAppNotification.tsx` `bg-[var(--p-inv-bg)]`) mantienen fondo `#0b0c0e` incluso en modo claro, generando un anillo de foco `#1f2de6` sobre `#0b0c0e` con contraste **2.40:1**, por debajo del **3:1** exigido por WCAG 2.2 AA (`1.4.11` y `2.4.13`).
- **Propuesta de implementación:**
  1. Añadir en `globals.css` un scope de banda inversa `.closing, [data-band="inverse"]` que reasigne `--accent-primary: var(--p-inv-accent);` (`#5ab9fc`), `--accent-hover: #7cc8fd;` y `--text-primary: var(--p-inv-ink);`.
  2. Aplicar `data-band="inverse"` en `<footer className="closing ...">` de [Footer.tsx](file:///home/raul/proyecto_empleo/frontend/components/Footer.tsx#L148) y en el contenedor raíz de [InAppNotification.tsx](file:///home/raul/proyecto_empleo/frontend/components/InAppNotification.tsx#L67).
  3. Verificar en navegador (DevTools Accessibility Inspector / tabulación por teclado sobre el footer en modo claro) que el contorno `:focus-visible` alcanza `9.11:1` contra `#0b0c0e`.
- **KPI / Resultado esperado:** Cumplimiento 100% de WCAG 2.2 SC 1.4.11 / 2.4.13 en foco por teclado dentro de `Footer` y toasts oscuros (`2.40:1` → `9.11:1`).

### [M04-003] Desbloquear renderizado estático/ISR en rutas públicas eliminando `await headers()` incondicional de `RootLayout`
- **Prioridad:** `P0` | **Impacto:** `Rendimiento` | **Esfuerzo:** `L (2-3d)` | **Tipo:** `Optimización`
- **Archivos exactos:** [layout.tsx](file:///home/raul/proyecto_empleo/frontend/app/layout.tsx#L124-L176)
- **Situación actual (Evidencia verificada):** [layout.tsx](file:///home/raul/proyecto_empleo/frontend/app/layout.tsx#L129-L131) ejecuta `const reqHeaders = await headers();` para leer `x-nonce`, `x-pathname` y `accept-language` en cada petición. En Next.js 15 App Router, leer `headers()` en el layout raíz fuerza el renderizado dinámico SSR en **todas las rutas** (incluidas páginas editoriales, `/accesibilidad`, `/glosario`, `/salarios/*`, `/trabajos/*`), impidiendo el *Full Route Cache* y obligando a la CPU `i3-7100` (2C/4T) de `ecosierraserver` a renderizar y consultar `Footer` en cada visita.
- **Propuesta de implementación:**
  1. Sustituir la detección de ruta/idioma en `RootLayout` por detección cliente en `Header` (que ya usa `usePathname()`) y un `lang` base por defecto (`es`) en el layout raíz, moviendo `/en`, `/ca`, `/eu` a layouts de segmento dedicados si procede.
  2. Para los scripts deterministas del `<head>` (`CONSENT_MODE_INIT_SCRIPT` y `THEME_INITIALIZER_SCRIPT` en `headScripts.ts`), evaluar autorización CSP por hash SHA-256 estático en lugar de nonce dinámico por request en rutas públicas cacheadas (manteniendo nonce donde haya formularios sensibles).
  3. Medir TTFB y tasa de `x-nextjs-cache: HIT` / `cf-cache-status: HIT` con `curl -sI https://portalempleoit.com/accesibilidad` tras `next build`.
- **KPI / Resultado esperado:** Reducción estimada de TTFB de >180–350 ms a <40 ms en rutas editoriales/pSEO cacheadas y alivio >50% de carga CPU en PM2 (`i3-7100`).

### [M04-004] Resolver conflicto de scope raíz (`/`) entre Service Worker PWA (`sw.js`) y `OneSignalSDKWorker.js`
- **Prioridad:** `P0` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [ClientOnlyWidgets.tsx](file:///home/raul/proyecto_empleo/frontend/components/ClientOnlyWidgets.tsx#L16-L27), [layout.tsx](file:///home/raul/proyecto_empleo/frontend/app/layout.tsx#L264-L283), [OneSignalSDKWorker.js](file:///home/raul/proyecto_empleo/frontend/public/OneSignalSDKWorker.js#L1), [sw.js](file:///home/raul/proyecto_empleo/frontend/public/sw.js#L1-L89)
- **Situación actual (Evidencia verificada):** [ClientOnlyWidgets.tsx](file:///home/raul/proyecto_empleo/frontend/components/ClientOnlyWidgets.tsx#L19) registra `/sw.js` en el scope por defecto `/`. Al mismo tiempo, [layout.tsx](file:///home/raul/proyecto_empleo/frontend/app/layout.tsx#L273-L279) inicializa OneSignal v16 sin configurar `serviceWorkerParam`, haciendo que OneSignal registre `/OneSignalSDKWorker.js` también sobre el scope raíz `/`. En Web Push / Service Worker API, dos workers distintos sobre el mismo scope se reemplazan mutuamente, rompiendo o bien el modo offline (`/sw.js`) o bien las notificaciones push (`OneSignalSDKWorker.js`).
- **Propuesta de implementación:**
  1. Configurar `serviceWorkerParam: { scope: '/push/onesignal/' }` y `serviceWorkerPath: 'OneSignalSDKWorker.js'` en `OneSignal.init(...)` dentro de [layout.tsx](file:///home/raul/proyecto_empleo/frontend/app/layout.tsx#L273-L279) (o bien unificar en `/sw.js` importando OneSignal solo cuando el usuario dé consentimiento de notificaciones).
  2. Si se opta por scope separado `/push/onesignal/`, servir `OneSignalSDKWorker.js` bajo esa ruta o configurar cabecera `Service-Worker-Allowed: /push/onesignal/` si procede.
  3. Verificar en Chrome DevTools → Application → Service Workers que ambos workers conviven sin desregistrarse al aceptar notificaciones push.
- **KPI / Resultado esperado:** 0 desinstalaciones involuntarias de `sw.js`, preservando 100% el fallback offline PWA y la entrega push OneSignal simultáneamente.

### [M04-005] Eliminar colisión espacial y de estado entre `WelcomeToast`, `InAppNotification` y `CompareFloatingPill`
- **Prioridad:** `P0` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [WelcomeToast.tsx](file:///home/raul/proyecto_empleo/frontend/components/WelcomeToast.tsx#L46-L68), [InAppNotification.tsx](file:///home/raul/proyecto_empleo/frontend/components/InAppNotification.tsx#L18-L70)
- **Situación actual (Evidencia verificada):** Tanto [WelcomeToast.tsx](file:///home/raul/proyecto_empleo/frontend/components/WelcomeToast.tsx#L64-L65) como [InAppNotification.tsx](file:///home/raul/proyecto_empleo/frontend/components/InAppNotification.tsx#L67-L68) se posicionan exactamente en `fixed left-4 sm:left-6 z-[85]` con `bottom: calc(1.5rem + var(--safe-bottom, 0px) + var(--bottom-sticky-offset, 0px))` y ancho `w-[calc(100%-32px)]`. Aunque `WelcomeToast` publica `document.documentElement.dataset.welcomeToastOpen`, `InAppNotification` únicamente comprueba `dataset.cookieBannerOpen` ([línea 21](file:///home/raul/proyecto_empleo/frontend/components/InAppNotification.tsx#L21)) e ignora `welcomeToastOpen`, por lo que ambos toasts se montan uno encima del otro a los 15s y además tapan en móvil a `CompareFloatingPill` (`z-[80]`, también abajo).
- **Propuesta de implementación:**
  1. Hacer que `InAppNotification.tsx` escuche `welcome_toast_visibility` y compruebe `document.documentElement.dataset.welcomeToastOpen !== '1'` antes de revelarse.
  2. Crear un atributo compartido `dataset.bottomToastCount` o variable `--bottom-toast-offset` para que cualquier toast activo en la zona inferior no colisione con `CompareFloatingPill` en `<640px` (p. ej., ocultando temporalmente o elevando la píldora de comparación mientras un toast esté abierto, o limitando a 1 toast simultáneo en cola).
  3. Añadir test E2E en móvil (`390×844`) simulando `cookies_consent` + `subscriber_tech_keywords` + primera visita para confirmar 0 solapamientos visuales.
- **KPI / Resultado esperado:** 0 solapamientos de capas flotantes en viewport móvil `360px–430px` y mejora en tasa de lectura/cierre voluntario de notificaciones.

### [M04-006] Completar accesibilidad modal en el drawer móvil de `Header.tsx` (dialog, focus trap, retorno de foco e `inert`)
- **Prioridad:** `P0` | **Impacto:** `UX` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [Header.tsx](file:///home/raul/proyecto_empleo/frontend/components/Header.tsx#L508-L530), [Header.tsx](file:///home/raul/proyecto_empleo/frontend/components/Header.tsx#L586-L733)
- **Situación actual (Evidencia verificada):** Como cierre parcial de `UX-019`, los modales pasaron a `AccessibleModal.tsx`, pero el menú móvil full-screen de [Header.tsx](file:///home/raul/proyecto_empleo/frontend/components/Header.tsx#L587-L733) (`fixed inset-x-0 top-[var(--nav-total)] h-[calc(100dvh-var(--nav-total))] z-50`) carece de `role="dialog"`, `aria-modal="true"`, `aria-label`, captura de foco (`Tab`/`Shift+Tab` escapa al contenido de la página oculta debajo), movimiento inicial de foco al abrir y restauración del foco al botón hamburguesa al pulsar `Escape` o navegar.
- **Propuesta de implementación:**
  1. Añadir `ref={menuTriggerRef}` al botón hamburguesa ([Header.tsx](file:///home/raul/proyecto_empleo/frontend/components/Header.tsx#L508)), `id="mobile-nav-drawer"`, `role="dialog"`, `aria-modal="true"` y `aria-label` al contenedor del sheet.
  2. Reutilizar un hook compartido `useFocusTrap(isOpen, drawerRef, menuTriggerRef)` que mueva el foco al primer enlace al abrir, atrape `Tab`/`Shift+Tab` dentro del drawer (incluyendo el botón de cierre del header si permanece visible), aplique `inert` a `#top` y `#global-footer` mientras `isOpen === true`, y devuelva el foco a `menuTriggerRef` al cerrar.
  3. Verificar manualmente con teclado (`Tab`, `Shift+Tab`, `Escape`) y VoiceOver/NVDA en viewport `390px`.
- **KPI / Resultado esperado:** Cumplimiento completo de WCAG 2.2 SC 2.4.3 (Focus Order) y 2.1.2 en navegación móvil por teclado y lectores de pantalla.

### [M04-007] Corregir regla `Cache-Control: /public/:path*` inoperante en `next.config.ts`
- **Prioridad:** `P1` | **Impacto:** `Rendimiento` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [next.config.ts](file:///home/raul/proyecto_empleo/frontend/next.config.ts#L73-L82)
- **Situación actual (Evidencia verificada):** [next.config.ts](file:///home/raul/proyecto_empleo/frontend/next.config.ts#L74-L82) declara cabeceras `Cache-Control: public, max-age=86400, stale-while-revalidate=604800` para `source: '/public/:path*'`. En Next.js, los archivos de `frontend/public/` se sirven directamente desde `/` (ej. `/icon-192.png`, `/og-image.png`, `/manifest.json`, `/sw.js`), nunca bajo el prefijo `/public/`, por lo que esta regla nunca se aplica en producción.
- **Propuesta de implementación:**
  1. Sustituir `'/public/:path*'` por reglas específicas en `headers()`:
     - `/:asset(icon-.*\\.png|apple-touch-icon\\.png|logo\\.png|og-image\\.png)` → `public, max-age=604800, stale-while-revalidate=2592000`.
     - `/manifest.json` → `public, max-age=86400, stale-while-revalidate=604800`.
     - `/sw.js` y `/OneSignalSDKWorker.js` → `public, max-age=0, must-revalidate` (evita Service Workers cacheados en CDN Cloudflare al desplegar cambios).
  2. Verificar con `curl -sI http://127.0.0.1:3000/og-image.png` y `/sw.js` tras `npm run build && npm run start`.
- **KPI / Resultado esperado:** Hit ratio de caché en Cloudflare CDN para iconos y assets públicos >95% y propagación inmediata de actualizaciones del Service Worker.

### [M04-008] Externalizar `third-party-lazy-load` fuera de `<head>` y diferir AdSense/OneSignal tras interacción o idle real
- **Prioridad:** `P1` | **Impacto:** `Rendimiento` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Optimización`
- **Archivos exactos:** [layout.tsx](file:///home/raul/proyecto_empleo/frontend/app/layout.tsx#L173-L333)
- **Situación actual (Evidencia verificada):** [layout.tsx](file:///home/raul/proyecto_empleo/frontend/app/layout.tsx#L174-L332) inserta ~155 líneas de JS inline sin minificar directamente en `<head>` en todas las rutas públicas (~5,5 KB extra de HTML bloqueante antes de `<body>`). Además, la línea `307` (`setTimeout(loadAdSense, 2000)`) y la `312` (`setTimeout(loadOneSignal, 2000)`) descargan y ejecutan SDKs externos pesados justo a los 2 segundos, compitiendo con el hilo principal durante la ventana de LCP/INP en móviles de gama media/baja.
- **Propuesta de implementación:**
  1. Mover la lógica de carga condicional de GA4/AdSense/OneSignal desde el `<script>` inline en `<head>` hacia un módulo cliente diferido en `ClientOnlyWidgets.tsx` (dejando en `<head>` únicamente `CONSENT_MODE_INIT_SCRIPT` y `THEME_INITIALIZER_SCRIPT`, que son críticos pre-paint).
  2. Sustituir `setTimeout(loadAdSense, 2000)` por carga en primera interacción (`scroll`, `pointerdown`, `keydown`) con un fallback mediante `requestIdleCallback` (timeout `4500ms`) para no penalizar LCP/TBT.
  3. Validar mediante Lighthouse / Chrome DevTools Performance que el tamaño de `<head>` cae ~5 KB y el Total Blocking Time (TBT) en móvil mejora.
- **KPI / Resultado esperado:** Reducción de ~5 KB por respuesta HTML y mejora estimada de **150–350 ms** en TBT/INP móvil cuando el usuario tiene consentimiento activo.

### [M04-009] Hacer accesible por teclado y evento `blur` el mega-menú "Recursos" de escritorio en `Header.tsx`
- **Prioridad:** `P1` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Hardening`
- **Archivos exactos:** [Header.tsx](file:///home/raul/proyecto_empleo/frontend/components/Header.tsx#L288-L329), [Header.tsx](file:///home/raul/proyecto_empleo/frontend/components/Header.tsx#L533-L583)
- **Situación actual (Evidencia verificada):** El mega-menú de "Recursos" en [Header.tsx](file:///home/raul/proyecto_empleo/frontend/components/Header.tsx#L294-L311) solo se abre con `onMouseEnter` (`openMegaWithDelay`) o con toque en pantallas sin hover (`(hover: none)`). Los usuarios de teclado en escritorio (`Tab`) no tienen forma de abrir el mega-menú (no existe botón disclosure ni apertura con tecla `ArrowDown`/foco), `aria-expanded` está acoplado erróneamente a un `<Link>` de navegación directa, y si el usuario tabula saliendo del panel tampoco hay `onBlur` (`relatedTarget`) que lo cierre.
- **Propuesta de implementación:**
  1. Separar el `<Link href="/recursos">Recursos</Link>` de un botón toggle adyacente (`aria-expanded={megaOpen}`, `aria-controls="desktop-mega-resources"`, `aria-label="Desplegar herramientas y recursos"`) con hit target adecuado (`min-h-[44px] min-w-[36px]`).
  2. Manejar `onKeyDown` (`ArrowDown` abre y enfoca el primer enlace del panel; `Escape` cierra y devuelve foco al botón) y `onBlur` en el contenedor padre verificando `!e.currentTarget.contains(e.relatedTarget)`.
  3. Comprobar navegación completa de las 3 columnas de `megaColumns` únicamente con `Tab`, `Shift+Tab`, `ArrowDown` y `Escape`.
- **KPI / Resultado esperado:** 100% de las 12 rutas de Recursos accesibles desde teclado en escritorio (WCAG 2.2 SC 2.1.1).

### [M04-010] Añadir nombre accesible (`aria-label`), `aria-haspopup="menu"` y navegación por teclado al menú de usuario en `Header.tsx`
- **Prioridad:** `P1` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [Header.tsx](file:///home/raul/proyecto_empleo/frontend/components/Header.tsx#L372-L452)
- **Situación actual (Evidencia verificada):** En el botón del menú de usuario ([Header.tsx](file:///home/raul/proyecto_empleo/frontend/components/Header.tsx#L374-L386)), el nombre del usuario tiene `hidden xl:inline` (línea 383), de modo que entre `1024px` y `1279px` (`lg`–`xl`) solo es visible la inicial (`charAt(0)`). Al carecer de `aria-label`, los lectores de pantalla anuncian literalmente `"R, botón colapsado"`. Además, el desplegable (`userMenuOpen`) no tiene `role="menu"`, `aria-controls`, foco automático al abrir ni cierre con `Tab` al salir.
- **Propuesta de implementación:**
  1. Añadir al botón disparador `aria-label={isEnglish ? 'Account menu' : 'Menú de cuenta'}`, `aria-haspopup="menu"` y `aria-controls="header-user-menu"`.
  2. Asignar `id="header-user-menu"` y `role="menu"` al popover, `role="menuitem"` a cada enlace/botón interno, y mover foco al primer `menuitem` al abrir + soporte `ArrowUp`/`ArrowDown`/`Home`/`End` y retorno de foco al disparador en `Escape`.
  3. Verificar con lector de pantalla / Accessibility Tree en viewport `1024px` y `1440px`.
- **KPI / Resultado esperado:** Nombre accesible descriptivo en todos los breakpoints (`>=1024px`) y manejo estándar WAI-ARIA Menu Button.

### [M04-011] Corregir bug `offsetParent !== null` y añadir bloqueo de scroll + `inert` en `AccessibleModal.tsx`
- **Prioridad:** `P1` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [AccessibleModal.tsx](file:///home/raul/proyecto_empleo/frontend/components/AccessibleModal.tsx#L36-L112)
- **Situación actual (Evidencia verificada):** [AccessibleModal.tsx](file:///home/raul/proyecto_empleo/frontend/components/AccessibleModal.tsx#L47-L65) filtra elementos enfocables usando `el.offsetParent !== null`. Por especificación DOM, cualquier botón o barra hija con `position: fixed` tiene `offsetParent === null`, lo que provoca que el trap de `Tab` lo ignore por completo. Adicionalmente, `AccessibleModal` no bloquea el scroll del `body` ni marca `inert` en los contenedores de fondo, permitiendo scroll de página detrás de `ExitIntentPopup` y lectura con cursor virtual fuera del modal en lectores de pantalla antiguos.
- **Propuesta de implementación:**
  1. Sustituir `el.offsetParent !== null` por una utilidad `isElementVisible(el)` basada en `typeof el.checkVisibility === 'function' ? el.checkVisibility() : el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden'`.
  2. Añadir `document.body.style.overflow = 'hidden'` en el `useEffect` (limpiándolo al cerrar) y aplicar/revertir `inert` en `header`, `#top` y `#global-footer` mientras el modal esté abierto.
  3. Permitir una prop opcional `dialogClassName` (por defecto `w-full max-w-md outline-none`) para soportar modales anchos sin anidar wrappers redundantes.
- **KPI / Resultado esperado:** Focus trap infalible con elementos `fixed`/`sticky` internos, cero scroll fantasma en fondo y aislamiento total de lectores de pantalla.

### [M04-012] Implementar focus trap real, anuncio `aria-live` y alineación segura en viewport en `ShareButton.tsx`
- **Prioridad:** `P1` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Hardening`
- **Archivos exactos:** [ShareButton.tsx](file:///home/raul/proyecto_empleo/frontend/components/ShareButton.tsx#L15-L44), [ShareButton.tsx](file:///home/raul/proyecto_empleo/frontend/components/ShareButton.tsx#L104-L156)
- **Situación actual (Evidencia verificada):** [ShareButton.tsx](file:///home/raul/proyecto_empleo/frontend/components/ShareButton.tsx#L105-L111) declara `role="dialog" aria-modal="true"`, mueve foco al abrir y soporta `Escape`, pero **no implementa trap de `Tab`/`Shift+Tab`**: al pulsar `Tab` sobre `"Abrir Plantilla CV Técnico →"`, el foco escapa del diálogo modal hacia la página subyacente. Asimismo, `right-0` en línea 110 desborda por el borde izquierdo si el botón está alineado a la izquierda en móvil, y el estado `"Enlace copiado"` (línea 92) no tiene región `aria-live="polite"`.
- **Propuesta de implementación:**
  1. Si el popup es un modal (`aria-modal="true"`), envolverlo con `AccessibleModal` (o bien cambiarlo a popover no-modal `aria-modal="false"` con cierre automático en `onBlur` externo y `Escape`).
  2. Añadir `<span className="sr-only" role="status" aria-live="polite">{copied ? 'Enlace de la oferta copiado al portapapeles' : ''}</span>`.
  3. Usar posicionamiento seguro (`left-0 sm:left-auto sm:right-0`) o centrar en móvil mediante `AccessibleModal` para evitar clipping en viewports estrechos (`320px–390px`).
- **KPI / Resultado esperado:** Cero escapes de foco en diálogos modales, feedback auditivo inmediato al copiar enlace y 0 recortes horizontales en móvil.

### [M04-013] Exponer conmutador manual de tema (Claro / Oscuro / Sistema) conectado a `THEME_INITIALIZER_SCRIPT` y `theme-color` dinámico
- **Prioridad:** `P1` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** [headScripts.ts](file:///home/raul/proyecto_empleo/frontend/lib/headScripts.ts#L30-L58), [layout.tsx](file:///home/raul/proyecto_empleo/frontend/app/layout.tsx#L28-L34), [Header.tsx](file:///home/raul/proyecto_empleo/frontend/components/Header.tsx#L332-L468), [Footer.tsx](file:///home/raul/proyecto_empleo/frontend/components/Footer.tsx#L270-L273)
- **Situación actual (Evidencia verificada):** [headScripts.ts](file:///home/raul/proyecto_empleo/frontend/lib/headScripts.ts#L33-L57) implementa la lectura de `localStorage.getItem('theme')` (`'dark'`, `'light'` o sistema) y [globals.css](file:///home/raul/proyecto_empleo/frontend/app/globals.css#L136-L175) define toda la paleta `.dark`. Sin embargo, no existe **ningún control UI** en `Header.tsx`, `Footer.tsx` ni en el portal para que el usuario cambie de tema manualmente. Adicionalmente, `viewport.themeColor` en [layout.tsx](file:///home/raul/proyecto_empleo/frontend/app/layout.tsx#L30-L33) solo usa `@media (prefers-color-scheme)` y no se actualiza si el usuario fuerza un tema distinto al del SO.
- **Propuesta de implementación:**
  1. Crear un componente ligero `ThemeSwitcher` (3 estados: Sistema / Claro / Oscuro, `min-h-[44px]`, iconos SVG monocromos sin emojis, `aria-label` descriptivo) ubicado en la barra inferior del drawer móvil / menú de cuenta en `Header.tsx` y en la fila legal de `Footer.tsx`.
  2. Al cambiar tema, persistir `localStorage.setItem('theme', mode)` (o `removeItem('theme')` para `'system'`), alternar `.dark` en `<html>` y actualizar `<meta name="theme-color">` dinámicamente (`#ffffff` / `#0a0d14`) tanto en `headScripts.ts` al inicio como en el handler cliente.
  3. Verificar ausencia de FOUC al recargar página con `theme='dark'` sobre un SO en modo claro.
- **KPI / Resultado esperado:** 100% de usuarios pueden elegir entre modo papel claro y modo técnico nocturno sin depender de la configuración global del SO.

### [M04-014] Corregir destino de `.skip-link` (`#top` → `#main-content` con `tabIndex={-1}`) y `top` seguro bajo notch iOS
- **Prioridad:** `P1` | **Impacto:** `UX` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [Header.tsx](file:///home/raul/proyecto_empleo/frontend/components/Header.tsx#L258-L260), [layout.tsx](file:///home/raul/proyecto_empleo/frontend/app/layout.tsx#L339), [globals.css](file:///home/raul/proyecto_empleo/frontend/app/globals.css#L262-L282)
- **Situación actual (Evidencia verificada):** [Header.tsx](file:///home/raul/proyecto_empleo/frontend/components/Header.tsx#L258) enlaza `<a className="skip-link" href="#top">`, que apunta al `<div id="top">` de [layout.tsx](file:///home/raul/proyecto_empleo/frontend/app/layout.tsx#L339), un `<div>` genérico sin `tabIndex={-1}`. En Safari/WebKit, saltar a un `<div>` sin `tabIndex={-1}` a menudo no mueve el foco secuencial real del teclado. Además, `.skip-link` en [globals.css](file:///home/raul/proyecto_empleo/frontend/app/globals.css#L265) fija `top: 12px` sin sumar `var(--safe-top)`, quedando bajo el Dynamic Island / notch en iOS PWA.
- **Propuesta de implementación:**
  1. Añadir `tabIndex={-1}` y `outline-none` al contenedor principal (`#top` o un `#main-content` en `<main>` de las páginas) y hacer que `.skip-link` enfoque el `<main>` si existe en el DOM (o `#top` como fallback).
  2. Actualizar `.skip-link` en [globals.css](file:///home/raul/proyecto_empleo/frontend/app/globals.css#L265) a `top: calc(12px + var(--safe-top));`.
  3. Verificar pulsando `Tab` + `Enter` nada más cargar la página en Chrome y Safari macOS/iOS que el siguiente `Tab` entra al primer control del contenido principal.
- **KPI / Resultado esperado:** Salto de navegación fiable en WebKit/Chromium y visibilidad íntegra del skip-link en dispositivos con notch.

### [M04-015] Evitar CLS en `html` con `scrollbar-gutter: stable` y eliminar `transition-colors` bloqueante en `<body>`
- **Prioridad:** `P1` | **Impacto:** `Rendimiento` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [globals.css](file:///home/raul/proyecto_empleo/frontend/app/globals.css#L178-L197), [layout.tsx](file:///home/raul/proyecto_empleo/frontend/app/layout.tsx#L335)
- **Situación actual (Evidencia verificada):** Cuando [Header.tsx](file:///home/raul/proyecto_empleo/frontend/components/Header.tsx#L103) bloquea el scroll aplicando `document.body.style.overflow = 'hidden'` (y al abrir modales), la desaparición súbita de la barra de scroll en navegadores de escritorio/híbridos desplaza horizontalmente toda la página (~15px de CLS). Asimismo, [layout.tsx](file:///home/raul/proyecto_empleo/frontend/app/layout.tsx#L335) aplica `transition-colors duration-200` directamente sobre `<body>`, provocando repintados animados no deseados en hidratación y sin desactivación explícita bajo `@media (prefers-reduced-motion: reduce)`.
- **Propuesta de implementación:**
  1. Añadir `scrollbar-gutter: stable;` a la regla `html` en [globals.css](file:///home/raul/proyecto_empleo/frontend/app/globals.css#L178-L184).
  2. Eliminar `transition-colors duration-200` de `<body>` en [layout.tsx](file:///home/raul/proyecto_empleo/frontend/app/layout.tsx#L335) (o restringirla exclusivamente a un cambio explícito de tema iniciado por el usuario cuando `prefers-reduced-motion: no-preference`).
  3. Validar CLS = `0.000` al abrir/cerrar el menú y modales mediante Performance panel en Chrome DevTools.
- **KPI / Resultado esperado:** CLS = `0` en apertura de modales/drawers y eliminación de flashes de transición en carga inicial.

### [M04-016] Eliminar reflow síncrono por frame y re-renders en `ReadingProgressBar.tsx` + compensar `var(--nav-total)`
- **Prioridad:** `P1` | **Impacto:** `Rendimiento` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [ReadingProgressBar.tsx](file:///home/raul/proyecto_empleo/frontend/components/ReadingProgressBar.tsx#L5-L30)
- **Situación actual (Evidencia verificada):** [ReadingProgressBar.tsx](file:///home/raul/proyecto_empleo/frontend/components/ReadingProgressBar.tsx#L9-L20) ejecuta `setProgress(ratio)` en cada evento `scroll` leyendo síncronamente `document.body.scrollHeight - window.innerHeight`, lo que dispara un re-render React por cada tick de scroll (`60–120 Hz`) y lecturas geométricas forzadas. Además, se posiciona en `fixed top-0 left-0 z-50` (línea 23), quedando oculta detrás del Dynamic Island / barra de estado iOS (`viewportFit: "cover"`) o tapando el borde superior del `Header` (`z-40`), y carece de `@media (prefers-reduced-motion: reduce)` en `transition-transform`.
- **Propuesta de implementación:**
  1. Sustituir `useState` por una referencia directa `barRef` al nodo interno, actualizar `barRef.current.style.transform = \`scaleX(\${ratio})\`` dentro de un único `requestAnimationFrame` coalescido y cachear `scrollHeight` mediante `ResizeObserver` sobre `document.body`.
  2. Mover el posicionamiento a `top-[var(--nav-total)]` (justo en el hairline inferior de `Header`) o bien usar `aria-hidden="true"` si es puramente decorativa (o `role="progressbar"` con `aria-label="Progreso de lectura"` actualizado con debounce).
  3. Añadir `motion-reduce:transition-none` a la barra interna.
- **KPI / Resultado esperado:** **0 re-renders React** durante el scroll en artículos editoriales (`/blog/*`, `/informe-mercado-it`), mejor presupuesto de frame (INP/jank 0) y barra 100% visible bajo notch iOS.

### [M04-017] Diferir hidratación de chunks condicionales (`DevBreakUiToggle`, `ExitIntentPopup`, `InAppNotification`, `WelcomeToast`) en `ClientOnlyWidgets.tsx`
- **Prioridad:** `P1` | **Impacto:** `Rendimiento` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [ClientOnlyWidgets.tsx](file:///home/raul/proyecto_empleo/frontend/components/ClientOnlyWidgets.tsx#L6-L40)
- **Situación actual (Evidencia verificada):** [ClientOnlyWidgets.tsx](file:///home/raul/proyecto_empleo/frontend/components/ClientOnlyWidgets.tsx#L6-L13) importa dinámicamente y descarga/hidrata inmediatamente tras el mount los 8 widgets globales en todas las rutas. Entre ellos:
  - `DevBreakUiToggle` (dev-only) entra en el grafo de producción aunque devuelva `null` en runtime.
  - `ExitIntentPopup` nunca puede mostrarse antes de 12 segundos ni en dispositivos puramente táctiles (`(hover: none)`).
  - `InAppNotification` nunca consulta `/api/fresh-alerts` antes de 15 segundos y solo si existe `subscriber_tech_keywords` en `localStorage`.
  - `WelcomeToast` nunca se muestra si `has_visited_before` está seteado.
- **Propuesta de implementación:**
  1. Guardar `DevBreakUiToggle` tras `process.env.NODE_ENV === 'development'` en `ClientOnlyWidgets.tsx` para que Webpack/Turbopack lo elimine por *dead-code elimination* en producción.
  2. Montar `ExitIntentPopup`, `InAppNotification` y `WelcomeToast` condicionalmente tras `requestIdleCallback` + pre-chequeo síncrono ligero de `localStorage` / `matchMedia('(hover: hover)')` (por ejemplo, no cargar `ExitIntentPopup` en móviles táctiles ni si `exit_popup_already_shown === 'true'`).
  3. Verificar en Network/Coverage de Chrome DevTools la reducción de requests JS iniciales en rutas públicas.
- **KPI / Resultado esperado:** Reducción de **3–4 chunks JS** descargados e hidratados en la carga inicial para usuarios recurrentes y móviles, mejorando INP y TBT.

### [M04-018] Regenerar `og-image.png` con dimensiones reales `1200×630` (actualmente `800×800`) alineada a `DESIGN.md`
- **Prioridad:** `P1` | **Impacto:** `SEO` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [layout.tsx](file:///home/raul/proyecto_empleo/frontend/app/layout.tsx#L82-L97), `frontend/public/og-image.png`
- **Situación actual (Evidencia verificada):** [layout.tsx](file:///home/raul/proyecto_empleo/frontend/app/layout.tsx#L84-L88) declara `width: 1200`, `height: 630` y `twitter.card: "summary_large_image"` apuntando a `/og-image.png`. Sin embargo, la inspección directa del archivo binario `frontend/public/og-image.png` confirma que mide **`800 × 800` px** (relación 1:1 cuadrada, 40 KB), causando recortes verticales agresivos o degradación a tarjeta pequeña en LinkedIn, X/Twitter, Telegram y Slack.
- **Propuesta de implementación:**
  1. Generar una nueva imagen `frontend/public/og-image.png` (y variante opcional `opengraph-image`) a **`1200 × 630` px** reales (<50 KB comprimida) usando la estética Cool Paper (`#eef0f3`), Carbon Ink (`#0b0c0e`), Cobalt Blueprint (`#1f2de6`) y el Stack Mark de `Header.tsx`.
  2. Mantener dimensiones exactas `1200 × 630` en `openGraph.images` y añadir `alt` también en `twitter.images` si se usa objeto descriptor.
  3. Verificar con `file frontend/public/og-image.png` y validador OpenGraph/LinkedIn Post Inspector.
- **KPI / Resultado esperado:** Previsualización nítida `1.91:1` sin recortes en Telegram, LinkedIn y X, aumentando el CTR de enlaces compartidos.

### [M04-019] Sincronizar expiración RGPD de 365 días en `CONSENT_MODE_INIT_SCRIPT` con `layout.tsx`
- **Prioridad:** `P1` | **Impacto:** `Seguridad/RGPD` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [headScripts.ts](file:///home/raul/proyecto_empleo/frontend/lib/headScripts.ts#L12-L27), [layout.tsx](file:///home/raul/proyecto_empleo/frontend/app/layout.tsx#L192-L211)
- **Situación actual (Evidencia verificada):** En [layout.tsx](file:///home/raul/proyecto_empleo/frontend/app/layout.tsx#L197-L200), `getConsent()` invalida el consentimiento almacenado en `localStorage.getItem('cookies_consent')` si `updatedAt` falta o supera `365 días`. Sin embargo, [headScripts.ts](file:///home/raul/proyecto_empleo/frontend/lib/headScripts.ts#L12-L25) (`CONSENT_MODE_INIT_SCRIPT`) lee `cookies_consent` **sin comprobar `updatedAt` ni la caducidad de 365 días**, concediendo señales `'granted'` en `gtag('consent', 'default', ...)` aunque el consentimiento esté caducado.
- **Propuesta de implementación:**
  1. Replicar exactamente la validación de `typeof parsed.updatedAt === 'number' && parsed.updatedAt > 0 && (Date.now() - parsed.updatedAt <= 31536000000)` dentro de `CONSENT_MODE_INIT_SCRIPT` en [headScripts.ts](file:///home/raul/proyecto_empleo/frontend/lib/headScripts.ts#L15-L24).
  2. Añadir un test unitario en `frontend/tests/` que evalúe en un contexto JS aislado (`node:vm`) el script con `updatedAt` expirado (>365d), ausente y vigente.
  3. Ejecutar la suite de tests de seguridad frontend para verificar cumplimiento AEPD/Consent Mode v2.
- **KPI / Resultado esperado:** Coherencia 100% entre el estado de Google Consent Mode v2 y el ciclo de renovación RGPD de 12 meses.

### [M04-020] Prevenir overflow horizontal en móviles `320px–360px` y recuperar acceso a "Guardadas" en tablet `640px–1023px` en `Header.tsx`
- **Prioridad:** `P1` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [Header.tsx](file:///home/raul/proyecto_empleo/frontend/components/Header.tsx#L263-L281), [Header.tsx](file:///home/raul/proyecto_empleo/frontend/components/Header.tsx#L470-L531), [globals.css](file:///home/raul/proyecto_empleo/frontend/app/globals.css#L125-L134)
- **Situación actual (Evidencia verificada):**
  1. En `<375px` (`320px` definido como breakpoint `xs` en `.impeccable/design.json#L69`), `--gut` es `24px` (`48px` de márgenes), dejando `272px` útiles. La marca (`"Portal Trabajo IT"` a `18px whitespace-nowrap` + logo `24px`) junto a los botones `44×44` (Guardadas + Hamburguesa, más el acceso rápido `🛡️` si `showAdminShortcut`) superan `272px`, provocando desbordamiento horizontal o compresión.
  2. Entre `640px` y `1023px` (`sm`–`lg`, iPad portrait), el enlace desktop a "Guardadas" tiene `hidden lg:flex` ([línea 332](file:///home/raul/proyecto_empleo/frontend/components/Header.tsx#L332)) y el icono móvil tiene `sm:hidden` ([línea 485](file:///home/raul/proyecto_empleo/frontend/components/Header.tsx#L485)), haciendo desaparecer el acceso rápido a ofertas guardadas de toda la barra superior en tablets.
- **Propuesta de implementación:**
  1. En [globals.css](file:///home/raul/proyecto_empleo/frontend/app/globals.css#L125-L134), añadir `@media (max-width: 374px) { :root { --gut: 16px; } }`, y en [Header.tsx](file:///home/raul/proyecto_empleo/frontend/components/Header.tsx#L278) usar `text-[16px] sm:text-[18px]` con `min-w-0` en el bloque izquierdo.
  2. Cambiar `sm:hidden` en el botón de "Guardadas" de [Header.tsx](file:///home/raul/proyecto_empleo/frontend/components/Header.tsx#L485) para mantenerlo visible en todo `<lg` (`lg:hidden`), asegurando acceso directo en móvil y iPad.
  3. Verificar en emulador a `320px`, `375px`, `768px` y `1024px` que `document.documentElement.scrollWidth <= window.innerWidth`.
- **KPI / Resultado esperado:** `0px` de scroll horizontal en `320px` y acceso en 1 toque a Ofertas Guardadas en tablets (`640px–1023px`).

### [M04-021] Reemplazar emojis prohibidos (`🛡️`, `🏢`, `📊`) en `Header.tsx` por iconos SVG técnicos monocromos
- **Prioridad:** `P1` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `UX Polish`
- **Archivos exactos:** [Header.tsx](file:///home/raul/proyecto_empleo/frontend/components/Header.tsx#L368), [Header.tsx](file:///home/raul/proyecto_empleo/frontend/components/Header.tsx#L411-L425), [Header.tsx](file:///home/raul/proyecto_empleo/frontend/components/Header.tsx#L479), [Header.tsx](file:///home/raul/proyecto_empleo/frontend/components/Header.tsx#L660-L674), [DESIGN.md](file:///home/raul/proyecto_empleo/frontend/DESIGN.md#L222)
- **Situación actual (Evidencia verificada):** Tanto [DESIGN.md](file:///home/raul/proyecto_empleo/frontend/DESIGN.md#L222) como [design.json](file:///home/raul/proyecto_empleo/frontend/.impeccable/design.json#L144) prohíben explícitamente emojis (`📊`, `🛡️`, `🏢`) en botones y etiquetas de navegación. Sin embargo, [Header.tsx](file:///home/raul/proyecto_empleo/frontend/components/Header.tsx#L368) conserva 8 ocurrencias de emojis en los accesos administrativos (`🛡️ Admin`, `🛡️ Panel Admin`, `🏢 La Oficina 24/7`, `📊 Métricas y Pagos`, líneas 368, 411, 418, 425, 479, 660, 667, 674), rompiendo la coherencia editorial y provocando renderizado inconsistente entre iOS, Windows y Linux.
- **Propuesta de implementación:**
  1. Sustituir los 3 emojis por SVGs inline de `16×16` (`stroke="currentColor" strokeWidth="1.75"`, `aria-hidden="true"`): escudo técnico para Admin, cuadrícula/terminal para Oficina y barras geométricas para Métricas.
  2. Mantener un helper interno `AdminNavIcon` dentro de `Header.tsx` para evitar duplicar SVG markup en desktop, tablet y mobile sheet.
  3. Verificar con `grep -rn "[🛡️🏢📊]" frontend/components/Header.tsx` que devuelve 0 coincidencias.
- **KPI / Resultado esperado:** 100% adherencia a `DESIGN.md` y consistencia visual idéntica en macOS, iOS, Android y Windows.

### [M04-022] Restringir `ExitIntentPopup` a puntero fino (`hover: hover`), añadir `max-h-[90dvh] overflow-y-auto` y quitar `backdrop-blur-sm`
- **Prioridad:** `P1` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `UX Polish`
- **Archivos exactos:** [ExitIntentPopup.tsx](file:///home/raul/proyecto_empleo/frontend/components/ExitIntentPopup.tsx#L38-L66), [ExitIntentPopup.tsx](file:///home/raul/proyecto_empleo/frontend/components/ExitIntentPopup.tsx#L131-L134), [DESIGN.md](file:///home/raul/proyecto_empleo/frontend/DESIGN.md#L162)
- **Situación actual (Evidencia verificada):** [ExitIntentPopup.tsx](file:///home/raul/proyecto_empleo/frontend/components/ExitIntentPopup.tsx#L38-L61) solo escucha `mouseleave` (`e.clientY <= 0`), inútil en dispositivos táctiles, pero además en [línea 131](file:///home/raul/proyecto_empleo/frontend/components/ExitIntentPopup.tsx#L131) usa `backdrop-blur-sm` (prohibido por [DESIGN.md](file:///home/raul/proyecto_empleo/frontend/DESIGN.md#L162): *"blurred glass panels are excluded"*), y el diálogo ([línea 133](file:///home/raul/proyecto_empleo/frontend/components/ExitIntentPopup.tsx#L133)) con el bloque AEPD de 5 párrafos ([líneas 196-203](file:///home/raul/proyecto_empleo/frontend/components/ExitIntentPopup.tsx#L196-L203)) carece de `max-h-[90dvh] overflow-y-auto`, desbordando verticalmente en portátiles de 720px o pantallas en horizontal.
- **Propuesta de implementación:**
  1. Abortar el listener `mouseleave` en el `useEffect` si `!window.matchMedia('(hover: hover) and (pointer: fine)').matches`.
  2. Eliminar `backdrop-blur-sm` de `overlayClassName` usando `bg-[#0b0c0e]/70` sólido y añadir `max-h-[90dvh] overflow-y-auto overscroll-y-contain` al panel del modal ([línea 133](file:///home/raul/proyecto_empleo/frontend/components/ExitIntentPopup.tsx#L133)).
  3. Probar en viewport `1280×600` (landscape corto) que ambos botones (`Suscribirme gratis` y `No, gracias`) permanecen accesibles con scroll interno sin recortes.
- **KPI / Resultado esperado:** Cero clipping vertical en pantallas apaisadas y eliminación de `backdrop-blur` costoso en GPU/compositor.

### [M04-023] Restaurar anillo `:focus-visible` en el input de `ExitIntentPopup.tsx` conforme a WCAG 2.4.13 y `DESIGN.md`
- **Prioridad:** `P1` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [ExitIntentPopup.tsx](file:///home/raul/proyecto_empleo/frontend/components/ExitIntentPopup.tsx#L175), [globals.css](file:///home/raul/proyecto_empleo/frontend/app/globals.css#L257-L260), [DESIGN.md](file:///home/raul/proyecto_empleo/frontend/DESIGN.md#L201)
- **Situación actual (Evidencia verificada):** En [ExitIntentPopup.tsx](file:///home/raul/proyecto_empleo/frontend/components/ExitIntentPopup.tsx#L175), el `<input type="email">` aplica `focus:outline-none focus:border-[var(--accent-primary)]`, suprimiendo explícitamente el anillo global `:focus-visible` de `2px solid var(--accent-primary)` ([globals.css](file:///home/raul/proyecto_empleo/frontend/app/globals.css#L257-L260)) y reemplazándolo por un cambio de borde de `1px` que incumple [DESIGN.md](file:///home/raul/proyecto_empleo/frontend/DESIGN.md#L201) y el criterio WCAG 2.2 `2.4.13 Focus Appearance` (y desaparece en modos de alto contraste). Además, carece de `<label>` visible (`aria-label` tampoco está presente, solo `placeholder="tu@email.com"`).
- **Propuesta de implementación:**
  1. Eliminar `focus:outline-none` y usar `border-[var(--border-strong)] focus-visible:outline-2 focus-visible:outline-[var(--accent-primary)] focus-visible:outline-offset-1` (y clase compartida `.ds-input` en `globals.css`).
  2. Añadir `<label htmlFor="exit-intent-email" className="text-[14px] font-medium text-[var(--text-primary)] text-left">Correo electrónico</label>` visible encima del input, además de `aria-invalid={Boolean(error)}` y `aria-describedby` apuntando al mensaje de error ([línea 206](file:///home/raul/proyecto_empleo/frontend/components/ExitIntentPopup.tsx#L206)).
  3. Verificar navegación con `Tab` y lector de pantalla sobre el formulario del popup.
- **KPI / Resultado esperado:** Cumplimiento WCAG 2.2 SC 1.3.1, 2.4.13 y 3.3.2 en el modal de captación de leads.

### [M04-024] Corregir saltos de jerarquía (`<h4>` sin `<h3>`) y slugificación rota con tildes en `Widgets.tsx`
- **Prioridad:** `P1` | **Impacto:** `SEO` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [Widgets.tsx](file:///home/raul/proyecto_empleo/frontend/components/Widgets.tsx#L34), [Widgets.tsx](file:///home/raul/proyecto_empleo/frontend/components/Widgets.tsx#L44), [Widgets.tsx](file:///home/raul/proyecto_empleo/frontend/components/Widgets.tsx#L85), [Widgets.tsx](file:///home/raul/proyecto_empleo/frontend/components/Widgets.tsx#L93-L97), [Widgets.tsx](file:///home/raul/proyecto_empleo/frontend/components/Widgets.tsx#L125)
- **Situación actual (Evidencia verificada):**
  1. `JobOfTheDayWidget` ([línea 44](file:///home/raul/proyecto_empleo/frontend/components/Widgets.tsx#L44)), `TrendingTechWidget` ([línea 97](file:///home/raul/proyecto_empleo/frontend/components/Widgets.tsx#L97)) y `ReferralWidget` ([línea 125](file:///home/raul/proyecto_empleo/frontend/components/Widgets.tsx#L125)) renderizan `<h4>` directamente sin un `<h3>` padre (en `JobOfTheDayWidget` y `ReferralWidget` no hay ningún `<h3>` en el widget), creando saltos `<h1>` → `<h4>` o `<h2>` → `<h4>` en el árbol de encabezados.
  2. En `TrendingTechWidget` ([línea 93](file:///home/raul/proyecto_empleo/frontend/components/Widgets.tsx#L93)), el `href` construye el slug con `t.category.toLowerCase().replace(/\s&\s/g, '-').replace(/\s/g, '-')`, que **no elimina tildes ni caracteres `/`**, generando URLs rotas (ej. `"Inteligencia Artificial y Datos"` o `"Diseño UX/UI"`).
  3. La barra lateral destacada en `JobOfTheDayWidget` ([línea 34](file:///home/raul/proyecto_empleo/frontend/components/Widgets.tsx#L34)) mide `w-0.5` (`2px`) en vez de `3px` (`w-[3px]`) especificado en `DESIGN.md#L196`, y los enlaces de `TrendingTechWidget` ([línea 94](file:///home/raul/proyecto_empleo/frontend/components/Widgets.tsx#L94)) carecen de `min-h-[44px]`.
- **Propuesta de implementación:**
  1. Cambiar los títulos de widgets autónomos a `<h3>` (o `<p className="font-medium ...">` dentro de tarjetas) y asegurar `min-h-[44px]` en cada enlace de `TrendingTechWidget`.
  2. Reemplazar el `replace` ad-hoc de `TrendingTechWidget` por una función normalizadora compartida (`normalize('NFD').replace(/[\u0300-\u036f]/g, '')` y reemplazo de caracteres no alfanuméricos por `-`).
  3. Ajustar `w-[3px]` en la franja ocre de `JobOfTheDayWidget` y comprobar que no haya 404 en los enlaces de tendencias.
- **KPI / Resultado esperado:** Cero enlaces 404 en el widget de tendencias, jerarquía semántica limpia `h1→h2→h3` y targets táctiles `>=44px`.

### [M04-025] Implementar LRU/expiración en `sw.js`, precachear assets de `/offline` y alinear `OFFLINE_FALLBACK_HTML` al diseño
- **Prioridad:** `P1` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Optimización`
- **Archivos exactos:** [sw.js](file:///home/raul/proyecto_empleo/frontend/public/sw.js#L1-L88)
- **Situación actual (Evidencia verificada):** [sw.js](file:///home/raul/proyecto_empleo/frontend/public/sw.js#L66-L87) aplica *Cache-First* sin límite de entradas ni TTL sobre cualquier asset del mismo origen (`image`, `font`, `style`, `script`, `/_next/static/`):
  - Tras múltiples despliegues, los chunks antiguos de `/_next/static/` permanecen acumulados indefinidamente dentro de `portal-trabajo-cache-v3` porque solo se purgan cachés con otro nombre.
  - Activos no-hashed (`icon-*.png`, `logo.png`, `og-image.png`) quedan congelados con Cache-First sin revalidación (`Stale-While-Revalidate`).
  - `OFFLINE_URLS = ['/offline']` no precachea los recursos estáticos necesarios para hidratar `/offline`, y `OFFLINE_FALLBACK_HTML` ([líneas 3-24](file:///home/raul/proyecto_empleo/frontend/public/sw.js#L3-L24)) usa colores legados (`#fafafa`, `#1d4ed8`) sin soporte `prefers-color-scheme: dark`.
- **Propuesta de implementación:**
  1. Separar en dos cachés: `STATIC_CACHE` (inmutable `/_next/static/` con límite LRU ej. 80 entradas) y `ASSET_CACHE` (imágenes/fuentes públicas con estrategia *Stale-While-Revalidate*).
  2. Añadir cabecera `Cache-Control` / limpieza de entradas antiguas al superar el tope LRU, y actualizar `OFFLINE_FALLBACK_HTML` con variables/media query `@media (prefers-color-scheme: dark)` (`#0a0d14` / `#eef0f3` / `#1f2de6` / `#5ab9fc`).
  3. Verificar en DevTools → Application → Cache Storage que el almacenamiento permanece acotado tras navegar por 20+ rutas.
- **KPI / Resultado esperado:** Crecimiento acotado de Cache Storage (<10 MB), actualización automática de imágenes públicas y fallback offline fiel a la marca en claro/oscuro.

### [M04-026] Corregir bucle `/offline` → `/` en `offline/page.tsx`, añadir listener `online` y mostrar salario/enlace de ofertas cacheadas
- **Prioridad:** `P2` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/offline/page.tsx#L15-L87), [sw.js](file:///home/raul/proyecto_empleo/frontend/public/sw.js#L53-L65)
- **Situación actual (Evidencia verificada):** En [offline/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/offline/page.tsx#L55-L60), el botón secundario `"Volver al inicio"` es un `<Link href="/">`. Cuando el usuario está realmente sin red, pulsar `"Volver al inicio"` dispara una navegación que falla en [sw.js](file:///home/raul/proyecto_empleo/frontend/public/sw.js#L55) y vuelve a servir `/offline` en bucle sin feedback. Además, no existe listener para eventos `online`/`offline` de `window`, ni se muestran salario/categoría almacenados en `SAVED_JOBS_CACHE_KEY` ([líneas 7-13](file:///home/raul/proyecto_empleo/frontend/app/offline/page.tsx#L7-L13)).
- **Propuesta de implementación:**
  1. Añadir estado `isOnline` suscrito a `window.addEventListener('online' / 'offline')`: mientras `!isOnline`, mostrar indicador de estado sin red y deshabilitar o convertir `"Volver al inicio"` en aviso útil; al volver `isOnline === true`, mostrar banner verde `"Conexión restablecida"` y habilitar enlace directo a `/` o recarga.
  2. Ampliar la interfaz `CachedJob` con `salary?: string | null` y `category?: string | null` (ya guardados por `SaveJobButton`) para mostrar datos útiles de comparación incluso sin conexión.
  3. Probar en Chrome DevTools → Network → Offline activando y desactivando la red.
- **KPI / Resultado esperado:** Cero navegaciones circulares frustrantes en modo offline y recuperación en 1 clic al volver la cobertura móvil.

### [M04-027] Aplicar `var(--safe-left)` y `var(--safe-right)` en `.wrap`, `Header`, `Footer` y toasts para iPhone apaisado con Notch
- **Prioridad:** `P2` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `UX Polish`
- **Archivos exactos:** [globals.css](file:///home/raul/proyecto_empleo/frontend/app/globals.css#L8-L11), [globals.css](file:///home/raul/proyecto_empleo/frontend/app/globals.css#L234-L237), [WelcomeToast.tsx](file:///home/raul/proyecto_empleo/frontend/components/WelcomeToast.tsx#L64), [InAppNotification.tsx](file:///home/raul/proyecto_empleo/frontend/components/InAppNotification.tsx#L67)
- **Situación actual (Evidencia verificada):** [globals.css](file:///home/raul/proyecto_empleo/frontend/app/globals.css#L9-L10) declara `--safe-left: env(safe-area-inset-left, 0px)` y `--safe-right: env(safe-area-inset-right, 0px)`, pero **ninguna regla del CSS ni componente del layout las utiliza**. En iPhone con Dynamic Island/Notch en orientación horizontal (`viewportFit: "cover"`), `.wrap` (con `--gut: 24px` en pantallas `<640px` de alto o estrechas) y los toasts fijos (`left-4`) quedan parcialmente cubiertos por la muesca lateral.
- **Propuesta de implementación:**
  1. En `.wrap` ([globals.css](file:///home/raul/proyecto_empleo/frontend/app/globals.css#L234-L237)), usar `width: min(100% - 2 * max(var(--gut), var(--safe-left), var(--safe-right)), 1280px)` o `padding-inline: var(--safe-left) var(--safe-right)` coordinado con `--gut`.
  2. En `WelcomeToast.tsx` y `InAppNotification.tsx`, ajustar `left` con `style={{ left: 'max(1rem, var(--safe-left))', ... }}`.
  3. Verificar en Xcode Simulator / Chrome DevTools Responsive iPhone 15 Pro Landscape (`852×393`).
- **KPI / Resultado esperado:** 100% de contenido y toasts libres de recorte por Dynamic Island/Notch en orientación horizontal iOS.

### [M04-028] Añadir `interactiveWidget: 'resizes-content'` al export `viewport` para teclados virtuales móviles
- **Prioridad:** `P2` | **Impacto:** `UX` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `UX Polish`
- **Archivos exactos:** [layout.tsx](file:///home/raul/proyecto_empleo/frontend/app/layout.tsx#L28-L34)
- **Situación actual (Evidencia verificada):** `viewport` en [layout.tsx](file:///home/raul/proyecto_empleo/frontend/app/layout.tsx#L28-L34) únicamente define `viewportFit: "cover"` y `themeColor`. En Android Chrome/Edge, por defecto el teclado virtual actúa como `resizes-visual` (superponiéndose sobre elementos `position: fixed` inferiores como modales, barras sticky o el formulario de `ExitIntentPopup`), ocultando botones de envío o alertas de error mientras se escribe.
- **Propuesta de implementación:**
  1. Añadir `interactiveWidget: "resizes-content"` en `export const viewport: Viewport` en [layout.tsx](file:///home/raul/proyecto_empleo/frontend/app/layout.tsx#L28-L34) (soportado nativamente en Next.js 15 `Viewport`).
  2. Comprobar que el `<meta name="viewport" ... interactive-widget=resizes-content>` aparece en el HTML SSR sin warnings de TypeScript (`npx tsc --noEmit`).
- **KPI / Resultado esperado:** Los botones `Submit` de modales y formularios permanecen visibles encima del teclado virtual en Chrome Android.

### [M04-029] Evitar herencia global de `alternates.canonical: BASE_URL` desde `RootLayout` hacia rutas hijas
- **Prioridad:** `P2` | **Impacto:** `SEO` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [layout.tsx](file:///home/raul/proyecto_empleo/frontend/app/layout.tsx#L108-L115)
- **Situación actual (Evidencia verificada):** [layout.tsx](file:///home/raul/proyecto_empleo/frontend/app/layout.tsx#L108-L114) define `alternates.canonical: BASE_URL` y `alternates.languages` (`es-ES`, `en`, `x-default` apuntando a `/`) en el objeto `metadata` raíz. En Next.js, cualquier subpágina que no sobrescriba explícitamente `alternates.canonical` hereda `canonical: https://portalempleoit.com` (la Home), lo que puede provocar desindexación accidental si una ruta nueva omite su propio `alternates`.
- **Propuesta de implementación:**
  1. Eliminar `canonical` y `languages` del objeto `metadata` en `RootLayout` (conservando `metadataBase: new URL(BASE_URL)` y `alternates.types['application/rss+xml']`).
  2. Asegurar que `app/page.tsx` y `app/en/page.tsx` declaran explícitamente sus propios `canonical` y `hreflang`.
  3. Verificar en HTML renderizado de rutas secundarias (`/accesibilidad`, `/offline`) que cada página emite únicamente su propio canonical.
- **KPI / Resultado esperado:** Cero riesgo de canonicalización errónea hacia `/` en rutas nuevas o utilitarias.

### [M04-030] Optimizar precarga y pesos de fuentes `Geist` y `Geist_Mono` alineados a `DESIGN.md`
- **Prioridad:** `P2` | **Impacto:** `Rendimiento` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [layout.tsx](file:///home/raul/proyecto_empleo/frontend/app/layout.tsx#L13-L26), [DESIGN.md](file:///home/raul/proyecto_empleo/frontend/DESIGN.md#L132-L134)
- **Situación actual (Evidencia verificada):** [layout.tsx](file:///home/raul/proyecto_empleo/frontend/app/layout.tsx#L13-L26) configura tanto `Geist` como `Geist_Mono` con `preload: true`, y `geistSans` carga la fuente variable completa sin `adjustFontFallback: true` ni `fallback: ["system-ui", "-apple-system", "sans-serif"]`. Precargar dos fuentes simultáneamente en `<head>` compite por el ancho de banda crítico inicial (especialmente con `Geist_Mono`, usada en etiquetas y cifras secundarias), mientras que `Geist` podría priorizarse sola en el preload crítico.
- **Propuesta de implementación:**
  1. Mantener `preload: true` en `geistSans` (`fallback: ["system-ui", "-apple-system", "sans-serif"]`, `adjustFontFallback: true`) y evaluar `preload: false` en `geistMono` si no forma parte del elemento LCP principal (o usar `weight: ["400", "500"]` en ambas si no se necesitan otros ejes variables).
  2. Verificar en Network waterfall (Slow 4G) que el `<link rel="preload" as="font">` prioritario corresponde a `geistSans` y que no hay CLS por cambio de fuente (`font-display: swap` + `adjustFontFallback`).
- **KPI / Resultado esperado:** Menor contención de red en el primer roundtrip (~15–30 KB menos en preload crítico) y FCP más estable.

### [M04-031] Retirar configuración legada `tailwind.config.ts` con `indigo` prohibido y plugin `@tailwindcss/line-clamp` inexistente
- **Prioridad:** `P2` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `Refactor`
- **Archivos exactos:** [tailwind.config.ts](file:///home/raul/proyecto_empleo/frontend/tailwind.config.ts#L1-L23), [globals.css](file:///home/raul/proyecto_empleo/frontend/app/globals.css#L1), [DESIGN.md](file:///home/raul/proyecto_empleo/frontend/DESIGN.md#L128)
- **Situación actual (Evidencia verificada):** El proyecto usa Tailwind CSS v4 (`@import "tailwindcss";` en [globals.css](file:///home/raul/proyecto_empleo/frontend/app/globals.css#L1) y `@tailwindcss/postcss` en [postcss.config.mjs](file:///home/raul/proyecto_empleo/frontend/postcss.config.mjs#L3)) sin directiva `@config`. Por ello, [tailwind.config.ts](file:///home/raul/proyecto_empleo/frontend/tailwind.config.ts#L1-L23) es código muerto que además sobrescribe `indigo: { 600: '#4f46e5', 700: '#4338ca' }` (violando la regla *"The No-Violet Rule"* de [DESIGN.md](file:///home/raul/proyecto_empleo/frontend/DESIGN.md#L128)) e importa `require('@tailwindcss/line-clamp')`, paquete ni siquiera instalado en `frontend/package.json`.
- **Propuesta de implementación:**
  1. Eliminar `frontend/tailwind.config.ts` tras confirmar con búsqueda global que ningún script ni tooling lo importa explícitamente (Tailwind v4 centraliza toda configuración en `@theme inline` dentro de `globals.css`).
  2. Ejecutar `npm run build` y `npm run lint` en `frontend/` para confirmar compilación limpia sin diferencias de CSS generado.
- **KPI / Resultado esperado:** Eliminación de configuración confusa/rota y cumplimiento limpio de Tailwind v4 CSS-first.

### [M04-032] Sustituir clases inoperantes `animate-in`/`fade-in`/`zoom-in-95` en `ExitIntentPopup.tsx` por keyframes propios con `reduced-motion`
- **Prioridad:** `P2` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [ExitIntentPopup.tsx](file:///home/raul/proyecto_empleo/frontend/components/ExitIntentPopup.tsx#L131-L133), [globals.css](file:///home/raul/proyecto_empleo/frontend/app/globals.css#L382-L423)
- **Situación actual (Evidencia verificada):** [ExitIntentPopup.tsx](file:///home/raul/proyecto_empleo/frontend/components/ExitIntentPopup.tsx#L131-L133) usa las clases `animate-in fade-in duration-200` y `animate-in zoom-in-95 duration-200`, propias de `tailwindcss-animate`. Dado que `tailwindcss-animate` no está instalado en `frontend/package.json` ni importado en `globals.css`, dichas clases no generan ninguna regla CSS y el modal aparece de golpe sin transición ni respeto al token `--ease-out` / `data-motion`.
- **Propuesta de implementación:**
  1. Definir en [globals.css](file:///home/raul/proyecto_empleo/frontend/app/globals.css#L382-L423) las utilidades `@keyframes modal-backdrop-in` y `@keyframes modal-panel-in` (`180ms var(--ease-out)`), activadas bajo `[data-motion="true"]` y desactivadas dentro de `@media (prefers-reduced-motion: reduce)`.
  2. Reemplazar `animate-in fade-in duration-200` / `animate-in zoom-in-95 duration-200` en `ExitIntentPopup.tsx` por las nuevas clases del sistema (`modal-backdrop-enter` / `modal-panel-enter`).
  3. Verificar en DevTools Animations inspector con `prefers-reduced-motion` activado y desactivado.
- **KPI / Resultado esperado:** Micro-interacción de entrada fluida (solo compositor `opacity`/`transform`) con respeto estricto a `prefers-reduced-motion`.

### [M04-033] Añadir variantes `.btn-icon`, `.btn-sm` y `.btn-ghost-inverse` en `globals.css` para eliminar overrides `!important`
- **Prioridad:** `P2` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Refactor`
- **Archivos exactos:** [globals.css](file:///home/raul/proyecto_empleo/frontend/app/globals.css#L285-L321), [Header.tsx](file:///home/raul/proyecto_empleo/frontend/components/Header.tsx#L521), [Footer.tsx](file:///home/raul/proyecto_empleo/frontend/components/Footer.tsx#L175), [InAppNotification.tsx](file:///home/raul/proyecto_empleo/frontend/components/InAppNotification.tsx#L94)
- **Situación actual (Evidencia verificada):** Debido a que `.btn-primary` y `.btn-secondary` en [globals.css](file:///home/raul/proyecto_empleo/frontend/app/globals.css#L285-L299) fijan `padding: 0 24px`, `font-size: 16px` y `background-color` dentro de `@layer components`, los componentes recurren a hacks `!important` difíciles de mantener: `!px-0` ([Header.tsx](file:///home/raul/proyecto_empleo/frontend/components/Header.tsx#L521)), `!bg-transparent !text-[var(--p-inv-ink)] !border-white/25 hover:!bg-white/10` ([Footer.tsx](file:///home/raul/proyecto_empleo/frontend/components/Footer.tsx#L175), sin gating `@media (hover: hover)`!) y `!min-h-[44px] !px-4 !text-[14px]` ([InAppNotification.tsx](file:///home/raul/proyecto_empleo/frontend/components/InAppNotification.tsx#L94)).
- **Propuesta de implementación:**
  1. Incorporar en `@layer components` de `globals.css`: `.btn-icon` (`44×44px`, `padding: 0`), `.btn-sm` (`min-height: 44px; padding: 0 16px; font-size: 14px`) y `.btn-ghost-inverse` (borde `rgba(238,240,243,0.25)`, hover gated bajo `@media (hover: hover) and (pointer: fine)`).
  2. Migrar `Header.tsx`, `Footer.tsx` e `InAppNotification.tsx` eliminando todos los modificadores `!`.
  3. Confirmar visualmente en modo claro, oscuro y móvil táctil que los estados hover no quedan pegados en iOS/Android.
- **KPI / Resultado esperado:** Cero `!important` en botones del shell global y eliminación de estados hover pegajosos en móvil dentro del Footer.

### [M04-034] Mejorar área táctil (`>=44px`) de los 32 enlaces del directorio en `Footer.tsx` y añadir `rel="noopener noreferrer"` al RSS
- **Prioridad:** `P2` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `UX Polish`
- **Archivos exactos:** [Footer.tsx](file:///home/raul/proyecto_empleo/frontend/components/Footer.tsx#L207-L274)
- **Situación actual (Evidencia verificada):** Mientras los botones `Telegram →` y `RSS Feed →` ([Footer.tsx](file:///home/raul/proyecto_empleo/frontend/components/Footer.tsx#L202-L214)) tienen `min-h-[44px]`, los 32 enlaces de las columnas `Sectores y Stacks`, `Búsquedas Frecuentes pSEO` y `Herramientas y Legal` ([líneas 223-269](file:///home/raul/proyecto_empleo/frontend/components/Footer.tsx#L223-L269)) miden ~20px de alto con apenas `8px` de separación (`space-y-2`), y en móvil/escritorio la 4.ª columna agrupa 24 enlaces en `grid-cols-2` apretada donde los títulos largos saltan a 2 líneas. Además, el enlace `RSS Feed →` ([línea 209](file:///home/raul/proyecto_empleo/frontend/components/Footer.tsx#L209)) abre `target="_blank"` sin `rel="noopener noreferrer"`.
- **Propuesta de implementación:**
  1. Añadir `rel="noopener noreferrer"` al enlace `/feed.xml` en [Footer.tsx](file:///home/raul/proyecto_empleo/frontend/components/Footer.tsx#L207-L210).
  2. En móvil (`<640px`), dar a los enlaces del directorio `inline-flex items-center min-h-[40px] sm:min-h-[32px] py-1` (o grupos colapsables `<details>`/`<summary>` en móvil para reducir la altura del footer y garantizar `44px` de área táctil cómoda sin disparar toques erróneos), y pasar la columna 4 en móvil a 1 columna o mayor separación `gap-y-2.5`.
  3. Verificar en DevTools mobile (`390×844`) el espaciado entre centros de enlaces (`>=24px` mínimo WCAG 2.2 SC 2.5.8 y `>=44px` en móvil).
- **KPI / Resultado esperado:** Cumplimiento estricto de WCAG 2.2 SC 2.5.8 (Target Size) en móvil y mejora de escaneabilidad en el footer.

### [M04-035] Actualizar `manifest.json` (`shortcuts`, `categories`, `theme_color` coherente y retirar bloqueo `orientation: "portrait-primary"`)
- **Prioridad:** `P2` | **Impacto:** `UX` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [manifest.json](file:///home/raul/proyecto_empleo/frontend/public/manifest.json#L1-L33), [compatibilidad_multidispositivo.md](file:///home/raul/proyecto_empleo/docs/cerebro/01_ARQUITECTURA/compatibilidad_multidispositivo.md#L12-L23)
- **Situación actual (Evidencia verificada):** [manifest.json](file:///home/raul/proyecto_empleo/frontend/public/manifest.json#L9-L11) impone `"orientation": "portrait-primary"`, lo que fuerza orientación vertical al instalar la PWA en tablets/iPad/foldables en contra de [compatibilidad_multidispositivo.md](file:///home/raul/proyecto_empleo/docs/cerebro/01_ARQUITECTURA/compatibilidad_multidispositivo.md#L15). También mezcla `"background_color": "#ffffff"` con `"theme_color": "#0a0d14"` (oscuro) y carece de `shortcuts` y `categories`.
- **Propuesta de implementación:**
  1. Eliminar `"orientation": "portrait-primary"` (o usar `"any"`), alinear `"background_color": "#eef0f3"` y `"theme_color": "#1f2de6"` (o `#ffffff` acorde a light-first `layout.tsx`), y añadir `categories: ["business", "productivity"]`.
  2. Añadir `shortcuts` a `/trabajos/informatica-tecnologia` ("Explorar vacantes"), `/salarios` ("Calculadora salarial") y `/ofertas-guardadas` ("Ofertas guardadas") usando `/icon-192.png`.
  3. Validar el manifiesto en Chrome DevTools → Application → Manifest (0 errores ni advertencias).
- **KPI / Resultado esperado:** PWA instalable sin bloqueo de rotación en tablets y accesos directos nativos desde el launcher Android/Desktop.

### [M04-036] Actualizar `/accesibilidad` a WCAG 2.2 AA y corregir sintaxis markdown cruda (`*keyboard traps*`, `` `aria-live` ``)
- **Prioridad:** `P2` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `UX Polish`
- **Archivos exactos:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/accesibilidad/page.tsx#L8), [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/accesibilidad/page.tsx#L32-L56), [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/accesibilidad/page.tsx#L76)
- **Situación actual (Evidencia verificada):** [accesibilidad/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/accesibilidad/page.tsx#L32-L52) declara conformidad parcial con **WCAG 2.1 AA** (y fecha `"Noviembre de 2026"`), quedando desfasada frente a los criterios vigentes de **WCAG 2.2 AA** (Target Size Minimum `2.5.8`, Focus Not Obscured `2.4.11`, Accessible Authentication `3.3.8`, Redundant Entry `3.3.7`). Adicionalmente, las líneas [56](file:///home/raul/proyecto_empleo/frontend/app/accesibilidad/page.tsx#L56) y [76](file:///home/raul/proyecto_empleo/frontend/app/accesibilidad/page.tsx#L76) renderizan asteriscos y backticks literales (`(*keyboard traps*)` y `` (`aria-live`) ``) en JSX.
- **Propuesta de implementación:**
  1. Actualizar metadata y cuerpo de `/accesibilidad` referenciando **WCAG 2.2 Nivel AA** (y UNE-EN 301 549), añadiendo los compromisos de tamaño táctil `>=44px` y foco no ocultado por barras fijas (`scroll-padding-top/bottom`).
  2. Reemplazar `*keyboard traps*` por `<em>keyboard traps</em>` (trampas de teclado) y `` `aria-live` `` por `<code>aria-live</code>`.
  3. Actualizar la fecha de revisión técnica al mes de despliegue vigente.
- **KPI / Resultado esperado:** Declaración legal de accesibilidad sin erratas de marcado y alineada a WCAG 2.2 AA y Ley 11/2023.

### [M04-037] Evitar truncamiento ciego en `Breadcrumbs.tsx` y mejorar target táctil en móvil
- **Prioridad:** `P2` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `UX Polish`
- **Archivos exactos:** [Breadcrumbs.tsx](file:///home/raul/proyecto_empleo/frontend/components/Breadcrumbs.tsx#L45-L60)
- **Situación actual (Evidencia verificada):** [Breadcrumbs.tsx](file:///home/raul/proyecto_empleo/frontend/components/Breadcrumbs.tsx#L47-L56) aplica `truncate max-w-[160px] sm:max-w-none` en los enlaces intermedios y `truncate max-w-[200px] sm:max-w-[380px]` en el nodo actual, confiando en `title={item.label}` para ver el texto completo. El atributo `title` no es accesible en pantallas táctiles ni por teclado, y los enlaces de `text-[13px]` carecen de padding vertical cómodo en móvil.
- **Propuesta de implementación:**
  1. Permitir salto natural (`break-words`) en el último elemento (`aria-current="page"`) eliminando `truncate max-w-[380px]` en desktop y elevando o quitando el límite en móvil para que el título completo siga legible.
  2. Añadir `inline-flex items-center min-h-[36px] py-1` a los `<Link>` de breadcrumb en móvil (`<640px`) y `gap-x-1` limpio para cumplir separación táctil WCAG 2.2 `2.5.8`.
  3. Verificar con el fixture `worst` de `breakUiFixtures.ts` (títulos de 140 caracteres) que no rompe el flujo horizontal.
- **KPI / Resultado esperado:** Migas de pan 100% legibles sin depender de hover (`title`) y mayor precisión táctil en móvil.

### [M04-038] Activar atajo global `/` en `Header.tsx` para subpáginas y añadir acceso rápido a búsqueda en el sheet móvil
- **Prioridad:** `P2` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** [Header.tsx](file:///home/raul/proyecto_empleo/frontend/components/Header.tsx#L145-L155), [Header.tsx](file:///home/raul/proyecto_empleo/frontend/components/Header.tsx#L587-L609)
- **Situación actual (Evidencia verificada):** El botón `"Buscar /"` de [Header.tsx](file:///home/raul/proyecto_empleo/frontend/components/Header.tsx#L334-L345) muestra un `<kbd>/</kbd>` al usuario, pero `Header.tsx` no registra ningún listener de teclado para `/` cuando no hay un input enfocado (solo maneja `Escape` en [línea 111](file:///home/raul/proyecto_empleo/frontend/components/Header.tsx#L111)). En rutas como `/salarios`, `/empresas` o `/blog/*`, pulsar `/` en el teclado no hace nada. En móvil (`<1024px`), tampoco existe botón rápido de búsqueda dentro del drawer (`isOpen`).
- **Propuesta de implementación:**
  1. En el `useEffect` de teclado de [Header.tsx](file:///home/raul/proyecto_empleo/frontend/components/Header.tsx#L110-L116), capturar `e.key === '/'` (si `!e.ctrlKey && !e.metaKey && !e.altKey` y `document.activeElement` no es `INPUT`/`TEXTAREA`/`SELECT`/`isContentEditable`) para ejecutar `e.preventDefault(); handleQuickSearch();`.
  2. Añadir un enlace/botón `"Buscar ofertas"` al inicio del sheet móvil ([líneas 590-608](file:///home/raul/proyecto_empleo/frontend/components/Header.tsx#L590-L608)) para que en cualquier subpágina móvil esté a un toque.
  3. Verificar en `/salarios` y `/accesibilidad` que pulsar `/` enfoca la búsqueda o navega a `/#search-q` sin interferir al escribir dentro de formularios.
- **KPI / Resultado esperado:** Paridad real entre el indicador visual `<kbd>/</kbd>` y el comportamiento de teclado en todo el portal.

### [M04-039] Endurecer `SafeHtml.tsx` forzando `rel="noopener noreferrer"` en enlaces externos y `overflow-wrap: anywhere`
- **Prioridad:** `P2` | **Impacto:** `Seguridad/RGPD` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Hardening`
- **Archivos exactos:** [SafeHtml.tsx](file:///home/raul/proyecto_empleo/frontend/components/SafeHtml.tsx#L6-L19)
- **Situación actual (Evidencia verificada):** [SafeHtml.tsx](file:///home/raul/proyecto_empleo/frontend/components/SafeHtml.tsx#L6-L19) delega en `sanitizeMarkdownHtml`, que permite `target` y `rel` en enlaces `<a>` sin garantizar automáticamente `rel="noopener noreferrer"` cuando el HTML entrante trae `target="_blank"`. Además, el contenedor `<Tag>` no aplica `overflow-wrap: anywhere`, por lo que URLs largas o identificadores técnicos sin espacios en markdown editorial pueden provocar desbordamiento horizontal en `320px–390px`.
- **Propuesta de implementación:**
  1. Añadir un hook de sanitización o post-procesado en `sanitizeMarkdownHtml` (o wrapper en `SafeHtml.tsx`) que añada `rel="noopener noreferrer"` siempre que exista `target="_blank"`, y restrinja `class` si no es estrictamente necesario.
  2. Incluir `break-words [overflow-wrap:anywhere]` por defecto junto a `className` en `<Tag>` dentro de [SafeHtml.tsx](file:///home/raul/proyecto_empleo/frontend/components/SafeHtml.tsx#L18).
  3. Añadir caso de prueba en `tests/securityMediumBatch4.test.ts` (o test dedicado) verificando `<a href="https://example.com" target="_blank">` y una URL continua de 120 caracteres.
- **KPI / Resultado esperado:** Cero riesgo de reverse-tabnabbing y cero scroll horizontal en artículos con URLs o trazas largas.

### [M04-040] Corregir pesos tipográficos prohibidos (`font-semibold`) y `uppercase` en encabezados de `offline/page.tsx` y `Widgets.tsx`
- **Prioridad:** `P2` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `UX Polish`
- **Archivos exactos:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/offline/page.tsx#L39), [Widgets.tsx](file:///home/raul/proyecto_empleo/frontend/components/Widgets.tsx#L85), [DESIGN.md](file:///home/raul/proyecto_empleo/frontend/DESIGN.md#L149)
- **Situación actual (Evidencia verificada):** La regla *"The Sentence Case & Weight 500 Rule"* de [DESIGN.md](file:///home/raul/proyecto_empleo/frontend/DESIGN.md#L149) establece peso `500` (`font-medium`) y *sentence case* para encabezados y etiquetas. Sin embargo, [offline/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/offline/page.tsx#L39) usa `font-semibold` (`600`) en su `<h1>`, y [Widgets.tsx](file:///home/raul/proyecto_empleo/frontend/components/Widgets.tsx#L85) aplica `font-semibold uppercase` sobre el `<h3>` `"Categorías en Tendencia"` (y `uppercase` también en etiquetas de líneas 36 y 121).
- **Propuesta de implementación:**
  1. Cambiar `font-semibold` a `font-medium` con `tracking-[-0.025em]` en `offline/page.tsx#L39` y `Widgets.tsx#L85`.
  2. Retirar `uppercase` de los encabezados y etiquetas de `Widgets.tsx` y `offline/page.tsx` (`tracking-wider uppercase` → sentence case con `font-mono text-[13px] font-medium`).
  3. Revisar visualmente la cohesión tipográfica junto a `Header.tsx` y `Footer.tsx`.
- **KPI / Resultado esperado:** Consistencia tipográfica 100% fiel a *The Engineering Compensation & Career Ledger*.

### [M04-041] Alinear `DevBreakUiToggle.tsx` a tokens `.dark` y ampliar `breakUiFixtures.ts` con tokens sin espacios y conmutador de tema
- **Prioridad:** `P2` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `UX Polish`
- **Archivos exactos:** [DevBreakUiToggle.tsx](file:///home/raul/proyecto_empleo/frontend/components/DevBreakUiToggle.tsx#L40-L68), [breakUiFixtures.ts](file:///home/raul/proyecto_empleo/frontend/lib/breakUiFixtures.ts#L54-L101)
- **Situación actual (Evidencia verificada):** [DevBreakUiToggle.tsx](file:///home/raul/proyecto_empleo/frontend/components/DevBreakUiToggle.tsx#L43-L64) utiliza estilos duros `bg-neutral-200/95 border-neutral-300 rounded-full`, altura `min-h-[36px]` (<44px) y `fontFamily: 'system-ui...'` en lugar de los tokens del sistema (`--bg-surface`, `--r-lg`), lo que produce un widget brillante fuera de lugar en `.dark`. Asimismo, [breakUiFixtures.ts](file:///home/raul/proyecto_empleo/frontend/lib/breakUiFixtures.ts#L54-L101) incluye nombres largos con espacios y CJK, pero carece de cadenas continuas sin espacios (ej. URLs o slugs de 60+ chars) para detectar roturas reales de `break-words`/`min-w-0`.
- **Propuesta de implementación:**
  1. Refactorizar `DevBreakUiToggle.tsx` con `bg-[var(--bg-surface)] border-[var(--border-strong)] rounded-[var(--r-lg)] shadow-[var(--shadow-overlay)]` y botones `min-h-[44px]`.
  2. Añadir un botón rápido claro/oscuro en la barra dev para probar `break-ui` en ambos modos, y agregar en `BREAK_UI_JOBS_WORST` un `company`/`title` con token largo sin espacios (`Northwind_MultiRegion_Kubernetes_eBPF_Core_Platform_Architecture_v2`).
  3. Verificar en desarrollo con `?debug=break-ui&data=worst` en `320px` móvil y `.dark`.
- **KPI / Resultado esperado:** Detección temprana de overflows reales y regresiones de contraste durante QA local.

### [M04-042] Limpiar tokens muertos (`--bar`), añadir utilidades `.type-h1`..`.type-label` en `globals.css` y retirar atributos inertes de `<html>`
- **Prioridad:** `P2` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Refactor`
- **Archivos exactos:** [globals.css](file:///home/raul/proyecto_empleo/frontend/app/globals.css#L19), [globals.css](file:///home/raul/proyecto_empleo/frontend/app/globals.css#L86-L94), [layout.tsx](file:///home/raul/proyecto_empleo/frontend/app/layout.tsx#L149-L157)
- **Situación actual (Evidencia verificada):** [globals.css](file:///home/raul/proyecto_empleo/frontend/app/globals.css#L19) define `--bar: 0px;` sin ningún consumidor, y las variables tipográficas `--t-h1`, `--t-h2`, `--t-h3`, `--t-lead`, `--t-card`, `--t-small`, `--t-label`, `--t-stat` ([líneas 86-94](file:///home/raul/proyecto_empleo/frontend/app/globals.css#L86-L94)) no exponen clases semánticas en `@layer components`, lo que históricamente provocó errores en Tailwind v4 (`UX-009` donde `text-[var(--t-h1)]` compiló como `color`). Además, [layout.tsx](file:///home/raul/proyecto_empleo/frontend/app/layout.tsx#L149-L157) añade `data-type="software"`, `data-radius="sharp"`, `data-buttons="solid"` y `<meta name="page-type" / "site-kind">` que no son leídos por ningún CSS ni JS.
- **Propuesta de implementación:**
  1. Eliminar `--bar: 0px;` de `globals.css` y los atributos/meta inertes de [layout.tsx](file:///home/raul/proyecto_empleo/frontend/app/layout.tsx#L149-L157) (conservando `data-motion="true"` que sí usa `globals.css`).
  2. Definir en `@layer components` de `globals.css` utilidades explícitas `.type-display`, `.type-h1`, `.type-h2`, `.type-h3`, `.type-lead`, `.type-label` combinando `font-size`, `line-height`, `letter-spacing` y `font-weight: 500`.
  3. Ejecutar `npm run build` para confirmar que no hay referencias rotas.
- **KPI / Resultado esperado:** Código CSS más limpio, prevención estructural frente a regresiones tipo `UX-009` y HTML más ligero.

### [M04-043] Optimizar configuración de `next/image` (`avif`/`webp`, `minimumCacheTTL`, `deviceSizes`) en `next.config.ts`
- **Prioridad:** `P2` | **Impacto:** `Rendimiento` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [next.config.ts](file:///home/raul/proyecto_empleo/frontend/next.config.ts#L23-L30)
- **Situación actual (Evidencia verificada):** [next.config.ts](file:///home/raul/proyecto_empleo/frontend/next.config.ts#L23-L30) solo configura `remotePatterns: [{ protocol: 'https', hostname: 'logo.clearbit.com' }]` sin `formats`, `minimumCacheTTL` ni `deviceSizes` / `imageSizes` alineados a los tamaños reales de logos (`40px`, `56px`) y breakpoints (`320..1440`). Esto reduce la compresión moderna (AVIF) y acorta la caché de optimización de imágenes en `ecosierraserver` (2C/4T).
- **Propuesta de implementación:**
  1. Añadir `formats: ['image/avif', 'image/webp']`, `minimumCacheTTL: 604800` (7 días para logos corporativos), `imageSizes: [32, 40, 56, 96, 128, 256]` y `deviceSizes: [320, 640, 768, 1024, 1280, 1440]`.
  2. Verificar con `next build` y `curl -H "Accept: image/avif,image/webp,*/*" -I "http://127.0.0.1:3000/_next/image?url=%2Flogo.png&w=256&q=75"`.
- **KPI / Resultado esperado:** Imágenes hasta un ~30–45% más ligeras en AVIF/WebP y menor reprocesado de imagen en CPU `i3-7100`.

### [M04-044] Añadir icono vectorial `icon.svg` adaptativo a claro/oscuro y reducir peso de `favicon.ico` (25.9 KB)
- **Prioridad:** `P2` | **Impacto:** `Rendimiento` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [layout.tsx](file:///home/raul/proyecto_empleo/frontend/app/layout.tsx#L98-L107), [favicon.ico](file:///home/raul/proyecto_empleo/frontend/app/favicon.ico)
- **Situación actual (Evidencia verificada):** [layout.tsx](file:///home/raul/proyecto_empleo/frontend/app/layout.tsx#L98-L107) referencia `/favicon.ico` (que pesa **25.931 bytes** en `frontend/app/favicon.ico`) y PNGs de 192/512 px, pero carece de un favicon SVG moderno (`frontend/app/icon.svg` o `/icon.svg`) basado en el Stack Mark de 3 barras de `Header.tsx`. Un `.ico` de 26 KB contiene múltiples bitmaps innecesarios y no se adapta al modo oscuro de la pestaña del navegador.
- **Propuesta de implementación:**
  1. Crear `frontend/public/icon.svg` (<500 bytes) con el Stack Mark geométrico y `<style>@media (prefers-color-scheme: dark) { ... }</style>` (cambiando las barras oscuras `#0b0c0e` a `#e9edf3` y el acento `#1f2de6` a `#5ab9fc`).
  2. Registrar `{ url: "/icon.svg", type: "image/svg+xml" }` en `metadata.icons.icon` en `layout.tsx` y recomprimir `favicon.ico` a tamaños `16×16` y `32×32` (<4 KB).
  3. Verificar en pestañas de Chrome/Firefox en modo claro y oscuro.
- **KPI / Resultado esperado:** Reducción >85% del peso del favicon y nitidez vectorial perfecta en pantallas Retina/HiDPI.

### [M04-045] Evitar triple montaje en DOM de `<UserStreak />` dentro de `Header.tsx`
- **Prioridad:** `P2` | **Impacto:** `Rendimiento` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Refactor`
- **Archivos exactos:** [Header.tsx](file:///home/raul/proyecto_empleo/frontend/components/Header.tsx#L360), [Header.tsx](file:///home/raul/proyecto_empleo/frontend/components/Header.tsx#L497-L499), [Header.tsx](file:///home/raul/proyecto_empleo/frontend/components/Header.tsx#L679-L681)
- **Situación actual (Evidencia verificada):** Aunque `UX-006` deduplicó las peticiones HTTP en `UserStreak.tsx`, [Header.tsx](file:///home/raul/proyecto_empleo/frontend/components/Header.tsx#L360) sigue montando `<UserStreak lang={lang} />` en tres lugares distintos del árbol React: barra desktop (`hidden lg:flex`, línea 360), barra tablet (`hidden sm:block`, línea 498) y drawer móvil (línea 680). Cada instancia mantiene su propio estado, `useEffect`, listeners de `storage` y posible portal modal de hitos, multiplicando trabajo de hidratación y riesgo de modales duplicados al alcanzar un hito.
- **Propuesta de implementación:**
  1. Consolidar `<UserStreak />` en un único slot visible por breakpoint usando un hook `useMediaQuery` o elevar el estado/modal de racha a un provider único ligero mientras las insignias de trigger solo renderizan botones presentacionales.
  2. Asegurar en `Header.tsx#L11-L19` que el skeleton fallback de `UserStreak` coincide exactamente en dimensiones (`h-11 min-w-[76px]`) para CLS `0`.
  3. Verificar en React DevTools Profiler que solo se monta 1 controlador de racha por vista.
- **KPI / Resultado esperado:** Reducción de listeners globales y nodos React montados en `Header`, eliminando riesgo de modales de racha duplicados.

### [M04-046] Corregir semántica de encabezados y `aria-atomic` en `WelcomeToast.tsx` e `InAppNotification.tsx`
- **Prioridad:** `P2` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `UX Polish`
- **Archivos exactos:** [WelcomeToast.tsx](file:///home/raul/proyecto_empleo/frontend/components/WelcomeToast.tsx#L66-L85), [InAppNotification.tsx](file:///home/raul/proyecto_empleo/frontend/components/InAppNotification.tsx#L69-L74)
- **Situación actual (Evidencia verificada):** [WelcomeToast.tsx](file:///home/raul/proyecto_empleo/frontend/components/WelcomeToast.tsx#L82) utiliza `<h4>Bienvenido a Portal Trabajo IT</h4>` dentro de un `role="region"` flotante montado al final del `<body>` (fuera de `<main>`), saltándose `<h1>`–`<h3>` en el outline del documento. Por su parte, [InAppNotification.tsx](file:///home/raul/proyecto_empleo/frontend/components/InAppNotification.tsx#L69) declara `role="status"` sin `aria-atomic="true"`, lo que puede provocar lecturas parciales en VoiceOver/NVDA.
- **Propuesta de implementación:**
  1. Sustituir `<h4>` en `WelcomeToast.tsx#L82` por `<p className="text-[16px] font-medium text-[var(--text-primary)] mb-1">` y referenciarlo vía `aria-labelledby="welcome-toast-title"` en el contenedor `role="region"`.
  2. Añadir `aria-atomic="true"` y `aria-label="Notificación de nuevas vacantes"` en [InAppNotification.tsx](file:///home/raul/proyecto_empleo/frontend/components/InAppNotification.tsx#L69).
  3. Comprobar con HeadingsMap / Accessibility Tree que ninguna página presenta saltos de nivel `<h4>` provocados por toasts globales.
- **KPI / Resultado esperado:** Árbol de encabezados HTML5 limpio en el 100% de las páginas y anuncios de estado íntegros en lectores de pantalla.

### [M04-047] Unificar tokens de banda inversa (`--p-inv-emerald`, `--p-inv-border`) eliminando literales `#34d399` y `white/12`
- **Prioridad:** `P3` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Refactor`
- **Archivos exactos:** [globals.css](file:///home/raul/proyecto_empleo/frontend/app/globals.css#L53-L58), [Footer.tsx](file:///home/raul/proyecto_empleo/frontend/components/Footer.tsx#L149-L160), [InAppNotification.tsx](file:///home/raul/proyecto_empleo/frontend/components/InAppNotification.tsx#L67-L72)
- **Situación actual (Evidencia verificada):** Mientras [globals.css](file:///home/raul/proyecto_empleo/frontend/app/globals.css#L53-L58) centraliza `--p-inv-bg`, `--p-inv-ink`, `--p-inv-muted` y `--p-inv-accent`, [Footer.tsx](file:///home/raul/proyecto_empleo/frontend/components/Footer.tsx#L149-L160) y [InAppNotification.tsx](file:///home/raul/proyecto_empleo/frontend/components/InAppNotification.tsx#L67-L72) hardcodean `#34d399`, `border-white/12` y `border-white/15` directamente en JSX (y `InAppNotification` mezcla `border-l-[var(--status-emerald)]` —que es `#0f7d45` oscuro en modo claro— con texto `#34d399`).
- **Propuesta de implementación:**
  1. Añadir `--p-inv-emerald: #34d399;` y `--p-inv-border: rgba(238, 240, 243, 0.14);` en `:root` de `globals.css`.
  2. Reemplazar los valores hexadecimales/opacidades dispersos en `Footer.tsx` e `InAppNotification.tsx` (incluida la barra lateral `border-l-[var(--p-inv-emerald)]` en `InAppNotification.tsx#L67`).
  3. Verificar contraste visual del indicador verde en modo claro y oscuro.
- **KPI / Resultado esperado:** 100% de los colores de bandas invertidas gobernados desde `globals.css` sin literales mágicos.

### [M04-048] Alinear `DESIGN.md` y `.impeccable/design.json` con clases reales y ampliar Surface Briefs faltantes
- **Prioridad:** `P3` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Refactor`
- **Archivos exactos:** [DESIGN.md](file:///home/raul/proyecto_empleo/frontend/DESIGN.md#L180-L210), [design.json](file:///home/raul/proyecto_empleo/frontend/.impeccable/design.json#L78-L119), [home.md](file:///home/raul/proyecto_empleo/frontend/.impeccable/surfaces/home.md#L1-L13)
- **Situación actual (Evidencia verificada):** [design.json](file:///home/raul/proyecto_empleo/frontend/.impeccable/design.json#L84-L118) documenta snippets con clases `.ds-btn-primary`, `.ds-ledger-card`, `.ds-salary-bar` y `.ds-input`, mientras que la hoja real [globals.css](file:///home/raul/proyecto_empleo/frontend/app/globals.css#L285-L355) implementa `.btn-primary`, `.btn-secondary`, `.ledger-card` y `.ui-card`. Asimismo, `frontend/.impeccable/surfaces/` solo cubre 4 superficies (`home`, `job-detail`, `editorial-read`, `pseo-salaries`), sin briefs para `/publicar-oferta` (conversión B2B) ni `/mi-perfil` (área autenticada).
- **Propuesta de implementación:**
  1. Sincronizar los ejemplos HTML/CSS de `.impeccable/design.json` con las clases reales de `globals.css` (o proveer alias `.ds-*` documentados) y registrar explícitamente el componente `ThemeSwitcher` y `AccessibleModal`.
  2. Crear `frontend/.impeccable/surfaces/publish-b2b.md` y `candidate-profile.md` manteniendo la disciplina *Operate / Persuade* y la regla de no más de 2 cajas anidadas.
  3. Validar sintaxis JSON de `.impeccable/design.json` con `node -e "JSON.parse(require('fs').readFileSync('frontend/.impeccable/design.json'))"`.
- **KPI / Resultado esperado:** Documentación de diseño 100% sincronizada con producción para futuros desarrollos y auditorías automáticas.

### [M04-049] Auditar dependencia `@next/third-parties` sin uso y propagar correctamente `ca`/`eu` entre `layout.tsx` y `Header.tsx`
- **Prioridad:** `P3` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Refactor`
- **Archivos exactos:** [layout.tsx](file:///home/raul/proyecto_empleo/frontend/app/layout.tsx#L133-L141), [layout.tsx](file:///home/raul/proyecto_empleo/frontend/app/layout.tsx#L337), [Header.tsx](file:///home/raul/proyecto_empleo/frontend/components/Header.tsx#L21-L32)
- **Situación actual (Evidencia verificada):** [layout.tsx](file:///home/raul/proyecto_empleo/frontend/app/layout.tsx#L134-L141) calcula `systemLang` soportando `"es" | "en" | "ca" | "eu"` para `<html lang={systemLang}>`, pero acto seguido en [línea 337](file:///home/raul/proyecto_empleo/frontend/app/layout.tsx#L337) degrada el parámetro a `defaultLang={systemLang === "en" ? "en" : "es"}` al pasarlo a `<Header />`. Paralelamente, `frontend/package.json#L19` declara `"@next/third-parties": "^15.1.3"` cuando `layout.tsx` carga GA4 manualmente y ninguna búsqueda en el proyecto importa `@next/third-parties`.
- **Propuesta de implementación:**
  1. Confirmar con `grep -rn "@next/third-parties" frontend/` la ausencia de imports y desinstalar la dependencia innecesaria del `package.json` (aligerando `node_modules` e instalación CI/CD).
  2. Documentar o tipar explícitamente `SupportedLocale` compartido (`es` / `en` para UI de `Header`, y `es` / `en` / `ca` / `eu` para `<html lang>`) evitando inconsistencias entre idioma del documento e idioma de navegación.
  3. Ejecutar `npm run build` para validar tipos y build limpio.
- **KPI / Resultado esperado:** `package.json` sin dependencias muertas y coherencia lingüística entre `<html lang>` y navegación.

### [M04-050] Añadir chequeo automatizado de guardrails `DESIGN.md` ("No-Violet", suelo `13px`, sin emojis, contraste de tokens)
- **Prioridad:** `P3` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Hardening`
- **Archivos exactos:** [DESIGN.md](file:///home/raul/proyecto_empleo/frontend/DESIGN.md#L126-L150), [globals.css](file:///home/raul/proyecto_empleo/frontend/app/globals.css#L39-L175)
- **Situación actual (Evidencia verificada):** Reglas declaradas como *"build-blocking"* en [DESIGN.md](file:///home/raul/proyecto_empleo/frontend/DESIGN.md#L128-L149) —como prohibir `indigo`/`violet`/`purple`, prohibir texto `<13px` (`text-xs`), prohibir `font-bold`/`font-semibold` en headings y prohibir emojis en botones— carecen de validación automática en `package.json` o `eslint`, lo que permitió que persistieran `indigo` en `tailwind.config.ts`, `font-semibold` en `offline/page.tsx` y emojis en `Header.tsx`.
- **Propuesta de implementación:**
  1. Añadir un script Node ligero `frontend/tests/designSystemGuard.test.mjs` (ejecutable con `node --test`) que escanee `frontend/app/` y `frontend/components/` verificando:
     - Cero clases `indigo-`, `violet-`, `purple-` (*"No-Violet Rule"*).
     - Cero `text-xs` o `text-[1[0-2]px]` (suelo `13px`).
     - Cero combinaciones `bg-[var(--accent-primary)]` junto a `text-white` (previene regresión `M04-001`).
  2. Integrar el script en los checks de CI locales junto a `npm run lint` y los tests de seguridad existentes.
  3. Ejecutar `node --test` comprobando 0 falsos positivos una vez corregidos los hallazgos previos.
- **KPI / Resultado esperado:** Detección automática en <1 segundo de regresiones visuales, cromáticas o de contraste antes de llegar a producción.
