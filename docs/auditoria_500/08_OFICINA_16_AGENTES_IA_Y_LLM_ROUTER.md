# Auditoría 08 — Oficina de 16 Agentes IA y LLM Router (`M08-001`..`M08-050`)

- **Alcance:** `backend/agents/` completo (`orchestrator.py`, `base.py`, `cli.py`, `db.py`, `llm_router.py`, `scout.py`, `enricher.py`, `freshness.py`, `seo_writer.py`, `quality_gate.py`, `blog_pruner.py`, `messenger.py`, `maintainer.py`, `maint_inspector.py`, `error_sentinel.py`, `server_doctor.py`, `watchdog.py`, `metrics_rollup.py`, `gsc_client.py`, `sec_*.py`, `legal_*.py`, `seclegal/`), `frontend/app/admin/oficina/`, `frontend/app/api/admin/oficina/`, `frontend/app/bot/`, `frontend/app/bot-info/`, `backend/logic/telegram_admin.py` y `backend/scripts/setup_telegram_topics.py`.
- **Modo:** `AUDIT ONLY` (solo lectura de código fuente).
- **Línea base verificada:** Excluye los hallazgos ya cerrados en `TASKS_PROGRESO.md` (`AGT-001..036`, `ADM-028`, `ADM-029`). Todas las propuestas respetan la topología nativa en `ecosierraserver` (`i3-7100` 2C/4T, 16 GB RAM, NVMe, MySQL 8 + Redis 7 + `portal-agents.service`), el router gratuito `FreeLLMRouter` (`google-genai >= 3.5.0`, Groq, Cloudflare Workers AI, NVIDIA NIM, OpenRouter `:free`, Cerebras, Mistral, SambaNova a coste `0,00 €`), rutas en `PORTAL_RUNTIME_DIR` y cero envío de PII a LLMs externos o Telegram.

---

## Resumen Ejecutivo del Módulo

Tras auditar íntegramente los 36 archivos del bloque (~10.500 líneas leídas), la Oficina Autónoma 24/7 presenta una base arquitectónica muy sólida: subprocesos aislados con `nice -n 10`, locks atómicos con TTL, defensa `<untrusted_input>` + `sanitize_pii_for_llm`, sandbox `bwrap` en Modo B, auto-resolución de eventos y panel pixel-art accesible. No obstante, existen **cinco grandes áreas de mejora de alto retorno**:

1. **Eficiencia y resiliencia del `FreeLLMRouter` (`llm_router.py`):** Los subprocesos CLI efímeros pierden el estado de rate-limit (`_rate_limited_providers` en RAM), recrean conexiones TLS en cada llamada, no cachean respuestas idempotentes en Redis, no utilizan `json_schema` estricto donde el proveedor lo soporta ni reembolsan `used_requests` ante fallos `429`/red.
2. **Coordinación sin contención en `ecosierraserver` 2C/4T (`orchestrator.py`, `base.py`, `scout.py`, `enricher.py`):** Faltan límites globales de concurrencia para agentes pesados en la franja nocturna (03:00–06:00), persistencia en BD de `last_slot_dispatched`, control centralizado para los `Popen` huérfanos disparados entre agentes y heartbeat de tokens/locks. `messenger` lanza 1.440 subprocesos Python/día para hacer polling cada 60s.
3. **Pipeline Editorial, Frescura y Juez IA (`enricher.py`, `freshness.py`, `seo_writer.py`, `quality_gate.py`, `blog_pruner.py`):** `enricher` deja sin traducir títulos técnicos en inglés que no contienen 7 keywords fijas y sella lotes incompletos; `freshness` sufre *head-of-line blocking* por dominio y no detecta *soft 404*; `seo_writer` redacta sin validar antes canibalización ni búsquedas sin oferta; y `blog_pruner` carece de cooldown post-refresco (`refresh_rewrite` en bucle semanal).
4. **Mantenimiento Modo A/B y Observabilidad SRE (`maintainer.py`, `maint_inspector.py`, `error_sentinel.py`, `watchdog.py`, `metrics_rollup.py`, `seclegal/`):** Modo B excluye `Stratos`/`Tecnoempleo`, `error_sentinel` rompe la huella de tracebacks multilínea y solapa 5 min en `journalctl`, `metrics_rollup` borra sin `LIMIT`, y varios checks de `seclegal` reescanean todo el árbol/BOE sin caché de commit o fecha.
5. **UX `/admin/oficina`, Telegram accionable y coherencia `/bot` (`OficinaClient.tsx`, `OficinaPixelScene.tsx`, `messenger.py`, `bot/page.tsx`):** `OficinaPixelScene` repinta el canvas a 60 FPS sin necesidad (basta 4 FPS), falta `--force` e inspección de `error_trace`/`metrics` en el drawer, Telegram admite comandos más ricos con botones en circuit breaker/Modo A, y `/bot` vs `/bot-info` exhiben User-Agents y políticas divergentes.

### Tabla Resumen del Módulo (50 Mejoras)

| Dimensión | Conteo | Distribución |
|---|---:|---|
| **Total de mejoras** | **50** | `M08-001` .. `M08-050` |
| **Por Prioridad** | **50** | `P0`: 6 · `P1`: 31 · `P2`: 10 · `P3`: 3 |
| **Por Esfuerzo** | **50** | `XS (<1h)`: 5 · `S (1-3h)`: 35 · `M (0.5-1d)`: 10 · `L`: 0 · `XL`: 0 |
| **Foco principal** | **50** | `FreeLLMRouter` (9) · Orquestador/Base (8) · Pipeline Ofertas/SEO (12) · Modo A/B y SRE (10) · SecLegal (5) · `/admin/oficina` + Telegram + `/bot` (6) |

---

