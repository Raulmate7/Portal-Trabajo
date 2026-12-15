# Auditoría 10 — Admin, Métricas, Infraestructura, CI/CD y Testing (`M10-001`..`M10-050`)

- **Alcance:** Paneles administrativos (`/admin`, `/admin/metricas`), APIs de administración y salud (`/api/admin/auth`, `/api/admin/jobs`, `/api/admin/metricas`, `/api/admin/session-check`, `/api/health/*`), librerías de autenticación/2FA/moderación/notificaciones (`adminAuth.ts`, `admin2fa.ts`, `adminJobModeration.ts`, `adminPassword.ts`, `adminTokenPure.ts`, `telegramAdmin.ts`), telemetría sin cookies (`/api/metrics/*`, `metricsCollect.ts`, `analytics.ts`, `SiteMetricsTracker.tsx`, `ContentMetricsTracker.tsx`), suites de test (`frontend/tests/`, `backend/tests/`, `run_tests.py`, `pyrefly.toml`), CI/CD y despliegue (`ci.yml`, `deploy_server.yml`, `deploy.sh`, `deploy/nginx/`, `nginx.conf.template`, `scripts/`, `runtime_paths.py`, `docs/cerebro/`), y saneamiento de archivos históricos/obsoletos (`backend/*_bot.py`, `add_*.py`, `create_*.py`, `migrate_*.py`, `.htaccess`, `.vercelignore`, `docker-compose.yml`).
- **Modo:** `AUDIT ONLY` (solo lectura de código fuente).
- **Línea base verificada:** Excluye los hallazgos ya resueltos en `TASKS_PROGRESO.md` (`ADM-001`..`ADM-034`, `AGT-023`, `AGT-024`, `AGT-036`), señalando únicamente brechas nuevas, deuda estructural y regresiones parciales verificadas sobre la topología nativa en `ecosierraserver` (`i3-7100` 2C/4T, 16 GB RAM, NVMe, `cloudflared` → `nginx` → Next.js 15 + MySQL 8 + Redis 7 + `portal-agents.service`).

---

## Resumen Ejecutivo del Módulo

Tras auditar los archivos del bloque, el sistema cuenta con una base sólida de seguridad (2FA Telegram + TOTP RFC 6238, hashing `scrypt`, cookies `__Host-`, rate limiting en Redis con `MULTI/EXEC`, sandboxing `systemd` para `portal-agents` y backups cifrados con `age` hacia Cloudflare R2). Sin embargo, la auditoría profunda revela **cinco frentes críticos y de alto impacto**:

1. **Seguridad y fiabilidad del panel Admin (`/api/admin/auth`, `session-check`, `adminAuth.ts`, `PendingJobsModeration.tsx`):** `DELETE /api/admin/auth?scope=all` revoca todas las sesiones y dispositivos confiables sin verificar autenticación ni aplicar rate limit (`M10-001`); `/api/admin/session-check` carece de token interno compartido y su invocación desde `middleware.ts` cae abierta ante timeouts de 400 ms (`M10-002`); `adminAuth.ts` ejecuta múltiples consultas/escrituras MySQL por petición sin caché Redis (`M10-003`); y `PendingJobsModeration` pierde la página y búsqueda activas tras `router.refresh()` (`M10-004`).
2. **Precisión de telemetría propia y caché de `/admin/metricas`:** `POST /api/admin/metricas/ledger` no invalida la caché Redis de 30 s en `/api/admin/metricas` (`M10-006`); `prevViewsRes` ignora `routeGroup` y las consultas sobre `analytics_events_raw` mezclan `madridToday` con zona horaria MySQL (`M10-007`); `/api/health/deep` sigue omitiendo `legalConfigOk` en el cómputo de `healthy` (`M10-015`, implementación parcial de `ADM-017`); y `ContentMetricsTracker` solo escucha el primer `<article>` del DOM sin unificar `cta_click` con `analytics_events_raw` (`M10-016`).
3. **Testing y calidad continua:** `frontend/package.json` compila 5 listas cerradas en `/tmp` ignorando cualquier test nuevo (`M10-023`), no existe suite E2E con Playwright (`M10-024`), `ci.yml` omite `backend/tests/test_error_sentinel.py` (`M10-026`), `backend/run_tests.py` sigue ejecutando `test_migrations.py` legado (`M10-025`) y `pyrefly.toml` no está conectado a CI (`M10-028`).
4. **CI/CD, Nginx, `systemd` y backups R2 en `ecosierraserver`:** `deploy_server.yml` acepta HTTP `503` en `/api/health/deep` sin disparar auto-rollback y reconstruye desde cero en lugar de restaurar un snapshot `.next` (`M10-032`, `M10-033`); `deploy/nginx/proyecto_empleo.conf` carece del `gzip`, `limit_req` y caché `/_next/static/` presentes en `nginx.conf.template` (`M10-035`); `apply_medias_s3_server.sh` rompe permisos de grupo en `backend/.env` (`M10-037`); y `scripts/backup_mysql.sh` carece de `--events`, verificación `rclone check` y prueba automática de restauración (`M10-042`).
5. **Saneamiento de deuda técnica y artefactos retirados:** Persisten `.htaccess`, `.vercelignore`, `frontend/server.js` (`M10-046`), 22 scripts DDL/migración heredados en `backend/` (`M10-047`), scripts Supabase/Raiola y `analisis_archivos_obsoletos.md` (`M10-048`), y stubs rotos de bots sociales en `scripts/` (`M10-049`).

### Tabla Resumen del Módulo (50 Mejoras)

| Dimensión | Conteo | Distribución |
|---|---:|---|
| **Total de mejoras** | **50** | `M10-001` .. `M10-050` |
| **Por Prioridad** | **50** | `P0`: 6 · `P1`: 24 · `P2`: 18 · `P3`: 2 |
| **Por Esfuerzo** | **50** | `XS (<1h)`: 5 · `S (1-3h)`: 38 · `M (0.5-1d)`: 6 · `L (2-3d)`: 1 · `XL (4d+)`: 0 |
| **Foco principal** | **50** | Admin & Auth/2FA (14) · Métricas & Health (8) · Testing & QA (9) · CI/CD, Infra & Nginx (10) · Backups R2 & Runbooks (4) · Saneamiento Deuda (5) |

---

### [M10-001] Exigir sesión válida y rate limiting en `DELETE /api/admin/auth` (evitar revocación global no autenticada)
- **Prioridad:** `P0` | **Impacto:** `Seguridad/RGPD` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Hardening`
- **Archivos exactos:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/admin/auth/route.ts#L348-L401), [middleware.ts](file:///home/raul/proyecto_empleo/frontend/middleware.ts#L240-L289)
- **Situación actual (Evidencia verificada):** El manejador `DELETE` de `/api/admin/auth` procesa `revokeAll` (`?scope=all` o `body.revokeAll === true`) y ejecuta `await revokeAllAdminSessionsAsync()` (incrementando `admin_security_state.session_version`, actualizando `global_revoke_before` y revocando todos los registros de `admin_trusted_devices`) además de insertar en `admin_audit_logs` con `success: true`, sin verificar previamente `verifyAdminSessionTokenAsync(sessionToken)` ni aplicar `adminActionLimiter`. Aunque `middleware.ts` exige `Origin`/`Referer` coincidente con `allowedHosts`, cualquier cliente automatizado que envíe `Origin: https://portalempleoit.com` (cabecera trivialmente falsificable fuera del navegador) puede provocar denegación de servicio expulsando al administrador y saturando `admin_audit_logs`.
- **Propuesta de implementación:**
  1. Aplicar `adminActionLimiter.limitKeyAsync('admin_auth_delete:' + clientIp)` al inicio de `DELETE`.
  2. Exigir `verifyAdminSessionTokenAsync(sessionToken)` antes de ejecutar `revokeAllAdminSessionsAsync()` o registrar `admin_logout_all` / `admin_forget_device`. Si no hay sesión válida y se solicita `revokeAll` o `forgetDevice`, devolver `401 Unauthorized` y registrar `admin_logout_unauthorized`.
  3. Permitir únicamente limpiar cookies locales si la petición no incluye `scope=all` ni `forgetDevice=true` (o exigir siempre sesión activa cuando `scope=all`).
  4. Snippet ilustrativo:
     ```ts
     const ipLimit = await adminActionLimiter.limitKeyAsync(`admin_auth_delete:${clientIp}`);
     if (!ipLimit.success) {
       return NextResponse.json({ success: false, error: 'Demasiadas peticiones' }, { status: 429 });
     }
     const isValidSession = await verifyAdminSessionTokenAsync(sessionToken);
     if ((revokeAll || forgetDevice) && !isValidSession) {
       await recordAdminAuditLog({ eventType: 'admin_revoke_unauthorized', clientIp, userAgent: request.headers.get('user-agent'), success: false, details: 'Intento sin sesión' });
       return NextResponse.json({ success: false, error: 'No autorizado' }, { status: 401 });
     }
     ```
  5. Verificar con un test unitario/integración que `DELETE /api/admin/auth?scope=all` sin cookie `admin_session` válida responde `401` y no modifica `admin_security_state`.
- **KPI / Resultado esperado:** Eliminación total del vector de bloqueo administrativo no autenticado (DoS sobre sesiones y dispositivos de confianza) y prevención de contaminación de `admin_audit_logs`.

