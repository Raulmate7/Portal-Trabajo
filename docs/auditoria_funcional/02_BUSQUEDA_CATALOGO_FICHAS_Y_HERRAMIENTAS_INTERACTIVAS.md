# Módulo 02 — Búsqueda, Catálogo, Fichas de Oferta y Herramientas Interactivas

> **Volver al índice:** [00_INDICE_MAESTRO_AUDITORIA.md](file:///home/raul/proyecto_empleo/docs/auditoria_funcional/00_INDICE_MAESTRO_AUDITORIA.md)  
> **Modo:** Solo lectura (`AUDIT ONLY`) sobre `HEAD` (`c1c80d7`) y verificación en vivo sobre `https://portalempleoit.com`.  
> **Alcance del módulo:** Home y filtros (`SearchFilters`, `AISearchBar`, `LoadMoreJobs`), fichas `/job/[id]`, redirección `/redirect/[id]`, directorio `/empresas`, calculadora y páginas `/salarios`, `/test-nivel`, `/comparar`, `/glosario` y `/entrevistas`.

## Resumen Cuantitativo

| Total Hallazgos | P0 - Crítico | P1 - Alto | P2 - Medio | P3 - Mejora/Bajo |
| :---: | :---: | :---: | :---: | :---: |
| **28** | **2** | **20** | **6** | **0** |

---

## Hallazgos Verificados

### `CAT-001` — [Severidad: P0] Renderizado de "0" literal en JobCard y Hero por coerción de is_featured (TINYINT)
- **Categoría:** Bug Lógico
- **Esfuerzo:** XS
- **Ubicación:** [JobCard.tsx](file:///home/raul/proyecto_empleo/frontend/components/JobCard.tsx#L152-L211)
- **Diagnóstico verificado:** En MySQL, la columna jobs.is_featured es TINYINT(1) y devuelve el entero 0 en vacantes no destacadas. Tanto JobCard.tsx (líneas 152 y 207) como page.tsx (líneas 485 y 490) y job/[id]/page.tsx (línea 959) evalúan `{job.is_featured && (<span ... />)}`, lo que en React resuelve a `0` y renderiza el dígito literal "0" en tarjetas del listado ("0") y en la vista previa del Hero ("0 | 0 | Título").
- **Solución recomendada:** Coercionar explícitamente a booleano con `Boolean(job.is_featured)` (o `Number(job.is_featured) === 1`) en JobCard.tsx, app/page.tsx (líneas 485 y 490) y app/job/[id]/page.tsx (línea 959).

### `CAT-002` — [Severidad: P0] Reseñas de empresas, denuncias DSA y ApplyButton fallan siempre en producción por falta de token Turnstile
- **Categoría:** Funcional
- **Esfuerzo:** S
- **Ubicación:** [CompanyReviewForm.tsx](file:///home/raul/proyecto_empleo/frontend/components/CompanyReviewForm.tsx#L38-L45)
- **Diagnóstico verificado:** Las Server Actions submitCompanyReview (actions.ts:812), reportCompanyReview (actions.ts:896, canal legal Notice & Action Art. 16 DSA) y subscribeUser (actions.ts:233) exigen verifyTurnstileToken() con comportamiento fail-closed en producción (lib/turnstile.ts:7-22). Sin embargo, CompanyReviewForm.tsx, ReportReviewModal.tsx y ApplyButton.tsx nunca renderizan <TurnstileWidget /> ni adjuntan turnstileToken / cf-turnstile-response al FormData, causando que el 100% de reseñas, reportes DSA y suscripciones desde candidatura fallen con "Verificación anti-bot inválida o ausente".
- **Solución recomendada:** Integrar <TurnstileWidget onVerify={...} /> en CompanyReviewForm.tsx, ReportReviewModal.tsx y ApplyButton.tsx, deshabilitando o validando el envío hasta obtener el token y adjuntándolo como `turnstileToken` en el FormData.

### `CAT-003` — [Severidad: P1] Salarios en USD/GBP mostrados en EUR y comparados sin conversión contra medianas españolas
- **Categoría:** Bug Lógico
- **Esfuerzo:** S
- **Ubicación:** [salary.ts](file:///home/raul/proyecto_empleo/frontend/lib/salary.ts#L55-L88)
- **Diagnóstico verificado:** formatSalaryEur() prioriza salary_min y salary_max (líneas 63-87) formateándolos directamente con "€" sin verificar salary_currency ni divisas en job.salary ("$" / "USD" / "GBP"). Además, /job/[id]/page.tsx (líneas 820-825 y 999-1014) pasa jobMidSalary en bruto a <SalaryPercentileBar /> comparándolo contra TECH_DETAILS[tec].baseAvg o 42000 EUR en España, mostrando comparativas distorsionadas (p.ej. "+242% vs mediana nacional" en ofertas en USD).
- **Solución recomendada:** Añadir `salary_currency?: string | null` a SalaryInput y convertir salary_min/salary_max mediante FX_TO_EUR en formatSalaryEur() y en job/[id]/page.tsx antes de calcular jobMidSalary para SalaryPercentileBar; seleccionar salary_currency en lib/jobs.ts y comparadores.

### `CAT-004` — [Severidad: P1] Catálogo de Home omite filtro moderation_status y expone vacantes no-IT de EE.UU. en cabecera
- **Categoría:** Funcional
- **Esfuerzo:** S
- **Ubicación:** [jobs.ts](file:///home/raul/proyecto_empleo/frontend/lib/jobs.ts#L148-L204)
- **Diagnóstico verificado:** A diferencia de lib/salarios.ts (línea 104), getJobs, getFeaturedJobs, getFilteredJobsCount, getJobsCount, getJobOfTheDay y getTrendingTech en lib/jobs.ts omiten el filtro `COALESCE(moderation_status, 'auto_scraper') NOT IN ('pending_ai', 'flagged_ai', 'manual_rejected')` y no filtran ni priorizan ámbito IT España/remoto por defecto, exponiendo en las primeras posiciones de Home vacantes no-IT de EE.UU. (Zillow Group US, Guidehouse US).
- **Solución recomendada:** Añadir el filtro de `moderation_status` (aprovechando idx_jobs_moderation_status) y una prioridad/filtro de ámbito IT/España en buildJobFiltersWhere() y consultas de lib/jobs.ts, excluyendo registros pendientes o rechazados de moderación y vacantes no-IT fuera de ámbito.

### `CAT-005` — [Severidad: P1] Badge "Traducido" falso en /job/[id] cuando description_snippet_es es NULL
- **Categoría:** Bug Lógico
- **Esfuerzo:** XS
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/job/[id]/page.tsx#L600-L602)
- **Diagnóstico verificado:** En /job/[id]/page.tsx, `hasTranslation` únicamente verifica `!!job.title_es && !isEnglish`, mientras `displayDesc` cae a `job.description_snippet` cuando `description_snippet_es` es NULL. Esto provoca que se muestre el badge "Traducido" (línea 956) y el aviso "Oferta traducida automáticamente al español" (línea 1034) sobre descripciones íntegramente en inglés.
- **Solución recomendada:** Comprobar `Boolean(job.description_snippet_es && job.description_snippet_es.trim())` para el aviso del cuerpo traducido y `Boolean(job.title_es && job.title_es.trim() !== job.title.trim())` para el badge del título.

### `CAT-006` — [Severidad: P1] generateMetadata de Home lee .count inexistente (siempre 0) y retorna antes de fijar title/description en búsquedas
- **Categoría:** Bug Lógico
- **Esfuerzo:** S
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/page.tsx#L43-L144)
- **Diagnóstico verificado:** En generateMetadata de app/page.tsx, la query de conteo `SELECT COUNT(*) FROM jobs...` omite el alias `AS count` (mysql2 retorna clave `'COUNT(*)'`, por lo que `countRes.rows[0].count` es siempre undefined -> 0) e ignora min_salary, modality, date_range, experience y with_salary. Además, las ramas `if (techSlug)` (línea 126) y `else` (línea 143) ejecutan `return metadata` antes de construir `metadata.title` y `metadata.description` (líneas 184-212), dejando esa lógica inalcanzable.
- **Solución recomendada:** Reemplazar el SQL manual de generateMetadata por `getFilteredJobsCount(filters)` de lib/jobs.ts y reordenar los `return metadata` para asignar siempre `title`, `description`, `openGraph` y `twitter` antes de devolver.

### `CAT-007` — [Severidad: P1] Llamada a headers() en Home anula revalidate=300 (ISR) y desincroniza idioma con metadatos
- **Categoría:** Rendimiento/CWV
- **Esfuerzo:** S
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/page.tsx#L234-L243)
- **Diagnóstico verificado:** Aunque app/page.tsx declara `export const revalidate = 300`, la función Home invoca `await headers()` en la línea 234 para detectar `accept-language`. En Next.js 15, leer `headers()` convierte la ruta `/` en dinámica en cada petición, anulando la caché ISR de 300s y provocando inconsistencias de idioma con `generateMetadata` (que solo lee `searchParams.lang`).
- **Solución recomendada:** Eliminar la llamada a `headers()` en `Home` (mantener el idioma derivado únicamente de `searchParams.lang` y `/en` para conservar el ISR real de 300s y unificar SSR y metadatos; el nonce de JSON-LD es prescindible si CSP usa hash o se gestiona sin romper ISR).

### `CAT-008` — [Severidad: P1] SearchFilters reescribe la URL al montar borrando ?page= y LoadMoreJobs pierde with_salary/sort en rel=next
- **Categoría:** Bug Lógico
- **Esfuerzo:** S
- **Ubicación:** [SearchFilters.tsx](file:///home/raul/proyecto_empleo/frontend/app/components/SearchFilters.tsx#L70-L92)
- **Diagnóstico verificado:** En SearchFilters.tsx, el `useEffect` con debounce (400ms) incluye `searchParams` en sus dependencias y ejecuta `replace('/?...')` incluso en el montaje inicial sin interacción del usuario, eliminando `?page=N` de la URL al hidratar. Por su parte, LoadMoreJobs.tsx ignora el cursor keyset (`before_created_at`/`before_id`) soportado por `/api/jobs` y su `<Link rel="next">` (líneas 179-188) omite `with_salary`, `sort` y `lang`.
- **Solución recomendada:** Evitar invocar `replace()` en SearchFilters si el query string resultante coincide con el actual (sin incluir `searchParams` como trigger redundante y preservando `page` solo cuando no hayan cambiado filtros), y propagar `with_salary`, `sort`, `lang` más cursores keyset en LoadMoreJobs.tsx.

### `CAT-009` — [Severidad: P1] Paginación HTML sr-only de Home usa conteo global totalJobs y descarta filtros activos
- **Categoría:** SEO
- **Esfuerzo:** XS
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/page.tsx#L745-L752)
- **Diagnóstico verificado:** El bloque de paginación HTML progresiva de Home (`<nav aria-label="Paginación">`) comprueba `totalJobs > validPage * 20` (conteo global sin filtros) en vez de `displayCount`, generando enlaces `/?page=N` hacia páginas vacías cuando hay filtros activos, y el `href` omite `q`, `location`, `modality`, `experience`, `min_salary`, `with_salary` y `sort`.
- **Solución recomendada:** Evaluar `displayCount > validPage * 20` y construir la URL de página siguiente conservando todos los parámetros de búsqueda activos.

### `CAT-010` — [Severidad: P1] SalariosCalculator ignora 0, permite 9999999 (+11785%) y /salarios contradice su propia tabla inferior
- **Categoría:** Bug Lógico
- **Esfuerzo:** S
- **Ubicación:** [SalariosCalculator.tsx](file:///home/raul/proyecto_empleo/frontend/components/SalariosCalculator.tsx#L188-L200)
- **Diagnóstico verificado:** En SalariosCalculator.tsx, el input `#sal-current` tiene `min="0"` y `max="200000"`, pero al no estar envuelto en un `<form>`, el navegador no valida los límites: introducir `9999999` calcula `+11785%` frente a mercado, mientras que `0` se ignora silenciosamente (`if (isNaN(current) || current <= 0) return null`). Además, salarios/page.tsx muestra en la cabecera la media de `calculateSalaryStats` (que incluye `salary_min`/`salary_max` hasta 150k€, p.ej. 84k–90k€) frente a una tabla inferior que usa fallbacks de 34k–48k€ o filtros imprecisos por título (`%devops%`, `%node%`), generando contradicción numérica en la misma pantalla.
- **Solución recomendada:** Validar explícitamente `currentSalary` en SalariosCalculator (rango 10.000–300.000€ con mensaje de error si es `<= 0` o fuera de rango) y unificar el cálculo y filtros de la tabla inferior en `salarios/page.tsx` usando las mismas reglas normalizadas en EUR.

### `CAT-011` — [Severidad: P1] Parser salarial roto para formato "k" e ignorando salary_min/max/currency deja /empresas en N/D y /salarios sin datos
- **Categoría:** Bug Lógico
- **Esfuerzo:** M
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/empresas/page.tsx#L54-L116)
- **Diagnóstico verificado:** Las páginas `/empresas`, `/empresas/[slug]`, `/salarios/[tecnologia]`, `/salarios/[tecnologia]/[ciudad]`, `/salarios/[tecnologia]/[ciudad]/[nivel]`, `/salarios/resultado`, `/salarios/por-nivel`, `/salarios/por-empresa` y `/tendencias` parsean exclusivamente la columna de texto `salary` ignorando `salary_min`, `salary_max` y `salary_currency` (y en `/empresas/page.tsx` además se agregan mediante `GROUP_CONCAT(salary)`, sujeto al truncamiento por defecto de 1024 bytes de MySQL). Al usar `.match(/\d+/g)` sin expandir el sufijo `k`, valores como `"45k–60k €"` se evalúan como `52.5 * 12 = 630`, quedando descartados por `< 12000` o `< 15000`. Esto provoca "Salario medio: N/D" en todo `/empresas` y obliga a usar fallbacks estáticos en `/salarios/*`; además varias consultas de `/salarios/*` no filtran `is_active = TRUE`.
- **Solución recomendada:** Centralizar la extracción salarial en un helper compartido (priorizando `salary_min`/`salary_max` con conversión `salary_currency` mediante FX_TO_EUR y soporte completo de `k`, mensual y horario) y filtrar siempre `is_active = TRUE` y `moderation_status` válido en todas las rutas.

### `CAT-012` — [Severidad: P1] Conteos muestrales inventados (45/35 ofertas y actividad semanal sintética) cuando la BD devuelve 0 filas
- **Categoría:** SEO
- **Esfuerzo:** S
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/salarios/[tecnologia]/page.tsx#L196-L202)
- **Diagnóstico verificado:** Cuando la base de datos no devuelve ofertas con salario suficiente (`stats.count === 0`), `/salarios/[tecnologia]/page.tsx` asigna `totalCount = 45` ("MUESTRA: 45 OFERTAS CON SUELDO"), `/salarios/resultado/page.tsx` asigna `totalCount = 35` ("Muestra: 35 ofertas") y `/tendencias/page.tsx` fabrica cifras semanales (`totalJobs * 0.15`, `0.25`, `0.20`), presentando cifras ficticias como muestras medidas reales.
- **Solución recomendada:** Preservar `totalCount = 0` real cuando no existan datos suficientes en BD, mostrando explícitamente "Estimación orientativa de mercado" sin inventar tamaños muestrales ni actividad semanal sintética.

### `CAT-013` — [Severidad: P1] Directorio /empresas lista el placeholder "Startup" en primer lugar y carece de landmark <main>
- **Categoría:** UX/Conversión
- **Esfuerzo:** XS
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/empresas/page.tsx#L105-L177)
- **Diagnóstico verificado:** La consulta SQL de `/empresas/page.tsx` solo excluye `company != 'Desconocida' AND company != ''`, por lo que placeholders genéricos como `"Startup"` (79 ofertas) encabezan el directorio como si fueran una empresa real. Además, las tres páginas de `/empresas`, `/empresas/[slug]` y `/empresas/[slug]/[categoria]` usan `<div className="container ...">` sin landmark `<main>` (y /empresas/page.tsx carece de espacio superior `pt-[calc(var(--nav)+24px)]`).
- **Solución recomendada:** Filtrar placeholders en SQL (`LOWER(TRIM(company)) NOT IN ('desconocida', 'startup', 'confidencial', 'confidential', 'n/a', 'unknown', 'empresa')`) en empresas/page.tsx y mapa-del-sitio/page.tsx, y envolver el contenido en `<main>` con `pt-[calc(var(--nav)+24px)]`.

### `CAT-014` — [Severidad: P1] Editorial en inglés de /empresas/[slug] repite remoteText en lugar de salaryText
- **Categoría:** Bug Lógico
- **Esfuerzo:** XS
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/empresas/[slug]/page.tsx#L216-L225)
- **Diagnóstico verificado:** En `generateCompanyEditorial` de `/empresas/[slug]/page.tsx`, la rama en inglés (`isEnglish`) interpola `${remoteText}` dos veces seguidas: `"In terms of compensation, ${remoteText}."`, dejando la variable `salaryText` declarada en la línea 216 completamente sin usar.
- **Solución recomendada:** Sustituir la segunda interpolación `${remoteText}` por `${salaryText}` en la línea 224 de frontend/app/empresas/[slug]/page.tsx.

### `CAT-015` — [Severidad: P1] Full scan de empresas en JS (SELECT DISTINCT) y paginación en memoria en /empresas/[slug]
- **Categoría:** Rendimiento/CWV
- **Esfuerzo:** M
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/empresas/[slug]/page.tsx#L88-L119)
- **Diagnóstico verificado:** `getAllJobsByCompany()` y `getJobsByCompanyAndCategory()` ejecutan `SELECT DISTINCT company FROM jobs` completo y buscan la coincidencia con `slugify(row.company) === companySlug` en JavaScript (escaneo O(N) de todas las empresas en cada cache miss y riesgo de colisión de slugs), además de traer `SELECT *` completo para paginar con `.slice()` en memoria.
- **Solución recomendada:** Resolver el nombre canónico mediante la tabla `companies` (por `slug` indexado) o añadir columna indexada `company_slug` en `jobs` mediante migración aditiva en `backend/consolidate_production_schema.py`, y paginar con `LIMIT` y `OFFSET` en SQL.

### `CAT-016` — [Severidad: P1] /api/company-logo consulta API retirada de Clearbit (timeout 4s) y CompanyLogo usa includes() inseguro
- **Categoría:** Rendimiento/CWV
- **Esfuerzo:** S
- **Ubicación:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/company-logo/route.ts#L66-L76)
- **Diagnóstico verificado:** `/api/company-logo/route.ts` realiza un `fetch` síncrono a `https://logo.clearbit.com/...` (API retirada por HubSpot) con `AbortSignal.timeout(4000)` antes de caer al monograma SVG, degradando la carga de logos hasta 4s por dominio. Además, `CompanyLogo.tsx` (líneas 88-91) usa `nameLower.includes(key)` contra `COMMON_DOMAINS`, emparejando falsos positivos por subcadena (ej. `"orange"` en `"Orange County"`, `"meta"` en `"Metalúrgica"`).
- **Solución recomendada:** Consultar la tabla `companies.logo_url` local o devolver directamente el monograma SVG determinista sin esperar a Clearbit, y validar coincidencias de `COMMON_DOMAINS` en `CompanyLogo.tsx` mediante regex con límites de palabra (`\b`).

### `CAT-017` — [Severidad: P1] Markdown "**...**" literal renderizado en /comparar/[slug] y falsos positivos en búsqueda de Go/Java
- **Categoría:** Bug Lógico
- **Esfuerzo:** S
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/comparar/[slug]/page.tsx#L60-L189)
- **Diagnóstico verificado:** En `/comparar/[slug]/page.tsx`, `editorialIntro`, `demandCompText` y `remoteCompText` contienen marcado Markdown literal `**${name1}**` sin parsear: se muestran asteriscos `**` literales en pantalla (líneas 426-428). Además, `filterCondition` consulta `title LIKE '%Go%'` (emparejando "Google", "Django", "MongoDB", "Cargo") y `LIKE '%Java%'` (emparejando "JavaScript"), inflando artificialmente conteos y salarios de Go y Java.
- **Solución recomendada:** Renderizar el informe comparativo con componentes JSX y etiquetas `<strong>` (eliminando `dangerouslySetInnerHTML` con Markdown crudo), y aplicar búsqueda con límites de palabra (`REGEXP '\\bGo\\b'` / excluyendo `javascript` para `java`) en `getTechStats()`.

### `CAT-018` — [Severidad: P1] Enlaces cruzados a rutas /salarios/*, /entrevistas/* y /api/stats/ccaa inexistentes (404)
- **Categoría:** Funcional
- **Esfuerzo:** S
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/tendencias/page.tsx#L521-L531)
- **Diagnóstico verificado:** Múltiples páginas de herramientas enlazan rutas inexistentes (404): `/tendencias/page.tsx` construye `/salarios/${salary.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}` generando `/salarios/c-net`, `/salarios/node-js`, `/salarios/angular`, `/salarios/vue`, `/salarios/javascript`, `/salarios/kubernetes` (ausentes en `TECH_DETAILS`); `/recursos/[tech]/page.tsx` (líneas 174 y 192) enlaza `/salarios/devops`, `/salarios/frontend`, `/salarios/backend`, `/salarios/data` y `/entrevistas/devops`, `/entrevistas/frontend`, `/entrevistas/backend`, `/entrevistas/data` (404); y `/mapa-empleo/page.tsx` (línea 159) declara `contentUrl: /api/stats/ccaa` en `Dataset` JSON-LD cuando el endpoint no existe.
- **Solución recomendada:** Mapear explícitamente los slugs hacia claves existentes de `TECH_DETAILS` e `INTERVIEW_TECHS` (ocultando los enlaces sin página destino válida), implementar `/api/stats/ccaa` o actualizar `Dataset.distribution` en `mapa-empleo/page.tsx`, y validar destinos en `comparar/[slug]`.

### `CAT-019` — [Severidad: P1] test-nivel duplica título, promete SQL/AWS y 10 preguntas falsas, omite explicaciones y ubica breadcrumbs bajo el h1
- **Categoría:** Bug Lógico
- **Esfuerzo:** S
- **Ubicación:** [layout.tsx](file:///home/raul/proyecto_empleo/frontend/app/test-nivel/[tech]/layout.tsx#L9-L27)
- **Diagnóstico verificado:** `/test-nivel/page.tsx` (línea 12) promete tests de "SQL y AWS" inexistentes en `lib/test-nivel.ts` (solo hay python, javascript y react). `/test-nivel/[tech]/layout.tsx` concatena `"Test de Nivel ${quiz.name}"` produciendo `"Test de Nivel Test de Nivel Python"` y dice `"10 preguntas reales"` cuando hay 5. Además, `TestRunnerPage` devuelve HTTP 200 (soft 404) para slugs inválidos, no muestra `q.explanation` tras enviar el test, y renderiza `<Breadcrumbs>` debajo del `<h1>` con `<header className="pt-10">` pegado al navbar.
- **Solución recomendada:** Mover la validación de slug a un Server Component con `notFound()`, corregir la plantilla de título y número de preguntas en metadatos, añadir los tests prometidos o ajustar la descripción, renderizar `q.explanation` en la pantalla de resultados y mover `<Breadcrumbs>` al `<header>` con `pt-[calc(var(--nav)+24px)]`.

### `CAT-020` — [Severidad: P1] /recursos/[tech] y /salarios/resultado generan soft-404 indexables para parámetros arbitrarios
- **Categoría:** SEO
- **Esfuerzo:** XS
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/recursos/[tech]/page.tsx#L98-L142)
- **Diagnóstico verificado:** `/recursos/[tech]/page.tsx` genera páginas HTTP 200 con `canonical` autorreferencial e indexable para cualquier parámetro arbitrario (ej. `/recursos/cualquier-texto`) usando un objeto fallback en lugar de `notFound()`. De igual modo, `/salarios/resultado/page.tsx` define `canonical: /salarios/resultado?${qs}` exponiendo cualquier query parameter arbitrario al índice sin `noindex`.
- **Solución recomendada:** Invocar `notFound()` en `recursos/[tech]/page.tsx` (y devolver `robots: { index: false }` en `generateMetadata`) cuando `tech` no pertenezca a `TECH_HUB_DATA`, y añadir `robots: { index: false, follow: true }` con canonical `/salarios` en `/salarios/resultado/page.tsx`.

### `CAT-021` — [Severidad: P1] /redirect/[id] devuelve 404 seco en ofertas expiradas o slugs sin consultar tombstones ni title_es
- **Categoría:** Funcional
- **Esfuerzo:** S
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/redirect/[id]/page.tsx#L52-L95)
- **Diagnóstico verificado:** `/redirect/[id]/page.tsx` consulta `WHERE id = $1 AND is_active = TRUE` directamente con `params.id` sin extraer el ID mediante `getNumericId(id)` y sin consultar `expired_jobs_tombstones`. Si un enlace llega con slug o corresponde a una oferta expirada/archivada, devuelve un 404 seco en vez de redirigir al tombstone o a `/job/[id]` (donde el usuario vería vacantes similares activas). Tampoco usa `title_es` en `RedirectClient`.
- **Solución recomendada:** Extraer `numericId = getNumericId(id)`, incluir `title_es`, y si la oferta no está activa redirigir permanentemente al `redirect_path` de `expired_jobs_tombstones` o a `/job/${getJobSlug(job)}?lang=...` en lugar de lanzar `notFound()`.

### `CAT-022` — [Severidad: P1] /trabajos/informatica-tecnologia usa igualdad exacta location='Remoto', parámetros inconsistentes y LIKE sin escapar
- **Categoría:** Bug Lógico
- **Esfuerzo:** S
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/trabajos/informatica-tecnologia/page.tsx#L46-L100)
- **Diagnóstico verificado:** `/trabajos/informatica-tecnologia/page.tsx` lee `?ubicacion=` (LocationFilter.tsx) y `?scope=` (ScopeTabs.tsx), parámetros distintos a `?location=` usado en Home (`lib/jobs.ts`). Además, cuando `scopeFilter === 'espana'`, filtra `location = 'Remoto'` por igualdad exacta (excluyendo `"Remoto (España)"`, `"100% Remoto"`, `"Madrid / Remoto"`), no filtra `moderation_status` y pasa `locationFilter`/`queryFilter` a `ILIKE` sin `escapeLikePattern`.
- **Solución recomendada:** Aceptar tanto `location` como `ubicacion`, sustituir `location = 'Remoto'` por patrón amplio (`work_mode = 'remote'` / `LIKE '%remoto%'`), aplicar `escapeLikePattern()` y añadir el filtro `moderation_status`.

### `CAT-023` — [Severidad: P2] /recursos marca rutas internas del portal como rel="sponsored" y target="_blank", y mezcla texto en inglés
- **Categoría:** SEO
- **Esfuerzo:** XS
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/recursos/page.tsx#L115-L256)
- **Diagnóstico verificado:** En `/recursos/page.tsx`, los recursos internos del propio portal (`/recursos/plantillas-cv`, `/recursos/guia-entrevistas`, `/recursos/portfolio`) se renderizan mediante el mismo `<a target="_blank" rel="noopener noreferrer sponsored">` que los enlaces de afiliados externos, aplicando erróneamente el atributo `sponsored` y apertura en nueva pestaña a rutas internas. Además, la línea 118 muestra `"Download Editor"` en la versión en español y la página carece de `<Breadcrumbs>` y `pt-[calc(var(--nav)+24px)]`.
- **Solución recomendada:** Diferenciar enlaces internos (renderizados con `<Link href={item.href}>` sin `rel="sponsored"` ni `target="_blank"`) de afiliados externos, traducir `"Download Editor"` y añadir `<Breadcrumbs>` y `pt-[calc(var(--nav)+24px)]`.

### `CAT-024` — [Severidad: P2] /certificaciones/[slug] enlaza ofertas por ID crudo (308) y herramientas colocan breadcrumbs bajo el h1 sin offset de navbar
- **Categoría:** SEO
- **Esfuerzo:** S
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/certificaciones/[slug]/page.tsx#L239-L246)
- **Diagnóstico verificado:** En `/certificaciones/[slug]/page.tsx`, el bloque lateral de vacantes relacionadas construye `<Link href={`/job/${j.id}`}>` con el ID crudo en lugar de `getJobSlug(j)` (forzando un redirect 308 en cada clic), y `getRelatedJobs` omite `title_es`, `location` y `moderation_status`. Asimismo, las cabeceras de `certificaciones/**`, `entrevistas/**` y `glosario/**` usan `pt-10` sin `pt-[calc(var(--nav)+24px)]` y colocan `<Breadcrumbs>` fuera del `<header>` debajo del `<h1>`.
- **Solución recomendada:** Seleccionar `title_es`, filtrar `moderation_status` y enlazar usando `getJobSlug(j)` en `certificaciones/[slug]/page.tsx`; alinear todas las cabeceras de herramientas con `pt-[calc(var(--nav)+24px)]` y `<Breadcrumbs>` encima del `<h1>`.

### `CAT-025` — [Severidad: P2] HTML sin escapar en dangerouslySetInnerHTML de /entrevistas/[tech] y mezcla de divisas en /glosario/[term]
- **Categoría:** Seguridad/RGPD
- **Esfuerzo:** S
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/entrevistas/[tech]/page.tsx#L197-L204)
- **Diagnóstico verificado:** En `/entrevistas/[tech]/page.tsx`, `q.answer` se transforma con `.replace()` para negritas/código/enlaces y se inserta vía `dangerouslySetInnerHTML` sin escapar previamente entidades HTML (`<`, `>`, `&`). Por otro lado, `/glosario/[term]/page.tsx` promedia `salary_min`/`salary_max` sin comprobar `salary_currency` y filtra `title ILIKE '%${tech}%'` sin límites de palabra (confundiendo `go` con `google` o `java` con `javascript`).
- **Solución recomendada:** Escapar caracteres HTML antes de aplicar formato inline en `entrevistas/[tech]/page.tsx` (o renderizar con tokens React seguros) y reutilizar `calculateSalaryStats()` en `glosario/[term]/page.tsx`.

### `CAT-026` — [Severidad: P2] AISearchBar enruta Go a /trabajos/golang, QA a /trabajos/qa y no reconoce C#/.NET/C++
- **Categoría:** Bug Lógico
- **Esfuerzo:** XS
- **Ubicación:** [AISearchBar.tsx](file:///home/raul/proyecto_empleo/frontend/components/AISearchBar.tsx#L47-L72)
- **Diagnóstico verificado:** `AISearchBar.tsx` define `TECH_PATTERNS` con límites de palabra `\b` que omiten `C#`, `.NET` y `C++` (los caracteres `#`, `+` y `.` rompen `\b`), enviándolos a búsqueda libre `/?q=...` en lugar de `/trabajos/csharp`. Además mapea `"go"` a `/trabajos/golang` (inexistente en `displayNameMap`/`TECH_DETAILS`, donde el slug es `go`) y `"qa"` a `/trabajos/qa` (en `trabajos/[sector]` es `qa-engineer`).
- **Solución recomendada:** Cambiar los slugs de `AISearchBar.tsx` a `'go'` y `'qa-engineer'` y añadir patrones explícitos sin `\b` final para `C#`, `.NET` (`csharp`) y `C++`.

### `CAT-027` — [Severidad: P2] Cálculo de compatibilidad en JobCard repite lecturas a localStorage por tarjeta e ignora title_es
- **Categoría:** Funcional
- **Esfuerzo:** XS
- **Ubicación:** [JobCard.tsx](file:///home/raul/proyecto_empleo/frontend/components/JobCard.tsx#L35-L58)
- **Diagnóstico verificado:** Cada `JobCard` del feed lee `localStorage.getItem('subscriber_tech_keywords')` en su propio `useEffect` (20+ lecturas por página) y calcula `compatScore` comparando únicamente contra `job.title` (en inglés) y `job.description_snippet`, ignorando `job.title_es` y sin reaccionar si el usuario actualiza sus alertas en la misma sesión.
- **Solución recomendada:** Centralizar la lectura de `subscriber_tech_keywords` (con suscripción a eventos `storage` / evento propio) y evaluar las palabras clave contra `title`, `title_es` y `description_snippet`.

### `CAT-028` — [Severidad: P2] ShareButton enlaza Google Docs externo fijo y su popover carece de cierre por Escape/clic exterior
- **Categoría:** UX/Conversión
- **Esfuerzo:** XS
- **Ubicación:** [ShareButton.tsx](file:///home/raul/proyecto_empleo/frontend/components/ShareButton.tsx#L65-L114)
- **Diagnóstico verificado:** Tras compartir una oferta, `ShareButton` despliega un popover `absolute right-0 w-80 sm:w-96` con `z-50` que apunta a una URL estática externa de Google Docs (`docs.google.com/document/d/1v3H3X3Q5m_88n-s4Y23V8k4Y23V/copy`) en vez del recurso interno `/recursos/plantillas-cv`, y no permite cerrarse con la tecla `Escape` ni haciendo clic fuera del popover (pudiendo además desbordar horizontalmente en 390px si el botón está alineado a la izquierda).
- **Solución recomendada:** Enlazar el recurso desbloqueado a `/recursos/plantillas-cv`, añadir listeners de cierre con tecla `Escape` y clic exterior, y limitar el ancho en móvil con `max-w-[calc(100vw-2rem)]`.
