# Auditoría 09 — Arquitectura API, Base de Datos y Seguridad (`portalempleoit.com`)

- **Fecha:** 2026-12-15
- **Entorno objetivo (verdad de producción):** `ecosierraserver` (`i3-7100` 2C/4T, 16 GB RAM, NVMe) — Cloudflare DNS/CDN → `cloudflared` → `nginx` → `PM2` (`portal-trabajo`, Next.js 15 en `127.0.0.1:3000`) ↔ MySQL 8 + Redis 7 + `portal-agents.service` (Python).
- **Alcance:** Esquema MySQL 8 e índices, pool y capa de acceso a datos (`db.ts`, `db_helper.py`, `psycopg2.py`), retención y scripts de mantenimiento, caché Redis e invalidación por tags, defensa en profundidad (`middleware.ts`, `actions.ts`, `rate-limit.ts`, `ssrf.py`, `urlSafety*.ts`, `secrets.ts`), RGPD/ARSOLP/cookies/páginas legales, cumplimiento TDM/AI Act/DSA y vistas `v_ai_*`.
- **Total de mejoras únicas:** **50** (`M09-001`..`M09-050`), sin duplicar hallazgos ya cerrados en `ADM-001..034` ni `SEC-2026-001..072` (salvo regresiones o brechas parciales verificadas en código).

---

## Resumen Ejecutivo y Distribución

| Bloque Temático | Rango de IDs | Cantidad | Focos Principales |
|---|---|---|---|
| **1. Base de Datos MySQL 8, Índices y Retención** | `M09-001`..`M09-011` | 11 | Queries sargables, eliminación de `ORDER BY RAND()` / `LOWER()`, particionado/chunking, índices faltantes, bug `NaN` en `/sobre-nosotros` |
| **2. Pool de Conexiones, Caché Redis e Invalidación** | `M09-012`..`M09-019` | 8 | Caché Redis compartida entre workers, catálogo de tags `/api/internal/revalidate`, persistencia de `salary_min/max` y `subscriber_skills` |
| **3. Defensa en Profundidad (Edge, CSRF, SSRF, Secretos)** | `M09-020`..`M09-029` | 10 | Cierre fail-OPEN en `middleware.ts`, `getClientIp` tras Nginx, IP pinning en `ssrf.py` async, CSP `connect-src`, `least_privilege_users.sql` |
| **4. Privacidad, RGPD, ARSOLP, Cookies y PII** | `M09-030`..`M09-038` | 9 | Cobertura completa `gdprSubject.ts`, flag `DISABLE_INDIVIDUAL_EMAIL_TRACKING`, Primera Capa RGPD, Telegram sin PII B2B, `/contacto` oscuro |
| **5. Cumplimiento Automatizado (TDM, AI Act, DSA, Docs)** | `M09-039`..`M09-045` | 7 | Paridad `sources_registry.py` ↔ `sourcePolicy.ts`, `tdm.py` extendido, `third_parties.json` y playbooks sin referencias legacy a Vercel/Raiola |
| **6. Vistas `v_ai_*`, SRE, SEO Monitor y Calidad SQL** | `M09-046`..`M09-050` | 5 | Nuevas vistas `v_ai_*` sin PII, `monitor_search_console.py` con SSRF/shards completos, `redact_secrets()`, traducción SQL y dead-link 2-strikes |

### Distribución por Prioridad y Esfuerzo

- **Prioridad:** `P0`: **6** (`M09-001`, `M09-020`, `M09-021`, `M09-022`, `M09-030`, `M09-031`) · `P1`: **29** · `P2`: **15** · `P3`: **0**
- **Esfuerzo:** `XS (<1h)`: **2** · `S (1-3h)`: **43** · `M (0.5-1d)`: **5** · `L` / `XL`: **0**

---

## Bloque 1 · Base de Datos MySQL 8, Índices, Queries y Retención (`M09-001`..`M09-011`)

### [M09-001] Eliminar predicados no-sargables `COALESCE(expired_at, created_at)` en la purga de ofertas expiradas
- **Prioridad:** `P0` | **Impacto:** `Rendimiento` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** `[deactivate_expired_jobs.py](file:///home/raul/proyecto_empleo/backend/deactivate_expired_jobs.py#L212-L289)` y `[consolidate_production_schema.py](file:///home/raul/proyecto_empleo/backend/consolidate_production_schema.py#L1121)`
- **Situación actual (Evidencia verificada):** En `deactivate_expired_jobs.py` (líneas 216, 253, 266 y 284), tanto la selección de tombstones como los `DELETE FROM jobs` filtran con `WHERE is_active = 0 AND COALESCE(expired_at, created_at) < %s`. Al envolver columnas en `COALESCE(...)`, MySQL 8 no puede usar el índice `idx_jobs_expired_at (is_active, expired_at)` definido en `consolidate_production_schema.py#L1121`, degradando la purga a un escaneo de todas las filas inactivas.
- **Propuesta de implementación:**
  1. Antes de ejecutar la consulta de tombstones y purgas, normalizar las filas antiguas sin fecha de expiración en un paso acotado: `UPDATE jobs SET expired_at = created_at WHERE is_active = 0 AND expired_at IS NULL LIMIT 5000`.
  2. Reescribir las cuatro consultas de `deactivate_expired_jobs.py` a predicados sargables: `WHERE is_active = 0 AND expired_at < %s`.
  3. Añadir índice compuesto `idx_jobs_active_expired_feat (is_active, is_featured, expired_at)` en `backend/consolidate_production_schema.py` para cubrir el filtro completo sin *key lookups* adicionales.
  4. Verificar con `EXPLAIN ANALYZE` sobre MySQL 8 que el plan utiliza `range` sobre `idx_jobs_active_expired_feat` y ejecutar `pytest backend/tests/`.
- **KPI / Resultado esperado:** Reducción >85% del tiempo de CPU e I/O en la fase de purga diaria de `deactivate_expired_jobs.py` y eliminación de bloqueos de filas en `jobs`.

---

### [M09-002] Reemplazar `ORDER BY RAND()` en el dead-link checker por muestreo indexado y tolerancia a fallos transitorios
- **Prioridad:** `P1` | **Impacto:** `Rendimiento` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** `[deactivate_expired_jobs.py](file:///home/raul/proyecto_empleo/backend/deactivate_expired_jobs.py#L166-L204)` y `[consolidate_production_schema.py](file:///home/raul/proyecto_empleo/backend/consolidate_production_schema.py#L991-L992)`
- **Situación actual (Evidencia verificada):** El detector de enlaces muertos en `deactivate_expired_jobs.py#L167-L176` ejecuta `SELECT id, url_source FROM jobs WHERE is_active = 1 ... ORDER BY RAND() LIMIT 50`, lo que fuerza un *full index/table scan* + `filesort` en memoria/disco sobre toda la tabla activa. Además, las columnas `last_link_check_at` y `link_fail_count` creadas en `consolidate_production_schema.py#L991-L992` (junto al índice `idx_jobs_link_check` en `#L1129`) no se leen ni actualizan en este bloque.
- **Propuesta de implementación:**
  1. Sustituir `ORDER BY RAND()` por `ORDER BY COALESCE(last_link_check_at, '1970-01-01') ASC` (o `last_link_check_at IS NOT NULL, last_link_check_at ASC` para explotar directamente `idx_jobs_link_check (is_active, last_link_check_at)`).
  2. Actualizar `last_link_check_at = NOW()` en todas las filas verificadas y reiniciar `link_fail_count = 0` en respuestas `2xx/3xx`.
  3. Verificar mediante `EXPLAIN` que desaparece `Using temporary; Using filesort` y medir latencia de consulta <10 ms.
- **KPI / Resultado esperado:** Cobertura rotativa determinista del 100% del catálogo activo sin *filesort* ni picos de CPU en `ecosierraserver` (2C/4T).

---