### [M10-002] Proteger `/api/admin/session-check` con secreto interno y eliminar fallback silencioso en `middleware.ts`
- **Prioridad:** `P0` | **Impacto:** `Seguridad/RGPD` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Hardening`
- **Archivos exactos:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/admin/session-check/route.ts#L11-L27), [middleware.ts](file:///home/raul/proyecto_empleo/frontend/middleware.ts#L336-L352), [proyecto_empleo.conf](file:///home/raul/proyecto_empleo/deploy/nginx/proyecto_empleo.conf#L48-L52)
- **Situación actual (Evidencia verificada):** `/api/admin/session-check` únicamente valida que la cabecera `host` comience por `127.0.0.1` o `localhost` (`proyecto_empleo.conf` admite `localhost 127.0.0.1` en `server_name`), sin secreto interno compartido ni restricción explícita de origen loopback. Paralelamente, `middleware.ts` realiza `fetch('http://127.0.0.1:${port}/api/admin/session-check', { signal: AbortSignal.timeout(400) })` y en el bloque `catch {}` continúa ejecutando `NextResponse.next()` sin diferenciar errores de timeout transitorio (bajo carga en el `i3-7100`) de un fallo prolongado, permitiendo temporalmente servir la cáscara RSC en rutas `/admin/*` tras una revocación global si Node tarda >400 ms.
- **Propuesta de implementación:**
  1. Exigir en `/api/admin/session-check` una cabecera interna firmada o derivada de `ADMIN_SESSION_SECRET` (`x-internal-session-check`), validada con `crypto.timingSafeEqual`, devolviendo `403` si falta o no coincide.
  2. Eliminar `localhost` y `127.0.0.1` del `server_name` público en `deploy/nginx/proyecto_empleo.conf` para que tráfico externo nunca alcance rutas internas simulando `Host: localhost`.
  3. Aumentar el timeout en `middleware.ts` a `800 ms` con caché corta en Edge por `jti` revocado o reintento único y registrar alerta si el endpoint interno falla repetidamente en producción.
  4. Verificar mediante `curl -i -H 'Host: localhost' http://127.0.0.1/api/admin/session-check` esperando `403`.
- **KPI / Resultado esperado:** Cierre del bypass potencial de `Host: localhost` y reducción de falsos open-fallbacks en la revocación inmediata de sesiones admin.

### [M10-003] Cachear `admin_security_state` y `revoked_admin_sessions` en Redis y reducir escrituras de `last_used_at`
- **Prioridad:** `P1` | **Impacto:** `Rendimiento` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [adminAuth.ts](file:///home/raul/proyecto_empleo/frontend/lib/adminAuth.ts#L38-L53), [adminAuth.ts](file:///home/raul/proyecto_empleo/frontend/lib/adminAuth.ts#L170-L190), [adminAuth.ts](file:///home/raul/proyecto_empleo/frontend/lib/adminAuth.ts#L285-L290)
- **Situación actual (Evidencia verificada):** Cada llamada a `verifyAdminSessionTokenAsync` lanza 2 consultas síncronas a MySQL (`SELECT session_version, global_revoke_before FROM admin_security_state` y `SELECT 1 FROM revoked_admin_sessions WHERE jti = $1`). A su vez, `verifyAdminTrustedDeviceTokenAsync` lanza 3 consultas incluyendo `UPDATE admin_trusted_devices SET last_used_at = NOW()` en **cada petición** (incluyendo cada `POST /api/metrics/collect` y `/api/metrics/content` cuando el administrador navega el portal público con cookie `admin_trusted_device`), generando escrituras InnoDB innecesarias sobre el NVMe y el pool de conexiones.
- **Propuesta de implementación:**
  1. Cachear `admin_security_state` en Redis (`admin:sec_state`, TTL `60s`) y la existencia/revocación de `jti` (`admin:revoked_jti:<jti>`, TTL `8h`), invalidando activamente `admin:sec_state` en `revokeAllAdminSessionsAsync` y escribiendo `admin:revoked_jti:<jti>` en `revokeAdminSessionAsync`.
  2. Cachear en Redis (`admin:trusted:<deviceId>`, TTL `120s`) el estado de `admin_trusted_devices` e invalidarlo en `revokeAdminTrustedDeviceAsync` y `revokeAllAdminSessionsAsync`.
  3. Actualizar `admin_trusted_devices.last_used_at` únicamente si `last_used_at` tiene más de 60 minutos de antigüedad (o usando un `SET NX EX 3600` en Redis).
  4. Verificar midiendo consultas SQL en `/admin/metricas` y `/api/metrics/collect` con cookie de confianza activa.
- **KPI / Resultado esperado:** Reducción de ~80–95 % en lecturas/escrituras MySQL de autenticación admin por petición y menor latencia en `middleware.ts` + rutas `/api/admin/*`.

### [M10-004] Preservar página y filtro de búsqueda en `PendingJobsModeration` tras aprobar o rechazar una oferta
- **Prioridad:** `P1` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [PendingJobsModeration.tsx](file:///home/raul/proyecto_empleo/frontend/app/admin/PendingJobsModeration.tsx#L31-L39), [PendingJobsModeration.tsx](file:///home/raul/proyecto_empleo/frontend/app/admin/PendingJobsModeration.tsx#L65-L98), [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/admin/page.tsx#L80-L96)
- **Situación actual (Evidencia verificada):** En `PendingJobsModeration.tsx`, `handleAction` ejecuta `router.refresh()` tras aprobar o rechazar una oferta. Esto vuelve a ejecutar el Server Component `AdminPage`, el cual consulta siempre los primeros 50 registros sin filtro `q` (`ORDER BY created_at DESC LIMIT 50`) y pasa un nuevo `initialJobs` a `PendingJobsModeration`. El `useEffect(() => { setJobs(initialJobs); }, [initialJobs])` sobrescribe entonces el listado en pantalla devolviendo al administrador a la página 1 sin filtro aunque estuviera en `page > 1` o filtrando por `searchQuery`, dejando el estado `page` y `searchQuery` desincronizado respecto a los ítems mostrados.
- **Propuesta de implementación:**
  1. Eliminar la sobrescritura ciega de `jobs` en `useEffect` cuando `page > 1 || searchQuery.trim() !== ''`.
  2. Tras `handleAction` exitoso, si `page > 1 || searchQuery.trim() !== ''`, invocar `await fetchPage(targetPage, searchQuery)` en lugar de depender de `initialJobs`; si está en página 1 sin búsqueda, mantener la actualización optimista local y actualizar solo los contadores globales sin resetear el scroll.
  3. Usar un `AbortController` en `fetchPage` para cancelar búsquedas rápidas solapadas.
  4. Verificar manualmente navegando a página 2 o buscando un término en `/admin`, aprobando una oferta y confirmando que el listado mantiene el filtro y página activos.
- **KPI / Resultado esperado:** Flujo continuo de moderación sin pérdida de contexto ni saltos inesperados a página 1 al gestionar colas >50 vacantes.

### [M10-005] Añadir motivo de rechazo editable, contexto IA (`moderation_status` / `moderation_notes`) y acciones en lote en `/admin`
- **Prioridad:** `P1` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** [PendingJobsModeration.tsx](file:///home/raul/proyecto_empleo/frontend/app/admin/PendingJobsModeration.tsx#L148-L216), [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/admin/jobs/route.ts#L43-L108), [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/admin/page.tsx#L80-L96)
- **Situación actual (Evidencia verificada):** Ni `AdminPage` ni `GET /api/admin/jobs` seleccionan `moderation_status` (`pending_ai` vs `flagged_ai`), `moderation_notes`, `category` ni `company_email` en la lista de moderación, por lo que el administrador no ve por qué el agente IA marcó la oferta como `flagged_ai`. Además, `POST /api/admin/jobs` ignora cualquier motivo personalizado y escribe siempre la nota fija `'Descartada desde /admin'`, y la UI solo permite moderar una oferta por clic.
- **Propuesta de implementación:**
  1. Incluir `moderation_status`, `moderation_notes` y `category` en los `SELECT` de `page.tsx` y `GET /api/admin/jobs` (y mostrar un badge diferenciando `pending_ai` de `flagged_ai` junto al motivo IA).
  2. Permitir campo opcional `reason` (validado Zod máx. 240 chars) en `POST /api/admin/jobs` para persistir el motivo real en `jobs.moderation_notes` y poder reutilizarlo en notificaciones futuras al empleador.
  3. Añadir selección múltiple (checkboxes) y endpoint/modo lote (`jobIds: string[]`, máx. 25 por petición) usando `moderateAdminJob` en bucle controlado para limpiar spam rápidamente.
  4. Verificar con tests de validación Zod en `POST /api/admin/jobs` y prueba visual de badges en `/admin`.
- **KPI / Resultado esperado:** Reducción de >50 % en tiempo de moderación manual y trazabilidad clara de falsos positivos de IA.

### [M10-006] Invalidar caché Redis `admin:metricas:v2:*` al registrar apuntes manuales y corregir embudo de pagos
- **Prioridad:** `P1` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/admin/metricas/ledger/route.ts#L58-L78), [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/admin/metricas/route.ts#L179-L195), [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/admin/metricas/route.ts#L548-L555), [MetricasClient.tsx](file:///home/raul/proyecto_empleo/frontend/app/admin/metricas/MetricasClient.tsx#L165-L167), [MetricasClient.tsx](file:///home/raul/proyecto_empleo/frontend/app/admin/metricas/MetricasClient.tsx#L539-L543)
- **Situación actual (Evidencia verificada):** Cuando el administrador guarda un apunte en `POST /api/admin/metricas/ledger`, `MetricasClient.tsx` llama inmediatamente a `await loadData()`. Sin embargo, `ledger/route.ts` no invalida las claves Redis `admin:metricas:v2:${madridToday}:*`, por lo que `GET /api/admin/metricas` responde con `X-Metrics-Cache: HIT` durante 30 segundos mostrando datos antiguos en la tabla y KPIs. Adicionalmente, `MetricasClient.tsx` etiqueta el campo `checkoutStarts` como `"Checkouts hoy:"` aunque esté seleccionado `7d`/`14d`/`30d`/`90d`, y `funnels.paidOrders` usa `lSum.succeeded_count` (mezclando apuntes manuales de AdSense/afiliados con órdenes pagadas de checkout).
- **Propuesta de implementación:**
  1. Tras `recordPaymentLedgerEntry` en `ledger/route.ts`, borrar de Redis todas las combinaciones activas `admin:metricas:v2:${madridToday}:*` (mediante `DEL` explícito sobre los 5 rangos × `VALID_GROUPS` o `SCAN` acotado, sin `KEYS *`), o añadir `?fresh=1` en `loadData()` post-mutación.
  2. Separar `paidOrders` en `funnels` filtrando `provider = 'stripe'` (o líneas de producto de checkout `sponsored_job`, `newsletter_sponsor`, `market_report`, `premium_candidate`) en lugar de sumar AdSense.
  3. Cambiar el texto de `MetricasClient.tsx` a `Checkouts (${range}):` para mantener coherencia con el rango seleccionado.
  4. Verificar enviando un apunte manual y confirmando que el recálculo inmediato devuelve `X-Metrics-Cache: MISS` y refleja el nuevo importe.
- **KPI / Resultado esperado:** Cero desfase visual tras registrar ingresos manuales y embudo de checkout B2B/B2C sin contaminación de AdSense.

### [M10-007] Filtrar `prevViewsRes` por `routeGroup` y alinear límites horarios `Europe/Madrid` en `analytics_events_raw`
- **Prioridad:** `P1` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/admin/metricas/route.ts#L123-L133), [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/admin/metricas/route.ts#L240-L293), [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/admin/metricas/route.ts#L306-L384)
- **Situación actual (Evidencia verificada):** En `/api/admin/metricas`, la consulta `prevViewsRes` (usada para calcular `viewsDeltaPct` en el KPI principal) consulta `analytics_daily_pages` sin aplicar `route_group = $...` cuando el administrador filtra por una sección (`job`, `editorial`, `pseo_jobs`, etc.), comparando vistas filtradas de una sección contra vistas globales del periodo anterior. Asimismo, las 7 consultas sobre eventos de hoy en `analytics_events_raw` filtran `WHERE created_at >= $1` pasando `madridToday` (`YYYY-MM-DD`): si la sesión MySQL opera en `UTC` (`TIMESTAMP` almacenado en UTC), `created_at >= '2026-12-15'` equivale a `00:00 UTC` (`01:00`/`02:00` en Madrid), excluyendo o duplicando eventos entre medianoche Madrid y medianoche UTC frente a `analytics_daily_pages`.
- **Propuesta de implementación:**
  1. Aplicar `${routeGroup === 'all' ? '' : ' AND route_group = $...'}` a `prevViewsRes` tanto para `days === 0` como para `days > 0`.
  2. Calcular en TypeScript (`metricsCollect.ts`) el inicio exacto del día actual en `Europe/Madrid` convertido a UTC (`YYYY-MM-DD HH:MM:SS` en UTC o `CONVERT_TZ($1, 'Europe/Madrid', '+00:00')` / offset calculado con `Intl.DateTimeFormat`) y pasarlo como límite `created_at >= ?` en todas las consultas sobre `analytics_events_raw` y `payments_ledger`.
  3. Verificar con tests unitarios de conversión de medianoche `Europe/Madrid` en horario de invierno (`+01:00`) y verano (`+02:00`) y filtrando `routeGroup=editorial` en `/api/admin/metricas`.
- **KPI / Resultado esperado:** Porcentajes de variación (`viewsDeltaPct`) exactos por sección y cuadre al 100 % entre tráfico en vivo de hoy y agregación diaria de `metrics_rollup`.

### [M10-008] Mejorar accesibilidad, gestión de Turnstile y reenvío 2FA en `AdminLoginForm.tsx`
- **Prioridad:** `P1` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `UX Polish`
- **Archivos exactos:** [AdminLoginForm.tsx](file:///home/raul/proyecto_empleo/frontend/app/admin/AdminLoginForm.tsx#L28-L35), [AdminLoginForm.tsx](file:///home/raul/proyecto_empleo/frontend/app/admin/AdminLoginForm.tsx#L69-L73), [AdminLoginForm.tsx](file:///home/raul/proyecto_empleo/frontend/app/admin/AdminLoginForm.tsx#L208-L223), [AdminLoginForm.tsx](file:///home/raul/proyecto_empleo/frontend/app/admin/AdminLoginForm.tsx#L297-L305)
- **Situación actual (Evidencia verificada):** En `AdminLoginForm.tsx`, la referencia `step2HeadingRef` se declara y se asigna al `<h1>` del paso 2 (`tabIndex={-1}`) pero nunca recibe foco; la condición `if (data.requiresTurnstile || !res.ok)` activa el widget Turnstile incluso ante errores `503` (configuración faltante) o `429` (bloqueo temporal); el botón `Continuar →` no se deshabilita cuando `requiresTurnstile && !turnstileToken`, permitiendo enviar el formulario sin token y consumir un intento adicional de `adminAuthLimiter`; y si el código Telegram tarda o caduca, el botón `← Volver a introducir contraseña` obliga a reescribir la clave en vez de ofrecer un enlace claro con cuenta atrás de caducidad (5 min) y respaldo TOTP visible.
- **Propuesta de implementación:**
  1. Deshabilitar el submit en paso 1 mientras `loading || (requiresTurnstile && !turnstileToken)` mostrando aviso visual bajo Turnstile si falta completarlo.
  2. Activar `requiresTurnstile` únicamente cuando `data.requiresTurnstile === true || res.status === 401`, no en `503`/`429`.
  3. Añadir temporizador visible (5:00 → 0:00) en el paso 2 usando `expiresInSec` devuelto por `/api/admin/auth` y un aviso explícito al alcanzar `0:00` para evitar enviar un token ya caducado.
  4. Verificar con test de flujo y teclado (`Tab`/lectores de pantalla) entre paso 1 y paso 2.
- **KPI / Resultado esperado:** Menor fricción de acceso en móvil y cero consumo accidental de cuota `adminAuthLimiter` por envíos sin Turnstile resuelto.

### [M10-009] Cerrar reto 2FA ante `totp_replayed` en el 3.º intento y persistir estado inicial en Redis
- **Prioridad:** `P1` | **Impacto:** `Seguridad/RGPD` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Hardening`
- **Archivos exactos:** [admin2fa.ts](file:///home/raul/proyecto_empleo/frontend/lib/admin2fa.ts#L21-L32), [admin2fa.ts](file:///home/raul/proyecto_empleo/frontend/lib/admin2fa.ts#L385-L426)
- **Situación actual (Evidencia verificada):** En `verifyAdmin2faChallenge`, cuando un usuario introduce en su **tercer intento** (`attempts === MAX_CHALLENGE_ATTEMPTS`) un código TOTP ya consumido en la misma ventana (`!stepClaimed`), la rama `if (!stepClaimed)` retorna `{ valid: false, reason: 'totp_replayed', attemptsRemaining: 0 }` sin invocar `await claimChallengeUsed(challengeId, expiresAt)`, a diferencia de la rama `if (!matchedMethod)` unas líneas más abajo. Como resultado, el reto permanece no marcado como `used` en Redis hasta una cuarta petición. Además, `cleanupLocalMaps` solo purga entradas caducadas cuando `localChallenges.size > 1000`.
- **Propuesta de implementación:**
  1. Invocar `if (attempts >= MAX_CHALLENGE_ATTEMPTS) await claimChallengeUsed(challengeId, expiresAt);` dentro de la rama `totp_replayed` y devolver `attemptsRemaining: 0`.
  2. Si se supera `MAX_CHALLENGE_ATTEMPTS` en el check `attempts >= MAX_CHALLENGE_ATTEMPTS`, marcar el reto como bloqueado de forma determinista y sincronizar `remaining === 0` en Redis.
  3. Añadir test específico en `frontend/tests/admin2fa.test.ts` reproduciendo 2 fallos + 1 `totp_replayed` y verificando que una 4.ª llamada con el OTP bueno devuelve `already_used`.
- **KPI / Resultado esperado:** Cierre estricto del límite de 3 intentos incluso ante mezcla de fallos y códigos TOTP repetidos.

### [M10-010] Panel de gestión de dispositivos confiables (`admin_trusted_devices`) y auditoría de accesos en `/admin`
- **Prioridad:** `P1` | **Impacto:** `Seguridad/RGPD` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/admin/page.tsx#L122-L185), [adminAuth.ts](file:///home/raul/proyecto_empleo/frontend/lib/adminAuth.ts#L217-L236), [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/admin/auth/route.ts#L348-L401)
- **Situación actual (Evidencia verificada):** `admin_trusted_devices` y `admin_audit_logs` ya registran todos los dispositivos confiables (30 días), huellas de User-Agent, última actividad y eventos de login fallido/exitoso, pero no existe ninguna vista ni endpoint para que el administrador inspeccione qué dispositivos están activos, cuándo se usaron por última vez o revoque un dispositivo específico sin tener que usar `Revocar todo`.
- **Propuesta de implementación:**
  1. Añadir en `GET /api/admin/auth` (protegido por `verifyAdminSessionTokenAsync` + `adminActionLimiter`) el listado de dispositivos activos (`device_id` truncado a prefijo seguro, `issued_at`, `last_used_at`, `expires_at`) y los últimos 15 eventos de `admin_audit_logs` (sin exponer `ip_hash` completo).
  2. Añadir soporte `DELETE /api/admin/auth?deviceId=<prefix_or_id>` para revocar un dispositivo concreto (`UPDATE admin_trusted_devices SET revoked = TRUE WHERE device_id = $1`).
  3. Renderizar una tarjeta colapsable «Seguridad de Acceso y Dispositivos» en `frontend/app/admin/page.tsx` con botón de revocación individual.
  4. Verificar con test de autorización `401` sin cookie y prueba de revocación unitaria.
- **KPI / Resultado esperado:** Visibilidad inmediata ante intentos anómalos de acceso y revocación quirúrgica de sesiones/dispositivos comprometidos.

### [M10-011] Paralelizar consultas en `/admin/page.tsx`, visibilizar errores de BD y adaptar `newsletterSponsors` a móvil
- **Prioridad:** `P2` | **Impacto:** `Rendimiento` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/admin/page.tsx#L15-L107), [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/admin/page.tsx#L295-L341)
- **Situación actual (Evidencia verificada):** `AdminPage` ejecuta 9 consultas `await client.query(...)` de forma estrictamente secuencial y carece de `export const dynamic = 'force-dynamic'`. Además, silencia errores de `newsletter_sponsors` (`catch {}`) y en el `catch` global muestra todas las tarjetas KPI con `0` sin ningún indicador de error de base de datos, pudiendo hacer creer al administrador que desaparecieron todos los suscriptores o vacantes. Por último, la tabla `Patrocinios de Newsletter Recientes` no tiene vista *card-stack* móvil (`sm:hidden`) como sí tiene `Patrocinios Recientes`.
- **Propuesta de implementación:**
  1. Declarar `export const dynamic = 'force-dynamic'` y agrupar las consultas de lectura en un único `Promise.allSettled([...])`, capturando fallos parciales en un flag `dbWarning`.
  2. Mostrar un banner `role="alert"` si alguna consulta falló en lugar de renderizar silenciosamente `0`.
  3. Añadir bloque `sm:hidden` de tarjetas para `newsletterSponsors` consistente con `sponsoredJobs` (`min-h-[44px]` en acciones).
  4. Verificar compilando con `npm run build` y midiendo TTFB de `/admin` antes y después.
- **KPI / Resultado esperado:** Reducción de latencia SSR de `/admin` en ~50–65 % y ausencia de falsos ceros ante incidencias transitorias de MySQL.

### [M10-012] Mejorar exportaciones CSV en `/admin/metricas`: manejo de errores 401/429, columna `nota` y aviso de truncado
- **Prioridad:** `P2` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `UX Polish`
- **Archivos exactos:** [MetricasClient.tsx](file:///home/raul/proyecto_empleo/frontend/app/admin/metricas/MetricasClient.tsx#L433-L438), [MetricasClient.tsx](file:///home/raul/proyecto_empleo/frontend/app/admin/metricas/MetricasClient.tsx#L637-L642), [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/admin/metricas/route.ts#L59-L176)
- **Situación actual (Evidencia verificada):** Los botones `Exportar CSV` y `Exportar CSV Fiscal` son enlaces `<a href="...">` directos: si la cookie `admin_session` caducó (`401`) o saltó el rate limiter (`429`), el navegador abandona la SPA y muestra un JSON crudo de error. Además, `csv_ledger` aplica `LIMIT 2000` silenciosamente sin avisar al usuario si existen más registros en el trimestre, y omite la nota contable guardada en `metadata_json` (`$.note`).
- **Propuesta de implementación:**
  1. Reemplazar los `<a href>` por un handler `downloadCsv(exportType)` que ejecute `fetch`, verifique `res.ok` (mostrando `toast` o redirigiendo a `/admin` en `401`) y descargue el `Blob`.
  2. Incluir la columna `nota` (`JSON_UNQUOTE(JSON_EXTRACT(metadata_json, '$.note'))`) en `csv_ledger` protegida con `escapeCsvCell`, y devolver la cabecera `X-Export-Truncated: true` si `rows.length === 2000` (o aumentar/paginar por trimestre).
  3. Mostrar un aviso en `toast` si `X-Export-Truncated === 'true'`.
  4. Verificar descargando ambos CSV desde `/admin/metricas` y probando respuesta simulada `401`.
- **KPI / Resultado esperado:** Exportaciones fiscales más completas (con concepto/nota contable) y cero pantallas rotas por sesiones expiradas.

### [M10-013] Añadir generador CLI de secreto `ADMIN_TOTP_SECRET` y URI `otpauth://` en `scripts/`
- **Prioridad:** `P2` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** [hash-admin-password.mjs](file:///home/raul/proyecto_empleo/scripts/hash-admin-password.mjs#L1-L20), [admin2fa.ts](file:///home/raul/proyecto_empleo/frontend/lib/admin2fa.ts#L116-L134)
- **Situación actual (Evidencia verificada):** Existe `scripts/hash-admin-password.mjs` para generar de forma segura `ADMIN_PASSWORD_HASH` con `scrypt`, pero `ADMIN_TOTP_SECRET` (necesario como respaldo cuando Telegram falla en `get2faCapabilities()`) no dispone de ninguna utilidad CLI oficial para generar 20 bytes aleatorios en Base32 RFC 4648 ni imprimir la URI `otpauth://totp/PortalEmpleoIT:admin?...` verificable.
- **Propuesta de implementación:**
  1. Crear `scripts/generate-admin-totp.mjs` usando únicamente `node:crypto` (cero dependencias externas) que genere 20 bytes criptográficos en Base32 sin padding, imprima `ADMIN_TOTP_SECRET=...` y la URI `otpauth://totp/PortalEmpleoIT:admin?secret=...&issuer=PortalEmpleoIT&algorithm=SHA1&digits=6&period=30`, más verificación interactiva del primer código usando la misma lógica de `admin2fa.ts`.
  2. Documentar su uso en el runbook de rotación de secretos.
  3. Verificar probando el secreto generado contra `verifyTotpCode` en `frontend/tests/admin2fa.test.ts`.
- **KPI / Resultado esperado:** Provisión y rotación del respaldo TOTP en <2 minutos sin errores de formato Base32 ni dependencia de herramientas externas.

### [M10-014] No limpiar `telegram_message_id` en `frontend/lib/telegramAdmin.ts` cuando `deleteTelegramAdminMessage` falla
- **Prioridad:** `P2` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [telegramAdmin.ts](file:///home/raul/proyecto_empleo/frontend/lib/telegramAdmin.ts#L154-L162)
- **Situación actual (Evidencia verificada):** En `cleanupResolvedTelegramMessages` de `frontend/lib/telegramAdmin.ts`, la línea 154 ejecuta `await deleteTelegramAdminMessage(chatId, msgId);` ignorando el valor booleano devuelto (`false` si Telegram devuelve error o timeout de 4.5 s), incrementando igualmente `deleted += 1` y borrando `telegram_message_id = NULL` en `agent_events`. Esto reproduce en TypeScript exactamente el bug ya corregido en Python por `AGT-027` (`backend/agents/db.py`), dejando mensajes huérfanos en el chat de administración sin posibilidad de reintento.
- **Propuesta de implementación:**
  1. Capturar `const ok = await deleteTelegramAdminMessage(chatId, msgId);` y solo incrementar `deleted` y ejecutar el `UPDATE agent_events SET telegram_message_id = NULL` cuando `ok === true`.
  2. Manejar en `deleteTelegramAdminMessage` la respuesta `400 Bad Request` (`message to delete not found` / `message can't be deleted`) como limpieza terminal aceptable para no bloquear mensajes antiguos >48 h, pero mantener `telegram_message_id` ante errores de red/5xx/429.
  3. Añadir test unitario en `frontend/tests/` simulando fallo `500` de Telegram y comprobando que no se ejecuta el `UPDATE` destructivo.
- **KPI / Resultado esperado:** Paridad completa con el backend Python (`AGT-027`) y eliminación de alertas huérfanas en el grupo Telegram admin tras incidencias transitorias de red.

### [M10-015] Incluir `legalConfigOk` en el cómputo de `healthy` de `/api/health/deep` (cierre completo de `ADM-017`)
- **Prioridad:** `P0` | **Impacto:** `Seguridad/RGPD` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/health/deep/route.ts#L84-L106)
- **Situación actual (Evidencia verificada):** Al inspeccionar `frontend/app/api/health/deep/route.ts`, se verifica que aunque `ADM-017` fue marcado como cerrado, `legalConfigOk` se calcula en la línea 84 y se incluye en el JSON de respuesta (línea 102), pero **no forma parte** de la variable `healthy` en las líneas 85–90 (`dbLatencyMs < 2000 && activeJobs > 0 && isFresh && (!stripeEnabled || (stripeConfigOk && b2bTaxConfigOk)) && redisOk`). Si en producción falta un dato obligatorio del titular RGPD/LSSI (`LEGAL_CONFIG`), `/api/health/deep` sigue devolviendo HTTP `200` con `status: "ok"`.
- **Propuesta de implementación:**
  1. Incorporar `(!isProd || legalConfigOk)` dentro de la expresión booleana `healthy` en `frontend/app/api/health/deep/route.ts` para que en producción devuelva HTTP `503` (`status: 'degraded'`) si la configuración legal está incompleta.
  2. Separar explícitamente en el JSON un campo `degraded_reasons: string[]` para diagnóstico inmediato en CI/CD y `error_sentinel`.
  3. Verificar añadiendo test unitario de contrato sobre `api/health/deep` simulando `isLegalConfigComplete() === false` con `NODE_ENV=production`.
- **KPI / Resultado esperado:** Garantía real de cumplimiento LSSI-CE/RGPD antes de dar por sano un despliegue en `ecosierraserver`.

### [M10-016] Delegar clics de CTA en `ContentMetricsTracker.tsx` sobre todos los enlaces del artículo y unificar con `analytics_events_raw`
- **Prioridad:** `P1` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [ContentMetricsTracker.tsx](file:///home/raul/proyecto_empleo/frontend/components/ContentMetricsTracker.tsx#L37-L90), [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/metrics/content/route.ts#L112-L125)
- **Situación actual (Evidencia verificada):** `ContentMetricsTracker.tsx` ejecuta `document.querySelector('article')` y registra el listener únicamente sobre el **primer** `<article>` del DOM, perdiendo clics en CTAs situados en bloques de ofertas relacionadas o barras laterales fuera del primer `<article>`. Además, solo reconoce `/trabajos/` y `/en/trabajos/` (omitiendo `/ca/` y `/eu/` en rutas localizadas de ofertas/salarios), usa `Blob(..., { type: 'application/json' })` en `sendBeacon`, y el endpoint `/api/metrics/content` actualiza únicamente `blog_posts` y `blog_post_metrics_daily` sin emitir evento `cta_click` en `analytics_events_raw`, provocando divergencia entre «Artículos + GSC» y «Páginas Más Vistas» en `/admin/metricas`.
- **Propuesta de implementación:**
  1. Adjuntar el listener a `document` (o al contenedor `[data-article-root]`) filtrando enlaces internos hacia `/job/`, `/trabajos/`, `/salarios`, `/trabajo-`, `/empleo-tech/` con o sin prefijo `/(en|ca|eu)/`.
  2. Unificar el envío usando `text/plain;charset=UTF-8` en `sendBeacon` y registrar además el `cta_click` en `analytics_events_raw` (o emitir `trackPortalMetric({ eventType: 'cta_click', entitySlug: slug })` para evitar doble petición).
  3. Verificar haciendo clic en un CTA del pie de artículo y comprobando incremento en `blog_post_metrics_daily` y en la serie `analytics_events_raw`.
- **KPI / Resultado esperado:** Captura fiel del 100 % de clics CTA editoriales en los 4 idiomas y coherencia numérica en `/admin/metricas`.

### [M10-017] Preservar atribución `utm_source`/`utm_medium` en sesión de pestaña y evitar pérdida de pageviews con querystring en `SiteMetricsTracker.tsx`
- **Prioridad:** `P1` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [SiteMetricsTracker.tsx](file:///home/raul/proyecto_empleo/frontend/components/SiteMetricsTracker.tsx#L7-L53), [analytics.ts](file:///home/raul/proyecto_empleo/frontend/lib/analytics.ts#L50-L71)
- **Situación actual (Evidencia verificada):** En `SiteMetricsTracker.tsx`, `utmSource` y `utmMedium` se leen únicamente de `useSearchParams()` en la URL actual: cuando un visitante aterriza desde Google/LinkedIn/newsletter (`/?utm_source=newsletter`) y hace clic hacia una oferta (`/job/...`), los parámetros UTM desaparecen de la URL y los eventos posteriores (`pageview` de la oferta, `apply_click`, `checkout_start`) pierden la fuente UTM salvo por `document.referrer` (que en navegación SPA interna es vacío o propio). Además, `analytics.ts` no valida la longitud máxima de 4096 bytes antes de llamar a `navigator.sendBeacon` (límite en `/api/metrics/collect`).
- **Propuesta de implementación:**
  1. Guardar el primer `utm_source` y `utm_medium` válidos de la sesión en `sessionStorage` (`portal:utm`, sin cookies ni PII y caducado al cerrar pestaña) y reutilizarlos como fallback en `trackPortalMetric` para atribuir `apply_click` y `checkout_start` dentro de la misma visita.
  2. Respetar explícitamente `navigator.globalPrivacyControl === true` si se desea reforzar la postura pro-privacidad en `SiteMetricsTracker`, o documentar la exención técnica sin cookies ni cross-site tracking.
  3. Acotar el JSON serializado en `trackPortalMetric` a `< 4000` bytes truncando `referrer`/`path` si excedieran el umbral.
  4. Verificar navegando desde `/?utm_source=linkedin&utm_medium=social` hacia `/job/...` y comprobando en `analytics_events_raw` que la vista y el `apply_click` conservan `utm_source = 'linkedin'`.
- **KPI / Resultado esperado:** Atribución real de conversión (de campaña/red social a `apply_click` y `checkout_start`) sin usar cookies ni fingerprinting.

### [M10-018] Desacoplar `UPDATE jobs.impressions_count` del camino síncrono de `POST /api/metrics/collect` mediante Redis
- **Prioridad:** `P1` | **Impacto:** `Rendimiento` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/metrics/collect/route.ts#L162-L204)
- **Situación actual (Evidencia verificada):** Ante cada `pageview` válido de una ficha `/job/[id]`, `POST /api/metrics/collect` ejecuta un `INSERT INTO analytics_events_raw` y acto seguido un `UPDATE jobs SET impressions_count = COALESCE(impressions_count, 0) + 1 WHERE id = $1` en la misma petición HTTP. En picos de tráfico o campañas virales hacia una oferta concreta, múltiples actualizaciones concurrentes sobre la misma fila de `jobs` compiten por locks de fila InnoDB en MySQL 8 (en un `i3-7100` con 2 núcleos) y consumen conexiones del pool web.
- **Propuesta de implementación:**
  1. Cuando `REDIS_URL` esté disponible, acumular impresiones de ofertas mediante `HINCRBY analytics:job_impressions <jobId> 1` dentro del mismo pipelining de Redis ya ejecutado en las líneas 199–202 (cero latencia adicional de MySQL).
  2. Volcar el hash `analytics:job_impressions` en lotes desde `metrics_rollup.py` (o cada 5 minutos con `RENAME` atómico + `UPDATE jobs ... CASE`) y conservar el `UPDATE` directo solo como fallback si Redis no responde.
  3. Verificar ejecutando carga concurrente sobre `/api/metrics/collect` para un mismo `jobId` y comprobando que solo hay un `INSERT` + comando Redis en la ruta crítica.
- **KPI / Resultado esperado:** Reducción de contención InnoDB sobre `jobs` en picos de tráfico y menor p95 en `POST /api/metrics/collect`.

### [M10-019] Evitar divergencia de `visitor_day_hash` entre workers y corregir `isSameSiteBrowserOrigin` en `metricsCollect.ts`
- **Prioridad:** `P1` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Hardening`
- **Archivos exactos:** [metricsCollect.ts](file:///home/raul/proyecto_empleo/frontend/lib/metricsCollect.ts#L45-L63), [metricsCollect.ts](file:///home/raul/proyecto_empleo/frontend/lib/metricsCollect.ts#L155-L173)
- **Situación actual (Evidencia verificada):** En `computeDailyVisitorHash`, si `IP_HASH_SECRET` y `ADMIN_SESSION_SECRET` no están presentes en un entorno o proceso aislado, se genera `crypto.randomBytes(16)` en memoria RAM local del worker: ante reinicios o múltiples instancias, el hash diario del mismo visitante cambia a mitad del día, inflando `unique_visitors` y rompiendo la deduplicación. Por otro lado, `isSameSiteBrowserOrigin` (línea 165) acepta cualquier `originHost.endsWith('.portalempleoit.com')` independientemente de `reqHost`, y lee `request.headers.get('host')` antes que `x-forwarded-host` si existiera proxy intermedio.
- **Propuesta de implementación:**
  1. Exigir `IP_HASH_SECRET` o `ADMIN_SESSION_SECRET` en producción (fallando con aviso explícito en logs si falta en `NODE_ENV=production`) y, en entornos sin secreto, compartir la sal efímera del día en Redis (`SET analytics:daily_salt:${dateKey} <rand> EX 90000 NX` + `GET`) para mantener consistencia entre procesos sin persistir en MySQL.
  2. En `isSameSiteBrowserOrigin`, comparar `originHost === reqHost` o permitir `.portalempleoit.com` únicamente cuando `reqHost` también pertenezca a `portalempleoit.com` (evitando aceptar orígenes de subdominio en staging/localhost).
  3. Añadir test en `frontend/tests/metricsCollect.test.ts` validando subdominios frente a `reqHost = localhost:3000`.
- **KPI / Resultado esperado:** Conteo consistente de visitantes únicos ante reinicios de `portal-web.service` y validación de origen más estricta.

### [M10-020] Ampliar `classifyRouteGroup` y `VALID_GROUPS` para cubrir `/empresas/*`, listados curados y herramientas
- **Prioridad:** `P2` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [metricsCollect.ts](file:///home/raul/proyecto_empleo/frontend/lib/metricsCollect.ts#L24-L31), [metricsCollect.ts](file:///home/raul/proyecto_empleo/frontend/lib/metricsCollect.ts#L86-L142), [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/admin/metricas/route.ts#L20-L31), [MetricasClient.tsx](file:///home/raul/proyecto_empleo/frontend/app/admin/metricas/MetricasClient.tsx#L70-L79)
- **Situación actual (Evidencia verificada):** Páginas clave de captación SEO y retención como `/empresas/[slug]`, `/empresas-remotas/*`, `/ofertas-hoy`, `/mejores-ofertas-semana`, `/empleo-del-dia`, `/empleadores/*` y `/herramientas/*` caen actualmente en el cajón genérico `'other'` de `classifyRouteGroup` (línea 141). Además, `ROUTE_GROUP_OPTIONS` en `MetricasClient.tsx` ni siquiera ofrece `'home'` ni `'other'` en el `<select>`, aunque `VALID_GROUPS` de la API sí los acepta, impidiendo filtrar el tráfico de portada o detectar rutas mal clasificadas desde la UI.
- **Propuesta de implementación:**
  1. Clasificar `/ofertas-hoy`, `/mejores-ofertas-semana`, `/empleo-del-dia`, `/empresas-remotas/*` y `/empleadores/*` bajo `'pseo_jobs'` (o nuevo grupo `'companies'` para `/empresas*`), y `/herramientas/*` bajo `'resources'`.
  2. Añadir `'home'`, `'companies'` (si se crea) y `'other'` a `ROUTE_GROUP_OPTIONS` en `MetricasClient.tsx` y mantener sincronizado `VALID_GROUPS` en `/api/admin/metricas/route.ts`.
  3. Añadir aserciones en `frontend/tests/metricsCollect.test.ts` cubriendo `/empresas/vercel`, `/en/ofertas-hoy` y `/herramientas/cv`.
- **KPI / Resultado esperado:** Visibilidad real del tráfico de directorio de empresas, páginas curadas y herramientas en `/admin/metricas` en lugar de quedar oculto en `'other'`.

### [M10-021] Unificar deduplicación Redis+RAM y añadir límite de tamaño de payload en `/api/metrics/content`
- **Prioridad:** `P2` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Refactor`
- **Archivos exactos:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/metrics/content/route.ts#L20-L79), [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/metrics/collect/route.ts#L41-L73), [metricsCollect.ts](file:///home/raul/proyecto_empleo/frontend/lib/metricsCollect.ts#L1-L241)
- **Situación actual (Evidencia verificada):** `/api/metrics/collect` y `/api/metrics/content` duplican exactamente la misma función de deduplicación híbrida Redis (`SET ... EX ... NX`) + `Map` en RAM (`isDuplicateMetricEvent` vs `isDuplicateContentMetric`). Además, mientras `/api/metrics/collect` valida `rawText.length > 4096` antes de parsear JSON (línea 103), `/api/metrics/content` ejecuta `await request.json()` directamente sin cota de payload (línea 75), quedando expuesto a cuerpos JSON sobredimensionados hasta el límite de Nginx (`256k`).
- **Propuesta de implementación:**
  1. Extraer un helper compartido `isDuplicateEphemeralKey(prefix, dedupKey, ttlSeconds, fallbackMap)` en `frontend/lib/metricsCollect.ts` (o `lib/metricsDedup.ts`) reutilizable por ambos endpoints.
  2. Aplicar lectura previa con `await request.text()` y límite estricto de `1024` bytes en `/api/metrics/content` antes de `JSON.parse`.
  3. Verificar mediante test unitario enviando un JSON de >2 KB a `/api/metrics/content` y comprobando rechazo `400`.
- **KPI / Resultado esperado:** Eliminación de código duplicado entre colectores y protección homogénea contra payloads JSON abusivos.

### [M10-022] Añadir latencia Redis, RSS de Node y frescura de `agent_runs` en `/api/health/deep`
- **Prioridad:** `P2` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/health/deep/route.ts#L46-L112), [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/health/route.ts#L5-L19)
- **Situación actual (Evidencia verificada):** `/api/health/deep` comprueba `SELECT 1`, frescura de `jobs` (48 h), `PING` de Redis y coherencia Stripe/Legal, pero no reporta latencia de Redis, uso de memoria `process.memoryUsage().rss` del proceso Next.js ni cuándo completó su última ejecución con éxito `portal-agents.service` en `agent_runs`. Si el orquestador de agentes queda detenido o atascado durante días mientras aún quedan ofertas <48 h, el healthcheck profundo no lo detecta.
- **Propuesta de implementación:**
  1. Medir `redisLatencyMs` alrededor de `execLocalRedisCommands(redisUrl, [['PING']])` y consultar `SELECT MAX(finished_at) AS last_agent_run FROM agent_runs WHERE status = 'success'` (con `try/catch` tolerante si la tabla aún no tiene registros).
  2. Añadir `node_rss_mb: Math.round(process.memoryUsage().rss / 1048576)` y `agents_fresh_hours` al JSON de `/api/health/deep` (degradando solo si `agents_fresh_hours > 24`, configurable).
  3. Verificar consultando `GET /api/health/deep` con `x-health-secret` en desarrollo y comprobando las nuevas claves JSON.
- **KPI / Resultado esperado:** Observabilidad integral de web + BD + caché + memoria + orquestador de agentes desde un único endpoint autenticado.

### [M10-023] Unificar runner de tests TypeScript (`npm test`) eliminando listas manuales en `/tmp/fe-*-test`
- **Prioridad:** `P0` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Refactor`
- **Archivos exactos:** [package.json](file:///home/raul/proyecto_empleo/frontend/package.json#L11-L16), [admin2fa.test.ts](file:///home/raul/proyecto_empleo/frontend/tests/admin2fa.test.ts#L1-L15)
- **Situación actual (Evidencia verificada):** En `frontend/package.json`, cada suite (`test:2fa`, `test:metrics`, `test:affiliates`, `test:security-legal`, `test:security`) invoca `rm -rf /tmp/fe-*-test && npx tsc ... <lista hardcoded de .ts> && echo '{"type":"commonjs"}' > ... && node --test ...`. Este mecanismo tiene tres riesgos graves: (1) no existe `npm test` estándar; (2) si un desarrollador añade un nuevo archivo `frontend/tests/*.test.ts` y olvida añadirlo manualmente tanto a `package.json` como a `.github/workflows/ci.yml#L44`, el test **nunca se ejecuta en CI**; (3) usa rutas fijas en `/tmp` vulnerables a colisiones entre ejecuciones paralelas en un mismo host.
- **Propuesta de implementación:**
  1. Añadir un `tsconfig.tests.json` dedicado (o `tsx` / `node --experimental-strip-types` en Node 22+ o compilación con `mktemp -d` + `glob` de `tests/**/*.test.ts`) y exponer `"test": "node scripts/run-tests.mjs"` en `frontend/package.json`, manteniendo los scripts `test:*` existentes como alias filtrados por compatibilidad.
  2. Asegurar el descubrimiento automático de todos los `frontend/tests/**/*.test.ts` y limpiar el directorio temporal en `finally`.
  3. Actualizar `.github/workflows/ci.yml#L44` para ejecutar `npm test`.
  4. Verificar añadiendo un archivo de prueba temporal y confirmando que `npm test` lo descubre automáticamente.
