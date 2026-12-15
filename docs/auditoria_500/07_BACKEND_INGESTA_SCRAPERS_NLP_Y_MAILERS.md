# Auditoría 07 — Backend Ingesta, Scrapers, NLP y Mailers (`M07-001`..`M07-050`)

- **Alcance:** Scrapers (`backend/scrapers/`, `backend/job_aggregator/`, `backend/scraper_infoempleo.py`, `backend/main.py`, `backend/run_all.py`), lógica NLP/identidad/traducción/HTTP/sluggification (`backend/logic/classifier.py`, `dedup.py`, `job_identity.py`, `salary_parser.py`, `translator.py`, `scraper_http.py`, `slug.py`, `image_generator.py`, `indexnow.py`, `social_sanitize.py`, `tracking.py`), mailers/push/Telegram (`backend/mailer.py`, `send_*.py`, `telegram_*.py`, `templates/`, `email_renderer.py`, `email_transport.py`), generadores editoriales e indexación (`backend/generate_*.py`, `refresh_old_articles.py`, `insert_editorial_articles.py`, `categorize_existing_jobs.py`, `index_new_jobs.py`, `index_now.py`) y endpoints Next.js del pipeline (`frontend/app/api/feeds/`, `fresh-alerts/`, `index-job/`, `indexnow-key/`).
- **Modo:** `AUDIT ONLY` (solo lectura de código fuente).
- **Línea base verificada:** Excluidos los 42 hallazgos cerrados en `TASKS_PROGRESO.md` (`BACK-001`..`BACK-042`) y el post-mortem de `RemoteOK` (`2026-12-06`). Se reportan únicamente brechas nuevas, adopciones parciales verificadas y mejoras estructurales adaptadas al servidor nativo `ecosierraserver` (`i3-7100` 2C/4T, 16 GB RAM, NVMe, MySQL 8, Redis 7, IA coste `0,00 €` vía `FreeLLMRouter`).

---

## Resumen Ejecutivo del Módulo

Tras auditar íntegramente los 56 archivos del bloque (~8.900 líneas), el pipeline de ingesta y difusión dispone ya de salvaguardas base importantes (`is_safe_public_url`, `is_scraping_allowed` TDM fail-closed, `EmailTransportClient` con Resend + SMTP y supresión, `tracking.py` AES-256-GCM y `FreeLLMRouter` en varios generadores). No obstante, se detectan **cinco cuellos de botella transversales** de alto impacto en calidad de datos, conversión, SEO y fiabilidad:

1. **Adopción parcial de resiliencia HTTP y persistencia unificada (`scrapers/*`, `main.py`, `scraper_infoempleo.py`, `pipelines.py`):** 7 de los 8 scrapers aún no utilizan `ScraperHttpClient`, el cliente compartido carece de `Lock` y respeto de `Retry-After`, `save_jobs()` en `main.py` mantiene transacciones largas sin `try/finally` ni rollback por fila, y `scraper_infoempleo.py` omite la puerta `is_it_job()` y la etapa difusa Jaccard.
2. **Brechas en NLP determinista, salarios y deduplicación (`classifier.py`, `salary_parser.py`, `job_identity.py`, `dedup.py`):** Los scrapers dejan `skills_json`, `seniority_level` y `normalized_city` en `NULL` al insertar; `dedup.py` no normaliza sinónimos ES/EN (`Desarrollador` vs `Developer`) ni marcadores de género/modalidad; la consulta Jaccard falla en SQL cuando `work_mode IS NULL` (`work_mode = ''`); `salary_parser.py` rompe con rangos mixtos (`45.000 - 60k`) y omite divisas europeas (`CHF`, `PLN`, `CAD`, `AUD`); e `infer_work_mode()` genera falsos positivos de `hybrid` ante `"hybrid cloud"`.
3. **Traducción técnica frágil y bloqueante (`translator.py`, `main.py`):** El traductor scrapea `translate.google.com/m` sin caché Redis ni fallback a `FreeLLMRouter` (coste `0 €`), bloquea la transacción MySQL en `main.py` con 2 llamadas síncronas por oferta y carece de verificación anti-corrupción de placeholders `PROTTECH*` ni detección de idioma español previo.
4. **Segmentación y deliverability en Mailers/Push/Telegram (`mailer.py`, `send_*.py`, `send_push_notifications.py`, `telegram_bot.py`):** Las búsquedas por `tech_keywords` usan `LIKE '%kw%'` (provocando falsos positivos masivos con `Go`, `AI`, `C`, `R`); `mailer.py` supera los 102 KB (riesgo de clipping en Gmail ocultando el pie LSSI y pixel); `send_instant_featured_alerts.py` ignora `location_pref` y puede spammear múltiples alertas seguidas; `send_push_notifications.py` envía hasta 6 pushes globales seguidos sin tags; y `telegram_bot.py` carece de marca de idempotencia.
5. **Desperdicio de cuota SEO e inflación de métricas editoriales (`index_new_jobs.py`, `generate_*.py`, `feeds/*`, `fresh-alerts`):** `index_new_jobs.py` re-envía a Google Indexing API ofertas de las últimas 9h que ya tenían `google_indexed_at IS NOT NULL`, agotando el límite de 200 URLs/día; `generate_market_report.py` y `generate_trends_post.py` inflan `Java` con `JavaScript` y `Go` con `"código"`/`"luego"`; y los feeds XML Jooble/Talent usan caché local de proceso en lugar de Redis 7.

### Tabla Resumen del Módulo (50 Mejoras)

| Dimensión | Conteo | Distribución |
|---|---:|---|
| **Total de mejoras** | **50** | `M07-001` .. `M07-050` |
| **Por Prioridad** | **50** | `P0`: 7 · `P1`: 27 · `P2`: 15 · `P3`: 1 |
| **Por Esfuerzo** | **50** | `XS (<1h)`: 7 · `S (1-3h)`: 33 · `M (0.5-1d)`: 9 · `L (2-3d)`: 1 · `XL (4d+)`: 0 |
| **Foco principal** | **50** | Scrapers/TDM/Conectores (10) · NLP/Salarios/Clasificación (10) · Dedup/Identidad/Slugs (7) · Traducción (5) · Mailers/Push/Telegram (11) · Editorial/Feeds/Indexación (7) |

---

