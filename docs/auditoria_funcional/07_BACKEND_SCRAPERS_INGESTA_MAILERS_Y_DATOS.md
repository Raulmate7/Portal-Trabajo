# Módulo 07 — Backend Python, Scrapers, Ingesta, Mailers y Modelo MySQL

> **Volver al índice:** [00_INDICE_MAESTRO_AUDITORIA.md](file:///home/raul/proyecto_empleo/docs/auditoria_funcional/00_INDICE_MAESTRO_AUDITORIA.md)  
> **Modo:** Solo lectura (`AUDIT ONLY`) sobre `HEAD` (`c1c80d7`) y verificación en vivo sobre `https://portalempleoit.com`.  
> **Alcance del módulo:** Scrapers (`himalayas`, `remotive`, `remoteok`, `wwr`, `pythonorg`, `workingnomads`, `jobfluent`, `scraper_infoempleo`, `job_aggregator`), lógica (`classifier`, `salary_parser`, `translator`, `dedup`, `tdm`, `ssrf`), `mailer.py` + 8 `send_*.py`, `cleanup_retention.py`, `deactivate_expired_jobs.py` y `least_privilege_users.sql`.

## Resumen Cuantitativo

| Total Hallazgos | P0 - Crítico | P1 - Alto | P2 - Medio | P3 - Mejora/Bajo |
| :---: | :---: | :---: | :---: | :---: |
| **42** | **7** | **23** | **12** | **0** |

---

## Hallazgos Verificados

### `BACK-001` — [Severidad: P0] Ingesta sin filtro IT ni geografía España/Europa en Himalayas y main.py
- **Categoría:** Funcional
- **Esfuerzo:** M
- **Ubicación:** [himalayas.py](file:///home/raul/proyecto_empleo/backend/scrapers/himalayas.py#L7-L76)
- **Diagnóstico verificado:** himalayas.py consulta https://himalayas.app/jobs/api?limit=50 sin filtrar por categoría IT ni por país/región, ingiriendo vacantes no tecnológicas (ej. 'Child Care Policy Specialist', consultoría general) y ofertas de EE.UU. ('Remoto (United States)'). En main.py:112-135 el filtro lockout_phrases solo inspecciona title y el snippet de 200 caracteres, ignorando el campo location y sin descartar ofertas no-IT.
- **Solución recomendada:** Añadir en himalayas.py una lista blanca de categorías IT y filtro estricto sobre locationRestrictions (exigir España/Europa/EMEA/Worldwide o ausencia de exclusividad US/NA/APAC). En main.py:112-135 extender lockout_phrases para validar también el campo location (ej. 'united states', 'usa', 'us only', 'north america', 'canada') y exigir is_it_job(title, desc) antes de insertar.

### `BACK-002` — [Severidad: P0] classify_job carece de puerta de rechazo no-IT y sufre falsos positivos por tokens genéricos
- **Categoría:** Bug Lógico
- **Esfuerzo:** M
- **Ubicación:** [classifier.py](file:///home/raul/proyecto_empleo/backend/logic/classifier.py#L3-L185)
- **Diagnóstico verificado:** classify_job() devuelve siempre 'Otros' cuando max_score == 0 sin ofrecer una puerta de rechazo para ofertas no-IT, y utiliza patrones ambiguos (\bdata\b, \bai\b, \bgo\b, \bsistemas\b, \bsecurity\b, \bnetworks\b, \bexpress\b, \bspring\b) que clasifican roles administrativos, sanitarios o financieros como 'Data & AI' o 'Cloud & DevOps'. Además, en la línea 76 hay un error tipográfico ('analysta de datos').
- **Solución recomendada:** Crear una función is_it_job(title, description) con puntuación mínima y lista negra explícita de roles no-IT (ej. child care, nurse, policy specialist, sales representative, accountant) cuando no exista señal técnica inequívoca en el título; corregir 'analysta de datos' por 'analista de datos' y exigir evidencia contextual en tokens cortos como \bgo\b o \bdata\b.

### `BACK-003` — [Severidad: P0] Scrapers Remotive, WWR y Python.org aceptan vacantes restringidas a EE.UU. sin filtro en location
- **Categoría:** Funcional
- **Esfuerzo:** M
- **Ubicación:** [remotive.py](file:///home/raul/proyecto_empleo/backend/scrapers/remotive.py#L19-L38)
- **Diagnóstico verificado:** A diferencia de remoteok.py (_SPAIN_LOCATION_RE) y workingnomads.py (keywords_europe), remotive.py acepta cualquier candidate_required_location (incluyendo 'USA Only'), wwr.py fija 'location': 'Remoto (Mundial)' sin parsear la restricción geográfica del RSS, y pythonorg.py ingiere ciudades estadounidenses ('Chicago, IL, USA'). main.py no filtra el campo location de estos scrapers internacionales.
- **Solución recomendada:** Aplicar en remotive.py, wwr.py y pythonorg.py un filtro geográfico explícito de elegibilidad para España/Europa/EMEA/Worldwide real (rechazando location con US/USA/United States/Canada/LATAM-only/APAC-only) y unificado en main.py antes de save_jobs().

### `BACK-004` — [Severidad: P0] Badge 'Traducido' sobre textos en inglés: scout salta traducción y enricher omite description_snippet_es
- **Categoría:** UX/Conversión
- **Esfuerzo:** M
- **Ubicación:** [enricher.py](file:///home/raul/proyecto_empleo/backend/agents/enricher.py#L242-L280)
- **Diagnóstico verificado:** scout.py:101 fuerza SKIP_SYNC_TRANSLATION='true', por lo que main.py guarda title_es=NULL y description_snippet_es=NULL. Después, enricher.py solo rellena title_es (líneas 242-243, 261) y nunca traduce description_snippet_es. En frontend/app/job/[id]/page.tsx:600 hasTranslation depende únicamente de !!job.title_es, mostrando el badge 'Traducido' mientras la descripción sigue en inglés.
- **Solución recomendada:** Ampliar EnrichedJobItem y el prompt/persistencia de enricher.py para traducir también description_snippet_es cuando el snippet esté en inglés (preservando el prefijo [Fuente: ...]), o validar en la fuente de datos que title_es/description_snippet_es no se guarden si no hubo traducción real de idioma.

### `BACK-005` — [Severidad: P0] Valor por defecto 'todas' en tech_keywords/location_pref devuelve 0 ofertas en todos los mailers
- **Categoría:** Funcional
- **Esfuerzo:** S
- **Ubicación:** [send_custom_alerts.py](file:///home/raul/proyecto_empleo/backend/send_custom_alerts.py#L45-L58)
- **Diagnóstico verificado:** El esquema de subscribers define DEFAULT 'todas' para tech_keywords y location_pref. send_custom_alerts.py:46-55,261-265 no trata 'todas' como comodín sino que busca WHERE title ILIKE '%todas%' AND location ILIKE '%todas%', devolviendo 0 ofertas. El mismo fallo impide recomendaciones en send_welcome_onboarding.py:52-58, send_instant_featured_alerts.py:193-196 y send_reactivation.py:134-143.
- **Solución recomendada:** Tratar los valores 'todas', 'all', 'cualquiera' (case-insensitive) en tech_keywords y location_pref como ausencia de filtro en get_jobs_for_subscriber(), get_onboarding_jobs(), send_instant_featured_alerts.py y send_reactivation.py.

### `BACK-006` — [Severidad: P0] Expiración inconsistente (45d/85d vs 100d en saved-jobs), LIMIT 40 y purga por updated_at mutable
- **Categoría:** Bug Lógico
- **Esfuerzo:** M
- **Ubicación:** [deactivate_expired_jobs.py](file:///home/raul/proyecto_empleo/backend/deactivate_expired_jobs.py#L49-L285)
- **Diagnóstico verificado:** Existen tres desajustes críticos de expiración: (1) freshness.py y deactivate_expired_jobs.py expiran ofertas a los 45 días y purgan guardadas a los 85 días (45+40), mientras frontend/app/api/auth/saved-jobs/route.ts:35-36 asume 100d/110d; (2) ambos limitan la expiración 45d a LIMIT 40 por ejecución, creando cola infinita si entran >40 ofertas/día; (3) deactivate_expired_jobs.py:195 desactiva dead-links sin rellenar expired_at y las purgas (líneas 248, 261, 279) filtran por updated_at en lugar de COALESCE(expired_at, created_at).
- **Solución recomendada:** Unificar la regla de ciclo de vida (45d activa + 40d gracia = 85d, o ampliar gracia guardada a 55d para alinear con 100d en saved-jobs), procesar expiraciones >45d en lotes hasta agotar pendientes (con tope alto seguro para IndexNow/Google), fijar expired_at = NOW() en el dead-link checker de deactivate_expired_jobs.py y usar COALESCE(expired_at, created_at) en sus DELETE igual que freshness.py.

### `BACK-007` — [Severidad: P0] least_privilege_users.sql omite permisos necesarios en scraper/mailer/migrator y usa *.* global
- **Categoría:** Esquema/SQL
- **Esfuerzo:** S
- **Ubicación:** [least_privilege_users.sql](file:///home/raul/proyecto_empleo/backend/sql/least_privilege_users.sql#L4-L141)
- **Diagnóstico verificado:** least_privilege_users.sql presenta permisos incompatibles: portal_scraper carece de SELECT ON sectors (fallan main.py:54 y pipelines.py:84); portal_mailer carece de SELECT ON users (fallan todos los NOT EXISTS de los mailers), SELECT/INSERT en saved_jobs_reminders, streak_reminders, email_tracking y subscriber_job_notifications; portal_migrator tiene GRANT global ON *.* en lugar de portal_empleo.* y carece de CREATE VIEW para v_ai_*. Además los GRANT sin calificador de BD fallan si no hay USE portal_empleo previo.
- **Solución recomendada:** Calificar todos los GRANT con portal_empleo.<tabla>; añadir SELECT ON portal_empleo.sectors a portal_scraper; añadir SELECT (id, email, email_notifications_enabled, is_active) ON portal_empleo.users y permisos mínimos sobre saved_jobs_reminders, streak_reminders, subscriber_job_notifications, subscriber_skills y email_tracking a portal_mailer; y restringir portal_migrator a portal_empleo.* incluyendo CREATE VIEW y SHOW VIEW.

### `BACK-008` — [Severidad: P1] BeautifulSoup.get_text() sin separador pega palabras entre bloques HTML
- **Categoría:** UX/Conversión
- **Esfuerzo:** XS
- **Ubicación:** [himalayas.py](file:///home/raul/proyecto_empleo/backend/scrapers/himalayas.py#L53-L61)
- **Diagnóstico verificado:** himalayas.py:55 y pythonorg.py:56 llaman a BeautifulSoup(description_html, 'html.parser').get_text() sin separator=' ', concatenando etiquetas bloque adyacentes sin espacio (ej. </p><p> produce 'About the teamThe Talent...') en lugar de usar logic.tdm.truncate_snippet().
- **Solución recomendada:** Reemplazar la extracción manual con BeautifulSoup.get_text() en himalayas.py y pythonorg.py por logic.tdm.truncate_snippet(description_html, 200) o usar get_text(separator=' ', strip=True) normalizando espacios múltiples.

### `BACK-009` — [Severidad: P1] Pool de 2 hilos en translator.py se agota tras timeouts y devuelve texto original sin señal de fallo
- **Categoría:** Rendimiento/CWV
- **Esfuerzo:** S
- **Ubicación:** [translator.py](file:///home/raul/proyecto_empleo/backend/logic/translator.py#L13-L94)
- **Diagnóstico verificado:** _TRANSLATE_EXECUTOR tiene max_workers=2 (línea 13). Cuando future.result(timeout=8.0) expira (línea 72), Python no cancela la petición de red bloqueada dentro del hilo, agotando los 2 workers y forzando timeouts en cascada que abren el circuit breaker. Además, el fallback (línea 93) devuelve el texto original en inglés, y el placeholder usa matches[0] causando cambios de mayúsculas en repeticiones.
- **Solución recomendada:** Sustituir el ThreadPoolExecutor compartido bloqueante por llamadas con timeout HTTP nativo o workers dedicados desechables/mayor pool con backoff; devolver None o un flag de éxito cuando falle la traducción para no marcar texto inglés como traducido, y preservar el case original por cada ocurrencia con una función lambda en re.sub.

### `BACK-010` — [Severidad: P1] Remotive, WorkingNomads y Python.org omiten la puerta TDM/robots.txt (is_scraping_allowed)
- **Categoría:** Seguridad/RGPD
- **Esfuerzo:** XS
- **Ubicación:** [remotive.py](file:///home/raul/proyecto_empleo/backend/scrapers/remotive.py#L3-L16)
- **Diagnóstico verificado:** remotive.py, workingnomads.py y pythonorg.py nunca invocan tdm.is_scraping_allowed(url) ni tdm.is_scraping_allowed(url, response.headers) para validar robots.txt, TDM-Reservation y X-Robots-Tag (pese a que remotive.py y workingnomads.py importan la función), incumpliendo el control TDM fail-closed exigido.
- **Solución recomendada:** Ejecutar is_scraping_allowed(url) antes de safe_http_get y is_scraping_allowed(url, response.headers) tras la respuesta en remotive.py, workingnomads.py y pythonorg.py, abortando con lista vacía si devuelve False.

### `BACK-011` — [Severidad: P1] ScraperHttpClient.get() ignora self.session y Retry: cero reintentos/backoff reales
- **Categoría:** Bug Lógico
- **Esfuerzo:** S
- **Ubicación:** [scraper_http.py](file:///home/raul/proyecto_empleo/backend/logic/scraper_http.py#L26-L61)
- **Diagnóstico verificado:** ScraperHttpClient.__init__ configura un urllib3.Retry(total=3, backoff_factor=0.8) montado sobre self.session (líneas 26-35), pero get() (línea 49) llama a safe_http_get() directamente ignorando self.session y sin aplicar ningún reintento ni backoff. Además, circuit_open nunca expira (sin cooldown).
- **Solución recomendada:** Implementar el bucle de reintentos con backoff exponencial + jitter dentro de ScraperHttpClient.get() envolviendo safe_http_get() para códigos [429, 500, 502, 503, 504] y errores de red transitorios, eliminar el montaje muerto de self.session y añadir circuit_open_until con enfriamiento temporal.

### `BACK-012` — [Severidad: P1] Pipeline Scrapy omite resolve_dns=True, parser salarial y deduplicación difusa 14d
- **Categoría:** Funcional
- **Esfuerzo:** M
- **Ubicación:** [pipelines.py](file:///home/raul/proyecto_empleo/backend/job_aggregator/pipelines.py#L37-L104)
- **Diagnóstico verificado:** PostgresPipeline en Scrapy valida URLs con resolve_dns=False (línea 38) en lugar de resolve_dns=True (gap anti-SSRF), no ejecuta parse_salary ni extract_salary_from_text, omite la deduplicación de 14 días + Jaccard >= 0.85 de main.py (solo mira 48h exacto), y consulta item['url_source'] sin strip en la línea 48.
- **Solución recomendada:** Unificar la lógica de pipelines.py con main.py: usar is_safe_public_url(url_source, resolve_dns=True), parsear salario con salary_parser, aplicar dedup de 14 días + Jaccard >= 0.85 y usar siempre la variable url_source saneada en todas las consultas SQL.

### `BACK-013` — [Severidad: P1] Deduplicación en main.py consulta dedup_hash sin índice y silencia errores sin rollback
- **Categoría:** Rendimiento/CWV
- **Esfuerzo:** S
- **Ubicación:** [main.py](file:///home/raul/proyecto_empleo/backend/main.py#L66-L108)
- **Diagnóstico verificado:** main.py:86 ejecuta SELECT id FROM jobs WHERE (dedup_hash = %s OR (title = %s AND company = %s)) AND created_at > NOW() - INTERVAL '14 days' sin índice sobre jobs.dedup_hash ni (company, work_mode, created_at). En la línea 106 silencia excepciones (except Exception: pass) sin rollback(), y omite dedup_hash/Jaccard si company == 'Desconocida'. Además resuelve DNS síncronamente por cada URL sin caché local.
- **Solución recomendada:** Añadir índice aditivo en consolidate_production_schema.py para jobs(dedup_hash) y jobs(company, work_mode, created_at); evitar swallow silencioso con conn.rollback() y log en main.py:106; y cachear la resolución DNS por dominio durante la ejecución del lote save_jobs().

### `BACK-014` — [Severidad: P1] run_all.py ejecuta bots sociales deshabilitados, usa lock en /tmp y depende de CWD
- **Categoría:** Agentes/SRE
- **Esfuerzo:** S
- **Ubicación:** [run_all.py](file:///home/raul/proyecto_empleo/backend/run_all.py#L16-L247)
- **Diagnóstico verificado:** run_all.py ejecuta los 7 bots sociales deshabilitados (linkedin_bot, mastodon_bot, pinterest_bot, threads_bot, youtube_shorts_bot, tiktok_bot, bluesky_bot) y generate_press_release.py/podcast_script.py pese a estar desacoplados (is_enabled=False), generando fallos en FAILED_STEPS y salida exit 1. También crea /tmp/portal_run_all.lock en /tmp en lugar de PORTAL_RUNTIME_DIR y asume CWD fijo en backend/.
- **Solución recomendada:** Gobernar los pasos sociales y generadores opcionales tras flags explícitos (ej. ENABLE_SOCIAL_BOTS=true, por defecto false) para alinearlos con messenger.py; mover el fichero de lock a logic.runtime_paths.get_runtime_dir(); y fijar os.chdir(os.path.dirname(os.path.abspath(__file__))) al inicio.

### `BACK-015` — [Severidad: P1] salary_parser.py multiplica por 12 rangos '50 - 70k' e ignora salarios >= 100.000 en snippets
- **Categoría:** Bug Lógico
- **Esfuerzo:** S
- **Ubicación:** [salary_parser.py](file:///home/raul/proyecto_empleo/backend/logic/salary_parser.py#L46-L142)
- **Diagnóstico verificado:** En parse_salary (línea 52), cualquier salario donde numbers[0] < 6000 activa is_monthly (multiplier=12), rompiendo rangos como '50 - 70k' ($50 -> 50*12=600 y 70000*12=840000, ambos descartados por <5000 o >500000). Por su parte, extract_salary_from_text (líneas 128-132) usa \d{2}[.,]\d{3}, ignorando todos los salarios de 6 cifras (>= 100.000).
- **Solución recomendada:** Evitar inferir is_monthly cuando el texto contiene el sufijo 'k' o cuando el segundo número del rango ya es >= 6000 (propagando 'k' al primer operando en '50 - 70k'); y ampliar extract_salary_from_text a \d{2,3}[.,]\d{3} para capturar salarios >= 100.000.

### `BACK-016` — [Severidad: P1] enricher.py descarta la divisa (USD/GBP) al guardar salary_min/salary_max como EUR
- **Categoría:** Bug Lógico
- **Esfuerzo:** S
- **Ubicación:** [enricher.py](file:///home/raul/proyecto_empleo/backend/agents/enricher.py#L154-L161)
- **Diagnóstico verificado:** enricher.py:156 desempaqueta p_min, p_max, _curr = parse_salary(salary_str) descartando _curr y guardando cifras en USD/GBP directamente en salary_min/salary_max sin conversión a EUR ni actualizar salary_currency. main.py también almacena salary_min/salary_max en moneda origen sin normalizar a EUR mediante parse_salary_eur().
- **Solución recomendada:** Usar parse_salary_eur() en enricher.py cuando se normalicen salary_min/salary_max a EUR (con salary_currency='EUR') o persistir explícitamente salary_currency detectada en main.py y enricher.py para evitar mezclar USD y EUR en los rangos y medias.

### `BACK-017` — [Severidad: P1] build_seo_metrics.py eclipsa ciudades en 'Remoto (Madrid)', cuenta rechazadas y trunca backfill a 2000
- **Categoría:** SEO
- **Esfuerzo:** S
- **Ubicación:** [build_seo_metrics.py](file:///home/raul/proyecto_empleo/backend/build_seo_metrics.py#L70-L276)
- **Diagnóstico verificado:** detect_city() en build_seo_metrics.py coloca ('remoto', ...) primero en CITY_PATTERNS, por lo que ubicaciones como 'Remoto (Madrid)' se asignan solo a 'remoto' y quedan excluidas del hub de Madrid. Además, build_metrics() no excluye moderation_status IN ('flagged_ai', 'manual_rejected') y trunca backfill_updates[:2000] sin ORDER BY.
- **Solución recomendada:** Evaluar primero ciudades españolas concretas en detect_city() antes del fallback 'remoto' (manteniendo work_mode='remote' por separado); filtrar moderation_status NOT IN ('flagged_ai', 'manual_rejected') en la consulta de jobs; y procesar backfill_updates por lotes completos en lugar de truncar a 2000.

### `BACK-018` — [Severidad: P1] Colisión de subscribers.last_sent_at entre mailer.py, alertas y reactivación
- **Categoría:** Bug Lógico
- **Esfuerzo:** M
- **Ubicación:** [send_custom_alerts.py](file:///home/raul/proyecto_empleo/backend/send_custom_alerts.py#L191-L296)
- **Diagnóstico verificado:** mailer.py:590, send_custom_alerts.py:293 y send_reactivation.py:237 sobrescriben la misma columna subscribers.last_sent_at. Un envío del newsletter semanal en mailer.py bloquea las alertas personalizadas semanales durante 6 días en send_custom_alerts.py:194, y send_reactivation.py reinicia last_sent_at al enviar el correo de reactivación aunque el usuario no lo abra, burlando el sunset de 45 días.
- **Solución recomendada:** Separar los marcadores temporales añadiendo columnas aditivas idempotentes en consolidate_production_schema.py (ej. newsletter_last_sent_at, alert_last_sent_at) o registrar cada tipo de envío en email_deliveries por campaign_key sin pisar last_sent_at desde send_reactivation.py.

### `BACK-019` — [Severidad: P1] Recordatorios de guardadas y racha omiten tracking, ejecutan DDL en runtime y desinforman caducidad
- **Categoría:** Funcional
- **Esfuerzo:** S
- **Ubicación:** [send_saved_jobs_reminder.py](file:///home/raul/proyecto_empleo/backend/send_saved_jobs_reminder.py#L70-L190)
- **Diagnóstico verificado:** send_saved_jobs_reminder.py y send_streak_reminder.py no usan build_track_click_url ni build_track_open_url (no registran interacciones en email_tracking), ejecutan CREATE TABLE IF NOT EXISTS en runtime (falla bajo portal_mailer sin privilegios DDL) y omiten email_renderer.py. Además, send_saved_jobs_reminder.py:72 indica que las ofertas expiran en 25-30 días (contradiciendo 45d/100d).
- **Solución recomendada:** Eliminar setup_table() en runtime (las tablas ya existen en consolidate_production_schema.py), usar build_track_click_url/build_track_open_url y logic/email_renderer.py en ambos scripts, y alinear el texto de caducidad con la política real de ciclo de vida.

### `BACK-020` — [Severidad: P1] Scripts send_*.py sin soporte Resend, sin reconexión/backoff SMTP ni supresión por hard bounce
- **Categoría:** Agentes/SRE
- **Esfuerzo:** M
- **Ubicación:** [send_custom_alerts.py](file:///home/raul/proyecto_empleo/backend/send_custom_alerts.py#L213-L305)
- **Diagnóstico verificado:** Ninguno de los scripts send_*.py (send_custom_alerts, send_instant_featured_alerts, send_welcome_onboarding, send_reactivation, send_referral_notifications, send_saved_jobs_reminder, send_streak_reminder) soporta Resend API ni aplica reconexión por micro-lotes, backoff exponencial ante 4xx/SMTPServerDisconnected ni inserción en email_suppression_list ante SMTPRecipientsRefused (a diferencia de mailer.py:548-586). Un fallo de socket aborta todos los envíos restantes.
- **Solución recomendada:** Extraer un cliente SMTP/Resend compartido en backend/logic/ (ej. email_transport.py) con soporte Resend HTTP + fallback SMTP TLS, reconexión cada 50 mensajes, backoff exponencial en errores transitorios y registro de hard bounces en email_suppression_list, reutilizándolo en mailer.py y todos los send_*.py.

### `BACK-021` — [Severidad: P1] Tablas email_deliveries y subscriber_job_notifications sin usar; riesgo de duplicados en alertas instantáneas
- **Categoría:** Bug Lógico
- **Esfuerzo:** M
- **Ubicación:** [send_instant_featured_alerts.py](file:///home/raul/proyecto_empleo/backend/send_instant_featured_alerts.py#L119-L238)
- **Diagnóstico verificado:** Las tablas email_deliveries y subscriber_job_notifications definidas en consolidate_production_schema.py:472-493 no son utilizadas por ningún mailer. En send_instant_featured_alerts.py:210-237, si el bucle falla tras enviar a parte de matching_emails, last_instant_alert_sent_at queda NULL y la siguiente ejecución reenvía duplicados a quienes ya lo recibieron. Además la consulta (línea 122) no comprueba featured_expires_at > NOW().
- **Solución recomendada:** Registrar cada envío en email_deliveries / subscriber_job_notifications antes o inmediatamente después de cada entrega para garantizar idempotencia por (subscriber_email, job_id/campaign_key), y filtrar (featured_expires_at IS NULL OR featured_expires_at > NOW()) en send_instant_featured_alerts.py:122.

### `BACK-022` — [Severidad: P1] 8 scripts de correo/Telegram/IndexNow generan slugs sin title_es rompiendo paridad canónica
- **Categoría:** SEO
- **Esfuerzo:** S
- **Ubicación:** [mailer.py](file:///home/raul/proyecto_empleo/backend/mailer.py#L80-L402)
- **Diagnóstico verificado:** mailer.py (líneas 81, 268, 374, 400), send_custom_alerts.py, send_instant_featured_alerts.py, send_reactivation.py, send_welcome_onboarding.py, telegram_bot.py, telegram_digest.py e index_now.py no seleccionan jobs.title_es ni lo pasan a get_job_slug(..., title_es=...), generando URLs con slug inglés cuando la oferta tiene slug canónico en español.
- **Solución recomendada:** Incluir title_es en el SELECT de ofertas de mailer.py, todos los send_*.py, telegram_bot.py, telegram_digest.py e index_now.py y pasarlo explícitamente como title_es=title_es a get_job_slug().

### `BACK-023` — [Severidad: P1] Fallback SQL en send_referral_notifications.py omite filtros RGPD y envía progreso erróneo >= 4
- **Categoría:** Seguridad/RGPD
- **Esfuerzo:** S
- **Ubicación:** [send_referral_notifications.py](file:///home/raul/proyecto_empleo/backend/send_referral_notifications.py#L215-L278)
- **Diagnóstico verificado:** En send_referral_notifications.py:215-229, el bloque except ejecuta una consulta fallback que omite la exclusión de email_suppression_list y users.email_notifications_enabled = FALSE (y repite AND confirmed_at IS NOT NULL). Además, para usuarios con >= 4 referidos (líneas 245-251), envía el email de progreso diciendo '4 / 3 amigos registrados... al llegar a 3 referidos' y nunca actualiza subscribers.referrals_count.
- **Solución recomendada:** Eliminar el fallback que relaja filtros RGPD (mantener siempre email_suppression_list y users.email_notifications_enabled), cortar las notificaciones de progreso una vez alcanzado el hito >= 3 (o usar una plantilla de hito extra) y sincronizar subscribers.referrals_count.

### `BACK-024` — [Severidad: P1] Filtros RGPD inconsistentes: reactivación sin marketing_accepted y onboarding a recordatorios puntuales
- **Categoría:** Seguridad/RGPD
- **Esfuerzo:** S
- **Ubicación:** [send_reactivation.py](file:///home/raul/proyecto_empleo/backend/send_reactivation.py#L73-L95)
- **Diagnóstico verificado:** send_reactivation.py:74-95 envía correos de reactivación sin exigir marketing_accepted = TRUE y nunca actualiza reactivation_stage ni reactivation_last_sent_at. Por otro lado, send_welcome_onboarding.py:243-261 no excluye suscriptores con source IN ('saved_jobs_reminder', 'streak_reminder'), enviando secuencia completa de bienvenida a usuarios que solo pidieron un recordatorio puntual.
- **Solución recomendada:** Exigir COALESCE(marketing_accepted, FALSE) = TRUE en send_reactivation.py y registrar reactivation_stage/reactivation_last_sent_at; y excluir source IN ('saved_jobs_reminder', 'streak_reminder') (y tech_keywords LIKE 'origen:%') en send_welcome_onboarding.py.

### `BACK-025` — [Severidad: P1] Fallback en tracking.py expone email en claro (PII) en HTML si no coincide el regex de base_url
- **Categoría:** Seguridad/RGPD
- **Esfuerzo:** XS
- **Ubicación:** [tracking.py](file:///home/raul/proyecto_empleo/backend/logic/tracking.py#L78-L91)
- **Diagnóstico verificado:** En replace_placeholder_tracking_links() (líneas 89-90), tras aplicar pattern.sub sobre base_url/api/track-click..., se ejecuta .replace('##EMAIL##', urllib.parse.quote(email...)) de forma incondicional. Si algún enlace no coincide con el regex exacto (p. ej. diferencia de esquema o atributo), expone el email en claro (PII) dentro de la URL del HTML enviado.
- **Solución recomendada:** Eliminar el reemplazo residual con email en claro en las líneas 89-90; si quedan placeholders ##EMAIL## sin envolver en token opaco AES-256-GCM, reemplazarlos por cadena vacía o lanzar error para garantizar fail-closed sin fuga de PII.

### `BACK-026` — [Severidad: P1] cleanup_retention.py compara revoked_magic_tokens (ms) contra UNIX_TIMESTAMP() (s) y nunca purga
- **Categoría:** Bug Lógico
- **Esfuerzo:** XS
- **Ubicación:** [cleanup_retention.py](file:///home/raul/proyecto_empleo/backend/cleanup_retention.py#L57-L61)
- **Diagnóstico verificado:** frontend/lib/magicTokens.ts:58,82 inserta revoked_magic_tokens.expires_at en milisegundos (Date.now() + ttlMs), pero cleanup_retention.py:59 ejecuta DELETE FROM revoked_magic_tokens WHERE expires_at < UNIX_TIMESTAMP() (en segundos, 1000x menor), a diferencia del resto de tablas que usan UNIX_TIMESTAMP() * 1000. Las filas expiradas nunca se purgan.
- **Solución recomendada:** Corregir la condición en cleanup_retention.py:59 a expires_at < UNIX_TIMESTAMP() * 1000 (igual que revoked_admin_sessions y admin_trusted_devices).

### `BACK-027` — [Severidad: P1] Shim psycopg2.py sin autocommit real ni soporte ANY(table.col)/INTERVAL y db_helper sin strip de ?query
- **Categoría:** Esquema/SQL
- **Esfuerzo:** S
- **Ubicación:** [psycopg2.py](file:///home/raul/proyecto_empleo/backend/psycopg2.py#L126-L222)
- **Diagnóstico verificado:** ConnectionWrapper en psycopg2.py no implementa propiedad autocommit, por lo que apply_indexes.py:21 ('conn.autocommit = True') crea un atributo inerte dejando MySQL en autocommit=False sin commit(). Además _translate_sql (líneas 187-211) falla con table.col = ANY(%s), ignora ON CONFLICT ... DO UPDATE, solo traduce INTERVAL en hours/days, y db_helper.py:19 no limpia '?query' de DATABASE_URL.
- **Solución recomendada:** Implementar property/setter autocommit en ConnectionWrapper delegando en self.conn.autocommit(bool(val)); ampliar _translate_sql para calificadores de tabla en ANY(%s) ([\w.]+) e intervalos en minute/week/month; y añadir .split('?')[0] al parseo de database en db_helper.py:19.

### `BACK-028` — [Severidad: P1] Índices faltantes (dedup_hash, url_source, salary_range) y desalineación con apply_indexes/database_optimization.sql
- **Categoría:** Esquema/SQL
- **Esfuerzo:** S
- **Ubicación:** [consolidate_production_schema.py](file:///home/raul/proyecto_empleo/backend/consolidate_production_schema.py#L176-L1064)
- **Diagnóstico verificado:** consolidate_production_schema.py duplica ('is_premium', ...) en sub_columns (líneas 177 y 200), omite idx_jobs_salary_range (presente en database_optimization.sql:410), y omite índices en jobs.dedup_hash y jobs.url_source(255) usados en cada inserción. En paralelo, apply_indexes.py:53 crea idx_jobs_search sobre (title, company, location) distinto a ft_jobs_search (title, company, description_snippet).
- **Solución recomendada:** Añadir de forma aditiva e idempotente en consolidate_production_schema.py los índices idx_jobs_dedup_hash, idx_jobs_url_source (prefijo 255) e idx_jobs_salary_range; eliminar la tupla duplicada de is_premium en sub_columns; y retirar o alinear apply_indexes.py y database_optimization.sql con la fuente única de verdad.

### `BACK-029` — [Severidad: P1] index_new_jobs.py envía /empleos/* (404) y monitor_search_console consulta /sitemap/1.xml (404)
- **Categoría:** SEO
- **Esfuerzo:** XS
- **Ubicación:** [index_new_jobs.py](file:///home/raul/proyecto_empleo/backend/index_new_jobs.py#L76-L83)
- **Diagnóstico verificado:** index_new_jobs.py:80 envía URLs /empleos/<category> a IndexNow cuando el frontend Next.js solo dispone de /trabajos/[sector] (generando 404). Por su parte, monitor_search_console.py:257 consulta /sitemap/1.xml y /sitemap/2.xml (404) en vez de /sitemaps/jobs-active/1, disparando falsas alertas SEO por Telegram en cada ejecución.
- **Solución recomendada:** Corregir la ruta en index_new_jobs.py:80 a /trabajos/{slugify(category)} (mapeando 'Otros' a 'informatica-tecnologia') y actualizar monitor_search_console.py:257 para consultar /sitemaps/jobs-active/1 y /sitemaps/jobs-active/2.

### `BACK-030` — [Severidad: P1] Generadores editoriales usan HTTP crudo sin google-genai/llm_router, omiten post_type y referencian Vercel
- **Categoría:** Agentes/SRE
- **Esfuerzo:** M
- **Ubicación:** [generate_weekly_article.py](file:///home/raul/proyecto_empleo/backend/generate_weekly_article.py#L58-L395)
- **Diagnóstico verificado:** generate_news_post.py, generate_weekly_article.py y generate_podcast_script.py realizan peticiones HTTP directas a generativelanguage.googleapis.com con modelo 'gemini-4-hydrogen' sin usar el SDK oficial google-genai ni agents/llm_router.py (sin control de cuotas). Además, generate_news_post.py y generate_trends_post.py omiten post_type ('news'/'trends'), generate_weekly_article.py:322 usa lista negra anti-XSS en lugar de bleach y su prompt (línea 59) aún referencia Vercel.
- **Solución recomendada:** Migrar los generadores editoriales al cliente google-genai vía agents/llm_router.py (o delegar completamente en agents/seo_writer.py), fijar post_type explícito al insertar en blog_posts, usar bleach.clean() por lista blanca y eliminar referencias obsoletas a Vercel.

### `BACK-031` — [Severidad: P2] tdm.py sin Lock en _ROBOTS_CACHE, User-Agent inconsistente y sin meta tdm-reservation
- **Categoría:** Agentes/SRE
- **Esfuerzo:** S
- **Ubicación:** [tdm.py](file:///home/raul/proyecto_empleo/backend/logic/tdm.py#L12-L74)
- **Diagnóstico verificado:** _ROBOTS_CACHE (línea 12) se lee y escribe sin threading.Lock pese a que main.py:207 ejecuta 4 scrapers en hilos concurrentes, y crece sin límite de entradas. Además, is_scraping_allowed usa user_agent='PortalTrabajoITBot' distinto al de scraper_http.py (que incluye 'PortalTrabajoITBot/1.1') y no inspecciona <meta name="tdm-reservation" content="1"> en HTML.
- **Solución recomendada:** Proteger _ROBOTS_CACHE con threading.Lock y límite LRU/TTL; unificar la cadena User-Agent entre tdm.py y scraper_http.py; y añadir comprobación opcional de meta tdm-reservation en respuestas HTML.

### `BACK-032` — [Severidad: P2] job_spider.py usa selector xpath('..//..') frágil y omite cabeceras TDM-Reservation/X-Robots-Tag
- **Categoría:** Funcional
- **Esfuerzo:** S
- **Ubicación:** [job_spider.py](file:///home/raul/proyecto_empleo/backend/job_aggregator/spiders/job_spider.py#L30-L110)
- **Diagnóstico verificado:** JobSpider extrae empresa y ubicación subiendo con el selector frágil link.xpath('..//..') (línea 48), evalúa len(title) < 5 antes de hacer strip() y no comprueba cabeceras TDM-Reservation ni X-Robots-Tag en response.headers (ROBOTSTXT_OBEY solo cubre robots.txt). Además hardcodea description_snippet='Oferta de TecnoEmpleo' y salary='Consultar'.
- **Solución recomendada:** Verificar TDM-Reservation y X-Robots-Tag en parse() al inicio de la respuesta, hacer title.strip() antes de comprobar longitud mínima, usar selectores CSS de contenedor específicos de Tecnoempleo y extraer salario/extracto corto cuando estén visibles en la tarjeta del listado.

### `BACK-033` — [Severidad: P2] Concatenación insegura de URLs y ausencia de validación SSRF por oferta en JobFluent y Stratos
- **Categoría:** Seguridad/RGPD
- **Esfuerzo:** XS
- **Ubicación:** [jobfluent.py](file:///home/raul/proyecto_empleo/backend/scrapers/jobfluent.py#L37-L60)
- **Diagnóstico verificado:** jobfluent.py:38 ('https://www.jobfluent.com' + href) y scraper_infoempleo.py:54 ('https://www.stratos-ad.com' + href) concatenan href por suma de cadenas sin urllib.parse.urljoin. Además, scraper_infoempleo.py inserta url_source en MySQL sin validar is_safe_public_url(url, resolve_dns=True).
- **Solución recomendada:** Usar urllib.parse.urljoin(base_url, href) en jobfluent.py y scraper_infoempleo.py, y validar cada url_source con logic.ssrf.is_safe_public_url(link, resolve_dns=True) antes de devolverla o insertarla.

### `BACK-034` — [Severidad: P2] scraper_infoempleo.py calcula dedup_hash pero nunca deduplica por él
- **Categoría:** Bug Lógico
- **Esfuerzo:** S
- **Ubicación:** [scraper_infoempleo.py](file:///home/raul/proyecto_empleo/backend/scraper_infoempleo.py#L88-L129)
- **Diagnóstico verificado:** scraper_infoempleo.py calcula dedup_hash (línea 105) únicamente para insertarlo, pero guardar_en_bd() solo deduplica por url_source exacto (líneas 89-99), permitiendo duplicados por dedup_hash dentro del mismo lote o frente a ofertas ya existentes de otras fuentes/URLs.
- **Solución recomendada:** Añadir comprobación de dedup_hash en ventana de 14 días (en BD y dentro del lote en memoria) en guardar_en_bd() de scraper_infoempleo.py, alineado con main.py.

### `BACK-035` — [Severidad: P2] email_renderer.py y _base.html sin usar; pies LSSI-CE incompletos y Subjects sin sanitize_header
- **Categoría:** Seguridad/RGPD
- **Esfuerzo:** S
- **Ubicación:** [email_renderer.py](file:///home/raul/proyecto_empleo/backend/logic/email_renderer.py#L1-L25)
- **Diagnóstico verificado:** logic/email_renderer.py y templates/emails/_base.html no se utilizan en ningún script de envío. Como consecuencia, 6 de los 7 send_*.py (todos salvo send_custom_alerts.py y mailer.py) omiten get_legal_footer_identity() (sin NIF, titular ni domicilio exigidos por LSSI-CE Art. 10), y send_saved_jobs_reminder.py / send_streak_reminder.py no aplican sanitize_header() al Subject.
- **Solución recomendada:** Migrar las plantillas HTML embebidas en mailer.py y los send_*.py para renderizar sobre logic/email_renderer.py (_base.html) inyectando siempre get_legal_footer_identity() y aplicando sanitize_header() a todas las cabeceras.

### `BACK-036` — [Severidad: P2] Lock diario OneSignal en /tmp bloquea avisos posteriores y falla si la respuesta no es JSON
- **Categoría:** Agentes/SRE
- **Esfuerzo:** XS
- **Ubicación:** [send_push_notifications.py](file:///home/raul/proyecto_empleo/backend/send_push_notifications.py#L46-L164)
- **Diagnóstico verificado:** send_push_notifications.py:48 crea un fichero de lock diario en tempfile.gettempdir() (/tmp) en lugar de PORTAL_RUNTIME_DIR, y tras un envío exitoso bloquea cualquier otra notificación push durante todo el día aunque ingresen nuevas oleadas de >= 20 ofertas. Además, response.json() (línea 156) lanzará JSONDecodeError si OneSignal devuelve un 502/504 HTML.
- **Solución recomendada:** Mover el control de frecuencia/lock de OneSignal a PORTAL_RUNTIME_DIR (o MySQL metrics_ingest_state con ventana mínima de horas en vez de bloqueo de día completo) y parsear response.json() de forma defensiva tras validar response.status_code.

### `BACK-037` — [Severidad: P2] mailer.py enlaza a slug de blog erróneo y calcula salario top sin conversión FX
- **Categoría:** UX/Conversión
- **Esfuerzo:** XS
- **Ubicación:** [mailer.py](file:///home/raul/proyecto_empleo/backend/mailer.py#L126-L432)
- **Diagnóstico verificado:** mailer.py:430 enlaza al slug inexistente/desactualizado /blog/guia-salarios-programadores-espana-2026 (en insert_editorial_articles.py:85 es salario-programador-espana-guia-sueldos-2026). Asimismo, el bloque 'Sueldo top de la semana' (líneas 126-148) extrae números brutos sin distinguir USD vs EUR ni usar salary_min/salary_max/parse_salary_eur().
- **Solución recomendada:** Corregir el enlace del artículo en mailer.py:430 (o consultarlo dinámicamente en blog_posts) y utilizar salary_min/salary_max/salary_currency con parse_salary_eur() para calcular el salario top semanal en EUR.

### `BACK-038` — [Severidad: P2] Agregación de email_tracking en cleanup_retention.py no es atómica y puede duplicar contadores
- **Categoría:** Bug Lógico
- **Esfuerzo:** S
- **Ubicación:** [cleanup_retention.py](file:///home/raul/proyecto_empleo/backend/cleanup_retention.py#L12-L32)
- **Diagnóstico verificado:** cleanup_retention.py consolida email_tracking > 180 días en email_tracking_daily sumando opens_count + VALUES(opens_count) en la tarea 1 (líneas 15-27) y borra en la tarea 2 (línea 31) en transacciones separadas. Si la tarea 2 falla o transcurre tiempo entre ambas consultas con NOW(), los contadores diarios se duplican en reintentos.
- **Solución recomendada:** Ejecutar la agregación y el borrado de email_tracking dentro de la misma transacción con un único cutoff temporal fijo (ej. @cutoff := NOW() - INTERVAL 180 DAY) para garantizar atomicidad e idempotencia.

### `BACK-039` — [Severidad: P2] consolidate_production_schema.py aborta si existe DB_PROXY_URL y silencia errores ALTER TABLE
- **Categoría:** Esquema/SQL
- **Esfuerzo:** XS
- **Ubicación:** [consolidate_production_schema.py](file:///home/raul/proyecto_empleo/backend/consolidate_production_schema.py#L18-L150)
- **Diagnóstico verificado:** consolidate_production_schema.py:25 aborta inmediatamente (sys.exit(1)) si DB_PROXY_URL existe en el entorno incluso cuando MYSQL_HOST o DATABASE_URL directos están configurados. Además, las migraciones de job_columns/sub_columns (líneas 142-149, 202-209) capturan toda Exception e imprimen solo una nota sin fallar si falta permiso ALTER.
- **Solución recomendada:** Eliminar la dependencia de DB_PROXY_URL en get_executor() (db_proxy.php está retirado) y propagar excepciones reales de DDL cuando no sean errores idempotentes conocidos de columna existente.

### `BACK-040` — [Severidad: P2] Bugs en generadores de reportes: sintaxis JS en Python, fecha fija, IndexError y datos simulados
- **Categoría:** Bug Lógico
- **Esfuerzo:** S
- **Ubicación:** [generate_market_report.py](file:///home/raul/proyecto_empleo/backend/generate_market_report.py#L64-L200)
- **Diagnóstico verificado:** generate_market_report.py contiene código JavaScript en Python ('avg_sal.toLocaleString' en línea 197) con .replace(',', '.') aplicado a toda la fila, fecha fija 'Junio 2026' (línea 177) y omite conversión FX en salarios. En generate_trends_post.py:157-158 se indexa top_volume[0] y top_growth[0] sin validar listas no vacías (IndexError), y generate_press_release.py:12-22 usa cifras falsas hardcodeadas.
- **Solución recomendada:** Corregir el formateo numérico y fecha dinámica en generate_market_report.py usando parse_salary_eur(); proteger los índices top_volume/top_growth cuando no haya datos suficientes en generate_trends_post.py; y conectar fetch_exclusive_data() de generate_press_release.py a consultas reales de MySQL o deshabilitarlo hasta implementarlo.

### `BACK-041` — [Severidad: P2] image_generator.py usa dominio .es antiguo y refresh_old_articles.py re-fecha sin actualizar contenido
- **Categoría:** SEO
- **Esfuerzo:** XS
- **Ubicación:** [image_generator.py](file:///home/raul/proyecto_empleo/backend/logic/image_generator.py#L133-L156)
- **Diagnóstico verificado:** image_generator.py:134 estampa el dominio antiguo 'portalempleoit.es' en el botón de las tarjetas sociales y su __main__ guarda 'test_card.png' en el CWD del repo. Por otro lado, refresh_old_articles.py:48-52 actualiza únicamente blog_posts.date a hoy sin comprobar post_type='evergreen' ni refrescar contenido antes de enviarlo a IndexNow.
- **Solución recomendada:** Actualizar la marca en image_generator.py:134 a 'portalempleoit.com' y usar get_runtime_dir() en __main__; y limitar refresh_old_articles.py a post_type='evergreen' actualizando datos/estadísticas reales antes de re-fechar e indexar.

### `BACK-042` — [Severidad: P2] Scripts DDL legacy incompatibles con MySQL 8, esquema divergente en blog_posts y rutas retiradas
- **Categoría:** Esquema/SQL
- **Esfuerzo:** S
- **Ubicación:** [add_b2b_monetization_tables.py](file:///home/raul/proyecto_empleo/backend/add_b2b_monetization_tables.py#L1-L94)
- **Diagnóstico verificado:** Persisten 15+ scripts DDL legacy en backend/ (add_*.py, migrate_v2.py, create_table.py, insert_editorial_articles.py) con sintaxis incompatible en MySQL 8 (ADD COLUMN IF NOT EXISTS, SERIAL, NUMERIC), esquema divergente en blog_posts (slug PRIMARY KEY en insert_editorial_articles.py:201), o invocando db_proxy.php retirado (add_b2b_monetization_tables.py:10). Además, run_migration.sh:70 ejecuta import_json_to_mysql.py sin ALLOW_LEGACY_MIGRATION=true y cae a /tmp para logs.
- **Solución recomendada:** Retirar o bloquear con guardia explícita hacia consolidate_production_schema.py los scripts add_*.py/migrate_v2.py/insert_editorial_articles.py/run_migration.sh obsoletos, manteniendo consolidate_production_schema.py como única fuente DDL idempotente para MySQL 8.