### [M09-003] Purga por lotes acotados (`LIMIT 5000`) y cobertura completa de retención en `cleanup_retention.py`
- **Prioridad:** `P1` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Optimización`
- **Archivos exactos:** `[cleanup_retention.py](file:///home/raul/proyecto_empleo/backend/cleanup_retention.py#L12-L118)` y `[consolidate_production_schema.py](file:///home/raul/proyecto_empleo/backend/consolidate_production_schema.py#L684-L922)`
- **Situación actual (Evidencia verificada):** En `cleanup_retention.py#L12-L53`, todos los `DELETE` se ejecutan sin `LIMIT` (una sola transacción puede bloquear miles de filas) y faltan tareas de retención para tablas *append-only* de alto crecimiento definidas en `consolidate_production_schema.py`: `analytics_events_raw` (documentada con "retención 30d" en `#L795`), `agent_runs` (`#L684`), `agent_events` (`#L710`), `admin_audit_logs` (`#L912`) y `expired_jobs_tombstones` (`#L646`).
- **Propuesta de implementación:**
  1. Añadir un helper `_delete_in_chunks(cur, conn, sql_with_limit, chunk_size=5000, max_batches=50)` que itere con `LIMIT 5000` haciendo `commit()` por lote para evitar contención InnoDB y crecimiento del *undo log*.
  2. Incorporar tareas de retención acotadas para: `analytics_events_raw` (`> 30 DAY`), `agent_runs` (`> 90 DAY`), `agent_events` (`> 90 DAY` cuando `review_status != 'pending'`), `admin_audit_logs` (`> 365 DAY`) y `expired_jobs_tombstones` (`> 365 DAY`).
  3. Añadir opción de particionado mensual por `RANGE (TO_DAYS(created_at))` documentada para `analytics_events_raw` si supera 1M filas/mes, y verificar `run_retention_cleanup()` con mocks y BD de staging.
- **KPI / Resultado esperado:** Tamaño estable de tablas operativas (<500 MB) y latencia de escritura web sin picos de bloqueo durante el cron semanal.

---

### [M09-004] Añadir índices compuestos faltantes para referidos, patrocinios B2B y purgas de retención
- **Prioridad:** `P1` | **Impacto:** `Rendimiento` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** `[consolidate_production_schema.py](file:///home/raul/proyecto_empleo/backend/consolidate_production_schema.py#L1109-L1135)`, `[actions.ts](file:///home/raul/proyecto_empleo/frontend/app/actions.ts#L307-L310)` y `[cleanup_retention.py](file:///home/raul/proyecto_empleo/backend/cleanup_retention.py#L34-L91)`
- **Situación actual (Evidencia verificada):** Diversas consultas frecuentes operan sin índice de soporte en `consolidate_production_schema.py`:
  - `actions.ts#L308` y `#L918` ejecutan `SELECT COUNT(*) FROM subscribers WHERE referred_by = $1` sin índice en `subscribers(referred_by)`.
  - `actions.ts#L1127` y `#L1191` filtran `sponsored_jobs` por `company_email` y `status` sin índice.
  - `cleanup_retention.py#L35` purga `revoked_admin_sessions WHERE expires_at < ...` sin índice en `expires_at`, y `#L82`/`#L91` filtran `email_tracking` por `opened_at` sin índice.
- **Propuesta de implementación:**
  1. Añadir en el array `indexes` de `backend/consolidate_production_schema.py` (idempotente vía `information_schema.STATISTICS`):
     ```python
     ("subscribers", "idx_subscribers_referred_by", "CREATE INDEX idx_subscribers_referred_by ON subscribers (referred_by)"),
     ("sponsored_jobs", "idx_sponsored_email_status", "CREATE INDEX idx_sponsored_email_status ON sponsored_jobs (company_email, status, created_at DESC)"),
     ("sponsored_jobs", "idx_sponsored_status_created", "CREATE INDEX idx_sponsored_status_created ON sponsored_jobs (status, created_at)"),
     ("email_tracking", "idx_tracking_opened_at", "CREATE INDEX idx_tracking_opened_at ON email_tracking (opened_at)"),
     ("revoked_admin_sessions", "idx_revoked_admin_exp", "CREATE INDEX idx_revoked_admin_exp ON revoked_admin_sessions (expires_at)"),
     ```
  2. Verificar ejecución idempotente de `python backend/consolidate_production_schema.py` y comprobar `EXPLAIN` de las 5 queries.
- **KPI / Resultado esperado:** Reducción de lecturas de página >90% en `getReferralStats`, `getRecruiterJobs` y `cleanup_retention.py`.

---

### [M09-005] Optimizar filtrado, búsqueda y ordenación en `GET /api/admin/seguridad-legal`
- **Prioridad:** `P1` | **Impacto:** `Rendimiento` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** `[route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/admin/seguridad-legal/route.ts#L64-L85)` y `[consolidate_production_schema.py](file:///home/raul/proyecto_empleo/backend/consolidate_production_schema.py#L1056-L1078)`
- **Situación actual (Evidencia verificada):** `GET /api/admin/seguridad-legal` (`route.ts#L66-L83`) aplica `(LOWER(title) LIKE LOWER($1) ... OR LOWER(target) ...)` —envolviendo columnas en `LOWER()`, lo que impide cualquier índice— y ordena con `ORDER BY FIELD(severity, 'critical', 'high', 'medium', 'low', 'info'), last_seen_at DESC`, forzando *filesort* incluso cuando el filtro coincide con `idx_slf_status_sev (status, severity, last_seen_at DESC)`. Además, no existe índice para filtrar por `domain` ni `status = 'all'`.
- **Propuesta de implementación:**
  1. Reemplazar `ORDER BY FIELD(severity, ...)` por `ORDER BY severity ASC, last_seen_at DESC`, ya que `severity` es `ENUM('critical','high','medium','low','info')` y MySQL ordena los ENUMs nativamente por índice ordinal de declaración.
  2. Eliminar `LOWER(col)` en la comparación `LIKE` (el *collation* de la tabla es `utf8mb4_unicode_ci`, insensible a mayúsculas) y añadir índice compuesto `idx_slf_domain_status_sev (domain, status, severity, last_seen_at DESC)` y `FULLTEXT INDEX ft_slf_search (title, target, check_id)` en `consolidate_production_schema.py`.
  3. Validar con `EXPLAIN` que desaparece `Using filesort` para la vista por defecto (`status=open`).
- **KPI / Resultado esperado:** Tiempo de respuesta de `GET /api/admin/seguridad-legal` <25 ms incluso con >10.000 hallazgos históricos.

---

### [M09-006] Eliminar escaneo completo sobre `JSON_EXTRACT` en `POST /api/admin/seguridad-legal/action`
- **Prioridad:** `P1` | **Impacto:** `Rendimiento` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** `[route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/admin/seguridad-legal/action/route.ts#L67-L85)` y `[consolidate_production_schema.py](file:///home/raul/proyecto_empleo/backend/consolidate_production_schema.py#L709-L726)`
- **Situación actual (Evidencia verificada):** Al cerrar un hallazgo, `action/route.ts#L68-L83` ejecuta dos consultas consecutivas (`SELECT id FROM agent_events ...` y `UPDATE agent_events ...`) filtrando por `CAST(JSON_UNQUOTE(JSON_EXTRACT(details_json, '$.finding_id')) AS UNSIGNED) = $1`. Esto obliga a parsear JSON en cada fila pendiente de `agent_events` y puede lanzar warnings/errores de casteo si `$.finding_id` no es numérico.
- **Propuesta de implementación:**
  1. Añadir en `consolidate_production_schema.py` una columna generada virtual/almacenada segura en `agent_events`:
     ```sql
     finding_id BIGINT GENERATED ALWAYS AS (
       CASE
         WHEN JSON_VALID(details_json) AND JSON_UNQUOTE(JSON_EXTRACT(details_json, '$.finding_id')) REGEXP '^[0-9]+$'
         THEN CAST(JSON_UNQUOTE(JSON_EXTRACT(details_json, '$.finding_id')) AS UNSIGNED)
         ELSE NULL
       END
     ) STORED
     ```
     junto al índice `idx_events_finding_pending (finding_id, requires_human_review, review_status)`.
  2. Actualizar `action/route.ts#L68-L83` para filtrar por `finding_id = $1 AND requires_human_review = TRUE AND review_status = 'pending'`.
  3. Verificar en MySQL 8 con `EXPLAIN` que usa `ref` sobre `idx_events_finding_pending`.
- **KPI / Resultado esperado:** Cierre instantáneo de eventos asociados sin escaneos JSON ni errores de casteo en MySQL 8 strict mode.

---

### [M09-007] Garantizar consistencia atómica entre `expired_jobs_tombstones` y el borrado de `jobs` en `deactivate_expired_jobs.py`
- **Prioridad:** `P1` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** `[deactivate_expired_jobs.py](file:///home/raul/proyecto_empleo/backend/deactivate_expired_jobs.py#L51-L85)` y `[deactivate_expired_jobs.py](file:///home/raul/proyecto_empleo/backend/deactivate_expired_jobs.py#L211-L289)`
- **Situación actual (Evidencia verificada):** En `deactivate_expired_jobs.py#L212-L240`, se consultan como máximo `LIMIT 500` candidatos para registrar en `expired_jobs_tombstones` (`301`/`410`), pero acto seguido en `#L250-L286` se ejecuta un `DELETE FROM jobs` **sin límite**. Si hay más de 500 ofertas expiradas listas para purga, las ofertas 501+ se eliminan de `jobs` sin tombstone, generando `404` en lugar de `410`/`301`. Asimismo, el paso 3 (`#L57`) procesa solo 500 expiraciones por corrida diaria.
- **Propuesta de implementación:**
  1. Iterar el paso de expiración (`is_active = 0`) en lotes de 500 hasta agotar pendientes (manteniendo el tope de 40 envíos a Google Indexing API por ejecución).
  2. En la fase de purga (`#L211-L289`), extraer los `tomb_rows` en lotes de 500, insertar sus tombstones en `expired_jobs_tombstones` y ejecutar el `DELETE FROM jobs WHERE id IN (...)` únicamente sobre esos IDs ya protegidos por tombstone dentro de la misma transacción.
  3. Verificar con un test unitario con >600 ofertas simuladas que el conteo de tombstones coincide exactamente con el de ofertas purgadas.
- **KPI / Resultado esperado:** 100% de ofertas purgadas cuentan con tombstone `301`/`410` trazable; cero `404` accidentales en URLs con tráfico histórico.

---

### [M09-008] Corregir bug `NaN` en estadísticas SQL de `/sobre-nosotros` (alias `COUNT(*)`)
- **Prioridad:** `P1` | **Impacto:** `UX` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/sobre-nosotros/page.tsx#L14-L37)`
- **Situación actual (Evidencia verificada):** En `frontend/app/sobre-nosotros/page.tsx#L17-L29`, `getPortalStats()` ejecuta `SELECT COUNT(*) FROM jobs WHERE is_active = TRUE` y `SELECT COUNT(DISTINCT company) FROM jobs ...` sin alias `AS count`, y luego lee `totalJobsRow.count` y `totalCompaniesRow.count`. En `mysql2/promise` (MySQL 8), las columnas sin alias se devuelven como `'COUNT(*)'` y `'COUNT(DISTINCT company)'`, por lo que `totalJobsRow.count` es `undefined`, `parseInt(undefined, 10)` devuelve `NaN` y la página pública renderiza literalmente **`NaN` Ofertas Activas** y **`NaN` Empresas Indexadas** (sin entrar en el `catch`).
- **Propuesta de implementación:**
  1. Añadir alias explícitos: `SELECT COUNT(*) AS total_jobs FROM jobs WHERE is_active = TRUE` y `SELECT COUNT(DISTINCT company) AS total_companies FROM jobs WHERE is_active = TRUE AND company IS NOT NULL AND company != 'Desconocida'`.
  2. Parsear con `Number(totalJobsRow?.total_jobs ?? 0)` y validar `Number.isFinite(...)` antes de devolver; eliminar el fallback hardcoded `9109` / `850` devolviendo `null` para mostrar `"En actualización"` si la BD falla.
  3. Comprobar con `curl -s https://portalempleoit.com/sobre-nosotros | grep -i NaN` (o render SSR local) que no aparece `NaN`.
- **KPI / Resultado esperado:** Corrección inmediata de métricas rotas (`NaN`) en una página clave E-E-A-T indexada por Google.

---

### [M09-009] Consolidar `database_optimization.sql` y retirar deuda legacy de `db_proxy.php` / `psycopg2` shim
- **Prioridad:** `P2` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Refactor`
- **Archivos exactos:** `[database_optimization.sql](file:///home/raul/proyecto_empleo/backend/database_optimization.sql#L1-L456)`, `[consolidate_production_schema.py](file:///home/raul/proyecto_empleo/backend/consolidate_production_schema.py#L1-L58)`, `[db.ts](file:///home/raul/proyecto_empleo/frontend/lib/db.ts#L9-L15)` y `[psycopg2.py](file:///home/raul/proyecto_empleo/backend/psycopg2.py#L1-L85)`
- **Situación actual (Evidencia verificada):** `backend/database_optimization.sql` solo define 21 tablas (faltan las tablas `22`–`41` de `consolidate_production_schema.py`: `seo_category_metrics`, `analytics_*`, `payments_ledger`, `agent_*`, `security_legal_findings`, `admin_*` y vistas `v_ai_*`), generando deriva documental. Asimismo, `frontend/lib/db.ts#L9-L14` y `#L230-L404` mantienen ~170 líneas de código de `DB_PROXY_URL` (`db_proxy.php` retirado tras migrar de Raiola a `ecosierraserver`), y `backend/psycopg2.py#L16-L79` intenta importar `psycopg2` real y emular PostgreSQL.
- **Propuesta de implementación:**
  1. Convertir `backend/database_optimization.sql` en un snapshot sincronizado (o script generador `--dump-ddl` desde `consolidate_production_schema.py`) con las 41 tablas, índices y vistas `v_ai_*`.
  2. Emitir error explícito en `NODE_ENV === 'production'` si `DB_PROXY_URL` está definida accidentalmente en `frontend/lib/db.ts`, y planificar la retirada del módulo `sendProxyRequest` una vez verificado que ningún test depende de él.
  3. En `backend/psycopg2.py`, eliminar la ruta `HAS_REAL_PSYCOPG2` si `psycopg2` no forma parte del stack de producción MySQL 8.
- **KPI / Resultado esperado:** Cero deriva entre esquema documentado y esquema real; menor superficie de mantenimiento y menor riesgo de activar accidentalmente un proxy HTTP legacy.

---

### [M09-010] Optimizar `build_seo_metrics.py` (streaming, limpieza de slugs obsoletos y cobertura completa de `route_type`)
- **Prioridad:** `P2` | **Impacto:** `SEO` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Optimización`
- **Archivos exactos:** `[build_seo_metrics.py](file:///home/raul/proyecto_empleo/backend/build_seo_metrics.py#L183-L381)` y `[consolidate_production_schema.py](file:///home/raul/proyecto_empleo/backend/consolidate_production_schema.py#L616-L642)`
- **Situación actual (Evidencia verificada):** `build_seo_metrics.py#L191-L200` carga todas las filas de los últimos 180 días en memoria (`cur.fetchall()`), nunca limpia ni pone `active_count = 0` en filas de `seo_category_metrics` que desaparecen de `buckets` (dejando conteos fantasma en sitemaps/landings), y no genera métricas para `route_type` `'junior_tech'`, `'freelance_tech'` ni `'company'` pese a estar declarados en el `ENUM` de `consolidate_production_schema.py#L618`. Además, `detect_seniority` (`#L126`) usa `"sr."` / `" sr "` sin `\b` y `FX_TO_EUR` (`#L94`) está fijo.
- **Propuesta de implementación:**
  1. Iterar `cur.execute(...)` con `pymysql.cursors.SSCursor` o paginación por `id` en bloques de 2.000 filas para acotar la huella de RAM.
  2. Tras el `INSERT ... ON DUPLICATE KEY UPDATE`, ejecutar `UPDATE seo_category_metrics SET active_count = 0, new_72h_count = 0 WHERE updated_at < %s` (usando el timestamp de inicio de la ejecución) para evitar conteos obsoletos.
  3. Poblar los `route_type` `junior_tech` (`seniority == 'junior'`), `freelance_tech` (detección `\b(?:freelance|aut[oó]nomo|contractor)\b`) y `company` (top empresas activas) y corregir `detect_seniority` con regex `\b(?:sr\.?|senior)\b`.
- **KPI / Resultado esperado:** Precisión 100% en contadores SEO programáticos, reducción >60% de pico de memoria en `build_seo_metrics.py` y datos reales en hubs junior/freelance/empresas.

---

### [M09-011] Unificar la clave `campaign` entre `track-open` y `track-click` para consolidación diaria exacta
- **Prioridad:** `P2` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** `[route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/track-click/route.ts#L180-L183)` y `[cleanup_retention.py](file:///home/raul/proyecto_empleo/backend/cleanup_retention.py#L73-L87)`
- **Situación actual (Evidencia verificada):** `track-open/route.ts#L105` inserta `campaign = cleanCampaign` (ej. `weekly_2026_w50`), mientras `track-click/route.ts#L182` inserta `campaign = "${cleanCampaign}:click"` (ej. `weekly_2026_w50:click`). Sin embargo, `cleanup_retention.py#L75-L83` agrupa `email_tracking` por `GROUP BY campaign, DATE(opened_at)` esperando reunir `opens_count` y `clicks_count` en la misma fila de `email_tracking_daily` según `clicked_url IS NULL / IS NOT NULL`. Como resultado, cada campaña genera dos filas disociadas (`X` con clicks=0 y `X:click` con opens=0).
- **Propuesta de implementación:**
  1. Guardar `cleanCampaign` sin el sufijo `:click` en `track-click/route.ts#L182` (dado que `clicked_url IS NOT NULL` ya distingue un clic de una apertura) o normalizar `REPLACE(campaign, ':click', '')` en el `GROUP BY` de `cleanup_retention.py#L77-L83`.
  2. Ejecutar una migración única aditiva en `email_tracking_daily` para fusionar filas `*:click` históricas con su campaña base.
- **KPI / Resultado esperado:** CTR diario por campaña (`clicks_count / opens_count`) exacto en `email_tracking_daily` y en los informes editoriales.

---

## Bloque 2 · Pool de Conexiones, Caché Redis e Invalidación por Tags (`M09-012`..`M09-019`)

### [M09-012] Dotar a `PooledLocalRedisClient` de helper de caché JSON con TTL, pipelining seguro y reconexión resiliente
- **Prioridad:** `P1` | **Impacto:** `Rendimiento` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Optimización`
- **Archivos exactos:** `[rate-limit.ts](file:///home/raul/proyecto_empleo/frontend/lib/rate-limit.ts#L120-L286)`
- **Situación actual (Evidencia verificada):** `PooledLocalRedisClient` en `rate-limit.ts#L120-L265` solo expone `execLocalRedisCommands` con un único socket TCP y `timeoutMs = 400`. Si un comando supera 400ms o el socket se cierra (`#L216-L218`), `resetSocket` rechaza todas las peticiones en vuelo en la cola `pending` (hasta 256). Además, no existe una capa compartida `redisCacheGet/Set/DelByPrefix` para cachear respuestas de API/BD entre instancias o reinicios de PM2.
- **Propuesta de implementación:**
  1. Extraer el cliente RESP2 a `frontend/lib/redis.ts` (reexportado por `rate-limit.ts` para retrocompatibilidad), separando el timeout de conexión (`400ms`) del timeout de lectura por comando (`800ms`) y aplicando backoff en reconexión.
  2. Exponer helpers `cacheGetJson<T>(key)`, `cacheSetJson(key, value, ttlSeconds)` y `cacheInvalidateTag(tag)` basados en sets de Redis (`SADD tag:<name> <key>` + `DEL` + `UNLINK`) en `O(k)` sin usar `KEYS *`.
  3. Añadir tests unitarios en `frontend/tests/` verificando serialización JSON, expiración TTL y fallback transparente si Redis no responde.
- **KPI / Resultado esperado:** Caché distribuida compartida entre PM2 y reinicios con latencia <1 ms en aciertos y cero uso de comandos bloqueantes (`KEYS`).

---

### [M09-013] Migrar la caché de consultas estáticas de `frontend/lib/db.ts` de RAM local a Redis con invalidación por tag
- **Prioridad:** `P1` | **Impacto:** `Rendimiento` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** `[db.ts](file:///home/raul/proyecto_empleo/frontend/lib/db.ts#L16-L78)` y `[db.ts](file:///home/raul/proyecto_empleo/frontend/lib/db.ts#L326-L340)`
- **Situación actual (Evidencia verificada):** `frontend/lib/db.ts#L28-L78` implementa `queryCache` en memoria local (`Map`) con TTL fijo de 5 minutos exclusivamente para `SELECT` sin parámetros sobre `sectors`. Si PM2 escala a modo clúster o si un despliegue actualiza `sectors`, la caché queda desincronizada hasta por 5 minutos y no soporta tablas de métricas públicas (`seo_category_metrics`, `companies`).
- **Propuesta de implementación:**
  1. Sustituir `queryCache` local en `db.ts` (o mantenerla solo como L1 de 30s) respaldada por la caché Redis L2 (`cacheGetJson`/`cacheSetJson`) etiquetada con tags (`sectors`, `seo-metrics`).
  2. Ampliar la lista blanca de tablas no-PII cacheables (cuando la consulta es `SELECT` de solo lectura y sin PII) o exponer un wrapper explícito `cachedQuery(tag, key, ttlSec, sql, params)` para `sectors`, `seo_category_metrics` y agregados de `/sobre-nosotros`.
  3. Invalidar el tag correspondiente en `/api/internal/revalidate`.
- **KPI / Resultado esperado:** Reducción de QPS repetitivas a MySQL en SSR/APIs en >40% y coherencia inmediata tras actualizaciones del backend Python.

---

### [M09-014] Integrar invalidación automática de rutas y tags en `/api/internal/revalidate` desde `deactivate_expired_jobs.py` y `build_seo_metrics.py`
- **Prioridad:** `P1` | **Impacto:** `SEO` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** `[route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/internal/revalidate/route.ts#L40-L99)`, `[deactivate_expired_jobs.py](file:///home/raul/proyecto_empleo/backend/deactivate_expired_jobs.py#L80-L132)` y `[build_seo_metrics.py](file:///home/raul/proyecto_empleo/backend/build_seo_metrics.py#L377-L381)`
- **Situación actual (Evidencia verificada):** `POST /api/internal/revalidate` (`route.ts#L65-L86`) acepta `paths` y `tags` en loopback con `CRON_SECRET`, pero ni `deactivate_expired_jobs.py` ni `build_seo_metrics.py` invocan este endpoint al finalizar sus mutaciones en BD. Además, `route.ts` no limpia claves asociadas en Redis cuando recibe `tags`. Como consecuencia, las páginas ISR (`/`, `/ofertas-hoy`, `/sobre-nosotros`, `/trabajos/*`, `/salarios/*`) pueden seguir sirviendo ofertas expiradas o métricas antiguas hasta que expire `revalidate`.
- **Propuesta de implementación:**
  1. En `route.ts`, conectar cada `tag` recibido (`jobs`, `seo-metrics`, `companies`, `blog`) con `cacheInvalidateTag(tag)` en Redis además de `revalidateTag(tag)` de Next.js.
  2. Crear `backend/logic/revalidate.py` que haga `POST http://127.0.0.1:3000/api/internal/revalidate` con `x-cron-secret: $CRON_SECRET` (sin pasar por Cloudflare ni requerir SSRF externo al ser loopback fijo).
  3. Invocarlo al cerrar `deactivate_expired_jobs.py` (si desactivó/purgó filas) con `paths=["/", "/ofertas-hoy", "/sobre-nosotros"]`, `tags=["jobs"]`, y al finalizar `build_seo_metrics.py` con `tags=["seo-metrics"]`.
- **KPI / Resultado esperado:** Cero ofertas caducadas visibles en portada/ISR tras ejecutarse `deactivate_expired_jobs.py` (<5s de propagación).

---

### [M09-015] Persistir `salary_min` y `salary_max` al crear ofertas gratuitas en `submitSponsoredJob`
- **Prioridad:** `P1` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** `[actions.ts](file:///home/raul/proyecto_empleo/frontend/app/actions.ts#L535-L537)` y `[actions.ts](file:///home/raul/proyecto_empleo/frontend/app/actions.ts#L577-L706)`
- **Situación actual (Evidencia verificada):** `sponsoredJobSchema` en `actions.ts#L535-L536` valida `salary_min` y `salary_max`, y `#L577-L578` los extrae de `formData`, pero al desestructurar `parsed.data` en `#L590-L603` se descartan ambas propiedades y el `INSERT INTO jobs` de `#L691-L705` (para `plan === 'basico'`) no guarda ni `salary_min` ni `salary_max` ni `source_key`.
- **Propuesta de implementación:**
  1. Desestructurar `salary_min` y `salary_max` en `actions.ts#L590-L603` y validar `salary_max >= salary_min` mediante `.refine(...)` en `sponsoredJobSchema` cuando ambos estén presentes.
  2. Incluir `salary_min` y `salary_max` en el `INSERT INTO jobs` de `#L691-L705` (y `salary_currency = 'EUR'`).
  3. Añadir test en `frontend/tests/` verificando que una oferta básica enviada con banda numérica conserva `salary_min` y `salary_max` en la consulta SQL generada.
- **KPI / Resultado esperado:** Mejora de completitud salarial en `jobs` y en la Calculadora de Salarios / `JobPosting.baseSalary` para ofertas publicadas directamente por empresas.

---

### [M09-016] Sincronizar la tabla normalizada `subscriber_skills` en alta y actualización de preferencias
- **Prioridad:** `P2` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** `[actions.ts](file:///home/raul/proyecto_empleo/frontend/app/actions.ts#L299-L304)` y `[actions.ts](file:///home/raul/proyecto_empleo/frontend/app/actions.ts#L1480-L1503)`
- **Situación actual (Evidencia verificada):** `consolidate_production_schema.py#L495-L504` creó la tabla relacional `subscriber_skills (subscriber_email, skill)` indexada por `skill` (`FUNC-053`), y `gdprSubject.ts#L85` / `#L228` la exportan y borran. Sin embargo, ni `subscribeUser` (`actions.ts#L299-L304`) ni `updateSubscriberPreferences` (`actions.ts#L1482-L1496`) escriben o actualizan filas en `subscriber_skills`, dejando esa tabla desincronizada respecto a `subscribers.tech_keywords_json`.
- **Propuesta de implementación:**
  1. Crear un helper interno `syncSubscriberSkills(client, email, keywordsList)` en `actions.ts` que normalice cada skill (`trim().toLowerCase().slice(0, 100)`), borre las previas del email y haga `INSERT IGNORE INTO subscriber_skills`.
  2. Invocarlo dentro de `subscribeUser` (si no es lead de reporte único) y dentro de `updateSubscriberPreferences` bajo transacción.
  3. Verificar en tests que al actualizar skills en `/mi-perfil`, `subscriber_skills` refleja exactamente el nuevo conjunto.
- **KPI / Resultado esperado:** Alertas de empleo segmentadas por tecnología ejecutables con `JOIN` indexado sobre `subscriber_skills` en lugar de `LIKE '%...%'` sobre `subscribers`.

---

### [M09-017] Evitar el doble salto HTTP en `middleware.ts` para `/login` y `/registro` mediante caché Redis / comprobación ligera
- **Prioridad:** `P2` | **Impacto:** `Rendimiento` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** `[middleware.ts](file:///home/raul/proyecto_empleo/frontend/middleware.ts#L364-L388)`
- **Situación actual (Evidencia verificada):** Cada petición a `/login` o `/registro` con una cookie `user_session` criptográficamente válida dispara desde el Edge Middleware un `fetch('http://127.0.0.1:3000/api/auth/session-check')` (`middleware.ts#L371`) con timeout de 400ms. Esto introduce una llamada HTTP interna extra y consumo de sockets en el mismo proceso Node.js que atiende la página.
- **Propuesta de implementación:**
  1. Dejar la verificación de revocación de `user_session` en BD en los Server Components de `/login` y `/registro` (donde ya corre Node.js con acceso directo a MySQL/Redis sin salto HTTP) o consultar un flag de revocación en Redis con TTL corto desde una ruta ligera si se mantiene en middleware.
  2. Asegurar en `/login/page.tsx` y `/registro/page.tsx` que si la sesión está activa y no revocada se redirige con `redirect(safeNext)` en SSR sin doble roundtrip.
- **KPI / Resultado esperado:** Eliminación de 1 request HTTP interno y hasta ~400 ms de latencia en el render inicial de `/login` y `/registro`.

---

### [M09-018] Cachear en Redis `getJobReactions` y validar formato `jobId` en lectura
- **Prioridad:** `P2` | **Impacto:** `Rendimiento` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** `[actions.ts](file:///home/raul/proyecto_empleo/frontend/app/actions.ts#L778-L889)`
- **Situación actual (Evidencia verificada):** `reactToJob` (`actions.ts#L779`) valida estrictamente el formato UUID/numérico de `jobId`, pero `getJobReactions(jobId)` (`#L865-L889`) acepta cualquier cadena no vacía y lanza una agregación `SUM(CASE WHEN ...)` contra MySQL `job_reactions` sin caché ni límite de frecuencia por llamada.
- **Propuesta de implementación:**
  1. Extraer la validación `isValidJobId(jobId)` y aplicarla también al inicio de `getJobReactions`.
  2. Cachear el resultado `{ likes, dislikes }` en Redis (`job:reactions:${jobId}`, TTL `120s`) e invalidar dicha clave inmediatamente al final de `reactToJob`.
  3. Verificar con tests que `getJobReactions('invalid;sql')` retorna `{ likes: 0, dislikes: 0 }` sin tocar el pool MySQL.
- **KPI / Resultado esperado:** Reducción >80% de lecturas en `job_reactions` en ofertas con alto tráfico manteniendo consistencia instantánea tras votar.

---

### [M09-019] Monitorizar saturación del pool MySQL y endurecer configuración de conexiones en `db.ts` y `db_helper.py`
- **Prioridad:** `P2` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Hardening`
- **Archivos exactos:** `[db.ts](file:///home/raul/proyecto_empleo/frontend/lib/db.ts#L86-L143)` y `[db_helper.py](file:///home/raul/proyecto_empleo/backend/db_helper.py#L44-L58)`
- **Situación actual (Evidencia verificada):** `frontend/lib/db.ts#L87-L141` crea el pool con `connectionLimit: 25` y `queueLimit: 50`, pero en la rama `connectionString` (`#L118-L127`) omite `idleTimeout: 30000` (presente en la rama de variables individuales `#L136`) y no expone métricas del pool (`getPoolStats()`). Por su parte, `backend/db_helper.py#L45-L55` no define `read_timeout` ni `write_timeout` explícitos (a diferencia de `psycopg2.py#L118-L119`), exponiendo a los scripts Python a colgarse indefinidamente si una query o red local se bloquea.
- **Propuesta de implementación:**
  1. Unificar `idleTimeout: 30000` en la rama `uri` de `frontend/lib/db.ts` y exportar `getDbPoolHealth()` (conteo de conexiones libres/en cola si `pool.pool` está disponible) para `/api/health/deep`.
  2. Añadir `read_timeout=15` y `write_timeout=15` configurables por env en `backend/db_helper.py#L45-L55`.
- **KPI / Resultado esperado:** Cero procesos Python colgados indefinidamente por sockets MySQL muertos y observabilidad temprana de saturación de `queueLimit`.

---

## Bloque 3 · Defensa en Profundidad: Middleware, CSP, CSRF, Rate-Limiting y SSRF (`M09-020`..`M09-029`)

### [M09-020] Cerrar condición *fail-OPEN* en `middleware.ts` al verificar revocación de sesión `/admin/*`
- **Prioridad:** `P0` | **Impacto:** `Seguridad/RGPD` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Hardening`
- **Archivos exactos:** `[middleware.ts](file:///home/raul/proyecto_empleo/frontend/middleware.ts#L336-L352)`
- **Situación actual (Evidencia verificada):** En `middleware.ts#L337-L351`, cuando el usuario accede a `/admin/*`, si `fetch('http://127.0.0.1:${port}/api/admin/session-check')` tarda >400ms o falla por cualquier excepción, el bloque `catch {}` (`#L349-L351`) deja continuar la petición (`NextResponse.next()`). Aunque las páginas SSR validan de nuevo, rutas cliente o futuras rutas bajo `/admin/` dependerían de un middleware que falla abierto ante micro-picos de latencia o saturación provocada.
- **Propuesta de implementación:**
  1. En `NODE_ENV === 'production'`, cambiar el `catch` de `/api/admin/session-check` a política *fail-closed* (devolver `NextResponse.redirect(new URL('/admin?reason=session_check_timeout', request.url))` con `applyAdminHeaders`, o consultar directamente Redis de revocación) aumentando el timeout a `1200ms`.
  2. Asegurar que `/api/admin/session-check` no sea bloqueado por rate-limit interno desde loopback.
  3. Añadir test de integración que simule timeout en `session-check` verificando rechazo en `/admin/oficina` y `/admin/seguridad-legal`.
- **KPI / Resultado esperado:** Cero posibilidad de acceso temporal con sesión admin revocada durante picos de carga en `ecosierraserver`.

---

### [M09-021] Corregir prioridad de `getClientIp()` tras Nginx y distribuir el rate-limit de `/opengraph-image`
- **Prioridad:** `P0` | **Impacto:** `Seguridad/RGPD` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** `[rate-limit.ts](file:///home/raul/proyecto_empleo/frontend/lib/rate-limit.ts#L541-L568)` y `[middleware.ts](file:///home/raul/proyecto_empleo/frontend/middleware.ts#L66-L89)`
- **Situación actual (Evidencia verificada):** En `rate-limit.ts#L562-L568`, `getClientIp(request)` evalúa `if (nextReq.ip && typeof nextReq.ip === 'string') return nextReq.ip.trim();` **antes** de `pickClientIpFromHeaders(...)`. Si el adaptador HTTP/proxy rellena `request.ip` con `'127.0.0.1'` o `'::1'` (el socket de Nginx), todos los usuarios del portal comparten un único cubo de rate-limit bajo `127.0.0.1`, provocando falsos positivos `429` masivos o bloqueos globales. Adicionalmente, `ogRateBuckets` en `middleware.ts#L66` es un `Map` local no compartido.
- **Propuesta de implementación:**
  1. Invertir el orden en `getClientIp`: priorizar `request.headers.get('x-verified-client-ip')` (fijado por Nginx sobrescribiendo cabeceras entrantes) antes que `nextReq.ip`, e ignorar `nextReq.ip` si es loopback (`127.0.0.1`, `::1`, `::ffff:127.0.0.1`).
  2. En `allowOgImageRequest` (`middleware.ts#L70-L89`), priorizar estrictamente `x-verified-client-ip` y añadir cabeceras `X-RateLimit-Limit` / `Retry-After` estándar; complementar con `limit_req_zone` en `nginx.conf.template` para `/opengraph-image`.
  3. Añadir test en `frontend/tests/` asegurando que `getClientIp` con `req.ip = '127.0.0.1'` y `x-verified-client-ip: 203.0.113.5` devuelve `203.0.113.5`.
- **KPI / Resultado esperado:** Eliminación de colisiones de rate-limiting bajo Nginx y protección efectiva por IP real en todos los endpoints.

---

### [M09-022] Eliminar funciones duplicadas en `backend/logic/ssrf.py` e implementar IP pinning y tope `max_bytes` en cliente `httpx` asíncrono
- **Prioridad:** `P0` | **Impacto:** `Seguridad/RGPD` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** `[ssrf.py](file:///home/raul/proyecto_empleo/backend/logic/ssrf.py#L201-L370)`
- **Situación actual (Evidencia verificada):** En `backend/logic/ssrf.py`, las funciones `async_safe_http_request`, `async_safe_http_head` y `async_safe_http_get` están **definidas dos veces** de forma idéntica (líneas 201–264 y líneas 307–370), ocultando la primera definición. Peor aún, a diferencia de `safe_http_get` (`#L157-L196`), la versión asíncrona valida el DNS (`resolve_and_validate_public_ips`) pero **no usa `_pin_host_ip` ni limita `max_bytes` al leer el stream**, quedando vulnerable a *DNS Rebinding* (TOCTOU) y *memory exhaustion* en respuestas gigantes.
- **Propuesta de implementación:**
  1. Eliminar el bloque duplicado (`#L307-L370`).
  2. Resolver `public_ips = await asyncio.to_thread(resolve_and_validate_public_ips, host)` y conectar al IP fijado o mediante transporte custom/pinning en `httpx` preservando `Host` y SNI (`sni_hostname=host` en extensiones `httpx`), además de comprobar `Content-Length` y leer por chunks hasta `max_bytes` (10 MB por defecto).
  3. Añadir tests en `backend/tests/` verificando rechazo > `max_bytes` y DNS pinning en `async_safe_http_get`.
- **KPI / Resultado esperado:** Paridad total de protección SSRF/DNS-Rebinding/OOM entre scrapers síncronos (`requests`) y asíncronos (`httpx`).

---

### [M09-023] Restringir `connect-src 'self' https:` en la CSP pública de `middleware.ts` a una allowlist explícita
- **Prioridad:** `P1` | **Impacto:** `Seguridad/RGPD` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Hardening`
- **Archivos exactos:** `[middleware.ts](file:///home/raul/proyecto_empleo/frontend/middleware.ts#L17-L19)` y `[third_parties.json](file:///home/raul/proyecto_empleo/docs/legal/third_parties.json#L1-L142)`
- **Situación actual (Evidencia verificada):** `buildDefaultCsp` en `middleware.ts#L18` declara `connect-src 'self' https:;`, lo que permite a cualquier script en contexto de página realizar peticiones `fetch`, `XMLHttpRequest`, `sendBeacon` o `WebSocket` hacia **cualquier dominio HTTPS arbitrario** en Internet (debilitando la contención de exfiltración ante un XSS o dependencia comprometida).
- **Propuesta de implementación:**
  1. Sustituir `https:` genérico en `connect-src` por los orígenes reales usados por cliente:
     `'self' https://www.google-analytics.com https://region1.google-analytics.com https://analytics.google.com https://www.googletagmanager.com https://pagead2.googlesyndication.com https://googleads.g.doubleclick.net https://onesignal.com https://api.onesignal.com https://cdn.onesignal.com https://api.stripe.com https://checkout.stripe.com https://challenges.cloudflare.com`.
  2. Activar temporalmente en `Content-Security-Policy-Report-Only` o validar con suite Playwright sobre home, oferta, checkout, blog y banner antes de forzar bloqueo estricto.
- **KPI / Resultado esperado:** Reducción drástica de superficie de exfiltración de datos en navegador y cumplimiento estricto de CSP Nivel 3.

---

### [M09-024] Endurecer `sanitizeNextUrl` contra bypasses codificados (`%2f%2f`, `\`, caracteres de control)
- **Prioridad:** `P1` | **Impacto:** `Seguridad/RGPD` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Hardening`
- **Archivos exactos:** `[urlSafety.ts](file:///home/raul/proyecto_empleo/frontend/lib/urlSafety.ts#L14-L21)`
- **Situación actual (Evidencia verificada):** `sanitizeNextUrl` (`urlSafety.ts#L14-L21`) comprueba `trimmed.startsWith('/')`, `!trimmed.startsWith('//')` y `!trimmed.includes('\\')`, pero no verifica caracteres de control (`\r\n\x00-\x1f\x7f`), ni secuencias codificadas (`/%2f`, `/%5c`, `/\t`), ni valida tras `new URL(trimmed, 'https://portalempleoit.com')` que el `origin` resultante siga siendo `https://portalempleoit.com`.
- **Propuesta de implementación:**
  1. Rechazar caracteres de control, `%0d`/`%0a`, `/%2f`, `/%5c` y verificar que `new URL(trimmed, 'https://portalempleoit.com').origin === 'https://portalempleoit.com'` (además de mantener `trimmed.startsWith('/') && !trimmed.startsWith('//')`).
  2. Añadir casos adversariales (`//evil.com`, `/\evil.com`, `/%2f/evil.com`, `/mi-perfil\r\nSet-Cookie:a=b`) en los tests de `urlSafety`.
- **KPI / Resultado esperado:** Bloqueo total de Open Redirect y CRLF en flujos de login, registro y middleware (`CAND-003`).

---

### [M09-025] Alinear límites y validaciones de `track-click` (`1000` chars) y `track-open` (`email <= 255`)
- **Prioridad:** `P1` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Hardening`
- **Archivos exactos:** `[route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/track-click/route.ts#L170-L174)` y `[route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/track-open/route.ts#L92-L95)`
- **Situación actual (Evidencia verificada):** `email_tracking.clicked_url` es `VARCHAR(1000)` (`consolidate_production_schema.py#L401`), pero `track-click/route.ts#L172` descarta el registro si `targetUrl.length > 500` (descartando URLs válidas con parámetros UTM/tokens largos). En sentido inverso, `track-open/route.ts#L92` valida el regex del email sin comprobar `email.length <= 255`, a diferencia de `track-click/route.ts#L170`. Además, `track-click` usa un límite de memoria de `recentClicks` (`#L40`) y `track-open` usa `recentOpens` (`#L38`) duplicando exactamente la misma lógica.
- **Propuesta de implementación:**
  1. Ampliar `isTargetUrlSafe` en `track-click` a `<= 1000` (coincidiendo con `VARCHAR(1000)`) y añadir `email.length <= 255` en `track-open/route.ts#L92`.
  2. Extraer `isDuplicateTrackingEvent(prefix, dedupKey, ttlSeconds)` a `frontend/lib/trackingAuth.ts` (o `redis.ts`) evitando duplicación entre ambas rutas.
  3. Verificar con tests que URLs válidas de 700 caracteres se registran y emails >255 chars se descartan sin error SQL.
- **KPI / Resultado esperado:** Cero errores de truncado SQL en `email_tracking` y recuperación de métricas de clics en enlaces largos.

---

### [M09-026] Unificar validación Zod en Server Actions B2B/candidato y eliminar comprobación CSRF duplicada
- **Prioridad:** `P1` | **Impacto:** `Seguridad/RGPD` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Refactor`
- **Archivos exactos:** `[actions.ts](file:///home/raul/proyecto_empleo/frontend/app/actions.ts#L931-L1066)` y `[actions.ts](file:///home/raul/proyecto_empleo/frontend/app/actions.ts#L1280-L1504)`
- **Situación actual (Evidencia verificada):** Mientras `submitPremiumLead` y `submitSponsoredJob` en `actions.ts` utilizan `zod`, otras Server Actions críticas (`subscribeUser`, `submitCompanyReview`, `reportCompanyReview`, `updateSubscriberPreferences`) validan manualmente con regex/slices ad-hoc. Además, `reportCompanyReview` llama a `verifyCsrfOrigin()` dos veces (`#L1003` y `#L1031`), y `updateSubscriberPreferences` acepta `techKeywordsJson` arbitrario sin esquema de estructura ni tamaño máximo (`#L1471-L1478`).
- **Propuesta de implementación:**
  1. Definir esquemas `zod` estrictos para `subscribeSchema`, `companyReviewSchema`, `reviewReportSchema` y `subscriberPreferencesSchema` (validando `tech_keywords_json` como `{ keywords: z.array(z.string().max(60)).max(25), operator: z.enum(['OR', 'AND']) }` y `<= 2048` bytes).
  2. Eliminar la llamada duplicada a `verifyCsrfOrigin()` en `actions.ts#L1031-L1033`.
  3. Verificar con `tsc --noEmit` y tests de acciones.
- **KPI / Resultado esperado:** Validación de entrada homogénea en todas las Server Actions y prevención de payloads JSON sobredimensionados en `subscribers.tech_keywords_json`.

---

### [M09-027] Centralizar resolución de secretos en `secrets.ts` y exigir expiración (`exp`) en `trackingAuth.ts`
- **Prioridad:** `P1` | **Impacto:** `Seguridad/RGPD` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Hardening`
- **Archivos exactos:** `[secrets.ts](file:///home/raul/proyecto_empleo/frontend/lib/secrets.ts#L8-L28)`, `[ipHash.ts](file:///home/raul/proyecto_empleo/frontend/lib/ipHash.ts#L7-L22)`, `[trackingAuth.ts](file:///home/raul/proyecto_empleo/frontend/lib/trackingAuth.ts#L10-L134)` y `[middleware.ts](file:///home/raul/proyecto_empleo/frontend/middleware.ts#L104-L155)`
- **Situación actual (Evidencia verificada):** `secrets.ts` define `resolveDomainSecret(..., { minLength: 32 })`, pero `ipHash.ts#L9-L17` reimplementa su propia resolución aceptando secretos de `>= 16` chars (`#L14`) y `trackingAuth.ts#L10-L18` acepta secretos de 1 solo carácter en producción (`secret.trim() !== ''`). Además, `verifyOpaqueTrackingToken` (`trackingAuth.ts#L64`, `#L94`) y `verifyTrackingSignature` (`#L121`) permiten tokens sin `exp` (validez perpetua).
- **Propuesta de implementación:**
  1. Hacer que `ipHash.ts` y `trackingAuth.ts` deleguen en `resolveDomainSecret` (`minLength: 32`), manteniendo compatibilidad controlada con secretos legacy si `NODE_ENV !== 'production'` o periodo de gracia explícito.
  2. Exigir `exp > 0` en nuevos tokens `v2.` y añadir un flag o fecha límite de deprecación para enlaces legacy sin `exp` (máximo 180 días desde emisión).
  3. Ejecutar `npm run test:security` para confirmar cero regresiones en suites existentes.
- **KPI / Resultado esperado:** Política uniforme de entropía >=256 bits en todos los secretos criptográficos y caducidad garantizada de enlaces de tracking.

---

### [M09-028] Declarar privilegios mínimos completos de `portal_user` y ajustar roles en `least_privilege_users.sql`
- **Prioridad:** `P1` | **Impacto:** `Seguridad/RGPD` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Hardening`
- **Archivos exactos:** `[least_privilege_users.sql](file:///home/raul/proyecto_empleo/backend/sql/least_privilege_users.sql#L1-L166)`
- **Situación actual (Evidencia verificada):** `least_privilege_users.sql` define formalmente `portal_scraper`, `portal_mailer`, `portal_migrator`, `portal_backup`, `portal_agents` y `portal_analyst`, pero el usuario principal de la aplicación web Next.js (`portal_user`) solo aparece en una línea aislada (`#L148: GRANT SELECT, INSERT, UPDATE ON portal_empleo.security_legal_findings TO 'portal_user'@'localhost'`). No tiene definidos sus permisos mínimos sobre el resto de tablas ni restricción contra DDL (`ALTER`/`DROP`/`CREATE`), y `portal_scraper` (`#L5-L8`) carece de `INSERT/UPDATE` en `companies` si normaliza empresas nuevas.
- **Propuesta de implementación:**
  1. Añadir sección explícita `CREATE USER IF NOT EXISTS 'portal_user'@'localhost'` y `'portal_user'@'127.0.0.1'` en `least_privilege_users.sql` con permisos DML estrictos por tabla (`SELECT/INSERT/UPDATE/DELETE` solo donde aplica, sin `DROP/ALTER/CREATE/TRIGGER/FILE/SUPER`) y acceso de solo lectura a `agent_registry`/`agent_runs`/`agent_events` (con `UPDATE` acotado a `/api/admin/oficina/action`).
  2. Otorgar `SELECT, INSERT, UPDATE` en `companies` a `portal_scraper` y revisar si `portal_agents` requiere `DELETE` en `blog_posts` y `sponsored_jobs` (sustituible por `UPDATE` de estado/archivado).
  3. Verificar en MySQL de staging que la app web y `pytest` funcionan con el perfil `portal_user` acotado.
- **KPI / Resultado esperado:** Cierre completo del principio de mínimo privilegio en BD: incluso ante una hipotética SQLi en Next.js, resulta imposible ejecutar DDL o leer/alterar credenciales del sistema MySQL.

---

### [M09-029] Blindar `htmlSanitize.ts` (`rel="noopener noreferrer"`) y mejorar diagnóstico de `TurnstileWidget.tsx`
- **Prioridad:** `P2` | **Impacto:** `Seguridad/RGPD` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Hardening`
- **Archivos exactos:** `[htmlSanitize.ts](file:///home/raul/proyecto_empleo/frontend/lib/htmlSanitize.ts#L7-L18)`, `[TurnstileWidget.tsx](file:///home/raul/proyecto_empleo/frontend/components/TurnstileWidget.tsx#L23-L195)` y `[turnstile.ts](file:///home/raul/proyecto_empleo/frontend/lib/turnstile.ts#L7-L42)`
- **Situación actual (Evidencia verificada):** `sanitizeMarkdownHtml` en `htmlSanitize.ts#L9-L17` permite atributos `target` y `rel` en enlaces `<a>`, pero no fuerza mediante hook `afterSanitizeAttributes` que todo enlace con `target="_blank"` incluya `rel="noopener noreferrer"` ni bloquea clases CSS arbitrarias (`class` permitido sin restricción). Por otra parte, en `TurnstileWidget.tsx#L173-L175`, si `NEXT_PUBLIC_TURNSTILE_SITE_KEY` falta en build de producción, renderiza un input vacío silencioso mientras `verifyTurnstileToken` (`turnstile.ts#L10-L22`) deniega todo envío en servidor.
- **Propuesta de implementación:**
  1. Registrar un hook `DOMPurify.addHook('afterSanitizeAttributes', ...)` en `htmlSanitize.ts` que añada `rel="noopener noreferrer nofollow ugc"` a enlaces externos `http(s)://` y elimine `target` si no es `_blank`.
  2. En `TurnstileWidget.tsx#L173`, si `!SITE_KEY` y `process.env.NODE_ENV === 'production'`, notificar `errorCallbackRef.current?.('missing_site_key')` y mostrar aviso claro al usuario en lugar de fallo silencioso tras pulsar enviar.
- **KPI / Resultado esperado:** Protección automática contra *tabnabbing*/phishing en HTML sanitizado y cero envíos frustrados sin diagnóstico cuando falta la clave Turnstile.

---

## Bloque 4 · Privacidad, RGPD, ARSOLP, Cookies y Minimización de PII (`M09-030`..`M09-038`)

### [M09-030] Completar cobertura de tablas PII y reporte transaccional en `gdprSubject.ts` (`ARSOLP`)
- **Prioridad:** `P0` | **Impacto:** `Seguridad/RGPD` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Hardening`
- **Archivos exactos:** `[gdprSubject.ts](file:///home/raul/proyecto_empleo/frontend/lib/gdprSubject.ts#L21-L304)` y `[route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/admin/gdpr/route.ts#L66-L87)`
- **Situación actual (Evidencia verificada):** Aunque `ADM-001/002/005` ampliaron `gdprSubject.ts`, la auditoría actual detecta cuatro huecos reales:
  1. `sponsored_jobs` guarda `company_nif` y `company_fiscal_address` (`consolidate_production_schema.py#L219-L220`, `actions.ts#L530-L531`), que pueden corresponder a autónomos/empresarios individuales (datos personales), pero `exportGdprSubjectData` (`#L125`) no los exporta y `eraseGdprSubjectData` (`#L252`) no los anonimiza (salvo obligación fiscal documentada/bloqueada, no los marca ni separa).
  2. `job_reactions` almacena `user_id` (`consolidate_production_schema.py#L602`), pero ni `exportGdprSubjectData` lo incluye ni `eraseGdprSubjectData` limpia `user_id` al borrar la fila de `users` (`#L287`).
  3. `consent_audit_log` (por `email_hash`) no aparece en la exportación ARSOLP (`Art. 15 RGPD`).
  4. `safeExecute` (`#L34-L43`) captura y silencia errores de SQL con `console.warn`, impidiendo saber si alguna tabla falló durante el borrado Art. 17.
- **Propuesta de implementación:**
  1. Incluir `consent_audit_log` (por `email_hash`), `job_reactions` (por `user_id`) y `company_nif`/`company_fiscal_address` (en `sponsored_jobs`) en `exportGdprSubjectData`.
  2. En `eraseGdprSubjectData`, desvincular `UPDATE job_reactions SET user_id = NULL, client_ip_hash = NULL WHERE user_id = $1` y anonimizar o bloquear fiscalmente `company_nif`/`company_fiscal_address` según flag `preserveFiscalRecords` (por defecto conservar solo si hay `stripe_session_id` pagado, anonimizando borradores pendientes).
  3. Devolver un objeto `{ ok: boolean; tablesProcessed: string[]; errors: string[] }` en lugar de `Promise<void>` silencioso para que `POST /api/admin/gdpr` informe HTTP `207`/`500` si falla algún paso.
- **KPI / Resultado esperado:** Cumplimiento verificable y auditable al 100% de Arts. 15, 17 y 20 RGPD sin silenciamientos ante errores SQL.

---

### [M09-031] Implementar efectivamente `DISABLE_INDIVIDUAL_EMAIL_TRACKING` y pseudonimizar claves de tracking
- **Prioridad:** `P0` | **Impacto:** `Seguridad/RGPD` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** `[RAT_EIPD_BRECHAS_RGPD.md](file:///home/raul/proyecto_empleo/docs/legal/RAT_EIPD_BRECHAS_RGPD.md#L18)`, `[route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/track-open/route.ts#L44-L116)` y `[route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/track-click/route.ts#L124-L197)`
- **Situación actual (Evidencia verificada):** `docs/legal/RAT_EIPD_BRECHAS_RGPD.md#L18` declara como salvaguarda EIPD la existencia de la bandera `DISABLE_INDIVIDUAL_EMAIL_TRACKING=true` para operar sin rastreo individualizado. Sin embargo, al leer `track-open/route.ts` y `track-click/route.ts`, ninguno de los dos endpoints consulta `process.env.DISABLE_INDIVIDUAL_EMAIL_TRACKING`. Asimismo, las claves Redis `email_click:dedup:${dedupKey}` (`track-click#L26`) y `email_open:dedup:${dedupKey}` (`track-open#L24`) almacenan el `email` en claro dentro de Redis.
- **Propuesta de implementación:**
  1. Comprobar `const trackingDisabled = process.env.DISABLE_INDIVIDUAL_EMAIL_TRACKING === 'true';` en ambos handlers: en `track-open` devolver el píxel 1×1 sin escribir en BD ni Redis; en `track-click` redirigir a `targetUrl` validada sin registrar `email_tracking` (o incrementar solo contador agregado por campaña sin email).
  2. Hashear `dedupKey` con SHA-256 (`crypto.createHash('sha256').update(dedupKey).digest('hex')`) antes de enviarlo como clave a Redis para no almacenar PII en claves de caché.
  3. Añadir test en `frontend/tests/` validando que con `DISABLE_INDIVIDUAL_EMAIL_TRACKING=true` no se ejecutan queries contra `email_tracking`.
- **KPI / Resultado esperado:** Coherencia real entre EIPD publicada y comportamiento en runtime; cero emails en claro en claves de Redis.

---

### [M09-032] Renderizar la información de Primera Capa RGPD (Art. 13 / Art. 11 LOPDGDD) en `RgpdFirstLayerNotice.tsx`
- **Prioridad:** `P1` | **Impacto:** `Seguridad/RGPD` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** `[RgpdFirstLayerNotice.tsx](file:///home/raul/proyecto_empleo/frontend/components/RgpdFirstLayerNotice.tsx#L3-L58)` y `[legalConfig.ts](file:///home/raul/proyecto_empleo/frontend/lib/legalConfig.ts#L5-L13)`
- **Situación actual (Evidencia verificada):** `RgpdFirstLayerNoticeProps` (`#L3-L9`) exige la prop `purpose: string`, pero el componente (`#L15-L20`) no la desestructura ni la muestra en pantalla, limitándose a renderizar únicamente los checkboxes de aceptación. Esto omite el cuadro informativo de Primera Capa exigido por el Art. 11 LOPDGDD y la Guía AEPD (Responsable, Finalidad, Legitimación, Destinatarios y Derechos antes del botón de envío).
- **Propuesta de implementación:**
  1. Renderizar un bloque compacto y accesible (`text-[12.5px] leading-snug`) encima de los checkboxes mostrando **Responsable** (`LEGAL_CONFIG.owner`), **Finalidad** (`purpose`), **Derechos** (acceso, rectificación, supresión en `LEGAL_CONFIG.email`) e **Información adicional** (enlace a `/privacy`).
  2. Mantener los checkboxes desmarcados por defecto (`defaultChecked={false}`) y `min-h-[44px]` táctil.
- **KPI / Resultado esperado:** Cumplimiento estricto del deber de información por capas (Art. 11 LOPDGDD) en todos los formularios de captación.

---

### [M09-033] Purgar cookies HttpOnly de racha y variantes GA4/OneSignal al revocar consentimiento en `CookieBanner.tsx`
- **Prioridad:** `P1` | **Impacto:** `Seguridad/RGPD` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** `[CookieBanner.tsx](file:///home/raul/proyecto_empleo/frontend/components/CookieBanner.tsx#L188-L235)`
- **Situación actual (Evidencia verificada):** `purgeNonEssentialStorage()` en `CookieBanner.tsx#L218-L233` intenta borrar la cookie `'portal_streak_sig'` mediante `document.cookie = ...`. Sin embargo, la Política de Cookies (`cookies/page.tsx#L171`) documenta que `portal_streak_sig` es `httpOnly`, por lo que JavaScript del navegador **no puede borrarla** vía `document.cookie`. Además, si el usuario revoca consentimiento en `/cookies` tras haber aceptado previamente, no existe petición al servidor para invalidar la cookie HttpOnly ni limpiar `compared_jobs` si fuera no esencial.
- **Propuesta de implementación:**
  1. En `handleRejectAll` y `handleSaveCustom` (cuando se revoca `analytics` o `advertising` o `notifications`), invocar `fetch('/api/streak', { method: 'DELETE', keepalive: true })` (o un endpoint ligero `/api/cookies/revoke`) que devuelva `Set-Cookie: portal_streak_sig=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax`.
  2. Incluir la variante `__Host-` / `SameSite=Lax` y probar la revocación completa en navegador verificando que no quedan cookies ni claves en `localStorage`/`IndexedDB`.
- **KPI / Resultado esperado:** Revocación real e inmediata del consentimiento (Art. 7.3 RGPD) incluyendo cookies HttpOnly funcionales.

---

### [M09-034] Corregir contraste y semántica de `CookiePreferencesButton` en `/privacy` y `/cookies`
- **Prioridad:** `P1` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `UX Polish`
- **Archivos exactos:** `[CookiePreferencesButton.tsx](file:///home/raul/proyecto_empleo/frontend/components/CookiePreferencesButton.tsx#L11-L20)`, `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/privacy/page.tsx#L100-L102)` y `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/cookies/page.tsx#L29-L31)`
- **Situación actual (Evidencia verificada):** `CookiePreferencesButton.tsx#L16` aplica `text-[var(--p-inv-muted)] hover:text-[var(--p-inv-ink)]` (pensado para el `Footer` oscuro), pero `privacy/page.tsx#L100` y `cookies/page.tsx#L29` envuelven al componente `<button>` dentro de un `<div className="... btn-primary ...">`. Esto provoca colisión de estilos de relleno/borde, doble target visual y bajo contraste del texto del botón sobre el fondo del contenedor `btn-primary`.
- **Propuesta de implementación:**
  1. Añadir una prop opcional `variant?: 'footer' | 'button'` (por defecto `'footer'` para no alterar el Footer) en `CookiePreferencesButton.tsx`, aplicando `btn-primary min-h-[44px] px-4 text-[13px] font-medium` directamente sobre el `<button>` cuando `variant="button"`.
  2. Retirar los wrappers `<div className="... btn-primary ...">` en `privacy/page.tsx#L100` y `cookies/page.tsx#L29`, renderizando `<CookiePreferencesButton variant="button" />`.
- **KPI / Resultado esperado:** Contraste WCAG AA correcto (>4.5:1) y foco de teclado limpio en el acceso a revocación de consentimiento desde páginas legales.

---

### [M09-035] Eliminar envío de PII corporativa (`company_email`, `company_phone`) hacia Telegram en `submitSponsoredJob`
- **Prioridad:** `P1` | **Impacto:** `Seguridad/RGPD` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Hardening`
- **Archivos exactos:** `[actions.ts](file:///home/raul/proyecto_empleo/frontend/app/actions.ts#L710-L746)` y `[securityLogger.ts](file:///home/raul/proyecto_empleo/frontend/lib/securityLogger.ts#L26-L32)`
- **Situación actual (Evidencia verificada):** A diferencia de `submitPremiumLead` (`actions.ts#L468-L479`), que evita enviar email/nombre a Telegram invocando minimización RGPD, `submitSponsoredJob` (`#L725-L737`) incluye explícitamente `company_email` y `company_phone` en el mensaje enviado a `api.telegram.org`. En paralelo, `securityLogger.ts#L27` serializa `JSON.stringify(details).slice(0, 500)` hacia Telegram sin pasar por un redactor de secretos/PII.
- **Propuesta de implementación:**
  1. En `submitSponsoredJob` (`actions.ts#L728-L737`), sustituir `Email` y `Teléfono` por el dominio del correo (`company_email.split('@')[1]`) y la referencia de moderación (`linkedJobId`), manteniendo los datos de contacto únicamente en MySQL y `/admin`.
  2. En `securityLogger.ts#L27`, aplicar sanitización de claves sensibles (`email`, `token`, `secret`, `password`, `ip`, `cookie`) antes de enviar `details` a Telegram.
- **KPI / Resultado esperado:** Cero PII de personas de contacto o clientes enviada fuera del EEE hacia Telegram FZ-LLC (Art. 5.1.c y Art. 44 RGPD).

---

### [M09-036] Hacer transaccional `resolve_report` en `/api/admin/gdpr` y exponer `explanation` (Art. 16 DSA) en el panel admin
- **Prioridad:** `P1` | **Impacto:** `Seguridad/RGPD` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** `[route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/admin/gdpr/route.ts#L89-L127)`, `[route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/admin/seguridad-legal/route.ts#L95-L105)` y `[SeguridadLegalClient.tsx](file:///home/raul/proyecto_empleo/frontend/app/admin/seguridad-legal/SeguridadLegalClient.tsx#L428-L468)`
- **Situación actual (Evidencia verificada):** En `POST /api/admin/gdpr` (`route.ts#L107-L110`), `resolve_report` ejecuta los dos `UPDATE` (`company_reviews.is_hidden` y `review_reports.status`) fuera de transacción, pudiendo dejar la reseña oculta con el reporte aún pendiente si falla el segundo `UPDATE`. Por otro lado, `GET /api/admin/seguridad-legal` (`route.ts#L97`) no selecciona `rr.explanation` (la motivación obligatoria del Art. 16.2.a DSA guardada por `reportCompanyReview`), por lo que el moderador en `SeguridadLegalClient.tsx#L442` solo ve el `reason` corto y no la explicación detallada del denunciante.
- **Propuesta de implementación:**
  1. Envolver los `UPDATE` de `resolve_report` (`api/admin/gdpr/route.ts`) en `START TRANSACTION` / `COMMIT` con `ROLLBACK` en `catch`.
  2. Seleccionar `rr.explanation` en `GET /api/admin/seguridad-legal` (`route.ts#L97`), exponerla en `PendingReviewReport` y renderizarla en `SeguridadLegalClient.tsx#L442-L448` (sin mostrar el email completo del denunciante salvo dominio o acceso explícito en ARSOLP).
- **KPI / Resultado esperado:** Moderación DSA 100% informada con la motivación del notificante y consistencia atómica entre reseñas y reportes.

---

### [M09-037] Unificar `requireAdminSession()` y cabeceras `Cache-Control: private, no-store` en `/api/admin/seguridad-legal/*` y `/api/admin/gdpr`
- **Prioridad:** `P1` | **Impacto:** `Seguridad/RGPD` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Hardening`
- **Archivos exactos:** `[route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/admin/seguridad-legal/route.ts#L28-L32)`, `[route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/admin/seguridad-legal/action/route.ts#L27-L31)`, `[route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/admin/seguridad-legal/export/route.ts#L28-L32)` y `[route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/admin/gdpr/route.ts#L40-L44)`
- **Situación actual (Evidencia verificada):** Las tres rutas de `/api/admin/seguridad-legal/*` verifican manualmente la cookie llamando a `verifyAdminSessionTokenAsync` en lugar de usar el guard centralizado `requireAdminSession()` (usado en `/api/admin/gdpr`). Además, `GET /api/admin/gdpr` y `GET /api/admin/seguridad-legal` no fijan explícitamente `Cache-Control: private, no-store, max-age=0` en sus respuestas (dependiendo exclusivamente de `middleware.ts#L434`).
- **Propuesta de implementación:**
  1. Reemplazar la lectura manual de cookie en las 3 rutas de `/api/admin/seguridad-legal/*` por `const authError = await requireAdminSession(); if (authError) return authError;`.
  2. Añadir `headers: { 'Cache-Control': 'private, no-store, max-age=0', 'Pragma': 'no-cache' }` explícitos en las respuestas JSON de `/api/admin/gdpr` y `/api/admin/seguridad-legal`.
- **KPI / Resultado esperado:** Defensa en profundidad ante cualquier invocación directa de Route Handlers sin middleware y autorización admin homogénea.

---

### [M09-038] Corregir modo oscuro roto e identidad hardcoded en `/contacto` usando tokens semánticos y `LEGAL_CONFIG`
- **Prioridad:** `P2` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `UX Polish`
- **Archivos exactos:** `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/contacto/page.tsx#L23-L96)`
- **Situación actual (Evidencia verificada):** A diferencia de `/privacy`, `/cookies` y `/aviso-legal` (ya migrados a tokens de diseño y `LEGAL_CONFIG`), `frontend/app/contacto/page.tsx` conserva clases hardcoded claras (`text-gray-900` en `#L23`, `bg-white border-gray-100 text-gray-700` en `#L27`), provocando contraste ilegible en modo oscuro, y mantiene hardcoded `"contacto@portalempleoit.com"` (`#L37`, `#L40`) y `"Portal Trabajo IT."` sin NIF ni domicilio en la cláusula RGPD Art. 13 (`#L74`).
- **Propuesta de implementación:**
  1. Importar `LEGAL_CONFIG` en `contacto/page.tsx` y reemplazar `text-gray-900` / `bg-white` / `border-gray-100` / `text-gray-700` por `ledger-card`, `text-[var(--text-primary)]` y `text-[var(--text-secondary)]`.
  2. Mostrar `LEGAL_CONFIG.email` en tarjeta y `mailto:`, y completar la cláusula RGPD (`#L74`) con `{LEGAL_CONFIG.owner} (NIF: {LEGAL_CONFIG.nif}, {LEGAL_CONFIG.address})`.
- **KPI / Resultado esperado:** Contraste WCAG AA en modo claro/oscuro en `/contacto` y coherencia LSSI-CE/RGPD con `LEGAL_CONFIG`.


---

## Bloque 5 · Cumplimiento Normativo Automatizado: TDM, Sui Generis, AI Act, DSA y Docs (`M09-039`..`M09-045`)

### [M09-039] Unificar política de fuentes *sui generis* (`sources_registry.py` ↔ `sourcePolicy.ts`) y persistir `jobs.source_key`
- **Prioridad:** `P1` | **Impacto:** `Seguridad/RGPD` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Refactor`
- **Archivos exactos:** `[sources_registry.py](file:///home/raul/proyecto_empleo/backend/logic/sources_registry.py#L3-L95)`, `[sourcePolicy.ts](file:///home/raul/proyecto_empleo/frontend/lib/sourcePolicy.ts#L7-L35)`, `[sources_terms.json](file:///home/raul/proyecto_empleo/docs/legal/sources_terms.json#L1-L52)` y `[consolidate_production_schema.py](file:///home/raul/proyecto_empleo/backend/consolidate_production_schema.py#L112-L136)`
- **Situación actual (Evidencia verificada):** `backend/logic/sources_registry.py` define reglas detalladas por fuente (`allow_jobposting_schema`, `allow_third_party_feeds`, `allow_indexing_api`, `require_rel_nofollow`, `require_source_mention`, `max_snippet_chars`), incluyendo el enlace *follow* obligatorio de `remoteok` (`#L17`) y las restricciones Cláusula 113 de `himalayas` (`#L29-L31`). Sin embargo, `frontend/lib/sourcePolicy.ts` solo implementa `isHimalayasJob()` parseando el prefijo textual `[Fuente: ...]` o el host de `url_source` (`#L9-L26`), ignorando `remoteok` y el resto de políticas.
- **Propuesta de implementación:**
  1. Añadir columna aditiva `source_key VARCHAR(40) NULL` + índice `idx_jobs_source_key` en `jobs` (`consolidate_production_schema.py`), manteniendo fallback al parser `[Fuente: ...]` para registros históricos.
  2. Exportar las políticas de `SOURCES_REGISTRY` en `docs/legal/sources_terms.json` (o un JSON maestro `sources_policy.json`) leído tanto por Python (`sources_registry.py`) como por TypeScript (`sourcePolicy.ts`).
  3. Exponer `getJobSourcePolicy(job)` en `sourcePolicy.ts` para que las vistas, sitemaps y feeds XML (`/api/feeds/jooble`, `/api/feeds/talent`) apliquen automáticamente `rel` (`nofollow` vs `follow`), `shouldEmitJobPostingSchema` y `allow_third_party_feeds`.
- **KPI / Resultado esperado:** Cumplimiento contractual automático al 100% frente a los ToS de todas las fuentes agregadas sin duplicar lógica entre Python y Next.js.

---

### [M09-040] Ampliar `backend/logic/tdm.py` con soporte `TDM-Policy`, `nosnippet`, meta `robots` `noai` y límite `max_bytes`
- **Prioridad:** `P1` | **Impacto:** `Seguridad/RGPD` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Hardening`
- **Archivos exactos:** `[tdm.py](file:///home/raul/proyecto_empleo/backend/logic/tdm.py#L20-L106)`
- **Situación actual (Evidencia verificada):** `tdm.py#L47-L51` descarga `robots.txt` con `safe_http_get(..., timeout=(3, 6))` usando el `max_bytes` por defecto de `10 MB` (excesivo para un `robots.txt`), solo busca `<meta name="tdm-reservation" content="1">` (`#L20-L23`) e ignora `<meta name="robots" content="noai|noimageai|noindex">` y la cabecera `TDM-Policy` del estándar W3C TDMRep, así como `X-Robots-Tag: nosnippet` o el `Crawl-delay` declarado en `robots.txt`.
- **Propuesta de implementación:**
  1. Limitar la descarga de `robots.txt` en `tdm.py#L47` a `max_bytes=512 * 1024` (512 KB, RFC 9309).
  2. Ampliar `has_html_tdm_reservation` / `is_scraping_allowed` para detectar `<meta name="robots" ...>` con directivas `noai`, `noimageai` o `nosnippet` y registrar `tdm-policy` en metadatos de auditoría para revisión de `legal_sources`.
  3. Exponer `get_crawl_delay(url)` desde el `RobotFileParser` cacheado para respetar pausas entre peticiones de scrapers.
- **KPI / Resultado esperado:** Respeto estricto de RFC 9309 y W3C TDMRep/Directiva (UE) 2019/790 Art. 4 sin riesgo de descargas desbordadas en `robots.txt`.

---

### [M09-041] Sincronizar `docs/legal/third_parties.json` con el stack real activo (retirar Clearbit y añadir proveedores LLM / R2)
- **Prioridad:** `P1` | **Impacto:** `Seguridad/RGPD` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** `[third_parties.json](file:///home/raul/proyecto_empleo/docs/legal/third_parties.json#L79-L142)` y `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/privacy/page.tsx#L120-L131)`
- **Situación actual (Evidencia verificada):** `docs/legal/third_parties.json#L79-L85` aún declara `"logo.clearbit.com"` (`Clearbit / HubSpot`) como activo cuando `privacy/page.tsx#L130` confirma que fue retirado y reemplazado por `/api/company-logo`. En contraste, `third_parties.json` omite los proveedores LLM activos de `FreeLLMRouter` (`api.groq.com`, `integrate.api.nvidia.com`, `openrouter.ai`), `generativelanguage.googleapis.com` y Cloudflare R2 (`r2.cloudflarestorage.com`) citados en `00_INDICE.md` y `privacy/page.tsx#L126`.
- **Propuesta de implementación:**
  1. Eliminar la entrada obsoleta `logo.clearbit.com` de `docs/legal/third_parties.json`.
  2. Añadir entradas explícitas (con `in_privacy_policy: true` y aclaración `sin PII`) para `api.groq.com`, `integrate.api.nvidia.com`, `openrouter.ai`, `generativelanguage.googleapis.com` y `r2.cloudflarestorage.com`, reflejando también en `privacy/page.tsx` sección 5 bis la mención genérica a proveedores LLM de respaldo sin transferencia de PII.
  3. Ejecutar los tests del agente `legal_privacy` para confirmar 0 falsos positivos de desalineación.
- **KPI / Resultado esperado:** Inventario de terceros 100% verídico frente a la realidad técnica de `ecosierraserver` y sin desviaciones Art. 13/28 RGPD.

---

### [M09-042] Actualizar `PLAYBOOK_BRECHAS_RGPD.md` y `ARQUITECTURA_SEGURIDAD_TRUST_BOUNDARIES.md` a la topología real de `ecosierraserver`
- **Prioridad:** `P1` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Refactor`
- **Archivos exactos:** `[PLAYBOOK_BRECHAS_RGPD.md](file:///home/raul/proyecto_empleo/docs/PLAYBOOK_BRECHAS_RGPD.md#L1-L29)` y `[ARQUITECTURA_SEGURIDAD_TRUST_BOUNDARIES.md](file:///home/raul/proyecto_empleo/ARQUITECTURA_SEGURIDAD_TRUST_BOUNDARIES.md#L1-L503)`
- **Situación actual (Evidencia verificada):** Tanto `docs/PLAYBOOK_BRECHAS_RGPD.md#L8-L25` como todo `ARQUITECTURA_SEGURIDAD_TRUST_BOUNDARIES.md` siguen describiendo la topología retirada (Vercel Serverless + `db_proxy.php` HTTP + cPanel Raiola + FTP Deploy + `deploy_cpanel.yml`), mencionando en `#L14` del Playbook "Rotar secretos comprometidos en Vercel" y `DB_PROXY_SECRET`. En un incidente real P0, seguir ese playbook induciría a error operativo al olvidar `cloudflared`, `nginx`, `PM2` (`portal-web`), `portal-agents.service`, Redis local y los tokens de FreeLLMRouter.
- **Propuesta de implementación:**
  1. Actualizar `docs/PLAYBOOK_BRECHAS_RGPD.md` con comandos y rutas reales de `ecosierraserver` (`frontend/.env.local`, `backend/.env`, `systemctl restart portal-web portal-agents`, `redis-cli FLUSHDB`, `revokeAllAdminSessionsAsync()`, rotación `R2`/GitHub Secrets).
  2. Refactorizar `ARQUITECTURA_SEGURIDAD_TRUST_BOUNDARIES.md` sustituyendo el diagrama Vercel↔Raiola por los límites reales (`Internet → Cloudflare → cloudflared → nginx → PM2 Next.js ↔ MySQL 8 / Redis 7` + `portal-agents.service` ↔ `FreeLLMRouter`) y retirando los ~25 scripts antiguos ya consolidados en `consolidate_production_schema.py`.
- **KPI / Resultado esperado:** Tiempo de contención ante incidentes (MTTR) <2h garantizado mediante runbooks alineados con producción real.

---

### [M09-043] Visibilizar alerta de configuración legal incompleta (`LEGAL_NIF`/`LEGAL_ADDRESS`) en `/admin/seguridad-legal` y `legal.py`
- **Prioridad:** `P2` | **Impacto:** `Seguridad/RGPD` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Hardening`
- **Archivos exactos:** `[legalConfig.ts](file:///home/raul/proyecto_empleo/frontend/lib/legalConfig.ts#L5-L20)`, `[legal.py](file:///home/raul/proyecto_empleo/backend/logic/legal.py#L6-L14)` y `[SeguridadLegalClient.tsx](file:///home/raul/proyecto_empleo/frontend/app/admin/seguridad-legal/SeguridadLegalClient.tsx#L292-L316)`
- **Situación actual (Evidencia verificada):** Tanto `legalConfig.ts#L9-L10` como `backend/logic/legal.py#L8` usan placeholders por defecto (`"Pendiente de publicación en entorno..."`) si no se definen `NEXT_PUBLIC_LEGAL_NIF`/`LEGAL_NIF`. Aunque existe `isLegalConfigComplete()`, solo se consulta parcialmente y no se expone en el dashboard `/admin/seguridad-legal` ni bloquea campañas de correo masivo cuando falta el NIF obligatorio por LSSI-CE Art. 10.
- **Propuesta de implementación:**
  1. Devolver `legalConfigComplete: isLegalConfigComplete()` en la respuesta de `GET /api/admin/seguridad-legal` y mostrar un banner visible `role="alert"` en `SeguridadLegalClient.tsx` si es `false`.
  2. En `backend/logic/legal.py#L11`, emitir una advertencia estructurada (o fallo en modo estricto) si `LEGAL_NIF` contiene `"Pendiente"` al generar pies de newsletter.
- **KPI / Resultado esperado:** Visibilidad inmediata de incumplimientos LSSI-CE Art. 10 antes de enviar comunicaciones o emitir páginas legales.

---

### [M09-044] Corregir copy desactualizado en `/sobre-nosotros` (`Cada 6 Horas`, `**Raúl M.**`) y limpiar imports muertos legales
- **Prioridad:** `P2` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `UX Polish`
- **Archivos exactos:** `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/sobre-nosotros/page.tsx#L91-L133)`, `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/aviso-legal/page.tsx#L3)`, `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/privacy/page.tsx#L3)` y `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/terminos/page.tsx#L4)`
- **Situación actual (Evidencia verificada):** En `frontend/app/sobre-nosotros/page.tsx#L114` aparece Markdown literal `**Raúl M.**` dentro de una etiqueta JSX `<p>`, renderizando los asteriscos en pantalla. Además, `#L91` y `#L133` afirman "Cada 6 Horas" mientras la programación real en `consolidate_production_schema.py#L1082` para `scout` es `0 */4 * * *` (cada 4 horas). Por otro lado, `aviso-legal/page.tsx#L3`, `privacy/page.tsx#L3` y `terminos/page.tsx#L4` importan `BASE_URL` sin usarlo.
- **Propuesta de implementación:**
  1. Reemplazar `**Raúl M.**` por `<strong>Raúl M.</strong>` y actualizar la cadencia a `"Cada 4 Horas"` / `"cada 4 horas"` en `sobre-nosotros/page.tsx`.
  2. Eliminar el import sin uso `BASE_URL` en `aviso-legal/page.tsx`, `privacy/page.tsx` y `terminos/page.tsx`.
- **KPI / Resultado esperado:** Consistencia editorial E-E-A-T y código libre de warnings de lint/TS en las páginas institucionales.

---

### [M09-045] Añadir filtro por complejidad y modal accesible (`aria-modal` + focus trap) en `/admin/seguridad-legal`
- **Prioridad:** `P2` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `UX Polish`
- **Archivos exactos:** `[SeguridadLegalClient.tsx](file:///home/raul/proyecto_empleo/frontend/app/admin/seguridad-legal/SeguridadLegalClient.tsx#L58-L753)` y `[route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/admin/seguridad-legal/route.ts#L34-L72)`
- **Situación actual (Evidencia verificada):** En `SeguridadLegalClient.tsx#L715-L751`, el bloque `noteModal` se renderiza como un `<div>` inline dentro del detalle expandido sin `role="dialog"`, sin `aria-modal`, ni retorno de foco al botón disparador al cancelar/pulsar `Escape`. Además, aunque el exportador `.md` filtra por `complexity IN ('medium', 'high')`, el API `GET /api/admin/seguridad-legal` y los selectores de la UI no permiten filtrar por `complexity` (`low`/`medium`/`high`).
- **Propuesta de implementación:**
  1. Añadir filtro opcional `complexity` (`all | low | medium | high`) en `GET /api/admin/seguridad-legal/route.ts` y su selector en `SeguridadLegalClient.tsx`.
  2. Mover `noteModal` a un diálogo accesible real (`role="dialog"`, `aria-modal="true"`, `aria-labelledby`, foco inicial en `<textarea>` y restauración de foco al cerrar).
- **KPI / Resultado esperado:** Triage más rápido de hallazgos de baja complejidad vs complejos y accesibilidad completa por teclado en el panel de cumplimiento.

---

## Bloque 6 · Vistas `v_ai_*`, Observabilidad SRE, SEO Monitor y Calidad de Datos (`M09-046`..`M09-050`)

### [M09-046] Ampliar catálogo de vistas `v_ai_*` sin PII y corregir `total_checkout_starts` / índices de fecha
- **Prioridad:** `P1` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** `[consolidate_production_schema.py](file:///home/raul/proyecto_empleo/backend/consolidate_production_schema.py#L931-L986)` y `[least_privilege_users.sql](file:///home/raul/proyecto_empleo/backend/sql/least_privilege_users.sql#L150-L165)`
- **Situación actual (Evidencia verificada):** `consolidate_production_schema.py#L932-L986` define 4 vistas `v_ai_*` para `portal_analyst` y agentes LLM, pero:
  1. `v_ai_overview_30d` (`#L933-L942`) omite `SUM(checkout_starts) AS total_checkout_starts` (columna existente en `analytics_daily_pages#L827`).
  2. `v_ai_revenue_monthly` (`#L971-L986`) agrupa con `DATE_FORMAT(occurred_at, '%Y-%m')`, sin cubrir métricas agregadas de ofertas IT ni salud de agentes.
  3. Faltan vistas sin PII para el rendimiento del mercado laboral (`v_ai_jobs_market_30d`), rendimiento editorial (`v_ai_editorial_30d`) y salud de agentes (`v_ai_agents_health_7d`).
- **Propuesta de implementación:**
  1. Actualizar `v_ai_overview_30d` incluyendo `COALESCE(SUM(checkout_starts), 0) AS total_checkout_starts`.
  2. Crear de forma idempotente en `consolidate_production_schema.py`:
     - `v_ai_jobs_market_30d`: agregación por `category`, `work_mode`, `seniority_level` (conteos y percentiles/promedio salarial sin `company_email` ni `url_source`).
     - `v_ai_editorial_30d`: agregación de `blog_post_metrics_daily` últimos 30 días sin PII.
     - `v_ai_agents_health_7d`: agregación de `agent_runs` por `agent_key, status` últimos 7 días (sin `error_trace` para evitar fugas accidentales).
  3. Conceder `GRANT SELECT` sobre las nuevas vistas a `'portal_analyst'@'127.0.0.1'` y `'portal_analyst'@'localhost'` en `least_privilege_users.sql`.
- **KPI / Resultado esperado:** Contexto analítico completo y 100% libre de PII para informes automatizados e IAs de coste cero.

---

### [M09-047] Endurecer `monitor_search_console.py` (SSRF, detección de salario `'Consultar'` y paridad completa de shards XML)
- **Prioridad:** `P1` | **Impacto:** `SEO` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** `[monitor_search_console.py](file:///home/raul/proyecto_empleo/backend/monitor_search_console.py#L99-L162)` y `[monitor_search_console.py](file:///home/raul/proyecto_empleo/backend/monitor_search_console.py#L270-L293)`
- **Situación actual (Evidencia verificada):** En `monitor_search_console.py`:
  1. `validate_job_schema_from_db` (`#L144-L145`) evalúa `if salary and str(salary).strip(): result["with_salary"] += 1`. Como `jobs.salary` tiene `DEFAULT 'Consultar'` (`consolidate_production_schema.py#L81`), casi el 100% de ofertas sin salario real pasan ese check y nunca se dispara la alerta `< 30%` (`#L153`).
  2. `fetch_page_html` (`#L106`) usa `requests.get(...)` directamente en lugar de `safe_http_get` (`backend/logic/ssrf.py`), y limita el tamaño sin `max_bytes`.
  3. El chequeo de paridad BD vs Sitemaps (`#L282`) corta arbitrariamente a `sitemap_shards[:12]`, produciendo falsos positivos de desfase (`ratio < 0.75`) cuando el catálogo supera 12 shards de sitemap.
- **Propuesta de implementación:**
  1. En `validate_job_schema_from_db`, consultar también `salary_min, salary_max` y excluir valores vacíos/placeholder (`'consultar'`, `'sin especificar'`, `'no especificado'`, `'a convenir'`).
  2. Usar `safe_http_get` (`logic/ssrf.py`) en `fetch_page_html` (o validar explícitamente contra `BASE_URL` permitido).
  3. Eliminar el corte `sitemap_shards[:12]` (o paginar todos los shards listados en `/sitemap.xml` con límite razonable de 100 shards y timeout por shard).
- **KPI / Resultado esperado:** Diagnóstico real de cobertura salarial para Google for Jobs y cero falsas alarmas Telegram por truncado de sitemaps.

---

### [M09-048] Ampliar `redact_secrets()` en `privacy.py` para claves NVIDIA NIM, OpenRouter, Cloudflare y trazas SQL
- **Prioridad:** `P2` | **Impacto:** `Seguridad/RGPD` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Hardening`
- **Archivos exactos:** `[privacy.py](file:///home/raul/proyecto_empleo/backend/logic/privacy.py#L16-L39)` y `[securityLogger.ts](file:///home/raul/proyecto_empleo/frontend/lib/securityLogger.ts#L8-L33)`
- **Situación actual (Evidencia verificada):** `redact_secrets()` en `backend/logic/privacy.py#L16-L39` redacta tokens de Telegram, GitHub, Stripe, Groq (`gsk_`), Resend (`re_`) y Google (`AIza`), pero no redacta claves activas de `FreeLLMRouter` ni infraestructura actual: NVIDIA NIM (`nvapi-...`), OpenRouter (`sk-or-v1-...`), tokens de Cloudflare (`cfat_...` / `cfut_...`), ni parámetros `MYSQL_PASSWORD` en mensajes de `pymysql`. Asimismo, `frontend/lib/securityLogger.ts` no tiene equivalente `redactSecrets`.
- **Propuesta de implementación:**
  1. Añadir patrones regex en `backend/logic/privacy.py`:
     - `r"\bnvapi-[A-Za-z0-9_-]{20,}\b"` → `[NVIDIA_KEY_REDACTED]`
     - `r"\bsk-or-v1-[A-Za-z0-9]{20,}\b"` → `[OPENROUTER_KEY_REDACTED]`
     - `r"\b(?:cfat|cfut)_[A-Za-z0-9_-]{20,}\b"` → `[CLOUDFLARE_TOKEN_REDACTED]`
  2. Crear helper espejo `redactSensitiveValues` en `frontend/lib/securityLogger.ts` antes de hacer `console.error` / envío a Telegram.
  3. Añadir casos de prueba en `backend/tests/` con claves sintéticas de cada proveedor.
- **KPI / Resultado esperado:** Cero exposición accidental de API keys de IA o infraestructura en logs, `agent_runs.error_trace` o alertas Telegram.

---

### [M09-049] Corregir traducción SQL de `ON CONFLICT` / placeholders repetidos en `db.ts`/`psycopg2.py` y retirar shadowing en `check_db.py`
- **Prioridad:** `P2` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** `[db.ts](file:///home/raul/proyecto_empleo/frontend/lib/db.ts#L160-L225)`, `[psycopg2.py](file:///home/raul/proyecto_empleo/backend/psycopg2.py#L173-L242)` y `[check_db.py](file:///home/raul/proyecto_empleo/backend/check_db.py#L1-L31)`
- **Situación actual (Evidencia verificada):**
  1. En `backend/psycopg2.py#L199`, `ON CONFLICT (...) DO UPDATE SET` traduce `EXCLUDED.col` a `VALUES(col)`, sintaxis **deprecada en MySQL 8.0.20+** (genera warnings frecuentes en logs si se usa con `INSERT ... ON DUPLICATE KEY UPDATE`), y `CursorWrapper._translate_sql` (`#L190-L191`) falla si `ON CONFLICT DO NOTHING` no lleva columna (`ON CONFLICT DO NOTHING` sin paréntesis).
  2. En `frontend/lib/db.ts#L187-L206`, si una query reordena `$2 ... $1`, funciona, pero si `params` tiene objetos o el SQL usa `::jsonb`/`::int` o `RETURNING`, `mysql2` fallará al ejecutar.
  3. `backend/check_db.py#L2-L31` importa `psycopg2` (el shim local) y además imprime errores crudos sin `redact_secrets`.
- **Propuesta de implementación:**
  1. Soportar `ON CONFLICT DO NOTHING` (sin columna entre paréntesis) en `backend/psycopg2.py#L191` y migrar `EXCLUDED.col` al alias `AS new_row` o documentar la migración progresiva hacia SQL MySQL 8 nativo.
  2. En `backend/check_db.py`, usar `from db_helper import get_db_connection` directamente y `redact_secrets(str(e))` en el `except`.
- **KPI / Resultado esperado:** Eliminación de warnings `VALUES() is deprecated` en MySQL 8 y scripts CLI libres de fugas de credenciales en errores.

---

### [M09-050] Aplicar política de 2 fallos consecutivos (`link_fail_count >= 2`) y trazabilidad `archived_reason` en `deactivate_expired_jobs.py`
- **Prioridad:** `P2` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** `[deactivate_expired_jobs.py](file:///home/raul/proyecto_empleo/backend/deactivate_expired_jobs.py#L76-L80)` y `[deactivate_expired_jobs.py](file:///home/raul/proyecto_empleo/backend/deactivate_expired_jobs.py#L179-L202)`
- **Situación actual (Evidencia verificada):** En `deactivate_expired_jobs.py#L189-L200`, una única respuesta `404` o `410` transitoria (por mantenimiento temporal o protección anti-bot del portal de origen) desactiva inmediatamente la oferta (`is_active = 0`). Mientras tanto, la columna `jobs.link_fail_count` (`consolidate_production_schema.py#L992`) y `jobs.archived_reason` (`#L993`) no se rellenan ni al caducar a los 45 días (`#L77`) ni al fallar el enlace (`#L198`).
- **Propuesta de implementación:**
  1. Al expirar por 45 días (`#L77`), fijar `archived_reason = COALESCE(archived_reason, 'expired_45d')`.
  2. En el detector de enlaces muertos (`#L179-L202`), incrementar `link_fail_count = link_fail_count + 1, last_link_check_at = NOW()` en `404/410` y desactivar (`is_active = 0, expired_at = COALESCE(expired_at, NOW()), archived_reason = 'dead_link_404'`) solo cuando `link_fail_count + 1 >= 2`; resetear `link_fail_count = 0` en respuestas `2xx/3xx`.
- **KPI / Resultado esperado:** Reducción de falsos positivos de desactivación por microcortes en fuentes externas y trazabilidad exacta de bajas (`expired_45d` vs `dead_link_404`).
