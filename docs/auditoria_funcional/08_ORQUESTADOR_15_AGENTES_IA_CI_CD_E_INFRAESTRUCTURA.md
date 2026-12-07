# Módulo 08 — Orquestador, 15 Agentes Autónomos, Cumplimiento SecLegal, CI/CD e Infraestructura

> **Volver al índice:** [00_INDICE_MAESTRO_AUDITORIA.md](file:///home/raul/proyecto_empleo/docs/auditoria_funcional/00_INDICE_MAESTRO_AUDITORIA.md)  
> **Modo:** Solo lectura (`AUDIT ONLY`) sobre `HEAD` (`c1c80d7`) y verificación en vivo sobre `https://portalempleoit.com`.  
> **Alcance del módulo:** `backend/agents/*` (`orchestrator`, `base`, `db`, `llm_router`, `scout`, `enricher`, `freshness`, `seo_writer`, `quality_gate`, `blog_pruner`, `messenger`, `metrics_rollup`, `watchdog`, `maintainer`, `maint_inspector`, 6 agentes `seclegal`), `telegram_admin.py`, `.github/workflows/*.yml`, `scripts/*` y suites de tests.

## Resumen Cuantitativo

| Total Hallazgos | P0 - Crítico | P1 - Alto | P2 - Medio | P3 - Mejora/Bajo |
| :---: | :---: | :---: | :---: | :---: |
| **36** | **3** | **21** | **12** | **0** |

---

## Hallazgos Verificados

### `AGT-001` — [Severidad: P0] Deduplicación de record_agent_event silencia múltiples alertas críticas P0 del mismo check_id seclegal
- **Categoría:** Seguridad/RGPD
- **Esfuerzo:** S
- **Ubicación:** [db.py](file:///home/raul/proyecto_empleo/backend/agents/db.py#L72-L252)
- **Diagnóstico verificado:** `FindingSink.report` (`backend/agents/seclegal/findings.py:195-212`) pasa `"component": self.agent_key` dentro de `details`, y `record_agent_event` (`backend/agents/db.py:72-82, 227-252`) calcula el scope con `details.get("source") or details.get("component")`, ignorando `details.get("target")` y `details.get("finding_id")`. Si un agente de seguridad detecta 2 o más hallazgos `critical` o `high` del mismo `check_id` (p. ej. 2 secretos filtrados `repo_secret_leak` o 2 rutas admin sin auth), `record_agent_event` descarta silenciosamente las alertas 2.ª+ mientras `findings.py` graba `notified_severity` en todas.
- **Solución recomendada:** En `_extract_event_scope` (`backend/agents/db.py`), priorizar `details.get("finding_id")` y `details.get("target")` antes de `details.get("source")` / `details.get("component")`. En `seclegal/findings.py`, verificar que `record_agent_event` insertó/notificó antes de actualizar `notified_severity` o usar `target`/`finding_id` en `resolve_pending_agent_events`.

### `AGT-002` — [Severidad: P0] freshness borra ofertas de pago expiradas sin tombstone y elimina jobs sin límite tras LIMIT 500
- **Categoría:** Bug Lógico
- **Esfuerzo:** S
- **Ubicación:** [freshness.py](file:///home/raul/proyecto_empleo/backend/agents/freshness.py#L225-L305)
- **Diagnóstico verificado:** En `backend/agents/freshness.py` (líneas 225-305) hay dos defectos destructivos de ciclo de vida y SEO: (1) la purga de borradores abandonados >48h (`WHERE is_active = 0 AND plan IS NOT NULL AND plan != 'basico' AND created_at < 48h`, líneas 228-235) no filtra `expired_at IS NULL AND archived_reason IS NULL`, eliminando inmediatamente cualquier oferta de pago expirada tras 45 días sin respetar los 30 días de recirculación ni crear tombstone `301`/`410`; (2) la creación de tombstones (línea 255) usa `LIMIT 500`, mientras los `DELETE FROM jobs` posteriores (líneas 280-305) carecen de `LIMIT`, borrando ofertas 501+ sin su tombstone en `expired_jobs_tombstones`.
- **Solución recomendada:** Añadir `AND expired_at IS NULL AND archived_reason IS NULL` al `DELETE` de borradores abandonados (líneas 228-233), y restringir los `DELETE` de recirculación/gracia únicamente a los `id` previamente procesados para `expired_jobs_tombstones` (o iterar en lotes hasta completar los tombstones antes de borrar).

### `AGT-003` — [Severidad: P0] Los 8 scripts de email lanzados por messenger fallan por permiso denegado sobre users.email en portal_agents
- **Categoría:** Esquema/SQL
- **Esfuerzo:** S
- **Ubicación:** [messenger.py](file:///home/raul/proyecto_empleo/backend/agents/messenger.py#L964-L1001)
- **Diagnóstico verificado:** `messenger.py` (líneas 964-999) inyecta `DATABASE_URL = build_agent_database_url()` (`portal_agents`) al ejecutar los 8 scripts de correo (`mailer.py`, `send_custom_alerts.py`, `send_instant_featured_alerts.py`, `send_reactivation.py`, `send_referral_notifications.py`, `send_saved_jobs_reminder.py`, `send_streak_reminder.py`, `send_welcome_onboarding.py`). Todos ellos ejecutan `SELECT 1 FROM users u WHERE u.email = ... AND u.email_notifications_enabled = FALSE`, pero `backend/sql/least_privilege_users.sql` (líneas 33-35) solo concede a `portal_agents` `SELECT (id, email_notifications_enabled, is_active) ON users` (sin `email`), provocando error MySQL `1143 SELECT command denied` en todos los envíos de email.
- **Solución recomendada:** Sustituir en los 8 scripts el filtro `u.email = subscribers.email` por `u.id = subscribers.user_id` (aprovechando `subscribers.user_id` indexado sin exponer PII de `users.email` a `portal_agents`) o conceder `SELECT (id, email, email_notifications_enabled, is_active)` en `least_privilege_users.sql` manteniendo `user_id` como vía principal.

### `AGT-004` — [Severidad: P1] Timeouts y señales en orchestrator no disparan el circuit breaker ni matan grupos de procesos hijos
- **Categoría:** Agentes/SRE
- **Esfuerzo:** S
- **Ubicación:** [orchestrator.py](file:///home/raul/proyecto_empleo/backend/agents/orchestrator.py#L98-L185)
- **Diagnóstico verificado:** En `backend/agents/orchestrator.py`, `_spawn_cmd` (líneas 98-110) lanza `nice -n 10 ...` sin `start_new_session=True`, y `_reap_finished` (líneas 178-183) solo llama a `proc.kill()` sobre el proceso padre, dejando huérfanos a subprocesos hijos (como `scrapy` en `scout` o los scripts de `messenger`). Además, `_finalize_aborted_run` (líneas 122-164) pone `agent_registry.status = 'error'` sin incrementar `consecutive_failures` ni `total_runs` y sin disparar `circuit_breaker_tripped` al llegar a 3 timeouts/señales seguidas.
- **Solución recomendada:** Usar `start_new_session=True` en `_spawn_cmd` y matar el grupo completo con `os.killpg(proc.pid, signal.SIGKILL)` en timeouts/shutdown. En `_finalize_aborted_run`, incrementar `consecutive_failures = consecutive_failures + 1` y `total_runs = total_runs + 1`, transicionar a `status = 'paused'` cuando `consecutive_failures >= 3` y registrar `circuit_breaker_tripped` vía `record_agent_event`.

### `AGT-005` — [Severidad: P1] Orchestrator dispara messenger tras scout sin comprobar new_jobs ni esperar a enricher
- **Categoría:** Bug Lógico
- **Esfuerzo:** S
- **Ubicación:** [orchestrator.py](file:///home/raul/proyecto_empleo/backend/agents/orchestrator.py#L170-L177)
- **Diagnóstico verificado:** En `backend/agents/orchestrator.py` (líneas 172-175), cada vez que `scout` termina con código 0 se lanza inmediatamente `messenger --trigger event`, incluso si `scout` insertó 0 ofertas nuevas o en la ejecución de las 02:00 AM, y en paralelo con `enricher` (que `scout.py:199-203` lanza asíncronamente en segundo plano). Como `messenger.py:953-960` ejecuta canales (`telegram_bot.py`, `send_instant_featured_alerts.py`, `send_push_notifications.py`) siempre que `trigger_type == 'event'`, las alertas pueden enviarse antes de que `enricher` traduzca `title_es` o calcule `work_mode`/`skills_json`.
- **Solución recomendada:** Eliminar el disparo ciego de `messenger` en `orchestrator.py` tras `scout`; hacer que `scout` (o `enricher` al finalizar cuando `new_jobs > 0`) encadene la ejecución o dispare `messenger` solo si hubo nuevas vacantes y tras completar el enriquecimiento determinista/LLM.

### `AGT-006` — [Severidad: P1] Conexión MySQL obsoleta tras ejecuciones largas impide liberar lock_token y cerrar agent_runs
- **Categoría:** Agentes/SRE
- **Esfuerzo:** S
- **Ubicación:** [base.py](file:///home/raul/proyecto_empleo/backend/agents/base.py#L249-L369)
- **Diagnóstico verificado:** En `backend/agents/base.py`, `run_lifecycle` abre la conexión MySQL al inicio (línea 79) y la mantiene inactiva durante `self.execute(ctx)` (hasta 900s en `scout` o `sec_codeguard`), sin llamar a `conn.ping(reconnect=True)` antes de cerrar la corrida (líneas 249-291) ni en `_finalize_failure` (líneas 330-369). Ante un corte TCP o `wait_timeout` de MySQL, el cierre del run y la liberación de `lock_token` fallan con excepción, dejando el registro en `agent_runs` atascado en `'running'` y el lock retenido hasta el TTL.
- **Solución recomendada:** Invocar `conn.ping(reconnect=True)` (con fallback a `get_agents_db_connection(autocommit=True)` en un bloque `try/except`) al inicio de la persistencia final tanto en la ruta de éxito como en `_finalize_failure` para garantizar la liberación de `lock_token` y el cierre de `agent_runs`.

### `AGT-007` — [Severidad: P1] Cuotas LLM multiplicadas 3x por perfil, carrera TOCTOU y spam de eventos de presupuesto agotado
- **Categoría:** Bug Lógico
- **Esfuerzo:** S
- **Ubicación:** [llm_router.py](file:///home/raul/proyecto_empleo/backend/agents/llm_router.py#L195-L253)
- **Diagnóstico verificado:** En `backend/agents/llm_router.py` (líneas 195-253), `_check_budget` y `_record_usage` usan `scope_key = f"llm:{provider}:{profile}"`, creando 3 cuotas separadas por proveedor y multiplicando por 3× los topes diarios Free Tier (`DEFAULT_PROVIDER_LIMITS`). Además, la verificación y el incremento no son atómicos (condición de carrera TOCTOU entre subprocesos paralelos), y al agotarse la cuota `_check_budget` emite un evento `llm_daily_budget_exhausted` sin deduplicar en cada iteración de lote (`enricher`, `legal_content`).
- **Solución recomendada:** Unificar `scope_key = f"llm:{provider}"` en `FreeLLMRouter`, reservar la petición de forma atómica con un único `UPDATE agent_daily_budgets SET used_requests = used_requests + 1 WHERE ... AND (max_requests = 0 OR used_requests < max_requests) AND (max_tokens = 0 OR used_tokens < max_tokens)` antes de llamar a la API externa, y deduplicar el aviso `llm_daily_budget_exhausted` una vez por día/proveedor.

### `AGT-008` — [Severidad: P1] scout enmascara fallos de Stratos y subestima new_jobs si la corrida supera 10 minutos
- **Categoría:** Funcional
- **Esfuerzo:** S
- **Ubicación:** [scout.py](file:///home/raul/proyecto_empleo/backend/agents/scout.py#L153-L236)
- **Diagnóstico verificado:** En `backend/agents/scout.py` (líneas 153-166 y 220-235), `scraper_infoempleo.scrape_stratos()` captura internamente errores HTTP/parseo y 0 ofertas sin lanzar excepción (`backend/scraper_infoempleo.py:31-43,72-74`), por lo que `scout.py` siempre marca `"Stratos"` en `sources_ok` sin registrar su conteo en `source_counts` y resuelve falsamente alertas pendientes de `Stratos`. Asimismo, `inserted_recent` (línea 175) usa `INTERVAL 10 MINUTE` mientras el timeout de `scout` es 900s (15 min), pudiendo subestimar `new_jobs` y omitir `enricher`/revalidación si la corrida supera 10 minutos.
- **Solución recomendada:** Hacer que `scrape_stratos()` devuelva un reporte estructurado `{count, status, error}` (análogo a `remoteok.py`) y que `scout.py` registre `source_counts` para `Stratos` y `Tecnoempleo`; usar el `started_at` real de la corrida en lugar de `INTERVAL 10 MINUTE` para contar nuevas vacantes insertadas.

### `AGT-009` — [Severidad: P1] enricher marca enrichment_version=1 incluso cuando falla el LLM y no valida rango salarial coherente
- **Categoría:** Bug Lógico
- **Esfuerzo:** S
- **Ubicación:** [enricher.py](file:///home/raul/proyecto_empleo/backend/agents/enricher.py#L213-L282)
- **Diagnóstico verificado:** En `backend/agents/enricher.py` (líneas 219-221 y 252-281), cuando `router.generate_structured` retorna `None` (cuota agotada o error LLM), el bucle hace `break` pero persiste igualmente `enriched_at = NOW(), enrichment_version = 1` en las 50 filas, bloqueando permanentemente que las ofertas pendientes de `needs_llm` vuelvan a enriquecerse cuando haya cuota. Además, `EnrichedJobItem` (líneas 35-43) no valida `salary_min_eur <= salary_max_eur`.
- **Solución recomendada:** Solo actualizar `enrichment_version = ENRICHMENT_VERSION` en las filas que no requerían LLM o que recibieron respuesta LLM válida (manteniendo `enrichment_version = 0` junto con los campos deterministas en las omitidas por fallo LLM), y añadir un `@model_validator` en `EnrichedJobItem` que asegure `salary_min_eur <= salary_max_eur`.

### `AGT-010` — [Severidad: P1] LIMIT 40 innecesario en freshness acumula ofertas expiradas >45 días como activas
- **Categoría:** SEO
- **Esfuerzo:** XS
- **Ubicación:** [freshness.py](file:///home/raul/proyecto_empleo/backend/agents/freshness.py#L124-L161)
- **Diagnóstico verificado:** En `backend/agents/freshness.py` (líneas 124-161), la caducidad de ofertas activas >45 días aplica `LIMIT 40` en una única ejecución diaria (04:00), justificado en un comentario para respetar cuota de Google Indexing API; sin embargo, el bloque solo invoca `submit_urls_to_indexnow` (que admite hasta 10.000 URLs por petición). Si ingresan >40 ofertas diarias, se acumula una cola creciente de vacantes >45 días marcadas erróneamente como `is_active = 1`.
- **Solución recomendada:** Elevar el lote de expiración >45d en `freshness.py` (p. ej. a 500 o bucle paginado hasta agotar filas vencidas) y enviar todas las URLs expiradas en bloques de hasta 1000 a `submit_urls_to_indexnow`.

### `AGT-011` — [Severidad: P1] blog_pruner inserta texto plano en columna JSON judge_rubric_json provocando error SQL 3140
- **Categoría:** Esquema/SQL
- **Esfuerzo:** XS
- **Ubicación:** [blog_pruner.py](file:///home/raul/proyecto_empleo/backend/agents/blog_pruner.py#L151-L174)
- **Diagnóstico verificado:** En `backend/agents/blog_pruner.py` (líneas 162-174), al encolar un post para refresco editorial se inserta un literal de texto plano (`f"Refresco solicitado por blog_pruner: ..."`) en la columna `agent_content_drafts.judge_rubric_json`, definida como `JSON NULL` en MySQL 8 (`backend/consolidate_production_schema.py:708`). MySQL 8 rechaza el `INSERT` con `DataError (3140, Invalid JSON text)`, abortando el agente en cuanto detecta un artículo candidato a refresco.
- **Solución recomendada:** Serializar el feedback con `json.dumps({"requested_by": "blog_pruner", "impressions": imp, "ctr_pct": round(ctr, 2), "avg_position": pos}, ensure_ascii=False)` antes de insertarlo en `judge_rubric_json`.

### `AGT-012` — [Severidad: P1] quality_gate cuarentena ofertas por fallos HTTP transitorios y omite enriquecer/indexar aprobadas
- **Categoría:** Funcional
- **Esfuerzo:** S
- **Ubicación:** [quality_gate.py](file:///home/raul/proyecto_empleo/backend/agents/quality_gate.py#L104-L400)
- **Diagnóstico verificado:** En `backend/agents/quality_gate.py` (líneas 104-130 y 337-400), `deterministic_free_job_checks` rechaza de inmediato una oferta gratuita (`moderation_status = 'flagged_ai'`, `is_active = 0`) ante cualquier error transitorio de red/timeout o código `429`/`503` en la URL externa de candidatura (a diferencia de `freshness.py` que exige 2 fallos `404/410`). Asimismo, cuando `quality_gate` aprueba una oferta (`auto_approved_ai`, líneas 350-368), no dispara `enricher` ni envía la URL de la oferta aprobada a `index_new_jobs`/IndexNow.
- **Solución recomendada:** Tratar timeouts y respuestas `429`/`5xx` en `deterministic_free_job_checks` como estado transitorio (reintento en el siguiente ciclo o pasar a evaluación IA con advertencia sin marcar `flagged_ai` al primer fallo), y añadir las URLs de ofertas `auto_approved_ai` al lote IndexNow / disparar `enricher` cuando haya nuevas aprobaciones.

### `AGT-013` — [Severidad: P1] Timeout de 300s en messenger insuficiente para ejecutar hasta 11 scripts secuenciales a las 08:05
- **Categoría:** Agentes/SRE
- **Esfuerzo:** S
- **Ubicación:** [messenger.py](file:///home/raul/proyecto_empleo/backend/agents/messenger.py#L953-L1001)
- **Diagnóstico verificado:** `messenger` tiene `lock_ttl_seconds = 300` (`backend/agents/messenger.py:126`) y timeout duro de `300s` en `orchestrator.py:62`, pero a las 08:05 (`_run_user_channels_if_due`, líneas 953-999) ejecuta secuencialmente hasta 11 scripts hijos (`telegram_bot.py`, `telegram_digest.py`, 7-8 scripts de correo, `send_push_notifications.py`), cada uno con `timeout_sec = 120` (hasta 1320s acumulados). Un envío masivo de correos supera los 300s y provoca el `SIGKILL` del orquestador en medio del lote.
- **Solución recomendada:** Ampliar `timeout_sec` en `SCHEDULE_RULES` y `lock_ttl_seconds` de `messenger` cuando corre la franja de las 08:05 (o desacoplar los mailers pesados en una tarea/subproceso asíncrono independiente controlado por el orquestador con timeout dedicado).

### `AGT-014` — [Severidad: P1] messenger ignora TELEGRAM_BOT_TOKEN, lanza /run fuera del supervisor y sobrescribe config_json
- **Categoría:** Bug Lógico
- **Esfuerzo:** S
- **Ubicación:** [messenger.py](file:///home/raul/proyecto_empleo/backend/agents/messenger.py#L381-L416)
- **Diagnóstico verificado:** En `backend/agents/messenger.py` concurren tres defectos: (1) línea 1006 lee `os.getenv("TELEGRAM_TOKEN")` directo ignorando `get_telegram_token()` de `telegram_admin.py` (no soporta `TELEGRAM_BOT_TOKEN`); (2) el comando `/run <arg>` (línea 386) lanza `subprocess.Popen` directo sin pasar por `AgentOrchestrator` (sin timeout duro ni reaping de zombies); (3) la línea 413 sobrescribe `agent_registry.config_json` completo con el snapshot inicial de `context.config` para guardar `telegram_update_offset`, pudiendo pisar cambios guardados desde `/admin/oficina`.
- **Solución recomendada:** Usar `get_telegram_token()`, encolar `/run` como evento `manual_run_requested` en `agent_events` para que lo ejecute `AgentOrchestrator` con timeout y tracking, y persistir `telegram_update_offset` mediante `UPDATE agent_registry SET config_json = JSON_SET(COALESCE(config_json, JSON_OBJECT()), '$.telegram_update_offset', %s)`.

### `AGT-015` — [Severidad: P1] Truncado HTML a 4000 chars rompe digests de Telegram y falta backoff ante HTTP 429
- **Categoría:** Agentes/SRE
- **Esfuerzo:** S
- **Ubicación:** [telegram_admin.py](file:///home/raul/proyecto_empleo/backend/logic/telegram_admin.py#L79-L122)
- **Diagnóstico verificado:** En `backend/logic/telegram_admin.py` (líneas 93-121), `send_telegram_admin_message_with_id` trunca `str(text_html)[:4000]`. Cuando `messenger.py:_flush_queued_events` (líneas 542-566) agrupa hasta 100 eventos en modo digest, el corte a 4000 bytes parte etiquetas HTML (`<code>`, `<b>`), haciendo que Telegram responda HTTP 400 y deje la cola atascada reintentando cada minuto. Además, en modo `immediate=True` (`messenger.py:516-540`) envía hasta 100 peticiones seguidas sin retardo ni manejo de HTTP 429 (`retry_after`), silenciando cualquier código de error de Telegram.
- **Solución recomendada:** Dividir mensajes largos por líneas en `messenger.py` / `telegram_admin.py` antes de superar 3800 caracteres para nunca cortar etiquetas HTML, respetar `parameters.retry_after` en respuestas HTTP 429 con pausa acotada entre envíos en lote, y registrar el status HTTP/error (sanitizado con `redact_secrets`) cuando falle `sendMessage`.

### `AGT-016` — [Severidad: P1] watchdog no dispara alerta P0 cuando /api/health/deep responde 500/503 sin campo status
- **Categoría:** Bug Lógico
- **Esfuerzo:** XS
- **Ubicación:** [watchdog.py](file:///home/raul/proyecto_empleo/backend/agents/watchdog.py#L47-L62)
- **Diagnóstico verificado:** En `backend/agents/watchdog.py` (líneas 47-62 y 201), `_check_local_web` asigna `deep_status = payload.get("status", f"http_{dr.status_code}")`. Si `/api/health/deep` devuelve HTTP 500 o 503 con un cuerpo de error sin clave `"status"` (p. ej. `{"error": "Health check secret not configured"}`), `deep_status` vale `"http_503"`, pero la condición P0 en la línea 201 solo comprueba `web_info.get("deep_status") == "error"`, omitiendo la alerta `portal_outage_p0`.
- **Solución recomendada:** Guardar también `deep_http_code = dr.status_code` en `_check_local_web` y disparar `portal_outage_p0` cuando `deep_status == "error"` o `deep_http_code >= 500` (o `not secret` en producción).

### `AGT-017` — [Severidad: P1] monitor_search_console consulta rutas /sitemap/1-2.xml inexistentes y alerta directo a las 06:30 AM
- **Categoría:** SEO
- **Esfuerzo:** S
- **Ubicación:** [monitor_search_console.py](file:///home/raul/proyecto_empleo/backend/monitor_search_console.py#L253-L281)
- **Diagnóstico verificado:** `watchdog.py` (líneas 293-311) ejecuta `monitor_search_console.monitor_gsc_and_indexation()`, el cual solicita `/sitemap/1.xml` y `/sitemap/2.xml` (`backend/monitor_search_console.py:257`), rutas que no existen en Next.js (los sitemaps activos están en `/sitemap.xml` y `/sitemaps/jobs-active/...`). Esto provoca `sitemap_urls_count == 0` cada mañana a las 06:30 AM y llama directamente a `notify_telegram_topic('seo', ...)` saltándose la ventana silenciosa de `messenger` y `agent_events`.
- **Solución recomendada:** Actualizar `monitor_search_console.py` para leer el índice `/sitemap.xml` y verificar los sitemaps reales bajo `/sitemaps/jobs-active/*.xml` (y demás sub-sitemaps), y devolver los avisos al `WatchdogAgent` para registrarlos en `agent_events` dentro del flujo normal de `messenger`.

### `AGT-018` — [Severidad: P1] Código muerto de rollback Modo B mantiene /var/www/proyecto_empleo/backend escribible en systemd
- **Categoría:** Seguridad/RGPD
- **Esfuerzo:** S
- **Ubicación:** [maintainer.py](file:///home/raul/proyecto_empleo/backend/agents/maintainer.py#L494-L562)
- **Diagnóstico verificado:** `_rollback_failed_mode_b_if_needed` en `backend/agents/maintainer.py` (líneas 494-562) busca eventos `mode_b_applied` para sobrescribir archivos bajo `backend/scrapers/`, pero desde SEC-2026-054 `execute_mode_b_for_scraper` ya nunca escribe en producción ni emite `mode_b_applied` (solo abre PR con `mode_b_proposal_ready`). Sin embargo, por culpa de esta ruta muerta, `scripts/systemd/portal-agents.service` (línea 29) mantiene `ReadWritePaths=... /var/www/proyecto_empleo/backend`, permitiendo escritura en el árbol Git de producción.
- **Solución recomendada:** Eliminar `_rollback_failed_mode_b_if_needed` (o limitarlo a cerrar el evento de propuesta) y retirar `/var/www/proyecto_empleo/backend` de `ReadWritePaths` en `scripts/systemd/portal-agents.service`, dejando el árbol de código en modo solo lectura (`ProtectSystem=strict`).

### `AGT-019` — [Severidad: P1] sec_codeguard omite frontend/components/ y auto-cierra hallazgos si Bandit falla sin stdout
- **Categoría:** Seguridad/RGPD
- **Esfuerzo:** S
- **Ubicación:** [sec_codeguard.py](file:///home/raul/proyecto_empleo/backend/agents/sec_codeguard.py#L104-L471)
- **Diagnóstico verificado:** En `backend/agents/sec_codeguard.py`: (1) `scan_nextjs_rules` (línea 108) solo escanea `frontend/app`, `frontend/lib` y `middleware.ts`, dejando fuera `frontend/components/` donde viven la mayoría de componentes cliente susceptibles a `dangerouslySetInnerHTML`, `eval` o `NEXT_PUBLIC_*`; (2) `_check_bandit` (línea 469) devuelve `[], {"bandit_sast"}` siempre que `proc.stdout` está vacío, provocando que un fallo de ejecución de Bandit (error a `stderr` y `returncode > 1`) auto-cierre falsamente todos los hallazgos `bandit_sast` abiertos. Además, `bandit` ni `pytest` están instalados en el `backend/venv` local.
- **Solución recomendada:** Incluir `"components"` en la tupla de subdirectorios de `scan_nextjs_rules`, comprobar `if proc.returncode not in (0, 1) or not raw_out:` en `_check_bandit` para devolver `set()` (no cerrar hallazgos) y reportar el error si Bandit falló, y sincronizar `backend/venv` con `requirements.txt`.

### `AGT-020` — [Severidad: P1] legal_sources reporta falso positivo permanente en stratos y auto-cierra cambios de ToS a las 24h
- **Categoría:** Bug Lógico
- **Esfuerzo:** S
- **Ubicación:** [legal_sources.py](file:///home/raul/proyecto_empleo/backend/agents/legal_sources.py#L29-L229)
- **Diagnóstico verificado:** En `backend/agents/legal_sources.py`: (1) `SCOUT_KEY_NORMALIZATION` (línea 37) mapea `"stratos": "stratos"`, pero `backend/logic/sources_registry.py` (líneas 3-70) registra `"infoempleo"` y carece de `"stratos"`, generando un falso hallazgo `HIGH` permanente `source_unregistered`; (2) en `_check_sources_compliance` (líneas 162-229), los ToS con HTTP != 200 se ignoran silenciosamente, `soup.get_text()` incluye `<script>`/`<style>`/tokens dinámicos provocando falsos cambios, y un cambio real `source_terms_changed` se auto-cierra a las 24h en la siguiente ejecución al igualarse el hash en `close_missing`.
- **Solución recomendada:** Registrar `"stratos"` en `SOURCES_REGISTRY` (`backend/logic/sources_registry.py`), extraer solo contenido principal sin `<script>/<style>/<nav>` al calcular hashes de ToS, y excluir `source_terms_changed` del autocierre automático `close_missing` (requiriendo cierre humano o verificación explícita).

### `AGT-021` — [Severidad: P1] legal_privacy omite components/app en terceros, oculta fallos SQL y auto-cierra hallazgos si falla /privacy
- **Categoría:** Seguridad/RGPD
- **Esfuerzo:** S
- **Ubicación:** [legal_privacy.py](file:///home/raul/proyecto_empleo/backend/agents/legal_privacy.py#L100-L389)
- **Diagnóstico verificado:** En `backend/agents/legal_privacy.py`: (1) `_extract_third_party_domains_from_frontend` (líneas 100-119) solo inspecciona `frontend/lib`, `next.config.ts`, `middleware.ts` y `app/layout.tsx`, omitiendo `frontend/components/` y las páginas/rutas de `frontend/app/`; (2) `_check_third_party_drift` (líneas 364-389) captura cualquier error al descargar `/privacy` con `except Exception: pass` y retorna `"third_party_missing_in_privacy"` en `completed_ids`, cerrando hallazgos previos; (3) `_check_retention` (líneas 177-191) silencia errores SQL distintos de falta de permisos.
- **Solución recomendada:** Ampliar `_extract_third_party_domains_from_frontend` a `frontend/components` y `frontend/app`, no incluir `third_party_missing_in_privacy` en `completed_ids` cuando falle la descarga de `/privacy` (ni cuando status != 200), y propagar o registrar errores SQL inesperados en `_check_retention`.

### `AGT-022` — [Severidad: P1] legal_content auto-cierra alertas normativas BOE/UE cada lunes y marca ítems vistos sin evaluar con LLM
- **Categoría:** Bug Lógico
- **Esfuerzo:** S
- **Ubicación:** [legal_content.py](file:///home/raul/proyecto_empleo/backend/agents/legal_content.py#L248-L332)
- **Diagnóstico verificado:** En `backend/agents/legal_content.py` (líneas 248-332), `_check_regulatory_watch` marca cada enlace evaluado en `regulatory_seen_links` para no repetirlo el lunes siguiente, pero devuelve `{"regulatory_change_detected"}` en `ran_check_ids`. En consecuencia, `sink.close_missing` cierra automáticamente como `"auto: no reproducido"` el lunes siguiente todas las novedades normativas BOE/EUR-Lex abiertas antes de su revisión humana. Además, el corte `len(candidates) >= 10` supera el tope `max_llm = 8`, marcando como vistos los candidatos 9-10 sin análisis LLM.
- **Solución recomendada:** Excluir `regulatory_change_detected` del autocierre automático en `close_missing` (requiriendo cierre explícito humano) y limitar `candidates` al presupuesto LLM restante (`max_llm - llm_budget[0]`) antes de agregar enlaces a `regulatory_seen_links`.

### `AGT-023` — [Severidad: P1] apply_medias_s3_server.sh duplica directivas en redis.conf y reinicia proceso PM2 inexistente
- **Categoría:** Agentes/SRE
- **Esfuerzo:** XS
- **Ubicación:** [apply_medias_s3_server.sh](file:///home/raul/proyecto_empleo/scripts/hardening/apply_medias_s3_server.sh#L27-L160)
- **Diagnóstico verificado:** En `scripts/hardening/apply_medias_s3_server.sh`: (1) las líneas 27-38 eliminan `requirepass` y `rename-command` de `/etc/redis/redis.conf` pero añaden repetidamente `bind 127.0.0.1 ::1` y `protected-mode yes` en cada ejecución, rompiendo la idempotencia; (2) la línea 159 intenta reiniciar `pm2 restart portalempleoit --update-env` (nombre incorrecto; en producción es `portal-trabajo` o `portal-web.service`), dejando al frontend sin recargar el nuevo `REDIS_URL`.
- **Solución recomendada:** Eliminar también las líneas previas `# portal_empleo hardening SEC-2026-008`, `bind 127.0.0.1 ::1` y `protected-mode yes` antes de anexar el bloque en `redis.conf`, y usar la misma lógica de reinicio de `deploy_server.yml` (`portal-web.service` o `pm2 restart portal-trabajo --update-env`).

### `AGT-024` — [Severidad: P1] deploy_server.yml ignora fallos de portal-agents, backup_mysql omite rclone.conf y run_scrapers ejecuta legacy
- **Categoría:** Agentes/SRE
- **Esfuerzo:** S
- **Ubicación:** [deploy_server.yml](file:///home/raul/proyecto_empleo/.github/workflows/deploy_server.yml#L156-L160)
- **Diagnóstico verificado:** Brechas operativas en despliegue/backups/scripts: (1) `.github/workflows/deploy_server.yml:157` ejecuta `systemctl restart portal-agents.service || true` sin verificar `is-active` ni activar `rollback` si el servicio de agentes falla al arrancar, y no sincroniza `portal-agents.service` ni `proyecto_empleo.conf`; (2) `scripts/backup_mysql.sh:130-131` llama a `rclone copy` sin `--config "${RCLONE_CONFIG:-/etc/proyecto_empleo/rclone.conf}"` que espera `watchdog.py:120`; (3) `scripts/run_scrapers.sh:14` ejecuta `run_all.py`, disparando migraciones y bots sociales fuera de `portal-agents.service`.
- **Solución recomendada:** Comprobar `systemctl is-active --quiet portal-agents.service` tras el restart en `deploy_server.yml` para disparar `rollback` si cae; pasar `--config "${RCLONE_CONFIG:-/etc/proyecto_empleo/rclone.conf}"` a `rclone` en `backup_mysql.sh`; y retirar/redirigir `run_scrapers.sh` y `send_weekly_email.sh` hacia `python3 -m agents.cli --run scout|messenger` con `agents_db.env`.

### `AGT-025` — [Severidad: P2] _poll_manual_requests aprueba y descarta solicitudes manuales si el agente ya está en ejecución
- **Categoría:** Bug Lógico
- **Esfuerzo:** XS
- **Ubicación:** [orchestrator.py](file:///home/raul/proyecto_empleo/backend/agents/orchestrator.py#L187-L215)
- **Diagnóstico verificado:** En `backend/agents/orchestrator.py` (líneas 187-215), `_poll_manual_requests` marca `agent_events.review_status = 'approved'` antes de verificar si `ag_key` está ya en `self.active_procs` o si existe en `AGENT_REGISTRY_MAP` de `cli.py`. Si el agente ya estaba corriendo, `_spawn_cmd` (línea 99) retorna sin lanzar nada y la solicitud manual desde `/admin/oficina` se pierde silenciosamente marcada como aprobada.
- **Solución recomendada:** Comprobar `str(ag_key) not in self.active_procs` (y validar contra la lista de agentes ejecutables en `cli.py`) antes de actualizar `review_status = 'approved'`; si está corriendo, mantener `review_status = 'pending'` para el siguiente `tick`.

### `AGT-026` — [Severidad: P2] Desfase horario (UTC vs Europe/Madrid) en el cálculo de budget_date en agent_daily_budgets
- **Categoría:** Bug Lógico
- **Esfuerzo:** XS
- **Ubicación:** [base.py](file:///home/raul/proyecto_empleo/backend/agents/base.py#L109-L128)
- **Diagnóstico verificado:** En `backend/agents/base.py` (línea 110), el presupuesto diario usa `date.today().isoformat()` en zona horaria local del sistema (habitualmente UTC en servidores), al igual que `llm_router.py:198,240` y `maintainer.py:281`, mientras `orchestrator.py`, `seo_writer.py`, `messenger.py` y `maint_inspector.py:676` (`CURDATE()`) operan en `Europe/Madrid`. Esto provoca reinicios de cuota desfasados 1-2 horas respecto a la planificación en Madrid y discrepancias con `check_llm_budgets` de `maint_inspector`.
- **Solución recomendada:** Estandarizar la fecha de `budget_date` usando `datetime.now(ZoneInfo('Europe/Madrid')).date().isoformat()` en `base.py`, `llm_router.py` y `maintainer.py`, y alinear `maint_inspector.py:676` pasando la fecha de Madrid como parámetro en lugar de `CURDATE()`.

### `AGT-027` — [Severidad: P2] cleanup_resolved_telegram_messages borra telegram_message_id incluso cuando deleteMessage falla
- **Categoría:** Bug Lógico
- **Esfuerzo:** XS
- **Ubicación:** [db.py](file:///home/raul/proyecto_empleo/backend/agents/db.py#L147-L211)
- **Diagnóstico verificado:** En `backend/agents/db.py` (líneas 195-208), `cleanup_resolved_telegram_messages` limpia incondicionalmente `telegram_message_id = NULL` en `agent_events` aunque `delete_telegram_admin_message` devuelva `False` (p. ej. por HTTP 429, fallo de red transitorio o límite de 48h de Telegram Bot API) y no aplica ningún control de rate limit al iterar múltiples mensajes resueltos.
- **Solución recomendada:** Actualizar `telegram_message_id = NULL` únicamente cuando `delete_telegram_admin_message` retorne `True` (o distinguir errores permanentes de 429/red), e incorporar un retardo breve / manejo de `retry_after` en borrados por lote.

### `AGT-028` — [Severidad: P2] FreeLLMRouter traga silenciosamente errores de API/Pydantic y llama a google-genai sin timeout HTTP
- **Categoría:** Agentes/SRE
- **Esfuerzo:** S
- **Ubicación:** [llm_router.py](file:///home/raul/proyecto_empleo/backend/agents/llm_router.py#L356-L467)
- **Diagnóstico verificado:** En `backend/agents/llm_router.py` (líneas 265, 402-413, 433, 457-467), `generate_structured` y `decide` capturan toda excepción (`except Exception as exc:`) silenciosamente sin registrar qué proveedor/modelo falló ni el código HTTP o error de validación Pydantic, y construyen `genai.Client(...)` sin timeout HTTP explícito (pudiendo bloquear el subproceso hasta su timeout duro ante cuelgues del endpoint).
- **Solución recomendada:** Configurar `http_options={'timeout': 45000}` (45s) en `genai.Client`, capturar y loguear (pasando siempre por `redact_secrets`) los fallos por proveedor/modelo en `generate_structured` y `decide` (incluyendo un resumen de errores en `LLMCallMeta` o stderr acotado).

### `AGT-029` — [Severidad: P2] blog_pruner hardcodea route_prefix 'noticias' en podas 410 y reporta items_succeeded fijo
- **Categoría:** Bug Lógico
- **Esfuerzo:** XS
- **Ubicación:** [blog_pruner.py](file:///home/raul/proyecto_empleo/backend/agents/blog_pruner.py#L177-L263)
- **Diagnóstico verificado:** En `backend/agents/blog_pruner.py` (líneas 128-130 y 177-191), si `eff_type == 'news'` proviene de `post_type == 'news'` pero el slug no empieza por `tendencias-`, la poda `410` hardcodea `route_prefix = 'noticias'` (línea 183) en vez de derivarlo del prefijo real de ruta como hace la línea 212 (`'noticias' if slug.startswith('tendencias-') else 'blog'`). Además, `items_succeeded` (línea 262) es algebraicamente siempre `len(posts)` incluso si falló la consulta a GSC.
- **Solución recomendada:** Calcular `route_prefix = 'noticias' if s_slug.startswith('tendencias-') else 'blog'` al registrar tombstones `410` y revalidar la ruta correcta, y contabilizar `items_failed = 1` cuando falle `fetch_gsc_editorial_metrics`.

### `AGT-030` — [Severidad: P2] seo_writer solo genera trends_report si el día 1 del mes cae en jueves a las 11:00
- **Categoría:** Bug Lógico
- **Esfuerzo:** XS
- **Ubicación:** [seo_writer.py](file:///home/raul/proyecto_empleo/backend/agents/seo_writer.py#L119-L126)
- **Diagnóstico verificado:** En `backend/agents/seo_writer.py` (líneas 119-125), `_choose_content_kind` solo selecciona `trends_report` cuando `now_madrid.day == 1 and now_madrid.hour == 11`. Según `SCHEDULE_RULES` (`backend/agents/orchestrator.py:58-59`), `seo_writer` únicamente corre a las 11:00 los jueves (lunes/miércoles/viernes corre a las 10:30), por lo que en todos los meses cuyo día 1 no sea jueves nunca se genera el informe mensual de tendencias.
- **Solución recomendada:** Comprobar si ya existe un `trends_report` en `agent_content_drafts` o `blog_posts` durante el mes en curso (`DATE_FORMAT(created_at, '%Y-%m') = ...`) y generarlo en la primera ejecución disponible del mes independientemente del día de la semana o la hora.

### `AGT-031` — [Severidad: P2] _open_github_autofix_pr falla en silencio, colisiona por nombre de rama diaria y omite Stratos/Tecnoempleo
- **Categoría:** Bug Lógico
- **Esfuerzo:** S
- **Ubicación:** [maintainer.py](file:///home/raul/proyecto_empleo/backend/agents/maintainer.py#L675-L782)
- **Diagnóstico verificado:** En `backend/agents/maintainer.py`, `_open_github_autofix_pr` (líneas 675-767) retorna `None` en silencio ante fallos de `git clone`, `git commit`, `git push` o respuesta no-201 de GitHub API sin registrar diagnóstico. Además, las ramas de `execute_mode_a_postmortem` (`autofix/{YYYY-MM-DD}-{comp}`, línea 781) y de `sec_codeguard.py:393` (`autofix/sec-deps-{pkg}-{YYYYMMDD}`) tienen granularidad diaria y colisionan al reintentar el mismo día. Finalmente, `SCRAPER_SOURCE_MAP` (`lines 40-48`) omite `Stratos` y `Tecnoempleo`.
- **Solución recomendada:** Incluir marca horaria `%Y%m%d-%H%M` en los nombres de rama `autofix/*`, registrar en `agent_events` (sin secretos) el motivo cuando falle `_open_github_autofix_pr`, e incorporar `Stratos` y `Tecnoempleo` al monitoreo de `SCRAPER_SOURCE_MAP` / `detect_failing_scrapers`.

### `AGT-032` — [Severidad: P2] maint_inspector nunca auto-resuelve maint_check_error y da falsos agent_stale en enricher
- **Categoría:** Bug Lógico
- **Esfuerzo:** S
- **Ubicación:** [maint_inspector.py](file:///home/raul/proyecto_empleo/backend/agents/maint_inspector.py#L30-L42)
- **Diagnóstico verificado:** En `backend/agents/maint_inspector.py`: (1) `MANAGED_EVENT_TYPES` (líneas 30-42) no incluye `maint_check_error`, por lo que si un bloque de comprobación falla transitoriamente y registra `maint_check_error` con `requires_human_review=True` (líneas 925-935), jamás se auto-resuelve cuando la comprobación vuelve a pasar (línea 967); (2) `compute_schedule_expectations` (línea 114) fija un umbral de 24h para `enricher`, aunque este solo se dispara cuando `scout` inserta nuevas vacantes (`new_jobs > 0`), generando falsos `agent_stale` en días sin ofertas nuevas.
- **Solución recomendada:** Añadir `maint_check_error` al diccionario de auto-resolución por `component = f"check:{chk_name}"` cuando `chk_name in succeeded_checks`, y condicionar el check `agent_stale` de `enricher` a que exista al menos una oferta sin enriquecer (`enrichment_version < 1`) o un `scout` reciente con `new_jobs > 0`.

### `AGT-033` — [Severidad: P2] Fallos de ejecución (exit != 0) en metrics_rollup pasan completamente silenciosos en orchestrator
- **Categoría:** Agentes/SRE
- **Esfuerzo:** S
- **Ubicación:** [orchestrator.py](file:///home/raul/proyecto_empleo/backend/agents/orchestrator.py#L122-L177)
- **Diagnóstico verificado:** En `backend/agents/orchestrator.py` (líneas 124-125, 176-177 y 234-238), `metrics_rollup` se lanza como módulo aislado fuera de `BaseAgentRunner` y `agent_registry`. Si `metrics_rollup.py` falla por una excepción Python (código de salida `1` > 0), `_reap_finished` solo invoca `_finalize_aborted_run` cuando `ret < 0`, e incluso allí `metrics_rollup` hace `return` temprano, dejando cualquier fallo del rollup diario de analítica completamente silencioso.
- **Solución recomendada:** Registrar en `orchestrator._reap_finished` un evento `error` en `agent_events` (`agent_key='watchdog_maintainer'` o registrando `metrics_rollup` como agente en `BaseAgentRunner` / `agent_registry`) siempre que el subproceso `metrics_rollup` termine con `ret != 0`.

### `AGT-034` — [Severidad: P2] Hallazgos check_error:* de SecLegalAgent nunca se auto-resuelven tras recuperarse el check
- **Categoría:** Bug Lógico
- **Esfuerzo:** XS
- **Ubicación:** [base_seclegal.py](file:///home/raul/proyecto_empleo/backend/agents/seclegal/base_seclegal.py#L61-L86)
- **Diagnóstico verificado:** En `backend/agents/seclegal/base_seclegal.py` (líneas 68-86), cuando un grupo de checks lanza excepción, `SecLegalAgent.execute` reporta un `Finding(check_id=f"check_error:{group_id}")` y añade `err_check_id` a `ran_check_ids`. En la siguiente ejecución exitosa del grupo, `ran_check_ids` solo contiene los `check_id` funcionales y nunca `check_error:{group_id}`, de modo que `sink.close_missing` jamás auto-resuelve los hallazgos `check_error:*` ya superados.
- **Solución recomendada:** Al completarse con éxito cualquier `group_id` sin excepción, añadir automáticamente `f"check_error:{group_id}"[:80]` a `ran_check_ids` para que `close_missing` cierre el error previo de ese bloque.

### `AGT-035` — [Severidad: P2] sec_threatwatch omite safe.directory en git y trunca el historial 48h a 200 KB ocultando commits
- **Categoría:** Seguridad/RGPD
- **Esfuerzo:** S
- **Ubicación:** [sec_threatwatch.py](file:///home/raul/proyecto_empleo/backend/agents/sec_threatwatch.py#L214-L280)
- **Diagnóstico verificado:** En `backend/agents/sec_threatwatch.py` (líneas 214-225 y 264-280), los comandos `git -C` (`ls-files` y `log -p --since=48.hours`) no pasan `-c safe.directory={REPO_DIR}` (a diferencia de `maint_inspector.py:751`); si Git rechaza por propietario distinto (`dubious ownership`), el escaneo de commits de 48h falla en silencio. Además, `diff_res.stdout[:204_800]` trunca el diff a 200 KB, dejando sin analizar commits previos dentro de la ventana de 48h cuando existe un commit grande (p. ej. `package-lock.json`).
- **Solución recomendada:** Añadir `-c safe.directory={REPO_DIR}` a las llamadas `git` de `sec_threatwatch.py`, emitir hallazgo/error si `git log` retorna código != 0, y excluir lockfiles/generados (`:(exclude)frontend/package-lock.json`) o escanear por commit individual en lugar de truncar todo el diff a 200 KB.

### `AGT-036` — [Severidad: P2] CI omite suites de seguridad/afiliados, mantiene 9 tests legados rotos y backend/venv carece de pytest/bandit
- **Categoría:** Agentes/SRE
- **Esfuerzo:** M
- **Ubicación:** [ci.yml](file:///home/raul/proyecto_empleo/.github/workflows/ci.yml#L42-L87)
- **Diagnóstico verificado:** En `.github/workflows/ci.yml` (líneas 42-44 y 74-87), CI solo ejecuta 11 de los 23 ficheros en `backend/tests/` (omitiendo `test_security_high.py`, `test_security_medium_batch4.py` y `test_core.py`) y omite `frontend/tests/affiliates.test.ts` (ausente en `frontend/package.json`). Además, los tests legados excluidos presentan fallos activos (`test_core.py` busca `frontend/public/llms.txt` inexistente; `test_scrapers.py` parchea `requests.get` en lugar de `safe_http_get`/`ScraperHttpClient`; `test_mailer.py`/`test_deactivate_expired_jobs.py`/`test_index_jobs.py` fallan por cambios de formato/masking; `test_db.py` consulta tabla obsoleta `alerts` en `table_schema='public'`), y `backend/venv` no tiene `pytest` ni `bandit` instalados.
- **Solución recomendada:** Añadir `test:affiliates` en `frontend/package.json` y ejecutarlo en `ci.yml`; incorporar `test_security_high.py`, `test_security_medium_batch4.py` y `test_translation_and_salary.py` a `ci.yml`; reparar o retirar los 9 tests legados rotos en `backend/tests/`; e instalar `pytest` y `bandit` en `backend/venv` documentando el entorno en el repo.
