# Módulo 06 — Paneles Admin, Gobernanza, Métricas, Consentimiento y Cumplimiento Legal

> **Volver al índice:** [00_INDICE_MAESTRO_AUDITORIA.md](file:///home/raul/proyecto_empleo/docs/auditoria_funcional/00_INDICE_MAESTRO_AUDITORIA.md)  
> **Modo:** Solo lectura (`AUDIT ONLY`) sobre `HEAD` (`c1c80d7`) y verificación en vivo sobre `https://portalempleoit.com`.  
> **Alcance del módulo:** `/admin`, `/admin/oficina`, `/admin/metricas`, `/admin/seguridad-legal`, `/api/admin/*`, telemetría `/api/metrics/*`, salud `/api/health/*`, RGPD (`gdprSubject.ts`), suscripciones/bajas (`/api/subscribe`, `/api/unsubscribe`), `CookieBanner` y páginas legales.

## Resumen Cuantitativo

| Total Hallazgos | P0 - Crítico | P1 - Alto | P2 - Medio | P3 - Mejora/Bajo |
| :---: | :---: | :---: | :---: | :---: |
| **34** | **4** | **21** | **9** | **0** |

---

## Hallazgos Verificados

### `ADM-001` — [Severidad: P0] Borrado RGPD falla silenciosamente en subscriber_job_notifications por columna inexistente subscriber_id
- **Categoría:** Seguridad/RGPD
- **Esfuerzo:** S
- **Ubicación:** [gdprSubject.ts](file:///home/raul/proyecto_empleo/frontend/lib/gdprSubject.ts#L146-L154)
- **Diagnóstico verificado:** En frontend/lib/gdprSubject.ts, eraseGdprSubjectData() ejecuta `DELETE FROM subscriber_job_notifications WHERE subscriber_id = $1` dentro de safeExecute() (que silencia excepciones SQL). Sin embargo, en backend/consolidate_production_schema.py (L486-L492) la tabla subscriber_job_notifications solo tiene las columnas (subscriber_email, job_id, channel, sent_at) y no existe subscriber_id. El DELETE falla silenciosamente y deja los emails en claro en BD tras una supresión Art. 17 RGPD; además exportGdprSubjectData() nunca consulta esta tabla.
- **Solución recomendada:** Sustituir la consulta de borrado por `DELETE FROM subscriber_job_notifications WHERE subscriber_email = $1` usando `email` normalizado (sin depender de subscriber_id), añadir consulta equivalente en exportGdprSubjectData() y registrar errores reales de esquema fuera de un catch vacío silencioso.

### `ADM-002` — [Severidad: P0] Cobertura RGPD incompleta en gdprSubject.ts frente a tablas PII del esquema (subscriber_skills, email_deliveries, referred_by, user_email_verifications, jobs.company_email)
- **Categoría:** Seguridad/RGPD
- **Esfuerzo:** M
- **Ubicación:** [gdprSubject.ts](file:///home/raul/proyecto_empleo/frontend/lib/gdprSubject.ts#L38-L200)
- **Diagnóstico verificado:** Frente a las 49 tablas de consolidate_production_schema.py, frontend/lib/gdprSubject.ts omite por completo `subscriber_skills` (subscriber_email), `email_deliveries` (subscriber_email), `jobs.company_email` y `premium_leads.linkedin` al exportar/borrar. Además: (1) `UPDATE subscribers SET ... referred_by = NULL WHERE email = $1` no anonimiza `referred_by = $1` en filas de otros suscriptores referidos por el titular; (2) `user_email_verifications` solo se borra por `user_id` si sigue existiendo la fila en `users`, dejando filas huérfanas con `email`; (3) `exportGdprSubjectData` solo consulta `user_saved_jobs` para `userIds[0]` y omite `user_sessions`/`user_email_verifications`.
- **Solución recomendada:** Ampliar exportGdprSubjectData() y eraseGdprSubjectData() para cubrir `subscriber_skills`, `email_deliveries`, `subscriber_job_notifications`, `user_email_verifications` (también `WHERE email = $1`), `jobs.company_email` (anonimización en ofertas no activas o reemplazo tras cierre), `subscribers.referred_by = NULL WHERE referred_by = $1`, `premium_leads.linkedin`, y todas las sesiones/guardados para todos los `userIds` encontrados.

### `ADM-003` — [Severidad: P0] /api/subscribe bloquea resuscripción/reenvío DOI a bajas o pendientes y oculta fallos de sendTransactionalEmail
- **Categoría:** Funcional
- **Esfuerzo:** S
- **Ubicación:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/subscribe/route.ts#L91-L158)
- **Diagnóstico verificado:** En frontend/app/api/subscribe/route.ts, la comprobación `SELECT id FROM subscribers WHERE email = $1 LIMIT 1` (L91-L101) no distingue si la fila existente está activa (`is_active = TRUE`), dada de baja (`status = 'unsubscribed'`) o pendiente de confirmación (`status = 'pending_confirmation'`). Un usuario dado de baja o cuyo enlace DOI expiró a las 48h recibe `"Recordatorio registrado correctamente."` sin reactivarse ni recibir nuevo correo DOI. Además, L143 ignora el retorno `{ sent: false }` de `sendTransactionalEmail()`, informando falsamente que se envió el email de confirmación si Resend falla o falta `RESEND_API_KEY`.
- **Solución recomendada:** Consultar `id, is_active, status` en `subscribers`; si la fila existe como `unsubscribed` o `pending_confirmation`, actualizar `tech_keywords`, `status = 'pending_confirmation'` (si `DOUBLE_OPT_IN_REQUIRED=true`), `consent_*` y emitir nuevo token DOI (o reactivar si no requiere DOI y no es supresión RGPD). Comprobar `const emailRes = await sendTransactionalEmail(...)`; si `!emailRes.sent`, devolver HTTP `503` o estado de error sin confirmar un envío fallido.

### `ADM-004` — [Severidad: P0] Middleware CSRF bloquea con 403 las peticiones servidor-a-servidor RFC 8058 One-Click en /api/unsubscribe
- **Categoría:** Funcional
- **Esfuerzo:** S
- **Ubicación:** [middleware.ts](file:///home/raul/proyecto_empleo/frontend/middleware.ts#L220-L270)
- **Diagnóstico verificado:** Aunque frontend/app/api/unsubscribe/route.ts (L58-L82) implementa bajas automáticas RFC 8058 One-Click (`POST` con `List-Unsubscribe=One-Click` enviado servidor-a-servidor por Gmail, Yahoo o Apple Mail), `frontend/middleware.ts` (L220-L270) solo exime `/api/webhooks/` de su protección CSRF y rechaza con HTTP `403` cualquier `POST` sin cabeceras `Origin`, `Referer`, `Sec-Fetch-Site: same-origin` o `Authorization: Bearer`, bloqueando todas las bajas RFC 8058 en producción.
- **Solución recomendada:** Eximir `pathname === '/api/unsubscribe'` de la comprobación de cabeceras `Origin`/`Referer` en `middleware.ts` únicamente cuando la petición aporte un `token` firmado válido (o delegar el control al propio `/api/unsubscribe`, que ya exige HMAC verificado para dar de baja y Turnstile + rate-limit para `request_link`).

### `ADM-005` — [Severidad: P1] Exportación ARSOLP devuelve [] silenciosamente en saved_jobs_reminders y streak_reminders por columnas inexistentes
- **Categoría:** Seguridad/RGPD
- **Esfuerzo:** XS
- **Ubicación:** [gdprSubject.ts](file:///home/raul/proyecto_empleo/frontend/lib/gdprSubject.ts#L67-L76)
- **Diagnóstico verificado:** En frontend/lib/gdprSubject.ts, exportGdprSubjectData() consulta `SELECT id, email, created_at FROM saved_jobs_reminders` y `SELECT id, email, streak_days, reminder_type, created_at FROM streak_reminders`. Según backend/consolidate_production_schema.py (L391-L408), saved_jobs_reminders solo tiene (id, email, sent_at) y streak_reminders tiene (id, email, sent_at, date_sent). safeQueryRows() captura el error SQL y devuelve [], omitiendo datos personales en exportaciones ARSOLP (Arts. 15 y 20 RGPD).
- **Solución recomendada:** Corregir las consultas en exportGdprSubjectData() a `SELECT id, email, sent_at FROM saved_jobs_reminders WHERE email = $1` y `SELECT id, email, sent_at, date_sent FROM streak_reminders WHERE email = $1`, y añadir test unitario de contrato contra el esquema real de consolidate_production_schema.py.

### `ADM-006` — [Severidad: P1] Ocultación de reseñas en /api/admin/gdpr falla silenciosamente por ausencia de company_reviews.is_hidden en el esquema
- **Categoría:** Bug Lógico
- **Esfuerzo:** S
- **Ubicación:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/admin/gdpr/route.ts#L88-L105)
- **Diagnóstico verificado:** En frontend/app/api/admin/gdpr/route.ts, cuando el admin resuelve un reporte con `decision === 'hide_review'`, ejecuta `UPDATE company_reviews SET is_hidden = TRUE WHERE id = $1` envuelto en `.catch(() => {})`. En backend/consolidate_production_schema.py (L340-L349 y L563), la tabla `company_reviews` no posee columna `is_hidden`. El UPDATE falla en silencio y la reseña reportada permanece visible públicamente mientras el reporte queda marcado como `resolved_hidden`.
- **Solución recomendada:** Añadir de forma aditiva e idempotente `ensure_column("company_reviews", "is_hidden", "BOOLEAN NOT NULL DEFAULT FALSE")` en backend/consolidate_production_schema.py y eliminar el `.catch(() => {})` silencioso en `gdpr/route.ts` para propagar o registrar errores de moderación y revalidar la ficha de empresa afectada.

### `ADM-007` — [Severidad: P1] AdminLogoutButton ignora res.ok, carece de manejo de errores y ejecuta revocación global sin confirmación
- **Categoría:** UX/Conversión
- **Esfuerzo:** S
- **Ubicación:** [AdminLogoutButton.tsx](file:///home/raul/proyecto_empleo/frontend/app/admin/AdminLogoutButton.tsx#L10-L46)
- **Diagnóstico verificado:** En frontend/app/admin/AdminLogoutButton.tsx, `runLogout` ejecuta `await fetch(\`/api/admin/auth${query}\`, { method: 'DELETE' })` sin comprobar `res.ok`, sin bloque `catch` ni feedback visual si falla la revocación de sesión. Además, `?forgetDevice=true` y `?scope=all` ("🚨 Revocar todo") ejecutan acciones globales irreversibles al primer clic sin confirmación, sus botones usan `py-2` (<44px táctil) y estilos dark hardcoded (`bg-red-950/40 text-red-200`) discordantes con las variables CSS del panel `/admin`.
- **Solución recomendada:** Comprobar `res.ok` y parsear el JSON de respuesta mostrando un estado de error accesible (`role="alert"`) si la petición DELETE falla, exigir confirmación explícita antes de ejecutar `?scope=all`, aumentar los botones a `min-h-[44px]` y unificar las clases con los tokens CSS del sistema (`--status-danger-tint`, `--status-danger`, `--border-subtle`).

### `ADM-008` — [Severidad: P1] Divergencia funcional entre /api/admin/jobs y /api/admin/oficina/action al moderar la misma cola de ofertas
- **Categoría:** Funcional
- **Esfuerzo:** M
- **Ubicación:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/admin/jobs/route.ts#L132-L213)
- **Diagnóstico verificado:** Coexisten dos endpoints administrativos para moderar la misma cola `moderation_status IN ('pending_ai', 'flagged_ai')` con efectos incompatibles: `POST /api/admin/jobs` hace borrado físico (`DELETE FROM jobs`) al rechazar, actualiza `sponsored_jobs` e invoca Google Indexing/IndexNow al aprobar, pero omite limpiar `agent_events` (`offer_flagged_ai`), mensajes de Telegram y revalidar `/trabajos/informatica-tecnologia` y `/sitemaps/jobs-today.xml`. En sentido inverso, `POST /api/admin/oficina/action` hace soft-reject (`manual_rejected`) y limpia Telegram/eventos, pero no actualiza `sponsored_jobs` ni dispara indexación SEO.
- **Solución recomendada:** Extraer una función compartida en `frontend/lib/` para aprobar/rechazar ofertas moderadas que ejecute de forma unificada: actualización de estado (soft-reject o tombstone según proceda), sincronización de `sponsored_jobs`, resolución de `agent_events` + `cleanupResolvedTelegramMessages`, revalidación completa de rutas/tags/sitemap e indexación en Google/IndexNow.

### `ADM-009` — [Severidad: P1] Token Turnstile de un solo uso no se resetea al reintentar login en AdminLoginForm y widget muerto en paso 2FA
- **Categoría:** UX/Conversión
- **Esfuerzo:** S
- **Ubicación:** [AdminLoginForm.tsx](file:///home/raul/proyecto_empleo/frontend/app/admin/AdminLoginForm.tsx#L42-L285)
- **Diagnóstico verificado:** En frontend/app/admin/AdminLoginForm.tsx, cuando falla la autenticación y se activa `requiresTurnstile`, el token de un solo uso de Cloudflare Turnstile queda retenido en `turnstileToken` tras el primer error HTTP, porque `TurnstileWidget` no se resetea (`window.turnstile.reset()`) al fallar el submit, haciendo que el siguiente reintento falle por token duplicado/usado. Además, el formulario de paso 2 OTP (L280-L282) renderiza `<TurnstileWidget>` aunque `handleOtpSubmit` (L94-L101) nunca envía `turnstileToken` y el backend no lo valida en paso 2.
- **Solución recomendada:** Exponer un prop `resetKey` (o `useImperativeHandle` con `reset()`) en `TurnstileWidget.tsx` para invocar `window.turnstile?.reset(widgetIdRef.current)` y limpiar `turnstileToken` tras cada respuesta de error en `handlePasswordSubmit`, y eliminar el widget muerto del formulario OTP (paso 2).

### `ADM-010` — [Severidad: P1] Filtro 'Hoy' en /api/admin/metricas suma ingresos y suscriptores de 2 días por Math.max(lookbackDays, 1)
- **Categoría:** Bug Lógico
- **Esfuerzo:** S
- **Ubicación:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/admin/metricas/route.ts#L297-L346)
- **Diagnóstico verificado:** En frontend/app/api/admin/metricas/route.ts, cuando el usuario selecciona el rango `Hoy` (`RANGE_DAYS.today === 0`), las consultas `checkoutRangeRes` (L301 usa `DATE_SUB(CURDATE(), INTERVAL 0 DAY)` correcto solo en checkout, mientras que `ledgerSummaryRes` L313, `ledgerByProductRes` L324, `catalogStatsRes.new_subscribers` L345 y `csv_pages` L99) fuerzan `Math.max(lookbackDays, 1)` = `1 DAY`. Esto hace que "Hoy" muestre los ingresos netos, cobros y nuevos suscriptores de ayer + hoy (~48h) en lugar de solo hoy (`>= CURDATE()`).
- **Solución recomendada:** Sustituir `DATE_SUB(CURDATE(), INTERVAL $1 DAY)` con `Math.max(lookbackDays, 1)` por `lookbackDays === 0 ? >= CURDATE() : >= DATE_SUB(CURDATE(), INTERVAL $1 DAY)` en `ledgerSummaryRes`, `ledgerByProductRes`, `new_subscribers` y `csv_pages` para que el filtro `Hoy` represente estrictamente el día en curso.

### `ADM-011` — [Severidad: P1] 19 consultas SQL simultáneas por petición en /api/admin/metricas sin caché ni agregación diaria de checkout_start
- **Categoría:** Rendimiento/CWV
- **Esfuerzo:** M
- **Ubicación:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/admin/metricas/route.ts#L133-L347)
- **Diagnóstico verificado:** Cada carga o cambio de pestaña/filtro en `/admin/metricas` dispara 19 consultas SQL simultáneas en `Promise.all` sin caché Redis ni paginación, incluyendo múltiples escaneos diarios sobre `analytics_events_raw` (y un rango de hasta 90 días para `event_type = 'checkout_start'` en L298-L302 al no existir rollup diario de checkouts), consumiendo hasta 19 slots o saturando la conexión asignada en `MYSQL_CONNECTION_LIMIT=25`.
- **Solución recomendada:** Consolidar las consultas por `tab` solicitado (lazy loading o parámetro `section`), añadir rollup diario de `checkout_start` en el cron de agregación (con índice `(event_type, created_at)` ya existente para hoy) y cachear temporalmente en Redis (TTL 30-60s) el resumen histórico consolidado (< CURDATE()).

### `ADM-012` — [Severidad: P1] DDL en caliente (CREATE TABLE IF NOT EXISTS) en runtime web dentro de adminAuth.ts falla en loops bajo mínimo privilegio
- **Categoría:** Esquema/SQL
- **Esfuerzo:** S
- **Ubicación:** [adminAuth.ts](file:///home/raul/proyecto_empleo/frontend/lib/adminAuth.ts#L38-L87)
- **Diagnóstico verificado:** En frontend/lib/adminAuth.ts, `ensureAdminSecurityTables()` ejecuta 4 sentencias `CREATE TABLE IF NOT EXISTS` y 1 `INSERT IGNORE` en runtime dentro de `loadSecurityState()`, `revokeAdminSessionAsync()`, `revokeAllAdminSessionsAsync()`, `recordAdminAuditLog()` y `revokeAdminTrustedDeviceAsync()`. Si el usuario MySQL de la app web (`portal_web`) opera con mínimo privilegio sin permiso `CREATE`, la llamada falla silenciosamente, deja `securityTablesReady = false` y reintenta 5 sentencias DDL fallidas en cada petición administrativa.
- **Solución recomendada:** Eliminar el DDL en caliente (`CREATE TABLE IF NOT EXISTS`) de `frontend/lib/adminAuth.ts`, manteniendo las tablas exclusivamente en `backend/consolidate_production_schema.py` (donde ya figuran desde L845 y L965), y comprobar solo con `SELECT` ligero si la tabla existe o dejar que las consultas operen directamente.

### `ADM-013` — [Severidad: P1] Middleware Edge no verifica sesiones admin revocadas ni versión global tras logout o revocación total
- **Categoría:** Seguridad/RGPD
- **Esfuerzo:** M
- **Ubicación:** [middleware.ts](file:///home/raul/proyecto_empleo/frontend/middleware.ts#L89-L126)
- **Diagnóstico verificado:** En frontend/middleware.ts, `verifyAdminSessionEdge()` valida las cookies de sesión administrativa únicamente mediante firma HMAC-SHA256 y caducidad temporal (8h), sin consultar `revoked_admin_sessions`, `session_version` ni `global_revoke_before` (al correr en Edge Runtime sin acceso a MySQL/Redis). Como consecuencia, tras pulsar "Cerrar sesión" o "🚨 Revocar todo", el middleware sigue dejando pasar peticiones con la cookie revocada hacia las rutas `/admin/*` hasta que el Server Component las rechaza.
- **Solución recomendada:** Sincronizar las revocaciones individuales (`jti`) y globales (`global_revoke_before`/`session_version`) hacia Redis o un endpoint interno rápido consultable desde middleware (o mover la validación de `/admin/*` completamente a Node runtime / layout SSR compartido sin confiar en Edge para revocación inmediata), además de garantizar `Cache-Control: private, no-store` en todas las respuestas `/admin/*`.

### `ADM-014` — [Severidad: P1] verifyAdminTrustedDeviceTokenAsync ignora user_agent_hash almacenado en admin_trusted_devices
- **Categoría:** Seguridad/RGPD
- **Esfuerzo:** S
- **Ubicación:** [adminAuth.ts](file:///home/raul/proyecto_empleo/frontend/lib/adminAuth.ts#L266-L333)
- **Diagnóstico verificado:** En frontend/lib/adminAuth.ts, `createAdminTrustedDeviceTokenAsync(userAgent)` (L266-L279) calcula `user_agent_hash` y lo persiste en `admin_trusted_devices`, pero `verifyAdminTrustedDeviceTokenAsync(token)` (L294-L333) nunca recibe el `userAgent` ni consulta ni compara `user_agent_hash` de la tabla, dejando el vínculo de dispositivo sin efecto ante robo de cookie `admin_trusted_device`.
- **Solución recomendada:** Pasar `userAgent` a `verifyAdminTrustedDeviceTokenAsync(token, userAgent)` desde `/api/admin/auth` y `/api/metrics/*`, leer `user_agent_hash` en el `SELECT` de `admin_trusted_devices` y verificarlo en tiempo constante (`crypto.timingSafeEqual`) cuando exista valor almacenado.

### `ADM-015` — [Severidad: P1] ContentMetricsTracker marca sessionStorage antes de verificar res.ok y omite rutas localizadas/pSEO en cta_click
- **Categoría:** Bug Lógico
- **Esfuerzo:** XS
- **Ubicación:** [ContentMetricsTracker.tsx](file:///home/raul/proyecto_empleo/frontend/components/ContentMetricsTracker.tsx#L15-L61)
- **Diagnóstico verificado:** En frontend/components/ContentMetricsTracker.tsx, `sessionStorage.setItem(key, '1')` se ejecuta antes de realizar `fetch('/api/metrics/content', ...)` y `.catch(() => {})` ignora tanto errores de red como respuestas HTTP `!res.ok` (429, 500). Si el envío falla, la lectura del artículo queda descartada para el resto de la sesión. Además, el detector de clics CTA (L34-L38) solo contempla `/job/`, `/trabajos/` y `/salarios`, omitiendo enlaces a `/en/trabajos/`, `/trabajo-` y `/empleo-tech/`.
- **Solución recomendada:** Mover `sessionStorage.setItem(key, '1')` dentro del `.then((res) => { if (res.ok) sessionStorage.setItem(key, '1'); })` y ampliar los prefijos de `handleArticleLinkClick` a `/en/trabajos/`, `/trabajo-` y `/empleo-tech/`.

### `ADM-016` — [Severidad: P1] Deduplicación sin Redis en /api/metrics/content y desfase horario Europe/Madrid vs CURDATE() en métricas
- **Categoría:** Bug Lógico
- **Esfuerzo:** S
- **Ubicación:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/metrics/content/route.ts#L20-L105)
- **Diagnóstico verificado:** En frontend/app/api/metrics/content/route.ts, la ventana de deduplicación usa únicamente el mapa en RAM `recentContentMetrics` (sin Redis, a diferencia de `/api/metrics/collect`), por lo que en múltiples workers o tras reinicios se duplican lecturas/CTAs en `blog_posts`. Además, inserta `CURDATE()` (zona horaria de sesión MySQL) mientras calcula `visitorHash` con `getMadridDateKey()`, y `/api/admin/metricas` consulta `WHERE created_at >= CURDATE()`, produciendo desfases entre las 00:00 y 01:00/02:00 `Europe/Madrid` si MySQL usa UTC.
- **Solución recomendada:** Reutilizar el mecanismo Redis `SET ... EX ... NX` de `/api/metrics/collect` para deduplicar `/api/metrics/content` y pasar explícitamente `getMadridDateKey()` como parámetro `$2` en `blog_post_metrics_daily` (alineando también los rangos `CURDATE()` en `/api/admin/metricas` a `Europe/Madrid` o asegurando `time_zone = 'Europe/Madrid'`).

### `ADM-017` — [Severidad: P1] /api/health/deep falla fuera de try/catch si MySQL cae, omite Redis, ignora legalConfigOk en healthy y carece de rate limit
- **Categoría:** Agentes/SRE
- **Esfuerzo:** S
- **Ubicación:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/health/deep/route.ts#L15-L94)
- **Diagnóstico verificado:** En frontend/app/api/health/deep/route.ts: (1) `const client = await pool.connect();` (L30) está fuera del bloque `try/catch`, por lo que si MySQL está caído o el pool saturado, el endpoint arroja una excepción no controlada (500 HTML/vacío) en vez del JSON `503 { status: 'error' }`; (2) calcula `legalConfigOk` (L55) pero no lo incluye en `healthy` (L56); (3) no comprueba la conectividad de Redis (`PING`); (4) carece de rate limiting sobre el chequeo de autenticación.
- **Solución recomendada:** Mover `pool.connect()` dentro del `try` (con `let client` opcional y `client?.release()` en `finally`), incluir comprobación de Redis (`PING` vía `execLocalRedisCommands` si `REDIS_URL` está definida), incorporar `legalConfigOk` en la evaluación de estado o warning explícito, y aplicar `adminActionLimiter` por IP al endpoint.

### `ADM-018` — [Severidad: P1] /api/unsubscribe falla SQL sobre columna inexistente premium_leads.status y omite users en request_link
- **Categoría:** Bug Lógico
- **Esfuerzo:** S
- **Ubicación:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/unsubscribe/route.ts#L153-L248)
- **Diagnóstico verificado:** En frontend/app/api/unsubscribe/route.ts: (1) L240 ejecuta `UPDATE premium_leads SET status = 'unsubscribed' WHERE email = $1`, pero `premium_leads` en `consolidate_production_schema.py` (L233-L245) no tiene columna `status`, provocando un error SQL capturado en logs en cada baja; (2) `action === 'request_link'` (L157) solo consulta `subscribers WHERE is_active = TRUE`, omitiendo cuentas en `users` con `email_notifications_enabled = TRUE` sin fila en `subscribers`; (3) L184 ignora `{ sent: false }` de `sendTransactionalEmail()`.
- **Solución recomendada:** Añadir de forma aditiva `ensure_column("premium_leads", "status", "VARCHAR(50) DEFAULT 'active'")` en `backend/consolidate_production_schema.py`, ampliar la consulta de `request_link` para verificar también `users WHERE email = $1 AND email_notifications_enabled = TRUE`, y validar `sent === true` tras `sendTransactionalEmail()` devolviendo 503 si falla el proveedor SMTP/Resend.

### `ADM-019` — [Severidad: P1] Asimetría DNT/Sec-GPC, límite de 100 chars en email y deduplicación en RAM sin Redis en track-click/track-open
- **Categoría:** Seguridad/RGPD
- **Esfuerzo:** S
- **Ubicación:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/track-click/route.ts#L128-L174)
- **Diagnóstico verificado:** En `frontend/app/api/track-click/route.ts` y `track-open/route.ts`: (1) ambos deduplican eventos con mapas en memoria (`recentClicks` / `recentOpens`) sin Redis, fallando entre procesos PM2; (2) `track-open` respeta `DNT=1` y `Sec-GPC=1` (Art. 25 RGPD), mientras `track-click` (L147-L174) omite esa comprobación y registra el email en `email_tracking` igualmente; (3) `track-click` rechaza emails >100 caracteres (`cleanEmail.length <= 100`, L143) frente a `VARCHAR(255)` en `subscribers`/`email_tracking`.
- **Solución recomendada:** Aplicar el mismo chequeo `dnt === '1' || sec-gpc === '1'` antes de insertar en `email_tracking` en `track-click/route.ts` (manteniendo la redirección), ampliar el límite de email a 255 caracteres y usar Redis `SET ... NX EX` para la ventana de deduplicación en `track-click` y `track-open`.

### `ADM-020` — [Severidad: P1] Consultas LIKE '%...%' sin índice y cachés locales no compartidas en /api/widget/vacantes-count y /api/fresh-alerts
- **Categoría:** Rendimiento/CWV
- **Esfuerzo:** S
- **Ubicación:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/widget/vacantes-count/route.ts#L47-L82)
- **Diagnóstico verificado:** `frontend/app/api/widget/vacantes-count/route.ts` ejecuta 5 condiciones `ILIKE '%...%'` sobre todas las ofertas activas (`jobs`) que impiden el uso de índices B-Tree y guarda `cachedWidgetData` solo en RAM local del proceso. De igual modo, `frontend/app/api/fresh-alerts/route.ts` ejecuta `title LIKE '%kw%'` sin `export const dynamic = 'force-dynamic'`, sin cabecera `Cache-Control` y con `freshAlertsCache` local por worker, produciendo respuestas inconsistentes entre procesos.
- **Solución recomendada:** Leer los conteos agregados desde `seo_category_metrics` o cachearlos en Redis (`REDIS_URL`) con TTL compartido de 30 minutos para `vacantes-count`, y en `fresh-alerts/route.ts` añadir `export const dynamic = 'force-dynamic'`, cabecera `Cache-Control: public, max-age=60`, índice FULLTEXT/Redis compartido para reducir escaneos secuenciales sobre `jobs`.

### `ADM-021` — [Severidad: P1] Panel de configuración de CookieBanner hardcoded en español para /en, /ca, /eu y consentimientos sin updatedAt no caducan
- **Categoría:** UX/Conversión
- **Esfuerzo:** S
- **Ubicación:** [CookieBanner.tsx](file:///home/raul/proyecto_empleo/frontend/components/CookieBanner.tsx#L160-L392)
- **Diagnóstico verificado:** En frontend/components/CookieBanner.tsx, el banner inicial traduce textos a `es/en/ca/eu` mediante `BANNER_COPY[locale]` (L16-L61), pero al pulsar "Configurar / Settings" todo el panel de configuración (L296-L391) está redactado exclusivamente en español (`Panel de configuración...`, `Técnicas y Necesarias`, `Rechazar todas`, `Guardar mi selección`). Además, en L164 (`updatedAt > 0 && Date.now() - updatedAt > CONSENT_MAX_AGE_MS`), un consentimiento antiguo sin `updatedAt` nunca caduca ni vuelve a solicitarse tras 12 meses.
- **Solución recomendada:** Extender `BANNER_COPY` con todas las cadenas del panel de configuración en los cuatro idiomas (`es/en/ca/eu`), añadir soporte de cierre con `Escape` y exigir `!updatedAt || Date.now() - updatedAt > CONSENT_MAX_AGE_MS` en L164 (y en `layout.tsx` L255) para renovar cualquier consentimiento legado sin fecha.

### `ADM-022` — [Severidad: P1] Inventario de Política de Cookies desalineado con TTL/nombres reales (admin_session 24h vs 8h, streak_sig, cookies omitidas)
- **Categoría:** Seguridad/RGPD
- **Esfuerzo:** S
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/cookies/page.tsx#L47-L146)
- **Diagnóstico verificado:** frontend/app/cookies/page.tsx contiene múltiples discrepancias frente a la implementación real: (1) declara `24 horas` de caducidad para `admin_session` (L137) cuando `middleware.ts` L101 y `/api/admin/auth` L40 fijan `8 horas`; (2) documenta `user_streak / streak_sig` (L140) cuando `/api/streak` L8 emite `portal_streak_sig`; (3) cita `cookies_accepted` (L50) que `CookieBanner.tsx` L158 elimina; (4) omite cookies activas (`admin_trusted_device`, `user_session`, `recruiter_session`). Además, `SubscribeForm.tsx` L78 intenta leer `referrer_email` vía `document.cookie`, pero `/ref/[code]` L29 la configura como `httpOnly: true`.
- **Solución recomendada:** Actualizar la tabla de `frontend/app/cookies/page.tsx` con los nombres, finalidades y TTL reales (`admin_session` 8h, `admin_trusted_device` 30d, `user_session`, `recruiter_session`, `portal_streak_sig`, `referrer_email` 7d según `/ref/[code]`), eliminar `cookies_accepted`, y eliminar la lectura muerta de `referrer_email` en `SubscribeForm.tsx` (que ya resuelve `actions.ts` en servidor).

### `ADM-023` — [Severidad: P1] Política de Privacidad declara encargados retirados (Vercel, Upstash) y plazos de retención incoherentes con cleanup_retention.py
- **Categoría:** Seguridad/RGPD
- **Esfuerzo:** S
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/privacy/page.tsx#L86-L133)
- **Diagnóstico verificado:** frontend/app/privacy/page.tsx declara información obsoleta e inexacta respecto al sistema en producción: (1) la sección 5 bis (L121-L124) sigue listando como encargados activos a **Vercel Inc.** y **Upstash Inc.** y la sección 3 (L86) menciona "túneles proxy de base de datos", tecnologías ya retiradas en favor de `ecosierraserver`, Redis local y backups cifrados R2; (2) la sección 5 (L110) promete anonimizar `email_tracking` a los **12 meses**, pero `backend/cleanup_retention.py` L31 la purga a los **180 días (6 meses)**; (3) L108 promete eliminar hashes de `email_suppression_list` a los **3 años**, sin existir ninguna tarea de purga para esa tabla en `cleanup_retention.py`.
- **Solución recomendada:** Actualizar `frontend/app/privacy/page.tsx` sustituyendo Vercel/Upstash/proxy BD por la infraestructura real (`ecosierraserver` en UE, Cloudflare R2 cifrado con `age`), alinear el plazo de `email_tracking` (180 días o ajustar `cleanup_retention.py` a 365 días), y añadir en `backend/cleanup_retention.py` la purga de `email_suppression_list` (> 1095 días para `unsubscribe`) y `consent_audit_log` según el plazo legal declarado.

### `ADM-024` — [Severidad: P1] Contraste WCAG roto en modo oscuro y emails hardcoded fuera de LEGAL_CONFIG en páginas legales
- **Categoría:** Accesibilidad/Móvil
- **Esfuerzo:** S
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/privacy/page.tsx#L28-L139)
- **Diagnóstico verificado:** Las páginas legales (`privacy/page.tsx`, `cookies/page.tsx`, `terminos/page.tsx`, `aviso-legal/page.tsx`, `accesibilidad/page.tsx`) mezclan contenedores `bg-[var(--bg-canvas)]` con clases de color fijas de modo claro (`text-gray-900`, `text-gray-700`, `bg-gray-50`, `bg-white`, `text-gray-950`), generando texto oscuro ilegible sobre fondo oscuro cuando la clase `.dark` está activa y violando el compromiso WCAG 2.1 AA de `accesibilidad/page.tsx` L61. Además, `accesibilidad`, `privacy` (L138), `terminos` (L61) y `aviso-legal` (L123/129) hardcodean `contacto@portalempleoit.com` en lugar de usar `LEGAL_CONFIG.email`.
- **Solución recomendada:** Reemplazar las clases fijas `text-gray-*` y `bg-gray-*`/`bg-white` en las 5 páginas legales por las variables semánticas (`--bg-canvas`, `--bg-surface`, `--bg-subtle`, `--text-primary`, `--text-secondary`, `--text-muted`, `--border-subtle`) y centralizar todo correo/titular con `LEGAL_CONFIG` en las 5 rutas.

### `ADM-025` — [Severidad: P1] OneSignal SDK acoplado al consentimiento de analítica (GA4) sin toggle específico en CookieBanner
- **Categoría:** Seguridad/RGPD
- **Esfuerzo:** S
- **Ubicación:** [layout.tsx](file:///home/raul/proyecto_empleo/frontend/app/layout.tsx#L367-L385)
- **Diagnóstico verificado:** En frontend/app/layout.tsx (L368 y L381), el SDK de OneSignal se carga y ejecuta siempre que `(consent.notifications || consent.analytics) && Notification.permission === 'granted'`. Sin embargo, `CookieBanner.tsx` (L7-L12 y L330-L346) solo expone los interruptores `essential`, `analytics` ("Google Analytics") y `advertising` ("Google AdSense"), sin ningún control ni mención para `notifications`/OneSignal, acoplando indebidamente las notificaciones push al consentimiento analítico en contra de la granularidad RGPD y lo declarado en `cookies/page.tsx` L122.
- **Solución recomendada:** Desvincular `consent.analytics` de la carga de OneSignal en `frontend/app/layout.tsx` (`if (consent.notifications && ...)`), añadir el campo y toggle específico de `notifications` (o categoría funcional/notificaciones push) en `CookieBanner.tsx` y purgar el estado de OneSignal cuando el usuario desactive esa preferencia.

### `ADM-026` — [Severidad: P2] Ausencia de interfaz administrativa para ejecutar solicitudes ARSOLP (/api/admin/gdpr) y moderar review_reports
- **Categoría:** Funcional
- **Esfuerzo:** M
- **Ubicación:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/admin/gdpr/route.ts#L13-L111)
- **Diagnóstico verificado:** Aunque existen los endpoints completos `GET/POST /api/admin/gdpr` para exportación ARSOLP (Art. 15/20), supresión integral (Art. 17) y moderación de `review_reports`, ninguna vista de administración (`frontend/app/admin/page.tsx`, `/admin/seguridad-legal`, `/admin/oficina`) incluye interfaz para buscar un sujeto por email, descargar su JSON, ejecutar el borrado o moderar reportes de reseñas pendientes.
- **Solución recomendada:** Incorporar una sección o pestaña dedicada en `/admin/seguridad-legal` (o `/admin`) conectada a `GET/POST /api/admin/gdpr` con confirmación explícita para supresión Art. 17 y listado paginado de `review_reports` en estado `pendiente_moderacion`.

### `ADM-027` — [Severidad: P2] Contadores de ofertas pendientes desincronizados al moderar y truncados a 50 en la tarjeta de /admin
- **Categoría:** Bug Lógico
- **Esfuerzo:** XS
- **Ubicación:** [PendingJobsModeration.tsx](file:///home/raul/proyecto_empleo/frontend/app/admin/PendingJobsModeration.tsx#L26-L79)
- **Diagnóstico verificado:** En frontend/app/admin/PendingJobsModeration.tsx, `total` y `totalPages` se inicializan con `useState(initialTotal ?? initialJobs.length)` y no se actualizan tras aprobar/rechazar en `handleAction` (L73 solo filtra `jobs` localmente) ni se sincronizan cuando `router.refresh()` actualiza la prop `initialTotal`. Adicionalmente, en frontend/app/admin/page.tsx L153 la tarjeta superior muestra `{pendingJobs.length} pendientes de revisión` en vez de `{totalPendingCount}`, truncando la cifra real a 50.
- **Solución recomendada:** Usar `totalPendingCount` en la tarjeta de `frontend/app/admin/page.tsx` (L153), decrementar `total` y recalcular `totalPages` en `handleAction` dentro de `PendingJobsModeration.tsx` (o sincronizar el estado mediante `useEffect` con `initialJobs`/`initialTotal` y recargar la página actual si queda vacía).

### `ADM-028` — [Severidad: P2] OficinaClient oculta fallos HTTP en polling/acciones, permite doble envío en botones sin disabled y muestra conteo erróneo de agentes
- **Categoría:** Bug Lógico
- **Esfuerzo:** S
- **Ubicación:** [OficinaClient.tsx](file:///home/raul/proyecto_empleo/frontend/app/admin/oficina/OficinaClient.tsx#L57-L386)
- **Diagnóstico verificado:** En frontend/app/admin/oficina/OficinaClient.tsx: (1) `refreshData()` descarta silenciosamente respuestas `!res.ok` (como `401` si expiró la sesión o `429`), dejando la vista congelada sin aviso; (2) `triggerAction()` muestra siempre el toast con estilo informativo `role="status"` sin distinguir si `res.ok` fue falso; (3) los botones "Marcar revisada" (L379) y los de control en el drawer (L493-L517) no tienen `disabled` vinculado a `busyKey`, permitiendo clics duplicados; (4) el texto (L123, L229) afirma "14 agentes" aunque `agent_registry` y `OficinaPixelScene` ya tienen 15.
- **Solución recomendada:** Comprobar `res.ok` tanto en `refreshData()` (redirigiendo o mostrando banner de error ante 401/500) como en `triggerAction()` (usando variante visual `role="alert"` ante fallos), añadir `disabled={busyKey === ...}` a todos los botones de acción del drawer y bandeja de eventos, pasar `initialData` desde el SSR o mostrar skeleton real, y actualizar la copia a 15 agentes.

### `ADM-029` — [Severidad: P2] OficinaPixelScene sobre canvas es inaccesible por teclado/lectores de pantalla y fuerza scroll horizontal en móvil
- **Categoría:** Accesibilidad/Móvil
- **Esfuerzo:** M
- **Ubicación:** [OficinaPixelScene.tsx](file:///home/raul/proyecto_empleo/frontend/app/admin/oficina/OficinaPixelScene.tsx#L225-L266)
- **Diagnóstico verificado:** En frontend/app/admin/oficina/OficinaPixelScene.tsx, la selección de los 15 escritorios de agentes se realiza únicamente calculando coordenadas del ratón en `onClick` sobre `<canvas>`, sin `role`, `aria-label`, navegación por teclado (`Tab`/flechas/`Enter`) ni lista accesible paralela, y con `min-w-[640px]` que obliga a scroll horizontal en dispositivos móviles.
- **Solución recomendada:** Añadir `role="region"` y `aria-label` descriptivo al contenedor de la escena junto con botones/enlaces overlay o una barra de acceso rápido por teclado sincronizada con `selectedAgentKey` y `onSelectAgent`, manteniendo el `<canvas>` como capa visual (`aria-hidden="true"`).

### `ADM-030` — [Severidad: P2] /admin/seguridad-legal silencia errores HTTP, trunca a 500 resultados sin paginación ni búsqueda y deja modal huérfano
- **Categoría:** Funcional
- **Esfuerzo:** M
- **Ubicación:** [SeguridadLegalClient.tsx](file:///home/raul/proyecto_empleo/frontend/app/admin/seguridad-legal/SeguridadLegalClient.tsx#L55-L387)
- **Diagnóstico verificado:** En frontend/app/admin/seguridad-legal/SeguridadLegalClient.tsx, `loadFindings()` no maneja `!res.ok`, mostrando engañosamente "No hay hallazgos..." si la sesión caducó (401) o falló la API (500). Además, `/api/admin/seguridad-legal` devuelve un máximo fijo de 500 filas sin paginación ni filtros en servidor, la UI carece de caja de búsqueda por texto (`title`/`target`/`check_id`) y botón de actualización manual, y `noteModal` conserva el `id` anterior si el usuario expande otro hallazgo sin cerrar el modal ni soporta tecla `Escape`.
- **Solución recomendada:** Añadir estado de error explícito cuando `!res.ok` en `loadFindings()`, implementar paginación y filtrado por query `q` en `/api/admin/seguridad-legal` junto con buscador y botón de refresco en UI, y cerrar/limpiar `noteModal` al cambiar `expandedId` o pulsar `Escape`.

### `ADM-031` — [Severidad: P2] Exportaciones CSV y tabla de movimientos en /admin/metricas ignoran routeGroup, range y eventos de hoy
- **Categoría:** Funcional
- **Esfuerzo:** S
- **Ubicación:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/admin/metricas/route.ts#L54-L127)
- **Diagnóstico verificado:** En frontend/app/api/admin/metricas/route.ts y MetricasClient.tsx: (1) `export=csv_pages` consulta únicamente `analytics_daily_pages` sin incluir el tráfico del día actual (`analytics_events_raw`) ni respetar el parámetro `routeGroup` activo; (2) `export=csv_ledger` (L54-L61) y `ledgerRowsRes` (L326-L332) ignoran por completo el filtro `range`, exportando y listando siempre movimientos fuera del intervalo seleccionado.
- **Solución recomendada:** Aplicar filtro `routeGroup` y combinar `analytics_events_raw` de hoy en `export=csv_pages` (pasando `routeGroup` desde el enlace en `MetricasClient.tsx`), y filtrar tanto `ledgerRowsRes` como `export=csv_ledger` por el intervalo `range` activo (añadiendo paginación si hay >40 movimientos).

### `ADM-032` — [Severidad: P2] Cálculo de applyRatePct mezcla numerador filtrado por routeGroup con denominador global y suma de únicos diarios multi-día
- **Categoría:** Bug Lógico
- **Esfuerzo:** S
- **Ubicación:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/admin/metricas/route.ts#L427-L467)
- **Diagnóstico verificado:** En frontend/app/api/admin/metricas/route.ts, cuando se filtra por una sección (`routeGroup !== 'all'`), `totalApplyClicks` proviene de `dailySeries` filtrado por `routeGroup`, mientras que `jobViews` y `monetizationViews` (L432-L436) se consultan globalmente sin `routeGroup`, distorsionando `funnels.applyRatePct` (ej. filtrar por `editorial` divide clics editoriales entre todas las ofertas vistas). Además, `totalUniques` (L428) y `topPages` (L381) suman directamente `unique_visitors` diarios entre múltiples días, inflando los visitantes únicos en rangos >1 día.
- **Solución recomendada:** Calcular `applyRatePct` usando `apply_clicks` específicos de `route_group = 'job'` (independientes del filtro de sección o aplicando el filtro de forma coherente) y etiquetar explícitamente en API/CSV la métrica como suma de únicos diarios (o calcular `COUNT(DISTINCT visitor_day_hash)` cuando el rango cae dentro de la ventana de retención de `analytics_events_raw`).

### `ADM-033` — [Severidad: P2] Estado 2FA y anti-replay TOTP degradan silenciosamente a memoria local ante fallos de Redis
- **Categoría:** Seguridad/RGPD
- **Esfuerzo:** S
- **Ubicación:** [admin2fa.ts](file:///home/raul/proyecto_empleo/frontend/lib/admin2fa.ts#L218-L297)
- **Diagnóstico verificado:** En frontend/lib/admin2fa.ts, las funciones críticas `isChallengeUsed`, `incrementChallengeAttempts`, `claimChallengeUsed` y `claimTotpStep` capturan errores de Redis en `try/catch` y degradan silenciosamente a mapas locales en memoria (`localChallenges`, `localUsedTotpSteps`). En despliegues multi-worker o ante fallo puntual de Redis, un atacante puede reintentar códigos o rejugar el mismo código TOTP en otro worker.
- **Solución recomendada:** En producción (`NODE_ENV === 'production'` y `RATE_LIMIT_FAIL_CLOSED !== 'false'`), hacer fail-closed cuando Redis no responda en `claimChallengeUsed` y `claimTotpStep` (o respaldar `revoked_2fa_challenges` en MySQL), evitando que la verificación 2FA degrade a estado local no compartido.

### `ADM-034` — [Severidad: P2] classifyRouteGroup clasifica rutas pSEO en inglés (/en/trabajos/*) como 'other' en lugar de 'pseo_jobs'
- **Categoría:** Bug Lógico
- **Esfuerzo:** XS
- **Ubicación:** [metricsCollect.ts](file:///home/raul/proyecto_empleo/frontend/lib/metricsCollect.ts#L106-L114)
- **Diagnóstico verificado:** En frontend/lib/metricsCollect.ts, `classifyRouteGroup()` clasifica `/trabajo/`, `/trabajo-`, `/trabajos/` y `/empleo-tech/` bajo `pseo_jobs`, pero omite los prefijos en inglés (`/en/trabajos/`, `/en/trabajo-`) generados por el propio `middleware.ts` (L287-L296), provocando que todo el tráfico pSEO en inglés se registre como `other`.
- **Solución recomendada:** Normalizar un posible prefijo de idioma (`const unprefixed = path.replace(/^\/(en|ca|eu)(?=\/|$)/, '') || '/'`) antes de clasificar `pseo_jobs`, `salaries`, `glossary` y `job` en `classifyRouteGroup()`, añadiendo tests unitarios en `metricsCollect.test.ts`.
