# Auditoría 02 — Candidato, Auth, Perfil y Retención (`M02-001`..`M02-050`)

- **Alcance:** Flujos de autenticación (`login`, `registro`, `recuperar-password`, `restablecer-password`, `verificar-email`, `/api/auth/*` excluyendo `billing-portal`), perfil y ciclo de vida (`/mi-perfil`, `/ofertas-guardadas`, `/darse-de-baja`, `/baja`, `/api/subscribe*`, `/api/unsubscribe`), retención (`UserStreak`, `/api/streak`, `PushSubscribe`, `RecentlyViewed`, `SaveJobButton`, `ReactionButton`, `SubscribeForm`), comparador (`/comparar-ofertas`, `CompareJobButton`, `CompareFloatingPill`) y referidos (`/referidos`, `/ref/[code]`, `referral.ts`).
- **Modo:** `AUDIT ONLY` (solo lectura de código; cero modificaciones fuera de `docs/auditoria_500/`).
- **Línea base anti-duplicados:** Verificada contra [`TASKS_PROGRESO.md`](file:///home/raul/proyecto_empleo/docs/auditoria_funcional/TASKS_PROGRESO.md#L55-L98) (`CAND-001`..`CAND-041` cerrados). Las 50 mejoras siguientes son hallazgos nuevos o brechas residuales verificadas en el código actual.
- **Restricciones de producción (`ecosierraserver`):** Node/Next.js 15 bajo PM2 + MySQL 8 (cambios aditivos e idempotentes en `backend/consolidate_production_schema.py` respetando `least_privilege_users.sql`) + Redis 7 local + `PORTAL_RUNTIME_DIR` + coste IA `0,00 €` (`FreeLLMRouter`).

## Resumen Ejecutivo

Tras la remediación de la línea base (`CAND-001`..`CAND-041` y `SEC-2026-001`..`072`), el núcleo de sesiones HMAC (`userAuth.ts`), guardado anónimo con sincronización en la nube (`savedJobsStorage.ts`) y enlaces mágicos (`magicTokens.ts`, `magicSessionCookie.ts`) es sólido, pero la auditoría profunda de los archivos asignados revela **50 oportunidades concretas** agrupadas en 5 ejes:

1. **Cierre de brechas residuales de Auth, RGPD y Atribución (`P0`/`P1`):** Usuarios recién registrados sin sesión no pueden reenviar su correo de verificación (`M02-001`); el Double Opt-In (`/api/subscribe/confirm`) no sincroniza `users` (`M02-002`); `/referidos` expone un oráculo de enumeración de suscriptores (`M02-003`); `/api/subscribe` ignora la cookie `referrer_email` (`M02-004`); errores transitorios de MySQL destruyen cookies válidas en `/api/auth/me` (`M02-017`); y `/api/unsubscribe` (`request_link`) carece de latencia constante (`M02-005`).
2. **Ciclo de Vida y Seguridad de Cuenta:** Exportación portable RGPD Art. 20 (`M02-011`), gestión de sesiones activas (`M02-010`), baja gradual antes de cancelar definitivamente (`M02-012`), actualización de cuentas magic-link a cuenta con contraseña (`M02-019`) y purga de tokens expirados (`M02-018`).
3. **Retención Recurrente y Personalización de Alertas:** Segmentación Push OneSignal por stack (`M02-021`), escudo semanal de racha (`M02-023`), seguimiento del estado de candidatura (`applied`/`interview`) en guardados (`M02-026`), operador `AND/OR` y tags libres en `/mi-perfil` (`M02-027`), y previsualización en vivo de vacantes coincidentes (`M02-028`).
4. **Comparador Avanzado y Fricción Cero:** Vista móvil responsive sin scroll de `800px` (`M02-036`), destacado de mejor salario/modalidad/seniority y badge de oferta expirada (`M02-037`), añadir ofertas desde guardadas en slots vacíos (`M02-038`), y limpieza de toast singleton en `SaveJobButton` (`M02-032`).
5. **Loops Virales y Arquitectura:** Activación automática de `is_premium` al alcanzar 3 referidos activos (`M02-043`), botones de compartir nativo (`M02-042`), landing de bienvenida en `/ref/[code]` y separación real candidato/empresa (`M02-041`), y refactor modular de `mi-perfil/page.tsx` (`1.253` líneas, `M02-046`).

| Prioridad | Cantidad | Esfuerzo | Cantidad |
| :--- | :---: | :--- | :---: |
| `P0` (Crítico) | 4 | `XS (<1h)` | 3 |
| `P1` (Alto) | 34 | `S (1-3h)` | 38 |
| `P2` (Medio) | 11 | `M (0.5-1d)` | 9 |
| `P3` (Bajo) | 1 | `L / XL` | 0 |
| **Total** | **50** | **Total** | **50** |

---

## Bloque A — Autenticación, Seguridad, RGPD y Ciclo de Vida (`M02-001`..`M02-020`)

### [M02-001] Reenvío público anti-enumeración de verificación de correo para cuentas recién registradas sin sesión
- **Prioridad:** `P0` | **Impacto:** `Conversión` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** `[resend-verification/route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/auth/resend-verification/route.ts#L13-L34)`, `[register/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/registro/page.tsx#L111-L119)`, `[login/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/login/page.tsx#L127-L131)`
- **Situación actual (Evidencia verificada):** En `[register/route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/auth/register/route.ts#L232-L241)` el registro no emite cookie de sesión hasta verificar el correo (correcto), pero `POST /api/auth/resend-verification` exige obligatoriamente `getCurrentUser()` (`L14-L17`). Si el correo inicial tarda o acaba en spam, ni la pantalla de confirmación de `/registro` (`L392-L399`) ni el banner `?verified=error` de `/login` (`L127-L131`) permiten reenviar el enlace sin iniciar sesión antes.
- **Propuesta de implementación:**
  1. Ampliar `POST /api/auth/resend-verification` para aceptar opcionalmente `{ email, turnstileToken }` cuando `getCurrentUser()` sea `null`, validando Turnstile, aplicando `passwordResetLimiter.limitKeyAsync('resend_verif_email:' + emailHash)` y respondiendo siempre `200` neutro con latencia mínima constante (`360ms`) si la cuenta existe y tiene `email_verified = FALSE`.
  2. Mantener la ruta autenticada sin Turnstile para usuarios con sesión activa en `/mi-perfil`.
  3. Añadir botón "Reenviar enlace de verificación" en el estado `infoMsg` de `registro/page.tsx` y en el aviso `?verified=error` de `login/page.tsx`.
- **Cómo verificarlo:** Probar `POST /api/auth/resend-verification` sin cookie con email verificado, no verificado e inexistente verificando respuesta idéntica `200` y emisión de token único en `user_email_verifications` solo para el no verificado.
- **KPI / Resultado esperado:** Reducción de abandono entre registro y primera activación verificada (`+12–18%` de tasa de verificación completada).

### [M02-002] Sincronización de `users.email_verified` y `users.email_notifications_enabled` al confirmar Double Opt-In en `/api/subscribe/confirm`
- **Prioridad:** `P0` | **Impacto:** `Seguridad/RGPD` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** `[confirm/route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/subscribe/confirm/route.ts#L133-L163)`, `[emailSync.ts](file:///home/raul/proyecto_empleo/frontend/lib/emailSync.ts#L56-L100)`
- **Situación actual (Evidencia verificada):** `POST /api/subscribe/confirm` (`L133-L136`) ejecuta `UPDATE subscribers SET is_active = TRUE, status = 'active', confirmed_at = NOW() WHERE email = $1`, pero nunca consulta ni actualiza la tabla `users`. Si un usuario registrado con `email_verified = FALSE` o `email_notifications_enabled = FALSE` confirma una suscripción vía `/api/subscribe/confirm` (por ejemplo desde `UserStreak` o `SubscribeForm`), `subscribers` queda activo mientras `users` sigue bloqueado/desincronizado en `/mi-perfil`.
- **Propuesta de implementación:**
  1. En `api/subscribe/confirm/route.ts` dentro de una transacción `START TRANSACTION`, ejecutar primero el `UPDATE subscribers` y consultar `SELECT user_id FROM subscribers WHERE email = $1 LIMIT 1`.
  2. Si `user_id` existe (o existe fila en `users` con `email = $1`), actualizar `users SET email_verified = TRUE, email_notifications_enabled = TRUE, email_consent_updated_at = NOW() WHERE email = $1` y vincular `subscribers.user_id` si estaba `NULL`.
  3. Registrar explícitamente `consent_alerts_at = COALESCE(consent_alerts_at, NOW())` en `subscribers` al confirmar el DOI.
- **Cómo verificarlo:** Crear cuenta sin verificar vía `/registro`, confirmar DOI en `/api/subscribe/confirm` y verificar en `/api/auth/me` que `emailVerified` y `emailNotificationsEnabled` son `true`.
- **KPI / Resultado esperado:** Cero desincronizaciones RGPD entre `users` y `subscribers` tras flujos Double Opt-In.

### [M02-003] Eliminación del oráculo de enumeración de suscriptores y empresas en `/referidos`
- **Prioridad:** `P0` | **Impacto:** `Seguridad/RGPD` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Hardening`
- **Archivos exactos:** `[referidos/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/referidos/page.tsx#L180-L217)`, `[actions.ts](file:///home/raul/proyecto_empleo/frontend/app/actions.ts#L891-L929)`
- **Situación actual (Evidencia verificada):** En `referidos/page.tsx` (`L210-L216`), si `stats.success === false`, la UI muestra explícitamente `"Ese correo no está registrado como suscriptor..."` o `"Ese correo no está registrado en nuestro portal de empresas..."`. Un atacante anónimo puede probar listas de emails en `/referidos` para enumerar qué personas están suscritas. Además, el enlace a `/mi-perfil` en `L184` no preserva `?next=/referidos`.
- **Propuesta de implementación:**
  1. Sustituir el mensaje diferenciador en `referidos/page.tsx` (`L210-L216`) por un mensaje neutro único idéntico tanto si el correo existe como si no (`"Para generar tu enlace personalizado y ver tus referidos por seguridad, inicia sesión o solicita un enlace mágico en tu Área Personal."`).
  2. Cambiar el enlace de `L184` a `buildAuthHref('/login', { next: '/referidos' })`.
  3. En el formulario para usuarios no autenticados de `referidos/page.tsx`, requerir `TurnstileWidget` y disparar `generateCandidateLoginLink(email, turnstileToken)` con mensaje neutro de bandeja de entrada, evitando exponer existencia de emails vía `stats.success`.
- **Cómo verificarlo:** Enviar dos emails (uno existente y otro inventado) en `/referidos` sin sesión y comprobar respuesta visual y payload HTTP idénticos.
- **KPI / Resultado esperado:** Cierre total de vector de enumeración de correos en el programa de referidos.

### [M02-004] Reparar atribución de referidos en `/api/subscribe` y limpiar estado muerto en `SubscribeForm.tsx`
- **Prioridad:** `P0` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** `[api/subscribe/route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/subscribe/route.ts#L144-L163)`, `[SubscribeForm.tsx](file:///home/raul/proyecto_empleo/frontend/components/SubscribeForm.tsx#L54-L85)`, `[referral.ts](file:///home/raul/proyecto_empleo/frontend/lib/referral.ts#L100-L121)`
- **Situación actual (Evidencia verificada):** `SubscribeForm.tsx` declara `const [referredBy, setReferredBy] = useState<string>('')` (`L54`) y lo envía vacío en `L84` porque `setReferredBy` nunca se invoca. Por otro lado, `POST /api/subscribe` (`L144-L163`, usado por `UserStreak` y clientes JSON) no importa `resolveReferrerEmailFromCookie` ni lee la cookie HttpOnly `referrer_email` emitida por `/ref/[code]`, perdiendo toda atribución si el invitado se suscribe desde ese endpoint.
- **Propuesta de implementación:**
  1. En `api/subscribe/route.ts`, importar `resolveReferrerEmailFromCookie`, resolver `const referredBy = resolveReferrerEmailFromCookie(request.cookies.get('referrer_email')?.value, email)` y persistirlo en `INSERT INTO subscribers (..., referred_by, ...)` y en `UPDATE subscribers SET ..., referred_by = COALESCE(referred_by, $...)`.
  2. Si `initialActive && referredBy`, recalcular `referrals_count` del recomendador.
  3. En `SubscribeForm.tsx`, eliminar el estado muerto `referredBy`/`setReferredBy` (dejando que la Server Action `subscribeUser` resuelva la cookie HttpOnly de forma segura en servidor) o leer únicamente `?ref=` opaco `ref_...` si existe en URL como fallback.
- **Cómo verificarlo:** Visitar `/ref/<codigo>`, suscribirse mediante `POST /api/subscribe` (o `UserStreak`) y comprobar que `subscribers.referred_by` contiene el email del recomendador.
- **KPI / Resultado esperado:** Recuperación del 100% de las atribuciones virales perdidas fuera de `SubscribeForm`.

### [M02-005] Latencia mínima constante en `POST /api/unsubscribe` (`action: 'request_link'`) contra canal lateral
- **Prioridad:** `P1` | **Impacto:** `Seguridad/RGPD` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `Hardening`
- **Archivos exactos:** `[unsubscribe/route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/unsubscribe/route.ts#L85-L227)`
- **Situación actual (Evidencia verificada):** `POST /api/unsubscribe` con `action === 'request_link'` (`L172-L226`) llama a `sendTransactionalEmail` solo cuando `isSubscribed === true` y devuelve la respuesta `200` inmediatamente si `isSubscribed === false`. La diferencia de latencia (`~400ms` vs `~5ms`) permite inferir si un email está suscrito.
- **Propuesta de implementación:**
  1. Medir `const startedAt = Date.now()` al inicio de `POST` y aplicar `enforceConstantMinLatency(startedAt, 380)` (igual que en `forgot-password/route.ts` y `register/route.ts`) antes de retornar `L223-L226` cuando `isSubscribed` es `false` o tras completar la consulta.
- **Cómo verificarlo:** Medir con `curl -w "%{time_total}\n"` 5 peticiones con email suscrito vs no suscrito en staging y comprobar distribuciones solapadas (`>= 380ms`).
- **KPI / Resultado esperado:** Mitigación de timing side-channel en el formulario público de solicitud de baja.

### [M02-006] Validación de existencia en `jobs` y unificación de límites (`200`) en `/api/auth/saved-jobs`
- **Prioridad:** `P1` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** `[saved-jobs/route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/auth/saved-jobs/route.ts#L27-L102)`, `[me/route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/auth/me/route.ts#L94-L105)`
- **Situación actual (Evidencia verificada):** `POST /api/auth/saved-jobs` (`L78-L98`) inserta en `user_saved_jobs` cualquier `jobId` del array sin comprobar si existe en `jobs`, dejando filas huérfanas si se enviaron IDs caducados o manipulados (que luego `GET /api/auth/saved-jobs` #L32 oculta con `INNER JOIN jobs`). Además, `GET /api/auth/saved-jobs` aplica `LIMIT 100` (`L35`) mientras `GET /api/auth/me` aplica `LIMIT 200` (`L100`), desajustando `savedJobsCount` frente a la lista real.
- **Propuesta de implementación:**
  1. En `POST /api/auth/saved-jobs`, consultar `SELECT id FROM jobs WHERE id IN (...)` para filtrar `validJobIds` antes del `INSERT IGNORE`, devolviendo `{ success: true, synced: validJobIds.length, validJobIds }`.
  2. Unificar el `LIMIT` a `200` en `GET /api/auth/saved-jobs` (y en `syncSchema` / `savedJobsStorage.ts`), devolviendo además `totalCount` real.
- **Cómo verificarlo:** Enviar un `POST /api/auth/saved-jobs` con un ID válido y un ID inexistente (`"fake-999"`) y confirmar `synced === 1` y cero filas huérfanas en `user_saved_jobs`.
- **KPI / Resultado esperado:** Integridad referencial lógica en `user_saved_jobs` y coherencia exacta de contadores entre Header, `/mi-perfil` y `/ofertas-guardadas`.

### [M02-007] Refactor batch en `POST /api/auth/reactions` para eliminar N+1 (hasta 300 queries) y soportar cambio de voto
- **Prioridad:** `P1` | **Impacto:** `Rendimiento` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** `[reactions/route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/auth/reactions/route.ts#L45-L64)`, `[consolidate_production_schema.py](file:///home/raul/proyecto_empleo/backend/consolidate_production_schema.py#L355-L365)`
- **Situación actual (Evidencia verificada):** `POST /api/auth/reactions` (`L47-L62`) ejecuta hasta 3 queries secuenciales por cada reacción local (`SELECT jobs`, `SELECT job_reactions`, `INSERT IGNORE`), generando hasta 300 queries secuenciales al iniciar sesión. Asimismo (`L55`), si ya existe una fila previa en BD para `(job_id, user_id)`, ejecuta `continue` e ignora el cambio de `like` a `dislike` que el usuario hizo sin sesión, sin devolver el mapa consolidado al cliente.
- **Propuesta de implementación:**
  1. En `consolidate_production_schema.py`, añadir índice único aditivo e idempotente `UNIQUE INDEX idx_job_reactions_user_job (user_id, job_id)` (MySQL permite múltiples `NULL` en `user_id` para votos anónimos).
  2. En `api/auth/reactions/route.ts`, validar existencia en 1 query `SELECT id FROM jobs WHERE id IN (...)` y ejecutar un único batch `INSERT INTO job_reactions (job_id, reaction_type, user_id, client_ip_hash, created_at) VALUES ... ON DUPLICATE KEY UPDATE reaction_type = VALUES(reaction_type)`.
  3. Añadir `GET /api/auth/reactions?jobIds=...` (o devolver mapa completo) para reconciliar `localStorage`.
- **Cómo verificarlo:** Sincronizar 20 reacciones locales al hacer login y verificar por profiling que se ejecutan `<= 3` queries MySQL y se actualiza un voto cambiado de `like` a `dislike`.
- **KPI / Resultado esperado:** Reducción de latencia post-login en `>90%` (de ~300ms a <15ms) y cero votos perdidos.

### [M02-008] Limpieza transaccional en `/api/subscribe` ante fallo de envío Double Opt-In
- **Prioridad:** `P1` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Hardening`
- **Archivos exactos:** `[api/subscribe/route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/subscribe/route.ts#L114-L199)`, `[register/route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/auth/register/route.ts#L210-L222)`
- **Situación actual (Evidencia verificada):** A diferencia de `register/route.ts` (`L210-L222`), `POST /api/subscribe` inserta/actualiza `subscribers` (`pending_confirmation`) y escribe en `consent_audit_log` (`L146-L170`) antes de llamar a `sendTransactionalEmail` (`L175`). Si Resend falla (`!mailRes.sent`), retorna HTTP `503` pero deja la fila y la entrada de auditoría huérfanas.
- **Propuesta de implementación:**
  1. Envolver la operación en `START TRANSACTION` / `COMMIT` en `api/subscribe/route.ts` o ejecutar `ROLLBACK` antes de devolver `503` si `requireDoubleOptIn && !mailRes.sent` (evitando bloqueos de lock largos cerrando la transacción solo tras un timeout acotado de `emailSender.ts` de 4.5s, o bien haciendo limpieza explícita `DELETE FROM subscribers WHERE id = ... AND status = 'pending_confirmation'` como en `register/route.ts`).
- **Cómo verificarlo:** Simular `RESEND_API_KEY` inválida en test unitario de `/api/subscribe` con `DOUBLE_OPT_IN_REQUIRED=true` y confirmar retorno `503` sin fila `pending_confirmation` residual.
- **KPI / Resultado esperado:** Consistencia estricta entre entrega de email DOI y estado almacenado en MySQL.

### [M02-009] Separar frecuencia `'once'` de recordatorio de racha frente a las preferencias de alerta de empleo
- **Prioridad:** `P1` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** `[api/subscribe/route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/subscribe/route.ts#L103-L132)`, `[mi-perfil/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/mi-perfil/page.tsx#L902-L912)`, `[me/route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/auth/me/route.ts#L28)`
- **Situación actual (Evidencia verificada):** `api/subscribe/route.ts` (`L104`) establece `frequency = source.includes('reminder') ? 'once' : 'weekly'`. El valor `'once'` no está contemplado en `patchMeSchema` (`me/route.ts` #L28) ni en el `<select>` de `mi-perfil/page.tsx` (`L902-L912`), y además en `L119` `COALESCE(NULLIF(frequency, ''), $3)` ignora `'once'` si el suscriptor ya existía con otra frecuencia. Mientras tanto, la tabla `streak_reminders` ya existe en `consolidate_production_schema.py` (`L445`).
- **Propuesta de implementación:**
  1. Cuando `source === 'streak_reminder'`, persistir el aviso de racha en la tabla dedicada `streak_reminders` (aditiva/ya existente) en lugar de contaminar `subscribers.frequency` con `'once'` o sobrescribir alertas semanales.
  2. Mantener `subscribers.frequency` estrictamente dentro de `['daily', 'weekly', 'biweekly', 'monthly']`.
- **Cómo verificarlo:** Activar recordatorio en `UserStreak` y comprobar en `/mi-perfil` que el selector de frecuencia muestra un valor válido sin desalinearse.
- **KPI / Resultado esperado:** Separación limpia entre alertas de vacantes y recordatorios de racha.

### [M02-010] Visibilidad y revocación selectiva/global de sesiones activas en `/mi-perfil`
- **Prioridad:** `P1` | **Impacto:** `Seguridad/RGPD` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** `[userAuth.ts](file:///home/raul/proyecto_empleo/frontend/lib/userAuth.ts#L212-L237)`, `[mi-perfil/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/mi-perfil/page.tsx#L1026-L1124)`
- **Situación actual (Evidencia verificada):** La tabla `user_sessions` almacena `jti`, `user_agent`, `created_at` y `expires_at`, pero el candidato no puede ver qué dispositivos tienen sesión abierta ni cerrar sesiones remotas sin cambiar su contraseña.
- **Propuesta de implementación:**
  1. Crear `GET /api/auth/sessions` y `DELETE /api/auth/sessions` protegidos por `getCurrentUser()`: listar sesiones activas (`revoked = FALSE AND expires_at > NOW()`) mostrando navegador/SO parseado, fecha de creación y booleano `isCurrent` (usando un hash HMAC corto del `jti` como ID público para no exponer `jti` crudo).
  2. Permitir `DELETE /api/auth/sessions?scope=others` (revoca todas excepto `user.jti`) o un dispositivo concreto.
  3. Añadir la tarjeta "Dispositivos conectados" en la sección Seguridad de `mi-perfil/page.tsx`.
- **Cómo verificarlo:** Abrir sesión en dos navegadores distintos, revocar "Otros dispositivos" desde `/mi-perfil` y comprobar que el segundo navegador recibe `401` en su siguiente `/api/auth/me`.
- **KPI / Resultado esperado:** Mejora sustancial de seguridad percibida y control real de sesiones por el usuario.

### [M02-011] Exportación portable de datos personales en JSON (RGPD Art. 15 y 20) desde `/mi-perfil`
- **Prioridad:** `P1` | **Impacto:** `Seguridad/RGPD` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** `[mi-perfil/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/mi-perfil/page.tsx#L1026-L1124)`, `[me/route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/auth/me/route.ts#L75-L136)`
- **Situación actual (Evidencia verificada):** `/mi-perfil` implementa supresión de cuenta (Art. 17 RGPD) mediante `DELETE /api/auth/me`, pero carece de mecanismo autoservicio para ejercer el derecho de acceso y portabilidad (Art. 15 y 20 RGPD) sin escribir manualmente a soporte.
- **Propuesta de implementación:**
  1. Crear `GET /api/auth/export` autenticado con `getCurrentUser()`, rate-limit estricto (`actionsRateLimiter`, máx. 3/15min), cabeceras `Content-Disposition: attachment; filename="portalempleoit-mis-datos.json"` y `Cache-Control: private, no-store`.
  2. Recopilar en estructura JSON limpia: datos de perfil (`users` sin `password_hash` ni `consent_ip_hash`), preferencias (`subscribers`), ofertas guardadas (`user_saved_jobs` con título/empresa/fecha), reacciones (`job_reactions`) y registro de consentimientos (`consent_audit_log` por `email_hash`).
  3. Añadir botón "Descargar mis datos (JSON)" en el bloque de Seguridad y Privacidad de `mi-perfil/page.tsx`.
- **Cómo verificarlo:** Descargar el JSON autenticado, validar esquema válido y confirmar ausencia total de `password_hash`, tokens o hashes de IP.
- **KPI / Resultado esperado:** Cumplimiento automatizado de Art. 15 y 20 RGPD reduciendo tickets manuales a `contacto@portalempleoit.com`.

### [M02-012] Opciones de retención ("Pasar a semanal" / "Pausar 30 días") tras el clic de baja en `/darse-de-baja`
- **Prioridad:** `P1` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** `[darse-de-baja/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/darse-de-baja/page.tsx#L28-L161)`, `[unsubscribe/route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/unsubscribe/route.ts#L229-L307)`
- **Situación actual (Evidencia verificada):** `darse-de-baja/page.tsx` (`L28-L63`) ejecuta el `POST /api/unsubscribe` automáticamente al montar si vienen `email` y `token`, pasando a la pantalla final `"Suscripción Cancelada"` (`L135-L161`) donde solo hay un botón `"Ir al Buscador General"`. Quien se da de baja por exceso de frecuencia (p. ej. alertas diarias) no tiene una salida rápida de downgrade.
- **Propuesta de implementación:**
  1. Mantener el cumplimiento estricto LSSI/RGPD (la baja se ejecuta sin trabas ni dark patterns), pero en la vista `confirmed === true` de `darse-de-baja/page.tsx` añadir una opción secundaria no intrusiva: `"¿Recibías demasiados correos? Cambia a resumen semanal"` (conservando en estado el `token` verificado antes de limpiarlo de la URL).
  2. Soportar `action: 'downgrade_weekly'` en `POST /api/unsubscribe` validando el mismo `verifyUnsubscribeToken(email, token)` para reactivar únicamente con `frequency = 'weekly'` y registrar el nuevo consentimiento en `consent_audit_log` (bloqueado si existía supresión RGPD Art. 17).
- **Cómo verificarlo:** Confirmar que la baja ocurre inmediatamente al abrir el enlace, y comprobar que pulsar "Cambiar a resumen semanal" restaura `frequency = 'weekly'` y limpia `email_suppression_list` (solo para razón `'unsubscribe'`).
- **KPI / Resultado esperado:** Recuperación del `10–15%` de bajas debidas a saturación de frecuencia diaria sin infringir RGPD/LSSI.

### [M02-013] Toggles de contraseña, validación previa y guardrail de botón en Seguridad de `/mi-perfil`
- **Prioridad:** `P1` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `UX Polish`
- **Archivos exactos:** `[mi-perfil/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/mi-perfil/page.tsx#L500-L553)`, `[mi-perfil/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/mi-perfil/page.tsx#L1032-L1122)`
- **Situación actual (Evidencia verificada):** En `mi-perfil/page.tsx` (`L1032-L1122`), los tres campos de contraseña (`#profile-curr-pwd`, `#profile-new-pwd`, `#profile-delete-pwd`) carecen de botón Mostrar/Ocultar (a diferencia de `/login` y `/registro`), no validan en cliente la regla letra+número de `patchMeSchema`, y `handleDeleteAccount` (`L526`) abre el paso de confirmación `"Confirmar borrado definitivo"` incluso si `deletePassword` está vacío.
- **Propuesta de implementación:**
  1. Añadir toggles Mostrar/Ocultar (`min-h-[44px]`) en los campos de contraseña y validación inline de `newPassword` (`>= 8`, letra y número).
  2. Deshabilitar `"Borrar mi cuenta"` si `!deletePassword.trim()`, limpiar `deleteError` al escribir, y mostrar resumen explícito de lo que se eliminará (`user_saved_jobs`, `user_sessions`, perfil).
- **Cómo verificarlo:** Probar cambio de contraseña con error cliente antes de red y verificar accesibilidad por teclado en los toggles.
- **KPI / Resultado esperado:** Menos errores `400` evitables en `PATCH /api/auth/me` y mejor accesibilidad en móvil.

### [M02-014] Sincronización multi-pestaña de autenticación (`BroadcastChannel`) y refresco tras `?verified=true`
- **Prioridad:** `P1` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** `[clientAuthState.ts](file:///home/raul/proyecto_empleo/frontend/lib/clientAuthState.ts#L28-L99)`, `[mi-perfil/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/mi-perfil/page.tsx#L173-L190)`
- **Situación actual (Evidencia verificada):** `clientAuthState.ts` cachea `cachedState` en memoria de pestaña y `auth_state_changed` es un evento `window` local que no cruza entre pestañas. Si un usuario abre el enlace de verificación o inicia sesión/cierra sesión en otra pestaña, las pestañas previas mantienen estado obsoleto (`emailVerified: false` o datos privados visibles hasta recargar).
- **Propuesta de implementación:**
  1. Integrar en `clientAuthState.ts` un `BroadcastChannel('portal_auth_sync')` (con fallback silencioso si no existe) que emita `{ type: 'auth_changed' | 'saved_changed' }` cuando se llame a `resetSharedAuthState()` o tras login/logout/verify.
  2. En `mi-perfil/page.tsx`, cuando `verifiedParam === 'true'`, ejecutar `resetSharedAuthState()` + broadcast y limpiar `?verified=true` de la URL con `window.history.replaceState`.
- **Cómo verificarlo:** Abrir `/mi-perfil` en pestaña A y verificar email o hacer logout en pestaña B; comprobar actualización automática inmediata en pestaña A sin `F5`.
- **KPI / Resultado esperado:** Estado de sesión coherente en tiempo real en navegación multipestaña.

### [M02-015] Añadir `resetKey` a `TurnstileWidget` y corregir auto-reset prematuro de errores en `SubscribeForm.tsx`
- **Prioridad:** `P1` | **Impacto:** `Conversión` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** `[SubscribeForm.tsx](file:///home/raul/proyecto_empleo/frontend/components/SubscribeForm.tsx#L74-L108)`, `[SubscribeForm.tsx](file:///home/raul/proyecto_empleo/frontend/components/SubscribeForm.tsx#L273-L286)`
- **Situación actual (Evidencia verificada):** `SubscribeForm.tsx` renderiza `<TurnstileWidget className="flex justify-center" />` (`L273`) sin `resetKey`, de modo que si `subscribeUser` devuelve error (p. ej. fallo transitorio o token caducado), el widget mantiene el token gastado y los reintentos fallan con `403`/anti-bot. Además, `L104-L107` borra `message` y pone `status = 'idle'` a los 5 segundos incluso cuando ocurrió un error que el usuario aún está leyendo.
- **Propuesta de implementación:**
  1. Añadir estado `turnstileResetKey` en `SubscribeForm.tsx`, pasarlo a `<TurnstileWidget resetKey={turnstileResetKey} />` e incrementarlo en el bloque `else` (`!result.success`).
  2. Limpiar el error solo cuando el usuario modifique el input de email o envíe de nuevo, evitando que desaparezca a los 5s; y añadir `role="alert"` al `<p>` de error (`L284`) y `role="status"` al de éxito (`L141`).
- **Cómo verificarlo:** Simular error de `subscribeUser` en navegador, verificar que Turnstile se resetea automáticamente y el segundo intento funciona.
- **KPI / Resultado esperado:** Eliminación de fallos falsos en reintentos de suscripción desde sidebar y fichas.

### [M02-016] Flujo guiado post-registro en `/registro` con ayuda para cuentas existentes y Spam
- **Prioridad:** `P1` | **Impacto:** `Conversión` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `UX Polish`
- **Archivos exactos:** `[registro/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/registro/page.tsx#L111-L120)`, `[registro/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/registro/page.tsx#L392-L420)`
- **Situación actual (Evidencia verificada):** Al enviar `/registro`, `infoMsg` muestra un bloque verde debajo de los campos pero mantiene todo el formulario y el botón `"Crear mi cuenta"` visibles e interactivos. Además, si el usuario ya tenía cuenta (respuesta neutra anti-enumeración), no ve un atajo claro a `/recuperar-password`.
- **Propuesta de implementación:**
  1. Cuando `verificationRequired` se haya activado con éxito, reemplazar el formulario por una tarjeta clara de "Revisa tu bandeja de entrada" (manteniendo un botón `"Usar otro correo"`), incluyendo aviso de carpeta Spam, botón de reenvío (`M02-001`), enlace a `/login` y enlace directo `"¿Ya tenías cuenta? Recuperar contraseña"` (`buildAuthHref('/recuperar-password', { lang, next: nextParam })`).
- **Cómo verificarlo:** Completar registro en `/registro` y comprobar que no es posible enviar por error un doble `POST /api/auth/register`.
- **KPI / Resultado esperado:** Menos duplicación de solicitudes `POST /api/auth/register` y menor tasa de soporte por "ya tenía cuenta".

### [M02-017] No destruir cookie `user_session` válida ante errores transitorios de MySQL en `userAuth.ts` y `/api/auth/me`
- **Prioridad:** `P1` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** `[userAuth.ts](file:///home/raul/proyecto_empleo/frontend/lib/userAuth.ts#L243-L293)`, `[me/route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/auth/me/route.ts#L41-L73)`
- **Situación actual (Evidencia verificada):** `getCurrentUser()` (`userAuth.ts` #L289-L292) captura cualquier excepción de MySQL y retorna `null`. Acto seguido, `GET /api/auth/me` (`L56-L72`) comprueba `if (!user)` y, al detectar que existe `rawUserCookie` en la petición (`L66`), **borra la cookie `user_session` del navegador** (`maxAge: 0`). Un microcorte de MySQL o reinicio de servicio expulsa permanentemente a todos los usuarios activos que carguen una página en ese segundo.
- **Propuesta de implementación:**
  1. Extraer `getCurrentUserWithStatus()` en `userAuth.ts` devolviendo `{ user, status: 'authenticated' | 'unauthenticated' | 'invalid_or_revoked' | 'db_error' }`, manteniendo `getCurrentUser()` como wrapper retrocompatible.
  2. En `GET /api/auth/me`: si `status === 'db_error'`, devolver HTTP `503` con `{ authenticated: false, transientError: true }` **sin limpiar la cookie**. Solo borrar la cookie cuando `status === 'invalid_or_revoked'`.
- **Cómo verificarlo:** Simular error de conexión de `pool.query` en test de `GET /api/auth/me` con cookie válida y verificar que la cabecera `Set-Cookie` NO borra `user_session`.
- **KPI / Resultado esperado:** Cero cierres de sesión involuntarios durante reinicios de MySQL o picos de carga en `ecosierraserver`.

### [M02-018] Purga periódica de tokens expirados en BD y evicción ordenada por expiración en `magicTokens.ts`
- **Prioridad:** `P1` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** `[magicTokens.ts](file:///home/raul/proyecto_empleo/frontend/lib/magicTokens.ts#L8-L23)`, `[forgot-password/route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/auth/forgot-password/route.ts#L88-L92)`, `[register/route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/auth/register/route.ts#L180-L184)`
- **Situación actual (Evidencia verificada):** En `magicTokens.ts` (`L15-L22`), si `revokedMagicTokens.size > 2000`, el bucle evicta las primeras 500 entradas por orden de inserción (FIFO) aunque tengan TTL vigente, sin priorizar expiradas. En MySQL, las tablas `user_password_resets`, `user_email_verifications` y `revoked_magic_tokens` nunca purgan filas caducadas desde los endpoints de auth (a diferencia de `user_sessions` en `userAuth.ts` #L219-L223).
- **Propuesta de implementación:**
  1. En `cleanupRevokedMagicTokens()`, eliminar primero todas las entradas con `expiry < now`; si aún supera 2000, ordenar o evictar las de `expiry` más próximo.
  2. Añadir limpieza probabilística (`Math.random() < 0.05`, `DELETE ... WHERE expires_at < $1 LIMIT 250`) en `forgot-password/route.ts` (`user_password_resets`), `resend-verification/route.ts` (`user_email_verifications`) y `magicTokens.ts` (`revoked_magic_tokens`).
- **Cómo verificarlo:** Test unitario de `cleanupRevokedMagicTokens` verificando que conserva tokens vigentes y elimina expirados, y verificación de queries `DELETE ... LIMIT 250`.
- **KPI / Resultado esperado:** Crecimiento acotado de tablas de tokens en MySQL y RAM estable en el proceso PM2.

### [M02-019] Conversión en 1 paso de sesión Magic Link (`authMode === 'magic'`) a cuenta completa en `/mi-perfil`
- **Prioridad:** `P1` | **Impacto:** `Retención` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** `[mi-perfil/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/mi-perfil/page.tsx#L257-L339)`, `[mi-perfil/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/mi-perfil/page.tsx#L731-L852)`, `[magic-session/route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/auth/magic-session/route.ts#L31-L48)`
- **Situación actual (Evidencia verificada):** Los suscriptores históricos del boletín que entran por enlace mágico (`authMode === 'magic'`) tienen acceso solo a `Configuración de Alertas`, Racha y Referidos, pero `mi-perfil/page.tsx` oculta las secciones de Perfil, Control de Correos y Seguridad (`authMode === 'session'`), y no les permite guardar ofertas en MySQL (`handleRemoveSavedJob` #L560 solo borra en local) ni crear contraseña aprovechando que ya demostraron propiedad del email.
- **Propuesta de implementación:**
  1. Crear `POST /api/auth/upgrade-magic` protegido por cookie `portal_magic_session` (`getCurrentMagicSessionEmail()`): si no existe fila en `users` para ese email, crear cuenta con `email_verified = TRUE` y `email_notifications_enabled = TRUE` (sincronizando `subscribers.user_id`), emitir cookie `user_session`, y limpiar `portal_magic_session`.
  2. Mostrar una tarjeta destacada en `mi-perfil/page.tsx` cuando `authMode === 'magic'` con campos `"Tu nombre"` y `"Elige una contraseña"` para activar la cuenta completa en 1 clic.
- **Cómo verificarlo:** Entrar vía magic link, completar el upgrade en `/mi-perfil` y comprobar emisión de `user_session` y migración inmediata de `saved_jobs` locales a `user_saved_jobs`.
- **KPI / Resultado esperado:** Migración fluida de suscriptores pasivos a usuarios registrados con retención en nube (`+20%` adopción de cuentas).

### [M02-020] Hardening de sanitización y preservación de parámetros en páginas redirect de candidato
- **Prioridad:** `P2` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `Refactor`
- **Archivos exactos:** `[verificar-email/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/verificar-email/page.tsx#L10-L19)`, `[guardados/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/guardados/page.tsx#L7-L11)`, `[perfil/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/perfil/page.tsx#L15-L24)`, `[preferencias/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/preferencias/page.tsx#L7-L16)`
- **Situación actual (Evidencia verificada):** `verificar-email/page.tsx` (`L13`) valida `sp.next` manualmente con `startsWith('/') && !startsWith('//')` sin usar `sanitizeNextUrl` (que también bloquea backslashes `\` y URLs con esquema embebido). Por su parte, `perfil/page.tsx` y `preferencias/page.tsx` propagan `['email', 'token', 'lang', 'verified']` pero omiten `next`, y `guardados/page.tsx` solo reenvía `lang`.
- **Propuesta de implementación:**
  1. Usar `sanitizeNextUrl` de `@/lib/urlSafety` en `verificar-email/page.tsx`.
  2. Añadir `'next'` (sanitizado con `sanitizeNextUrl`) a la lista blanca de parámetros propagados en `perfil/page.tsx` y `preferencias/page.tsx`.
- **Cómo verificarlo:** Probar `/verificar-email?token=abc&next=/\evil.com` y confirmar que `next` se descarta de forma segura.
- **KPI / Resultado esperado:** Consistencia defensiva en todos los entrypoints alias de candidato.

---

## Bloque B — Retención Recurrente, Onboarding Progresivo y Personalización de Alertas (`M02-021`..`M02-035`)

### [M02-021] Segmentación de notificaciones Push OneSignal por stack tecnológico y modalidad remota
- **Prioridad:** `P1` | **Impacto:** `Retención` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** `[PushSubscribe.tsx](file:///home/raul/proyecto_empleo/frontend/components/PushSubscribe.tsx#L40-L64)`, `[mi-perfil/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/mi-perfil/page.tsx#L433-L498)`, `[SubscribeForm.tsx](file:///home/raul/proyecto_empleo/frontend/components/SubscribeForm.tsx#L88-L96)`
- **Situación actual (Evidencia verificada):** `PushSubscribe.tsx` (`L55-L56`) llama a `OneSignal.User.PushSubscription.optIn()` sin asignar tags de segmentación (`OneSignal.User.addTags`). Todos los suscriptores push reciben las mismas alertas genéricas sin distinguir si buscan React, Python o solo remoto.
- **Propuesta de implementación:**
  1. Crear un helper seguro sin PII (solo tags técnicos no identificativos: `techs`, `remote_only`, `lang`) que invoque `OneSignal.User.addTags({ tech_stack: ..., remote_only: ..., lang })` al pulsar "Activar Notificaciones" en `PushSubscribe.tsx` (leyendo `subscriber_tech_keywords` de `localStorage` o preferencias en `getSharedAuthState()`).
  2. Sincronizar esos mismos tags cuando el candidato guarde preferencias en `mi-perfil/page.tsx` (`handleSavePreferences`) o se suscriba en `SubscribeForm.tsx` si ya tiene `Notification.permission === 'granted'`.
  3. Permitir elegir 1–3 stacks rápidos en `PushSubscribe.tsx` si el usuario anónimo aún no tiene preferencias locales.
- **Cómo verificarlo:** Activar push tras elegir `python,aws` y verificar en DevTools que `OneSignal.User.addTags` recibe `{ tech_stack: 'python,aws', remote_only: '0', lang: 'es' }` sin ningún email ni UUID.
- **KPI / Resultado esperado:** Incremento del CTR de notificaciones push (`+25–35%`) y reducción de bajas tempranas en OneSignal.

### [M02-022] Limpieza de listener y manejo de permisos bloqueados en `PushSubscribe.tsx`
- **Prioridad:** `P1` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** `[PushSubscribe.tsx](file:///home/raul/proyecto_empleo/frontend/components/PushSubscribe.tsx#L17-L64)`
- **Situación actual (Evidencia verificada):** `PushSubscribe.tsx` (`L33-L35`) registra `OneSignal.User.PushSubscription.addEventListener("change", ...)` dentro de `useEffect` sin eliminarlo en el `return` de desmontaje (causando fugas de estado en navegaciones SPA). Además (`L40-L63`), si el SDK de OneSignal es bloqueado por un adblocker o el usuario tiene `Notification.permission === 'denied'`, `setLoading(true)` nunca se resuelve o no explica al usuario cómo desbloquear permisos en el navegador.
- **Propuesta de implementación:**
  1. Guardar la función callback y llamar a `removeEventListener("change", cb)` en el cleanup del `useEffect` (con bandera `active = false`).
  2. Comprobar `Notification.permission === 'denied'` al montar y al pulsar: deshabilitar o mostrar aviso claro ("Las notificaciones están bloqueadas en tu navegador; actívalas desde el candado de la barra de direcciones").
  3. Añadir un `setTimeout(..., 4500)` de guarda en `handleSubscribe` para liberar `loading` si `OneSignalDeferred` no responde.
- **Cómo verificarlo:** Probar en navegador con permiso de notificaciones denegado y con bloqueo de dominio de OneSignal; verificar que el botón nunca queda atascado en `"Procesando..."`.
- **KPI / Resultado esperado:** Cero fugas de memoria en desmontaje y UX clara ante bloqueadores/permisos denegados.

### [M02-023] Escudo de racha semanal ("Freeze" automático) y sincronización en vivo de `/api/streak` con `/mi-perfil`
- **Prioridad:** `P1` | **Impacto:** `Retención` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** `[api/streak/route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/streak/route.ts#L63-L135)`, `[UserStreak.tsx](file:///home/raul/proyecto_empleo/frontend/components/UserStreak.tsx#L78-L168)`, `[mi-perfil/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/mi-perfil/page.tsx#L153-L158)`
- **Situación actual (Evidencia verificada):** `computeNextStreak` (`api/streak/route.ts` #L70-L83) reinicia la racha a `1` en cuanto `diffDays > 1`, penalizando a candidatos que descansan un día de fin de semana. Por otra parte, `mi-perfil/page.tsx` (`L153-L158`) lee `streakCount` únicamente desde `localStorage.getItem('portal_streak_data')` sin consultar al servidor si el usuario inicia sesión desde un dispositivo nuevo.
- **Propuesta de implementación:**
  1. Añadir columna aditiva en `backend/consolidate_production_schema.py`: `ensure_column("users", "streak_freeze_used_at", "DATE NULL")` y campo opcional `lastFreezeDate` en el payload HMAC `portal_streak_sig`.
  2. En `computeNextStreak`, si `diffDays === 2` y `existing.count >= 5` y no se usó freeze en los últimos 7 días, conservar la racha (`count + 1` o mantener `count`) consumiendo el escudo semanal.
  3. Incluir `streakCount` en `GET /api/auth/me` (o añadir `GET /api/streak`) para hidratar `mi-perfil/page.tsx` en cualquier dispositivo.
- **Cómo verificarlo:** Simular en test unitario de `computeNextStreak` un salto de 2 días con `count = 6` sin freeze reciente y comprobar preservación de racha; verificar segunda falta consecutiva reinicia a `1`.
- **KPI / Resultado esperado:** Retención a 14 y 30 días de usuarios con racha activa (`+15–20%` menos abandono tras perder racha en fin de semana).

### [M02-024] Recordatorio de racha en 1 clic para usuarios autenticados y gestión del email capturado en `UserStreak.tsx`
- **Prioridad:** `P1` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `UX Polish`
- **Archivos exactos:** `[UserStreak.tsx](file:///home/raul/proyecto_empleo/frontend/components/UserStreak.tsx#L170-L218)`, `[UserStreak.tsx](file:///home/raul/proyecto_empleo/frontend/components/UserStreak.tsx#L301-L360)`
- **Situación actual (Evidencia verificada):** El modal de `UserStreak.tsx` (`L301-L359`) siempre exige introducir email manualmente, completar `TurnstileWidget` y aceptar privacidad para activar el recordatorio, incluso cuando el candidato ya tiene sesión iniciada con correo verificado. Además, una vez `emailSaved` es `true`, solo muestra `"Recordatorio activado correctamente"` (`L357`) sin mostrar qué email se registró ni ofrecer desactivarlo o cambiarlo.
- **Propuesta de implementación:**
  1. Al abrir el modal en `UserStreak.tsx`, consultar `getSharedAuthState()`: si está autenticado y `emailVerified`, mostrar interruptor directo `"Activar aviso diario antes de perder tu racha (${user.email})"` sin pedir email ni Turnstile.
  2. Si `emailSaved === true` en local, mostrar el email enmascarado (`la***@gmail.com`) con enlace `"Cambiar"` o `"Desactivar"` (limpiando `emailCaptured` de `portal_streak_data` y llamando a baja si procede).
- **Cómo verificarlo:** Abrir modal de racha autenticado y activar recordatorio en 1 clic; comprobar persistencia sin fricción.
- **KPI / Resultado esperado:** Mayor conversión de activación de recordatorios de racha entre usuarios logueados (`+30%`).

### [M02-025] Buscador, filtros rápidos (Activas / Salario / Remoto) y comparador directo en `/ofertas-guardadas`
- **Prioridad:** `P1` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** `[ofertas-guardadas/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/ofertas-guardadas/page.tsx#L254-L305)`, `[CompareJobButton.tsx](file:///home/raul/proyecto_empleo/frontend/components/CompareJobButton.tsx#L19-L101)`
- **Situación actual (Evidencia verificada):** `ofertas-guardadas/page.tsx` (`L254-L305`) lista todas las ofertas guardadas en orden plano sin búsqueda ni filtros, y no integra `CompareJobButton` para enviar vacantes seleccionadas al comparador.
- **Propuesta de implementación:**
  1. Añadir barra superior compacta en `ofertas-guardadas/page.tsx` (visible cuando `savedJobs.length >= 3`) con input de filtrado por título/empresa/ubicación, toggles `"Ocultar expiradas"`, `"Con salario"`, `"Solo remoto"` y ordenación (`Más recientes` / `Mayor salario`).
  2. Incluir `<CompareJobButton job={...} />` junto a `"Ver oferta"` y `"Quitar"` en cada fila (`L286-L300`) para comparar en 1 clic entre favoritas.
- **Cómo verificarlo:** Guardar 5 ofertas (incluyendo 1 expirada y 1 remota), probar cada filtro y añadir 2 al comparador desde `/ofertas-guardadas`.
- **KPI / Resultado esperado:** Mayor uso de `/comparar-ofertas` y mejor tasa de postulación desde guardados.

### [M02-026] Pipeline personal de candidaturas ("Guardada → Aplicada → Entrevista → Descartada") y notas privadas
- **Prioridad:** `P1` | **Impacto:** `Retención` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** `[consolidate_production_schema.py](file:///home/raul/proyecto_empleo/backend/consolidate_production_schema.py#L589-L597)`, `[saved-jobs/route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/auth/saved-jobs/route.ts#L27-L102)`, `[ofertas-guardadas/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/ofertas-guardadas/page.tsx#L254-L305)`, `[savedJobsStorage.ts](file:///home/raul/proyecto_empleo/frontend/lib/savedJobsStorage.ts#L14-L30)`
- **Situación actual (Evidencia verificada):** `user_saved_jobs` solo guarda `(user_id, job_id, saved_at)`. El candidato que vuelve varias veces al portal durante su búsqueda de empleo no puede marcar a qué vacantes ya ha aplicado, qué ofertas tiene en entrevista ni guardar una nota rápida (p. ej. contacto o rango negociado).
- **Propuesta de implementación:**
  1. Añadir columnas aditivas e idempotentes en `consolidate_production_schema.py`:
     - `ensure_column("user_saved_jobs", "application_status", "ENUM('saved','applied','interview','offer','rejected') NOT NULL DEFAULT 'saved'")`
     - `ensure_column("user_saved_jobs", "applied_at", "TIMESTAMP NULL")`
     - `ensure_column("user_saved_jobs", "personal_note", "VARCHAR(500) NULL")`
  2. Exponer `PATCH /api/auth/saved-jobs` (validado con Zod, `actionsRateLimiter`) para actualizar `application_status` y `personal_note` sobre `(user_id, job_id)` y devolverlos en `GET /api/auth/saved-jobs`.
  3. En `ofertas-guardadas/page.tsx` y `mi-perfil/page.tsx`, añadir selector de estado tipo pill (`Guardada` / `Aplicada` / `Entrevista` / `Oferta` / `Descartada`) y campo colapsable de nota personal (con espejo local en `LocalSavedJob` para anónimos).
- **Cómo verificarlo:** Ejecutar `consolidate_production_schema.py` en staging, cambiar estado a `applied` + nota en `/ofertas-guardadas`, recargar y confirmar persistencia en MySQL.
- **KPI / Resultado esperado:** Transforma el bookmark pasivo en un tracker de búsqueda de empleo que multiplica las visitas recurrentes semanales (`+35%` retención de usuarios registrados).

### [M02-027] Exponer operador `OR/AND` en `/mi-perfil`, ampliar catálogo de stacks y permitir keywords personalizadas
- **Prioridad:** `P1` | **Impacto:** `Conversión` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** `[mi-perfil/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/mi-perfil/page.tsx#L42-L55)`, `[mi-perfil/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/mi-perfil/page.tsx#L104-L140)`, `[mi-perfil/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/mi-perfil/page.tsx#L868-L936)`, `[registro/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/registro/page.tsx#L10-L23)`
- **Situación actual (Evidencia verificada):** `mi-perfil/page.tsx` ya declara `const [operator, setOperator] = useState<'OR' | 'AND'>('OR')` (`L104`), lo lee desde `tech_keywords_json` (`L129`) y lo serializa al guardar (`L443`), **pero no renderiza ningún control UI para cambiar `operator`**! Además, `TECH_LIST` (`L42-L55`) y `TECH_OPTIONS` (`registro/page.tsx` #L10-L23) están limitados a 12 botones fijos, sin stacks clave como `typescript`, `kubernetes`, `qa`, `cybersecurity`, `ai/ml`, `rust` ni tags libres.
- **Propuesta de implementación:**
  1. Añadir el selector `OR` ("Alguna de estas tecnologías") vs `AND` ("Todas a la vez") en `mi-perfil/page.tsx` (equivalente a `SubscribeForm.tsx` #L224-L242) y en `registro/page.tsx`.
  2. Ampliar `TECH_LIST` / `TECH_OPTIONS` en una constante compartida (`frontend/lib/techOptions.ts`) e incluir un mini-input `"Añadir otra keyword (ej. Kubernetes, Rust)"` con chips removibles (máx. 8 personalizadas, sanitizadas `a-z0-9.+#/-`).
  3. Añadir preferencia opcional de `minSalaryPref` (aditiva `ensure_column("subscribers", "min_salary_pref", "INT UNSIGNED NULL")` en `consolidate_production_schema.py`) para futuras alertas filtradas por banda salarial.
- **Cómo verificarlo:** Elegir operador `AND` + keyword personalizada `kubernetes` en `/mi-perfil`, guardar, recargar y verificar en `tech_keywords_json` que ambos persisten.
- **KPI / Resultado esperado:** Alertas por email mucho más precisas (`+20%` tasa de apertura/clic en alertas personalizadas).

### [M02-028] Previsualización en vivo del volumen de ofertas coincidentes al configurar alertas
- **Prioridad:** `P1` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** `[mi-perfil/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/mi-perfil/page.tsx#L854-L938)`, `[SubscribeForm.tsx](file:///home/raul/proyecto_empleo/frontend/components/SubscribeForm.tsx#L173-L265)`
- **Situación actual (Evidencia verificada):** Ni en `mi-perfil/page.tsx` ni en `SubscribeForm.tsx` sabe el usuario cuántas vacantes reales encajan con sus filtros antes de guardar. Si selecciona 4 tecnologías con `AND` + `Solo remoto`, puede configurar una alerta que genere 0 envíos semanales sin darse cuenta.
- **Propuesta de implementación:**
  1. Con un `debounce` de 350ms al cambiar `selectedTechs`, `remoteOnly` o `operator`, consultar `/api/jobs?countOnly=1&techs=...&remote=...&op=...` (endpoint ligero en caché Redis de 5 min) y mostrar una píldora informativa: `"~24 ofertas activas esta semana cumplen estos criterios"`.
  2. Si el resultado es `0` con `operator === 'AND'`, mostrar alerta amable: `"Con 'Todas (AND)' no hay vacantes activas ahora; prueba 'Alguna (OR)' para recibir más oportunidades."`.
- **Cómo verificarlo:** Marcar 5 stacks con `AND` en `/mi-perfil` y verificar aparición de aviso preventivo y actualización al cambiar a `OR`.
- **KPI / Resultado esperado:** Reducción drástica de suscriptores con alertas vacías (`0` ofertas/semana) y mayor CTR en correos.

### [M02-029] Control de borrado, insignia de "Ya guardada" y deduplicación de escritura en `RecentlyViewed.tsx`
- **Prioridad:** `P1` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `UX Polish`
- **Archivos exactos:** `[RecentlyViewed.tsx](file:///home/raul/proyecto_empleo/frontend/components/RecentlyViewed.tsx#L15-L112)`
- **Situación actual (Evidencia verificada):** `RecentlyViewedTracker` (`L15-L48`) re-escribe `localStorage` y dispara `recently_viewed_updated` incluso si el usuario recarga la misma oferta que ya encabezaba la lista (`list[0].id === currentId`). Además, `RecentlyViewedList` (`L50-L112`) no ofrece botón `"Limpiar historial"`, no muestra salario aunque lo guarda (`ViewedJob.salary` #L12), ni indica si una oferta vista ya fue guardada.
- **Propuesta de implementación:**
  1. En `RecentlyViewedTracker`, si `list[0] && String(list[0].id) === currentId && list[0].title === job.title`, evitar re-escribir `localStorage` y emitir evento innecesario.
  2. En `RecentlyViewedList`, añadir botón accesible `"Limpiar"` en la cabecera (44×44px, elimina `recently-viewed-jobs` y dispara `recently_viewed_updated`), mostrar salario si existe y marcar con icono estrella sutil si el `id` está en `readLocalSavedJobs()`.
- **Cómo verificarlo:** Visitar 2 ofertas, verificar la insignia de guardada si se guarda una de ellas, recargar la misma oferta y comprobar que no se dispara re-escritura redundante; pulsar `"Limpiar"` y verificar que el bloque desaparece.
- **KPI / Resultado esperado:** Mejor control de privacidad local y mayor utilidad del widget lateral de historial.

### [M02-030] Checklist de Onboarding Progresivo en `/mi-perfil` (completitud del candidato)
- **Prioridad:** `P1` | **Impacto:** `Conversión` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** `[mi-perfil/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/mi-perfil/page.tsx#L725-L760)`
- **Situación actual (Evidencia verificada):** Un candidato que inicia sesión por primera vez en `/mi-perfil` aterriza directamente en formularios técnicos sin una guía clara de activación ni indicación de qué pasos ya completó para sacar partido al portal.
- **Propuesta de implementación:**
  1. Renderizar en la parte superior de la columna principal de `mi-perfil/page.tsx` (cuando `authMode === 'session'` y algún paso esté pendiente) un bloque ligero `"Completa tu configuración (X/4)"` con barra de progreso y enlaces/scroll directo a: (1) Verificar correo, (2) Elegir al menos 1 tecnología de alerta, (3) Guardar al menos 1 oferta, (4) Invitar a 1 compañero o mantener racha >= 3 días.
  2. Persistir opción de ocultar ("Descartar guía") en `localStorage` por `user.uuid` si el usuario lo prefiere.
- **Cómo verificarlo:** Entrar con cuenta recién creada (sin tecnologías ni guardados), completar pasos 1–3 y comprobar que la barra avanza y desaparece al llegar a 4/4.
- **KPI / Resultado esperado:** Aumento de usuarios que configuran stack y guardan primera oferta en su primera sesión (`+25%` activación D1).

### [M02-031] Destino con feedback y onboarding inmediato tras confirmar Double Opt-In (`?confirmed=true`)
- **Prioridad:** `P1` | **Impacto:** `Conversión` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** `[confirm/route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/subscribe/confirm/route.ts#L167-L186)`, `[mi-perfil/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/mi-perfil/page.tsx#L636-L645)`
- **Situación actual (Evidencia verificada):** `POST /api/subscribe/confirm` (`L186`) redirige tras confirmar una suscripción estándar a `${baseUrl}/?confirmed=true`. Sin embargo, `/mi-perfil` solo maneja `verifiedParam` (`?verified=true`) y los usuarios que confirman su correo desde `SubscribeForm` o `UserStreak` no reciben un paso natural para completar su cuenta gratuita o afinar sus alertas.
- **Propuesta de implementación:**
  1. En `api/subscribe/confirm/route.ts` (`L186`), cuando la confirmación corresponde a un suscriptor estándar, generar opcionalmente un enlace temporal seguro o redirigir a `/mi-perfil?confirmed=true` (o mantener `/?confirmed=true` si no hay cuenta y mostrar en `/mi-perfil` el banner de bienvenida para `?confirmed=true`), invitando a afinar tecnologías o crear contraseña sin repetir correo.
  2. Si `subscribers.user_id` existe y el usuario tiene sesión activa, redirigir directamente a `/mi-perfil?confirmed=true`.
- **Cómo verificarlo:** Confirmar DOI desde `/api/subscribe/confirm` y verificar banner claro de confirmación + acceso directo a configuración de alertas.
- **KPI / Resultado esperado:** Conversión de nuevos suscriptores DOI a perfiles con stack personalizado (`+18%`).

### [M02-032] Centralización Singleton de toasts en `SaveJobButton.tsx` (evitar apilamiento de portales y soporte `Escape`)
- **Prioridad:** `P2` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Refactor`
- **Archivos exactos:** `[SaveJobButton.tsx](file:///home/raul/proyecto_empleo/frontend/components/SaveJobButton.tsx#L203-L334)`
- **Situación actual (Evidencia verificada):** Cada instancia de `SaveJobButton` en un listado de 20 vacantes monta su propio `createPortal(renderToast(), document.body)` (`L310`, `L332`). Si un usuario guarda 2 ofertas seguidas en menos de 8.5 segundos, dos elementos `fixed right-4 z-[88]` se superponen exactamente uno encima del otro, tapando botones y duplicando regiones `aria-live="polite"`.
- **Propuesta de implementación:**
  1. Extraer el toast a un componente `SaveJobToastHost` montado una única vez (o gestionado vía módulo singleton de eventos `portal_save_toast` en `savedJobsStorage.ts`), cerrando automáticamente cualquier toast previo al mostrar el nuevo y mostrando conteo acumulado si guarda varias seguidas.
  2. Añadir listener de tecla `Escape` para cerrar el toast de inmediato.
- **Cómo verificarlo:** Guardar 3 ofertas rápidas en el listado principal y confirmar que siempre hay 1 único toast limpio en pantalla y `Escape` lo cierra.
- **KPI / Resultado esperado:** Mejor accesibilidad ARIA y cero colisiones visuales en listados densos.

### [M02-033] Reconciliación en vivo de `ReactionButton.tsx` con estado autenticado de BD
- **Prioridad:** `P2` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** `[ReactionButton.tsx](file:///home/raul/proyecto_empleo/frontend/components/ReactionButton.tsx#L19-L76)`, `[reactions/route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/auth/reactions/route.ts#L21-L67)`
- **Situación actual (Evidencia verificada):** `ReactionButton.tsx` (`L19-L31`) solo consulta `localStorage.getItem('react:' + jobId)` al montar y ante evento `storage`. Si un candidato inició sesión en un navegador nuevo donde ya había votado antes en otro dispositivo (dato guardado en `job_reactions`), la UI muestra el botón sin marcar; tampoco escucha `auth_state_changed`.
- **Propuesta de implementación:**
  1. Añadir `GET /api/auth/reactions` (protegido por `getCurrentUser()`) o incluir `userReactions` paginadas/recientes en `clientAuthState.ts` (o consulta batch para `jobIds` visibles).
  2. En `ReactionButton.tsx`, escuchar `auth_state_changed` y al autenticar sincronizar con `getSharedAuthState()` para reflejar el voto persistido en `job_reactions`.
- **Cómo verificarlo:** Votar una oferta en Navegador A autenticado, abrir la misma oferta en Navegador B con la misma cuenta y comprobar que aparece marcada como `aria-pressed="true"`.
- **KPI / Resultado esperado:** Consistencia multidispositivo del feedback de calidad de vacantes.

### [M02-034] Botón "Ver ofertas similares" para vacantes expiradas en `/ofertas-guardadas` y `/mi-perfil`
- **Prioridad:** `P2` | **Impacto:** `Retención` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `UX Polish`
- **Archivos exactos:** `[ofertas-guardadas/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/ofertas-guardadas/page.tsx#L272-L300)`, `[mi-perfil/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/mi-perfil/page.tsx#L985-L1017)`
- **Situación actual (Evidencia verificada):** Cuando una oferta guardada expira, tanto `/ofertas-guardadas` (`L272-L278`) como `/mi-perfil` (`L985-L993`) avisan cuántos días faltan para su borrado (`40d` de gracia), pero dejan únicamente el botón `"Ver oferta"` hacia una ficha cerrada.
- **Propuesta de implementación:**
  1. Si `job.isExpired` es `true`, añadir un CTA principal o secundario `"Buscar similares →"` que navegue a `/?q=${encodeURIComponent(cleanRoleKeywords)}` (extrayendo 2–3 palabras clave limpias del título sin ruido), convirtiendo el fin de vida de una vacante en tráfico de búsqueda activo.
  2. Mantener `"Ver detalle"` como botón secundario durante la ventana de gracia de 40 días.
- **Cómo verificarlo:** Marcar una oferta guardada como `is_active = 0` en BD de prueba y comprobar en `/ofertas-guardadas` y `/mi-perfil` que el CTA `"Buscar similares →"` redirige a una búsqueda útil con resultados.
- **KPI / Resultado esperado:** Recuperación de sesiones que terminaban en rebote al encontrar vacantes cerradas (`+15%` páginas vistas por usuario recurrente).

### [M02-035] Corregir semántica de limpieza de `tech_keywords` en `emailSync.ts` al desmarcar todas las tecnologías
- **Prioridad:** `P2` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** `[emailSync.ts](file:///home/raul/proyecto_empleo/frontend/lib/emailSync.ts#L50-L124)`, `[mi-perfil/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/mi-perfil/page.tsx#L441-L456)`
- **Situación actual (Evidencia verificada):** En `mi-perfil/page.tsx` (`L441`), si el candidato desmarca todas sus tecnologías (`selectedTechs = []`), envía `techKeywords: ""` a `PATCH /api/auth/me`. En `emailSync.ts` (`L118`), `params.techKeywords ? cleanTech : ''` evalúa `""` como falsy, enviando `''` a `COALESCE(NULLIF($2, ''), tech_keywords)` (`L111`) —con lo cual **conserva las tecnologías antiguas** en MySQL en vez de restablecer `'todas'`, aunque `tech_keywords_json` sí se guarda como `{"keywords":[]}`!
- **Propuesta de implementación:**
  1. Cambiar la comprobación en `emailSync.ts` (`L118-L120`) de truthiness (`params.techKeywords ? ...`) a `params.techKeywords !== undefined`: si `params.techKeywords === ''`, asignar explícitamente `'todas'` (o sincronizar con `techKeywordsJson`) para que `tech_keywords` y `tech_keywords_json` nunca discrepen.
  2. Hacer lo mismo para `locationPref !== undefined` y `frequency !== undefined`.
- **Cómo verificarlo:** Tener `react,node` en BD, desmarcar todo en `/mi-perfil`, guardar y verificar que `subscribers.tech_keywords` pasa a `'todas'` en consonancia con `tech_keywords_json`.
- **KPI / Resultado esperado:** Cero desajuste entre `tech_keywords` (usado por scripts legacy/mailers) y `tech_keywords_json`.

---

## Bloque C — Comparador Avanzado, Loops de Referidos, SEO, Rendimiento y Refactor (`M02-036`..`M02-050`)

### [M02-036] Vista responsive en móvil sin scroll horizontal forzado (`min-w-[800px]`) en `/comparar-ofertas`
- **Prioridad:** `P1` | **Impacto:** `UX` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `UX Polish`
- **Archivos exactos:** `[CompareClientHelper.tsx](file:///home/raul/proyecto_empleo/frontend/app/comparar-ofertas/CompareClientHelper.tsx#L135-L264)`
- **Situación actual (Evidencia verificada):** `CompareClientHelper.tsx` (`L137`) envuelve la matriz comparativa en `<div className="min-w-[800px] divide-y divide-[var(--border-subtle)]">`. En dispositivos móviles (`360–430px`), la tabla obliga a hacer scroll horizontal continuo perdiendo de vista la columna de etiquetas ("Salario", "Ubicación", "Categoría").
- **Propuesta de implementación:**
  1. Mantener la tabla actual para `md:`+ añadiendo `sticky left-0 bg-[var(--bg-surface)] z-10` a la columna de etiquetas.
  2. Para `< md` (`md:hidden`), renderizar tarjetas apiladas por criterio ("Salario", "Ubicación", "Modalidad", "Publicación") o comparativa de 2 columnas con selector de ofertas A vs B, manteniendo botones de quitar/ver >= 44px.
- **Cómo verificarlo:** Probar `/comparar-ofertas?ids=...` en viewport 390×844 en Chrome DevTools y confirmar cero overflow horizontal no deseado.
- **KPI / Resultado esperado:** Usabilidad real en móvil (`+30%` clics hacia `"Ver oferta →"` desde `/comparar-ofertas` en smartphone).

### [M02-037] Análisis inteligente en `/comparar-ofertas`: ganador salarial, `is_active`, `work_mode` y `seniority_level`
- **Prioridad:** `P1` | **Impacto:** `UX` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** `[comparar-ofertas/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/comparar-ofertas/page.tsx#L49-L56)`, `[CompareClientHelper.tsx](file:///home/raul/proyecto_empleo/frontend/app/comparar-ofertas/CompareClientHelper.tsx#L10-L25)`, `[CompareClientHelper.tsx](file:///home/raul/proyecto_empleo/frontend/app/comparar-ofertas/CompareClientHelper.tsx#L175-L242)`
- **Situación actual (Evidencia verificada):** `comparar-ofertas/page.tsx` (`L50-L51`) selecciona `is_active` de `jobs`, pero `CompareClientHelper.tsx` nunca lo renderiza (puede mostrar como vigente una oferta ya cerrada). Tampoco consulta ni muestra `work_mode` ni `seniority_level` (disponibles en `jobs` según `consolidate_production_schema.py` #L605-L608), ni resalta qué oferta ofrece el mejor salario comparable.
- **Propuesta de implementación:**
  1. Ampliar la query en `comparar-ofertas/page.tsx` (`L50-L51`) para seleccionar `work_mode`, `seniority_level` y `expired_at` (y devolverlos también en el endpoint `/api/jobs?ids=...` si se carga desde `localStorage`).
  2. En `CompareClientHelper.tsx`, calcular `maxComparableSalary` usando `salary_max`/`salary_min` convertidos con la lógica de `formatSalaryEur`, destacando la celda ganadora con badge `"Mejor salario"`; mostrar fila de `Modalidad` (`Remoto`/`Híbrido`/`Presencial`) + `Nivel` (`Junior`/`Mid`/`Senior`/`Lead`) y aviso claro si `!is_active`.
- **Cómo verificarlo:** Comparar 3 ofertas con salarios distintos y 1 expirada; verificar badge `"Mejor salario"` y etiqueta `"Oferta cerrada"`.
- **KPI / Resultado esperado:** Comparador verdaderamente útil para toma de decisiones, aumentando el tiempo en página y conversión de aplicación.

### [M02-038] Completar huecos vacíos del comparador directamente desde Ofertas Guardadas y Vistas Recientemente
- **Prioridad:** `P1` | **Impacto:** `Conversión` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** `[CompareClientHelper.tsx](file:///home/raul/proyecto_empleo/frontend/app/comparar-ofertas/CompareClientHelper.tsx#L155-L160)`, `[savedJobsStorage.ts](file:///home/raul/proyecto_empleo/frontend/lib/savedJobsStorage.ts#L41-L163)`
- **Situación actual (Evidencia verificada):** Cuando el usuario compara 1 o 2 ofertas, `CompareClientHelper.tsx` (`L155-L159`) pinta celdas estáticas `"Vacío"`, obligándole a salir de `/comparar-ofertas` para buscar otra oferta que añadir.
- **Propuesta de implementación:**
  1. Leer `readLocalSavedJobs()` y `recently-viewed-jobs` en `CompareClientHelper.tsx` filtrando las ya presentes en `localJobs`.
  2. Cuando `localJobs.length < 3` y existan candidatas disponibles, renderizar en el hueco `"Vacío"` (o bajo la tabla) un selector rápido `"+ Añadir desde tus guardadas/recientes"` que agregue la oferta elegida vía `writeComparedJobIds` y recargue `localJobs` al instante.
- **Cómo verificarlo:** Tener 2 guardadas, abrir `/comparar-ofertas` con 1 oferta y añadir la segunda desde el slot vacío sin salir de la página.
- **KPI / Resultado esperado:** Menos abandonos en comparaciones incompletas de 1 sola oferta.

### [M02-039] Botón "Compartir comparación", `SaveJobButton` inline y preservación de `?lang=en` en `CompareClientHelper.tsx`
- **Prioridad:** `P1` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** `[CompareClientHelper.tsx](file:///home/raul/proyecto_empleo/frontend/app/comparar-ofertas/CompareClientHelper.tsx#L65-L99)`, `[CompareClientHelper.tsx](file:///home/raul/proyecto_empleo/frontend/app/comparar-ofertas/CompareClientHelper.tsx#L243-L263)`
- **Situación actual (Evidencia verificada):** En `CompareClientHelper.tsx` (`L68`), `router.replace('/comparar-ofertas?ids=...')` descarta `queryParam` (`?lang=en`), rompiendo el idioma al restaurar desde `localStorage`. Además, en la fila de Acciones (`L243-L263`) solo aparece `"Ver oferta →"` sin opción de guardar en favoritos ni botón para copiar la URL de comparación compartible.
- **Propuesta de implementación:**
  1. Preservar `queryParam` (`lang=en`) al construir la URL en `L68`.
  2. Añadir botón `"Copiar enlace comparativo"` en la cabecera de la comparativa (usando `navigator.clipboard.writeText(window.location.href)`) y un botón `"Vaciar comparador"`.
  3. Añadir `<SaveJobButton job={...} />` junto a `"Ver oferta →"` en la fila de Acciones (`L249-L257`).
- **Cómo verificarlo:** Abrir `/comparar-ofertas?lang=en` con IDs en `localStorage` y verificar que la URL resultante conserva `lang=en`; probar copiar enlace y guardar oferta desde la tabla.
- **KPI / Resultado esperado:** Tráfico orgánico/viral por enlaces compartidos de comparativas entre compañeros y retención de idioma.

### [M02-040] Limpieza rápida (`×`) y copy contextual en `CompareFloatingPill.tsx`
- **Prioridad:** `P1` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `UX Polish`
- **Archivos exactos:** `[CompareFloatingPill.tsx](file:///home/raul/proyecto_empleo/frontend/components/CompareFloatingPill.tsx#L49-L70)`
- **Situación actual (Evidencia verificada):** `CompareFloatingPill.tsx` (`L62-L68`) renderiza siempre `"Comparar (N) ofertas →"` sin botón para limpiar la selección flotante sin ir oferta por oferta, y muestra el mismo copy aunque `ids.length === 1` (cuando todavía falta una segunda oferta para comparar).
- **Propuesta de implementación:**
  1. Diferenciar el texto cuando `ids.length === 1` (`"1 para comparar · añade otra"`) frente a `ids.length >= 2` (`"Comparar (${ids.length}) ofertas →"`).
  2. Adjuntar un botón icono `×` (`min-h-[44px] min-w-[44px]`, `aria-label="Vaciar comparador"`) junto al `<Link>` que ejecute `writeComparedJobIds([])`.
- **Cómo verificarlo:** Seleccionar 1 oferta, verificar copy orientativo; pulsar `×` y confirmar que la píldora desaparece y `localStorage.compared_jobs` queda vacío.
- **KPI / Resultado esperado:** Cero fricción para reiniciar comparaciones y menor confusión al seleccionar la primera oferta.

### [M02-041] Landing contextual en `/ref/[code]` y separación real candidato vs empresa en `/referidos`
- **Prioridad:** `P1` | **Impacto:** `Ingresos B2B/B2C` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** `[ref/[code]/route.ts](file:///home/raul/proyecto_empleo/frontend/app/ref/[code]/route.ts#L19-L36)`, `[referidos/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/referidos/page.tsx#L14-L121)`
- **Situación actual (Evidencia verificada):** `/ref/[code]/route.ts` (`L21`) redirige silenciosamente a `/`, sin indicar al visitante que llegó invitado ni encaminarlo a suscribirse/registrarse. Por otro lado, `referidos/page.tsx` (`L14, L92-L121`) ofrece la pestaña `"Para Empresas"` prometiendo un cupón de 149 € si 3 empresas se registran (`L85, L239`), pero sigue llamando a `getReferralLink` y `getReferralStats` (`actions.ts` #L918), que únicamente consultan `subscribers.referred_by` (candidatos) y no existen flujos automáticos de cupón B2B para empresas referidas!
- **Propuesta de implementación:**
  1. En `app/ref/[code]/route.ts`, si `referrerEmail` es válido, redirigir a `/?invited=1` (código opaco sin filtrar email) y permitir un query param `?type=b2b` que redirija a `/publicar-oferta?invited=1` (o `/registro?role=company&invited=1`) para referidos B2B.
  2. En `referidos/page.tsx`, cuando `activeTab === 'reclutador'`, generar enlaces con `?type=b2b` y consultar el recuento real de cuentas `users` con `role IN ('company','recruiter')` o `sponsored_jobs` atribuidas al recomendador (o ajustar la UI al modelo real verificado en BD hasta implementar cupones Stripe automáticos).
- **Cómo verificarlo:** Acceder a `/ref/<code_valido>?type=b2b`, verificar cookie HttpOnly `referrer_email` y redirección correcta; comprobar conteo separado candidato vs empresa.
- **KPI / Resultado esperado:** Cierre de brecha entre promesa comercial B2B y lógica real de BD, aumentando la conversión de invitados.

### [M02-042] Botones de compartir nativo (`Web Share API` / WhatsApp / LinkedIn) y copia directa en `/mi-perfil` y `/referidos`
- **Prioridad:** `P1` | **Impacto:** `Conversión` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `UX Polish`
- **Archivos exactos:** `[mi-perfil/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/mi-perfil/page.tsx#L1201-L1226)`, `[referidos/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/referidos/page.tsx#L191-L209)`
- **Situación actual (Evidencia verificada):** En `mi-perfil/page.tsx` (`L1216-L1223`), la tarjeta `"Programa de Recomendación"` solo renderiza un `<input id="referral-link-input" readOnly />` sin botón `"Copiar"` ni barra de progreso `X/3`. En `referidos/page.tsx` (`L193-L207`) existe `"Copiar"`, pero ningún acceso directo para compartir por LinkedIn, Telegram o WhatsApp ni `navigator.share` en móvil.
- **Propuesta de implementación:**
  1. Añadir en `mi-perfil/page.tsx` botón `"Copiar"` (`44px`), barra de progreso `referralCount / 3` y estado `"¡Premium desbloqueado!"` cuando `referralCount >= 3`.
  2. Añadir un componente compartido `ReferralShareActions` (usado tanto en `mi-perfil` como en `referidos`) con `navigator.share` en móvil + enlaces pre-rellenados sin PII a WhatsApp, Telegram y LinkedIn.
- **Cómo verificarlo:** Probar copia y compartir en viewport móvil y desktop desde `/mi-perfil` y `/referidos`.
- **KPI / Resultado esperado:** Incremento del K-factor viral del programa de referidos (`+25–40%` compartidos desde móvil).

### [M02-043] Activación automática de `is_premium` al alcanzar 3 referidos activos y conteo consistente
- **Prioridad:** `P1` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** `[verify-email/route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/auth/verify-email/route.ts#L200-L215)`, `[confirm/route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/subscribe/confirm/route.ts#L142-L153)`, `[actions.ts](file:///home/raul/proyecto_empleo/frontend/app/actions.ts#L305-L315)`
- **Situación actual (Evidencia verificada):** `verify-email/route.ts` (`L205`) cuenta `SELECT COUNT(*) FROM subscribers WHERE referred_by = $1` sin filtrar `is_active = TRUE` (a diferencia de `subscribe/confirm/route.ts` #L145 que sí exige `is_active = TRUE`). Además, aunque `/referidos` (`L174, L238`) y `/mi-perfil` (`L1208`) prometen que al llegar a 3 referidos se activa el acceso Premium sin anuncios, ninguno de los flujos de confirmación actualiza `subscribers.is_premium = TRUE` ni sincroniza `referrals_notified_count`.
- **Propuesta de implementación:**
  1. Extraer un helper en `frontend/lib/referral.ts` (`syncReferrerRewards(client, refEmail)`): cuenta `SELECT COUNT(*) FROM subscribers WHERE referred_by = $1 AND is_active = TRUE AND (status IS NULL OR status != 'erased')`, actualiza `referrals_count = $1`, y si `total >= 3` activa `is_premium = TRUE`.
  2. Invocar `syncReferrerRewards` desde `verify-email/route.ts`, `subscribe/confirm/route.ts` y `actions.ts` (`subscribeUser`).
- **Cómo verificarlo:** Confirmar 3 invitados activos vía `/api/subscribe/confirm` y verificar en `/api/auth/me` del recomendador que `isPremium === true`.
- **KPI / Resultado esperado:** Cumplimiento automático e idempotente de la recompensa prometida al recomendador.

### [M02-044] `noindex` condicional y metadatos dinámicos para URLs compartidas de `/comparar-ofertas?ids=...`
- **Prioridad:** `P2` | **Impacto:** `SEO` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** `[comparar-ofertas/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/comparar-ofertas/page.tsx#L16-L27)`
- **Situación actual (Evidencia verificada):** `generateMetadata()` en `comparar-ofertas/page.tsx` (`L16-L27`) ignora `searchParams`: fija un título estático `"Comparador de Ofertas de Empleo IT"` y no establece `robots: { index: false, follow: true }` cuando existen parámetros `?ids=...`, permitiendo que Google rastree/indexe URLs combinatorias de IDs efímeros y mostrando previews genéricas al compartir enlaces comparativos.
- **Propuesta de implementación:**
  1. Aceptar `{ searchParams }: Props` en `generateMetadata()` de `comparar-ofertas/page.tsx`.
  2. Si `idsParam` no está vacío: añadir `robots: { index: false, follow: true }` y construir un título descriptivo corto (`"Comparando ${count} ofertas IT"`), manteniendo indexable la ruta canónica limpia `/comparar-ofertas`.
- **Cómo verificarlo:** Inspeccionar `<meta name="robots">` y `<title>` en `/comparar-ofertas` vs `/comparar-ofertas?ids=1,2`.
- **KPI / Resultado esperado:** Protección del crawl budget frente a URLs combinatorias y mejor CTR social al compartir comparativas.

### [M02-045] Coherencia bilingüe (`?lang=en`) en títulos de página y metadatos de rutas de candidato
- **Prioridad:** `P2` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `UX Polish`
- **Archivos exactos:** `[login/layout.tsx](file:///home/raul/proyecto_empleo/frontend/app/login/layout.tsx#L1-L11)`, `[registro/layout.tsx](file:///home/raul/proyecto_empleo/frontend/app/registro/layout.tsx#L1-L11)`, `[mi-perfil/layout.tsx](file:///home/raul/proyecto_empleo/frontend/app/mi-perfil/layout.tsx#L1-L11)`, `[recuperar-password/layout.tsx](file:///home/raul/proyecto_empleo/frontend/app/recuperar-password/layout.tsx#L1-L11)`, `[ofertas-guardadas/layout.tsx](file:///home/raul/proyecto_empleo/frontend/app/ofertas-guardadas/layout.tsx#L1-L11)`
- **Situación actual (Evidencia verificada):** Los layouts de las rutas de candidato exportan `metadata` estática solo en español, pero las páginas cliente soportan `?lang=en`. Al navegar en inglés (`/login?lang=en`, `/mi-perfil?lang=en`), la pestaña del navegador y lectores de pantalla siguen anunciando títulos en español.
- **Propuesta de implementación:**
  1. Mantener `robots: { index: false, follow: false }` en los layouts y actualizar `document.title` en un pequeño `useEffect` cuando `isEnglish === true` en `login/page.tsx`, `registro/page.tsx`, `recuperar-password/page.tsx` y `mi-perfil/page.tsx` (y añadir traducciones básicas faltantes en `ofertas-guardadas/page.tsx` y `comparar-ofertas`).
- **Cómo verificarlo:** Visitar `/login?lang=en` y `/mi-perfil?lang=en` y confirmar que `document.title` refleja el idioma activo.
- **KPI / Resultado esperado:** Experiencia bilingüe consistente en navegación y accesibilidad.

### [M02-046] Descomposición modular de `mi-perfil/page.tsx` (1.253 líneas) con carga diferida
- **Prioridad:** `P2` | **Impacto:** `Rendimiento` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Refactor`
- **Archivos exactos:** `[mi-perfil/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/mi-perfil/page.tsx#L1-L1253)`
- **Situación actual (Evidencia verificada):** `mi-perfil/page.tsx` concentra `1.253` líneas y más de 30 estados locales en un único Client Component monolítico. Incluso un usuario sin autenticar que llega al formulario de login mágico descarga todo el código de gestión de alertas, borrado RGPD, portal Stripe, admin shortcuts y referidos.
- **Propuesta de implementación:**
  1. Extraer componentes co-ubicados en `frontend/app/mi-perfil/components/`: `ProfileAuthGate.tsx`, `ProfileEmailPreferences.tsx`, `ProfileAlertFilters.tsx`, `ProfileSavedJobs.tsx`, `ProfileSecurity.tsx` y `ProfileSidebar.tsx`.
  2. Cargar con `next/dynamic` las secciones exclusivas de sesión autenticada (`ProfileSecurity`, `ProfileSidebar`, etc.).
- **Cómo verificarlo:** Ejecutar `npm run build` en `frontend/` y comparar el tamaño de chunk inicial de `/mi-perfil` antes y después.
- **KPI / Resultado esperado:** Reducción del bundle JS inicial en `/mi-perfil` (`~30–40%`), menor TBT y mejor mantenibilidad.

### [M02-047] Deduplicar llamadas a `/api/auth/me` y evitar `POST /api/auth/saved-jobs` redundantes al cargar `/mi-perfil` y `/ofertas-guardadas`
- **Prioridad:** `P2` | **Impacto:** `Rendimiento` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** `[mi-perfil/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/mi-perfil/page.tsx#L191-L256)`, `[ofertas-guardadas/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/ofertas-guardadas/page.tsx#L88-L102)`, `[clientAuthState.ts](file:///home/raul/proyecto_empleo/frontend/lib/clientAuthState.ts#L34-L74)`
- **Situación actual (Evidencia verificada):** `mi-perfil/page.tsx` (`L194`) hace `fetch('/api/auth/me')` directo ignorando `getSharedAuthState()`, y luego (`L228`) dispara `POST /api/auth/saved-jobs` incondicionalmente con todos los `localSaved` aunque ya estuvieran sincronizados en BD, seguido de `GET /api/auth/saved-jobs` (`L234`). Simultáneamente `Header` y otros componentes llaman a `getSharedAuthState()`, duplicando la petición a `/api/auth/me`.
- **Propuesta de implementación:**
  1. Usar `getSharedAuthState()` (o extender `clientAuthState.ts` con `getFullProfileSnapshot()`) en `mi-perfil/page.tsx`.
  2. En `mi-perfil/page.tsx` y `syncLocalCandidateActionsToCloud()` (`savedJobsStorage.ts` #L169-L189), comprobar primero si existen IDs locales no incluidos en `authState.savedJobIds` antes de disparar `POST /api/auth/saved-jobs`.
- **Cómo verificarlo:** Abrir DevTools Network al cargar `/mi-perfil` con sesión activa y ofertas ya sincronizadas: confirmar máximo `1` llamada a `/api/auth/me` y `0` `POST /api/auth/saved-jobs` redundantes.
- **KPI / Resultado esperado:** Reducción de latencia en carga de `/mi-perfil` y menor carga en MySQL/PM2.

### [M02-048] Ocultar formulario de reset tras éxito en `/recuperar-password` para evitar reenvío de token consumido
- **Prioridad:** `P2` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `UX Polish`
- **Archivos exactos:** `[recuperar-password/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/recuperar-password/page.tsx#L103-L115)`, `[recuperar-password/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/recuperar-password/page.tsx#L145-L225)`
- **Situación actual (Evidencia verificada):** Tras completar el cambio de contraseña con éxito (`L103-L107`), `recuperar-password/page.tsx` muestra el mensaje verde `statusMsg` (`L209-L216`) pero mantiene renderizado todo el formulario y activo el botón `"Actualizar contraseña"` (`L218-L224`) con `token` todavía en estado. Si el usuario vuelve a pulsar submit por error, `POST /api/auth/reset-password` falla con `400` ("ya fue utilizado").
- **Propuesta de implementación:**
  1. Añadir estado `resetCompleted` (y `requestSent` en la vista de solicitud de email) para reemplazar el formulario por una tarjeta limpia de confirmación con botón primario `"Iniciar sesión con mi nueva contraseña →"` apuntando a `loginHref` (preservando `?next=`).
- **Cómo verificarlo:** Completar flujo de recuperación de contraseña y confirmar que al recibir `success: true` el formulario deja paso a la confirmación final.
- **KPI / Resultado esperado:** Cero errores `400` accidentales por doble envío tras completar el reset.

### [M02-049] Retirar fallback en texto claro en `resolveReferrerEmailFromCookie` y limpiar `portal_magic_session` en `/api/auth/logout`
- **Prioridad:** `P2` | **Impacto:** `Seguridad/RGPD` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Hardening`
- **Archivos exactos:** `[referral.ts](file:///home/raul/proyecto_empleo/frontend/lib/referral.ts#L100-L121)`, `[logout/route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/auth/logout/route.ts#L7-L23)`
- **Situación actual (Evidencia verificada):** En `referral.ts` (`L108-L114`), `resolveReferrerEmailFromCookie` sigue aceptando correos en texto plano en la cookie `referrer_email` si no empiezan por `ref_`. Por otro lado, `POST /api/auth/logout` (`logout/route.ts` #L11-L21) borra `user_session`, pero no limpia `portal_magic_session` (`MAGIC_SESSION_COOKIE`); si un usuario usó magic link antes de iniciar sesión con cuenta, al pulsar cerrar sesión `mi-perfil/page.tsx` (`L258`) vuelve a autologearlo en modo `magic`!
- **Propuesta de implementación:**
  1. Eliminar la rama de texto claro en `resolveReferrerEmailFromCookie` (`referral.ts` #L108-L114), exigiendo estrictamente códigos cifrados `ref_...` validados por AES-GCM (`decryptReferralCode`).
  2. En `logout/route.ts`, limpiar también `MAGIC_SESSION_COOKIE` (`portal_magic_session`) junto a `user_session`.
- **Cómo verificarlo:** Iniciar sesión con magic link y luego con contraseña; pulsar "Cerrar sesión" y verificar que `/mi-perfil` queda desautenticado (`authMode === 'none'`) y que `resolveReferrerEmailFromCookie('a@b.com')` devuelve `null`.
- **KPI / Resultado esperado:** Cierre de sesión completo sin reactivación fantasma y eliminación de cookies de referido falsificables.

### [M02-050] Estados `aria-busy`, atajo `Enter` en nombre y detector de cambios sin guardar en `/mi-perfil` y formularios de auth
- **Prioridad:** `P3` | **Impacto:** `UX` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `UX Polish`
- **Archivos exactos:** `[mi-perfil/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/mi-perfil/page.tsx#L796-L812)`, `[mi-perfil/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/mi-perfil/page.tsx#L928-L935)`, `[login/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/login/page.tsx#L200-L212)`
- **Situación actual (Evidencia verificada):** En `mi-perfil/page.tsx` (`L796-L812`), pulsar `Enter` dentro de `#profile-fullname` no guarda el nombre (no está envuelto en `<form>`), tampoco hay aviso de `"Cambios sin guardar"` al modificar stacks/frecuencia sin pulsar `"Guardar preferencias"`, y los botones de envío de `/login`, `/registro`, `/recuperar-password` y `/mi-perfil` no exponen `aria-busy={loading}`.
- **Propuesta de implementación:**
  1. Envolver el bloque de nombre (`#profile-fullname`) en `<form onSubmit={(e) => { e.preventDefault(); handleSaveFullName(); }}>`.
  2. Comparar estado editado (`selectedTechs`, `frequency`, `remoteOnly`, `operator`) contra el último estado persistido para mostrar una insignia discreta `"Tienes cambios sin guardar"` junto al botón de guardar.
  3. Añadir `aria-busy={loading}` a todos los botones de envío asíncrono de los flujos de auth y perfil.
- **Cómo verificarlo:** Editar nombre y pulsar `Enter` en `/mi-perfil`; cambiar una tecnología y verificar el aviso de cambios sin guardar; inspeccionar `aria-busy` durante envío lento.
- **KPI / Resultado esperado:** Menos pérdida accidental de cambios de preferencias y mejor accesibilidad con lectores de pantalla.