### [M07-001] Adoptar `ScraperHttpClient` en los 7 scrapers de `backend/scrapers/` y eliminar el reintento manual de `wwr.py`
- **Prioridad:** `P0` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Refactor`
- **Archivos exactos:** [scraper_http.py](file:///home/raul/proyecto_empleo/backend/logic/scraper_http.py#L13-L83), [himalayas.py](file:///home/raul/proyecto_empleo/backend/scrapers/himalayas.py#L15-L25), [jobfluent.py](file:///home/raul/proyecto_empleo/backend/scrapers/jobfluent.py#L10-L21), [pythonorg.py](file:///home/raul/proyecto_empleo/backend/scrapers/pythonorg.py#L10-L21), [remoteok.py](file:///home/raul/proyecto_empleo/backend/scrapers/remoteok.py#L48-L78), [remotive.py](file:///home/raul/proyecto_empleo/backend/scrapers/remotive.py#L9-L20), [workingnomads.py](file:///home/raul/proyecto_empleo/backend/scrapers/workingnomads.py#L8-L21), [wwr.py](file:///home/raul/proyecto_empleo/backend/scrapers/wwr.py#L14-L40)
- **Situación actual (Evidencia verificada):** Aunque `BACK-011` reparó `ScraperHttpClient`, actualmente solo `scraper_infoempleo.py` lo utiliza. Los 7 módulos en `backend/scrapers/` invocan directamente `safe_http_get()` en un único intento (fallando ante cualquier `429` o microcorte `502`/`503`), salvo `wwr.py` que duplica un bucle `for attempt in range(2)` con `time.sleep(1.5)` fijo y tampoco tiene circuit breaker ni jitter. Además `remoteok.py` y `wwr.py` hardcodean un `User-Agent` propio distinto de `DEFAULT_USER_AGENT` en `tdm.py`.
- **Propuesta de implementación:**
  1. Instanciar un `ScraperHttpClient` por módulo/fuente en `himalayas.py`, `jobfluent.py`, `pythonorg.py`, `remoteok.py`, `remotive.py`, `workingnomads.py` y `wwr.py`.
  2. Eliminar el bucle manual `for attempt in range(2)` de `wwr.py` delegando en `client.get(url)` y centralizar `DEFAULT_USER_AGENT` como cabecera principal en `ScraperHttpClient`.
  3. Propagar los errores de `circuit_open` en `remoteok.py` devolviendo un reporte con `status="error"` para que `ScoutAgent` mantenga trazabilidad sin falsos positivos.
  4. Verificar con `backend/venv/bin/pytest backend/tests/test_scrapers.py -v` simulando respuestas `429` y `503` antes de `200`.
- **KPI / Resultado esperado:** Reducción de fallos transitorios de ingesta por rate-limit o microcortes de red en >80 % y eliminación de código duplicado de red entre scrapers.

### [M07-002] Hacer thread-safe `ScraperHttpClient`, respetar cabecera `Retry-After` y soportar validación condicional HTTP (`ETag` / `Last-Modified`)
- **Prioridad:** `P1` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Hardening`
- **Archivos exactos:** [scraper_http.py](file:///home/raul/proyecto_empleo/backend/logic/scraper_http.py#L19-L83)
- **Situación actual (Evidencia verificada):** En `ScraperHttpClient`, los atributos `consecutive_failures` y `circuit_open_until` se leen y mutan sin `threading.Lock()`, lo cual introduce condición de carrera si el cliente se comparte entre hilos. En el bucle de reintentos (`L59-L79`), ante `429` o `503` se calcula un backoff exponencial fijo (`0.8 * 2^(attempt-1)`) sin leer la cabecera `Retry-After` del servidor remoto. Tampoco soporta cabeceras `If-None-Match` / `If-Modified-Since` para evitar descargar y parsear feeds RSS/JSON sin cambios (p.ej. `pythonorg.py`, `wwr.py`, `himalayas.py`).
- **Propuesta de implementación:**
  1. Proteger la lectura/escritura del estado del circuit breaker con `self._lock = threading.Lock()`.
  2. Añadir un parser `_parse_retry_after(resp.headers.get("Retry-After"))` (entero en segundos, acotado a `min(60.0, max(1.0, val))`) cuando el código sea `429` o `503`.
  3. Añadir soporte opcional de caché condicional en memoria/Redis (`etag:{url_hash}`, `last_mod:{url_hash}`) enviando `If-None-Match` / `If-Modified-Since` y devolviendo `304 Not Modified` para cortocircuitar parseo redundante en scrapers periódicos.
  4. Verificar mediante test unitario en `backend/tests/test_core.py` con respuestas mock `429` + `Retry-After: 2` y `304`.
- **KPI / Resultado esperado:** Menor consumo de CPU/red en `ecosierraserver` y cumplimiento estricto de políticas de *rate-limiting* de feeds externos evitando bloqueos de IP.

### [M07-003] Aislar fallos por oferta con `try/finally` y rollback parcial en `main.py:save_jobs()`, usando `sources_registry.py`
- **Prioridad:** `P1` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [main.py](file:///home/raul/proyecto_empleo/backend/main.py#L35-L188), [sources_registry.py](file:///home/raul/proyecto_empleo/backend/logic/sources_registry.py#L3-L95)
- **Situación actual (Evidencia verificada):** En `main.py`, `save_jobs()` abre la conexión MySQL (`L46`) y no tiene bloque `try/finally`, por lo que cualquier excepción no capturada durante el bucle de ofertas (`L64-L182`) o en el `INSERT` deja la conexión abierta sin `close()` y descarta TODO el lote de ofertas acumuladas porque `conn.commit()` solo se ejecuta al final (`L184`). Además, la detección de fuentes internacionales usa una lista hardcoded (`L129`: `['weworkremotely', 'remotive', ...]`) desconectada de `sources_registry.py`.
- **Propuesta de implementación:**
  1. Envolver `save_jobs()` en `try/finally` garantizando el cierre de `cursor` y `conn`.
  2. Envolver la inserción de cada oferta individual en `try/except` con `conn.rollback()` puntual (o `SAVEPOINT` / commit cada 20 ofertas) para que un error de longitud/encoding en una fila no haga perder el resto del feed.
  3. Sustituir la lista hardcoded de `L129` por metadatos explícitos en `SOURCES_REGISTRY` (`is_international: True`, `geo_scope`).
  4. Verificar con test de inserción en `test_scrapers.py` inyectando 1 oferta con `title=None` o fallo SQL entre 2 ofertas válidas.
- **KPI / Resultado esperado:** Cero fugas de conexiones MySQL y recuperación del 98–100 % de ofertas válidas ante errores puntuales de datos malformados.

### [M07-004] Unificar atribución `[Fuente: ...]` y redacción RGPD de emails PII en `remotive.py`, `workingnomads.py`, `wwr.py` y `jobfluent.py`
- **Prioridad:** `P1` | **Impacto:** `Seguridad/RGPD` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Hardening`
- **Archivos exactos:** [remotive.py](file:///home/raul/proyecto_empleo/backend/scrapers/remotive.py#L32-L47), [workingnomads.py](file:///home/raul/proyecto_empleo/backend/scrapers/workingnomads.py#L48-L62), [wwr.py](file:///home/raul/proyecto_empleo/backend/scrapers/wwr.py#L63-L91), [jobfluent.py](file:///home/raul/proyecto_empleo/backend/scrapers/jobfluent.py#L56-L63), [remoteok.py](file:///home/raul/proyecto_empleo/backend/scrapers/remoteok.py#L117-L125)
- **Situación actual (Evidencia verificada):** Mientras `remoteok.py`, `himalayas.py`, `pythonorg.py`, `job_spider.py` y `scraper_infoempleo.py` anteponen el prefijo `[Fuente: X]` y `remoteok.py` además enmascara emails con `_EMAIL_RE.sub("[contacto en oferta]", ...)`, los scrapers `remotive.py`, `workingnomads.py`, `wwr.py` y `jobfluent.py` llaman a `truncate_snippet()` sin prefijo de fuente ni redacción de correos electrónicos o teléfonos que pudieran aparecer en los primeros 200 caracteres de la descripción, incumpliendo de forma parcial la homogeneidad de `SOURCES_REGISTRY.md` y el principio de minimización RGPD (Art. 5.1.c).
- **Propuesta de implementación:**
  1. Crear una función compartida `format_source_snippet(source_key: str, raw_html: str, fallback: str) -> str` en `backend/logic/tdm.py` (o `logic/scraper_http.py`) que consulte `get_source_policy(source_key)` para aplicar `max_snippet_chars`, limpiar HTML con `truncate_snippet()`, redactar emails/teléfonos PII y prefijar `[Fuente: {policy['name_short']}]`.
  2. Migrar todos los scrapers de `backend/scrapers/` para utilizar este helper único.
  3. Verificar mediante tests en `test_scrapers.py` que todo snippet generado por cualquiera de los 7 scrapers contiene `[Fuente: ...]`, <=280 chars y ningún correo en claro.
- **KPI / Resultado esperado:** 100 % de paridad en atribución *sui generis* entre fuentes y eliminación de fugas accidentales de PII de reclutadores en snippets públicos.

### [M07-005] Ampliar cobertura IT en `remotive.py` e ingesta incremental con ventana de antigüedad (`pubDate` <= 30 días) en `himalayas.py`, `wwr.py` y `pythonorg.py`
- **Prioridad:** `P1` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Optimización`
- **Archivos exactos:** [remotive.py](file:///home/raul/proyecto_empleo/backend/scrapers/remotive.py#L7-L38), [himalayas.py](file:///home/raul/proyecto_empleo/backend/scrapers/himalayas.py#L13-L65), [wwr.py](file:///home/raul/proyecto_empleo/backend/scrapers/wwr.py#L46-L83), [pythonorg.py](file:///home/raul/proyecto_empleo/backend/scrapers/pythonorg.py#L27-L64)
- **Situación actual (Evidencia verificada):** `remotive.py` consulta únicamente `?category=software-dev&limit=50`, dejando fuera las categorías oficiales de Remotive `data`, `devops` y `qa` (que contienen ofertas Cloud, Data Engineer y QA compatibles con nuestras categorías). Por su parte, `himalayas.py` pide siempre `?limit=50` fijo sin `offset`, y ni `himalayas.py`, `wwr.py`, `pythonorg.py` ni `remotive.py` evalúan la fecha de publicación (`pubDate` / `publication_date` / `pubDate` RSS) para descartar vacantes con >30 días de antigüedad (evitando ingerir ofertas caducadas en origen que pronto serán purgadas).
- **Propuesta de implementación:**
  1. En `remotive.py`, consultar las categorías IT (`software-dev`, `data`, `devops`, `qa`) o la API general filtrando con `is_it_job()` y deduplicando por `id`/`url` en memoria.
  2. Añadir helper `is_recent_pubdate(raw_date, max_days=30)` en `logic/job_identity.py` (usando `email.utils.parsedate_to_datetime` / `datetime.fromisoformat`) y aplicarlo en `himalayas.py`, `remotive.py`, `wwr.py` y `pythonorg.py`.
  3. En `himalayas.py`, paginar hasta `offset=100` (máximo 2 páginas) mientras todas las ofertas de la página 1 tengan <30 días.
  4. Verificar con test unitario sobre fechas RSS/ISO antiguas (>35 días) y recientes.
- **KPI / Resultado esperado:** +25–40 % de volumen útil en categorías `Data & AI`, `Cloud & DevOps` y `QA`, reduciendo la tasa de ofertas muertas en origen.

### [M07-006] Parada temprana (early-stop) en paginación de `job_spider.py` y extracción estructurada de modalidad en Tecnoempleo
- **Prioridad:** `P1` | **Impacto:** `Rendimiento` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [job_spider.py](file:///home/raul/proyecto_empleo/backend/job_aggregator/spiders/job_spider.py#L29-L145)
- **Situación actual (Evidencia verificada):** `start_requests()` en `job_spider.py` encola de golpe todas las páginas `1..TECNOEMPLEO_MAX_PAGES` (8 por defecto, hasta 20), incluso si desde la página 2 todas las vacantes ya constan en BD, malgastando ancho de banda y `DOWNLOAD_DELAY=3s` por página. Además, la extracción de modalidad depende del heurístico posterior sobre `location`, ignorando los badges explícitos de teletrabajo/híbrido/presencial presentes en la tarjeta HTML de Tecnoempleo.
- **Propuesta de implementación:**
  1. Cambiar `start_requests()` para solicitar inicialmente la página 1 y encadenar `pagina={i+1}` desde `parse()` únicamente si `i < max_pages` y al menos una URL de la página actual no existe aún en BD (o en set Redis `seen:tecnoempleo:urls`).
  2. Extraer badges de modalidad/jornada del contenedor en `job_spider.py` y pasar `work_mode` en el diccionario del ítem hacia `PostgresPipeline`.
  3. Verificar ejecutando `scrapy crawl job_spider` en modo `--dry-run` o test en `backend/tests/test_job_spider.py`.
- **KPI / Resultado esperado:** Reducción del 50–70 % en peticiones HTTP y tiempo de ejecución de `job_spider` en ciclos incrementales diarios.

### [M07-007] Blindar parsing XML y división de título/empresa multi-coma en `scrapers/pythonorg.py`
- **Prioridad:** `P2` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [pythonorg.py](file:///home/raul/proyecto_empleo/backend/scrapers/pythonorg.py#L28-L51)
- **Situación actual (Evidencia verificada):** En las líneas 29, 47 y 50, `pythonorg.py` accede directamente a `item.find('title').text`, `item.find('link').text` y `item.find('description').text` sin comprobar si `find()` devuelve `None` (a diferencia de `wwr.py#L48-L50`), lo que provoca `AttributeError` ante elementos incompletos. Asimismo, `title_raw.split(',')` (`L34`) asigna como `company` el último segmento tras una coma, de forma que títulos como `"Senior Python Developer, Remote, Europe"` terminan guardando `company="Europe"`.
- **Propuesta de implementación:**
  1. Usar `item.findtext('title') or ''`, `item.findtext('link') or ''` y `item.findtext('description') or ''`.
  2. Si el último segmento tras `,` coincide con términos geográficos/modalidad (`Remote`, `Europe`, `Spain`, `Worldwide`, `Hybrid`), retroceder al segmento anterior o mantener `company = "Python.org Partner"` si no hay nombre empresarial claro.
  3. Añadir caso de prueba en `backend/tests/test_scrapers.py`.
- **KPI / Resultado esperado:** Cero excepciones por nodos XML nulos y eliminación de nombres de países/ciudades guardados como empresa en Python.org.

### [M07-008] Nuevo conector TDM-compliant parametrizado para APIs públicas de ATS (Greenhouse, Lever y Ashby) en empresas tech España/EMEA
- **Prioridad:** `P1` | **Impacto:** `Ingresos B2B/B2C` | **Esfuerzo:** `L (2-3d)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** [main.py](file:///home/raul/proyecto_empleo/backend/main.py#L190-L205), [sources_registry.py](file:///home/raul/proyecto_empleo/backend/logic/sources_registry.py#L3-L95)
- **Situación actual (Evidencia verificada):** La ingesta actual depende de 9 fuentes agregadoras generales (`main.py` + `job_spider.py` + `scraper_infoempleo.py`), lo que limita el volumen de vacantes exclusivas en España/EMEA de empresas producto de primer nivel (ej. *Cabify, Factorial, TravelPerk, Preply, Holded, Sequel, Clarity AI*) que exponen sus ofertas mediante APIs JSON públicas y abiertas de ATS (`boards-api.greenhouse.io/v1/boards/{slug}/jobs`, `api.lever.co/v0/postings/{slug}`, `api.ashbyhq.com/posting-api/job-board/{slug}`).
- **Propuesta de implementación:**
  1. Crear `backend/scrapers/ats_boards.py` con una lista curada y configurable de tableros públicos verificados (`sources_registry.py`, `legal_basis="direct_company_ats_api"`), respetando `is_scraping_allowed()`, `safe_http_get()` y `ScraperHttpClient`.
  2. Filtrar estrictamente por `is_it_job()` + `is_eligible_eu_location()` (priorizando sede/remoto en España/EU), truncando `description_snippet` a 240 chars con `[Fuente: {Empresa} Careers]` y enlace directo a la vacante oficial de la empresa.
  3. Integrar `get_ats_board_jobs` en `main.py` con rotación o caché ETag por empresa para mantener el tiempo total de ingesta bajo 30s.
  4. Verificar con test mockeando payloads reales de Greenhouse/Lever/Ashby en `test_scrapers.py`.
- **KPI / Resultado esperado:** Incremento estimado de +150–300 vacantes tech de alta calidad en España/Remoto-EU con enlace directo sin intermediarios, mejorando retención y tráfico orgánico long-tail por empresa.

### [M07-009] Normalización canónica de `url_source` (eliminación de UTMs/tracking) y caché DNS SSRF en `pipelines.py`
- **Prioridad:** `P2` | **Impacto:** `Rendimiento` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [pipelines.py](file:///home/raul/proyecto_empleo/backend/job_aggregator/pipelines.py#L52-L80), [main.py](file:///home/raul/proyecto_empleo/backend/main.py#L63-L85), [job_identity.py](file:///home/raul/proyecto_empleo/backend/logic/job_identity.py#L1-L35)
- **Situación actual (Evidencia verificada):** En `pipelines.py#L53`, `is_safe_public_url(url_source, resolve_dns=True)` se ejecuta en cada ítem sin caché por host (a diferencia de `main.py#L63-L77` que sí mantiene `safe_host_cache`), provocando resoluciones DNS bloqueantes repetidas dentro del reactor de Scrapy. Además, ninguno de los tres ingestores (`main.py`, `pipelines.py`, `scraper_infoempleo.py`) elimina parámetros de seguimiento (`utm_source`, `utm_medium`, `utm_campaign`, `ref`, `fbclid`, fragmentos `#`) antes de comprobar `WHERE url_source = %s`.
- **Propuesta de implementación:**
  1. Añadir `normalize_source_url(url: str) -> str` en `logic/job_identity.py` eliminando parámetros `utm_*`, `fbclid`, `gclid`, `mc_*` y fragmentos `#`, preservando parámetros funcionales (`?job=`, `?id=`, `?gh_jid=`).
  2. Añadir un caché `dict[str, bool]` por `(scheme, netloc)` en `PostgresPipeline` (o LRU cache con TTL en `ssrf.py`) para evitar resolver `tecnoempleo.com` 200 veces por ejecución.
  3. Verificar en `test_job_spider.py` y `test_core.py`.
- **KPI / Resultado esperado:** Reducción de latencia DNS en `PostgresPipeline` y prevención de duplicados cuando un feed añade parámetros `utm_*` dinámicos a la misma URL.

### [M07-010] Desacoplar migraciones DDL de `run_all.py` y modularizar fases con timeouts diferenciados
- **Prioridad:** `P2` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Refactor`
- **Archivos exactos:** [run_all.py](file:///home/raul/proyecto_empleo/backend/run_all.py#L42-L265)
- **Situación actual (Evidencia verificada):** `run_all.py` ejecuta `consolidate_production_schema.py` al inicio de CADA ejecución (`L62-L63`), lanzando decenas de `SHOW COLUMNS`/`SHOW INDEX` en MySQL aunque el esquema no haya cambiado. Además encadena secuencialmente 18 subprocesos bajo un timeout por defecto de `180s` (`L42`), donde un paso lento en generación editorial o correo puede agotar el timeout o retrasar `send_streak_reminder.py` (`L244`) y `send_saved_jobs_reminder.py` (`L250`).
- **Propuesta de implementación:**
  1. Añadir soporte de argumentos `--phase [all|ingest|notify|editorial]` y `--migrate` en `run_all.py`, ejecutando `consolidate_production_schema.py` solo con `--migrate` o cuando cambie el hash SHA-256 de `consolidate_production_schema.py` guardado en `get_runtime_dir("locks")`.
  2. Ajustar timeouts explícitos por fase (p.ej. `300s` para mailers masivos, `120s` para Telegram/IndexNow) y registrar duración por paso en stdout.
  3. Verificar con `python3 backend/run_all.py --help` y prueba de sintaxis/dry-run.
- **KPI / Resultado esperado:** Menor carga innecesaria de metadata MySQL en cada ciclo de `run_all.py` y ejecución más predecible sin timeouts cruzados entre ingesta, alertas y contenido.

---

### [M07-011] Poblar `skills_json`, `seniority_level` y `normalized_city` de forma determinista (`0 €`) durante la ingesta
- **Prioridad:** `P0` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** [main.py](file:///home/raul/proyecto_empleo/backend/main.py#L161-L181), [pipelines.py](file:///home/raul/proyecto_empleo/backend/job_aggregator/pipelines.py#L123-L153), [scraper_infoempleo.py](file:///home/raul/proyecto_empleo/backend/scraper_infoempleo.py#L122-L139), [classifier.py](file:///home/raul/proyecto_empleo/backend/logic/classifier.py#L77-L252)
- **Situación actual (Evidencia verificada):** Las columnas `skills_json`, `seniority_level` y `normalized_city` existen e incluso están indexadas en `jobs` (`consolidate_production_schema.py#L606-L608,L1119-L1120`), pero ninguno de los tres pipelines de ingesta (`main.py`, `pipelines.py`, `scraper_infoempleo.py`) las rellena al hacer `INSERT`. Como resultado, toda oferta recién ingerida nace con esos tres campos en `NULL` hasta que pasa el agente asíncrono, degradando los filtros por seniority/ciudad/skills, las alertas inmediatas y las landings pSEO.
- **Propuesta de implementación:**
  1. Implementar en `backend/logic/classifier.py` (o `job_identity.py`) extractores deterministas de coste `0 €` con regex precompiladas (<1 ms/oferta):
     - `extract_skills(title, desc) -> list[str]` (taxonomía canónica de ~60 skills: `React`, `Python`, `TypeScript`, `AWS`, `Kubernetes`, `PostgreSQL`, etc.).
     - `infer_seniority(title, desc) -> str | None` (`junior`, `mid`, `senior`, `lead`, coincidiendo con el `ENUM` de `jobs.seniority_level`).
     - `normalize_city(location) -> str | None` (`Madrid`, `Barcelona`, `Valencia`, `Remoto`, etc.).
  2. Incluir `skills_json`, `seniority_level` y `normalized_city` en los `INSERT INTO jobs` de `main.py`, `pipelines.py` y `scraper_infoempleo.py`.
  3. Verificar con tests unitarios de extracción y comprobando `SELECT COUNT(*) FROM jobs WHERE skills_json IS NOT NULL` tras una ingesta.
- **KPI / Resultado esperado:** 100 % de ofertas nuevas indexables por skill, seniority y ciudad desde el segundo 0 tras la ingesta, sin esperar ciclos de LLM ni gastar tokens.

### [M07-012] Corregir límites de palabra para `C#`/`Go`/`Rust` y ampliar cobertura de `is_it_job()` y `_score_categories()` en `classifier.py`
- **Prioridad:** `P1` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [classifier.py](file:///home/raul/proyecto_empleo/backend/logic/classifier.py#L16-L252)
- **Situación actual (Evidencia verificada):** En `_score_categories()` (`L114`), la regla `r'\bc#'` carece de frontera final (`\b` no coincide después de `#`), pudiendo emparejar variantes mal delimitadas, y `r'\bgo\s+(?:developer|engineer|backend|software)\b'` (`L112`) ignora títulos frecuentes como `"Senior Go Engineer"` o `"Go / Rust Developer"`. Por otro lado, `_STRONG_IT_TITLE_RE` (`L16-L27`) omite roles legítimos de tecnología como `SDET`, `QA Automation`, `Tech Lead`, `Staff Engineer`, `Engineering Manager`, `Database Administrator / DBA`, `Product Designer / UX`, `Scrum Master`, `SAP / Salesforce Developer` o `Solutions Architect`, provocando rechazos o caída en `'Otros'`.
- **Propuesta de implementación:**
  1. Sustituir patrones con símbolos por lookarounds seguros: `r'(?<![\w#])c#(?![\w#])'`, `r'(?<![\w+])c\+\+(?![\w+])'`, `r'(?<![\w.])\.net\b'`, y ampliar Go a `r'\bgo\b(?=\s*(?:/|developer|engineer|backend|software|programmer))'`.
  2. Ampliar `_STRONG_IT_TITLE_RE` con `sdet`, `qa automation`, `tech lead`, `staff engineer`, `principal engineer`, `engineering manager`, `solutions architect`, `dba`, `scrum master`, `ux/ui designer`, `product designer`, `salesforce`, `sap abap`.
  3. Añadir reglas de puntuación para `QA` / `Security` / `ERP` en `_score_categories()` (asignando a las categorías existentes o evitando que `Technical Product Manager` / `Security Analyst` caigan en `Otros`).
  4. Verificar con batería de títulos reales y adversariales en `backend/tests/test_core.py`.
- **KPI / Resultado esperado:** Reducción del porcentaje de ofertas IT clasificadas como `'Otros'` por debajo del 8 % y eliminación de falsos negativos en perfiles Senior/Lead/QA.

### [M07-013] Refinar `is_eligible_eu_location()` para evitar falsos rechazos por sede US en descripción y filtrar restricciones `UK only`/`Germany only`/husos US
- **Prioridad:** `P1` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [classifier.py](file:///home/raul/proyecto_empleo/backend/logic/classifier.py#L29-L74)
- **Situación actual (Evidencia verificada):** `is_eligible_eu_location()` concatena `location + title + description` en `combined` (`L65`) y rechaza si encuentra `united states` en cualquier parte del texto (`L31, L66`). Esto descarta ofertas 100 % válidas para España/EMEA cuya descripción empieza con *"Headquartered in the United States, our distributed team hires across Europe..."*. A la inversa, no excluye restricciones geográficas incompatibles con residentes en España como `"UK only"`, `"United Kingdom only"`, `"Germany only"`, `"France only"`, `"Poland only"`, ni `"EST/PST hours only"` cuando no hay mención a CET/EMEA.
- **Propuesta de implementación:**
  1. Separar la evaluación: `united states` sin `only` solo debe rechazar cuando aparece en `location` o `title`, mientras en `description` debe requerir patrones de restricción explícita (`us only`, `must be based in the us`, `us work authorization`, `no visa sponsorship outside us`) y no haber override explícito de `europe`/`emea`/`spain`/`worldwide` en `location`.
  2. Añadir exclusión para países únicos no-ES (`uk only`, `united kingdom only`, `germany only`, `deutschland only`, `france only`, `australia only`) y husos horarios americanos exclusivos (`est/pst only`, `americas timezone only`) cuando `location` no sea explícitamente `Spain`/`España`.
  3. Verificar con casos positivos/negativos reales de Remotive/Himalayas/WWR en `test_scrapers.py`.
- **KPI / Resultado esperado:** Mayor precisión geográfica (+10–15 % de recuperación de vacantes remotas EMEA válidas y menor ruido de ofertas restringidas a UK/DE/US-timezone).

### [M07-014] Corregir `parse_salary()` ante rangos mixtos (`45.000 - 60k`), tarifa semanal (`/week`) y divisas `CHF`/`CAD`/`AUD`/`PLN`
- **Prioridad:** `P1` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [salary_parser.py](file:///home/raul/proyecto_empleo/backend/logic/salary_parser.py#L3-L116)
- **Situación actual (Evidencia verificada):**
  1. En `L36-L41`, `expanded_for_ranges` añade `k` al primer número si el segundo lleva `k`, pero en `"45.000 - 60k"` convierte `45.000` en `45.000k` = `45.000.000`, que luego supera el límite de `500000` (`L98`) y devuelve `(None, None)`.
  2. En `L59-L62`, cualquier número `< 6000` sin `k` se multiplica por 12 (`is_monthly`), lo que convierte una tarifa semanal (`"800 USD/week"`) en `9.600` en vez de `41.600`, o un rango anómalo `"45 - 60 EUR"` (donde el reclutador olvidó la `k`) en `540 - 720`.
  3. En `L44-L48`, solo se detectan `EUR`, `USD` y `GBP`; ofertas remotas europeas publicadas en `CHF` (Suiza), `PLN` (Polonia), `CAD` o `AUD` quedan etiquetadas erróneamente como `EUR`.
- **Propuesta de implementación:**
  1. Restringir la propagación del sufijo `k` (`L37`) a números de 1–3 dígitos (`\b\d{1,3}(?:[.,]\d{1,2})?\b`, excluyendo valores con 3 dígitos decimales de miles como `45.000`).
  2. Añadir detección explícita de `is_weekly` (`/week`, `per week`, `semanal` -> `* 52`) y regla heurística para rangos `[15..250]` sin unidad temporal ni `/mes` (tratar como `k` si `>= 18` o descartar si ambiguo).
  3. Ampliar `FX_TO_EUR` con `CHF`, `CAD`, `AUD`, `PLN`, `SEK` y su detección textual en `parse_salary()`.
  4. Añadir tests de regresión en `backend/tests/test_translation_and_salary.py`.
- **KPI / Resultado esperado:** Cero pérdida de rangos mixtos (`45.000 - 60k`) y eliminación de sesgos salariales en la calculadora `/salarios` por divisas no detectadas.

### [M07-015] Ampliar `extract_salary_from_text()` para importes sin separador de miles, guion largo (`–`) y divisa prefijada
- **Prioridad:** `P1` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [salary_parser.py](file:///home/raul/proyecto_empleo/backend/logic/salary_parser.py#L118-L151)
- **Situación actual (Evidencia verificada):** Las 5 expresiones regulares de `extract_salary_from_text()` exigen punto/coma de miles (`\d{2,3}[.,]\d{3}` en `L137, L140, L141` y `\d{1}[.,]\d{3}` en `L139`), por lo que ignoran por completo snippets frecuentes como `"Salario: 40000 - 50000 EUR"`, `"45000€ brutos"`, `"2500€/mes"` o `"€45k–60k"` (guion largo `–` o símbolo monetario delante del número).
- **Propuesta de implementación:**
  1. Incluir patrones con símbolo prefijado (`(?:€|\$|£)\s*\d{2,3}(?:[.,]\d{3}|k)`) y números enteros de 5–6 dígitos sin separador (`\b[1-9]\d{4,5}\b`) únicamente cuando vayan acompañados de moneda o término salarial (`€`, `eur`, `usd`, `brutos`, `anuales`, `salary`, `comp`).
  2. Soportar separadores de rango `[-–—]` además de `a|to|y|hasta`.
  3. Validar que no capture cifras no salariales (ej. `"100.000 usuarios"`, `"50.000 requests/s"`).
  4. Verificar con casos reales de Tecnoempleo/Remotive/Himalayas en `test_translation_and_salary.py`.
- **KPI / Resultado esperado:** Aumento estimado del 15–25 % en cobertura de ofertas con salario estructurado (`salary_min`/`salary_max`) sin costes LLM.

### [M07-016] Extraer requisitos de idioma (`english_level`) y visado/permiso (`visa_sponsorship`) antes de truncar snippets
- **Prioridad:** `P1` | **Impacto:** `UX` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** [job_identity.py](file:///home/raul/proyecto_empleo/backend/logic/job_identity.py#L1-L35), [himalayas.py](file:///home/raul/proyecto_empleo/backend/scrapers/himalayas.py#L58-L84), [remotive.py](file:///home/raul/proyecto_empleo/backend/scrapers/remotive.py#L32-L47), [wwr.py](file:///home/raul/proyecto_empleo/backend/scrapers/wwr.py#L63-L91), [consolidate_production_schema.py](file:///home/raul/proyecto_empleo/backend/consolidate_production_schema.py#L603-L609)
- **Situación actual (Evidencia verificada):** En los scrapers internacionales (`himalayas.py`, `remotive.py`, `wwr.py`, `remoteok.py`, `workingnomads.py`), la descripción completa se trunca a `200` caracteres (`truncate_snippet`), perdiendo información crucial sobre si el puesto exige inglés fluido/C1, español nativo o si ofrece *visa sponsorship* / requiere permiso de trabajo UE. Actualmente no existe extracción determinista ni columnas estructuradas en `jobs` para estas señales.
- **Propuesta de implementación:**
  1. Añadir de forma aditiva e idempotente en `consolidate_production_schema.py` las columnas `english_level ENUM('none','basic','b2','c1_fluent') NULL` y `visa_sponsorship BOOLEAN NULL` en `jobs`.
  2. Implementar `extract_language_and_visa(title, raw_html) -> tuple[str | None, bool | None]` en `logic/job_identity.py` evaluando la descripción completa antes de truncar el snippet (sin almacenar la descripción completa, respetando `SOURCES_REGISTRY.md`).
  3. Propagar ambos campos en los dicts de scrapers y en el `INSERT` de `main.py` / `pipelines.py`.
  4. Verificar con tests sobre descripciones reales y comprobar el esquema idempotente.
- **KPI / Resultado esperado:** Diferenciación clave de UX frente a otros portales en España: filtrado futuro por nivel de inglés y visado, elevando el CTR de postulación cualificada.

### [M07-017] Corregir falsos positivos de `hybrid` en `infer_work_mode()` ante `"hybrid cloud"` / `"modelo híbrido"`
- **Prioridad:** `P2` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [job_identity.py](file:///home/raul/proyecto_empleo/backend/logic/job_identity.py#L9-L35)
- **Situación actual (Evidencia verificada):** `infer_work_mode()` evalúa `_HYBRID_RE` (`\b(h[ií]brid[oa]|hybrid)\b`) sobre `title + location + description[:600]` con prioridad absoluta sobre `_REMOTE_RE` (`L28-L32`). Por tanto, cualquier vacante 100 % remota que mencione en su introducción `"hybrid cloud"`, `"hybrid mobile app"`, `"hybrid database"` o `"trabajo en remoto o híbrido"` queda clasificada automáticamente como `hybrid` en lugar de `remote`.
- **Propuesta de implementación:**
  1. Evaluar primero `location` y `title` de forma aislada antes de inspeccionar `description`: si `location` indica explícitamente `"remoto"` / `"teletrabajo"` / `"remote"` (sin `"híbrido"`/`"hybrid"` en `location` ni `title`), devolver `'remote'`.
  2. Al inspeccionar `description[:600]`, excluir falsos contextos técnicos (`hybrid\s+(?:cloud|app|mobile|architecture|model|infra|data)`).
  3. Añadir casos de prueba en `backend/tests/test_core.py`.
- **KPI / Resultado esperado:** Eliminación de ofertas 100 % remotas mal etiquetadas como `hybrid`, mejorando la precisión del filtro `Remoto` y del canal Telegram Remoto.

### [M07-018] Centralizar `normalize_location()` en `job_identity.py` con alias españoles completos (`Donostia`, `A Coruña`, `Palma`)
- **Prioridad:** `P2` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Refactor`
- **Archivos exactos:** [job_identity.py](file:///home/raul/proyecto_empleo/backend/logic/job_identity.py#L1-L35), [remoteok.py](file:///home/raul/proyecto_empleo/backend/scrapers/remoteok.py#L29-L42), [job_spider.py](file:///home/raul/proyecto_empleo/backend/job_aggregator/spiders/job_spider.py#L102-L133), [workingnomads.py](file:///home/raul/proyecto_empleo/backend/scrapers/workingnomads.py#L51-L54)
- **Situación actual (Evidencia verificada):** La normalización de ciudades está fragmentada y es incoherente: `remoteok.py` solo mapea 6 ciudades; `job_spider.py` usa una lista hardcoded de 51 términos sin alias bilingües (`Donostia` vs `San Sebastián`, `Vitoria-Gasteiz`, `Palma de Mallorca`) ni extracción de ciudad cuando el texto tiene <=60 chars (p.ej. `"Madrid / Remoto"` o `"28001 Madrid"` queda sin normalizar); y `workingnomads.py` colapsa cualquier ciudad española a `"España"`.
- **Propuesta de implementación:**
  1. Crear `normalize_city(raw_location: str) -> str | None` y `format_display_location(raw_location: str) -> str` en `logic/job_identity.py` con un mapa canónico de provincias/hubs españoles y sus alias sin acentos.
  2. Reutilizarlo en `remoteok.py`, `job_spider.py`, `workingnomads.py`, `main.py` y `scraper_infoempleo.py`.
  3. Verificar con casos de prueba (`"San Sebastian"`, `"Donostia"`, `"Coruña"`, `"Madrid (Híbrido)"`).
- **KPI / Resultado esperado:** Coherencia total de facetas geográficas en el buscador y en las páginas pSEO `/trabajos-en-[ciudad]`.

### [M07-019] Detección NLP de tipo de contrato (`freelance`, `internship`, `part_time`) y filtro anti-spam de academias/bootcamps
- **Prioridad:** `P2` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** [classifier.py](file:///home/raul/proyecto_empleo/backend/logic/classifier.py#L3-L252), [consolidate_production_schema.py](file:///home/raul/proyecto_empleo/backend/consolidate_production_schema.py#L618-L625)
- **Situación actual (Evidencia verificada):** Aunque `seo_category_metrics` contempla rutas `junior_tech` y `freelance_tech` (`consolidate_production_schema.py#L618`), `classifier.py` no extrae el tipo de contrato (`freelance / autónomo / B2B`, `prácticas / beca / intern`, `indefinido`, `part-time`). Además, `is_it_job()` no bloquea anuncios encubiertos de formación o captación comercial (*"Aprende Python y te buscamos empleo"*, *"Bootcamp con compromiso..."*) que ocasionalmente se cuelan en feeds generales.
- **Propuesta de implementación:**
  1. Añadir columna aditiva `contract_type ENUM('fulltime','freelance','internship','part_time') NULL` en `consolidate_production_schema.py`.
  2. Implementar `infer_contract_type(title, desc)` y reglas negativas en `_NON_IT_TITLE_BLACKLIST_RE` / `is_it_job()` para descartar anuncios formativos sin oferta real de empleo.
  3. Verificar con tests en `test_core.py` y `test_migrations.py`.
- **KPI / Resultado esperado:** Habilitación de filtros reales para `Freelance / B2B` y `Prácticas / Junior`, y mayor limpieza del catálogo frente a spam formativo.

### [M07-020] Optimizar `categorize_existing_jobs.py` con `--active-only` y `--backfill-nlp` para reclasificación incremental
- **Prioridad:** `P2` | **Impacto:** `Rendimiento` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [categorize_existing_jobs.py](file:///home/raul/proyecto_empleo/backend/categorize_existing_jobs.py#L21-L64)
- **Situación actual (Evidencia verificada):** `categorize_existing_jobs.py` consulta `SELECT id, title, description_snippet FROM jobs WHERE category = 'Otros'` sin filtrar por `is_active = TRUE` (`L23-L27`), cargando en memoria todas las vacantes históricas expiradas de la tabla y sin permitir recalibrar ofertas activas cuando se mejoran las reglas de `classifier.py`, ni rellenar `skills_json` / `seniority_level` / `normalized_city`.
- **Propuesta de implementación:**
  1. Añadir argumentos CLI (`argparse`): `--active-only` (por defecto `True`), `--all` (re-evalúa también ofertas no-'Otros' cuando cambian reglas) y `--backfill-nlp` (rellena `skills_json`, `seniority_level`, `work_mode` y `normalized_city` donde sean `NULL`).
  2. Paginar por lotes (`LIMIT/OFFSET` o cursor por `id`) para acotar RAM en `ecosierraserver`.
  3. Verificar ejecutando `python3 backend/categorize_existing_jobs.py --active-only --backfill-nlp --dry-run`.
- **KPI / Resultado esperado:** Backfill instantáneo a coste `0 €` sobre ofertas activas con bajo consumo de memoria y tiempo de ejecución <5 segundos.

---

### [M07-021] Mejorar `dedup.py:normalize_title_core()` con normalización de sinónimos ES/EN, marcadores de género y stripping de modalidad/ciudad
- **Prioridad:** `P0` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Optimización`
- **Archivos exactos:** [dedup.py](file:///home/raul/proyecto_empleo/backend/logic/dedup.py#L25-L43), [main.py](file:///home/raul/proyecto_empleo/backend/main.py#L93-L119)
- **Situación actual (Evidencia verificada):** En `dedup.py`, `normalize_title_core()` únicamente elimina paréntesis `(...)` y caracteres no alfanuméricos (`L25-L29`). Cuando una misma empresa publica la vacante en Tecnoempleo como `"Desarrollador Backend Python - Remoto H/M"` y en Remotive/Himalayas como `"Backend Python Developer - Madrid/Remote"`, `compute_dedup_hash()` genera hashes distintos y `token_jaccard_similarity()` obtiene ~`0.40` (muy por debajo de `0.85`), dejando duplicados bilingües activos en el catálogo.
- **Propuesta de implementación:**
  1. Ampliar `normalize_title_core()` en `dedup.py` para:
     - Eliminar sufijos tras guion/barra (`\s+[-–|]\s+(?:remoto|remote|hybrid|h[ií]brido|madrid|barcelona|espa[nñ]a|spain).*$`) y marcadores inclusivos (`h/m`, `m/f/d`, `f/m/x`).
     - Mapear equivalencias ES↔EN frecuentes en títulos IT (`desarrollador`/`programador` -> `developer`, `ingeniero` -> `engineer`, `arquitecto` -> `architect`, `analista` -> `analyst`, `sr` -> `senior`, `jr` -> `junior`, `full stack` -> `fullstack`).
     - Ordenar tokens o usar un `frozenset` canónico en `compute_dedup_hash()` si se detecta permutación (`"Python Backend Developer"` vs `"Backend Python Developer"`).
  2. Verificar con batería de pares ES/EN equivalentes y pares distintos (ej. `Senior` vs `Junior` NO deben colapsar) en `backend/tests/test_core.py`.
- **KPI / Resultado esperado:** Reducción de duplicados cross-fuente (Tecnoempleo ↔ feeds internacionales/ATS) en un 30–50 % y mayor calidad percibida del listado.

### [M07-022] Corregir fallo SQL `work_mode = ''` vs `NULL` en la deduplicación difusa Jaccard de `main.py` y `pipelines.py`
- **Prioridad:** `P1` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [main.py](file:///home/raul/proyecto_empleo/backend/main.py#L112-L119), [pipelines.py](file:///home/raul/proyecto_empleo/backend/job_aggregator/pipelines.py#L112-L121), [job_identity.py](file:///home/raul/proyecto_empleo/backend/logic/job_identity.py#L22-L35)
- **Situación actual (Evidencia verificada):** En `main.py#L114-L116` y `pipelines.py#L114-L117`, cuando `infer_work_mode()` devuelve `None` (columna `work_mode` guardada como `NULL` en `jobs`), la consulta de segunda etapa Jaccard ejecuta `WHERE company = %s AND work_mode = %s` pasando `work_mode or ''`. En MySQL 8, `NULL = ''` evalúa a `UNKNOWN` (`FALSE`), por lo que la consulta devuelve **0 filas** y desactiva silenciosamente la deduplicación difusa para todas las ofertas sin modalidad explícita. Además, `company = %s` exacto omite variantes societarias (`"Accenture"` vs `"Accenture S.L."`).
- **Propuesta de implementación:**
  1. Cambiar la cláusula SQL en `main.py` y `pipelines.py` a `WHERE COALESCE(work_mode, '') = %s` y almacenar/comparar usando `normalize_company()` (o una columna indexada `normalized_company VARCHAR(120) NULL` en `consolidate_production_schema.py`).
  2. Añadir test de integración en `backend/tests/test_scrapers.py` verificando que dos títulos similares con `work_mode=None` se deduplican correctamente.
- **KPI / Resultado esperado:** Activación real de la deduplicación difusa Jaccard en ofertas presenciales/sin etiqueta de modalidad (~30 % de ofertas nacionales).

### [M07-023] Añadir puerta `is_it_job()`, deduplicación Jaccard y `extract_salary_from_text()` en `scraper_infoempleo.py`
- **Prioridad:** `P1` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [scraper_infoempleo.py](file:///home/raul/proyecto_empleo/backend/scraper_infoempleo.py#L7-L143), [main.py](file:///home/raul/proyecto_empleo/backend/main.py#L81-L160)
- **Situación actual (Evidencia verificada):** A diferencia de `main.py` y `pipelines.py`, `scraper_infoempleo.py` importa `extract_salary_from_text` (`L10`) pero nunca lo llama, no ejecuta `is_it_job()` antes de insertar (`L113-L140`, dejando pasar perfiles no técnicos de arte 2D/3D, marketing o sonido si aparecen en Stratos), y tampoco ejecuta la segunda etapa de deduplicación difusa `token_jaccard_similarity >= 0.85`. Asimismo repite la lógica SQL de `main.py` y `pipelines.py`.
- **Propuesta de implementación:**
  1. Extraer la lógica unificada de validación, deduplicación (URL, `dedup_hash`, Jaccard), extracción NLP y `INSERT` a un servicio único `backend/logic/job_ingestor.py`.
  2. Hacer que `main.py`, `scraper_infoempleo.py` y `pipelines.py` deleguen en `job_ingestor.py`, garantizando paridad estricta en `is_it_job()`, `dedup_hash`, Jaccard, `extract_salary_from_text()` y `SSRF`.
  3. Verificar con `backend/venv/bin/pytest backend/tests/test_stratos.py -v`.
- **KPI / Resultado esperado:** Cero ofertas no-IT desde Stratos, eliminación de lógica de persistencia triplicada y consistencia total de datos entre los 3 puntos de entrada.

### [M07-024] Sincronizar tratamiento de `/`, `&` y límite de longitud entre `backend/logic/slug.py` y `frontend/lib/slug.ts`
- **Prioridad:** `P1` | **Impacto:** `SEO` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [slug.py](file:///home/raul/proyecto_empleo/backend/logic/slug.py#L4-L23), [slug.ts](file:///home/raul/proyecto_empleo/frontend/lib/slug.ts#L1-L34)
- **Situación actual (Evidencia verificada):** Tanto `slug.py` (`L9-L11`) como `slug.ts` (`L8-L14`) sustituyen espacios por `-` y eliminan caracteres no permitidos `[^a-z0-9\-]`, pero NO reemplazan `/` ni `&` antes de limpiar. En títulos reales muy frecuentes como `"Desarrollador C#/.NET"`, `"React/Node"`, `"UI/UX"` o `"Madrid/Remoto"`, el `/` desaparece y pega palabras (`csharpdotnet`, `reactnode`, `uiux`, `madridremoto`), perjudicando la legibilidad SEO y la coincidencia de palabras clave en URL. Además ninguno limita la longitud del prefijo del slug antes del UUID (`-{job_id}`), pudiendo generar URLs >220 chars.
- **Propuesta de implementación:**
  1. Reemplazar `[/&|+]+` por `'-'` antes de `[^a-z0-9\-]` tanto en `backend/logic/slug.py` como en `frontend/lib/slug.ts`, y truncar el segmento descriptivo a máximo `120` caracteres (en corte limpio de guion) manteniendo íntegro `-{job_id}` al final.
  2. Añadir test de paridad exacta Python↔TypeScript sobre 20 títulos reales con símbolos (`C#/.NET`, `UI/UX`, `Data & AI`).
- **KPI / Resultado esperado:** URLs canónicas más limpias y legibles para SEO (`csharp-dotnet` en vez de `csharpdotnet`) manteniendo 100 % de paridad entre emails, Telegram, IndexNow y Next.js.

### [M07-025] Ampliar `COMPANY_SUFFIXES_RE` en `dedup.py` con formas jurídicas europeas (`S.Coop`, `AG`, `NV`, `AB`, `Oy`, `Pte`)
- **Prioridad:** `P2` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [dedup.py](file:///home/raul/proyecto_empleo/backend/logic/dedup.py#L5-L22)
- **Situación actual (Evidencia verificada):** `COMPANY_SUFFIXES_RE` (`L5-L8`) elimina `s.l.`, `s.a.`, `inc`, `ltd`, `llc`, `gmbh`, `corp`, pero omite formas frecuentes en España y en feeds europeos (`Sociedad Limitada`, `Sociedad Anónima`, `S.Coop`, `S.L.L.`, `GmbH & Co. KG`, `AG`, `N.V.`, `A/S`, `AB`, `Oy`, `Pte. Ltd.`), causando fallos en `compute_dedup_hash()` cuando un agregador incluye la razón social completa y otro el nombre comercial.
- **Propuesta de implementación:**
  1. Ampliar `COMPANY_SUFFIXES_RE` con dichas variantes jurídicas europeas, asegurando que `normalize_company()` conserve el texto original si el strip dejara la cadena vacía (fallback seguro).
  2. Añadir casos de prueba en `backend/tests/test_core.py`.
- **KPI / Resultado esperado:** Mayor tasa de acierto en deduplicación multi-fuente para empresas europeas y consultoras españolas.

### [M07-026] Registrar `last_seen_at` en `jobs` cuando los scrapers re-encuentran una `url_source` viva en origen
- **Prioridad:** `P2` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** [pipelines.py](file:///home/raul/proyecto_empleo/backend/job_aggregator/pipelines.py#L77-L95), [main.py](file:///home/raul/proyecto_empleo/backend/main.py#L82-L84), [consolidate_production_schema.py](file:///home/raul/proyecto_empleo/backend/consolidate_production_schema.py#L989-L1000)
- **Situación actual (Evidencia verificada):** En `main.py#L82-L84`, si `url_source` ya existe en `jobs`, hace `continue` sin actualizar nada. En `pipelines.py#L80-L95` ejecuta un `UPDATE` solo de campos enriquecibles, pero si ninguno cambió, MySQL no altera `updated_at`. No existe señal explícita que distinga una oferta que sigue publicada hoy en el feed de origen frente a una que desapareció hace 20 días.
- **Propuesta de implementación:**
  1. Añadir columna aditiva `last_seen_at TIMESTAMP NULL` en `jobs` dentro de `consolidate_production_schema.py`.
  2. En `main.py`, `pipelines.py` y `scraper_infoempleo.py`, cuando `url_source` ya existe y está `is_active = TRUE`, acumular sus IDs y ejecutar un único `UPDATE jobs SET last_seen_at = NOW() WHERE id IN (...)` al final del lote (sin penalizar rendimiento con N updates individuales).
  3. Verificar en tests de ingesta y migración.
- **KPI / Resultado esperado:** Señal objetiva de frescura real en origen útil para ranking de ofertas, poda de expiradas y detección de vacantes cerradas anticipadamente.

### [M07-027] Sustituir emojis bitmap no soportados (`□`) en `image_generator.py` y purgar tarjetas antiguas en runtime
- **Prioridad:** `P2` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `UX Polish`
- **Archivos exactos:** [image_generator.py](file:///home/raul/proyecto_empleo/backend/logic/image_generator.py#L41-L153)
- **Situación actual (Evidencia verificada):** `generate_job_card()` carga únicamente `NotoSans-Bold.ttf` / `NotoSans-Regular.ttf` (`L79-L89`) y pasa emojis Unicode (`🚀`, `🏢`, `📍`, `💰` en `L101, L121, L126, L128`) a `draw.text()`. En Ubuntu Server sin fuente bitmap emoji integrada en Pillow, esos glifos se renderizan como cuadros vacíos (`□`). Además, nunca se valida si `company` o `location` desbordan horizontalmente los 1200 px ni se purgan las imágenes antiguas en `get_runtime_dir("cards")`.
- **Propuesta de implementación:**
  1. Reemplazar los emojis en `image_generator.py` por badges/etiquetas limpias con tipografía soportada (ej. `"EMPRESA:"`, `"UBICACIÓN:"`, `"SALARIO:"` o píldoras redondeadas dibujadas con `draw.rounded_rectangle`).
  2. Truncar `company` y `details_text` usando `font.getbbox()` para que nunca rebasen el margen derecho (`1120 px`).
  3. Añadir limpieza automática de archivos `.jpg` con `mtime > 7 días` dentro de `get_runtime_dir("cards")` al generar nuevas tarjetas.
  4. Verificar ejecutando `python3 backend/logic/image_generator.py` e inspeccionando la imagen resultante.
- **KPI / Resultado esperado:** Tarjetas OG/sociales nítidas sin glifos rotos y uso de disco acotado en `/var/lib/portal_empleo/runtime/cards/`.

---

### [M07-028] Añadir caché Redis en `translator.py`, validación anti-placeholders `PROTTECH*` huérfanos y fallback gratuito a `FreeLLMRouter`
- **Prioridad:** `P0` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Optimización`
- **Archivos exactos:** [translator.py](file:///home/raul/proyecto_empleo/backend/logic/translator.py#L12-L159)
- **Situación actual (Evidencia verificada):** `translator.py` depende exclusivamente de scraping HTTP contra `https://translate.google.com/m` (`L9, L29-L44`). Cuando Google devuelve `429` o cambia `.result-container`, se abre el circuit breaker durante 300s y las ofertas nuevas quedan sin traducir (`title_es = None`). Además:
  1. No cachea traducciones exitosas en Redis, re-traduciendo títulos idénticos repetidos entre fuentes/días.
  2. Si Google Translate inserta un espacio o altera un placeholder (`PROTTECH 0 X 0 ZZ`), la sustitución (`L129-L135`) falla silenciosamente y el usuario final ve `"Ingeniero PROTTECH0X0ZZ"` publicado en producción!
- **Propuesta de implementación:**
  1. Integrar caché Redis opcional (`tr:es:{sha256(text)}`, TTL 30 días) en `translate_text_strict()` (fail-open si Redis no está disponible).
  2. Añadir validación obligatoria en `_is_valid_translation()` o tras restaurar placeholders: si permanece cualquier patrón `PROTTECH\s*\d+\s*X\s*\d+\s*ZZ` (case-insensitive), rechazar la traducción devolviendo `None`.
  3. Añadir fallback opcional a `FreeLLMRouter` (perfil rápido gratuito Groq/NIM/OpenRouter `:free`, respetando `agent_daily_budgets` y sin PII) cuando el traductor HTTP falle o tenga el circuito abierto.
  4. Verificar con tests mockeando respuesta corrupta `PROTTECH 0 X 0 ZZ` y fallback `429` en `backend/tests/test_translation_and_salary.py`.
- **KPI / Resultado esperado:** Cero títulos publicados con artefactos `PROTTECH*`, -40 % de peticiones externas repetidas gracias a Redis y continuidad de traducción al español a coste `0,00 €`.

### [M07-029] Ampliar glosario `protected_words` en `translator.py` con lookarounds (`C#`, `C++`, `.NET`, `CI/CD`) y omitir textos ya en español
- **Prioridad:** `P1` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [translator.py](file:///home/raul/proyecto_empleo/backend/logic/translator.py#L94-L121)
- **Situación actual (Evidencia verificada):** `protected_words` (`L94-L100`) usa límites `\b` (`L106`), lo cual impide proteger tokens con puntuación como `C#`, `C++`, `.NET` o `CI/CD`. Además faltan términos muy frecuentes que Google Translate traduce literalmente de forma errónea (`"Staff"`, `"Principal"`, `"Lead"`, `"Senior"`, `"Full-Stack"`, `"Site Reliability"`, `"Scrum Master"`, `"QA"`, `"SDET"`, `"Kafka"`, `"Spark"`, `"Snowflake"`, `"PyTorch"`, `"TensorFlow"`, `"Spring Boot"`). Tampoco detecta si el texto de entrada ya está redactado en español (ej. ofertas de Remotive/WorkingNomads en español), enviándolo innecesariamente a traducir.
- **Propuesta de implementación:**
  1. Sustituir `\b` por lookarounds `(?<![A-Za-z0-9_+#.])` y `(?![A-Za-z0-9_+#])` y ampliar el glosario de términos técnicos protegidos (incluyendo `C#`, `C++`, `.NET`, `CI/CD`, `Spring Boot`, `Senior`, `Staff`, `Lead`, `QA`, `SDET`, `Scrum Master`).
  2. Añadir heurística ligera `_looks_spanish(text)` (presencia de tildes/ñ o stop-words españolas como `desarrollador`, `ingeniero`, `remoto`, `experiencia`, `años`) para devolver inmediatamente el texto limpio sin gastar cuota de red.
  3. Corregir también el type hint `replacements: dict[str, str]` en `L101`.
  4. Verificar con batería de casos en `backend/tests/test_translation_and_salary.py`.
- **KPI / Resultado esperado:** Traducciones técnicas mucho más naturales sin distorsión de `C#`/`.NET`/`Lead` y ahorro del 15–20 % en llamadas externas.

### [M07-030] Desacoplar llamadas síncronas de `translator.py` fuera de la transacción MySQL en `main.py` y fusionar título+snippet
- **Prioridad:** `P1` | **Impacto:** `Rendimiento` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [main.py](file:///home/raul/proyecto_empleo/backend/main.py#L136-L184), [translator.py](file:///home/raul/proyecto_empleo/backend/logic/translator.py#L51-L78)
- **Situación actual (Evidencia verificada):** En `main.py:save_jobs()`, dentro de la transacción MySQL abierta (`L46` a `L184`), se realizan 2 llamadas HTTP síncronas secuenciales a `translate_text()` (`L140-L141`) por cada oferta internacional nueva. Con `_TRANSLATE_TIMEOUT_SECONDS = 8.0`, 30 ofertas nuevas pueden mantener la conexión/transacción abierta durante minutos mientras esperan red externa.
- **Propuesta de implementación:**
  1. Filtrar primero URLs, deduplicación, `is_it_job` y `is_eligible_eu_location`, cerrar la fase de lectura o ejecutar las traducciones pendientes ANTES de abrir la transacción `INSERT` (o combinando `title` y `description_snippet` con separador único ` ||| ` en una sola llamada HTTP cuando el largo total sea <4.000 chars, validando el split exacto a la vuelta).
  2. Usar un `ThreadPoolExecutor(max_workers=2)` acotado con pausa breve (`0.25s`) entre lotes para no saturar Google Translate ni el CPU `i3-7100`.
  3. Verificar midiendo tiempo de `main.py` en dry-run con ofertas mock.
- **KPI / Resultado esperado:** Reducción a la mitad del número de peticiones de traducción por oferta y eliminación de transacciones MySQL largas bloqueadas por latencia HTTP.

### [M07-031] Reutilizar `requests.Session` y decodificar entidades HTML previo en `translator.py:GoogleTranslator`
- **Prioridad:** `P3` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `Refactor`
- **Archivos exactos:** [translator.py](file:///home/raul/proyecto_empleo/backend/logic/translator.py#L20-L45)
- **Situación actual (Evidencia verificada):** `GoogleTranslator.translate()` ejecuta `requests.get(...)` (`L29`) abriendo una nueva conexión TCP+TLS en cada llamada en lugar de reutilizar un `requests.Session()` (con `threading.local()`), y no normaliza entidades HTML (`html.unescape`) ni espacios colapsados antes de proteger palabras clave.
- **Propuesta de implementación:**
  1. Utilizar un `requests.Session()` por hilo (`threading.local`) para aprovechar HTTP Keep-Alive en ráfagas de traducción.
  2. Aplicar `html.unescape` y normalización de espacios al inicio de `translate_text_strict()`.
  3. Verificar con `backend/tests/test_translation_and_salary.py`.
- **KPI / Resultado esperado:** Menor overhead TLS por petición y menor tasa de fallos de placeholder por entidades como `&amp;` o `&#39;`.

### [M07-032] Usar `translate_text_strict()` en `main.py` para distinguir fallo de circuito abierto frente a texto ya en español
- **Prioridad:** `P2` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [main.py](file:///home/raul/proyecto_empleo/backend/main.py#L139-L145), [translator.py](file:///home/raul/proyecto_empleo/backend/logic/translator.py#L80-L158)
- **Situación actual (Evidencia verificada):** `main.py` llama a `translate_text()` (`L140-L141`), el wrapper de compatibilidad que devuelve el texto original en inglés cuando hay error o el circuit breaker está abierto, y luego hace `if title_es == title: title_es = None`. Aunque evita el badge falso en inglés, no registra ni distingue si la oferta quedó pendiente por error temporal del traductor (para que `EnricherAgent` la priorice) o si ya estaba en español.
- **Propuesta de implementación:**
  1. Llamar directamente a `translate_text_strict()` en `main.py`, contabilizando fallos de traducción por lote y registrando un aviso único cuando el circuito está abierto.
  2. Verificar con test mockeando `translate_text_strict` devolviendo `None` vs string traducido.
- **KPI / Resultado esperado:** Mejor observabilidad del ratio real de traducción en ingesta síncrona frente a cola asíncrona de `EnricherAgent`.

---

### [M07-033] Eliminar falsos positivos de `LIKE '%go%'`/`'%ai%'`/`'%c%'` en segmentación de alertas email (`send_*.py` y `mailer.py`)
- **Prioridad:** `P0` | **Impacto:** `Conversión` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [send_custom_alerts.py](file:///home/raul/proyecto_empleo/backend/send_custom_alerts.py#L46-L54), [send_welcome_onboarding.py](file:///home/raul/proyecto_empleo/backend/send_welcome_onboarding.py#L53-L60), [send_reactivation.py](file:///home/raul/proyecto_empleo/backend/send_reactivation.py#L135-L142), [send_instant_featured_alerts.py](file:///home/raul/proyecto_empleo/backend/send_instant_featured_alerts.py#L186-L194), [mailer.py](file:///home/raul/proyecto_empleo/backend/mailer.py#L413-L418)
- **Situación actual (Evidencia verificada):** Todos los scripts de email segmentan por `tech_keywords` usando subcadenas sin límites de palabra:
  - En SQL (`send_custom_alerts.py#L51`, `send_welcome_onboarding.py#L57`, `send_reactivation.py#L138`) ejecutan `title ILIKE '%kw%'`. Si un suscriptor elige `Go`, recibe ofertas con `"MongoDB"`, `"Django"`, `"Google"`, `"Cargo"`, `"Pago"`; si elige `AI`, recibe `"Spain"`, `"Mail"`, `"Detail"`, `"Maintainer"`; si elige `Java`, recibe `"JavaScript"`; si elige `C` o `R`, recibe prácticamente todas las ofertas del portal. Además, tampoco consultan `title_es` ni `skills_json`.
  - En Python (`mailer.py#L415`, `send_instant_featured_alerts.py#L190`), ejecutan `any(kw in title_lower for kw in keywords)` con idéntico problema.
- **Propuesta de implementación:**
  1. Centralizar en `logic/classifier.py` (o `logic/job_identity.py`) un helper `match_keywords_boundary(text: str, keywords: list[str], skills: list[str] | None = None) -> bool` con regex de límites de palabra seguros (`(?<![\w+#])...(?![\w+#])`, distinguiendo `Java` de `JavaScript`).
  2. En las queries SQL de `send_custom_alerts.py`, `send_welcome_onboarding.py` y `send_reactivation.py`, buscar sobre `(title, title_es, skills_json)` usando `REGEXP` seguro (escapando metacaracteres) o `JSON_CONTAINS`/`JSON_OVERLAPS` cuando coincida con la taxonomía de `skills_json`, y aplicar filtro fino en Python con `match_keywords_boundary()`.
  3. Verificar con tests de regresión (`Go` no hace match con `Django`/`Google`; `Java` no hace match con `JavaScript`).
- **KPI / Resultado esperado:** Incremento notable en CTR de alertas personalizadas y reducción de bajas (`unsubscribe`) por emails irrelevantes.

### [M07-034] Respetar `location_pref` y límite anti-fatiga en `send_instant_featured_alerts.py`
- **Prioridad:** `P0` | **Impacto:** `Ingresos B2B/B2C` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Hardening`
- **Archivos exactos:** [send_instant_featured_alerts.py](file:///home/raul/proyecto_empleo/backend/send_instant_featured_alerts.py#L138-L256)
- **Situación actual (Evidencia verificada):**
  1. La consulta de suscriptores (`L138-L156`) no selecciona `location_pref`, de modo que un usuario que pidió exclusivamente `"Barcelona"` o `"Remoto"` con `tech_keywords = 'todas'` recibe alertas urgentes de vacantes presenciales en cualquier otra ciudad.
  2. El bucle (`L179-L256`) envía **1 email separado por cada oferta destacada** nueva (`subject: 🚨 ALERTA URGENTE`). Si en un mismo ciclo se aprueban 4 ofertas destacadas compatibles con un suscriptor sin filtros, el usuario recibe 4 emails urgentes seguidos en pocos minutos, elevando el riesgo de reporte como spam ante Gmail/Resend.
- **Propuesta de implementación:**
  1. Seleccionar `location_pref` en `L139` y filtrar en `matching_emails` cuando `location_pref` no sea `'todas'`/`'all'`/`'cualquiera'` (permitiendo match con `Remoto` o la ciudad preferida).
  2. Agrupar por destinatario si hay >1 oferta destacada nueva para ese usuario en la misma ejecución (enviando un único email consolidado `"🚨 N nuevas ofertas destacadas para tu perfil"`) y respetar un cooldown mínimo (p.ej. máx. 1 alerta instantánea cada 12h por usuario en `subscriber_job_notifications`).
  3. Verificar mediante test unitario en `backend/tests/` simulando 3 ofertas destacadas simultáneas y suscriptor con `location_pref='Madrid'`.
- **KPI / Resultado esperado:** Protección de la reputación del dominio remitente (menor tasa de spam complaints) y mayor CTR en alertas patrocinadas B2B.

### [M07-035] Centralizar `generate_unsubscribe_link` en `logic/legal.py`, migrar los 6 mailers a `_base.html` y añadir parte `text/plain` en `email_transport.py`
- **Prioridad:** `P1` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Refactor`
- **Archivos exactos:** [legal.py](file:///home/raul/proyecto_empleo/backend/logic/legal.py#L1-L31), [email_renderer.py](file:///home/raul/proyecto_empleo/backend/logic/email_renderer.py#L1-L37), [email_transport.py](file:///home/raul/proyecto_empleo/backend/logic/email_transport.py#L125-L197), [mailer.py](file:///home/raul/proyecto_empleo/backend/mailer.py#L23-L30), [send_custom_alerts.py](file:///home/raul/proyecto_empleo/backend/send_custom_alerts.py#L26-L34), [send_instant_featured_alerts.py](file:///home/raul/proyecto_empleo/backend/send_instant_featured_alerts.py#L26-L34), [send_reactivation.py](file:///home/raul/proyecto_empleo/backend/send_reactivation.py#L24-L30), [send_referral_notifications.py](file:///home/raul/proyecto_empleo/backend/send_referral_notifications.py#L22-L28), [send_welcome_onboarding.py](file:///home/raul/proyecto_empleo/backend/send_welcome_onboarding.py#L24-L30)
- **Situación actual (Evidencia verificada):** Aunque `BACK-035` creó `email_renderer.py` y `_base.html`, hoy solo `send_saved_jobs_reminder.py` y `send_streak_reminder.py` lo utilizan. Los otros 6 scripts (`mailer.py`, `send_custom_alerts.py`, `send_instant_featured_alerts.py`, `send_reactivation.py`, `send_referral_notifications.py`, `send_welcome_onboarding.py`) siguen duplicando su propio HTML `<html><body>...`, su propia función `generate_unsubscribe_link()` e incluso imports muertos de `smtplib`/`MIMEText`/`MIMEMultipart`. Además, `EmailTransportClient` envía exclusivamente `text/html` sin versión `text/plain` alternativa (ni en `MIMEMultipart("alternative")` ni en el campo `"text"` del JSON de Resend), lo cual penaliza el score anti-spam de Gmail y Outlook.
- **Propuesta de implementación:**
  1. Mover `generate_unsubscribe_link(email, base_url=None)` a `logic/legal.py` y eliminar las 6 copias locales y los imports muertos de `smtplib`/`email.mime`.
  2. Migrar el wrapper HTML de los 6 mailers a `render_email_html(...)` (`templates/emails/_base.html`), asegurando pie LSSI-CE y layout responsive homogéneo.
  3. En `EmailTransportClient._send_via_resend()` y `_send_via_smtp()`, generar automáticamente la versión `text/plain` (usando BeautifulSoup + preservación de URLs de baja) cuando no se pase explícita.
  4. Verificar renderizado de los 8 tipos de email con script de smoke-test sin envío.
- **KPI / Resultado esperado:** Mejor entregabilidad (*inbox placement* en Gmail/Outlook al incluir multipart `text/plain` + `text/html`) y reducción drástica de duplicación HTML/legal.

---

### [M07-036] Añadir `Reply-To`, pacing cooperativo anti-429 en Resend y detección ampliada de supresión en `email_transport.py`
- **Prioridad:** `P1` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Hardening`
- **Archivos exactos:** [email_transport.py](file:///home/raul/proyecto_empleo/backend/logic/email_transport.py#L47-L212)
- **Situación actual (Evidencia verificada):**
  1. `EmailTransportClient` envía con `resend_from` por defecto `noreply@portalempleoit.com` (`L53`) y NO incluye cabecera `reply_to` (`L137-L143`), aunque el correo de bienvenida (`send_welcome_onboarding.py#L124`) indica explícitamente al usuario: *"Si tienes dudas, puedes responder directamente a este correo"*.
  2. `_send_via_resend()` dispara peticiones en bucle sin pausa entre envíos exitosos (`L148-L160`), exponiéndose a `HTTP 429` en el límite de tasa de Resend (2 req/s).
  3. En `L162`, ante errores `400`/`422` de Resend solo registra hard bounce si el cuerpo contiene `"bounce"` o `"invalid"`, omitiendo mensajes como `"suppressed"`, `"blocked"` o `"recipient does not exist"`.
- **Propuesta de implementación:**
  1. Añadir `self.reply_to = (os.getenv("REPLY_TO_EMAIL") or os.getenv("LEGAL_EMAIL") or "contacto@portalempleoit.com").strip()` e incluirlo en el payload JSON de Resend (`"reply_to"`) y cabecera `Reply-To` en SMTP.
  2. Añadir pacing cooperativo (`time.sleep(0.55)` tras envíos exitosos vía Resend cuando sea un lote, respetando `Retry-After` en `429`) y cabecera `Precedence: bulk` para boletines/alertas masivas.
  3. Ampliar los tokens de `PermanentEmailBounce` en `L162` con `"suppressed"`, `"not found"`, `"unsubscribed"`.
  4. Verificar con tests unitarios mockeando `requests.post` en `backend/tests/test_core.py`.
- **KPI / Resultado esperado:** Cero respuestas de candidatos perdidas en `noreply@`, menos errores `429` en envíos de Resend y lista de supresión más limpia.

### [M07-037] Personalizar `send_saved_jobs_reminder.py` con las vacantes activas reales de `user_saved_jobs`
- **Prioridad:** `P1` | **Impacto:** `Conversión` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `UX Polish`
- **Archivos exactos:** [send_saved_jobs_reminder.py](file:///home/raul/proyecto_empleo/backend/send_saved_jobs_reminder.py#L43-L149)
- **Situación actual (Evidencia verificada):** `send_saved_jobs_reminder.py` envía exactamente el mismo texto genérico (`HTML_TEMPLATE`, `L43-L83`) a todos los usuarios sin consultar qué vacantes guardaron en `user_saved_jobs` ni verificar si esas vacantes siguen activas en `jobs`. Si todas las ofertas que guardó ya expiraron o si tiene 2 ofertas concretas con salario alto, el recordatorio no le muestra ninguna información accionable.
- **Propuesta de implementación:**
  1. En `get_pending_subscribers()` / `send_reminder_email()`, consultar hasta 3 vacantes activas asociadas vía `subscribers.user_id` -> `user_saved_jobs JOIN jobs ON jobs.id = user_saved_jobs.job_id WHERE jobs.is_active = TRUE`.
  2. Inyectar esas tarjetas (título traducido, empresa, salario y enlace con tracking directo al slug de la oferta) dentro del cuerpo del email; si el usuario guardó sin cuenta (`user_id IS NULL`) o expiraron, incluir las 3 vacantes activas más recientes de su `tech_keywords` o globales.
  3. Verificar renderizado HTML con usuario con y sin `user_saved_jobs`.
- **KPI / Resultado esperado:** Aumento estimado del +25–40 % en CTR del recordatorio de ofertas guardadas y mayor ratio de postulaciones completadas.

### [M07-038] Filtrar por `last_activity_at` y límite consecutivo en `send_streak_reminder.py` para evitar envíos tras visitar hoy
- **Prioridad:** `P1` | **Impacto:** `Conversión` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [send_streak_reminder.py](file:///home/raul/proyecto_empleo/backend/send_streak_reminder.py#L90-L121)
- **Situación actual (Evidencia verificada):** `get_streak_reminder_subscribers()` (`L94-L115`) selecciona a todos los `subscribers` con `source = 'streak_reminder'` que no hayan recibido email hoy (`streak_reminders`), **sin comprobar `last_activity_at`**. Como resultado, un usuario que visitó el portal hace 2 horas recibe igualmente el aviso *"¡Tu racha está en peligro! Si no pasas hoy, perderás tu racha"*. Además, si un usuario abandona el portal definitivamente, seguirá recibiendo recordatorios diarios indefinidamente hasta darse de baja.
- **Propuesta de implementación:**
  1. Añadir condición `AND (s.last_activity_at IS NULL OR s.last_activity_at < DATE_SUB(NOW(), INTERVAL 20 HOUR))` en `get_streak_reminder_subscribers()`.
  2. Limitar los avisos consecutivos sin visita intermedia (ej. no enviar si ya se enviaron >=3 registros en `streak_reminders` posteriores a su `COALESCE(s.last_activity_at, s.created_at)`).
  3. Actualizar el enlace del premio de 3 días (`L71`) con un CTA directo y trazado a `/salarios` o `/recursos`.
  4. Verificar con query de prueba sobre `subscribers` y `streak_reminders`.
- **KPI / Resultado esperado:** Eliminación de recordatorios falsos a usuarios activos el mismo día y reducción drástica de bajas por fatiga de correo.

### [M07-039] Normalizar `LOWER(TRIM(referred_by))`, bloquear auto-referidos y registrar `email_deliveries` en `send_referral_notifications.py`
- **Prioridad:** `P1` | **Impacto:** `Seguridad/RGPD` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [send_referral_notifications.py](file:///home/raul/proyecto_empleo/backend/send_referral_notifications.py#L148-L273)
- **Situación actual (Evidencia verificada):**
  1. En `L150-L158`, agrupa por `referred_by` sin normalizar (`GROUP BY referred_by`), por lo que variantes de mayúsculas/espacios (`User@Mail.com` vs `user@mail.com`) dividen el conteo del mismo referente, y no impide el auto-referido (`LOWER(TRIM(email)) = LOWER(TRIM(referred_by))`).
  2. No consulta ni inserta en `email_deliveries` (a diferencia de `mailer.py`), por lo que si falla el `UPDATE subscribers SET referrals_notified_count = ...` (`L270`) tras enviarse el correo (`L240`), la siguiente ejecución volverá a enviar la notificación de hito/premio.
- **Propuesta de implementación:**
  1. Cambiar la agregación a `SELECT LOWER(TRIM(referred_by)) AS ref_email, COUNT(DISTINCT LOWER(TRIM(email)))` añadiendo `AND LOWER(TRIM(email)) != LOWER(TRIM(referred_by))`.
  2. Registrar cada envío con `campaign_key = f"referral_milestone_{capped_count}"` en `email_deliveries` (`INSERT IGNORE`) y verificarlo antes de enviar.
  3. Verificar con tests en `backend/tests/` cubriendo auto-referido, mayúsculas y fallo parcial de commit.
- **KPI / Resultado esperado:** Contabilidad íntegra del programa de referidos (sin fraude de auto-referidos) e idempotencia ante fallos parciales de BD.

### [M07-040] Reducir peso HTML (<65 KB anti-clipping Gmail) en `mailer.py` y usar `skills_json` en recomendaciones
- **Prioridad:** `P1` | **Impacto:** `Conversión` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Optimización`
- **Archivos exactos:** [mailer.py](file:///home/raul/proyecto_empleo/backend/mailer.py#L82-L89,L253-L269,L406-L445,L502-L591)
- **Situación actual (Evidencia verificada):** `mailer.py` construye `standard_jobs_html` con hasta 6 ofertas × 6 categorías = 36 tarjetas, más hasta 3 recomendadas y 3 destacadas (hasta 42 tarjetas completas con bloques `style="..."` repetitivos y URLs largas de tracking AES-GCM). Esto supera con facilidad los **102 KB**, umbral en el que Gmail recorta el mensaje (*"[Mensaje recortado]"*) ocultando el pie legal LSSI-CE, el enlace de baja en 1 clic, el link de referidos y el pixel de apertura `<img src=...>`. Además, `recommended_jobs` (`L413-L418`) solo busca en `title + title_es` sin consultar `skills_json`.
- **Propuesta de implementación:**
  1. Seleccionar `skills_json` y `work_mode` en la query inicial (`L83`), usar matching por límites de palabra + `skills_json` en `recommended_jobs`, y reducir `standard_jobs_html` a máx. 3–4 ofertas por categoría (top 18–20 ofertas priorizando salario visible y diversidad de categorías).
  2. Compactar las tarjetas HTML (clases CSS en `<style>` dentro de `_base.html` manteniendo estilos mínimos inline esenciales para Gmail) para garantizar un tamaño final `< 65 KB`.
  3. Añadir aserción en test de smoke de `mailer.py` comprobando `len(email_body.encode('utf-8')) < 80_000`.
- **KPI / Resultado esperado:** 0 % de emails recortados en Gmail (visibilidad total del pie legal y métricas de apertura reales) y mayor relevancia en bloque recomendado.

### [M07-041] Segmentar envíos OneSignal por tags reales (`tech_pref`) en `send_push_notifications.py`
- **Prioridad:** `P2` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [send_push_notifications.py](file:///home/raul/proyecto_empleo/backend/send_push_notifications.py#L124-L185)
- **Situación actual (Evidencia verificada):** Aunque el script calcula `segment_counts` para 5 categorías (`Frontend`, `Python`, `Java`, `DevOps`, `Data & AI`) y encola hasta 6 notificaciones (`L127-L142`), TODAS llevan `"included_segments": ["Subscribed Users"]` (`L154`). Como resultado, cada usuario suscrito al push recibe hasta **6 notificaciones seguidas** en segundos para el mismo ciclo de ingesta. Además, `lock_path` se sobreescribe en la primera notificación (`L173`) aunque fallen las siguientes, y la consulta `L107` usa `LIKE '%java%'` que cuenta `JavaScript` dentro de `Java`.
- **Propuesta de implementación:**
  1. Sustituir `"included_segments": ["Subscribed Users"]` en las notificaciones de categoría por filtros OneSignal basados en tags (`filters: [{"field": "tag", "key": "tech_pref", "relation": "=", "value": segment["label"].lower()}]`) y enviar la notificación `"General"` únicamente a usuarios sin tag o como único push consolidado cuando no existan segmentos por tag activos.
  2. Evitar falsos positivos de `Java` vs `JavaScript` en `L105-L108` (`AND LOWER(title) NOT LIKE '%javascript%'` o `REGEXP`).
  3. Escribir `lock_path` únicamente cuando termine el bucle con al menos un envío exitoso.
  4. Verificar en modo simulación (`dry-run`) inspeccionando los payloads generados.
- **KPI / Resultado esperado:** Fin del spam de 6 notificaciones push simultáneas por usuario, reduciendo drásticamente las revocaciones de permiso push en navegador.

### [M07-042] Añadir idempotencia (`last_telegram_posted_at`) y chunking <=3.800 caracteres en `telegram_bot.py`
- **Prioridad:** `P2` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [telegram_bot.py](file:///home/raul/proyecto_empleo/backend/telegram_bot.py#L91-L165,L187-L240), [consolidate_production_schema.py](file:///home/raul/proyecto_empleo/backend/consolidate_production_schema.py#L127-L135)
- **Situación actual (Evidencia verificada):**
  1. `telegram_bot.py` consulta `WHERE is_active = TRUE AND created_at > NOW() - 7h LIMIT 25` (`L94-L100`) sin registrar en ninguna columna si una oferta ya fue difundida a Telegram. Si `run_all.py` corre cada 4 horas o se relanza manualmente, las mismas ofertas se re-publican duplicadas en el canal General y en los canales segmentados.
  2. Con 25 ofertas con títulos largos, slugs extensos y parámetros UTM, `message` (`L131-L151`) supera fácilmente el límite estricto de **4.096 caracteres** de `sendMessage` en Telegram, provocando error HTTP 400 y pérdida completa de la difusión de esa franja.
- **Propuesta de implementación:**
  1. Añadir columna aditiva `last_telegram_posted_at TIMESTAMP NULL` en `jobs` dentro de `consolidate_production_schema.py` y filtrar `AND last_telegram_posted_at IS NULL` en `telegram_bot.py`, actualizándola tras el `send_telegram_message()` exitoso.
  2. Dividir automáticamente mensajes largos por categoría/lote en bloques <=3.800 caracteres manteniendo etiquetas HTML balanceadas y adjuntando `reply_markup` solo al último fragmento.
  3. Verificar con test en `backend/tests/test_telegram_bot.py` usando 25 ofertas de títulos largos y comprobando idempotencia.
- **KPI / Resultado esperado:** Cero ofertas duplicadas en canales Telegram y 100 % de entregas exitosas sin rechazos `MESSAGE_TOO_LONG`.

### [M07-043] Reemplazar `parse_max_salary()` por `parse_salary_eur()` y sanitizar logs en `telegram_digest.py`
- **Prioridad:** `P2` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `Refactor`
- **Archivos exactos:** [telegram_digest.py](file:///home/raul/proyecto_empleo/backend/telegram_digest.py#L13-L47,L68-L76,L131-L141)
- **Situación actual (Evidencia verificada):** `telegram_digest.py` mantiene un `parse_max_salary()` propio (`L13-L22`) que ignora salarios mensuales (`2.500 €/mes` queda como `2500` y pierde contra `30.000€`), no convierte `USD`/`GBP` a EUR (`$100k` supera erróneamente a `95.000€`) y no aprovecha `salary_max`/`salary_min` precalculados en BD. Asimismo, sus logs de error (`L46, L69`) imprimen excepciones sin pasar por `redact_secrets()` (a diferencia de `telegram_bot.py#L68,L88`).
- **Propuesta de implementación:**
  1. Eliminar `parse_max_salary()` y usar `salary_max`/`salary_min` + `FX_TO_EUR` de `logic.salary_parser` (con fallback a `parse_salary_eur()`).
  2. Envolver excepciones en `redact_secrets(str(e))`.
  3. Verificar con casos mixtos EUR/USD/mensual en `backend/tests/test_telegram_bot.py`.
- **KPI / Resultado esperado:** Ranking salarial fiel en el Top 5 diario de Telegram y cero riesgo de exponer tokens/DSN en logs.

---

### [M07-044] Añadir `post_type` y `parse_salary_eur()` en `generate_blog_post.py` y corregir falsos positivos `LIKE '%go%'` en `generate_trends_post.py`
- **Prioridad:** `P1` | **Impacto:** `SEO` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [generate_blog_post.py](file:///home/raul/proyecto_empleo/backend/generate_blog_post.py#L45-L64,L114-L122), [generate_trends_post.py](file:///home/raul/proyecto_empleo/backend/generate_trends_post.py#L43-L79)
- **Situación actual (Evidencia verificada):**
  1. `generate_blog_post.py` reimplementa un parser salarial manual (`L51-L62`, fallando con `k`, divisas USD/GBP y tarifas por hora), usa un valor inventado de fallback `42500` (`L63`) si `salaries` está vacío, e inserta en `blog_posts` (`L115`) **sin especificar `post_type`**, mezclándolo con artículos generales en sitemaps/filtros editoriales.
  2. `generate_trends_post.py` (`L43-L52`) ejecuta `title LIKE '%go%' OR description_snippet LIKE '%go%'`, lo que contabiliza falsamente cualquier oferta que contenga `"código"`, `"luego"`, `"algo"`, `"cargo"` o `"Google"` dentro de la tendencia de `Go`! Lo mismo ocurre con `node` vs palabras parciales y `csharp` cuando en BD figura `"C#"`.
- **Propuesta de implementación:**
  1. En `generate_blog_post.py`, usar `salary_min`/`salary_max`/`salary_currency` con `FX_TO_EUR` (y `parse_salary_eur`), omitir cifra numérica si la muestra es `< 5` ofertas y establecer `post_type = 'trends'` (o `'report'`) en el `INSERT`.
  2. En `generate_trends_post.py`, consultar `skills_json` o aplicar límites de palabra con `REGEXP` (`(^|[^a-z0-9+#])go([^a-z0-9+#]|$)`, y búsqueda `"c#" OR "csharp"` para C#).
  3. Verificar ejecutando consultas en modo lectura/dry-run.
- **KPI / Resultado esperado:** Informes de tendencias editoriales verídicos (E-E-A-T) sin inflación artificial de `Go` y clasificación correcta en `blog_posts`.

### [M07-045] Filtrar cadencia de `generate_weekly_article.py` por `post_type = 'evergreen'` y ampliar temas dinámicos desde `seo_category_metrics`
- **Prioridad:** `P1` | **Impacto:** `SEO` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [generate_weekly_article.py](file:///home/raul/proyecto_empleo/backend/generate_weekly_article.py#L226-L242,L311-L337)
- **Situación actual (Evidencia verificada):**
  1. En `L313`, `SELECT date FROM blog_posts ORDER BY date DESC LIMIT 1` no filtra por `post_type = 'evergreen'`. Como `generate_news_post.py` publica diariamente con `post_type = 'news'`, `hours_since_last < 12` (`L325`) bloquea sistemáticamente la generación de guías evergreen cuando ambos corren en la misma jornada de `run_all.py`.
  2. La rotación `TOPICS` (`L20-L224`) tiene exactamente 30 temas estáticos; al publicarse el último, `select_next_topic()` devuelve `None` indefinidamente y la generación semanal queda muerta.
- **Propuesta de implementación:**
  1. Cambiar la comprobación de frecuencia (`L313`) a `SELECT date FROM blog_posts WHERE post_type = 'evergreen' ORDER BY date DESC LIMIT 1` con cadencia de `7 días` (168h) para mantener ritmo semanal limpio.
  2. Cuando se agoten los 30 `TOPICS`, consultar `seo_category_metrics` (`active_jobs_count >= 15`) para proponer automáticamente nuevas guías comparativas/salariales (ej. `"Mercado laboral de {tech} en {city}: demanda, salarios y habilidades clave"`) usando `FreeLLMRouter` (`0 €`).
  3. Verificar con test unitario sobre `select_next_topic` y comprobación de frecuencia.
- **KPI / Resultado esperado:** Flujo editorial evergreen continuo alineado a demanda real pSEO y sin colisión de cadencia con noticias diarias.

### [M07-046] Corregir contaminación `Java`/`JavaScript`, `Go` (`%Go%`) y acentos de ciudades (`Málaga`) en `generate_market_report.py`
- **Prioridad:** `P1` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [generate_market_report.py](file:///home/raul/proyecto_empleo/backend/generate_market_report.py#L31-L95,L135-L176)
- **Situación actual (Evidencia verificada):**
  1. En `L38, L41, L60, L93`, `('Java', '%Java%')` incluye TODAS las ofertas de `JavaScript` dentro de `Java`, y `('Go', '%Go%')` captura `"código"`, `"luego"`, `"algo"`, `"Google"`, `"MongoDB"`, contaminando tanto el ranking de demanda (`L60`) como los salarios medios/medianos (`L93`).
  2. En `L141` vs `L155`, la búsqueda de ciudad usa `'%malaga%'` sin normalizar tildes en Python (`'malaga' in loc_lower` devuelve `False` para `"Málaga"`).
  3. Además en `L121-L126` re-infiere modalidades con `LIKE` textual en lugar de aprovechar la columna `work_mode` ya persistida en `jobs`.
- **Propuesta de implementación:**
  1. Reemplazar los 23 `SELECT COUNT(*)` en bucle (`L59-L62`) por una única consulta de ofertas activas y evaluación en Python con regex compiladas de límites de palabra (`r'\bjava\b'`, `r'\bgo\b'`, `r'\bnode(?:\.?js)?\b'`) + `skills_json`.
  2. Normalizar acentos (`unicodedata.normalize('NFKD', ...)`) al comparar ciudades (`Málaga`/`malaga`) y priorizar `jobs.work_mode` para el reparto de modalidades.
  3. Verificar ejecutando `python3 backend/generate_market_report.py` y revisando los conteos de `Java` vs `JavaScript` y `Go`.
- **KPI / Resultado esperado:** Eliminación de 23 queries redundantes, cifras salariales reales por stack sin contaminación y estadísticas fiables para prensa/B2B.

### [M07-047] Sustituir el badge estático de `refresh_old_articles.py` por actualización real de cifras de mercado (anti-*date-bumping*)
- **Prioridad:** `P2` | **Impacto:** `SEO` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [refresh_old_articles.py](file:///home/raul/proyecto_empleo/backend/refresh_old_articles.py#L26-L85)
- **Situación actual (Evidencia verificada):** `refresh_old_articles.py` selecciona hasta 3 guías evergreen con >180 días y actualiza `blog_posts.date = today_str` (`L68`) simplemente añadiendo o sustituyendo la línea `> *Revisión editorial verificada (Mes Año)...*` (`L50-L65`), sin actualizar ningún dato cuantitativo ni contenido sustancial del artículo. Cambiar `date` y notificar a IndexNow sin cambio real de valor aporta riesgo de señal negativa (*freshness manipulation*) en Google.
- **Propuesta de implementación:**
  1. Consultar métricas reales vigentes en MySQL (`total_active_jobs`, mediana salarial global/categoría, % remoto actual) e inyectar/actualizar una sección compacta `## 📊 Pulso actual del mercado (Mes Año)` con datos vivos enlazando a `/salarios` y `/tendencias`.
  2. Solo si el artículo tenía referencias a años previos o un delta relevante, solicitar una actualización de la conclusión vía `FreeLLMRouter` (`0 €`) antes de actualizar `date` y notificar a IndexNow.
  3. Verificar ejecutando en modo `--dry-run` sobre un post antiguo.
- **KPI / Resultado esperado:** Actualizaciones evergreen con valor real para el usuario y cumplimiento de las directrices de *Helpful Content* de Google.

### [M07-048] Cachear XML de `/api/feeds/jooble` y `/api/feeds/talent` en Redis 7, añadir `<remotework>` y filtrar `source_key` por índice
- **Prioridad:** `P1` | **Impacto:** `Rendimiento` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [jooble/route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/feeds/jooble/route.ts#L10-L105), [talent/route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/feeds/talent/route.ts#L10-L103)
- **Situación actual (Evidencia verificada):**
  1. `cachedJoobleFeed` y `cachedTalentFeed` (`L11`) son variables globales en memoria Node.js no compartidas con Redis 7 ni entre workers PM2, y cada generación lee hasta 500 filas incluyendo `MEDIUMTEXT` y aplica doble filtrado (`NOT LIKE '%himalayas%'` en SQL + `!isHimalayasJob()` en JS).
  2. Ninguno de los dos feeds emite etiquetas estructuradas de modalidad (`<remotework>` / `<jobtype>`) usando `work_mode`, y en `talent/route.ts#L53-L58` las ofertas `"Remoto (Europa)"` o `"Worldwide"` quedan etiquetadas con `<country>ES</country>` y `<city>Remoto (Europa)</city>`.
- **Propuesta de implementación:**
  1. Guardar el XML generado en Redis (`feed:jooble:xml` y `feed:talent:xml`, TTL `600s` usando `execLocalRedisCommands`), manteniendo la caché en memoria como L1 corta (60s).
  2. Incluir `work_mode` en el `SELECT` para emitir `<remotework>yes</remotework>` en Talent y `<jobtype>` en Jooble cuando `work_mode === 'remote'`, y ajustar `<country>` en Talent cuando la ubicación sea explícitamente internacional (`EU`/`Global`).
  3. Reemplazar el filtro `NOT LIKE` por una columna aditiva indexada `source_key VARCHAR(40) NULL` en `jobs` para excluir fuentes restringidas (`himalayas`, etc.) sin *full-scan* de snippets.
  4. Verificar validando el XML con `xmllint` y midiendo latencia en caché hit Redis (<5 ms).
- **KPI / Resultado esperado:** Reducción de lecturas `MEDIUMTEXT` en MySQL y mayor tasa de aceptación/conversión en agregadores externos Jooble y Talent.com.

### [M07-049] Incluir `title_es` y `skills_json` en `/api/fresh-alerts` y evitar falsos positivos de `LIKE '%go%'`/`'%ai%'`
- **Prioridad:** `P1` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [fresh-alerts/route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/fresh-alerts/route.ts#L59-L106)
- **Situación actual (Evidencia verificada):** `/api/fresh-alerts` consulta `WHERE created_at > NOW() - INTERVAL 2 HOUR AND is_active = TRUE AND (title LIKE $1 ...)` (`L86-L98`). Tiene dos problemas de precisión:
  1. Ignora `title_es` y `skills_json`, subestimando vacantes internacionales traducidas o cuyo stack está en el snippet/skills.
  2. Para keywords cortas (`go`, `ai`, `ui`, `ux`, `qa`, `c`), `LIKE '%go%'` infla el contador de "nuevas ofertas en las últimas 2 horas" por coincidencias dentro de palabras españolas (`"cargo"`, `"luego"`, `"Spain"`), reduciendo la credibilidad del widget ante el candidato.
- **Propuesta de implementación:**
  1. Buscar sobre `(title, COALESCE(title_es, ''))` y sobre `skills_json` (cuando esté disponible), usando `REGEXP` con límites de palabra para tokens cortos (`<= 3` chars alfanuméricos como `go`, `ai`, `qa`, `ux`).
  2. Verificar con peticiones `GET /api/fresh-alerts?keywords=go,react` comparando el conteo frente a ofertas reales de Go.
- **KPI / Resultado esperado:** Conteo de alertas frescas veraz y consistente con los resultados que luego verá el usuario al hacer clic o suscribirse.

### [M07-050] Corregir re-envío redundante de ofertas ya indexadas en `index_new_jobs.py`, unificar `index_now.py` y restringir `'localhost'` en `/api/index-job`
- **Prioridad:** `P0` | **Impacto:** `SEO` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [index_new_jobs.py](file:///home/raul/proyecto_empleo/backend/index_new_jobs.py#L34-L139), [index_now.py](file:///home/raul/proyecto_empleo/backend/index_now.py#L1-L54), [index-job/route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/index-job/route.ts#L68-L76), [indexnow-key/route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/indexnow-key/route.ts#L6-L27)
- **Situación actual (Evidencia verificada):**
  1. En `index_new_jobs.py#L40-L43`, la condición SQL `WHERE ... AND (created_at > nine_hours_ago OR (google_indexed_at IS NULL AND created_at > forty_eight_hours_ago))` vuelve a seleccionar **todas las ofertas creadas en las últimas 9 horas aunque ya tengan `google_indexed_at IS NOT NULL`**! En cada ejecución de `run_all.py`, se re-envían las mismas vacantes a Google Indexing API, quemando innecesariamente la cuota estricta de 200 peticiones/día e impidiendo indexar ofertas nuevas en la segunda mitad del día.
  2. `backend/index_now.py` duplica de forma desincronizada el envío a IndexNow sin filtrar `himalayas` ni `google_indexed_at`, y no tiene cobertura de hubs.
  3. En `frontend/app/api/index-job/route.ts#L69`, `allowedHostnames` incluye `'localhost'` sin restringirlo a `process.env.NODE_ENV !== 'production'`.
- **Propuesta de implementación:**
  1. Corregir `index_new_jobs.py#L40-L43` a `AND google_indexed_at IS NULL AND created_at > %s` (48h), excluyendo también fuentes cuya política (`sources_registry.py`) deshabilite `allow_indexing_api` o solo priorizando ofertas con slug válido y `is_featured DESC, (salary_min IS NOT NULL) DESC`.
  2. Deprecar/delegar `index_now.py` en `index_new_jobs.py` (o añadir flag `--indexnow-only`) para mantener una única fuente de verdad con exclusión de Himalayas.
  3. En `frontend/app/api/index-job/route.ts#L69`, excluir `'localhost'` cuando `process.env.NODE_ENV === 'production'`.
  4. Verificar comprobando la query de `index_new_jobs.py` en BD y test de `/api/index-job`.
- **KPI / Resultado esperado:** Ahorro inmediato del 40–70 % de cuota diaria de Google Indexing API y mayor velocidad de indexación orgánica de vacantes recién publicadas.