- **KPI / Resultado esperado:** Cero tests huérfanos olvidados en CI y ejecución local determinista con un único comando (`npm test`).

### [M10-024] Implementar suite E2E con Playwright para flujos críticos (Admin 2FA, Búsqueda, Cookies y Checkout)
- **Prioridad:** `P1` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `L (2-3d)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** [package.json](file:///home/raul/proyecto_empleo/frontend/package.json#L6-L39), [ci.yml](file:///home/raul/proyecto_empleo/.github/workflows/ci.yml#L13-L49), [AdminLoginForm.tsx](file:///home/raul/proyecto_empleo/frontend/app/admin/AdminLoginForm.tsx#L36-L127)
- **Situación actual (Evidencia verificada):** Una búsqueda completa en el repositorio confirma que no existe ningún test E2E de navegador (`@playwright/test` ni `playwright.config.ts`). Las 11 suites de `frontend/tests/` prueban funciones puras o regex sobre archivos fuente, sin verificar en un navegador real hidratación React 19, redirecciones SSR/Edge de `middleware.ts`, interacción de `CookieBanner` (bloqueo de GA4/OneSignal antes del consentimiento), envío de beacons en `SiteMetricsTracker`/`ContentMetricsTracker`, ni el flujo completo de 2 pasos en `AdminLoginForm`.
- **Propuesta de implementación:**
  1. Incorporar `@playwright/test` como `devDependency` en `frontend/package.json` con `playwright.config.ts` configurado contra `next start` (con stubs controlados o MySQL/Redis de servicio en GitHub Actions).
  2. Crear 4 specs esenciales (`tests/e2e/`): (a) Home + búsqueda + filtros + cero errores de consola/hidratación; (b) `CookieBanner` sin GA4 antes de aceptar y `SiteMetricsTracker` enviando beacon sin cookies; (c) `/admin` redirección sin cookie, paso 1 + paso 2 TOTP determinista y cierre de sesión; (d) `/publicar-oferta` validación de formulario y estados de error.
  3. Integrar un job `e2e-smoke` ligero (solo Chromium headless) en `.github/workflows/ci.yml`.
  4. Verificar ejecutando `npx playwright test` en CI y obteniendo reporte HTML/trace en fallos.
- **KPI / Resultado esperado:** Detección previa al merge de regresiones de hidratación, middleware, cookies RGPD y UI administrativa en navegador real.

### [M10-025] Modernizar `backend/run_tests.py` para usar `pytest` y excluir suites obsoletas `psycopg2`
- **Prioridad:** `P1` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [run_tests.py](file:///home/raul/proyecto_empleo/backend/run_tests.py#L1-L23), [test_migrations.py](file:///home/raul/proyecto_empleo/backend/tests/test_migrations.py#L9-L143)
- **Situación actual (Evidencia verificada):** `backend/run_tests.py` ejecuta `unittest.TestLoader().discover(start_dir="tests", pattern="test_*.py")`, lo cual descubre y ejecuta `backend/tests/test_migrations.py` (que importa scripts obsoletos `psycopg2` como `add_referred_by_column` y `add_reactions_table`, excluidos deliberadamente en `ci.yml` según `AGT-036`) y carece de la configuración de `PYTHONPATH=backend` y flags de `pytest` que sí usa CI. Esto genera divergencia entre lo que se ejecuta en local/agentes (`run_tests.py`) y lo que valida GitHub Actions (`ci.yml`).
- **Propuesta de implementación:**
  1. Reescribir `backend/run_tests.py` para invocar `pytest` (`pytest.main([...])` o `subprocess`) con `PYTHONPATH` ajustado a `backend/`, ejecutando exactamente la misma lista curada (o todos los `tests/test_*.py` tras retirar `test_migrations.py`).
  2. Migrar las comprobaciones vigentes de esquema (`referred_by`, `job_reactions`, `google_indexed_at`) a `backend/tests/test_phase1_infrastructure.py` (usando `consolidate_production_schema.py`) y retirar `test_migrations.py`.
  3. Verificar ejecutando `backend/venv/bin/python3 backend/run_tests.py` y comprobando paridad exacta con los tests ejecutados en `.github/workflows/ci.yml`.
- **KPI / Resultado esperado:** Paridad 100 % entre ejecución local, `watchdog_maintainer` Modo B y GitHub Actions CI.

### [M10-026] Incluir `test_error_sentinel.py` en `.github/workflows/ci.yml` y añadir tests de Route Handlers Next.js
- **Prioridad:** `P1` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [ci.yml](file:///home/raul/proyecto_empleo/.github/workflows/ci.yml#L74-L93), [test_error_sentinel.py](file:///home/raul/proyecto_empleo/backend/tests/test_error_sentinel.py#L1-L32)
- **Situación actual (Evidencia verificada):** `backend/tests/test_error_sentinel.py` (suite que cubre al agente 16 `error_sentinel` y al diagnóstico `server_doctor`) existe en disco y se actualiza activamente, pero **no figura en la lista explícita** de archivos pasados a `pytest` en `.github/workflows/ci.yml#L76-L93`. En consecuencia, cualquier rotura en `error_sentinel.py` o `server_doctor.py` pasa el CI en verde sin ser detectada.
- **Propuesta de implementación:**
  1. Añadir `backend/tests/test_error_sentinel.py` al comando `pytest` de `.github/workflows/ci.yml` (o usar `pytest backend/tests --ignore=backend/tests/test_migrations.py` mientras exista `test_migrations.py` para no olvidar ningún archivo futuro).
  2. Añadir un check en `ci.yml` que valide que ningún archivo nuevo `backend/tests/test_*.py` queda fuera de la ejecución automática.
  3. Verificar abriendo PR/ejecutando `pytest` completo y confirmando que los tests de `test_error_sentinel.py` corren y pasan en CI.
