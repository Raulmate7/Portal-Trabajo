# Módulo 01 — Autenticación, Sesiones y Flujos del Candidato (Fricción Cero)

> **Volver al índice:** [00_INDICE_MAESTRO_AUDITORIA.md](file:///home/raul/proyecto_empleo/docs/auditoria_funcional/00_INDICE_MAESTRO_AUDITORIA.md)  
> **Modo:** Solo lectura (`AUDIT ONLY`) sobre `HEAD` (`c1c80d7`) y verificación en vivo sobre `https://portalempleoit.com`.  
> **Alcance del módulo:** Favoritos (`SaveJobButton`, `/ofertas-guardadas`), comparador (`/comparar-ofertas`), login/registro/recuperación (`?next=`), verificación de email, enlace mágico, racha (`UserStreak`), reacciones, perfil y referidos.

## Resumen Cuantitativo

| Total Hallazgos | P0 - Crítico | P1 - Alto | P2 - Medio | P3 - Mejora/Bajo |
| :---: | :---: | :---: | :---: | :---: |
| **41** | **5** | **29** | **7** | **0** |

---

## Hallazgos Verificados

### `CAND-001` — [Severidad: P0] SaveJobButton bloquea el guardado anónimo en lugar de persistir en localStorage y sincronizar tras login
- **Categoría:** Funcional
- **Esfuerzo:** M
- **Ubicación:** [SaveJobButton.tsx](file:///home/raul/proyecto_empleo/frontend/components/SaveJobButton.tsx#L117-L133)
- **Diagnóstico verificado:** Cuando el usuario no tiene sesión iniciada, `toggleSave` ejecuta `showTimedAuthBanner()` y retorna inmediatamente sin guardar la oferta en `localStorage` (`saved_jobs`) ni registrar una `pendingAction`. Tras iniciar sesión o registrarse, el usuario regresa sin que la oferta haya quedado guardada, incumpliendo el estándar de fricción cero.
- **Solución recomendada:** Permitir guardar y quitar ofertas en `localStorage` (`saved_jobs`) sin sesión (actualizando `isSaved` y disparando `saved_jobs_changed`), guardar `pendingAction` (`{ type: 'save_job', jobId }`) cuando el usuario pulse el CTA opcional de sincronización en la nube, y ejecutar un sincronizador global tras `auth_state_changed` / `/login` / `/registro` que haga `POST /api/auth/saved-jobs` automáticamente.

### `CAND-002` — [Severidad: P0] Desincronización localStorage vs BD entre SaveJobButton, mi-perfil y offline, y evento erróneo en borrado
- **Categoría:** Funcional
- **Esfuerzo:** M
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/mi-perfil/page.tsx#L124-L214)
- **Diagnóstico verificado:** Existe una desincronización de claves entre `SaveJobButton.tsx` (solo BD en memoria), `mi-perfil/page.tsx` (lee `localStorage.getItem('saved_jobs')` y al eliminar emite `compared_jobs_updated` en lugar de `saved_jobs_changed` en la línea 408) y `offline/page.tsx` (lee `portal_saved_jobs_cache`). Además, `mi-perfil` nunca limpia ni reconcilia `saved_jobs` tras subirla a la nube, y `SaveJobButton`/`ofertas-guardadas` nunca sincronizan `saved_jobs` al iniciar sesión si el usuario no pasa por `/mi-perfil`.
- **Solución recomendada:** Unificar en una librería cliente (`lib/savedJobsStorage.ts`) la lectura/escritura en `saved_jobs` (y su espejo resumido `portal_saved_jobs_cache` para `/offline`), emitir siempre `saved_jobs_changed` al mutar (corrigiendo la línea 408 de `mi-perfil/page.tsx`), y ejecutar la fusión `localStorage -> POST /api/auth/saved-jobs` automáticamente en `login`, `registro` y `SaveJobButton` tras autenticar.

### `CAND-003` — [Severidad: P0] Bucle infinito /mi-perfil ↔ /login con sesiones revocadas en BD y pérdida de ?next= en middleware
- **Categoría:** Bug Lógico
- **Esfuerzo:** M
- **Ubicación:** [middleware.ts](file:///home/raul/proyecto_empleo/frontend/middleware.ts#L324-L330)
- **Diagnóstico verificado:** En `middleware.ts`, las rutas `/login` y `/registro` redirigen a `/mi-perfil` si `verifyUserSessionEdge(userCookie)` valida la firma HMAC y la fecha de expiración. Sin embargo, Edge Middleware no consulta `user_sessions.revoked` ni `users.session_version` en MySQL; si la sesión fue revocada (p. ej. tras restablecer contraseña en otro dispositivo), `/mi-perfil` ve `authenticated: false` vía `/api/auth/me` y enlaza a `/login`, creando un bucle infinito que impide volver a iniciar sesión durante 30 días. Además, la redirección descarta `?next=`.
- **Solución recomendada:** Eliminar el bloqueo/redirección ciega en Edge Middleware o validar mediante `?reauth=1` / limpieza de cookie inválida en `/api/auth/me` (cuando `getCurrentUser()` detecte cookie presente pero revocada en BD, devolver `Set-Cookie` con `maxAge=0`), y preservar `?next=` en caso de redirección legítima.

### `CAND-004` — [Severidad: P0] /api/auth/register pierde preferencias de alerta, desactiva suscriptores previos y filtra existencia de cuenta
- **Categoría:** Bug Lógico
- **Esfuerzo:** L
- **Ubicación:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/auth/register/route.ts#L84-L209)
- **Diagnóstico verificado:** `POST /api/auth/register` presenta tres fallos críticos en cadena: (1) para correos nuevos con `wantsEmails: true`, llama a `syncEmailNotificationPreference` con `enabled: false`, lo que descarta `techKeywords`, `locationPref` y `frequency` en `emailSync.ts:176` (y al verificar email luego en `verify-email/route.ts:124` se crean alertas por defecto `'todas'`/`'weekly'`), además de desactivar la suscripción previa si el correo ya estaba suscrito al boletín; (2) responde `user.emailNotificationsEnabled: true` cuando la suscripción está realmente inactiva hasta verificar email; (3) filtra existencia de cuenta porque un correo existente devuelve `HTTP 200` sin `Set-Cookie` mientras uno nuevo devuelve `HTTP 201` con cookie de sesión.
- **Solución recomendada:** Persistir `techKeywords`, `locationPref` y `frequency` como preferencias pendientes (`status = 'pending_verification'`) sin desactivar suscriptores activos ni devolver `emailNotificationsEnabled: true` hasta confirmar email, unificar código HTTP y cuerpo de respuesta en `register` (no emitir sesión automática antes de verificar email o exigir verificación previa), y propagar los errores de inserción de token de verificación en vez de silenciarlos con `.catch(() => {})`.

### `CAND-005` — [Severidad: P0] PATCH /api/auth/me devuelve emailNotificationsEnabled: true a usuarios sin verificar aunque emailSync lo revierte a FALSE
- **Categoría:** Bug Lógico
- **Esfuerzo:** S
- **Ubicación:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/auth/me/route.ts#L193-L236)
- **Diagnóstico verificado:** Cuando un usuario registrado con `emailVerified === false` activa las alertas por correo en `/mi-perfil` (`PATCH /api/auth/me`), `me/route.ts` actualiza `users.email_notifications_enabled = TRUE` (línea 199), llama a `syncEmailNotificationPreference` que detecta `!params.emailVerified` y lo revierte a `FALSE` en MySQL (`emailSync.ts:58-63`), pero `me/route.ts` (línea 234) sigue devolviendo `{ success: true, emailNotificationsEnabled: true }`. El candidato cree haber activado las alertas cuando siguen desactivadas en BD.
- **Solución recomendada:** Bloquear en `PATCH /api/auth/me` la activación de `emailNotificationsEnabled = true` cuando `!user.emailVerified` devolviendo `HTTP 403/409` con mensaje accionable (y enlace/botón de reenvío de verificación) en lugar de responder `success: true` tras revertir el valor en BD.

### `CAND-006` — [Severidad: P1] GET /api/auth/saved-jobs devuelve HTTP 401 en cada carga anónima por consulta incondicional
- **Categoría:** Bug Lógico
- **Esfuerzo:** S
- **Ubicación:** [SaveJobButton.tsx](file:///home/raul/proyecto_empleo/frontend/components/SaveJobButton.tsx#L34-L60)
- **Diagnóstico verificado:** `fetchAuthSavedState()` realiza `fetch('/api/auth/saved-jobs', { cache: 'no-store' })` incondicionalmente en el montaje de cualquier página con tarjetas de empleo, incluso para visitantes anónimos, provocando una respuesta `HTTP 401` y error en consola en cada carga de página (además de duplicar la petición de sesión que ya hace `Header.tsx` contra `GET /api/auth/me`).
- **Solución recomendada:** Consultar primero el estado de sesión mediante un helper compartido de `GET /api/auth/me` (que devuelve `200 { authenticated: false }` sin error de red) o incluir `savedJobIds: string[]` directamente en la respuesta de `GET /api/auth/me` cuando `authenticated === true`, llamando a `/api/auth/saved-jobs` únicamente si hay sesión activa.

### `CAND-007` — [Severidad: P1] Toast de SaveJobButton autocierra en 5s, colisiona en móvil y tiene botones menores de 44px
- **Categoría:** Accesibilidad/Móvil
- **Esfuerzo:** S
- **Ubicación:** [SaveJobButton.tsx](file:///home/raul/proyecto_empleo/frontend/components/SaveJobButton.tsx#L110-L228)
- **Diagnóstico verificado:** El aviso `showAuthBanner` de `SaveJobButton.tsx` se autocierra en 5 segundos (`setTimeout(..., 5000)`), se posiciona en `fixed bottom-4 right-4 left-4 z-[90]` colisionando con `CookieBanner` y `WelcomeToast`, y sus controles internos miden <44px (`px-3 py-1.5 text-[13px]` ≈ 33.1px en "Iniciar sesión" y `p-1` en el botón cerrar `✕`).
- **Solución recomendada:** Sustituir el banner de bloqueo por un toast no intrusivo que respete `--bottom-sticky-offset` y el estado `cookieBannerOpen`, eleve sus controles a `min-h-[44px] min-w-[44px]`, y ofrezca guardado local inmediato con enlace opcional para sincronizar en la nube sin autocierre agresivo de 5s.

### `CAND-008` — [Severidad: P1] /ofertas-guardadas bloquea usuarios sin sesión, pierde ?next= en /login y no valida res.ok
- **Categoría:** Funcional
- **Esfuerzo:** M
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/ofertas-guardadas/page.tsx#L24-L102)
- **Diagnóstico verificado:** `/ofertas-guardadas` bloquea al usuario no autenticado con una tarjeta de login (`!isAuthenticated`) en lugar de mostrar sus ofertas guardadas localmente, su botón `<Link href="/login">` omite `?next=/ofertas-guardadas`, `loadSavedJobs` no comprueba `res.ok` ante errores 5xx, y `handleRemove` no valida `res.ok` al ejecutar `DELETE /api/auth/saved-jobs`.
- **Solución recomendada:** Permitir en `/ofertas-guardadas` leer y gestionar `localStorage.saved_jobs` sin sesión (mostrando un banner opcional para sincronizar en la nube vía `/login?next=/ofertas-guardadas`), verificar `res.ok` en `GET` y `DELETE` mostrando error con opción de reintento si falla la red/API, y revertir el estado optimista si `DELETE` devuelve error.

### `CAND-009` — [Severidad: P1] Pérdida del parámetro ?next= en la navegación entre /login, /registro y /recuperar-password
- **Categoría:** UX/Conversión
- **Esfuerzo:** S
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/login/page.tsx#L132-L197)
- **Diagnóstico verificado:** En `login/page.tsx` se calcula `safeNext` desde `?next=`, pero los enlaces `<Link href="/recuperar-password...">` y `<Link href="/registro...">` omiten `nextParam`, perdiendo la ruta de retorno cuando el candidato cambia de flujo; a la inversa, `registro/page.tsx` (líneas 111 y 387) ignora `?next=` por completo en el enlace a `/login` y tras registrarse.
- **Solución recomendada:** Propager `next` (validado contra rutas relativas seguras `startsWith('/') && !startsWith('//')`) mediante un helper compartido en todos los enlaces cruzados entre `/login`, `/registro` y `/recuperar-password`, y respetar `safeNext` tras completar registro o verificación.

### `CAND-010` — [Severidad: P1] Divergencia de secretos HMAC en producción entre middleware.ts y lib/userAuth.ts
- **Categoría:** Bug Lógico
- **Esfuerzo:** XS
- **Ubicación:** [middleware.ts](file:///home/raul/proyecto_empleo/frontend/middleware.ts#L132-L140)
- **Diagnóstico verificado:** `verifyUserSessionEdge` en `middleware.ts` resuelve el secreto HMAC con `USER_SESSION_SECRET || APP_SECRET || UNSUBSCRIBE_SECRET || CRON_SECRET` incluso en producción, mientras que `getUserSessionSecret()` en `frontend/lib/userAuth.ts` (líneas 105-116) prohíbe fallbacks en producción y exige `USER_SESSION_SECRET`. Si falta `USER_SESSION_SECRET`, `/api/auth/login` falla con 500 mientras `middleware.ts` aceptaría cookies firmadas con secretos cruzados.
- **Solución recomendada:** Alinear `verifyUserSessionEdge` con `userAuth.ts` eliminando los fallbacks a `APP_SECRET`, `UNSUBSCRIBE_SECRET` y `CRON_SECRET` en producción (exigiendo `USER_SESSION_SECRET` >= 32 caracteres en ambos sitios).

### `CAND-011` — [Severidad: P1] Múltiples instancias de UserStreak disparan POST /api/streak duplicados provocando HTTP 429
- **Categoría:** Bug Lógico
- **Esfuerzo:** M
- **Ubicación:** [UserStreak.tsx](file:///home/raul/proyecto_empleo/frontend/components/UserStreak.tsx#L47-L79)
- **Diagnóstico verificado:** `Header.tsx` monta simultáneamente tres instancias de `<UserStreak />` (desktop en línea 332, tablet/móvil en línea 467 y cajón móvil en línea 649; las ocultas por CSS `hidden` siguen montando en React). Cada instancia dispara `POST /api/streak` en `useEffect` sin deduplicación en módulo ni caché por día, causando peticiones duplicadas por página que agotan `actionsRateLimiter` (10 req/min) y devuelven `HTTP 429` además de poder abrir varios modales de hito superpuestos.
- **Solución recomendada:** Consolidar una única petición compartida en memoria/módulo (`streakPromise` + caché por `todayStr` en `sessionStorage`) para `POST /api/streak`, y renderizar `UserStreak` mediante un único punto o proveedor de estado compartido en `Header.tsx`.

### `CAND-012` — [Severidad: P1] UserStreak oculta fallos 403/4xx de /api/subscribe y marca el recordatorio como activado en catch
- **Categoría:** Bug Lógico
- **Esfuerzo:** S
- **Ubicación:** [UserStreak.tsx](file:///home/raul/proyecto_empleo/frontend/components/UserStreak.tsx#L81-L109)
- **Diagnóstico verificado:** En `handleSaveEmail` de `UserStreak.tsx`, se guarda `emailCaptured` en `localStorage` antes de la llamada red, se envía `POST /api/subscribe` sin `turnstileToken` (por lo que en producción el servidor devuelve `403` fail-closed), no se comprueba `res.ok` ni `data.success`, y el bloque `catch` ejecuta igualmente `setEmailSaved(true)` mostrando al usuario "Recordatorio activado correctamente" pese a haber fallado.
- **Solución recomendada:** Integrar `TurnstileWidget` en el modal de `UserStreak`, comprobar `res.ok && data?.success` antes de actualizar `localStorage` y `setEmailSaved(true)`, y mostrar el mensaje de error real devuelto por `/api/subscribe` en el bloque `catch` o ante respuestas `4xx`/`5xx`.

### `CAND-013` — [Severidad: P1] CSS unlayered en .btn-primary anula 'hidden' en Header móvil 390px y recorta el botón hamburguesa
- **Categoría:** Bug Lógico
- **Esfuerzo:** XS
- **Ubicación:** [Header.tsx](file:///home/raul/proyecto_empleo/frontend/components/Header.tsx#L470-L476)
- **Diagnóstico verificado:** En `Header.tsx`, el enlace "Publicar oferta" combina la utilidad de Tailwind v4 `hidden sm:inline-flex` con `.btn-primary`. En `frontend/app/globals.css` (líneas 282-296), `.btn-primary` define `display: inline-flex` fuera de `@layer`, por lo que en Tailwind v4 anula a `.hidden` (`display: none`). En móvil 390px, el botón permanece visible junto al logo y empuja el botón hamburguesa fuera del viewport derecho.
- **Solución recomendada:** Envolver `.btn-primary` y `.btn-secondary` en `@layer components { ... }` dentro de `frontend/app/globals.css` para que utilidades responsivas como `hidden` y `sm:inline-flex` prevalezcan correctamente en móvil.

### `CAND-014` — [Severidad: P1] Header oculta /ofertas-guardadas sin sesión, lo omite en menú móvil y pierde ?next= en Acceder
- **Categoría:** UX/Conversión
- **Esfuerzo:** S
- **Ubicación:** [Header.tsx](file:///home/raul/proyecto_empleo/frontend/components/Header.tsx#L322-L432)
- **Diagnóstico verificado:** `Header.tsx` oculta el acceso a `/ofertas-guardadas` cuando `!authUser` (líneas 322 y 454), omite por completo el enlace a `/ofertas-guardadas` dentro del menú hamburguesa móvil incluso con sesión (líneas 652-668), y enlaza a `/login${queryParam}` (líneas 427 y 671) sin `?next=` con la ruta actual, rompiendo la continuidad al volver tras iniciar sesión.
- **Solución recomendada:** Mostrar el acceso a `/ofertas-guardadas` también en el menú móvil y para usuarios con ofertas guardadas localmente (badge con contador), y construir el enlace a `/login` incluyendo `?next=${encodeURIComponent(pathname + search)}` cuando no esté ya en rutas de auth.

### `CAND-015` — [Severidad: P1] /mi-perfil no escucha auth_state_changed y retiene datos privados en pantalla tras logout desde Header
- **Categoría:** Bug Lógico
- **Esfuerzo:** XS
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/mi-perfil/page.tsx#L123-L149)
- **Diagnóstico verificado:** `mi-perfil/page.tsx` no registra ningún listener para el evento `auth_state_changed`. Si un candidato cierra sesión desde el menú de `Header.tsx` (que dispara `auth_state_changed` y llama a `router.refresh()`), la página cliente `/mi-perfil` mantiene en memoria y en pantalla el email, nombre y preferencias del usuario cerrado hasta recargar manualmente.
- **Solución recomendada:** Suscribirse a `window.addEventListener('auth_state_changed', ...)` en `mi-perfil/page.tsx` para limpiar `authenticated`, `subData`, `fullName` y `savedJobs` cuando `Header` cierre la sesión, y limpiar el caché de `saved_jobs` al hacer logout explícito.

### `CAND-016` — [Severidad: P1] CompareFloatingPill permanece visible en /comparar-ofertas y colisiona con CookieBanner/WelcomeToast
- **Categoría:** UX/Conversión
- **Esfuerzo:** S
- **Ubicación:** [CompareFloatingPill.tsx](file:///home/raul/proyecto_empleo/frontend/components/CompareFloatingPill.tsx#L29-L46)
- **Diagnóstico verificado:** `CompareFloatingPill.tsx` se renderiza también dentro de `/comparar-ofertas` tapando la interfaz de comparación, y calcula su posición usando `--bottom-sticky-offset` que solo actualiza `StickyMobileAd` (permanece en `0px` mientras `CookieBanner` está abierto), causando colisión directa con `CookieBanner` y quedando oculta bajo `WelcomeToast` (`z-[85]` > `z-[80]`).
- **Solución recomendada:** Ocultar `CompareFloatingPill` cuando `usePathname()?.startsWith('/comparar-ofertas')` o `cookieBannerOpen === '1'`, y coordinar las capas flotantes con un offset unificado sobre `CookieBanner` y `WelcomeToast`.

### `CAND-017` — [Severidad: P1] /comparar-ofertas sin ?ids= muestra comparador vacío aunque localStorage.compared_jobs tenga ofertas
- **Categoría:** Funcional
- **Esfuerzo:** M
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/comparar-ofertas/page.tsx#L37-L99)
- **Diagnóstico verificado:** Cuando un candidato navega a `/comparar-ofertas` sin `?ids=`, `CompararOfertasPage` renderiza "Tu comparador está vacío" en el servidor aunque `localStorage.compared_jobs` contenga hasta 3 ofertas seleccionadas, porque `CompareClientHelper` no se monta cuando `jobs.length === 0`. Además, la página declara `export const revalidate = 3600` pese a depender de `searchParams` dinámicos.
- **Solución recomendada:** Eliminar `revalidate = 3600` (o delegar la carga inicial en cliente cuando falte `?ids=`), montar un componente cliente que lea `localStorage.compared_jobs` cuando `idsParam` esté vacío y redirija a `/comparar-ofertas?ids=...` o cargue las ofertas vía `/api/jobs`, y consultar `title_es`, `salary_min`, `salary_max`, `salary_currency` y `is_active` en la query SQL.

### `CAND-018` — [Severidad: P1] CompareClientHelper borra toda la comparación al quitar 1 ítem de URL compartida y provoca hidratación #418
- **Categoría:** Bug Lógico
- **Esfuerzo:** M
- **Ubicación:** [CompareClientHelper.tsx](file:///home/raul/proyecto_empleo/frontend/app/comparar-ofertas/CompareClientHelper.tsx#L31-L99)
- **Diagnóstico verificado:** En `CompareClientHelper.tsx`, `handleRemove` lee `localStorage.compared_jobs` (sin `try/catch`); si el usuario abrió un enlace compartido `/comparar-ofertas?ids=1,2,3` con `localStorage` vacío, pulsar `✕` en una oferta filtra `[]` y redirige a `/comparar-ofertas` vaciando toda la comparación. Además, `getDaysAgo` usa `new Date().getTime()` durante SSR/hidratación provocando React error #418 si difiere del HTML cacheado, y la tabla muestra títulos en inglés y salarios USD sin `title_es` ni `formatSalaryEur`.
- **Solución recomendada:** Filtrar `localJobs` en lugar de depender solo de `localStorage` al quitar un ítem (sincronizando el resultado en `compared_jobs` con `try/catch`), mover el cálculo relativo de fechas `getDaysAgo` a un efecto solo cliente o formato ISO estable para evitar React #418, y renderizar `title_es` y `formatSalaryEur`.

### `CAND-019` — [Severidad: P1] ReactionButton impide cambiar/retirar voto y no sincroniza ni deduplica por usuario en BD
- **Categoría:** Funcional
- **Esfuerzo:** M
- **Ubicación:** [ReactionButton.tsx](file:///home/raul/proyecto_empleo/frontend/components/ReactionButton.tsx#L18-L45)
- **Diagnóstico verificado:** `ReactionButton.tsx` solo guarda el voto en `localStorage` (`react:${jobId}`) e inhabilita ambos botones permanentemente (`disabled={!!userReaction}`), impidiendo deshacer o cambiar de voto. En servidor, `reactToJob` (`frontend/app/actions.ts:696-730`) inserta filas sin registrar `user_id` ni `client_ip_hash` (pese a existir `client_ip_hash` en `job_reactions`) y sin verificar que `jobId` exista en `jobs`, permitiendo votos duplicados ilimitados.
- **Solución recomendada:** Asociar `user_id` (en usuarios con sesión) o huella IP/dispositivo en `job_reactions` con restricción única aditiva en `backend/consolidate_production_schema.py`, validar existencia de `job_id` en `jobs`, permitir alternar/retirar reacción sin fricción en `ReactionButton` y sincronizar reacciones locales al autenticar.

### `CAND-020` — [Severidad: P1] registro/page.tsx ignora ?next=, omite aviso de verificación en cuentas nuevas y envía stacks incompatibles con mi-perfil
- **Categoría:** Funcional
- **Esfuerzo:** M
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/registro/page.tsx#L83-L112)
- **Diagnóstico verificado:** `registro/page.tsx` redirige tras el alta siempre a `/mi-perfil${queryParam}` (línea 111) ignorando `?next=`; no avisa al usuario recién creado de que se ha enviado un correo de verificación (solo muestra `infoMsg` cuando el backend responde `verificationRequired`, es decir, para correos ya existentes); y envía etiquetas de tecnología como `'Node.js'` o `'Cloud / DevOps'` mientras `mi-perfil/page.tsx` busca slugs (`'node'`, `'aws'`).
- **Solución recomendada:** Unificar los valores de `TECH_OPTIONS` con los slugs de `mi-perfil/page.tsx` (`node`, `aws`, `php`, `csharp`, etc.), propagar `?next=` en `router.push` y en el enlace a `/login`, e informar claramente al nuevo usuario sobre la verificación de correo pendiente.

### `CAND-021` — [Severidad: P1] Falta flujo de reenvío de verificación de correo, error HTML en verify-email y banner ?verified=true en /mi-perfil
- **Categoría:** Funcional
- **Esfuerzo:** M
- **Ubicación:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/auth/verify-email/route.ts#L23-L141)
- **Diagnóstico verificado:** El endpoint `GET /api/auth/verify-email` indica en caso de token inválido "Solicita un nuevo enlace desde tu perfil" (línea 27), pero no existe ninguna ruta API ni botón en `/mi-perfil` para reenviar el correo de verificación. Además, si `POST /api/auth/verify-email` falla por token caducado al enviarse desde el formulario HTML, devuelve JSON crudo (`400`) en lugar de una página HTML o redirección con mensaje de error, y `/mi-perfil` tampoco lee `?verified=true` tras la redirección exitosa (línea 141).
- **Solución recomendada:** Crear `POST /api/auth/resend-verification` con rate-limit (y botón/banner en `/mi-perfil` cuando `!user.emailVerified`), renderizar respuesta HTML amigable (o redirect a `/mi-perfil?verified=error`) ante fallos en el envío de formulario de `verify-email`, y mostrar confirmación visual en `/mi-perfil` cuando `?verified=true`.

### `CAND-022` — [Severidad: P1] Rutas /preferencias, /guardados, /restablecer-password, /verificar-email y /baja devuelven 404 genérico de oferta caducada
- **Categoría:** Funcional
- **Esfuerzo:** S
- **Ubicación:** [not-found.tsx](file:///home/raul/proyecto_empleo/frontend/app/not-found.tsx#L27-L33)
- **Diagnóstico verificado:** Rutas estándar esperadas por usuarios y correos (`/preferencias`, `/guardados`, `/restablecer-password`, `/verificar-email` y `/baja`) no existen en `frontend/app` y devuelven `not-found.tsx` con el mensaje erróneo "Parece que la oferta de empleo ha caducado". Asimismo, `/perfil/page.tsx` redirige a `/mi-perfil` sin conservar query params (`?email=`, `?token=`, `?lang=`).
- **Solución recomendada:** Añadir páginas/redirecciones canónicas en `/preferencias` (hacia `/mi-perfil` preservando query params o vista sin token con acceso rápido), `/guardados` (-> `/ofertas-guardadas`), `/restablecer-password` (-> `/recuperar-password`), `/verificar-email` (-> `/api/auth/verify-email` o UI dedicada) y `/baja` (-> `/darse-de-baja`), además de preservar `searchParams` en `frontend/app/perfil/page.tsx`.

### `CAND-023` — [Severidad: P1] Enlace mágico en /mi-perfil pierde sesión al recargar tras replaceState y falla ante doble ejecución StrictMode
- **Categoría:** Bug Lógico
- **Esfuerzo:** M
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/mi-perfil/page.tsx#L136-L258)
- **Diagnóstico verificado:** En `mi-perfil/page.tsx`, cuando el usuario llega mediante enlace mágico (`?email=...&token=...`), `useEffect` llama a `loadMagicProfile` (que revoca inmediatamente el token del email en `actions.ts:1240`) y borra los parámetros de la URL con `window.history.replaceState`. Como el nuevo `sessionToken` solo se guarda en `useState` (memoria React), cualquier recarga (F5) expulsa al usuario; además, la doble ejecución de `useEffect` en React StrictMode revoca el token en el primer montaje y falla el segundo con "Enlace no válido". Tampoco guarda `candidate_session_token` en `sessionStorage` para `/referidos`.
- **Solución recomendada:** Canjear el token de un solo uso del enlace mágico en un Route Handler (`POST /api/auth/magic-session`) que establezca una cookie `HttpOnly` de sesión limitada (evitando exponer tokens en React state / URL y resistiendo recargas F5 y StrictMode mediante `useRef` de deduplicación).

### `CAND-024` — [Severidad: P1] /mi-perfil impide guardar el nombre sin activar emails, usa alert/confirm bloqueantes y tiene botones <44px
- **Categoría:** UX/Conversión
- **Esfuerzo:** S
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/mi-perfil/page.tsx#L577-L630)
- **Diagnóstico verificado:** En `/mi-perfil`, el campo editable "Nombre completo" (línea 582) está dentro del bloque "Preferencias de Correos Electrónicos", mientras que el único botón "Guardar preferencias" (línea 700) está dentro del bloque condicional `{(emailNotificationsEnabled || authMode === 'magic')}`; si el usuario tiene los correos desactivados, no tiene ningún botón para guardar cambios en su nombre. Además, la interfaz usa `window.alert()`/`window.confirm()` (líneas 322-398) y botones de <44px (`w-7 h-7` en quitar oferta, `py-1.5` en Ver, `py-2` en cambiar contraseña/borrar cuenta).
- **Solución recomendada:** Añadir un botón "Guardar perfil" independiente para el nombre completo, reemplazar `alert()`/`confirm()` por feedback inline accesible (`role="alert"` / modal de confirmación) y garantizar `min-h-[44px] min-w-[44px]` en todos los botones de acción de `/mi-perfil`.

### `CAND-025` — [Severidad: P1] recuperar-password pierde el token al recargar tras replaceState y carece de toggle/validación de contraseña
- **Categoría:** Bug Lógico
- **Esfuerzo:** S
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/recuperar-password/page.tsx#L24-L147)
- **Diagnóstico verificado:** En `recuperar-password/page.tsx`, `useEffect` elimina `?token=` de la barra de direcciones vía `window.history.replaceState` nada más montar; si el usuario recarga la página antes de enviar la nueva contraseña, pierde el formulario y vuelve a la vista de solicitud. Además, los campos de nueva contraseña carecen del botón "Mostrar/Ocultar", de `maxLength={128}` y de validación en cliente de la regla letra+número exigida por `/api/auth/reset-password`.
- **Solución recomendada:** Conservar el token temporalmente en `sessionStorage` durante la sesión de la pestaña si se limpia de la URL (o canjearlo en servidor por cookie de un solo uso), añadir toggle Mostrar/Ocultar, `maxLength={128}` y validación previa de formato equivalente a `resetSchema`.

### `CAND-026` — [Severidad: P1] forgot-password mantiene múltiples tokens activos simultáneos e ignora fallos de envío de Resend
- **Categoría:** Seguridad/RGPD
- **Esfuerzo:** S
- **Ubicación:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/auth/forgot-password/route.ts#L78-L120)
- **Diagnóstico verificado:** `POST /api/auth/forgot-password` inserta un nuevo `token_hash` en `user_password_resets` sin invalidar tokens previos aún activos para el mismo `user_id`, e ignora el objeto `{ sent: false }` devuelto por `sendTransactionalEmail`, respondiendo siempre `{ success: true, message: '...te hemos enviado un enlace...' }` incluso si el envío por Resend falla o falta `RESEND_API_KEY`.
- **Solución recomendada:** Marcar como invalidados (`used_at = NOW()`) los tokens previos no usados de ese `user_id` al emitir uno nuevo, y comprobar `emailRes.sent` registrando alerta crítica y devolviendo `503` si el proveedor transaccional falla (sin romper la respuesta neutral ante correos inexistentes).

### `CAND-027` — [Severidad: P1] reset-password gasta cuota en 400, comparte rate-limit con forgot-password y no desbloquea ni verifica la cuenta
- **Categoría:** Bug Lógico
- **Esfuerzo:** S
- **Ubicación:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/auth/reset-password/route.ts#L23-L85)
- **Diagnóstico verificado:** `POST /api/auth/reset-password` consume cuota de `passwordResetLimiter` (`3 intentos / 15 min`, compartido con `forgot-password`) antes de validar el esquema `resetSchema` (de modo que un error tipográfico 400 gasta el límite), no limpia el bloqueo en `userLoginLimiter` (`email_${hash}`) tras restablecer la contraseña, ni marca `email_verified = TRUE` pese a haber demostrado control del buzón.
- **Solución recomendada:** Validar `resetSchema` antes de consumir el rate limiter, usar un cubo separado (`reset_confirm`) para confirmación de reset, marcar `email_verified = TRUE` al confirmar el token de correo y resetear `userLoginLimiter` para el correo del usuario.

### `CAND-028` — [Severidad: P1] Bloqueo global DoS por cuenta en /api/auth/login usando clave email sin IP e ignorado de emailVerified
- **Categoría:** Seguridad/RGPD
- **Esfuerzo:** S
- **Ubicación:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/auth/login/route.ts#L45-L108)
- **Diagnóstico verificado:** `POST /api/auth/login` aplica `userLoginLimiter` (`5 intentos / 15 min`, fail-closed) usando únicamente el hash del correo (`email_${sha256(cleanEmail)}`) sin combinar la IP del cliente. Cualquier atacante que conozca el email de un candidato puede bloquearle globalmente el acceso desde cualquier red enviando 5 intentos fallidos cada 15 minutos. Asimismo, la respuesta incluye `emailVerified`, pero ni el servidor ni `login/page.tsx` informan o guían al usuario no verificado.
- **Solución recomendada:** Cambiar la clave de bloqueo por cuenta a combinación IP+email (o aplicar backoff progresivo / Turnstile tras 3 fallos en lugar de bloqueo global por email) y mostrar un aviso en `/login` / `/mi-perfil` si `emailVerified === false`.

### `CAND-029` — [Severidad: P1] magicTokens.ts ignora REDIS_URL local, tiene TOCTOU en MySQL y acepta suscriptores inactivos/dados de baja
- **Categoría:** Bug Lógico
- **Esfuerzo:** M
- **Ubicación:** [magicTokens.ts](file:///home/raul/proyecto_empleo/frontend/lib/magicTokens.ts#L180-L232)
- **Diagnóstico verificado:** `frontend/lib/magicTokens.ts` solo consulta `UPSTASH_REDIS_REST_URL` para revocación distribuida e ignora `REDIS_URL` local (usado por Redis en `ecosierraserver`), dejando la revocación rápida en una `Map` local de proceso vulnerable entre workers PM2 y con condición de carrera TOCTOU en `verifySecureToken` (`SELECT 1` en MySQL). Además, `validateCandidateToken` consulta `subscribers` sin exigir `is_active = TRUE`, permitiendo iniciar sesión por enlace mágico a suscriptores dados de baja (`mi-perfil` asume además `emailNotificationsEnabled = true`).
- **Solución recomendada:** Integrar `execLocalRedisCommands` (`REDIS_URL`) con `SET ... NX EX` atómico en `magicTokens.ts`, exigir `is_active = TRUE AND status != 'erased'` (o permitir cuenta `users` activa reflejando el estado real de suscripción) en `validateCandidateToken`, y reflejar el `is_active` real en `mi-perfil/page.tsx`.

### `CAND-030` — [Severidad: P1] Atribución de referidos rota entre /ref/[code], SubscribeForm, /api/auth/register y referrals_count
- **Categoría:** Bug Lógico
- **Esfuerzo:** M
- **Ubicación:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/ref/[code]/route.ts#L25-L33)
- **Diagnóstico verificado:** El programa de referidos está roto en tres puntos: (1) `/ref/[code]` fija `referrer_email` como `httpOnly: true` con el correo en texto plano (contrariamente a lo documentado en `/cookies`), impidiendo que `SubscribeForm.tsx:77-84` la lea por `document.cookie`; (2) `POST /api/auth/register` nunca lee la cookie `referrer_email`, perdiendo referidos cuando un invitado crea cuenta completa; (3) `subscribeUser` inserta `referred_by` pero nunca incrementa `subscribers.referrals_count`, dejando el contador de `GET /api/auth/me` y `/mi-perfil` permanentemente en `0`.
- **Solución recomendada:** Leer la cookie `referrer_email` firmada en servidor tanto en `subscribeUser` como en `POST /api/auth/register` (cuando se verifique el correo), almacenar un código/HMAC en vez de email plano en la cookie, e incrementar atómicamente `referrals_count` en `subscribers` tras confirmar la alta del referido (o consultar `COUNT(*) FROM subscribers WHERE referred_by = ?` en `/api/auth/me`).

### `CAND-031` — [Severidad: P1] /referidos ignora sesiones activas (user_session) y lee una clave inexistente en sessionStorage
- **Categoría:** Funcional
- **Esfuerzo:** S
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/referidos/page.tsx#L15-L45)
- **Diagnóstico verificado:** `/referidos` obliga a cualquier candidato (incluso con sesión activa `user_session`) a teclear manualmente su email y busca `sessionStorage.getItem('candidate_session_token')`, clave que nunca se guarda en toda la aplicación. Además, `getReferralStats` (`actions.ts:758-789`) solo verifica tokens mágicos y nunca llama a `getCurrentUser()`, por lo que un usuario autenticado con cookie nunca ve sus estadísticas reales en `/referidos`.
- **Solución recomendada:** Consultar `GET /api/auth/me` al cargar `/referidos` para precargar automáticamente email, enlace de referido cifrado y contador para usuarios autenticados, y actualizar `getReferralStats` en `actions.ts` para aceptar sesiones verificadas mediante `getCurrentUser()`.

### `CAND-032` — [Severidad: P1] darse-de-baja elimina ?email=&token= antes de completar el POST y omite manejo de errores accesible
- **Categoría:** Bug Lógico
- **Esfuerzo:** S
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/darse-de-baja/page.tsx#L26-L77)
- **Diagnóstico verificado:** `darse-de-baja/page.tsx` borra `?email=&token=` mediante `window.history.replaceState` en `useEffect` antes de que finalice `fetch('/api/unsubscribe')`. Si la petición falla o el usuario recarga, pierde el token y vuelve a la pantalla manual; además, tras confirmarse la baja, `email` puede quedar vacío si `searchParams` se actualiza. También `handleRequestLink` ignora `res.ok` y muestra errores sin `role="alert"`.
- **Solución recomendada:** Guardar `email` y `token` en estado React antes de limpiar la URL con `replaceState` únicamente tras completar la confirmación (o conservarlos ante error), validar `res.ok` en `handleRequestLink` y usar `role="alert"` para mensajes de error.

### `CAND-033` — [Severidad: P1] TurnstileWidget silencia fallos de carga/CSP y no resetea el token tras envíos con error (403 en reintentos)
- **Categoría:** Bug Lógico
- **Esfuerzo:** S
- **Ubicación:** [TurnstileWidget.tsx](file:///home/raul/proyecto_empleo/frontend/components/TurnstileWidget.tsx#L43-L109)
- **Diagnóstico verificado:** `TurnstileWidget.tsx` no expone ningún callback ni UI de respaldo cuando falta `NEXT_PUBLIC_TURNSTILE_SITE_KEY` o cuando Turnstile falla al cargar/ejecutar (p. ej. bloqueo por CSP), devolviendo tokens vacíos que provocan `HTTP 403` fail-closed en `/api/auth/register`, `/api/auth/forgot-password` y enlace mágico. Tampoco invoca `window.turnstile.reset()` tras envíos fallidos, dejando un token gastado en reintentos del formulario.
- **Solución recomendada:** Exponer un estado `onError` / mensaje visible al usuario si Turnstile no logra inicializarse o es bloqueado, y exponer un método o prop de reset para invocar `window.turnstile.reset(widgetId)` después de cada error de envío en registro, login mágico, recuperación y baja.

### `CAND-034` — [Severidad: P1] saved-jobs/route.ts anula índice PK con CAST(j.id AS CHAR), retiene huérfanos y calcula caducidad sobre created_at
- **Categoría:** Rendimiento/CWV
- **Esfuerzo:** S
- **Ubicación:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/auth/saved-jobs/route.ts#L22-L43)
- **Diagnóstico verificado:** `GET /api/auth/saved-jobs` ejecuta `LEFT JOIN jobs j ON CAST(j.id AS CHAR) = u.job_id`, impidiendo el uso de la `PRIMARY KEY (id)` (`VARCHAR(255)`) de `jobs` y provocando escaneos innecesarios. Además, devuelve filas huérfanas con `title: null` (contando hacia `LIMIT 100` y hacia `savedJobsCount` en `/api/auth/me` aunque la UI las filtra) y calcula `isExpired`/`daysRemaining` desde `created_at` (100/110 días) en vez de usar `jobs.expired_at`.
- **Solución recomendada:** Usar `LEFT JOIN jobs j ON j.id = u.job_id` aprovechando el índice primario, purgar o excluir registros huérfanos sin `j.id` (o preservar un snapshot mínimo para avisar que caducó), calcular los 10 días de gracia sobre `COALESCE(j.expired_at, DATE_ADD(j.created_at, INTERVAL 45 DAY))`, y añadir `rateLimit` también al `GET` autenticado.

### `CAND-035` — [Severidad: P2] /api/streak comparte cubo rate-limit, usa fecha UTC, emite cookie sin consentimiento y no persiste en BD
- **Categoría:** Seguridad/RGPD
- **Esfuerzo:** M
- **Ubicación:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/streak/route.ts#L51-L93)
- **Diagnóstico verificado:** `POST /api/streak` comparte el cubo `actionsRateLimiter` (10 req/min por IP, compartido con `/api/ref/[code]` y `saved-jobs`), calcula el cambio de día en UTC (`new Date().toISOString().slice(0, 10)`) en lugar de `Europe/Madrid`, fija la cookie `httpOnly` `portal_streak_sig` antes de que exista consentimiento (pese a que `/cookies` la clasifica como funcional purgable), no sincroniza con MySQL para usuarios con sesión y `CookieBanner.tsx:113` intenta purgar la clave antigua `user_streak` en vez de `portal_streak_data`.
- **Solución recomendada:** Crear un limitador dedicado (`streakLimiter`) o mover la racha sin cookie a `localStorage` para anónimos hasta consentimiento/sesión, calcular la fecha en `Europe/Madrid` (`Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' })`), añadir columna aditiva e idempotente `streak_count`/`streak_last_date` en `users` mediante `backend/consolidate_production_schema.py` para usuarios autenticados, y corregir `CookieBanner.tsx` para purgar `portal_streak_data`.

### `CAND-036` — [Severidad: P2] CompareJobButton usa JSON.parse sin try/catch, alert() bloqueante y carece de sync entre pestañas
- **Categoría:** Bug Lógico
- **Esfuerzo:** S
- **Ubicación:** [CompareJobButton.tsx](file:///home/raul/proyecto_empleo/frontend/components/CompareJobButton.tsx#L24-L63)
- **Diagnóstico verificado:** `CompareJobButton.tsx` llama a `JSON.parse(localStorage.getItem('compared_jobs') || '[]')` sin `try/catch` en `useEffect` (línea 25) y en `toggleCompare` (línea 46), por lo que un valor corrupto rompe el componente. Asimismo, usa `window.alert()` bloqueante al superar 3 ofertas (línea 54) y no escucha eventos `storage` para sincronizar pestañas.
- **Solución recomendada:** Extraer un parser seguro con `try/catch` y `Array.isArray`, reemplazar `alert()` por un mensaje accesible en UI/toast no bloqueante, y escuchar tanto `compared_jobs_updated` como `storage` para mantener la coherencia entre pestañas.

### `CAND-037` — [Severidad: P2] RecentlyViewed re-escribe localStorage por referencia inestable y no valida Array.isArray al leer
- **Categoría:** Bug Lógico
- **Esfuerzo:** XS
- **Ubicación:** [RecentlyViewed.tsx](file:///home/raul/proyecto_empleo/frontend/components/RecentlyViewed.tsx#L15-L65)
- **Diagnóstico verificado:** `RecentlyViewedTracker` tiene `[job]` como dependencia de `useEffect`, re-escribiendo `localStorage` cada vez que el padre recrea el objeto `job`. Por su parte, `RecentlyViewedList` lee `recently-viewed-jobs` una sola vez sin comprobar `Array.isArray(parsed)` (riesgo de excepción en `.map()` si el JSON almacenado no es un array) y sin reaccionar a actualizaciones en otras pestañas.
- **Solución recomendada:** Dependender únicamente de `job.id` (y campos primitivos estables) en `RecentlyViewedTracker`, validar `Array.isArray` antes de asignar estado en `RecentlyViewedList`, y escuchar el evento `storage` / evento custom `recently_viewed_updated`.

### `CAND-038` — [Severidad: P2] Checkbox privacidad en /registro inicia en estado inválido nativo, chips <44px y labels sin htmlFor
- **Categoría:** Accesibilidad/Móvil
- **Esfuerzo:** S
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/registro/page.tsx#L143-L336)
- **Diagnóstico verificado:** El checkbox de privacidad en `/registro` incluye el atributo HTML5 `required` nativo, haciendo que el control aparezca en estado inválido (`:invalid` / `aria-invalid`) desde la carga inicial antes de que el usuario interactúe. Adicionalmente, los botones de selección de tecnologías miden `min-h-[36px]` (<44px) y las etiquetas `<label>` de `/login`, `/registro`, `/recuperar-password` y `/mi-perfil` carecen de `htmlFor`/`id` vinculados a sus inputs.
- **Solución recomendada:** Validar el checkbox de privacidad mediante estado controlado al enviar (con `aria-invalid` solo tras intentar enviar sin marcar y mensaje enlazado vía `aria-describedby`), subir los botones de stack a `min-h-[44px]` y vincular explícitamente cada `<label htmlFor>` con el `id` de su campo en todos los formularios de autenticación.

### `CAND-039` — [Severidad: P2] Supresión de cuenta RGPD en /mi-perfil no limpia datos del candidato en localStorage/sessionStorage
- **Categoría:** Seguridad/RGPD
- **Esfuerzo:** XS
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/mi-perfil/page.tsx#L382-L401)
- **Diagnóstico verificado:** Al ejecutar la supresión de cuenta (Art. 17 RGPD) mediante `DELETE /api/auth/me` en `mi-perfil/page.tsx`, la aplicación borra la cuenta y limpia la cookie de sesión en servidor, pero no limpia los datos almacenados localmente en `localStorage` (`saved_jobs`, `portal_saved_jobs_cache`, `compared_jobs`, `portal_streak_data`, `recently-viewed-jobs`, `subscriber_tech_keywords`) ni el evento `saved_jobs_changed`.
- **Solución recomendada:** Purgar explícitamente todas las claves de candidato en `localStorage` y `sessionStorage` cuando `DELETE /api/auth/me` responda `200`, además de limpiar la cookie `portal_streak_sig` y `referrer_email` en el servidor.

### `CAND-040` — [Severidad: P2] Etiqueta <title> duplicada en /comparar-ofertas y títulos genéricos en todas las rutas de auth/candidato
- **Categoría:** SEO
- **Esfuerzo:** XS
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/comparar-ofertas/page.tsx#L17-L28)
- **Diagnóstico verificado:** `/comparar-ofertas/page.tsx` define `title: 'Comparador de Ofertas de Empleo IT | Portal Trabajo IT'` cuando `app/layout.tsx` ya aplica la plantilla `template: '%s | Portal Trabajo IT'`, generando el `<title>` duplicado `"... | Portal Trabajo IT | Portal Trabajo IT"`. A su vez, `/login`, `/registro`, `/recuperar-password`, `/mi-perfil`, `/ofertas-guardadas`, `/darse-de-baja` y `/referidos` carecen de `metadata` / `layout.tsx`, heredando el título genérico de la home.
- **Solución recomendada:** Quitar el sufijo `"| Portal Trabajo IT"` del `title` en `comparar-ofertas/page.tsx` y añadir `layout.tsx` con `metadata` específica (y `robots: { index: false, follow: false }` en las rutas privadas de auth/perfil) para todas las rutas cliente del candidato.

### `CAND-041` — [Severidad: P2] userAuth.ts ejecuta DDL en runtime, duplica opciones de cookie, no purga sesiones y oculta errores de BD como 401
- **Categoría:** Funcional
- **Esfuerzo:** M
- **Ubicación:** [userAuth.ts](file:///home/raul/proyecto_empleo/frontend/lib/userAuth.ts#L19-L90)
- **Diagnóstico verificado:** `userAuth.ts` ejecuta 5 sentencias DDL `CREATE TABLE IF NOT EXISTS` en caliente en runtime web (`ensureUserAuthTables`) silenciando errores con `catch {}`, no depura sesiones expiradas en `user_sessions` (crecimiento ilimitado), define `getUserSessionCookieOptions` que luego es duplicado manualmente en `login`, `register` y `me`, y su `getCurrentUser()` captura cualquier fallo de MySQL devolviendo `null` (confundiendo caídas de BD con `401` no autenticado).
- **Solución recomendada:** Mover la creación garantizada de `users`, `user_sessions`, `user_password_resets`, `user_saved_jobs` y `user_email_verifications` exclusivamente a `backend/consolidate_production_schema.py`, reutilizar `getUserSessionCookieOptions` en `login`/`register`/`me`, purgar sesiones caducadas periódicamente y registrar errores reales de MySQL en `getCurrentUser()`.