### [M08-001] Caché de respuestas LLM en Redis por hash determinista para `generate_structured` y `decide`
- **Prioridad:** `P1` | **Impacto:** `Rendimiento` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Optimización`
- **Archivos exactos:** [llm_router.py](file:///home/raul/proyecto_empleo/backend/agents/llm_router.py#L531-L642), [base.py](file:///home/raul/proyecto_empleo/backend/agents/base.py#L15-L17)
- **Situación actual (Evidencia verificada):** En `FreeLLMRouter.generate_structured` (`llm_router.py:L531-L590`) y `FreeLLMRouter.decide` (`llm_router.py:L592-L642`), cada invocación realiza una llamada HTTP directa al proveedor externo sin consultar ninguna caché previa. Cuando `quality_gate` re-evalúa un borrador que no cambió o una oferta tras un reinicio, o cuando `legal_content` / `legal_sources` / `enricher` analizan textos recurrentes o reintentos, se consumen peticiones y tokens de cuota diaria gratuita innecesariamente.
- **Propuesta de implementación:**
  1. Añadir soporte opcional de caché en Redis (`REDIS_URL`) dentro de `FreeLLMRouter` usando una clave SHA-256 sobre `(method, profile, schema_name, system_instruction, safe_prompt, questions_json)` con prefijo `llm_cache:v1:` y TTL configurable por perfil (`86400s` para `FAST_STRUCTURED` / `CALIBRATED_JUDGE`, `21600s` para `EDITORIAL_AND_FORENSICS`), desactivable con parámetro `use_cache: bool = True` (y `False` cuando `use_search_grounding=True`).
  2. Devolver `LLMCallMeta(provider="redis_cache", model=cached_model, tokens_in=0, tokens_out=0)` para no consumir `agent_daily_budgets` en aciertos.
  3. Snippet ilustrativo:
     ```python
     cache_key = "llm_cache:v1:" + hashlib.sha256(
         json.dumps({"p": profile, "sys": system_instruction, "in": safe_prompt, "sch": schema_model.__name__}, sort_keys=True).encode()
     ).hexdigest()
     ```
  4. Verificar con test unitario simulando Redis en `backend/tests/` comprobando que la 2ª llamada idéntica retorna el modelo Pydantic validado con `tokens_in == 0` y sin invocar `httpx.post`.
- **KPI / Resultado esperado:** Reducción del 20–35 % en consumo de peticiones diarias LLM gratuitas y latencia `< 5 ms` en re-evaluaciones idénticas.

### [M08-002] Connection pooling HTTP (`httpx.Client`) y reutilización de `genai.Client` en `FreeLLMRouter`
- **Prioridad:** `P1` | **Impacto:** `Rendimiento` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [llm_router.py](file:///home/raul/proyecto_empleo/backend/agents/llm_router.py#L254-L262), [llm_router.py](file:///home/raul/proyecto_empleo/backend/agents/llm_router.py#L434-L530), [llm_router.py](file:///home/raul/proyecto_empleo/backend/agents/llm_router.py#L607-L615)
- **Situación actual (Evidencia verificada):** En `_call_openai_compat` (`llm_router.py:L520`) se ejecuta `httpx.post(...)` de forma estática en cada llamada, abriendo y cerrando socket + handshake TLS nuevo cada vez. Igualmente, `_call_gemini_interactions` (`L445`) y `decide` (`L610`) instancian `genai.Client(api_key=..., http_options=...)` dentro de cada llamada individual. En agentes con bucles (`enricher` hasta 10 lotes, `quality_gate` hasta 15 llamadas, `legal_content` hasta 8 llamadas), esto añade cientos de milisegundos por iteración y descriptores efímeros.
- **Propuesta de implementación:**
  1. Instanciar en `FreeLLMRouter.__init__` un `self._http_client = httpx.Client(timeout=httpx.Timeout(connect=5.0, read=60.0, write=10.0, pool=5.0), limits=httpx.Limits(max_connections=8, max_keepalive_connections=4))` y cachear `self._genai_clients: dict[str, Any]` por `api_version` (`default` y `v1beta`).
  2. Añadir un método `close()` y `__enter__`/`__exit__` (con limpieza segura en `del` o al finalizar `execute`) para cerrar sockets ordenadamente.
  3. Verificar midiendo tiempo acumulado de 5 llamadas consecutivas en test mockeado/real y comprobando reutilización de `self._http_client.post`.
- **KPI / Resultado esperado:** Ahorro de 150–350 ms por llamada LLM encadenada y menor presión de sockets TLS en `ecosierraserver`.

### [M08-003] Cooldown compartido en Redis por proveedor ante HTTP `429` o timeout entre subprocesos CLI
- **Prioridad:** `P0` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [llm_router.py](file:///home/raul/proyecto_empleo/backend/agents/llm_router.py#L257-L262), [llm_router.py](file:///home/raul/proyecto_empleo/backend/agents/llm_router.py#L288-L304), [llm_router.py](file:///home/raul/proyecto_empleo/backend/agents/llm_router.py#L520-L523), [llm_router.py](file:///home/raul/proyecto_empleo/backend/agents/llm_router.py#L584-L588)
- **Situación actual (Evidencia verificada):** En `FreeLLMRouter.__init__` (`llm_router.py:L260`), `self._rate_limited_providers: set[str] = set()` existe solo en la RAM del subproceso actual. Dado que `AgentOrchestrator` lanza cada agente como un subproceso CLI independiente (`orchestrator.py:L157-L162`), cuando `enricher` recibe un HTTP `429` de `groq`, el siguiente subproceso (`quality_gate` o `seo_writer` minutos después) no lo sabe, vuelve a reservar cuota en `agent_daily_budgets` (`L555`) y vuelve a recibir `429` antes de pasar al fallback. Además, `Retry-After` de la respuesta `429` (`L521-L522`) se ignora por completo.
- **Propuesta de implementación:**
  1. Leer la cabecera `Retry-After` en `_call_openai_compat` (con fallback `90s` para RPM/TPM o `900s` si `RESOURCE_EXHAUSTED` indica cuota por ventana) y persistir en Redis `llm_cooldown:<provider>` con `SETEX` (y fallback en archivo JSON en `get_runtime_dir("llm")/cooldowns.json` si Redis no está disponible).
  2. Consultar el cooldown en `_is_provider_billing_disabled()` (renombrado o complementado con `_is_provider_unavailable`) antes de llamar a `_reserve_budget(provider)`.
  3. Snippet ilustrativo:
     ```python
     if resp.status_code == 429:
         retry_s = min(1800, max(60, int(float(resp.headers.get("Retry-After", "120") or 120))))
         self._set_provider_cooldown(provider, retry_s, reason="http_429")
     ```
  4. Verificar mediante test unitario con dos instancias separadas de `FreeLLMRouter`: tras un `429` en la instancia A, la instancia B debe omitir ese proveedor sin consumir `used_requests` en `agent_daily_budgets`.
- **KPI / Resultado esperado:** Cero reintentos redundantes contra proveedores limitados entre subprocesos y reducción de hasta el 40 % en latencia de failover.

### [M08-004] Circuit breaker y reordenamiento dinámico por latencia/tasa de fallo (EWMA en Redis)
- **Prioridad:** `P1` | **Impacto:** `Rendimiento` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Optimización`
- **Archivos exactos:** [llm_router.py](file:///home/raul/proyecto_empleo/backend/agents/llm_router.py#L35-L77), [llm_router.py](file:///home/raul/proyecto_empleo/backend/agents/llm_router.py#L230-L251), [llm_router.py](file:///home/raul/proyecto_empleo/backend/agents/llm_router.py#L550-L589)
- **Situación actual (Evidencia verificada):** `resolve_chain(profile)` (`llm_router.py:L230-L251`) devuelve siempre un orden estático definido en `DEFAULT_CHAINS` (`L35-L77`). Si un proveedor gratuito (p.ej. `nvidia` o `openrouter`) entra en degradación lenta (timeouts de 60s en `httpx.post`), cada agente que caiga ahí agotará `60s * N_lotes` hasta disparar el timeout duro de `AgentOrchestrator` (`420s–600s`), sin que las siguientes ejecuciones eviten temporalmente al proveedor lento.
- **Propuesta de implementación:**
  1. Registrar en Redis (`llm_health:<provider>`, hash o JSON con TTL 1h) la latencia EWMA (`ewma_ms`) y un contador de fallos consecutivos (`err_streak`).
  2. Si `err_streak >= 3`, activar cooldown de 15 min; si `ewma_ms > 18000` (18s), relegar temporalmente el proveedor al final de `resolve_chain(profile)` manteniendo los modelos rápidos (`groq`, `cerebras`, `cloudflare`) al principio.
  3. Exponer el estado de salud (`ewma_ms`, `cooldown_until`) para mostrarlo en `/api/admin/oficina` y `server_doctor.py`.
  4. Verificar con test de ordenación donde el proveedor A tiene `ewma_ms=25000` y el B `ewma_ms=900`, comprobando que `B` se intenta primero sin alterar `DEFAULT_CHAINS`.
- **KPI / Resultado esperado:** Reducción de timeouts en `enricher` y `seo_writer` y descenso de latencia p95 en llamadas LLM por debajo de `4s`.

### [M08-005] Structured Outputs nativos (`json_schema`) en proveedores OpenAI-compat soportados
- **Prioridad:** `P1` | **Impacto:** `Optimización` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [llm_router.py](file:///home/raul/proyecto_empleo/backend/agents/llm_router.py#L92-L133), [llm_router.py](file:///home/raul/proyecto_empleo/backend/agents/llm_router.py#L511-L518), [llm_router.py](file:///home/raul/proyecto_empleo/backend/agents/llm_router.py#L541-L573)
- **Situación actual (Evidencia verificada):** En `generate_structured` (`llm_router.py:L541-L545`), incluso para proveedores compatibles con Structured Outputs (`json_schema`), se inyecta el JSON Schema completo serializado como texto dentro del prompt del usuario (`schema_hint`) y en `_call_openai_compat` (`L517-L518`) solo se envía `{"type": "json_object"}`. Esto consume ~250–450 tokens de entrada extra por petición y no impide que el modelo devuelva tipos incorrectos o campos inventados.
- **Propuesta de implementación:**
  1. Añadir en `OPENAI_COMPAT_PROVIDERS` la bandera `"supports_json_schema": True` para proveedores/modelos compatibles (p.ej. `groq` con `openai/gpt-oss-*` y `qwen/qwen3.8-27b`, `cerebras`, `mistral`), enviando `response_format={"type": "json_schema", "json_schema": {"name": schema_model.__name__, "strict": True, "schema": normalized_schema}}`.
  2. Mantener fallback automático a `json_object` + `schema_hint` si el endpoint responde HTTP 400 por esquema no soportado (registrando la incompatibilidad en caché en memoria/Redis para no repetir el 400).
  3. Verificar en tests unitarios que los payloads enviados a proveedores con `supports_json_schema=True` omiten `schema_hint` redundante y validan con Pydantic sin errores.
- **KPI / Resultado esperado:** Ahorro del 15–25 % en tokens de entrada diarios y reducción de errores `ValidationError` / `JSONDecodeError`.

### [M08-006] Reparación determinista pre-Pydantic ante JSON casi válido antes de saltar de proveedor
- **Prioridad:** `P2` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [llm_router.py](file:///home/raul/proyecto_empleo/backend/agents/llm_router.py#L189-L210), [llm_router.py](file:///home/raul/proyecto_empleo/backend/agents/llm_router.py#L574-L588)
- **Situación actual (Evidencia verificada):** Cuando el LLM devuelve JSON válido pero con un desajuste leve (p.ej. `excerpt` de 365 chars frente a `max_length=350`, `salary_min_eur=0` en lugar de `None`, o string `"null"` / comas finales en JSON), `extract_json_payload` o `schema_model.model_validate(parsed_json)` (`llm_router.py:L575-L576`) lanza una excepción, marca el intento como fallido y consume otra petición contra el siguiente proveedor de la cadena.
- **Propuesta de implementación:**
  1. Añadir en `extract_json_payload` limpieza segura de *trailing commas* (`re.sub(r",\s*([}\]])", r"\1", txt)`) antes de `json.loads`.
  2. Introducir un normalizador opcional pre-validación (`_coerce_payload_for_schema(parsed_json, schema_model)`) que convierta `"null"`/`""` en `None` para campos `Optional` y registre un warning si recorta campos de texto ligeramente excedidos (sin alterar reglas de negocio como `min_length` en `ArticleDraftPayload`).
  3. Verificar con payload sintético con *trailing comma* y `salary_min_eur: ""` comprobando que `generate_structured` valida en 1 sola llamada LLM.
- **KPI / Resultado esperado:** Recuperación del ~50–60 % de fallos de parseo menor sin consumir llamadas adicionales a proveedores de respaldo.

### [M08-007] Cuota diaria reservada por agente crítico en `FreeLLMRouter._reserve_budget`
- **Prioridad:** `P1` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Hardening`
- **Archivos exactos:** [llm_router.py](file:///home/raul/proyecto_empleo/backend/agents/llm_router.py#L305-L377), [base.py](file:///home/raul/proyecto_empleo/backend/agents/base.py#L113-L156)
- **Situación actual (Evidencia verificada):** Todos los agentes reservan de un cubo único `llm:<provider>` en `agent_daily_budgets` (`llm_router.py:L310`). Si `enricher` (hasta 24 corridas/día * 10 lotes = 240 peticiones) o `legal_content` (`L283`, hasta 8+8 llamadas) agotan las peticiones de `groq` o `gemini_decision`, `quality_gate` (evaluación de artículos y cuarentena) y `watchdog_maintainer` (Modo A/B) se quedan sin proveedor primario durante el resto del día.
- **Propuesta de implementación:**
  1. Definir una reserva de seguridad por proveedor (`RESERVED_SLOTS_FOR_CRITICAL`, p.ej. 15 % o mínimo 10 peticiones para `agent_key in ("quality_gate", "watchdog_maintainer", "seo_writer")`), aplicando `effective_limit = max_req - reserve` en el `UPDATE` atómico de `_reserve_budget` cuando `self.agent_key` no sea crítico.
  2. Registrar también opcionalmente contadores informativos por agente o `llm_agent:<agent_key>` sin duplicar topes duros.
  3. Verificar con test de integración que cuando `groq` está al 88 % de uso, `enricher` pasa al siguiente proveedor (`cloudflare`/`nvidia`) mientras `quality_gate` aún puede usar las últimas peticiones reservadas de `groq`.
- **KPI / Resultado esperado:** Disponibilidad garantizada del 100 % de cuota primaria para `quality_gate` y `watchdog_maintainer` ante picos de ingesta de `enricher`.

### [M08-008] Reembolso atómico de `used_requests` ante errores transitorios y saneo de proveedores sin credenciales
- **Prioridad:** `P1` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [llm_router.py](file:///home/raul/proyecto_empleo/backend/agents/llm_router.py#L321-L339), [llm_router.py](file:///home/raul/proyecto_empleo/backend/agents/llm_router.py#L399-L414), [llm_router.py](file:///home/raul/proyecto_empleo/backend/agents/llm_router.py#L555-L588)
- **Situación actual (Evidencia verificada):** `_reserve_budget` incrementa `used_requests = used_requests + 1` **antes** de realizar la llamada HTTP (`llm_router.py:L324`). En el manejo de excepciones (`L579-L588`), únicamente `_mark_provider_exhausted_today` (disparado solo en HTTP 402) decrementa `used_requests` (`L407-L408`). Si un proveedor falla por timeout de red, HTTP 500/502/503 o JSON inválido, `used_requests` queda inflado en `agent_daily_budgets`, disparando falsas alertas `llm_budget_near_limit` en `maint_inspector` (`maint_inspector.py:L789-L826`). Además, `cloudflare` en `DEFAULT_CHAINS` funciona correctamente con `required_env_vars` (`L101`), pero cuando un proveedor tiene una clave inválida (`401`/`403`) tampoco se marca en cooldown y reintenta en cada iteración del bucle de lotes.
- **Propuesta de implementación:**
  1. Extraer helper `_refund_request_budget(provider)` y llamarlo en `except Exception` cuando la respuesta no alcanzó HTTP 200 (timeout, conexión, 5xx, 401/403).
  2. Ante `401`/`403`, registrar cooldown largo (12h) en Redis/archivo y emitir un único evento `llm_auth_error` (`requires_human_review=True`) vía `record_agent_event`.
  3. Verificar simulando HTTP `503` y `401` en `httpx` y comprobando que `used_requests` permanece en `0` tras el fallo y que `401` silencia el proveedor roto por 12h.
- **KPI / Resultado esperado:** Telemetría exacta en `/admin/oficina` ("Cuotas IA Hoy") y eliminación de falsos positivos `llm_budget_near_limit`.

### [M08-009] Fallback transparente dentro de `FreeLLMRouter.decide()` y trazabilidad unificada de `errors`
- **Prioridad:** `P2` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Refactor`
- **Archivos exactos:** [llm_router.py](file:///home/raul/proyecto_empleo/backend/agents/llm_router.py#L224-L228), [llm_router.py](file:///home/raul/proyecto_empleo/backend/agents/llm_router.py#L592-L642), [quality_gate.py](file:///home/raul/proyecto_empleo/backend/agents/quality_gate.py#L160-L241)
- **Situación actual (Evidencia verificada):** En `FreeLLMRouter.decide()` (`llm_router.py:L599-L601`), el bucle sobre `resolve_chain(PROFILE_CALIBRATED_JUDGE)` descarta todo proveedor distinto de `gemini_decision` y, si falla, devuelve `None` sin adjuntar `LLMCallMeta.errors`. Esto obliga a `quality_gate.py` (`L195-L207` y `L233-L240`) a duplicar manualmente una segunda llamada a `generate_structured(PROFILE_CALIBRATED_JUDGE, ...)` con prompts y esquemas distintos.
- **Propuesta de implementación:**
  1. Permitir que `decide()` devuelva `(Optional[DecisionOutcome], list[str])` o almacene las trazas de error en `self.last_errors`, y añadir soporte interno opcional de fallback a `generate_structured` con un `BaseModel` dinámico generado a partir del diccionario `questions` (`score`/`noul`/`choice`), manteniendo compatibilidad con callers existentes.
  2. Simplificar `_evaluate_article_score` y `_evaluate_free_job` en `quality_gate.py` para consumir directamente la salida unificada y registrar `meta.errors` en `agent_runs.metrics_json`.
  3. Verificar con test unitario cuando `gemini_decision` devuelve 429, confirmando que `decide()` resuelve vía `groq` devolviendo el mismo formato `DecisionOutcome.answers`.
- **KPI / Resultado esperado:** Eliminación de código duplicado en `quality_gate.py` y trazabilidad completa de fallos de `gemini-decision-1`.

### [M08-010] Semáforo de concurrencia para agentes pesados y guardia de carga CPU en `ecosierraserver` (2C/4T)
- **Prioridad:** `P0` | **Impacto:** `Rendimiento` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Hardening`
- **Archivos exactos:** [orchestrator.py](file:///home/raul/proyecto_empleo/backend/agents/orchestrator.py#L73-L92), [orchestrator.py](file:///home/raul/proyecto_empleo/backend/agents/orchestrator.py#L121-L135), [orchestrator.py](file:///home/raul/proyecto_empleo/backend/agents/orchestrator.py#L315-L335)
- **Situación actual (Evidencia verificada):** `AgentOrchestrator` despacha todos los agentes cuyo `_slot_key` coincida sin ningún límite global de procesos paralelos (`_spawn_cmd` solo comprueba `if proc_key in self.active_procs: return` en `L122`). En la ventana `03:00–06:00` (`SCHEDULE_RULES`, `L73-L92`) y a cada hora en punto (`:00`, `:15`, `:30`, `:40`), pueden ejecutarse simultáneamente en una CPU de 2 cores / 4 hilos (`i3-7100`) procesos intensivos como `sec_codeguard` (Bandit + OSV), `metrics_rollup`, `legal_sources`, `freshness`, `watchdog_maintainer` y `quality_gate`, compitiendo por CPU, MySQL y NVMe con el servidor web Next.js (`portal-web`).
- **Propuesta de implementación:**
  1. Clasificar cada `AgentScheduleRule` con `weight: Literal["light", "heavy"] = "light"` (marcando como `"heavy"`: `scout`, `enricher`, `freshness`, `seo_writer`, `sec_codeguard`, `legal_sources`, `legal_content`, `metrics_rollup`).
  2. En `AgentOrchestrator.tick()`, mantener una cola pendiente FIFO cuando `heavy_active >= 2` (o cuando `os.getloadavg()[0] > 3.2`), despachando el siguiente agente pesado en el siguiente tick de 15s sin perder su `slot`.
  3. Mantener los agentes `"light"` (`watchdog_maintainer`, `error_sentinel`, `messenger`) exentos del límite pesado para no retrasar alertas `critical_p0`.
  4. Verificar en test unitario de `AgentOrchestrator.tick()` simulando 4 agentes pesados en el mismo minuto y comprobando que solo 2 se lanzan inicialmente y los otros 2 esperan a que terminen.
- **KPI / Resultado esperado:** Cero picos de `loadavg > 4` nocturnos y estabilidad de latencia TTFB `< 200 ms` en Next.js durante ejecuciones programadas.

### [M08-011] Persistencia de `last_slot_dispatched` en MySQL para evitar re-disparos tras reinicio de `portal-agents`
- **Prioridad:** `P0` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [orchestrator.py](file:///home/raul/proyecto_empleo/backend/agents/orchestrator.py#L102-L120), [orchestrator.py](file:///home/raul/proyecto_empleo/backend/agents/orchestrator.py#L315-L335)
- **Situación actual (Evidencia verificada):** En `AgentOrchestrator.__init__` (`orchestrator.py:L102`), `self.last_slot_dispatched: dict[str, str] = {}` reside únicamente en memoria RAM. Además, `_slot_key` (`L117-L118`) evalúa `if rule.hours is not None and now.hour in rule.hours and now.minute >= rule.minute:`. Como resultado, si se ejecuta un deploy o reinicio de `portal-agents.service` a las `04:20` (después de que `freshness` corriese a las `04:00`) o a las `10:45` (después de `seo_writer` a las `10:30`), el nuevo proceso tiene `last_slot_dispatched` vacío, el condición `now.minute >= rule.minute` sigue siendo cierta durante toda esa hora, y el agente diario/editorial vuelve a ejecutarse por duplicado.
- **Propuesta de implementación:**
  1. Persistir `last_slot_dispatched` en `metrics_ingest_state` bajo `state_key = 'orchestrator_slots_v1'` (JSON compacto con limpieza de días anteriores) al despachar un slot y cargarlo en `AgentOrchestrator.__init__()`.
  2. Adicionalmente, acotar la ventana de disparo de reglas horarias/diarias en `_slot_key` a un máximo de 15 minutos (`rule.minute <= now.minute < rule.minute + 15`, o manejo explícito si `minute >= 45` con tolerancia de arranque) salvo recuperación explícita.
  3. Verificar reiniciando una instancia mock de `AgentOrchestrator` a las `04:25` tras haber registrado `2026-12-15 04:00` en BD y comprobando que `freshness` no se re-lanza.
- **KPI / Resultado esperado:** Cero ejecuciones duplicadas de `freshness`, `seo_writer`, `blog_pruner`, `sec_codeguard` o `metrics_rollup` tras despliegues en producción.

### [M08-012] Optimizar el ciclo de 60s de `messenger` para evitar 1.440 spawns de Python/día en 2C/4T
- **Prioridad:** `P1` | **Impacto:** `Rendimiento` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Optimización`
- **Archivos exactos:** [orchestrator.py](file:///home/raul/proyecto_empleo/backend/agents/orchestrator.py#L85-L85), [orchestrator.py](file:///home/raul/proyecto_empleo/backend/agents/orchestrator.py#L121-L135), [messenger.py](file:///home/raul/proyecto_empleo/backend/agents/messenger.py#L200-L220), [messenger.py](file:///home/raul/proyecto_empleo/backend/agents/messenger.py#L1019-L1046)
- **Situación actual (Evidencia verificada):** `SCHEDULE_RULES` (`orchestrator.py:L85`) lanza un subproceso Python completo (`python -m agents.cli --run messenger --trigger schedule`) cada 1 minuto (1.440 arranques de intérprete Python + imports + conexión MySQL + `requests.get(getUpdates)` diarios). En un `i3-7100` (2C/4T), arrancar un proceso Python cada 60s genera overhead constante de CPU, escrituras en `agent_runs` (1.440 filas/día) y presión de I/O innecesaria cuando la mayoría de minutos no hay comandos en Telegram ni eventos en cola.
- **Propuesta de implementación:**
  1. Separar la lógica en dos capas: un hilo ligero residente (o servicio webhook/long-polling `timeout=25` dentro de `portal-agents` o subproceso persistente supervisado con `getUpdates`) que escuche comandos Telegram en tiempo real sin reiniciar Python cada minuto, y ejecutar `messenger` vía `AgentOrchestrator` cada 5 minutos (o por evento inmediato cuando `record_agent_event` inserta `critical_p0` o `instant_group_delivery`) más el slot fijo de las `08:05` para difusión a usuarios.
  2. Como alternativa de transición mínima sin webhook: en `AgentOrchestrator.tick()`, lanzar `messenger` cada 3–5 min fuera de ventana y cada 1 min solo si hay eventos pendientes en `agent_events` (`telegram_delivery = 'queued_window'`) o en la franja `08:00–08:15` / `12:00–20:00`.
  3. Verificar midiendo reducción de filas diarias en `agent_runs` para `messenger` (de 1.440/día a ~200–300/día) y consumo medio de CPU del supervisor.
- **KPI / Resultado esperado:** Reducción de >75 % en spawns diarios de Python y menor crecimiento de la tabla `agent_runs`.

### [M08-013] Enviar `SIGTERM` gracioso antes de `SIGKILL` al vencer `timeout_sec` en `_reap_finished`
- **Prioridad:** `P1` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `Hardening`
- **Archivos exactos:** [orchestrator.py](file:///home/raul/proyecto_empleo/backend/agents/orchestrator.py#L136-L155), [orchestrator.py](file:///home/raul/proyecto_empleo/backend/agents/orchestrator.py#L259-L268)
- **Situación actual (Evidencia verificada):** Cuando un subproceso supera `timeout_sec`, `_reap_finished()` (`orchestrator.py:L259-L267`) llama directamente a `self._signal_proc_group(proc, signal.SIGKILL)` (`L261`). Esto mata al proceso abruptamente sin darle oportunidad de cerrar conexiones PyMySQL, volcar archivos de estado atómicos (`error_sentinel_state.json`) o eliminar directorios temporales de `tempfile.TemporaryDirectory` (`maintainer.py:L392`, dejando basura en `/tmp`).
- **Propuesta de implementación:**
  1. En `_reap_finished()`, enviar primero `self._signal_proc_group(proc, signal.SIGTERM)`, esperar `proc.wait(timeout=5)` y solo escalar a `signal.SIGKILL` si el grupo de procesos no terminó tras esos 5 segundos.
  2. En `BaseAgentRunner`, registrar un manejador básico de `SIGTERM` que marque una bandera o permita limpieza `finally: conn.close()` ordenada.
  3. Verificar con test de subproceso que atrapa `SIGTERM`, limpia un archivo temporal y sale en <1s, comprobando que no recibe `SIGKILL`.
- **KPI / Resultado esperado:** Cero fugas de directorios temporales en `/tmp` y cierre limpio de transacciones MySQL ante timeouts.

### [M08-014] Registrar `duration_ms` y actualizar atómicamente `consecutive_failures` en `_finalize_aborted_run`
- **Prioridad:** `P1` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [orchestrator.py](file:///home/raul/proyecto_empleo/backend/agents/orchestrator.py#L167-L229), [orchestrator.py](file:///home/raul/proyecto_empleo/backend/agents/orchestrator.py#L249-L269)
- **Situación actual (Evidencia verificada):** En `_finalize_aborted_run` (`orchestrator.py:L189-L199`), la sentencia `UPDATE agent_runs SET status = %s, finished_at = NOW(3), error_trace = ...` omite por completo calcular `duration_ms`, dejando `duration_ms = NULL` en todos los runs abortados por timeout o señal (distorsionando métricas de duración en `/admin/oficina`). Asimismo, líneas `L200-L228` hacen `SELECT consecutive_failures` seguido de un `UPDATE` en Python sin incremento atómico en SQL (`consecutive_failures = COALESCE(consecutive_failures, 0) + 1`).
- **Propuesta de implementación:**
  1. Pasar `duration_ms = int((time.monotonic() - started) * 1000)` desde `_reap_finished()` a `_finalize_aborted_run(..., duration_ms=...)` y persistirlo en `agent_runs`.
  2. Usar incremento atómico en `agent_registry`: `consecutive_failures = COALESCE(consecutive_failures, 0) + 1`, `status = IF(COALESCE(consecutive_failures, 0) + 1 >= %s, 'paused', 'error')`, y leer posteriormente si alcanzó el umbral para emitir `circuit_breaker_tripped`.
  3. Verificar mediante test unitario simulando un subproceso que muere por timeout y comprobando que `agent_runs.duration_ms > 0` y `consecutive_failures` se incrementa atómicamente.
- **KPI / Resultado esperado:** Telemetría de tiempos de ejecución 100 % consistente en `agent_runs` y cero condiciones de carrera en el contador del circuit breaker.

### [M08-015] Integrar `metrics_rollup` en `cli.py` / `agent_registry` y retirar código legacy de Fase 3 en `cli.py`
- **Prioridad:** `P3` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `Refactor`
- **Archivos exactos:** [cli.py](file:///home/raul/proyecto_empleo/backend/agents/cli.py#L32-L93), [orchestrator.py](file:///home/raul/proyecto_empleo/backend/agents/orchestrator.py#L164-L186), [orchestrator.py](file:///home/raul/proyecto_empleo/backend/agents/orchestrator.py#L329-L335), [metrics_rollup.py](file:///home/raul/proyecto_empleo/backend/agents/metrics_rollup.py#L555-L595)
- **Situación actual (Evidencia verificada):** Actualmente `metrics_rollup` es el único proceso periódico del supervisor que NO implementa `BaseAgentRunner`, no está en `VALID_CLI_AGENTS` ni en `AGENT_REGISTRY_MAP` (`cli.py:L32-L49`) y se lanza con `_spawn_module` (`orchestrator.py:L334`). Como consecuencia, no tiene fila de estado, historial en `agent_runs`, lock distribuido ni botón "Ejecutar ahora" desde `/admin/oficina`. Paralelamente, `cli.py:L69, L83-L85` conserva ramas muertas para agentes `"planificado (Fase 3)"` cuando los 16 agentes ya están activos.
- **Propuesta de implementación:**
  1. Limpiar los checks `if cls is None:` en `cli.py` y envolver `metrics_rollup.run_once()` en un `MetricsRollupAgent(BaseAgentRunner)` opcional (o registrar la métrica de ejecución en `agent_runs` cuando se lance desde `orchestrator.py` manteniendo compatibilidad CLI `--once` / `--backfill-nginx`).
  2. Exponer su última fecha de rollup (`last_rollup_at`) en `/api/admin/oficina` para visibilidad operativa.
  3. Verificar ejecutando `python -m agents.cli --list` y `python -m agents.metrics_rollup --once`.
- **KPI / Resultado esperado:** Código CLI limpio sin ramas muertas y observabilidad homogénea del rollup diario de métricas.

### [M08-016] Eliminar límites ciegos en `resolve_pending_agent_events` / `record_agent_event` y ampliar `_extract_event_scope`
- **Prioridad:** `P1` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [db.py](file:///home/raul/proyecto_empleo/backend/agents/db.py#L73-L87), [db.py](file:///home/raul/proyecto_empleo/backend/agents/db.py#L114-L152), [db.py](file:///home/raul/proyecto_empleo/backend/agents/db.py#L240-L266)
- **Situación actual (Evidencia verificada):** En `db.py`: (a) `resolve_pending_agent_events` consulta `ORDER BY id DESC LIMIT 100` (`L114`), por lo que si existen >100 eventos pendientes (p.ej. tras un pico de `offer_flagged_ai` o `seclegal`), los eventos más antiguos quedan atrapados para siempre como `pending`; (b) `record_agent_event` deduplica mirando únicamente `LIMIT 25` (`L252`), permitiendo duplicados en cola si hay >25 incidencias activas del mismo `(agent_key, event_type)`; y (c) `_extract_event_scope` (`L73-L86`) solo inspecciona `finding_id`, `job_id`, `target`, `source`, `component`, ignorando `slug`, `route`, `process` o `package`, lo que provoca que hallazgos distintos sin `component` explícito puedan colisionar si `new_scope is None` (`L264`).
- **Propuesta de implementación:**
  1. Ampliar `_extract_event_scope` para cubrir `slug`, `route`, `process`, `package` y `url`, y añadir una columna indexada opcional o índice funcional / `LIMIT 500` con paginación en `resolve_pending_agent_events` y `record_agent_event` (usando `JSON_UNQUOTE` o una columna aditiva `scope_key VARCHAR(120) NULL` en `agent_events` vía `consolidate_production_schema.py` con índice `(agent_key, event_type, review_status, scope_key)`).
  2. Verificar con test de inserción de 40 eventos distintos (`job_id` 1..40) comprobando que el evento #1 se re-deduplica sin duplicar y se resuelve correctamente.
- **KPI / Resultado esperado:** Cero eventos huérfanos en la bandeja de `/admin/oficina` y deduplicación O(1) sin límite de 25 elementos.

### [M08-017] Heartbeat de `lock_expires_at` y registro centralizado de tokens LLM en `BaseAgentRunner`
- **Prioridad:** `P1` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Refactor`
- **Archivos exactos:** [base.py](file:///home/raul/proyecto_empleo/backend/agents/base.py#L36-L44), [base.py](file:///home/raul/proyecto_empleo/backend/agents/base.py#L159-L174), [base.py](file:///home/raul/proyecto_empleo/backend/agents/base.py#L261-L304), [llm_router.py](file:///home/raul/proyecto_empleo/backend/agents/llm_router.py#L257-L262)
- **Situación actual (Evidencia verificada):** En `BaseAgentRunner`, `lock_ttl_seconds` es estático (`600s`–`900s`) y no se renueva durante ejecuciones largas, por lo que si un agente (`sec_codeguard` o `scout` con timeout `900s`) tarda más de `lock_ttl_seconds`, otro trigger manual puede robar el lock. Además, `BaseAgentRunner` no recoge automáticamente `llm_provider`, `llm_model`, `tokens_in` ni `tokens_out` en `agent_runs`: solo `enricher.py` (`L327-L339`) y `seo_writer.py` (`L295-L307`) los actualizan manualmente, mientras `quality_gate.py`, `maintainer.py`, `legal_sources.py` y `legal_content.py` dejan `tokens_in = 0, tokens_out = 0, llm_provider = NULL` en `agent_runs` aunque sí hayan consumido cuota LLM.
- **Propuesta de implementación:**
  1. Pasar `run_id=context.run_id` al constructor `FreeLLMRouter(conn=conn, agent_key=..., run_id=context.run_id)` o acumular en un `UsageTracker` compartido para que `BaseAgentRunner.run_lifecycle` persista `llm_provider`, `llm_model`, `tokens_in`, `tokens_out` en `agent_runs` al finalizar (tanto en `success`/`partial` como en `error`).
  2. Exponer `context.touch_lock()` (y llamarlo automáticamente al completar cada lote en `enricher`, `quality_gate`, `freshness`) para extender `lock_expires_at = DATE_ADD(NOW(), INTERVAL %s SECOND)` mientras `lock_token` siga siendo propio.
  3. Verificar ejecutando `quality_gate` en test con mock de `FreeLLMRouter` y comprobando que `agent_runs` registra `tokens_in`, `tokens_out` y `llm_provider` sin código duplicado en el agente.
- **KPI / Resultado esperado:** Visibilidad real del 100 % del consumo de tokens por agente en `/admin/oficina` y cero robos prematuros de lock.

### [M08-018] Paralelismo acotado (`max_workers=3`) y telemetría de latencia por fuente en `scout.py`
- **Prioridad:** `P1` | **Impacto:** `Rendimiento` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [scout.py](file:///home/raul/proyecto_empleo/backend/agents/scout.py#L144-L180), [scout.py](file:///home/raul/proyecto_empleo/backend/agents/scout.py#L309-L327)
- **Situación actual (Evidencia verificada):** En `ScoutAgent.execute()` (`scout.py:L161-L180`), las 7 fuentes Python HTTP (`JobFluent`, `RemoteOK`, `WorkingNomads`, `WeWorkRemotely`, `Remotive`, `Himalayas`, `Python.org`) se ejecutan estrictamente en serie, seguidas de `Stratos` (`L183`) y `Tecnoempleo` (`L202`). Si 2 o 3 fuentes tienen timeouts o reintentos lentos, la ejecución total se alarga varios minutos antes de disparar `enricher` y `index_new_jobs`, y `metrics_json` no registra cuánto tardó cada fuente ni cuántas ofertas se filtraron por duplicados vs insertadas por fuente.
- **Propuesta de implementación:**
  1. Ejecutar las fuentes de `source_map` con `concurrent.futures.ThreadPoolExecutor(max_workers=3)` (seguro en 2C/4T porque son operaciones I/O-bound de red) protegiendo `pop_last_remoteok_report()` dentro del mismo worker thread o retornándolo desde `_run_python_source`, y manteniendo `main_mod.save_jobs` serializado por un `threading.Lock` o ejecutando `save_jobs` en el hilo principal tras recopilar las listas para evitar contención MySQL.
  2. Medir `duration_ms` por fuente y guardarlo en `metrics["source_durations_ms"]`.
  3. Verificar con test de 3 scrapers simulando `time.sleep(0.5)` cada uno, comprobando que la ejecución total tarda `< 0.7s` y que `save_jobs` no recibe llamadas concurrentes inseguras.
- **KPI / Resultado esperado:** Reducción del 45–60 % en el tiempo total de `scout` y detección inmediata de scrapers lentos.

### [M08-019] Sustituir `subprocess.Popen` huérfanos entre agentes por cola supervisada en `AgentOrchestrator`
- **Prioridad:** `P0` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Hardening`
- **Archivos exactos:** [scout.py](file:///home/raul/proyecto_empleo/backend/agents/scout.py#L262-L275), [enricher.py](file:///home/raul/proyecto_empleo/backend/agents/enricher.py#L352-L366), [seo_writer.py](file:///home/raul/proyecto_empleo/backend/agents/seo_writer.py#L309-L323), [quality_gate.py](file:///home/raul/proyecto_empleo/backend/agents/quality_gate.py#L434-L448), [orchestrator.py](file:///home/raul/proyecto_empleo/backend/agents/orchestrator.py#L271-L307)
- **Situación actual (Evidencia verificada):** Cuatro agentes (`scout` -> `enricher`, `enricher` -> `messenger`, `seo_writer` -> `quality_gate`, `quality_gate` -> `enricher`) lanzan directamente otro agente mediante `subprocess.Popen(["nice", "-n", "10", py_bin, "-m", "agents.cli", ...], start_new_session=True)`. Esos hijos quedan completamente fuera del diccionario `self.active_procs` de `AgentOrchestrator`: no están sujetos a su timeout duro ni a su semáforo de carga 2C/4T, no se detienen al apagar `portal-agents.service` y pueden colisionar con el mismo agente lanzado segundos después por horario.
- **Propuesta de implementación:**
  1. Reemplazar los 4 `subprocess.Popen` por un helper centralizado `enqueue_agent_trigger(conn, target_agent_key, source_agent_key)` en `backend/agents/db.py` que inserte un evento deduplicado (`event_type='event_run_requested'`, `review_status='pending'`, `requires_human_review=FALSE` para no ensuciar la bandeja humana de `/admin/oficina`).
  2. Ampliar `_poll_manual_requests` en `orchestrator.py` para recoger también `event_run_requested` respetando `self.active_procs` y los límites de concurrencia 2C/4T (latencia máxima de disparo: `TICK_SECONDS = 15s`).
  3. Verificar con test de flujo `scout -> enricher` comprobando que `scout` inserta `event_run_requested` y `AgentOrchestrator.tick()` lanza `enricher` dentro de `self.active_procs`.
- **KPI / Resultado esperado:** 100 % de los subprocesos de agentes bajo control de timeout, apagado limpio y concurrencia del supervisor.

### [M08-020] Mejorar detección de títulos en inglés y drenaje completo de colas en `enricher.py`
- **Prioridad:** `P0` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [enricher.py](file:///home/raul/proyecto_empleo/backend/agents/enricher.py#L33-L34), [enricher.py](file:///home/raul/proyecto_empleo/backend/agents/enricher.py#L62-L81), [enricher.py](file:///home/raul/proyecto_empleo/backend/agents/enricher.py#L95-L112), [enricher.py](file:///home/raul/proyecto_empleo/backend/agents/enricher.py#L197-L198)
- **Situación actual (Evidencia verificada):** En `_needs_llm_refinement` (`enricher.py:L78`), la heurística para detectar títulos sin traducir busca únicamente 7 palabras (`engineer|developer|software|manager|architect|senior|remote`). Títulos habituales en feeds internacionales como `"Backend Python Lead"`, `"Full Stack Staff"`, `"Cloud Security Analyst"`, `"Data Scientist"`, `"DevOps Specialist"` o `"Frontend Tech Lead"` quedan sin `title_es` ni `description_snippet_es` si sus `skills`/`work_mode`/`seniority`/`city` ya se infirieron de forma determinista, sellando `enrichment_version = 1` con texto en inglés. Además, `MAX_JOBS_PER_RUN = 50` (`L33`) y `enricher` no tiene regla periódica en `SCHEDULE_RULES`: si `scout` ingesta 120 vacantes de golpe, 70 quedan sin enriquecer hasta la siguiente corrida de `scout` (4 horas después).
- **Propuesta de implementación:**
  1. Ampliar la detección en `_needs_llm_refinement` con vocabulario inglés técnico (`analyst|scientist|specialist|lead|staff|principal|frontend|backend|full[\s-]?stack|security|support|consultant|designer|hiring|looking\s+for|work\s+from`) y comprobar `not raw_desc_es` siempre que `snippet` parezca en inglés (heurística de stop-words EN vs ES: `the|and|with|for|we are`).
  2. Si tras actualizar un lote quedan filas con `is_active = 1 AND (enriched_at IS NULL OR enrichment_version < 1)`, re-encolar un disparo controlado (`event_run_requested`) o añadir una regla de respaldo cada 60 min en `SCHEDULE_RULES` para drenar colas pendientes.
  3. Verificar con títulos como `"Cloud Security Analyst"` y `"Staff Data Scientist"` asegurando que entran en `needs_llm` y reciben `title_es` y `description_snippet_es`.
- **KPI / Resultado esperado:** Cobertura de traducción ES >98 % en ofertas internacionales activas y vaciado de colas >50 ofertas en <15 minutos.

### [M08-021] Evitar sellar `enrichment_version=1` en ítems omitidos del lote LLM y saltar `build_seo_metrics` sin cambios
- **Prioridad:** `P1` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [enricher.py](file:///home/raul/proyecto_empleo/backend/agents/enricher.py#L250-L291), [enricher.py](file:///home/raul/proyecto_empleo/backend/agents/enricher.py#L341-L350)
- **Situación actual (Evidencia verificada):** En `EnricherAgent.execute()` (`enricher.py:L250-L254`), cuando `router.generate_structured` devuelve un `EnrichBatchResponse`, el bucle `for chunk_item in chunk: llm_completed_ids.add(str(chunk_item["id"]))` marca **todas** las ofertas enviadas en el lote como completadas, incluso si el modelo solo devolvió 3 o 4 de los 5 `id` solicitados (por truncado de salida o descarte parcial). Así, las ofertas omitidas reciben `enrichment_version = 1` sin haber sido procesadas por el LLM (`L288-L289`). Adicionalmente, `build_seo_metrics.build_metrics()` (`L343`) se ejecuta siempre al final incluso si `updated == 0` o ningún campo SEO cambió.
- **Propuesta de implementación:**
  1. Añadir `id` a `llm_completed_ids` únicamente cuando `llm_item.id` está presente en `parsed.jobs` y coincide con un ítem real del `chunk` (`returned_ids = {str(x.id) for x in parsed.jobs}; llm_completed_ids.update(returned_ids & chunk_ids)`).
  2. Ejecutar `build_seo_metrics.build_metrics()` solo si `updated > 0`, evitando consultas agregadas pesadas cuando no hubo modificaciones.
  3. Verificar en test unitario donde el LLM devuelve 3 de 5 IDs del lote: los 2 omitidos deben permanecer con `enrichment_version = 0`.
- **KPI / Resultado esperado:** Cero ofertas selladas falsamente como enriquecidas por LLM y menor carga SQL innecesaria cuando no hay novedades.

### [M08-022] Desacoplar `domain_locks` del semáforo global en `freshness.py` y unificar reloj `Europe/Madrid`
- **Prioridad:** `P1` | **Impacto:** `Rendimiento` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [freshness.py](file:///home/raul/proyecto_empleo/backend/agents/freshness.py#L28-L90), [freshness.py](file:///home/raul/proyecto_empleo/backend/agents/freshness.py#L124-L125), [freshness.py](file:///home/raul/proyecto_empleo/backend/agents/freshness.py#L232-L260), [freshness.py](file:///home/raul/proyecto_empleo/backend/agents/freshness.py#L346-L346)
- **Situación actual (Evidencia verificada):** En `freshness.py:L84-L88`, `_worker` adquiere primero el semáforo global `async with sem:` (5 slots) y luego espera `async with lock:` (`domain_locks[domain]`, `L43-L47`) antes de dormir `0.5s` por dominio. Cuando llegan 50 URLs consecutivas de un mismo dominio (`tecnoempleo.com` o `stratos`), los 5 workers quedan ocupando todo el semáforo haciendo fila secuencial sobre un solo host, bloqueando la verificación paralela de otros dominios. Asimismo, `L124, L232, L259, L260, L346` usan `datetime.now()` naive en vez de `ZoneInfo("Europe/Madrid")` o `UTC_TIMESTAMP()`.
- **Propuesta de implementación:**
  1. Invertir el orden en `check_single_url_status` / `_worker`: esperar primero el `domain_lock` (o reservar el timestamp de turno bajo `domain_lock` sin retenerlo durante la petición HTTP ni bloquear `sem`, durmiendo fuera del semáforo antes de `async with sem:`).
  2. Usar `ZoneInfo("Europe/Madrid")` (coherente con `orchestrator.py` y `base.py`) para `weekday()` del ciclo RGPD (`L346`) y cortes temporales.
  3. Verificar con test `asyncio` sobre 10 URLs de dominio A + 5 de dominio B comprobando que dominio B termina en `< 1.5s` sin quedar bloqueado por el rate-limit de dominio A.
- **KPI / Resultado esperado:** Reducción del 30–50 % en duración del chequeo diario de 250 URLs en `freshness`.

### [M08-023] Detección de "soft 404" (vacantes cerradas con HTTP 200) en `freshness.py`
- **Prioridad:** `P1` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** [freshness.py](file:///home/raul/proyecto_empleo/backend/agents/freshness.py#L49-L70), [freshness.py](file:///home/raul/proyecto_empleo/backend/agents/freshness.py#L186-L229)
- **Situación actual (Evidencia verificada):** `check_single_url_status` (`freshness.py:L50-L67`) envía primero `HEAD` y, si devuelve `200..399`, retorna inmediatamente `"alive"`. Sin embargo, muchos portales y ATS (Infoempleo, Tecnoempleo, Workday, Greenhouse, Lever) responden `HTTP 200` (o `302` a `/ofertas-cerradas`) con mensajes en el HTML como `"Esta oferta ha finalizado"`, `"La oferta ya no está disponible"`, `"Job no longer available"` o `"Position has been filled"`. Esas vacantes muertas siguen activas hasta cumplir 45 días.
- **Propuesta de implementación:**
  1. Para dominios ATS/portales conocidos o en muestreo rotativo (p.ej. `GET` con `Range: bytes=0-8192` cuando `HEAD` da 200, o comprobando la URL final tras redirección `resp.url`), buscar un regex compilado de *soft-404* (`_SOFT_404_RE`) y rutas finales (`/expired`, `/closed`, `/not-found`).
  2. Mantener la regla conservadora de 2 fallos consecutivos (`link_fail_count >= 2`) para minimizar falsos positivos, y guardar en `metrics_json` el desglose `dead_http` vs `dead_soft_404`.
  3. Verificar con test unitario mockeando respuesta `200 OK` con body `"Lo sentimos, esta oferta ya no está disponible"` y comprobando que retorna `"dead"`.
- **KPI / Resultado esperado:** Eliminación temprana de vacantes cerradas que antes permanecían hasta 45 días, mejorando satisfacción del candidato y tasa de clic útil.

### [M08-024] Pre-chequeo anti-canibalización e inyección de `v_ai_search_gaps_30d` antes del LLM en `seo_writer.py`
- **Prioridad:** `P1` | **Impacto:** `SEO` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [seo_writer.py](file:///home/raul/proyecto_empleo/backend/agents/seo_writer.py#L73-L116), [seo_writer.py](file:///home/raul/proyecto_empleo/backend/agents/seo_writer.py#L160-L224)
- **Situación actual (Evidencia verificada):** `_gather_live_mysql_facts()` (`seo_writer.py:L73-L116`) solo consulta `jobs` y `seo_category_metrics`, sin pasar al modelo los títulos/slugs ya publicados en `blog_posts` ni las búsquedas reales sin resultados de `analytics_daily_searches` (`v_ai_search_gaps_30d`). Como resultado, `seo_writer` puede generar un borrador sobre un tema ya cubierto recientemente y `quality_gate` lo rechaza posteriormente por similitud Jaccard `>= 0.70` (`quality_gate.py:L103`), desperdiciando tokens y un ciclo editorial.
- **Propuesta de implementación:**
  1. Ampliar `_gather_live_mysql_facts()` para incluir `recent_titles` (últimos 25 títulos de `blog_posts` + `agent_content_drafts` activos) y `search_gaps` (top 5 términos de `v_ai_search_gaps_30d` con `zero_results_30d > 0`).
  2. Instruir en el prompt a evitar los `recent_titles` y priorizar temáticas demandadas que no canibalicen contenido existente.
  3. Snippet ilustrativo:
     ```sql
     SELECT query_norm, zero_results_30d FROM v_ai_search_gaps_30d LIMIT 5;
     SELECT title FROM blog_posts ORDER BY date DESC LIMIT 25;
     ```
  4. Verificar en test con `seo_writer` comprobando que `facts` contiene `recent_titles` y `search_gaps` (con fallback silencioso si la vista aún está vacía).
- **KPI / Resultado esperado:** Reducción de rechazos por canibalización en `quality_gate` y mayor alineación editorial con demanda real de búsqueda.

### [M08-025] Alinear longitudes mínimas en `seo_writer.py` y limpiar doble llamada `is_safe_public_url`
- **Prioridad:** `P2` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [seo_writer.py](file:///home/raul/proyecto_empleo/backend/agents/seo_writer.py#L27-L30), [seo_writer.py](file:///home/raul/proyecto_empleo/backend/agents/seo_writer.py#L42-L58), [seo_writer.py](file:///home/raul/proyecto_empleo/backend/agents/seo_writer.py#L215-L216), [quality_gate.py](file:///home/raul/proyecto_empleo/backend/agents/quality_gate.py#L71-L73)
- **Situación actual (Evidencia verificada):** En `seo_writer.py`, `is_safe_public_url` está importado dos veces (`L27` y `L29`) y `_fetch_rss_headlines` lo invoca dos veces seguidas sobre la misma URL (`L54` con `resolve_dns=True` y `L56` con `resolve_dns=False`). Por otro lado, `ArticleDraftPayload.content_md` (`L46`) fija `min_length=1200` (caracteres, equivalentes a ~170 palabras), de modo que Pydantic acepta borradores que luego suspenden automáticamente `deterministic_article_checks` en `quality_gate.py:L72` (`min_words = 350` para `news_post` y `750` para `evergreen_guide`/`trends_report`), forzando un ciclo extra de `rewrite_requested`.
- **Propuesta de implementación:**
  1. Eliminar el import duplicado (`L29`) y la segunda llamada `is_safe_public_url(..., resolve_dns=False)` (`L56-L57`).
  2. Ajustar `ArticleDraftPayload.content_md` a `min_length=2000` (aprox. >=350 palabras) y añadir un `@field_validator` de conteo de palabras en `seo_writer.py` acorde a `content_kind` para disparar un aviso temprano si el borrador queda corto.
  3. Verificar ejecutando `pytest` de contratos editoriales y comprobando rechazo de borradores de <350 palabras antes de insertarlos en `pending_judge`.
- **KPI / Resultado esperado:** Menos ciclos desperdiciados en `rewrite_requested` y código limpio sin llamadas redundantes.

### [M08-026] Enriquecer rúbrica determinista y feedback estructurado del Juez IA en `quality_gate.py`
- **Prioridad:** `P1` | **Impacto:** `SEO` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Optimización`
- **Archivos exactos:** [quality_gate.py](file:///home/raul/proyecto_empleo/backend/agents/quality_gate.py#L63-L112), [quality_gate.py](file:///home/raul/proyecto_empleo/backend/agents/quality_gate.py#L160-L209), [quality_gate.py](file:///home/raul/proyecto_empleo/backend/agents/quality_gate.py#L271-L343)
- **Situación actual (Evidencia verificada):** En `deterministic_article_checks` (`quality_gate.py:L63-L112`), solo se valida número de palabras, al menos 1 enlace interno activo, similitud Jaccard < 0.70 y ausencia de `<script`. No comprueba: (1) existencia de al menos 2 preguntas FAQ (`##`/`### ...?`) requeridas por el prompt de `seo_writer` para el schema `FAQPage`, (2) presencia de nota de transparencia Art. 50 AI Act (`2024/1689`), ni (3) enlaces externos sospechosos o rotos en Markdown. Además, `_evaluate_article_score` (`L166-L194`) usa `gemini-decision-1` con solo 2 criterios (`technical_depth`, `editorial_value`) y sin incluir un campo `improvement_hints` cuando cae entre 65 y 84 puntos (`REWRITE_MIN_SCORE`), por lo que `seo_writer` en `rewrite_requested` recibe solo puntuaciones numéricas crudas sin instrucciones concretas de mejora.
- **Propuesta de implementación:**
  1. Ampliar `deterministic_article_checks` para validar `faq_count >= 2`, `has_ai_act_notice` y que `verified_internal_links >= 2` (en `evergreen_guide`/`trends_report`), guardando `failed_checks: list[str]` en `det_info`.
  2. Añadir en `_evaluate_article_score` una tercera pregunta `factual_and_seo_structure` en `decide()` y, cuando `65 <= final_score < 85`, generar un resumen accionable `actionable_feedback` (qué falló en `deterministic` y qué dimensión penalizó el juez) dentro de `judge_rubric_json`.
  3. Verificar con test de borrador sin FAQs y score 75, comprobando que `judge_rubric_json` incluye `failed_checks: ["missing_faq_questions"]` listo para que `seo_writer` lo corrija.
- **KPI / Resultado esperado:** Mayor tasa de aprobación en el segundo intento (`rewrite_requested`) y cumplimiento 100 % de requisitos `FAQPage` y AI Act Art. 50.

### [M08-027] Desbloquear evaluación IA de ofertas gratuitas sin salario y validar relevancia IT España en `quality_gate.py`
- **Prioridad:** `P1` | **Impacto:** `Conversión` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [quality_gate.py](file:///home/raul/proyecto_empleo/backend/agents/quality_gate.py#L115-L150), [quality_gate.py](file:///home/raul/proyecto_empleo/backend/agents/quality_gate.py#L210-L242), [quality_gate.py](file:///home/raul/proyecto_empleo/backend/agents/quality_gate.py#L359-L420)
- **Situación actual (Evidencia verificada):** En `classify_free_job_checks` (`quality_gate.py:L142-L143`), toda oferta gratuita enviada por empresa sin texto en `salary` retorna `"fail", "Falta banda salarial orientativa"`, pasando directo a `flagged_ai` (`L365-L366`) sin llegar nunca al Juez IA (`_evaluate_free_job`) aunque sea una vacante IT totalmente legítima. Por otro lado, cuando sí llega a `_evaluate_free_job` (`L214-L231`), las preguntas de `decide()` solo evalúan `is_legit_it_job` y `is_scam`, sin comprobar si la vacante permite trabajo desde España/UE (evitando ofertas solo-EE.UU. enviadas por spam).
- **Propuesta de implementación:**
  1. Diferenciar en `classify_free_job_checks` la ausencia de salario como `"warn_no_salary"` (o dejar que `pending_ai` pase por `_evaluate_free_job` y solo requiera revisión humana si la política de publicación gratuita exige salario, o si el Juez IA la aprueba con nota `"Aprobada sin salario explícito"` según configuración `require_salary_for_free_jobs` en `agent_registry.config_json`).
  2. Añadir la pregunta `"spain_or_eu_eligible"` en `_evaluate_free_job` (`decide()` y `FallbackJudgePayload`).
  3. Verificar con test unitario de oferta gratuita IT legítima sin campo salario y con oferta restringida a EE.UU. ("US citizens only").
- **KPI / Resultado esperado:** Reducción de falsos negativos en empresas B2B que publican vacantes gratuitas válidas y menor carga manual en la bandeja de cuarentena.

### [M08-028] Poda adaptativa Etapa 2 en `blog_pruner.py` y caché OAuth + paginación GSC >2.000 filas en `gsc_client.py`
- **Prioridad:** `P1` | **Impacto:** `SEO` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Optimización`
- **Archivos exactos:** [blog_pruner.py](file:///home/raul/proyecto_empleo/backend/agents/blog_pruner.py#L91-L241), [gsc_client.py](file:///home/raul/proyecto_empleo/backend/agents/gsc_client.py#L97-L168)
- **Situación actual (Evidencia verificada):** En `blog_pruner.py:L91-L106`, aunque calcula `total_gsc_clicks`, nunca conmuta ni soporta reglas configurables para Etapa 2 (`>= 1000` clics GSC/mes, donde la poda debe evaluar también `evergreen` zombies >180d con 0 impresiones y CTR bajo) y excluye de `non_protected_candidates` cualquier artículo con `imp > 0` (`L186`), impidiendo detectar canibalización cuando dos artículos similares comparten impresiones residuales. En `gsc_client.py`: (a) `rowLimit: 2000` (`L126`) no pagina con `startRow` si supera 2.000 URLs indexadas; y (b) solicita un nuevo OAuth access token con JWT firmado en cada llamada (`L110-L120`) sin cachear el token en memoria/runtime por 50 minutos.
- **Propuesta de implementación:**
  1. En `gsc_client.py`, añadir bucle de paginación `startRow` (máx. 3 páginas = 6.000 URLs) y caché del `access_token` en `get_runtime_dir("seo")/gsc_token_cache.json` (respetando `exp - 300s`).
  2. En `blog_pruner.py`, leer `stage = int(context.config.get("pruning_stage") or (2 if total_gsc_clicks >= 1000 else 1))` y, en Etapa 2 o para canibalización (`imp > 0`), incluir candidatos no protegidos en el detector de similitud Jaccard conservando siempre el ganador con mayor `(clicks * 10 + impressions * 0.1 + views)`.
  3. Verificar con tests unitarios simulando paginación GSC de 2.500 filas y dos artículos canibalizados con 20 y 300 impresiones.
- **KPI / Resultado esperado:** Visibilidad GSC completa al escalar por encima de 2.000 URLs editoriales y consolidación de autoridad SEO en Etapa 2.

### [M08-029] Cooldown `last_refresh_at` en `blog_posts` para evitar bucle infinito semanal de `refresh_rewrite`
- **Prioridad:** `P0` | **Impacto:** `SEO` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [blog_pruner.py](file:///home/raul/proyecto_empleo/backend/agents/blog_pruner.py#L149-L186), [quality_gate.py](file:///home/raul/proyecto_empleo/backend/agents/quality_gate.py#L288-L313), [consolidate_production_schema.py](file:///home/raul/proyecto_empleo/backend/consolidate_production_schema.py#L600-L650)
- **Situación actual (Evidencia verificada):** En `blog_pruner.py:L151-L186`, cualquier artículo no protegido con `imp >= 100` y (`11 <= pos <= 40` o `ctr < 1.5%`) que no tenga un borrador actualmente en `pending_judge` o `rewrite_requested` recibe un nuevo `INSERT INTO agent_content_drafts ... 'rewrite_requested'`. Cuando `seo_writer` lo reescribe y `quality_gate` lo publica (`quality_gate.py:L291-L312`), actualiza `blog_posts.updated_at = NOW()` pero NO modifica `blog_posts.date` ni registra cuándo se refrescó. Dado que `gsc_impressions_28d` y `gsc_clicks_28d` tardan semanas en reflejar cambios tras una reescritura, el domingo siguiente `blog_pruner` vuelve a ver los mismos números GSC y vuelve a encolar `refresh_rewrite` en bucle infinito, quemando presupuesto LLM semanalmente sobre los mismos artículos.
- **Propuesta de implementación:**
  1. Añadir de forma aditiva e idempotente en `backend/consolidate_production_schema.py` la columna `last_refreshed_at DATETIME NULL` (y opcionalmente `refresh_count INT NOT NULL DEFAULT 0`) en `blog_posts`.
  2. Actualizar `last_refreshed_at = NOW(), refresh_count = refresh_count + 1` en `quality_gate.py` cuando `c_kind == 'refresh_rewrite'` sea publicado (`auto_published`).
  3. Filtrar en `blog_pruner.py` para exigir `last_refreshed_at IS NULL OR last_refreshed_at < NOW() - INTERVAL 35 DAY` (y no más de 3 refreshes automáticos por post sin revisión humana) antes de encolar otro `refresh_rewrite`.
  4. Verificar con test de ciclo `blog_pruner -> seo_writer -> quality_gate -> blog_pruner` comprobando que en la segunda corrida de `blog_pruner` no vuelve a crear otro `refresh_rewrite` hasta pasados 35 días.
- **KPI / Resultado esperado:** Fin de reescrituras repetitivas sobre los mismos artículos y ahorro directo de cuota del perfil `EDITORIAL_AND_FORENSICS`.

### [M08-030] Ampliar Modo B a `Stratos` / `Tecnoempleo` y respetar `ok_filtered_empty` en el dry-run sandbox
- **Prioridad:** `P1` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Optimización`
- **Archivos exactos:** [maintainer.py](file:///home/raul/proyecto_empleo/backend/agents/maintainer.py#L40-L48), [maintainer.py](file:///home/raul/proyecto_empleo/backend/agents/maintainer.py#L315-L316), [maintainer.py](file:///home/raul/proyecto_empleo/backend/agents/maintainer.py#L424-L431), [maintainer.py](file:///home/raul/proyecto_empleo/backend/agents/maintainer.py#L497-L535)
- **Situación actual (Evidencia verificada):** Aunque `MONITORED_SCRAPER_SOURCES` (`maintainer.py:L315`) incluye `"Stratos"` y `"Tecnoempleo"`, `SCRAPER_SOURCE_MAP` (`L40-L48`) los omite por completo; por ello, cuando fallan 2 veces, `execute_mode_b_for_scraper` devuelve `{"reason": "unsupported_source"}` (`L506`) y fuerza siempre Modo A sin intentar sandbox ni diagnóstico de payload. Además, en `run_sandbox_dryrun_and_tests` (`L424-L431`), `dryrun_code` exige `sys.exit(0 if len(valid) > 0 else 2)`, lo que hace fallar falsamente la validación Modo B de scrapers filtrados estrictamente a España (`RemoteOK`, `WorkingNomads`, `WeWorkRemotely`) cuando su API devuelve `200 OK` pero 0 vacantes en España (`ok_filtered_empty`).
- **Propuesta de implementación:**
  1. Incorporar `Stratos` (`scraper_infoempleo.py`, `scrape_stratos`) en `SCRAPER_SOURCE_MAP` (validando la ruta en `_is_safe_scraper_relpath`) y añadir soporte de dry-run para `Tecnoempleo` (`scrapy crawl job_spider -s CLOSESPIDER_ITEMCOUNT=5`) con límite estricto de páginas.
  2. Actualizar `dryrun_code` para aceptar `len(valid) > 0` **o** reporte explícito `status == "ok_filtered_empty"` con `raw_count > 0` (por ejemplo vía `pop_last_remoteok_report()`).
  3. Verificar ejecutando `watchdog_maintainer --trigger autofix_dryrun --source RemoteOK` cuando RemoteOK tenga `raw_count > 0` y `filtered == 0`.
- **KPI / Resultado esperado:** Cobertura Modo B real del 100 % de las fuentes de `scout` y eliminación de falsos fallos de sandbox en scrapers geofiltrados.

### [M08-031] Optimizar copia temporal del sandbox Modo B e incluir `test_scrapers.py` en la suite de validación
- **Prioridad:** `P2` | **Impacto:** `Rendimiento` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [maintainer.py](file:///home/raul/proyecto_empleo/backend/agents/maintainer.py#L392-L422), [maintainer.py](file:///home/raul/proyecto_empleo/backend/agents/maintainer.py#L460-L493)
- **Situación actual (Evidencia verificada):** Cada vez que corre `run_sandbox_dryrun_and_tests` (`maintainer.py:L394-L412`), ejecuta `shutil.copytree(BACKEND_DIR, tmp_backend)` copiando todo el directorio `backend/` entero en `/tmp` (incluyendo artefactos no listados en `ignore_patterns` como `*.sqlite`, `backups/`, o ficheros temporales), y luego solo lanza `test_phase1_infrastructure.py` y `test_phase3_intelligence.py` (`L468-L469`), omitiendo `backend/tests/test_scrapers.py` que es precisamente la suite que valida contratos TDM, SSRF, atribución `[Fuente: ...]` y redacción RGPD de emails en scrapers!
- **Propuesta de implementación:**
  1. Copiar selectivamente solo los directorios necesarios para el sandbox (`agents/`, `scrapers/`, `logic/`, `tests/`, `db_helper.py`, `main.py`, `pytest.ini`) o usar symlinks de solo lectura en `bwrap` para `logic/` y `tests/`, reduciendo drásticamente el I/O en NVMe.
  2. Añadir `str(tmp_backend / "tests" / "test_scrapers.py")` a la invocación de `pytest` (`L468-L470`).
  3. Verificar midiendo el tiempo de `run_sandbox_dryrun_and_tests` y confirmando que un parche sin `[Fuente: ...]` o sin `redact_emails` es bloqueado por `test_scrapers.py` antes de abrir PR.
- **KPI / Resultado esperado:** Reducción de I/O en `/tmp` y garantía de cumplimiento legal/RGPD en cualquier candidato Modo B antes de abrir PR.

### [M08-032] Deduplicar PRs abiertas en GitHub en Modo A/B y purgar artefactos `runtime/forensics/` antiguos
- **Prioridad:** `P2` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [maintainer.py](file:///home/raul/proyecto_empleo/backend/agents/maintainer.py#L560-L606), [maintainer.py](file:///home/raul/proyecto_empleo/backend/agents/maintainer.py#L627-L731), [maintainer.py](file:///home/raul/proyecto_empleo/backend/agents/maintainer.py#L817-L849)
- **Situación actual (Evidencia verificada):** En `_has_pending_autofix_event` (`maintainer.py:L830`), el filtro `AND created_at >= NOW() - INTERVAL 24 HOUR` solo suprime nuevas PRs durante 24 horas. Si el administrador tarda 2 días en revisar o cerrar una PR `autofix/*` abierta en GitHub (o si la incidencia fue marcada revisada en BD pero la PR sigue abierta), `watchdog_maintainer` vuelve a clonar el repositorio completo (`L659`) y a abrir otra PR duplicada cada 24h. Además, `runtime/forensics/` (`L517, L560, L782`) acumula indefinidamente ficheros `mode_b_*.json`, `candidate_*.py` y `PM_*.md` sin política de retención.
- **Propuesta de implementación:**
  1. Consultar `GET https://api.github.com/repos/{repo_slug}/pulls?state=open&head=...` (o filtrar por prefijo `autofix/` en ramas abiertas vía API con timeout 8s) antes de clonar el repo en `_open_github_autofix_pr`, abortando si ya existe una PR abierta para ese mismo componente.
  2. Añadir en `run_maintenance_cycle` una rotación determinista que elimine archivos en `_forensics_dir()` con antigüedad `> 14 días`.
  3. Verificar con mock de GitHub API devolviendo una PR abierta para `RemoteOK` y comprobando que no se ejecuta `git clone` ni se crea una segunda PR.
- **KPI / Resultado esperado:** Cero PRs duplicadas en GitHub y disco `PORTAL_RUNTIME_DIR` acotado automáticamente.

### [M08-033] Afinar alertas `check_llm_budgets` y detectar agentes bloqueados en `never_succeeded` en `maint_inspector.py`
- **Prioridad:** `P2` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [maint_inspector.py](file:///home/raul/proyecto_empleo/backend/agents/maint_inspector.py#L138-L209), [maint_inspector.py](file:///home/raul/proyecto_empleo/backend/agents/maint_inspector.py#L789-L827)
- **Situación actual (Evidencia verificada):** En `maint_inspector.py`: (a) `check_llm_budgets` (`L793-L826`) inspecciona toda la tabla `agent_daily_budgets` sin distinguir entre presupuestos `llm:*`, `agent:*` y `autofix:*`, y emite eventos `llm_budget_near_limit` con `requires_human_review=True` (`L1076`) incluso cuando se acerca al tope un proveedor secundario gratuito (`llm:sambanova` con 20 req/día) o `autofix:*`, generando ruido en la bandeja humana aunque el router tenga 7 proveedores de respaldo activos; (b) `check_stale_agents` (`L152-L154`) recopila `never_succeeded` en metadata pero nunca emite hallazgo si un agente habilitado con `schedule_spec` lleva >48h sin haber logrado su primer éxito.
- **Propuesta de implementación:**
  1. En `check_llm_budgets`, filtrar para alertar con `requires_human_review=True` solo si >=75 % de los proveedores LLM habilitados están al >=90 % o agotados, o si `scope_key LIKE 'agent:%'` alcanza el >=90 %; registrar agotamientos individuales de un solo proveedor secundario como `info` sin revisión humana.
  2. En `check_stale_agents`, si un agente está `is_enabled=1`, `last_success_at IS NULL` y `total_runs >= 3`, emitir `agent_never_succeeded` (`warn`).
  3. Verificar con tests unitarios de `maint_inspector` simulando `llm:sambanova` al 95 % con `llm:groq` al 10 % (no debe generar alerta humana crítica).
- **KPI / Resultado esperado:** Bandeja humana de `/admin/oficina` libre de falsas alarmas por rotación normal de proveedores gratuitos y detección temprana de agentes que nunca han funcionado.

### [M08-034] Desglosar uso de disco por subdirectorio en `check_runtime_dir` de `maint_inspector.py`
- **Prioridad:** `P3` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [maint_inspector.py](file:///home/raul/proyecto_empleo/backend/agents/maint_inspector.py#L829-L861)
- **Situación actual (Evidencia verificada):** `check_runtime_dir` (`maint_inspector.py:L829-L860`) suma el tamaño total en bytes de `PORTAL_RUNTIME_DIR` y, si supera `5 GB`, emite `runtime_dir_bloat` con `{"used_gb": used_gb, "max_gb": limit_gb}` (`L857`), sin indicar qué subcarpeta (`forensics`, `metrics`, `security_legal`, `llm`) originó el crecimiento, obligando a conectarse por SSH para diagnosticar.
- **Propuesta de implementación:**
  1. Calcular el desglose `by_subdir_mb` de los subdirectorios de primer nivel dentro de `PORTAL_RUNTIME_DIR` y adjuntar los top 5 en `meta` y en `details` de `runtime_dir_bloat`.
  2. Verificar en test con `tmp_path` conteniendo `forensics/` y `metrics/`, confirmando que `meta["by_subdir_mb"]` refleja el peso exacto de cada carpeta.
- **KPI / Resultado esperado:** Diagnóstico inmediato desde `/admin/oficina` y Telegram sin necesidad de sesión SSH para localizar qué agente infla el disco runtime.

### [M08-035] Agrupación de tracebacks multilínea (Python/Node) en `error_sentinel.py`
- **Prioridad:** `P1` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [error_sentinel.py](file:///home/raul/proyecto_empleo/backend/agents/error_sentinel.py#L75-L85), [error_sentinel.py](file:///home/raul/proyecto_empleo/backend/agents/error_sentinel.py#L125-L135), [error_sentinel.py](file:///home/raul/proyecto_empleo/backend/agents/error_sentinel.py#L280-L327)
- **Situación actual (Evidencia verificada):** `check_app_logs` (`error_sentinel.py:L280-L302`) procesa el log estrictamente línea a línea. Cuando ocurre una excepción Python (`Traceback (most recent call last):` seguido de frames indentados y finalmente `pymysql.err.OperationalError: ...`) o un stack trace de Node.js (`TypeError: ...` seguido de líneas `    at ...`), `check_app_logs` calcula la huella únicamente sobre la línea `Traceback (most recent call last):` (`L283`), colapsando todas las excepciones Python distintas en el mismo `fingerprint` y ocultando el tipo de error y archivo causante en `samples` (`L299`).
- **Propuesta de implementación:**
  1. Implementar un acumulador ligero de bloques de stacktrace en `check_app_logs`: al detectar `Traceback (most recent call last):` (o línea de error Node seguida de `^\s+at\s+`), capturar el último frame de código propio del proyecto + la línea final de excepción (`ExcType: message`) para calcular `fingerprint_line(f"{exception_line} @ {app_frame}")` y guardar un `sample` conciso legible.
  2. Verificar con un log sintético que contenga dos `Traceback` distintos (`KeyError` en `scout.py` vs `OperationalError` en `db.py`) y comprobar que generan **dos** fingerprints diferentes con muestra informativa de la excepción real.
- **KPI / Resultado esperado:** Huellas de error precisas y accionables en `app_error_spike` sin colisión de excepciones distintas.

### [M08-036] Cursor persistente en `journalctl` (`--after-cursor`) para eliminar solapamiento de 5 min en `error_sentinel.py`
- **Prioridad:** `P1` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [error_sentinel.py](file:///home/raul/proyecto_empleo/backend/agents/error_sentinel.py#L452-L577), [error_sentinel.py](file:///home/raul/proyecto_empleo/backend/agents/error_sentinel.py#L864-L918), [orchestrator.py](file:///home/raul/proyecto_empleo/backend/agents/orchestrator.py#L77-L78)
- **Situación actual (Evidencia verificada):** `orchestrator.py:L77-L78` ejecuta `error_sentinel` cada 30 minutos (`:05` y `:35`), pero `ErrorSentinelAgent.execute()` invoca `check_journal_errors(since="35 min ago")` (`L879`) y `check_oom_kills(since="35 min ago")` (`L880`). Esto crea un solapamiento fijo de 5 minutos entre corridas consecutivas: un único error ocurrido en `:02` o `:32` es leído dos veces seguidas, inflando el conteo en `journal_errors` y pudiendo provocar falsos `issue_flapping` en `maint_inspector`.
- **Propuesta de implementación:**
  1. Pasar `state` a `check_journal_errors` y `check_oom_kills` (cuando `tail_only=False`), usando `--after-cursor <cursor>` y `--show-cursor` en `journalctl` cuando exista `state["journal_cursor"]`, con fallback a `--since` en la primera ejecución (o si `journalctl` reporta cursor inválido).
  2. Persistir `__CURSOR` de la última línea JSON en `error_sentinel_state.json`.
  3. Verificar con test unitario mockeando dos invocaciones consecutivas de `journalctl`: la segunda debe pasar `--after-cursor` y no re-contar el evento de los últimos 5 min de la corrida previa.
- **KPI / Resultado esperado:** Cero alertas duplicadas entre ciclos de 30 minutos en `error_sentinel` y desaparición de falsos `issue_flapping` en `journald`.

### [M08-037] Diferenciar caída de túnel vs app en `watchdog.py`, vigilar `portal-agents` y añadir hints de runbook
- **Prioridad:** `P1` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [watchdog.py](file:///home/raul/proyecto_empleo/backend/agents/watchdog.py#L216-L365)
- **Situación actual (Evidencia verificada):** En `WatchdogAgent.execute()` (`watchdog.py:L248-L260`), cualquier combinación de `not web_info.get("local_ok") or not public_ok or deep_failed` emite el mismo título genérico `"CAÍDA P0: portalempleoit.com o MySQL/Next.js no responden correctamente"`, sin distinguir si Next.js local (`127.0.0.1:3000`) responde `200 OK` y lo que falló fue `cloudflared`/Cloudflare (`public_ok=False`), o si Next.js/MySQL cayó. Tampoco verifica la validez del certificado TLS local/público en horas próximas a expiración ni incluye en `title`/`details` la referencia directa al runbook de emergencia (`docs/cerebro/04_MEMORIA_OPERATIVA/runbooks_emergencia.md`) que sí tiene `server_doctor.py`.
- **Propuesta de implementación:**
  1. Desglosar `portal_outage_p0` en mensajes diagnósticos precisos (`"CAÍDA P0 TÚNEL/CDN: local OK pero portalempleoit.com devuelve <detalle>"` vs `"CAÍDA P0 APP/DB: Next.js o MySQL local no responden"`) e incluir `runbook_hint` en `details`.
  2. Añadir comprobación ligera de `freshness_hours` cuando `/api/health/deep` devuelva `freshness_hours > 48` sin `degraded` o si la caché Redis de Next.js falla.
  3. Verificar con tests unitarios simulando `local_ok=True, public_ok=False` y `local_ok=False`, comprobando títulos y `runbook_hint` diferenciados.
- **KPI / Resultado esperado:** Menor MTTR ante caídas P0 al identificar en 1 segundo desde Telegram si el problema es `cloudflared`/DNS o `portal-web`/MySQL.

### [M08-038] Integrar salud de `FreeLLMRouter` y frescura de `metrics_rollup` en `server_doctor.py`
- **Prioridad:** `P2` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [server_doctor.py](file:///home/raul/proyecto_empleo/backend/agents/server_doctor.py#L112-L135), [server_doctor.py](file:///home/raul/proyecto_empleo/backend/agents/server_doctor.py#L284-L363)
- **Situación actual (Evidencia verificada):** `server_doctor.py` (`run_diagnosis`) audita 7 áreas de infraestructura y consulta `agent_registry`/`agent_events` en `_collect_agent_queue_summary` (`L112-L135`), pero es completamente ciego a: (a) proveedores LLM deshabilitados en `runtime/llm/disabled_providers.json` (por HTTP 402) o cuotas `llm:*` agotadas hoy en `agent_daily_budgets`, y (b) retraso de `metrics_rollup` (`last_rollup_at` en `metrics_ingest_state` > 26h).
- **Propuesta de implementación:**
  1. Ampliar `_collect_agent_queue_summary(conn)` (en solo lectura) para leer `metrics_ingest_state` (`last_rollup_at`, `last_rollup_status`), presupuestos `llm:*` agotados hoy y `get_runtime_dir("llm")/disabled_providers.json` (redacted).
  2. Emitir un área o hallazgo `warn` si todos los proveedores primarios están bloqueados o si `last_rollup_at` supera 26 horas, reflejándolo también en `format_markdown()`.
  3. Verificar ejecutando `python -m agents.server_doctor --since 60m --format json` en entorno de test con `disabled_providers.json` sintético.
- **KPI / Resultado esperado:** Diagnóstico integral en un solo comando `/revisar-servidor` cubriendo infraestructura, agentes, rollup de métricas y capa gratuita LLM.

### [M08-039] Purga por lotes acotados (`LIMIT 5000`) en `metrics_rollup.py` y resumen de salud de ingesta en `latest_summary`
- **Prioridad:** `P1` | **Impacto:** `Rendimiento` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Hardening`
- **Archivos exactos:** [metrics_rollup.py](file:///home/raul/proyecto_empleo/backend/agents/metrics_rollup.py#L372-L388), [metrics_rollup.py](file:///home/raul/proyecto_empleo/backend/agents/metrics_rollup.py#L390-L469)
- **Situación actual (Evidencia verificada):** En `rollup_daily_analytics()` (`metrics_rollup.py:L372-L375`), `DELETE FROM analytics_events_raw WHERE created_at < DATE_SUB(NOW(), INTERVAL 30 DAY)` borra todas las filas vencidas en una sola transacción sin `LIMIT`. Ante un pico de tráfico o atraso de varios días, un `DELETE` masivo bloquea índices/páginas de `analytics_events_raw` compitiendo con los `INSERT` en vivo de `/api/metrics/collect`. Además, `export_ai_snapshot()` (`L390-L469`) no incluye el estado de frescura del catálogo (`active_jobs`, `new_jobs_24h`) ni las últimas fechas de ejecución de `scout`/`enricher`.
- **Propuesta de implementación:**
  1. Sustituir el `DELETE` único por un bucle acotado `DELETE FROM analytics_events_raw WHERE created_at < DATE_SUB(NOW(), INTERVAL 30 DAY) ORDER BY id ASC LIMIT 5000` con `conn.commit()` por lote (máx. 20 iteraciones por corrida para respetar el timeout de 300s).
  2. Añadir a `export_ai_snapshot()` un bloque sin PII `catalog_health` (`active_jobs`, `new_jobs_24h`, `pending_moderation`).
  3. Verificar en test unitario con tabla mockeada comprobando que los borrados ocurren en chunks de 5.000 y que `latest_summary.json` mantiene `pii_included: false`.
- **KPI / Resultado esperado:** Cero bloqueos de escritura en `/api/metrics/collect` durante la limpieza nocturna y snapshot diario más completo para decisiones editoriales.

### [M08-040] Evitar reescritura horaria sin cambios de `PENDIENTES_COMPLEJOS.md` y eliminar full-scan JSON en `FindingSink.close_missing`
- **Prioridad:** `P1` | **Impacto:** `Rendimiento` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [base_seclegal.py](file:///home/raul/proyecto_empleo/backend/agents/seclegal/base_seclegal.py#L90-L95), [findings.py](file:///home/raul/proyecto_empleo/backend/agents/seclegal/findings.py#L254-L283), [findings.py](file:///home/raul/proyecto_empleo/backend/agents/seclegal/findings.py#L353-L459)
- **Situación actual (Evidencia verificada):** En `SecLegalAgent.execute()` (`base_seclegal.py:L90-L94`), cada uno de los 6 agentes (`sec_perimeter`, `sec_threatwatch`, etc., varios corriendo cada hora) llama incondicionalmente a `write_complex_file(context.conn)` incluso cuando `new_by_sev == 0`, `reopened == 0` y `closed == 0`, regenerando y reemplazando `PENDIENTES_COMPLEJOS.md` en disco ~75 veces al día (con timestamp nuevo cada vez). Además, en `FindingSink.close_missing` (`findings.py:L258-L265`), la query `WHERE agent_key = %s AND CAST(JSON_UNQUOTE(JSON_EXTRACT(details_json, '$.finding_id')) AS UNSIGNED) IN (...)` fuerza un escaneo completo sobre todas las filas históricas del agente en `agent_events` al no filtrar `requires_human_review = 1 AND review_status = 'pending'`.
- **Propuesta de implementación:**
  1. Invocar `write_complex_file(context.conn)` únicamente si `sum(sink.new_by_sev.values()) > 0 or sink.reopened_count > 0 or closed > 0` o si `PENDIENTES_COMPLEJOS.md` no existe aún.
  2. Añadir `AND requires_human_review = 1 AND review_status = 'pending'` dentro del `SELECT id FROM agent_events` de `close_missing` (`findings.py:L260-L263`) antes de evaluar `JSON_EXTRACT`.
  3. Verificar ejecutando `sec_perimeter` dos veces seguidas sin cambios en hallazgos y comprobando que la segunda vez no reescribe `PENDIENTES_COMPLEJOS.md`.
- **KPI / Resultado esperado:** Reducción de >85 % en escrituras innecesarias a disco en `runtime/security_legal/` y consultas `close_missing` sub-milisegundo.

### [M08-041] Ampliar muestreo HTTP de `sec_perimeter.py` a rutas críticas y desacoplar `os_updates` de la hora fija `03:00`
- **Prioridad:** `P2` | **Impacto:** `Seguridad/RGPD` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Hardening`
- **Archivos exactos:** [sec_perimeter.py](file:///home/raul/proyecto_empleo/backend/agents/sec_perimeter.py#L297-L310), [sec_perimeter.py](file:///home/raul/proyecto_empleo/backend/agents/sec_perimeter.py#L428-L465)
- **Situación actual (Evidencia verificada):** En `SecPerimeterAgent`: (a) `_check_http_headers` (`L299`) solo evalúa cabeceras en `("/", "/admin", "/api/health")`, dejando sin verificar páginas dinámicas SSR/pSEO y de monetización (`/trabajos/informatica-tecnologia`, `/blog`, `/publicar-oferta`) donde `middleware.ts` o cabeceras `Set-Cookie` pueden divergir; (b) `_check_os_updates` (`L429`) solo ejecuta cuando `datetime.now(MADRID_TZ).hour == 3`; si `portal-agents` tuvo un reinicio o backlog a las `03:10`, el chequeo de parches de seguridad de Ubuntu se salta todo el día y devuelve `set()` sin comprobar hasta el día siguiente.
- **Propuesta de implementación:**
  1. Añadir `/publicar-oferta` y `/trabajos/informatica-tecnologia` a `routes` de `_check_http_headers` (reutilizando la misma sesión `httpx.Client` keep-alive).
  2. Controlar la periodicidad diaria de `_check_os_updates` mediante timestamp en `seclegal/state.py` (`last_os_updates_date`) para que se ejecute una vez al día en cuanto corra a partir de las 03:00, aunque la corrida exacta de las `03:10` se haya retrasado o perdido.
  3. Verificar con test de unidad fijando hora `07:10` sin entrada previa en `state` y comprobando que `_check_os_updates` sí ejecuta una vez ese día.
- **KPI / Resultado esperado:** Cobertura completa de cabeceras CSP/HSTS en rutas comerciales y garantía 100 % diaria de auditoría de parches del kernel/SO.

### [M08-042] Caché de árbol de código en Bandit y lectura directa de `requirements.txt` en `sec_codeguard.py`
- **Prioridad:** `P2` | **Impacto:** `Rendimiento` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [sec_codeguard.py](file:///home/raul/proyecto_empleo/backend/agents/sec_codeguard.py#L237-L247), [sec_codeguard.py](file:///home/raul/proyecto_empleo/backend/agents/sec_codeguard.py#L374-L449), [sec_codeguard.py](file:///home/raul/proyecto_empleo/backend/agents/sec_codeguard.py#L450-L535)
- **Situación actual (Evidencia verificada):** En `SecCodeguardAgent`: (a) `_check_bandit` (`L450-L534`) ejecuta `bandit -r backend` completo (timeout 300s, intensivo en CPU 2C/4T) cada noche aunque no haya cambiado ningún archivo `.py` en `backend/` desde el último commit; (b) `_collect_pypi_deps` (`L237-L246`) inspecciona todos los paquetes instalados en `venv` vía `importlib.metadata` (incluyendo paquetes no declarados directamente en `requirements.txt` o cuando un paquete se actualizó por PR pero aún no se desplegó el venv), mientras `_maybe_open_pypi_autofix_prs` (`L398`) solo puede parchear pins exactos `pkg==ver` presentes en `requirements.txt`.
- **Propuesta de implementación:**
  1. Calcular el tree hash de `backend/` (`git rev-parse HEAD:backend` con fallback a hash de mtimes `.py`) y cachear los hallazgos JSON de Bandit en `seclegal/state.py` (`bandit_cache`) cuando el hash no haya cambiado (validando además la versión de `bandit`).
  2. En `_check_osv_deps`, etiquetar cada dependencia PyPI con `in_requirements_txt: bool` para informar claramente en `details` si la vulnerabilidad es directa (`requirements.txt`) o transitiva (requiere actualizar pin o `pip-compile`).
  3. Verificar con test unitario donde el tree hash coincide con `bandit_cache`, comprobando que no se lanza el subproceso `bandit` y se devuelven exactamente los mismos `Finding`.
- **KPI / Resultado esperado:** Ejecución nocturna de `sec_codeguard` en <2s cuando no hay cambios de código Python y mejor precisión en PRs de seguridad PyPI.

### [M08-043] Omitir re-escaneo completo de archivos en `sec_threatwatch.py` si `HEAD` Git no ha cambiado
- **Prioridad:** `P2` | **Impacto:** `Rendimiento` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [sec_threatwatch.py](file:///home/raul/proyecto_empleo/backend/agents/sec_threatwatch.py#L222-L310), [orchestrator.py](file:///home/raul/proyecto_empleo/backend/agents/orchestrator.py#L88-L88)
- **Situación actual (Evidencia verificada):** `sec_threatwatch` se ejecuta cada hora (`orchestrator.py:L88`, minuto `:40`). En cada una de las 24 ejecuciones diarias, `_check_secrets_repo` (`sec_threatwatch.py:L242-L310`) lista todo el repositorio con `git ls-files`, lee hasta 1 MB por cada archivo rastreado y ejecuta 8 expresiones regulares + `git log -p --since=48.hours` aunque no haya habido ningún nuevo deploy ni cambio en el árbol Git.
- **Propuesta de implementación:**
  1. Obtener `head_sha` con `git rev-parse HEAD` (y `git status --porcelain` rápido) y comparar con `state["last_scanned_head_sha"]` en `seclegal/state.py` (solo si tampoco hay hallazgos abiertos previos o si el último escaneo tiene <24h).
  2. Si `head_sha` y el estado limpio coinciden (y el caché tiene <24h), reutilizar los hallazgos cacheados de `secrets_repo` mientras `_check_auth_bruteforce` y `_check_nginx_signals` siguen corriendo cada hora.
  3. Verificar con test simulando dos ejecuciones horarias sobre el mismo `HEAD` SHA comprobando que la 2ª omite la lectura de ficheros y mantiene las detecciones.
- **KPI / Resultado esperado:** Reducción >90 % del I/O horario de `sec_threatwatch` en `ecosierraserver` sin perder cobertura ante nuevos commits o cambios locales.

### [M08-044] Cachear sumarios BOE consultados en `legal_content.py` y acotar lectura de `PORTAL_RUNTIME_DIR` en `legal_privacy.py`
- **Prioridad:** `P1` | **Impacto:** `Rendimiento` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [legal_content.py](file:///home/raul/proyecto_empleo/backend/agents/legal_content.py#L218-L282), [legal_privacy.py](file:///home/raul/proyecto_empleo/backend/agents/legal_privacy.py#L241-L280)
- **Situación actual (Evidencia verificada):** En `legal_content.py:L221-L263`, `_fetch_boe_sumario_items()` descarga cada lunes los últimos 7 días completos del sumario BOE (`max_bytes = 4 MB * 7 = 28 MB` de JSON) y vuelve a recorrer todos sus departamentos/epígrafes aunque los días pasados sean inmutables y ya hayan sido procesados. Por otro lado, en `legal_privacy.py:L244-L260`, `_check_pii_leaks` hace `runtime_root.rglob("*")` leyendo los últimos 2 MB de **todos** los archivos `.log/.txt/.json/.md/.csv` de `PORTAL_RUNTIME_DIR` (incluyendo `forensics/` históricos o archivos de caché LLM/SEO inmutables), generando lecturas repetitivas cada noche.
- **Propuesta de implementación:**
  1. En `legal_content.py`, guardar `boe_checked_dates` en `regulatory_seen_links` (o un estado `boe_checked_dates.json`) con retención de 30 días para no re-descargar días pasados del BOE ya analizados.
  2. En `legal_privacy.py`, excluir `metrics/` (agregados sin PII) y `llm/` caches internos, o cachear `(mtime_ns, size)` de archivos en `PORTAL_RUNTIME_DIR` para solo escanear archivos modificados desde la última corrida.
  3. Verificar con test de `legal_content` comprobando que una segunda ejecución solo consulta fechas nuevas del BOE.
- **KPI / Resultado esperado:** Descenso de ~85 % en tráfico HTTP externo hacia `boe.es` y menor I/O nocturno de `legal_privacy`.

### [M08-045] Polling consciente de visibilidad, filtros de severidad en bandeja y alineación `Europe/Madrid` en `/admin/oficina`
- **Prioridad:** `P1` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [OficinaClient.tsx](file:///home/raul/proyecto_empleo/frontend/app/admin/oficina/OficinaClient.tsx#L58-L81), [OficinaClient.tsx](file:///home/raul/proyecto_empleo/frontend/app/admin/oficina/OficinaClient.tsx#L351-L435), [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/admin/oficina/route.ts#L65-L84)
- **Situación actual (Evidencia verificada):** En `OficinaClient.tsx:L77-L81`, `setInterval(refreshData, 6000)` sigue disparando `GET /api/admin/oficina` (que ejecuta 8 queries paralelas en MySQL) cada 6 segundos indefinidamente aunque la pestaña del navegador esté minimizada o en segundo plano. Además, en la bandeja (`L353-L434`) se mezclan `quarantineJobs` y `reviewEvents` sin filtro por severidad (`critical_p0` / `error` / `warn`), sin ordenación visual de badge de severidad ni acción masiva `"Marcar avisos info/warn como revisados"`. Por último, `route.ts:L82` consulta `WHERE budget_date = CURDATE()`, que devuelve la fecha del reloj de MySQL (UTC si el servidor MySQL corre en UTC) mientras los agentes en Python graban `budget_date` en `Europe/Madrid` (`llm_router.py:L309`), causando que entre `00:00` y `01:00/02:00` hora española la tarjeta *"Cuotas IA Hoy"* aparezca vacía!
- **Propuesta de implementación:**
  1. En `OficinaClient.tsx`, pausar el intervalo cuando `document.visibilityState === 'hidden'` y lanzar `refreshData()` inmediatamente al volver a `visible`, mostrando un indicador `"Actualizado hace Xs"` + botón manual `"Actualizar"`.
  2. Añadir chips de filtro rápido (`Todos | P0/Error | Avisos | Cuarentena`) en la bandeja y acción bulk `resolve_low_severity_events` para limpiar ruido `warn`/`info` con confirmación.
  3. En `frontend/app/api/admin/oficina/route.ts:L82`, calcular `todayMadrid` en TypeScript con `Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date())` y pasarlo como parámetro `$1`.
  4. Verificar comprobando en `Network` que en pestaña oculta no hay peticiones cada 6s y que a las `00:30 Europe/Madrid` `/api/admin/oficina` devuelve las cuotas del día español.
- **KPI / Resultado esperado:** Menor carga innecesaria en Next.js/MySQL con pestañas abiertas en segundo plano, triaje 3x más rápido en bandeja y precisión 100 % en cuotas IA de medianoche.

### [M08-046] Soporte `--force` (ignorar circuit breaker), inspector completo de `error_trace`/`metrics` y vista de post-mortem en `/admin/oficina`
- **Prioridad:** `P1` | **Impacto:** `UX` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** [OficinaClient.tsx](file:///home/raul/proyecto_empleo/frontend/app/admin/oficina/OficinaClient.tsx#L491-L583), [action/route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/admin/oficina/action/route.ts#L92-L110), [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/admin/oficina/route.ts#L57-L64), [orchestrator.py](file:///home/raul/proyecto_empleo/backend/agents/orchestrator.py#L271-L307)
- **Situación actual (Evidencia verificada):** En el drawer lateral de `OficinaClient.tsx` (`L548-L575`): (a) el botón `"Ejecutar ahora"` encola `manual_run_requested`, pero `orchestrator.py:_poll_manual_requests` (`L306`) lanza `--trigger manual_admin` sin `--force`; si el agente está en estado `paused` por circuit breaker, aunque `BaseAgentRunner` permite `manual_admin` porque la comprobación `L108` filtra `trigger_type == "schedule"`, el usuario no tiene un reset explícito con opción `"Forzar + limpiar fallos"` ni modo `"Dry-run Modo B"`; (b) cada ejecución en el drawer (`L564-L575`) solo muestra `status`, `trigger_type`, `duration_ms`, `items_succeeded/processed` y `llm_provider:llm_model`, ocultando por completo `tokens_in`, `tokens_out`, `error_trace` (que ni siquiera se selecciona en `route.ts:L58-L60`!) y el objeto `metrics` JSON devuelto por el agente; y (c) los eventos `mode_a_postmortem_ready` o `mode_b_proposal_ready` muestran solo el título sin permitir leer el resumen forense (`details.postmortem_path` / `details.dryrun_detail`) en un modal seguro.
- **Propuesta de implementación:**
  1. Incluir `LEFT(error_trace, 1000) AS error_trace` en `frontend/app/api/admin/oficina/route.ts:L58-L64` y añadir `tokens_in`, `tokens_out`, `error_trace` y acordeón `"Ver métricas JSON"` dentro de cada tarjeta de `selectedAgentRuns` en `OficinaClient.tsx`.
  2. Añadir en `action/route.ts` soporte para `action: 'reset_circuit_breaker'` y `trigger: 'autofix_dryrun'` (para probar `watchdog_maintainer` en Modo B dry-run desde la UI sin tocar código), y leer `details_json` de eventos `mode_a_*`/`mode_b_*` para mostrar diagnóstico y botón `"Ver detalle técnico"`.
  3. Verificar abriendo el drawer de `enricher` y `watchdog_maintainer` en `/admin/oficina` y confirmando renderizado de tokens, métricas JSON y `error_trace` en runs fallidos.
- **KPI / Resultado esperado:** Autonomía total del administrador desde `/admin/oficina` para depurar fallos de agentes sin abrir consola SSH.

### [M08-047] Reducir bucle canvas de `OficinaPixelScene` de 60 FPS a 4 FPS con pausa por visibilidad y `prefers-reduced-motion`
- **Prioridad:** `P3` | **Impacto:** `Rendimiento` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [OficinaPixelScene.tsx](file:///home/raul/proyecto_empleo/frontend/app/admin/oficina/OficinaPixelScene.tsx#L72-L226)
- **Situación actual (Evidencia verificada):** En `OficinaPixelScene.tsx:L81-L224`, `requestAnimationFrame(renderFrame)` redibuja desde cero todo el canvas lógico (`880x740` a `dpr=2`, es decir `1760x1480` píxeles: 1.600 baldosas de suelo, 6 cajas de zona, 16 escritorios/avatares y 16 `ctx.measureText()`) **60 veces por segundo**, aunque la animación pixel-art (`tick = Math.floor(t * 4)`, `L83`) solo cambia **4 veces por segundo**. Además, no se detiene cuando la pestaña está oculta ni respeta `@media (prefers-reduced-motion: reduce)`.
- **Propuesta de implementación:**
  1. Limitar el repintado a 4 FPS (p.ej. comprobando `if (nowMs - lastDrawMs < 250) { rafId = requestAnimationFrame(renderFrame); return; }` o solo redibujar cuando cambie `tick`, `agentsRef.current` o `selectedRef.current`).
  2. Detectar `window.matchMedia('(prefers-reduced-motion: reduce)')` para renderizar un frame estático limpio (sin parpadeos de balizas ni `bob`) y pausar el bucle cuando `document.hidden` sea `true`.
  3. Verificar en DevTools Performance que el tiempo de scripting/rendering en la vista Pixel-Art cae >90 % en reposo.
- **KPI / Resultado esperado:** Reducción de >90 % de consumo de CPU/batería en navegador manteniendo exactamente la misma fluidez visual pixel-art de 4 ticks/s.

### [M08-048] Comandos accionables en Telegram Admin (`/help`, `/diagnostico`, `/budgets`, `/quarantine`, `/resolve`) y botones inline en alertas
- **Prioridad:** `P1` | **Impacto:** `UX` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** [messenger.py](file:///home/raul/proyecto_empleo/backend/agents/messenger.py#L200-L425), [messenger.py](file:///home/raul/proyecto_empleo/backend/agents/messenger.py#L610-L641)
- **Situación actual (Evidencia verificada):** `_process_admin_commands` (`messenger.py:L232-L416`) únicamente soporta botones inline `flagged_approve:<id>` / `flagged_reject:<id>` y cuatro comandos slash (`/status`, `/pause <ag>`, `/resume <ag>`, `/run <ag>`). No existe `/help`, ni `/diagnostico` (resumen en vivo vía `server_doctor.run_diagnosis(since='60m')` sin PII), ni `/budgets` (cuotas LLM activas hoy), ni `/quarantine` (listar pendientes para aprobar desde móvil), y las alertas críticas `circuit_breaker_tripped` y `mode_a_pr_opened` se envían como texto plano (`L538-L543, L626-L627`) sin botones inline para reactivar el agente o marcar revisada la incidencia directamente desde Telegram.
- **Propuesta de implementación:**
  1. Añadir comandos `/help`, `/budgets`, `/quarantine` (máx. 5 ítems con inline keyboard), `/diagnostico` (llamando `server_doctor.run_diagnosis` en modo compacto sin trazas largas) y `/resolve <event_id>` en `_process_admin_commands`.
  2. Adjuntar `inline_keyboard` en `_flush_queued_events` / P0 cuando `ev_type == 'circuit_breaker_tripped'` (`[▶️ Reactivar agente] [✓ Revisado]`) y cuando `ev_type in ('mode_a_pr_opened', 'mode_b_proposal_ready')` (`[🔗 Abrir PR]` + `[✓ Marcar revisada]`), procesando los `callback_query` `cb_resume:<agent>` y `ev_resolve:<id>` en `_process_admin_commands`.
  3. Verificar mediante tests unitarios simulando `getUpdates` con `/budgets`, `/diagnostico` y `callback_query` `ev_resolve:42`.
- **KPI / Resultado esperado:** Operación completa de emergencias y revisión de PRs/circuit-breakers en <10 segundos desde Telegram sin necesidad de abrir el navegador.

### [M08-049] Idempotencia de `setup_telegram_topics.py`, enlace directo a `/admin/oficina` y anti-ráfaga P0 en `telegram_admin.py`
- **Prioridad:** `P1` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Hardening`
- **Archivos exactos:** [telegram_admin.py](file:///home/raul/proyecto_empleo/backend/logic/telegram_admin.py#L40-L79), [telegram_admin.py](file:///home/raul/proyecto_empleo/backend/logic/telegram_admin.py#L110-L164), [setup_telegram_topics.py](file:///home/raul/proyecto_empleo/backend/scripts/setup_telegram_topics.py#L151-L189)
- **Situación actual (Evidencia verificada):** En `setup_telegram_topics.py:L151-L164`, el bucle llama incondicionalmente a `createForumTopic` para los 6 temas; si el administrador vuelve a ejecutar el script tras añadir un tema nuevo o verificar el grupo, crea 6 temas duplicados en Telegram sin comprobar si `os.getenv(env_var)` ya tiene un `thread_id` válido al que se pueda enviar un ping de prueba. Por otra parte, en `telegram_admin.py:L110-L163`, `send_telegram_admin_message_with_id` no aplica throttling ni fallback seguro si un `message_thread_id` fue borrado manualmente en el grupo (`HTTP 400: message thread not found`), fallando silenciosamente el envío de alertas P0 en lugar de reintentar en el chat principal o DM.
- **Propuesta de implementación:**
  1. En `setup_telegram_topics.py`, comprobar primero si `os.getenv(env_var)` ya existe y responde vía `sendChatAction` (`typing`, sin ensuciar el hilo con mensajes); solo invocar `createForumTopic` para temas faltantes o inválidos (salvo flag `--recreate`).
  2. En `telegram_admin.py:send_telegram_admin_message_with_id`, si `message_thread_id` está definido y Telegram devuelve `HTTP 400` con `"thread not found"`, reintentar 1 vez sin `message_thread_id` (en `TELEGRAM_ADMIN_ID` DM) para no perder nunca una alerta P0.
  3. Añadir soporte opcional en `resolve_topic_for_agent` para incluir en mensajes P0 un footer compacto con enlace a `https://portalempleoit.com/admin/oficina`.
  4. Verificar con tests unitarios mockeando `HTTP 400 message thread not found` y comprobando el fallback automático al DM.
- **KPI / Resultado esperado:** Cero pérdida de alertas P0 por temas eliminados y configuración 100 % idempotente de topics en Telegram.

### [M08-050] Unificar identidad del bot (`User-Agent` único), consolidar `/bot` vs `/bot-info` y alinear límites legales
- **Prioridad:** `P1` | **Impacto:** `Seguridad/RGPD` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/bot/page.tsx#L1-L96), [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/bot-info/page.tsx#L1-L61), [freshness.py](file:///home/raul/proyecto_empleo/backend/agents/freshness.py#L25-L25), [legal_sources.py](file:///home/raul/proyecto_empleo/backend/agents/legal_sources.py#L180-L180), [legal_content.py](file:///home/raul/proyecto_empleo/backend/agents/legal_content.py#L202-L202), [legal_privacy.py](file:///home/raul/proyecto_empleo/backend/agents/legal_privacy.py#L319-L319)
- **Situación actual (Evidencia verificada):** Existen incoherencias visibles entre los bots declarados al exterior y el código real:
  - `freshness.py:L25` envía `User-Agent: PortalTrabajoIT-Bot/1.0 (+https://portalempleoit.com/bot)`.
  - `legal_sources.py:L180` y `legal_content.py:L202` envían `PortalTrabajoITBot/1.0` (con/sin URL).
  - `legal_privacy.py:L319` usa `PortalLegalPrivacy/1.0` y `sec_perimeter.py:L284` usa `PortalSecPerimeter/1.0`.
  - Existen **dos rutas públicas distintas y solapadas**: `/bot` (`frontend/app/bot/page.tsx`) y `/bot-info` (`frontend/app/bot-info/page.tsx`) con nombres distintos (`PortalTrabajoITBot` vs `PortalEmpleoITBot`), sin `canonical` en `/bot-info`, con emails hardcoded (`bot@portalempleoit.com` y `contacto@portalempleoit.com` en `bot/page.tsx:L82`) fuera de `LEGAL_CONFIG` (regresión respecto al patrón de `ADM-024`), y declarando en `bot/page.tsx:L59` *"extractos descriptivos no superiores a 200 caracteres"* cuando los scrapers y `SOURCES_REGISTRY.md` operan con `<= 280` caracteres.
- **Propuesta de implementación:**
  1. Centralizar en backend un único `DEFAULT_BOT_UA = "PortalTrabajoITBot/1.0 (+https://portalempleoit.com/bot)"` en `backend/logic/tdm.py` (o módulo compartido) e importarlo desde `freshness.py`, `legal_sources.py` y `legal_content.py` (manteniendo `PortalSecPerimeter/1.0` solo si `sec_threatwatch.py:L40` lo filtra explícitamente en Nginx).
  2. Consolidar `/bot-info` mediante redirección permanente `301` (`redirect('/bot')`) o `canonical: '/bot'`, y actualizar `frontend/app/bot/page.tsx` para consumir `LEGAL_CONFIG.email` (y el correo técnico de bot si aplica desde `LEGAL_CONFIG`), corregir el límite de extracto a `<= 280 caracteres` alineado con `SOURCES_REGISTRY.md` y mencionar ambos alias de `User-Agent` para opt-out en `robots.txt`.
  3. Verificar ejecutando `curl -I /bot-info` y comprobando coherencia de `User-Agent` en `freshness.py`, `legal_sources.py`, `legal_content.py` y `/bot`.
- **KPI / Resultado esperado:** Transparencia total RFC 9309 / DSA / Directiva TDM ante webmasters de terceros y cero duplicación SEO entre `/bot` y `/bot-info`.