- **KPI / Resultado esperado:** Cobertura efectiva de todos los módulos backend activos en cada push/PR, eliminando puntos ciegos por listas manuales.

### [M10-027] Añadir tests unitarios/integración para `adminAuth.ts`, `adminJobModeration.ts` y API `/api/admin/*`
- **Prioridad:** `P1` | **Impacto:** `Seguridad/RGPD` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** [admin2fa.test.ts](file:///home/raul/proyecto_empleo/frontend/tests/admin2fa.test.ts#L1-L224), [adminAuth.ts](file:///home/raul/proyecto_empleo/frontend/lib/adminAuth.ts#L159-L294), [adminJobModeration.ts](file:///home/raul/proyecto_empleo/frontend/lib/adminJobModeration.ts#L13-L192), [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/admin/auth/route.ts#L348-L401)
- **Situación actual (Evidencia verificada):** Aunque `admin2fa.test.ts` y `securityHighAndMedBatch3.test.ts` cubren las funciones puras criptográficas (`admin2fa.ts`, `adminTokenPure.ts`), no hay ningún test que ejercite `adminAuth.ts` (`verifyAdminTrustedDeviceTokenAsync` con verificación de `user_agent_hash`, `revokeAllAdminSessionsAsync`, `verifyAdminSessionTokenAsync` frente a `revoked_admin_sessions`), `moderateAdminJob` (`BEGIN`/`FOR UPDATE`/`COMMIT`/`ROLLBACK` y actualización de `sponsored_jobs` + `agent_events`) ni los contratos de autorización de `/api/admin/auth` (`DELETE`), `/api/admin/jobs` y `/api/admin/metricas`.
- **Propuesta de implementación:**
  1. Crear `frontend/tests/adminAuthAndModeration.test.ts` inyectando mocks ligeros (`DbTransactionClient` / stubs de `pool` y `NextRequest`) para probar: (a) rechazo de `trusted_device` cuando cambia `userAgent`; (b) bloqueo tras `revoked_admin_sessions`; (c) rechazo `401` de `DELETE /api/admin/auth?scope=all` sin sesión válida (`M10-001`); (d) rollback limpio en `moderateAdminJob` ante excepción SQL.
  2. Incluir la nueva suite en el runner unificado (`M10-023`).
  3. Verificar ejecutando `node --test` sobre el nuevo fichero.
- **KPI / Resultado esperado:** Protección frente a regresiones en la lógica crítica de sesiones admin, dispositivos confiables y moderación transaccional.

### [M10-028] Integrar comprobación estática de tipos Python (`pyrefly`) en `.github/workflows/ci.yml`
- **Prioridad:** `P2` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** [pyrefly.toml](file:///home/raul/proyecto_empleo/pyrefly.toml#L1-L5), [ci.yml](file:///home/raul/proyecto_empleo/.github/workflows/ci.yml#L50-L93), [requirements.txt](file:///home/raul/proyecto_empleo/backend/requirements.txt#L49-L52)
- **Situación actual (Evidencia verificada):** La raíz del repositorio contiene `pyrefly.toml` configurado (`preset = "basic"`, `project-includes = ["backend"]`, `search-path = ["backend"]`), pero ni `backend/requirements.txt` incluye `pyrefly` ni `.github/workflows/ci.yml` lo ejecuta. Como resultado, errores de tipado, firmas incompatibles o importaciones rotas en agentes Python solo se detectan si alguien ejecuta `pyrefly` manualmente en local.
- **Propuesta de implementación:**
  1. Añadir `pyrefly` en el paso de CI `backend-tests` (o en `backend/requirements-dev.txt` para no instalarlo en el `venv` de producción si se desea minimizar dependencias) y ejecutar `pyrefly check` usando `pyrefly.toml` (ajustando `python-interpreter-path` por flag en CI).
  2. Corregir o anotar los errores iniciales existentes y fijar paso obligatorio en `ci.yml` (o fase `continue-on-error: false` una vez limpio).
  3. Verificar ejecutando `pyrefly check` desde la raíz del repositorio.
- **KPI / Resultado esperado:** Detección automática en CI de errores de tipos e imports rotos en los 16 agentes y módulos `backend/logic/`.

### [M10-029] Endurecer `frontend/eslint.config.mjs` y actualizar `frontend/tsconfig.json` a `target: ES2022`
- **Prioridad:** `P2` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Refactor`
- **Archivos exactos:** [eslint.config.mjs](file:///home/raul/proyecto_empleo/frontend/eslint.config.mjs#L22-L29), [tsconfig.json](file:///home/raul/proyecto_empleo/frontend/tsconfig.json#L2-L19)
- **Situación actual (Evidencia verificada):** `frontend/eslint.config.mjs` desactiva globalmente (`"off"`) las reglas `@typescript-eslint/no-explicit-any`, `@typescript-eslint/no-unused-vars` y `@typescript-eslint/no-require-imports`, lo que permite que variables y referencias muertas (como `step2HeadingRef` en `AdminLoginForm.tsx`) o `any` oculten fallos de refactorización. Por su parte, `frontend/tsconfig.json` mantiene `"target": "ES2017"` aunque el runtime de producción es Node 20 y navegadores modernos, generando polyfills/downleveling innecesario para `async/await` y spreads.
- **Propuesta de implementación:**
  1. Reactivar `@typescript-eslint/no-unused-vars` en modo `"warn"` (con `argsIgnorePattern: "^_"`, `varsIgnorePattern: "^_"`) y progresivamente `"error"`, además de `@typescript-eslint/no-require-imports` salvo en scripts JS legados.
  2. Actualizar `"target": "ES2022"` en `frontend/tsconfig.json` (conservando `"jsx": "preserve"` y `"strict": true`).
  3. Verificar ejecutando `npm run lint`, `npx tsc --noEmit` y `npm run build` en `frontend/`.
- **KPI / Resultado esperado:** Código TypeScript más limpio, detección temprana de código muerto y bundles ligeramente más compactos.

### [M10-030] Depurar `frontend/tests/securityLowBatch5.test.ts` y `backend/tests/test_migrations.py` ante deuda retirada
- **Prioridad:** `P2` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Refactor`
- **Archivos exactos:** [securityLowBatch5.test.ts](file:///home/raul/proyecto_empleo/frontend/tests/securityLowBatch5.test.ts#L224-L284), [test_migrations.py](file:///home/raul/proyecto_empleo/backend/tests/test_migrations.py#L9-L143)
- **Situación actual (Evidencia verificada):** `backend/tests/test_migrations.py` mantiene acoplados en el árbol de tests tres scripts DDL obsoletos (`add_referred_by_column.py`, `add_reactions_table.py`, `add_google_indexed_at.py`) que usan `psycopg2` y `DATABASE_URL` PostgreSQL sintético, impidiendo borrar esos scripts legados sin romper `test_migrations.py`. Paralelamente, `securityLowBatch5.test.ts#L231` valida mediante regex la existencia de la cadena literal `DB_SSL_REJECT_UNAUTHORIZED=false` dentro de `lib/db.ts` (acoplamiento frágil a texto fuente en lugar de probar el comportamiento real en runtime).
- **Propuesta de implementación:**
  1. Trasladar las aserciones de columnas (`referred_by`, `job_reactions`, `google_indexed_at`) a `test_phase1_infrastructure.py` contra `consolidate_production_schema.py` y eliminar `test_migrations.py` junto a los 3 scripts DDL heredados (`M10-047`).
  2. Sustituir las comprobaciones regex más frágiles de `securityLowBatch5.test.ts` (ej. TLS / `ESCAPE`) por pruebas funcionales directas sobre los helpers exportados.
  3. Verificar ejecutando `pytest` y `npm run test:security`.
- **KPI / Resultado esperado:** Tests desacoplados de archivos legados y mayor fiabilidad ante refactorizaciones de código fuente.

### [M10-031] Añadir reporte de cobertura de código en CI para `frontend/lib/` y `backend/logic/`
- **Prioridad:** `P3` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** [ci.yml](file:///home/raul/proyecto_empleo/.github/workflows/ci.yml#L42-L93), [package.json](file:///home/raul/proyecto_empleo/frontend/package.json#L11-L16), [requirements.txt](file:///home/raul/proyecto_empleo/backend/requirements.txt#L50-L52)
- **Situación actual (Evidencia verificada):** Ni las suites Node (`node --test`) ni las de Python (`pytest`) generan métricas de cobertura en CI, lo que impide detectar qué módulos críticos de seguridad, métricas o parsers tienen ramas sin ejercitar (como ocurre hoy con `adminAuth.ts` y `adminJobModeration.ts`).
- **Propuesta de implementación:**
  1. Activar `--experimental-test-coverage` en el runner de tests de `frontend` (`node --test`) y `pytest-cov` (`--cov=backend/logic --cov=backend/agents --cov-report=term-missing`) en `.github/workflows/ci.yml`.
  2. Fijar umbrales iniciales realistas (ej. ≥70 % en `backend/logic/` y `frontend/lib/`) y publicar el resumen en `$GITHUB_STEP_SUMMARY`.
  3. Verificar ejecutando localmente `node --test --experimental-test-coverage` y `pytest --cov`.
- **KPI / Resultado esperado:** Visibilidad objetiva de huecos de cobertura en cada PR sin coste adicional de infraestructura.

### [M10-032] Optimizar `deploy_server.yml`: rollback instantáneo por snapshot `.next` y sincronización de Nginx/systemd en despliegue
- **Prioridad:** `P0` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [deploy_server.yml](file:///home/raul/proyecto_empleo/.github/workflows/deploy_server.yml#L98-L165), [deploy_server.yml](file:///home/raul/proyecto_empleo/.github/workflows/deploy_server.yml#L193-L204)
- **Situación actual (Evidencia verificada):** En `.github/workflows/deploy_server.yml`: (1) si el nuevo `npm run build` o el healthcheck fallan, la función `rollback()` (líneas 117–126) ejecuta `git reset --hard "$PREV_COMMIT"`, `npm ci` y **recompila `npm run build` desde cero** en el `i3-7100` (2C/4T), prolongando el tiempo de indisponibilidad varios minutos y arriesgando un segundo fallo si `npm ci` o la RAM fallan; (2) el deploy no sincroniza ni valida cambios en `deploy/nginx/proyecto_empleo.conf` ni `scripts/systemd/portal-agents.service`; (3) `npm ci` instala todas las `devDependencies` en el árbol de producción sin podar o aislar artefactos innecesarios.
- **Propuesta de implementación:**
  1. Antes de compilar la nueva versión, respaldar `frontend/.next` en `/var/lib/portal_empleo/runtime/rollback_next.tar` (o directorio hermano `.next.prev` preservando `node_modules`) para que `rollback()` restaure el build anterior y recargue `portal-web.service` en **< 5 segundos** sin recompilar.
  2. Comparar hash de `deploy/nginx/proyecto_empleo.conf` vs `/etc/nginx/sites-available/proyecto_empleo` (si hay sudoers limitado o aviso en Telegram cuando difieran) y comprobar `nginx -t` si se sincroniza.
  3. Mantener `npm ci` (necesario para `typescript` y `@tailwindcss/postcss` durante `next build`) pero añadir `npm prune --omit=dev` tras el build si no rompe scripts runtime, o conservar caché limpia acotada.
  4. Verificar simulando un fallo controlado en healthcheck en entorno de staging/dry-run cronometrando el tiempo de `rollback()`.
- **KPI / Resultado esperado:** Tiempo de recuperación ante despliegue fallido (MTTR) reducido de ~3–4 min a <10 s y menor presión de CPU/RAM en `ecosierraserver`.

### [M10-033] Exigir `status == 'ok'` (no aceptar `503` degradado) y añadir smoke tests SSR/auth en `deploy_server.yml`
- **Prioridad:** `P1` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [deploy_server.yml](file:///home/raul/proyecto_empleo/.github/workflows/deploy_server.yml#L164-L191)
- **Situación actual (Evidencia verificada):** La línea 177 de `deploy_server.yml` evalúa la salud post-despliegue con:
  `sys.exit(1 if (code not in ('200','503') or st=='error' or d.get('db_latency_ms') is None) else 0)`.
  Al aceptar `code == '503'` y `st == 'degraded'`, si el nuevo despliegue rompe Redis (`redis_ok: false`), la configuración Stripe (`stripe_config_ok: false`) o `legalConfigOk` (`M10-015`), **el pipeline da el despliegue por válido y NO ejecuta rollback**. Además, `deploy_server.yml` tampoco verifica rutas SSR públicas (`/`, `/trabajos/informatica-tecnologia`, `/sitemap.xml`) ni que `/api/admin/metricas` devuelva `401` sin sesión.
- **Propuesta de implementación:**
  1. Cambiar la validación de `/api/health/deep` en `deploy_server.yml` para exigir `code == '200'` y `st == 'ok'` (o permitir `503` únicamente si el único motivo no bloqueante explícito es `freshness` en entornos sin tráfico, nunca por `redis_ok: false`, `stripe_config_ok: false` o `legal_config_ok: false`).
  2. Añadir un bloque de smoke tests HTTP locales tras `reload_frontend`: `GET /` (`200` + HTML sin `Application error`), `GET /api/jobs?limit=1` (`200` JSON), `GET /sitemap.xml` (`200` XML) y `GET /api/admin/metricas` sin cookies (`401`).
  3. Verificar ejecutando un `workflow_dispatch` de despliegue controlado.
- **KPI / Resultado esperado:** Garantía de rollback automático ante degradación real de dependencias o rutas públicas/admin rotas tras despliegue.

### [M10-034] Alinear privilegios MySQL de `apply_altas_s1_server.sh` con `least_privilege_users.sql` y evitar `CREATE`/`UPDATE` excesivos en `portal_user`
- **Prioridad:** `P1` | **Impacto:** `Seguridad/RGPD` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Hardening`
- **Archivos exactos:** [apply_altas_s1_server.sh](file:///home/raul/proyecto_empleo/scripts/hardening/apply_altas_s1_server.sh#L69-L83), [apply_security_legal_grants.sh](file:///home/raul/proyecto_empleo/scripts/hardening/apply_security_legal_grants.sh#L26-L55)
- **Situación actual (Evidencia verificada):** En `scripts/hardening/apply_altas_s1_server.sh`, la línea 72 concede `GRANT SELECT, INSERT, CREATE ON portal_empleo.* TO 'portal_user'@'localhost'` y las líneas 75–81 conceden `UPDATE, DELETE` sobre **todas** las tablas de `portal_empleo` excluyendo solo `consent_audit_log`, `admin_audit_logs` y `payments_ledger`. Esto contradice el principio de mínimo privilegio (`least_privilege_users.sql`), pues otorga a la aplicación web capacidad de `CREATE` DDL (ya innecesaria tras `ADM-012`) y `UPDATE`/`DELETE` sobre tablas sensibles como `stripe_processed_events`, `security_legal_findings` (donde solo necesita `SELECT, INSERT, UPDATE` vía `apply_security_legal_grants.sh`, nunca `DELETE`), `admin_security_state` (no necesita `DELETE`), o `blog_tombstones`.
- **Propuesta de implementación:**
  1. Retirar el privilegio `CREATE ON portal_empleo.*` de `portal_user` en `apply_altas_s1_server.sh` (toda creación de tablas corresponde únicamente a `portal_migrator`).
  2. Excluir del bucle de `DELETE` (y/o `UPDATE`) tablas inmutables o solo-lectura web: `stripe_processed_events`, `security_legal_findings`, `agent_registry`, `agent_runs`, `blog_tombstones`, `analytics_daily_*` (escritas por agentes, solo lectura desde web).
  3. Verificar con `SHOW GRANTS FOR 'portal_user'@'localhost'` tras ejecutar el script en modo idempotente.
- **KPI / Resultado esperado:** Reducción significativa del radio de impacto ante una eventual compromiso de `portal-web` sobre tablas contables, de auditoría e inmunidad de hallazgos legales.

### [M10-035] Sincronizar `deploy/nginx/proyecto_empleo.conf` con `gzip`, `limit_req` y caché estática `/_next/static/` de `nginx.conf.template`
- **Prioridad:** `P1` | **Impacto:** `Rendimiento` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [proyecto_empleo.conf](file:///home/raul/proyecto_empleo/deploy/nginx/proyecto_empleo.conf#L48-L144), [nginx.conf.template](file:///home/raul/proyecto_empleo/nginx.conf.template#L6-L54), [nginx.conf.template](file:///home/raul/proyecto_empleo/nginx.conf.template#L134-L252)
- **Situación actual (Evidencia verificada):** La configuración activa de producción instalada por los scripts de hardening (`deploy/nginx/proyecto_empleo.conf`) omitió las optimizaciones y protecciones presentes en `nginx.conf.template`: no define `gzip` (comprimiendo solo si Cloudflare lo hace en borde, dejando tráfico interno sin comprimir), carece de `limit_req_zone` / `limit_conn_zone` sobre `/api/admin/auth`, `/api/auth/`, `/api/checkout/` y `/api/`, no tiene bloque `location /_next/static/` con `Cache-Control "public, max-age=31536000, immutable"` ni `proxy_buffering`, y acepta `localhost 127.0.0.1` en `server_name` (línea 51). Además, `client_max_body_size 256k` global aplica también a `/api/admin/auth` donde basta `16k`.
- **Propuesta de implementación:**
  1. Incorporar en `deploy/nginx/proyecto_empleo.conf` (o en un archivo `deploy/nginx/portal_zones.conf` incluido en `/etc/nginx/conf.d/`): `limit_req_zone` (`auth_limit`, `api_limit`, `global_limit`) y `limit_conn_zone` sobre `$binary_remote_addr` (ya resuelta vía `CF-Connecting-IP`), aplicando `limit_req` y `client_max_body_size 16k` en `/api/admin/auth`, `/api/auth/` y `/api/metrics/`.
  2. Añadir `location ^~ /_next/static/` con `Cache-Control "public, max-age=31536000, immutable"` repitiendo las cabeceras `$sec_fallback_*` (cumpliendo regla Nginx de herencia de `add_header`) y habilitar `gzip on` + `gzip_comp_level 5`.
  3. Retirar `localhost 127.0.0.1` del `server_name` principal de `proyecto_empleo.conf` (o mover `/api/health` a un bloque loopback dedicado).
  4. Verificar con `nginx -t` y `curl -sI` comprobando `Vary: Accept-Encoding`, `Cache-Control` y `429` en ráfaga sobre `/api/admin/auth`.
- **KPI / Resultado esperado:** Menor uso de CPU en Next.js al delegar rate-limiting y buffering a Nginx y mejora directa en tiempos de carga y resiliencia ante picos/abuso.

### [M10-036] Versionar `scripts/systemd/portal-web.service` con presupuesto RAM/CPU (`MemoryHigh`/`MemoryMax`) para `ecosierraserver`
- **Prioridad:** `P1` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Hardening`
- **Archivos exactos:** [portal-agents.service](file:///home/raul/proyecto_empleo/scripts/systemd/portal-agents.service#L1-L40), [package.json](file:///home/raul/proyecto_empleo/frontend/package.json#L6-L10), [deploy_server.yml](file:///home/raul/proyecto_empleo/.github/workflows/deploy_server.yml#L98-L115)
- **Situación actual (Evidencia verificada):** `scripts/systemd/portal-agents.service` está versionado en Git con sandboxing `systemd` completo y presupuesto explícito de recursos (`MemoryHigh=768M`, `MemoryMax=1G`, `Nice=5`, `WatchdogSec=90`), ajustado al hardware de `ecosierraserver` (`i3-7100` 2C/4T, 16 GB RAM). Sin embargo, `portal-web.service` (citado en `deploy_server.yml#L106` y en el post-mortem `2026-12-06`) **no está versionado en `scripts/systemd/`**, y `frontend/package.json#L9` ejecuta `next start -H 127.0.0.1 -p 3000` sin `--max-old-space-size`, dejando sin cota replicable el heap V8 frente a MySQL 8 y Redis 7.
- **Propuesta de implementación:**
  1. Versionar `scripts/systemd/portal-web.service` bajo usuario `portal-web` con `NoNewPrivileges=yes`, `ProtectSystem=strict`, `PrivateTmp=yes`, `ReadWritePaths=/var/www/proyecto_empleo/frontend/.next/cache /var/www/proyecto_empleo/frontend/.next/server`, `MemoryHigh=1280M`, `MemoryMax=1792M`, y `Environment=NODE_OPTIONS=--max-old-space-size=1024`.
  2. Instalar/validar su hash en `apply_medias_s3_server.sh` y en el runbook de recuperación.
  3. Verificar con `systemd-analyze verify scripts/systemd/portal-web.service` y `systemctl show portal-web.service -p MemoryMax`.
- **KPI / Resultado esperado:** Reproducibilidad completa del entorno de producción en Git y prevención de OOM kills cruzados entre Next.js, MySQL y agentes.

### [M10-037] Corregir permisos de grupo `portal-agents` sobre `backend/.env` y `su ecosierra` en logrotate dentro de `apply_medias_s3_server.sh`
- **Prioridad:** `P1` | **Impacto:** `Seguridad/RGPD` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [apply_medias_s3_server.sh](file:///home/raul/proyecto_empleo/scripts/hardening/apply_medias_s3_server.sh#L45-L61), [apply_medias_s3_server.sh](file:///home/raul/proyecto_empleo/scripts/hardening/apply_medias_s3_server.sh#L97-L126), [apply_altas_s1_server.sh](file:///home/raul/proyecto_empleo/scripts/hardening/apply_altas_s1_server.sh#L95-L100)
- **Situación actual (Evidencia verificada):** En el post-mortem `2026-12-06` (`AGT-023`) se corrigió el permiso `0640 ecosierra:portal-web` para `frontend/.env.local` en `apply_medias_s3_server.sh`, pero la rama `else` de las líneas 53–54 y la línea 102 siguen aplicando `chown ecosierra:ecosierra` y `chmod 0600` sobre `backend/.env`. Esto contradice `apply_altas_s1_server.sh#L99` (`chmod 0640 "$BE"; chown ecosierra:portal-agents "$BE"`), pudiendo romper la lectura de `backend/.env` si algún proceso/grupo auxiliar opera bajo `portal-agents`. Además, el bloque `logrotate` (líneas 112–123) carece de la directiva `su ecosierra ecosierra` requerida por `logrotate >= 3.18` en Ubuntu cuando el directorio padre pertenece a `ecosierra` con permisos `0750`, provocando errores silenciosos `skipping ... because parent directory has insecure permissions`.
- **Propuesta de implementación:**
  1. En `apply_medias_s3_server.sh`, respetar `chown ecosierra:portal-agents` + `chmod 0640` en `backend/.env` si `getent group portal-agents` existe (simétrico a `portal-web` en `frontend/.env.local`).
  2. Añadir `su ecosierra ecosierra` dentro de `/etc/logrotate.d/portal_empleo` y deshabilitar también `rename-command SCRIPT ""` / `EVAL ""` solo si no rompe Lua/Redis (o documentar explícitamente por qué se excluyen).
  3. Verificar ejecutando `sudo logrotate -d /etc/logrotate.d/portal_empleo` sin advertencias de propietario.
- **KPI / Resultado esperado:** Rotación diaria fiable de logs en `/var/log/portal_empleo/` sin crecimiento ilimitado en disco ni regresiones de permisos sobre `.env`.

### [M10-038] Limpiar dependencias sospechosas/duplicadas en `backend/requirements.txt` y activar `pip-audit` bloqueante en CI
- **Prioridad:** `P1` | **Impacto:** `Seguridad/RGPD` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Hardening`
- **Archivos exactos:** [requirements.txt](file:///home/raul/proyecto_empleo/backend/requirements.txt#L13-L16), [requirements.txt](file:///home/raul/proyecto_empleo/backend/requirements.txt#L48-L52), [ci.yml](file:///home/raul/proyecto_empleo/.github/workflows/ci.yml#L30-L33), [ci.yml](file:///home/raul/proyecto_empleo/.github/workflows/ci.yml#L69-L73)
- **Situación actual (Evidencia verificada):** `backend/requirements.txt` declara `httpcore2==2.18.0` y `httpx2==2.18.0` junto a `httpx==0.29.0` (paquetes no estándar en el stack ni importados por el backend), mantiene versiones abiertas `>=` en `google-genai`, `pydantic`, `pytest` y `bandit` (rompiendo reproducibilidad entre CI y `ecosierraserver`), y `.github/workflows/ci.yml#L71` marca `pip-audit -r requirements.txt` con `continue-on-error: true`, dejando pasar vulnerabilidades críticas Python sin bloquear el merge.
- **Propuesta de implementación:**
  1. Auditar uso real con `rg "httpx2|httpcore2" backend/` y eliminar `httpcore2`/`httpx2` de `backend/requirements.txt` si no tienen referencias activas; fijar versiones exactas (`==`) para `google-genai`, `pydantic`, `pytest` y `bandit` (manteniendo `google-genai >= 3.5.0` pinado a la versión probada y actualizado vía Dependabot).
  2. Cambiar `pip-audit` en `ci.yml` a modo bloqueante para vulnerabilidades críticas/altas (con lista explícita `--ignore-vuln` solo documentada si aplica).
  3. Verificar ejecutando `pip install --dry-run -r backend/requirements.txt` y `pip-audit -r backend/requirements.txt`.
- **KPI / Resultado esperado:** Cadena de suministro Python reproducible al 100 % y detección bloqueante de CVEs en CI.

### [M10-039] Evitar colisión `MYSQL_SOCKET_PATH` / `MYSQL_HOST` y añadir verificación `/api/health` en `apply_bajas_s4_server.sh`
- **Prioridad:** `P2` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Hardening`
- **Archivos exactos:** [apply_bajas_s4_server.sh](file:///home/raul/proyecto_empleo/scripts/hardening/apply_bajas_s4_server.sh#L38-L65)
- **Situación actual (Evidencia verificada):** `apply_bajas_s4_server.sh` inyecta `MYSQL_SOCKET_PATH=/var/run/mysqld/mysqld.sock` en `frontend/.env.local` y `backend/.env` sin verificar que el usuario MySQL tenga permisos sobre el socket o que la app siga respondiendo tras reiniciar `portal-web.service` / `pm2`. Además, su línea 53 sobrescribe `backend/.env` a `ecosierra:ecosierra` `0600` (misma incoherencia con `apply_altas_s1_server.sh#L99` que `M10-037`).
- **Propuesta de implementación:**
  1. Unificar la lógica de permisos de `.env` (`ecosierra:portal-agents 0640` para `backend/.env`, `ecosierra:portal-web 0640` para `frontend/.env.local`) en un helper compartido o idéntico en ambos scripts.
  2. Tras reiniciar `portal-web.service`, ejecutar comprobación `curl -fsS http://127.0.0.1:3000/api/health` (con 3 reintentos) para verificar que la conexión MySQL por socket quedó operativa.
  3. Verificar ejecutando `bash -n scripts/hardening/apply_bajas_s4_server.sh` y revisión de permisos en servidor.
- **KPI / Resultado esperado:** Scripts de hardening idempotentes sin conflictos entre sí ni reinicios sin verificación de salud.

### [M10-040] Retirar o marcar como legado `deploy.sh` y `nginx.conf.template` desalineados con la arquitectura `cloudflared` + `systemd`
- **Prioridad:** `P2` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Refactor`
- **Archivos exactos:** [deploy.sh](file:///home/raul/proyecto_empleo/deploy.sh#L1-L59), [nginx.conf.template](file:///home/raul/proyecto_empleo/nginx.conf.template#L57-L106), [server.js](file:///home/raul/proyecto_empleo/frontend/server.js#L1-L29)
- **Situación actual (Evidencia verificada):** `deploy.sh` aún realiza `git pull origin main`, `npm ci --omit=dev` (lo cual falla `next build` si `typescript`/`@tailwindcss/postcss` están en `devDependencies` sin caché previa), levanta `pm2 start npm --name "portal-trabajo"` en lugar de `portal-web.service`, y solo comprueba `http://127.0.0.1:3000/` sin rollback. Por su parte, `nginx.conf.template` configura puerto `443 ssl` con Let's Encrypt cuando el túnel activo (`cloudflared`) termina TLS en Cloudflare y reenvía HTTP a `127.0.0.1:80` (`deploy/nginx/proyecto_empleo.conf`).
- **Propuesta de implementación:**
  1. Refactorizar `deploy.sh` para actuar como wrapper manual seguro del mismo flujo de `deploy_server.yml` (usando `portal-web.service` + `/api/health/deep` + rollback) o moverlo a `docs/legacy/` / eliminarlo para evitar ejecuciones accidentales con `npm ci --omit=dev`.
  2. Consolidar las directivas válidas de `nginx.conf.template` dentro de `deploy/nginx/proyecto_empleo.conf` (`M10-035`) y retirar `nginx.conf.template` para mantener una única fuente de verdad Nginx.
  3. Verificar actualizando cualquier referencia en `docs/cerebro/` hacia `deploy/nginx/proyecto_empleo.conf`.
- **KPI / Resultado esperado:** Cero ambigüedad operativa sobre qué script o plantilla Nginx gobierna `ecosierraserver`.

### [M10-041] Evitar fallback silencioso dentro del árbol Git en `backend/logic/runtime_paths.py` cuando falla `/var/lib/portal_empleo/runtime`
- **Prioridad:** `P2` | **Impacto:** `Seguridad/RGPD` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `Hardening`
- **Archivos exactos:** [runtime_paths.py](file:///home/raul/proyecto_empleo/backend/logic/runtime_paths.py#L6-L32)
- **Situación actual (Evidencia verificada):** Si `PORTAL_RUNTIME_DIR` apunta a `/var/lib/portal_empleo/runtime` (o no se define en servidor) y el directorio deja de ser escribible por un error de permisos, `get_runtime_dir()` cae silenciosamente en las líneas 27–28 a `repo_root / ".runtime"`. Aunque `.runtime` esté en `.gitignore`, escribir logs/artefactos dentro de `/var/www/proyecto_empleo` en producción viola la regla de separación código/runtime y oculta problemas de permisos en `systemd` (`ReadWritePaths`).
- **Propuesta de implementación:**
  1. Cuando `PORTAL_RUNTIME_DIR` esté explícitamente definido en entorno y no sea escribible (o exista `/var/lib/portal_empleo` y falle el acceso en producción), emitir un `logging.warning`/`RuntimeError` controlado hacia `/tmp/portal_empleo_runtime_fallback` (fuera del repo Git) en lugar de escribir bajo `/var/www/proyecto_empleo`.
  2. Conservar `<repo_root>/.runtime` únicamente para desarrollo local/CI cuando ni `PORTAL_RUNTIME_DIR` ni `/var/lib/portal_empleo` existen.
  3. Verificar añadiendo un caso en `backend/tests/test_phase1_infrastructure.py` simulando `PORTAL_RUNTIME_DIR` no escribible.
- **KPI / Resultado esperado:** Garantía de árbol Git limpio en `/var/www/proyecto_empleo` incluso ante degradación de permisos.

### [M10-042] Añadir `--events`, verificación `rclone check` y simulacro automático de restauración en `scripts/backup_mysql.sh`
- **Prioridad:** `P0` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Hardening`
- **Archivos exactos:** [backup_mysql.sh](file:///home/raul/proyecto_empleo/scripts/backup_mysql.sh#L82-L135), [runbooks_emergencia.md](file:///home/raul/proyecto_empleo/docs/cerebro/04_MEMORIA_OPERATIVA/runbooks_emergencia.md#L24-L32)
- **Situación actual (Evidencia verificada):** `scripts/backup_mysql.sh` ejecuta `mysqldump --single-transaction --no-tablespaces --quick --routines --triggers` (omitiendo `--events` y `--hex-blob`), verifica únicamente `gzip -t` local antes del cifrado `age`, sube los ficheros a Cloudflare R2 con `rclone copy`, pero: (1) nunca comprueba tras la subida que el objeto en R2 coincide (`rclone check` / tamaño/ETag); (2) no valida que el SQL descomprimido contenga tablas críticas (`CREATE TABLE` / `jobs` / `payments_ledger`); (3) no automatiza ningún *restore drill* mensual/semanal sobre una base de verificación temporal (`portal_backup_verify`), por lo que una corrupción silenciosa solo se descubriría en una emergencia real.
- **Propuesta de implementación:**
  1. Añadir `--events --hex-blob` al comando `mysqldump` y comprobar tras `gzip -t` que el dump contiene al menos las tablas core (`zgrep -q "CREATE TABLE \`jobs\`"`).
  2. Tras `rclone copy`, ejecutar `rclone check` (con `--size-only` o `--one-way` sobre los dos archivos recién subidos) y registrar `"r2_verified": true` en `backup_status.json`.
  3. Crear `scripts/verify_backup_restore.sh` (ejecutable semanalmente fuera de horas pico o en entorno con clave `age`) que descargue el último `.age` desde R2, verifique `sha256sum -c`, descifre y restaure en `portal_backup_verify` validando conteos básicos y borrando la BD temporal al finalizar.
  4. Verificar ejecutando el backup en seco contra una BD de pruebas y pasando `shellcheck scripts/backup_mysql.sh`.
- **KPI / Resultado esperado:** Certeza verificada periódicamente de que los backups en Cloudflare R2 son íntegros, completos y restaurables (RPO/RTO reales validados).

### [M10-043] Añadir lock `flock`, retención remota en Cloudflare R2 y alerta Telegram de fallo en `scripts/backup_mysql.sh`
- **Prioridad:** `P1` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Hardening`
- **Archivos exactos:** [backup_mysql.sh](file:///home/raul/proyecto_empleo/scripts/backup_mysql.sh#L14-L36), [backup_mysql.sh](file:///home/raul/proyecto_empleo/scripts/backup_mysql.sh#L123-L155)
- **Situación actual (Evidencia verificada):** `scripts/backup_mysql.sh` limpia archivos locales >30 días (línea 151), pero no gestiona ni monitoriza el volumen acumulado en Cloudflare R2 (cuota gratuita de 10 GB/mes), carece de `flock` anti-solapamiento y, si `mysqldump`, `age` o `rclone` fallan bajo `set -euo pipefail`, el `trap cleanup EXIT` borra el temporal sin actualizar `backup_status.json` con el fallo ni enviar alerta inmediata a Telegram (tópico `deploy` / `security`).
- **Propuesta de implementación:**
  1. Adquirir lock no bloqueante con `flock -n 200` sobre `/var/lock/portal_backup_mysql.lock`.
  2. En el `trap` de error (`ERR`), actualizar `backup_status.json` con `"status": "error"` y notificar vía `curl` a Telegram (`TELEGRAM_TOPIC_DEPLOY`) sin incluir credenciales ni rutas internas sensibles.
  3. Añadir medición periódica `rclone size --config "$RCLONE_CONF" "$BACKUP_REMOTE_DEST" --json` para alertar si el bucket supera el 80 % de los 10 GB gratuitos de R2 y purgar copias >90 días si no hay Lifecycle Rule configurada en R2.
  4. Verificar simulando un fallo de `rclone` y validando el JSON de estado y la alerta.
- **KPI / Resultado esperado:** Prevención de sobrecostes o bloqueo de cuota en R2 y detección instantánea (<1 min) de cualquier backup fallido.

### [M10-044] Añadir `flock` y `PORTAL_RUNTIME_DIR` explícito en `scripts/run_scrapers.sh` y `scripts/send_weekly_email.sh`
- **Prioridad:** `P2` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Hardening`
- **Archivos exactos:** [run_scrapers.sh](file:///home/raul/proyecto_empleo/scripts/run_scrapers.sh#L1-L23), [send_weekly_email.sh](file:///home/raul/proyecto_empleo/scripts/send_weekly_email.sh#L1-L28)
- **Situación actual (Evidencia verificada):** `scripts/run_scrapers.sh` hardcodea `DIR="/var/www/proyecto_empleo/backend"` (a diferencia de `send_weekly_email.sh`, que resuelve `SCRIPT_DIR` dinámicamente), ninguno de los dos scripts exporta `PORTAL_RUNTIME_DIR=/var/lib/portal_empleo/runtime`, y ambos carecen de `flock`, por lo que una ejecución manual concurrente o un remanente cron puede solaparse con `portal-agents.service` (aunque `BaseAgentRunner` tiene locks en BD, duplicar procesos Python consume CPU/RAM innecesariamente en el `i3-7100`).
- **Propuesta de implementación:**
  1. Unificar la resolución dinámica `SCRIPT_DIR` y exportar `PORTAL_RUNTIME_DIR="${PORTAL_RUNTIME_DIR:-/var/lib/portal_empleo/runtime}"` en ambos wrappers.
  2. Envolver la invocación CLI con `flock -n /tmp/portal_manual_scout.lock` (o `/var/lock/...`) para abortar limpiamente si ya está corriendo otra invocación manual.
  3. Verificar ejecutando `shellcheck scripts/run_scrapers.sh scripts/send_weekly_email.sh`.
- **KPI / Resultado esperado:** Ejecución manual segura sin picos de RAM/CPU ni escritura accidental fuera de `PORTAL_RUNTIME_DIR`.

### [M10-045] Crear script de verificación post-hardening / rotación de secretos alineado con `runbooks_emergencia.md`
- **Prioridad:** `P2` | **Impacto:** `Seguridad/RGPD` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** [runbooks_emergencia.md](file:///home/raul/proyecto_empleo/docs/cerebro/04_MEMORIA_OPERATIVA/runbooks_emergencia.md#L12-L36), [apply_medias_s3_server.sh](file:///home/raul/proyecto_empleo/scripts/hardening/apply_medias_s3_server.sh#L58-L165)
- **Situación actual (Evidencia verificada):** El runbook de emergencia (`docs/cerebro/04_MEMORIA_OPERATIVA/runbooks_emergencia.md#L33-L36`) indica los secretos a rotar tras una brecha (`ADMIN_SESSION_SECRET`, `USER_SESSION_SECRET`, `CRON_SECRET`, `HEALTH_CHECK_SECRET`, `TRACKING_HMAC_SECRET`, `STRIPE_WEBHOOK_SECRET`), pero no existe un script único de verificación post-operación que valide en solo lectura que: (a) todos tienen entropía ≥ 32 chars, (b) `portal-web.service` y `portal-agents.service` siguen `active`, (c) Redis exige `NOAUTH`, (d) Nginx emite `$sec_fallback_*` y bloquea `/api/internal/`, y (e) `/api/health/deep` devuelve `200`.
- **Propuesta de implementación:**
  1. Añadir `scripts/hardening/verify_server_posture.sh` (solo lectura) que ejecute todas las comprobaciones anteriores devolviendo exit code != 0 si alguna falla.
  2. Referenciarlo en el paso final de `runbooks_emergencia.md` y de `apply_altas_s1_server.sh` / `apply_medias_s3_server.sh`.
  3. Verificar ejecutando el script en modo dry/mock y validando con `shellcheck`.
- **KPI / Resultado esperado:** Validación en <10 segundos tras cualquier rotación de secretos o intervención de mantenimiento en `ecosierraserver`.

### [M10-046] Retirar artefactos de plataformas obsoletas (`frontend/.htaccess`, `.vercelignore`, `frontend/server.js`) y aislar `docker-compose.yml`
- **Prioridad:** `P1` | **Impacto:** `Refactor` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Refactor`
- **Archivos exactos:** [.htaccess](file:///home/raul/proyecto_empleo/frontend/.htaccess#L1-L49), [.vercelignore](file:///home/raul/proyecto_empleo/.vercelignore#L1-L15), [.vercelignore](file:///home/raul/proyecto_empleo/frontend/.vercelignore#L1-L4), [server.js](file:///home/raul/proyecto_empleo/frontend/server.js#L1-L29), [docker-compose.yml](file:///home/raul/proyecto_empleo/docker-compose.yml#L1-L57)
- **Situación actual (Evidencia verificada):** El portal opera nativamente en `ecosierraserver` (`nginx` → `next start -H 127.0.0.1 -p 3000`). Sin embargo, el repositorio mantiene `frontend/.htaccess` (Phusion Passenger + Apache), `.vercelignore` y `frontend/.vercelignore` (Vercel retirado), `frontend/server.js` (servidor custom HTTP que no usa `package.json`), y `docker-compose.yml` (configurado con `./backend/database_optimization.sql` antiguo y usuario `root` en `DATABASE_URL`). Esta mezcla confunde a desarrolladores y agentes sobre el runtime real de producción.
- **Propuesta de implementación:**
  1. Eliminar `frontend/.htaccess`, `.vercelignore`, `frontend/.vercelignore` y `frontend/server.js` (verificando antes en `backend/agents/sec_perimeter.py` o tests si alguno referencia esos nombres).
  2. Si `docker-compose.yml` se conserva exclusivamente para desarrollo local aislado, renombrarlo a `docker-compose.dev.yml` con comentario explícito de «SOLO DESARROLLO LOCAL (no usar en ecosierraserver)» y actualizar el init script hacia `consolidate_production_schema.py`, o eliminarlo si no se usa.
  3. Verificar con `rg "server\.js|\.htaccess|\.vercelignore" frontend/ backend/ .github/` y ejecutar `npm run build` + tests.
- **KPI / Resultado esperado:** Repositorio limpio alineado 100 % con la topología nativa de `ecosierraserver`, eliminando deuda heredada de cPanel/Vercel.

### [M10-047] Retirar los 22 scripts DDL heredados en `backend/` (`add_*.py`, `create_*.py`, `migrate_*.py`, `apply_indexes.py`, `run_migration.sh`, `setup_newsletter.py`)
- **Prioridad:** `P2` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Refactor`
- **Archivos exactos:** [add_google_indexed_at.py](file:///home/raul/proyecto_empleo/backend/add_google_indexed_at.py#L1-L39), [add_reactions_table.py](file:///home/raul/proyecto_empleo/backend/add_reactions_table.py#L1-L62), [add_referred_by_column.py](file:///home/raul/proyecto_empleo/backend/add_referred_by_column.py#L1-L39), [create_table.py](file:///home/raul/proyecto_empleo/backend/create_table.py#L1-L6), [create_reviews_table.py](file:///home/raul/proyecto_empleo/backend/create_reviews_table.py#L1-L6), [create_stripe_events_table.py](file:///home/raul/proyecto_empleo/backend/create_stripe_events_table.py#L1-L11), [migrate_v2.py](file:///home/raul/proyecto_empleo/backend/migrate_v2.py#L1-L15), [migrate_tiered_pricing.py](file:///home/raul/proyecto_empleo/backend/migrate_tiered_pricing.py#L1-L15), [apply_indexes.py](file:///home/raul/proyecto_empleo/backend/apply_indexes.py#L1-L15), [run_migration.sh](file:///home/raul/proyecto_empleo/backend/run_migration.sh#L1-L11), [setup_newsletter.py](file:///home/raul/proyecto_empleo/backend/setup_newsletter.py#L1-L11)
- **Situación actual (Evidencia verificada):** En la raíz de `backend/` conviven 14 scripts `add_*.py`, 3 `create_*.py`, 2 `migrate_*.py`, `apply_indexes.py`, `setup_newsletter.py` y `run_migration.sh`. De ellos, 19 son wrappers `[DEPRECATED]` de 6–15 líneas que redirigen a `consolidate_production_schema.py`, y 3 (`add_google_indexed_at.py`, `add_reactions_table.py`, `add_referred_by_column.py`) conservan DDL obsoleto con `psycopg2` únicamente para no romper `backend/tests/test_migrations.py` (`M10-030`).
- **Propuesta de implementación:**
  1. Verificar con `rg` que ningún agente, workflow ni script activo importa o invoca ninguno de los 22 ficheros.
  2. Migrar las comprobaciones de existencia de columnas/tablas a `backend/tests/test_phase1_infrastructure.py` (`consolidate_production_schema.py`) y eliminar los 22 scripts heredados junto a `test_migrations.py`.
  3. Actualizar cualquier mención en `docs/cerebro/` para apuntar únicamente a `backend/consolidate_production_schema.py`.
- **KPI / Resultado esperado:** Reducción de ruido estructural en `backend/` (−22 ficheros raíz) y única fuente de verdad DDL (`consolidate_production_schema.py`).

### [M10-048] Eliminar scripts históricos de migración Supabase→Raiola y documentos obsoletos (`analisis_archivos_obsoletos.md`)
- **Prioridad:** `P2` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Refactor`
- **Archivos exactos:** [dump_supabase_to_json.py](file:///home/raul/proyecto_empleo/backend/dump_supabase_to_json.py#L1-L84), [import_json_to_mysql.py](file:///home/raul/proyecto_empleo/backend/import_json_to_mysql.py#L1-L244), [migrate_to_mysql.py](file:///home/raul/proyecto_empleo/backend/migrate_to_mysql.py#L1-L323), [check_sitemap_stats.py](file:///home/raul/proyecto_empleo/backend/check_sitemap_stats.py#L1-L28), [check_subscribers.py](file:///home/raul/proyecto_empleo/backend/check_subscribers.py#L1-L44), [analisis_archivos_obsoletos.md](file:///home/raul/proyecto_empleo/analisis_archivos_obsoletos.md#L1-L150)
- **Situación actual (Evidencia verificada):** `dump_supabase_to_json.py`, `import_json_to_mysql.py` y `migrate_to_mysql.py` son scripts únicos de la migración histórica Supabase PostgreSQL → Raiola MySQL (ya completada y protegida con `ALLOW_LEGACY_MIGRATION=true`). Asimismo, `check_sitemap_stats.py` y `check_subscribers.py` dependen del shim `psycopg2.py` + `DATABASE_URL`, y `analisis_archivos_obsoletos.md` (abril 2026) describe una arquitectura inexistente hoy (Vercel + workflows borrados + archivos ya eliminados), induciendo a error a herramientas o LLMs que indexan el repositorio.
- **Propuesta de implementación:**
  1. Eliminar `dump_supabase_to_json.py`, `import_json_to_mysql.py`, `migrate_to_mysql.py` y `analisis_archivos_obsoletos.md` (el historial permanece íntegro en Git).
  2. Reemplazar o retirar `check_sitemap_stats.py` y `check_subscribers.py` (o mover diagnósticos vigentes a subcomandos de solo lectura en `backend/agents/cli.py` usando `portal_analyst` / `db.py` sin PII).
  3. Verificar pasando toda la suite `pytest` tras la limpieza.
- **KPI / Resultado esperado:** Menor deuda documental/código y prevención de falsos contextos arquitectónicos en asistentes IA y desarrolladores.

### [M10-049] Limpiar stubs muertos de bots en `scripts/` y deduplicar `get_sector_slug()` en `backend/*_bot.py`
- **Prioridad:** `P2` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Refactor`
- **Archivos exactos:** [bluesky_bot.py](file:///home/raul/proyecto_empleo/scripts/bluesky_bot.py#L1-L20), [reddit_bot.py](file:///home/raul/proyecto_empleo/scripts/reddit_bot.py#L1-L36), [tiktok_bot.py](file:///home/raul/proyecto_empleo/scripts/tiktok_bot.py#L1-L29), [youtube_longform_bot.py](file:///home/raul/proyecto_empleo/scripts/youtube_longform_bot.py#L1-L23), [generate_press_release.py](file:///home/raul/proyecto_empleo/scripts/generate_press_release.py#L1-L50), [tiktok_bot.py](file:///home/raul/proyecto_empleo/backend/tiktok_bot.py#L1-L38), [linkedin_bot.py](file:///home/raul/proyecto_empleo/backend/linkedin_bot.py#L10-L33), [mastodon_bot.py](file:///home/raul/proyecto_empleo/backend/mastodon_bot.py#L9-L32), [telegram_bot.py](file:///home/raul/proyecto_empleo/backend/telegram_bot.py#L17-L40)
- **Situación actual (Evidencia verificada):** La carpeta `scripts/` conserva 5 scripts muertos o peligrosos: `scripts/bluesky_bot.py` aborta con `sys.exit(1)` avisando que está deprecado; `scripts/reddit_bot.py`, `scripts/tiktok_bot.py` y `scripts/youtube_longform_bot.py` lanzan `NotImplementedError` incondicionalmente; y `scripts/generate_press_release.py` genera notas con datos ficticios (`fetch_exclusive_data`) escribiendo en `./press_releases/` dentro del repo Git (duplicando el módulo real `backend/generate_press_release.py` que sí usa MySQL y `get_runtime_dir()`). Paralelamente, los bots sociales en `backend/` (`linkedin_bot.py`, `mastodon_bot.py`, `telegram_bot.py`, etc.) duplican la función `get_sector_slug()`.
- **Propuesta de implementación:**
  1. Eliminar los 5 scripts obsoletos/rotos de `scripts/` (`bluesky_bot.py`, `reddit_bot.py`, `tiktok_bot.py`, `youtube_longform_bot.py`, `generate_press_release.py`) verificando antes `test_social_bots.py`.
  2. Extraer `get_sector_slug(title, category)` una sola vez en `backend/logic/slug.py` y reutilizarlo desde `telegram_bot.py`, `linkedin_bot.py` y `mastodon_bot.py`.
  3. Verificar ejecutando `pytest backend/tests/test_social_bots.py backend/tests/test_telegram_bot.py`.
- **KPI / Resultado esperado:** Eliminación de 5 scripts rotos/duplicados en `scripts/` y mantenimiento centralizado de mapeos de sectores en bots.

### [M10-050] Actualizar `docs/cerebro/` con la verdad operativa actual (`portal-web.service`, cron absorbido y `check_db.py`)
- **Prioridad:** `P3` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Refactor`
- **Archivos exactos:** [cicd_y_backups_r2.md](file:///home/raul/proyecto_empleo/docs/cerebro/01_ARQUITECTURA/cicd_y_backups_r2.md#L14-L26), [topologia_ecosierraserver.md](file:///home/raul/proyecto_empleo/docs/cerebro/01_ARQUITECTURA/topologia_ecosierraserver.md#L22-L43), [metricas_y_kpis.md](file:///home/raul/proyecto_empleo/docs/cerebro/02_NEGOCIO_Y_SEO/metricas_y_kpis.md#L12-L33), [check_db.py](file:///home/raul/proyecto_empleo/backend/check_db.py#L1-L31)
- **Situación actual (Evidencia verificada):** Varias notas de `docs/cerebro/` arrastran referencias parcialmente desactualizadas respecto a los workflows e infra vigentes: `cicd_y_backups_r2.md#L23-L24` documenta `npm ci --omit=dev` y `pm2 reload portal-trabajo` cuando `deploy_server.yml` ejecuta `npm ci` + `sudo /usr/bin/systemctl restart portal-web.service` con permisos `portal-web`; `topologia_ecosierraserver.md#L40-L43` aún lista `run_scrapers.sh` y `send_weekly_email.sh` en crontab como pendientes de Fase 2; `metricas_y_kpis.md` no documenta `/api/metrics/content` ni el rollup de `blog_post_metrics_daily`; y `backend/check_db.py` sigue dependiendo de `psycopg2` para inspeccionar columnas de `jobs`.
- **Propuesta de implementación:**
  1. Actualizar `cicd_y_backups_r2.md` y `topologia_ecosierraserver.md` reflejando `portal-web.service` (`systemd`) vs fallback PM2, `portal-agents.service` activo y la lista completa de jobs CI (`test:2fa`, `test:metrics`, `test:affiliates`, `test:security`, `test:security-legal`, `pip-audit`).
  2. Documentar en `metricas_y_kpis.md` la relación entre `/api/metrics/collect` (`analytics_events_raw`) y `/api/metrics/content` (`blog_post_metrics_daily`), además de retirar `backend/check_db.py` (sustituible por consulta `SHOW COLUMNS` con `portal_analyst`/`mysql`).
  3. Verificar ejecutando `graphify update .` tras la actualización documental si aplica.
- **KPI / Resultado esperado:** «Fuente única de verdad» (`docs/cerebro/`) sincronizada al 100 % con el código y el estado real de `ecosierraserver`.
