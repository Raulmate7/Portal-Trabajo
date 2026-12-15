# Auditoría 01 — Home, Búsqueda y Catálogo de Ofertas (`M01-001`..`M01-050`)

- **Alcance:** Home (`/`), buscadores y filtros facetados/semánticos, tarjetas de ofertas, fichas (`/job/[id]`), redirección externa (`/redirect/[id]`), páginas curadas (`/ofertas-hoy`, `/mejores-ofertas-semana`, `/empleo-del-dia`), API `/api/jobs` y capa SQL (`lib/jobs.ts`, `lib/jobFiltersSql.ts`).
- **Modo:** `AUDIT ONLY` (solo lectura de código fuente).
- **Línea base verificada:** Se excluyen los hallazgos ya cerrados en `TASKS_PROGRESO.md` (`UX-001..008`, `CAT-001..028`), reportando únicamente oportunidades nuevas, regresiones parciales verificadas y mejoras estructurales sobre la topología nativa en `ecosierraserver` (`i3-7100`, Next.js 15 + MySQL 8 + Redis 7).

---

## Resumen Ejecutivo del Módulo

Tras auditar los 30 archivos del bloque (6.295 líneas), el catálogo ya cuenta con protecciones base sólidas (escape de `LIKE`, fallback sin `FULLTEXT`, paginación keyset parcial, `safeJsonLdString` y saneamiento SSRF en `/redirect/[id]`). Sin embargo, existen **cuatro áreas de alto impacto** con margen inmediato de mejora:

1. **Búsqueda SQL y relevancia lingüística (`lib/jobFiltersSql.ts`, `lib/jobs.ts`):** El índice `FULLTEXT` y los filtros `LIKE` excluyen `title_es` y `description_snippet_es`, penalizan búsquedas mixtas con tokens de 2 letras (`"React JS"`, `"Python AI"`), ignoran columnas ya indexadas (`seniority_level`, `normalized_city`) y presentan fugas de `moderation_status` en rutas curadas y ofertas similares.
2. **Rendimiento SSR y coherencia de paginación (`app/page.tsx`, `LoadMoreJobs.tsx`, `api/jobs`):** `Home` y `JobPage` ejecutan consultas redundantes entre `generateMetadata` y el render principal, `LoadMoreJobs` reinicia en página 2 cuando se entra por `/?page=3`, y la telemetría de `zeroResults` sufre condiciones de carrera y omite filtros sin `q`.
3. **Conversión, CTR y UX de búsqueda (`SearchFilters.tsx`, `AISearchBar.tsx`, `JobCard.tsx`, `FeaturedJobCard.tsx`, `ApplyButton.tsx`):** La barra del Hero no es editable (es un `<a>`), `ApplyButton` dispara `window.open` tras un `await` asíncrono (bloqueado en Safari/móvil) y duplica fricción para usuarios ya suscritos, `FeaturedJobCard` arrastra riesgo de hidratación y menos densidad informativa que `JobCard`, y `JobCard` realiza `includes()` ingenuos en `compatScore`.
4. **Calidad de datos y fichas (`/job/[id]`, `/ofertas-hoy`, `/mejores-ofertas-semana`, `/empleo-del-dia`):** Regresiones parciales de `CAT-003` (divisas sin `salary_currency` en listados curados y `empleo-del-dia`), contradicciones visuales entre banner de oferta cerrada y FAQ visible, y `opengraph-image.tsx` propenso a desbordes de altura y cuadros vacíos en emojis sin fuente.

### Tabla Resumen del Módulo (50 Mejoras)

| Dimensión | Conteo | Distribución |
|---|---:|---|
| **Total de mejoras** | **50** | `M01-001` .. `M01-050` |
| **Por Prioridad** | **50** | `P0`: 9 · `P1`: 26 · `P2`: 11 · `P3`: 4 |
| **Por Esfuerzo** | **50** | `XS (<1h)`: 7 · `S (1-3h)`: 34 · `M (0.5-1d)`: 9 · `L`: 0 · `XL`: 0 |
| **Foco principal** | **50** | Búsqueda/SQL (15) · Home/UX/SEO (16) · Tarjetas/CTR (6) · Fichas/Redirect (10) · Catálogo Curado (3) |

---

### [M01-001] Incluir `title_es` y `description_snippet_es` en el índice `FULLTEXT` y en `buildJobFiltersWhere`
- **Prioridad:** `P0` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [jobFiltersSql.ts](file:///home/raul/proyecto_empleo/frontend/lib/jobFiltersSql.ts#L40-L51), [consolidate_production_schema.py](file:///home/raul/proyecto_empleo/backend/consolidate_production_schema.py#L1130-L1130)
- **Situación actual (Evidencia verificada):** En `buildJobFiltersWhere`, tanto la rama `MATCH(title, company, description_snippet) AGAINST ($1 IN BOOLEAN MODE)` como el fallback `LIKE` buscan exclusivamente en las columnas originales (`title`, `company`, `description_snippet`), ignorando `title_es` y `description_snippet_es`. En el índice `ft_jobs_search` de `consolidate_production_schema.py` tampoco están incluidas las columnas traducidas. Como muchas vacantes importadas de feeds internacionales conservan el original en inglés y la traducción en español, un candidato que busca `"ingeniero"`, `"desarrollador"` o `"ciberseguridad"` pierde resultados válidos que sí se muestran en español en la tarjeta.
- **Propuesta de implementación:**
  1. Añadir de forma aditiva e idempotente en `backend/consolidate_production_schema.py` un índice `ft_jobs_search_es` (`CREATE FULLTEXT INDEX ft_jobs_search_es ON jobs (title, title_es, company, description_snippet, description_snippet_es)`).
  2. Actualizar `buildJobFiltersWhere` en `frontend/lib/jobFiltersSql.ts` para usar `MATCH(title, title_es, company, description_snippet, description_snippet_es)` y en el fallback `LIKE` añadir `LOWER(COALESCE(title_es, '')) LIKE ... OR LOWER(COALESCE(description_snippet_es, '')) LIKE ...`.
  3. Snippet ilustrativo:
     ```sql
     ALTER TABLE jobs ADD FULLTEXT INDEX ft_jobs_search_es (title, title_es, company, description_snippet, description_snippet_es);
     ```
     ```ts
     whereSql += ` AND MATCH(title, title_es, company, description_snippet, description_snippet_es) AGAINST ($${paramIndex} IN BOOLEAN MODE)`;
     ```
  4. Verificar ejecutando `python3 backend/consolidate_production_schema.py` en entorno de pruebas y lanzando `GET /api/jobs?q=desarrollador` comparando el conteo antes y después.
- **KPI / Resultado esperado:** Incremento del 15–30 % en recall para búsquedas en español sobre ofertas internacionales traducidas y reducción directa de búsquedas sin resultados (`zero_results`).

### [M01-002] Sustituir `LIKE '%sr%'`/`'%jr%'` en el filtro de experiencia por columna indexada `seniority_level` y límites de palabra
- **Prioridad:** `P0` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [jobFiltersSql.ts](file:///home/raul/proyecto_empleo/frontend/lib/jobFiltersSql.ts#L90-L98), [consolidate_production_schema.py](file:///home/raul/proyecto_empleo/backend/consolidate_production_schema.py#L608-L608), [consolidate_production_schema.py](file:///home/raul/proyecto_empleo/backend/consolidate_production_schema.py#L1120-L1120)
- **Situación actual (Evidencia verificada):** `buildJobFiltersWhere` implementa `filters.experience` con subcadenas abiertas como `LOWER(title) LIKE '%sr%'` y `LOWER(COALESCE(description_snippet, '')) LIKE '%sr%'` (línea 96), y `'%jr%'` (línea 92). Esto provoca falsos positivos masivos con palabras como `"SSR"`, `"CSR"`, `"Israel"`, `"user"` o `"junior"`/`"mid"` dentro de otras palabras, obliga a un full scan sobre `MEDIUMTEXT` y desperdicia por completo la columna `seniority_level` que ya está indexada en `idx_jobs_seniority_active`.
- **Propuesta de implementación:**
  1. Priorizar `seniority_level` en `buildJobFiltersWhere` cuando esté poblada (`seniority_level = 'junior'`, `'mid'`, `'senior'`, `'lead'`).
  2. Cuando `seniority_level IS NULL`, usar `REGEXP` con límites de palabra (`\\b(senior|sr\\.?|lead|principal|staff)\\b`) sobre `title` y `title_es` en lugar de `LIKE '%sr%'` sobre el cuerpo completo.
  3. En `queryJobsWithFilterFallback` (`frontend/lib/jobs.ts`), incluir fallback seguro sin `seniority_level` ante error SQL `1054` (`ER_BAD_FIELD_ERROR`).
  4. Verificar con query `EXPLAIN` sobre `SELECT ... WHERE is_active = TRUE AND seniority_level = 'senior'` comprobando uso de `idx_jobs_seniority_active` y ausencia de `"SSR"` en resultados `senior`.
- **KPI / Resultado esperado:** Eliminación de falsos positivos en el filtro de experiencia y mejora de latencia p95 en consultas filtradas por nivel.

### [M01-003] Corregir desincronización de `getJobsCount(filters)` con `withSalary` y alinear conteos con `getFilteredJobsCount`
- **Prioridad:** `P0` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [jobs.ts](file:///home/raul/proyecto_empleo/frontend/lib/jobs.ts#L85-L94), [jobs.ts](file:///home/raul/proyecto_empleo/frontend/lib/jobs.ts#L128-L139), [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/page.tsx#L223-L228)
- **Situación actual (Evidencia verificada):** En `frontend/lib/jobs.ts#L129`, `getJobsCount(filters)` decide usar el total global cacheado (`getCachedTotalActiveJobsCount()`) si no están presentes `query`, `location`, `minSalary`, `modality`, `dateRange` ni `experience`, pero **omite comprobar `filters.withSalary`**. Si en `generateMetadata` o un consumidor se llama `getJobsCount({ withSalary: true })`, devuelve el total global sin filtrar. Además, en `page.tsx#L224-L227`, `getFilteredJobsCount` excluye `is_featured = TRUE` (`(is_featured = FALSE OR is_featured IS NULL)`), por lo que cuando existen 3 ofertas destacadas y 0 normales para un filtro, el contador dice `"Sin resultados"` (`jobs.length === 0`) justo debajo de mostrar 3 tarjetas destacadas.
- **Propuesta de implementación:**
  1. Incluir `!filters.withSalary` en la condición de `getJobsCount` (`frontend/lib/jobs.ts#L129`).
  2. Ajustar el encabezado de resultados en `frontend/app/page.tsx#L588-L597` para contabilizar `featuredJobs.length + displayCount` (o mostrar `"3 destacadas · X ofertas"`), evitando declarar `"Sin resultados"` cuando hay `featuredJobs` visibles.
  3. Verificar activando solo el chip `"Con sueldo"` (`/?with_salary=1`) y comprobando que `getJobsCount` y `meta description` coinciden con el número real de filas.
- **KPI / Resultado esperado:** Coherencia 100 % entre el contador mostrado al usuario, el `<title>`/`<meta description>` y las tarjetas renderizadas en pantalla.

### [M01-004] Cerrar fuga de `moderation_status` en `/ofertas-hoy`, `/mejores-ofertas-semana`, `/empleo-del-dia` y `getSimilarJobs` (`CAT-004` incompleto)
- **Prioridad:** `P0` | **Impacto:** `Seguridad/RGPD` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/ofertas-hoy/page.tsx#L21-L27), [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/mejores-ofertas-semana/page.tsx#L21-L28), [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/empleo-del-dia/page.tsx#L62-L68), [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/job/[id]/page.tsx#L379-L380)
- **Situación actual (Evidencia verificada):** Aunque `CAT-004` se cerró en `TASKS_PROGRESO.md` para `jobFiltersSql.ts` y `getJobOfTheDay()`, una revisión directa de las consultas SQL en `ofertas-hoy/page.tsx`, `mejores-ofertas-semana/page.tsx`, `getRecentJobs` en `empleo-del-dia/page.tsx` y `getSimilarJobs` en `job/[id]/page.tsx` revela que todas filtran únicamente `WHERE is_active = TRUE`. Ninguna incluye `COALESCE(moderation_status, 'auto_scraper') NOT IN ('pending_ai', 'flagged_ai', 'manual_rejected')` ni el filtro geográfico/categoría anti-spam, permitiendo exponer vacantes marcadas como sospechosas o pendientes de moderación IA.
- **Propuesta de implementación:**
  1. Exportar una constante única `ACTIVE_MODERATED_JOB_SQL` en `frontend/lib/jobFiltersSql.ts` (`is_active = TRUE AND COALESCE(moderation_status, 'auto_scraper') NOT IN ('pending_ai', 'flagged_ai', 'manual_rejected')`).
  2. Reutilizarla en las cuatro consultas mencionadas y en `frontend/app/job/[id]/opengraph-image.tsx#L39`.
  3. Verificar con una consulta unitaria o test de integración sobre `jobs` con `moderation_status = 'flagged_ai'` confirmando que no aparece en ninguna de estas rutas.
- **KPI / Resultado esperado:** Cero exposición pública de ofertas rechazadas o en cuarentena (`flagged_ai`/`manual_rejected`) en listados curados y recomendaciones.

### [M01-005] Corregir precedencia lógica en filtro `modality = 'presencial'` que mezcla ofertas `remote`
- **Prioridad:** `P0` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [jobFiltersSql.ts](file:///home/raul/proyecto_empleo/frontend/lib/jobFiltersSql.ts#L75-L77), [jobs.ts](file:///home/raul/proyecto_empleo/frontend/lib/jobs.ts#L34-L34)
- **Situación actual (Evidencia verificada):** En `buildJobFiltersWhere` (línea 76), el filtro `modality === 'presencial'` genera:
  `AND (work_mode = 'onsite' OR (LOWER(location) NOT LIKE '%remoto%' ...))`
  Si una vacante tiene `work_mode = 'remote'` (extraído por el agente `enricher` de la descripción) pero su `location` dice `"Madrid"` o `"Barcelona"`, la segunda rama del `OR` evalúa a `TRUE` y cuela ofertas 100 % remotas cuando el candidato filtra específicamente por **Oficina / Presencial**.
- **Propuesta de implementación:**
  1. Restringir la inferencia textual por `location` únicamente cuando `work_mode IS NULL`:
     ```ts
     whereSql += ` AND (work_mode = 'onsite' OR (work_mode IS NULL AND COALESCE(LOWER(location), '') NOT LIKE '%remoto%' AND COALESCE(LOWER(location), '') NOT LIKE '%remote%' AND COALESCE(LOWER(location), '') NOT LIKE '%teletrabajo%' AND COALESCE(LOWER(location), '') NOT LIKE '%hibrido%' AND COALESCE(LOWER(location), '') NOT LIKE '%híbrido%' AND COALESCE(LOWER(location), '') NOT LIKE '%hybrid%'))`;
     ```
  2. Aplicar la misma lógica coherente en `hibrido` (priorizando `work_mode = 'hybrid'`, o `work_mode IS NULL` con `LIKE`).
  3. Verificar filtrando `/?modality=presencial` frente a ofertas con `work_mode = 'remote'` y `location = 'Madrid'`.
- **KPI / Resultado esperado:** Precisión del filtro de modalidad presencial y reducción de rebotes de candidatos que buscan trabajo en oficina o híbrido.

### [M01-006] Aprovechar columna indexada `normalized_city` en búsquedas de ubicación y normalizar tildes/alias
- **Prioridad:** `P1` | **Impacto:** `Rendimiento` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Optimización`
- **Archivos exactos:** [jobFiltersSql.ts](file:///home/raul/proyecto_empleo/frontend/lib/jobFiltersSql.ts#L54-L58), [SearchFilters.tsx](file:///home/raul/proyecto_empleo/frontend/app/components/SearchFilters.tsx#L7-L7), [consolidate_production_schema.py](file:///home/raul/proyecto_empleo/backend/consolidate_production_schema.py#L607-L607), [consolidate_production_schema.py](file:///home/raul/proyecto_empleo/backend/consolidate_production_schema.py#L1119-L1119)
- **Situación actual (Evidencia verificada):** La tabla `jobs` dispone de la columna `normalized_city` y el índice compuesto `idx_jobs_city_active (normalized_city, is_active, created_at DESC)`. Sin embargo, `buildJobFiltersWhere` filtra siempre por `LOWER(location) LIKE '%...%'` con comodín inicial, lo que impide usar índices B-Tree y falla ante variaciones como `"A Coruña"` vs `"La Coruña"` vs `"coruna"` o `"Donostia"` vs `"San Sebastián"`.
- **Propuesta de implementación:**
  1. Añadir un mapa de alias de ciudades en `frontend/lib/constants.ts` (ej. `coruna -> ['coruna', 'a coruna', 'la coruna']`, `san-sebastian -> ['san sebastian', 'donostia']`).
  2. En `buildJobFiltersWhere`, normalizar `filters.location` (NFD sin tildes) y consultar `(normalized_city = $n OR LOWER(location) LIKE $n2)`, manteniendo fallback seguro en `queryJobsWithFilterFallback` si la columna no existiera en entornos legacy.
  3. Verificar mediante `EXPLAIN` que `normalized_city = 'madrid' AND is_active = TRUE` utiliza `idx_jobs_city_active`.
- **KPI / Resultado esperado:** Consultas por ciudad hasta 5x más rápidas en MySQL y mayor cobertura para ciudades con nombres duales.

### [M01-007] Unificar filtro `min_salary` con columna estimada en EUR (`salary_min_eur_est`) y conversión de divisa
- **Prioridad:** `P1` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Optimización`
- **Archivos exactos:** [jobFiltersSql.ts](file:///home/raul/proyecto_empleo/frontend/lib/jobFiltersSql.ts#L60-L64), [salary.ts](file:///home/raul/proyecto_empleo/frontend/lib/salary.ts#L8-L60), [consolidate_production_schema.py](file:///home/raul/proyecto_empleo/backend/consolidate_production_schema.py#L113-L115)
- **Situación actual (Evidencia verificada):** El filtro `minSalary` en `jobFiltersSql.ts#L61` compara `salary_min >= $n OR (salary_min IS NULL AND salary_max >= $n)` sin tener en cuenta `salary_currency`. Una vacante de `52.000 USD` (~47.840 €) supera el filtro de `50.000 €`, mientras vacantes en EUR con rango escrito solo en texto (`salary = "45k-55k €"`) sin `salary_min` relleno quedan excluidas.
- **Propuesta de implementación:**
  1. Añadir columnas aditivas e idempotentes en `consolidate_production_schema.py`: `salary_min_eur INT NULL` y `salary_max_eur INT NULL`, más índice `idx_jobs_salary_eur (is_active, salary_min_eur, salary_max_eur)`.
  2. Poblarlas de forma incremental desde el script/agente `enricher` usando los mismos tipos de cambio que `frontend/lib/salary.ts` (`USD: 0.92`, `GBP: 1.17`) y el parser `k`/mensual.
  3. En `buildJobFiltersWhere`, filtrar por `COALESCE(salary_min_eur, salary_min) >= $n`.
  4. Verificar con vacantes en USD/GBP alrededor del umbral `50000` comprobando que no se cuelan por debajo de ~47k € equivalentes.
- **KPI / Resultado esperado:** Precisión homogénea entre lo que filtra el buscador (`min_salary`) y lo que renderiza `formatSalaryEur` en las tarjetas.

### [M01-008] Normalizar el ordenamiento `sort=salary` en EUR y descartar outliers horarios/mensuales
- **Prioridad:** `P1` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [jobs.ts](file:///home/raul/proyecto_empleo/frontend/lib/jobs.ts#L57-L60), [api/jobs/route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/jobs/route.ts#L55-L55)
- **Situación actual (Evidencia verificada):** En `frontend/lib/jobs.ts#L58-L59`, `sort === 'salary'` ordena por `COALESCE(salary_max, salary_min, 0) DESC`. Esto posiciona ofertas en `USD` (`120.000 $`, equivalentes a `110.400 €`) por delante de ofertas de `115.000 €`, y puede encumbrar salarios anómalos (>300.000) o mal parseados en origen.
- **Propuesta de implementación:**
  1. Ordenar mediante `CASE WHEN COALESCE(salary_max_eur, salary_max, 0) <= 250000 THEN COALESCE(salary_max_eur, CASE WHEN UPPER(COALESCE(salary_currency,'EUR'))='USD' THEN salary_max*0.92 WHEN UPPER(COALESCE(salary_currency,'EUR'))='GBP' THEN salary_max*1.17 ELSE salary_max END, salary_min, 0) ELSE 0 END DESC`.
  2. Aprovechar las columnas `salary_min_eur`/`salary_max_eur` propuestas en `M01-007` para evitar cálculo en tiempo de query.
  3. Verificar ordenando `/?sort=salary` con una oferta USD y una EUR cercanas en banda.
- **KPI / Resultado esperado:** Ranking salarial fidedigno en `sort=salary`, evitando que salarios en dólares o valores atípicos distorsionen las primeras posiciones.

### [M01-009] Permitir búsquedas mixtas con palabras cortas (`"React JS"`, `"Python AI"`, `"Go Dev"`) sin desactivar `FULLTEXT`
- **Prioridad:** `P1` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [jobFiltersSql.ts](file:///home/raul/proyecto_empleo/frontend/lib/jobFiltersSql.ts#L16-L52)
- **Situación actual (Evidencia verificada):** En `buildBooleanFulltextQuery` (`jobFiltersSql.ts#L22`), la regla `if (rawWords.some((w) => w.length < 3)) return '';` aborta todo el modo `FULLTEXT` si *cualquier* palabra tiene menos de 3 caracteres. Al buscar `"React JS"` o `"Python AI"`, la consulta cae al fallback `LOWER(title) LIKE '%react js%'`, que exige la cadena exacta contigua y devuelve 0 resultados para vacantes tituladas `"React / JavaScript"` o `"Python & AI Engineer"`.
- **Propuesta de implementación:**
  1. Separar las palabras de `rawWords` en `longTokens` (`>= 3` chars) y `shortTokens` (`< 3` chars).
  2. Si existen `longTokens` y no hay símbolos `[+#.]`, usar `MATCH(...) AGAINST (+longTokens* IN BOOLEAN MODE)` combinado con un `AND` por cada `shortToken` mediante `REGEXP` o `LIKE` con delimitador de palabra (`title`, `title_es`, `category`, `skills_json`).
  3. Si solo hay `shortTokens` (`"Go"`, `"AI"`, `"QA"`), aplicar búsqueda específica por token corto incluyendo `category`.
  4. Verificar buscando `"Python AI"` y `"React JS"` contra el catálogo real.
- **KPI / Resultado esperado:** Recuperación de resultados relevantes en combinaciones muy frecuentes (`"React JS"`, `"Python AI"`, `"Go Senior"`), reduciendo búsquedas vacías.

### [M01-010] Tokenizar búsquedas multi-palabra con caracteres especiales (`"Node.js Madrid"`, `"C# Senior"`) en lugar de `LIKE` contiguo
- **Prioridad:** `P1` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [jobFiltersSql.ts](file:///home/raul/proyecto_empleo/frontend/lib/jobFiltersSql.ts#L16-L20), [jobFiltersSql.ts](file:///home/raul/proyecto_empleo/frontend/lib/jobFiltersSql.ts#L46-L51)
- **Situación actual (Evidencia verificada):** La línea 20 de `jobFiltersSql.ts` devuelve `''` si `trimmed` contiene `+`, `#` o `.`. Eso provoca que consultas de varias palabras como `"Node.js Senior"` o `"C# Backend"` ejecuten `LOWER(title) LIKE '%node.js senior%'`, fallando siempre cuando el título real es `"Senior Node.js Developer"` o `"Backend Engineer (C# / .NET)"`.
- **Propuesta de implementación:**
  1. En la rama fallback `LIKE` de `buildJobFiltersWhere`, dividir `filters.query` por espacios (tope 4 palabras) y generar un `AND` por cada palabra sobre `(LOWER(title) LIKE $i OR LOWER(COALESCE(title_es, '')) LIKE $i OR LOWER(company) LIKE $i OR LOWER(COALESCE(description_snippet, '')) LIKE $i)`.
  2. Para `node.js`, añadir además equivalencia con `nodejs` cuando se detecte `node.js`.
  3. Verificar buscando `"Node.js Senior"` y `"C# Backend"` en `/api/jobs`.
- **KPI / Resultado esperado:** Las consultas multi-término con `.NET`, `Node.js`, `C#` y `C++` pasan de 0 resultados a devolver coincidencias exactas sin depender del orden de las palabras.

### [M01-011] Limitar el fallback en `queryJobsWithFilterFallback` a códigos de error de esquema (`1054`, `1191`) para evitar doble carga en MySQL
- **Prioridad:** `P2` | **Impacto:** `Rendimiento` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `Refactor`
- **Archivos exactos:** [jobs.ts](file:///home/raul/proyecto_empleo/frontend/lib/jobs.ts#L22-L44)
- **Situación actual (Evidencia verificada):** En `queryJobsWithFilterFallback` (`frontend/lib/jobs.ts#L24`), el `catch` captura cualquier excepción sin filtrar el código MySQL y reintenta la consulta con `LIKE` completo (`useFulltext = false`). Si el error inicial fue un timeout por pico de CPU o pérdida temporal de pool en el servidor (`i3-7100`), el reintento ejecuta una consulta `LIKE '%...%'` aún más pesada, amplificando la saturación.
- **Propuesta de implementación:**
  1. Capturar `(err: any)` y comprobar `const code = err?.errno || err?.code;`.
  2. Ejecutar la ruta fallback únicamente si `code === 1054 || code === 'ER_BAD_FIELD_ERROR' || code === 1191 || code === 'ER_FT_MATCHING_KEY_NOT_FOUND'`.
  3. Para otros errores, registrar log estructurado sin PII y devolver `[]` directamente.
  4. Verificar con test unitario mockeando `client.query` rechazando con `errno: 1205` (lock wait timeout) vs `errno: 1191`.
- **KPI / Resultado esperado:** Prevención de tormentas de reintentos pesados (`LIKE` full-scan) durante picos de carga en MySQL.

### [M01-012] Endurecer validación de parámetros y soporte `lang`/`cursor` explícito en `GET /api/jobs`
- **Prioridad:** `P1` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Hardening`
- **Archivos exactos:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/jobs/route.ts#L33-L91)
- **Situación actual (Evidencia verificada):** `GET /api/jobs` valida rangos numéricos en `min_salary` y `page`, pero acepta cadenas arbitrarias en `modality`, `date_range` y `experience`, ignora `lang` (que `LoadMoreJobs` ya envía en la línea 75) y no retorna metadatos de paginación (`hasMore`, `nextCursor`), obligando al cliente a inferir el final por `newJobs.length < 20` (disparando una petición vacía cuando una búsqueda devuelve exactamente 20 filas).
- **Propuesta de implementación:**
  1. Validar `modality`, `date_range` y `experience` contra `Set` permitidos (`['remoto', 'hibrido', 'presencial']`, `['24h', 'week', 'month']`, `['junior', 'mid', 'senior']`), descartando valores inválidos para evitar fragmentación de caché CDN (`s-maxage=60`).
  2. Consultar `limit + 1` (21 filas) en `getJobs` cuando venga `?meta=1` para determinar `hasMore` sin consulta `COUNT(*)` adicional, manteniendo el array plano por defecto para retrocompatibilidad.
  3. Verificar con peticiones `GET /api/jobs?modality=invalid` y `GET /api/jobs?meta=1`.
- **KPI / Resultado esperado:** Eliminación de peticiones redundantes al final del feed y mayor tasa de acierto de caché en Cloudflare para `/api/jobs`.

### [M01-013] Corregir gestión de errores, deduplicación por `id` y estabilidad del `IntersectionObserver` en `LoadMoreJobs`
- **Prioridad:** `P1` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [LoadMoreJobs.tsx](file:///home/raul/proyecto_empleo/frontend/components/LoadMoreJobs.tsx#L30-L150)
- **Situación actual (Evidencia verificada):** En `LoadMoreJobs.tsx#L117`, `loadMore` incluye `jobs`, `page` y `loading` en su array de dependencias. Cada página cargada destruye y recrea el `IntersectionObserver` (líneas 127-149). Además: (a) si `/api/jobs` falla (`500` o corte de red), `loading` vuelve a `false` mientras el centinela sigue en el viewport, desencadenando un bucle continuo de reintentos; (b) `setJobs((prev) => [...prev, ...newJobs])` no deduplica por `id` si entra una oferta nueva entre páginas (desplazando el offset).
- **Propuesta de implementación:**
  1. Añadir estado `loadError` con botón manual `"Reintentar carga"` y detener el `IntersectionObserver` cuando `loadError === true`.
  2. Deduplicar al anexar: `new Map([...prev, ...newJobs].map(j => [String(j.id), j])).values()`.
  3. Guardar `jobsRef` y `pageRef` para estabilizar `loadMore` y evitar recrear el observer en cada scroll.
  4. Verificar simulando fallo HTTP `500` en `/api/jobs` vía DevTools Network y comprobando que no entra en bucle y recupera al pulsar Reintentar.
- **KPI / Resultado esperado:** Cero bucles de peticiones fallidas en scroll infinito y cero tarjetas duplicadas por `key={job.id}` en el feed.

### [M01-014] Seleccionar `description_snippet_es`, `work_mode`, `skills_json` y `seniority_level` en `getJobs` / `getFeaturedJobs` y mostrar traducción en `JobCard`
- **Prioridad:** `P1` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [jobs.ts](file:///home/raul/proyecto_empleo/frontend/lib/jobs.ts#L55-L55), [jobs.ts](file:///home/raul/proyecto_empleo/frontend/lib/jobs.ts#L98-L98), [JobCard.tsx](file:///home/raul/proyecto_empleo/frontend/components/JobCard.tsx#L268-L273)
- **Situación actual (Evidencia verificada):** Tanto `getJobs` como `getFeaturedJobs` omiten `description_snippet_es`, `work_mode`, `skills_json` y `seniority_level` en su `SELECT`. En consecuencia, `JobCard.tsx#L271` solo recibe y renderiza `job.description_snippet` (en inglés en muchas ofertas remotas/internacionales) aunque la columna `description_snippet_es` ya esté traducida en MySQL y sí se use en `/job/[id]/page.tsx`.
- **Propuesta de implementación:**
  1. Ampliar la lista de columnas en `baseSelect` de `getJobs` y `getFeaturedJobs` con `description_snippet_es, work_mode, skills_json, seniority_level`.
  2. Actualizar `JobCard.tsx` para calcular `const displaySnippet = isEnglish ? job.description_snippet : (job.description_snippet_es || job.description_snippet);`.
  3. Verificar en Home cargando una oferta con `title_es` y `description_snippet_es` y comprobando que tanto título como resumen se muestran en español.
- **KPI / Resultado esperado:** Consistencia lingüística total entre la tarjeta del listado y la ficha de detalle, mejorando la legibilidad y el CTR en audiencia hispanohablante.

### [M01-015] Consolidar `types/job.ts` y retirar código legacy sin uso (`lib/mockJobs.ts`)
- **Prioridad:** `P3` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `Refactor`
- **Archivos exactos:** [job.ts](file:///home/raul/proyecto_empleo/frontend/types/job.ts#L1-L10), [mockJobs.ts](file:///home/raul/proyecto_empleo/frontend/lib/mockJobs.ts#L1-L147), [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/page.tsx#L436-L436), [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/page.tsx#L577-L577)
- **Situación actual (Evidencia verificada):** `frontend/types/job.ts` contiene apenas 10 líneas con un comentario obsoleto (`// <--- Aquí estaba el fallo actual`) y carece de campos reales (`title_es`, `description_snippet_es`, `salary_min`, `salary_max`, `salary_currency`, `work_mode`, `is_featured`, `category`). Por ello, `JobCard.tsx`, `FeaturedJobCard.tsx` y `LoadMoreJobs.tsx` redefinen interfaces `Job` divergentes y `app/page.tsx` usa `any` en todos los mapas (`previewJob: any`, `job: any`). Además, `frontend/lib/mockJobs.ts` tiene 0 importaciones en todo el repositorio.
- **Propuesta de implementación:**
  1. Definir `JobSummary` y `JobDetail` completos en `frontend/types/job.ts` e importarlos desde `lib/jobs.ts`, `app/page.tsx`, `JobCard.tsx`, `FeaturedJobCard.tsx` y `LoadMoreJobs.tsx`.
  2. Eliminar `frontend/lib/mockJobs.ts` tras confirmar que no existe referencia en `tests/` ni scripts externos.
  3. Verificar con `npx tsc --noEmit` en `frontend/`.
- **KPI / Resultado esperado:** Tipado estricto de extremo a extremo sin `any` entre BD, API y tarjetas UI, reduciendo errores de propiedades omitidas.

### [M01-016] Eliminar condición de carrera y subconteo en telemetría `search` / `zeroResults` de Home
- **Prioridad:** `P0` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/page.tsx#L588-L597), [SiteMetricsTracker.tsx](file:///home/raul/proyecto_empleo/frontend/components/SiteMetricsTracker.tsx#L33-L52), [consolidate_production_schema.py](file:///home/raul/proyecto_empleo/backend/consolidate_production_schema.py#L959-L968)
- **Situación actual (Evidencia verificada):** `page.tsx#L589` expone `data-search-results-count={jobs.length}`, pero: (1) solo cuenta `jobs.length` sin sumar `featuredJobs.length`, generando falsos `zeroResults: true` cuando hay ofertas destacadas coincidentes; (2) `SiteMetricsTracker.tsx#L39-L49` lee el atributo `250ms` después de cambiar `?q=`, mientras la transición RSC de Next.js puede tardar >250ms y devolver el `data-search-results-count` de la búsqueda anterior; (3) las búsquedas solo por ubicación/modalidad/salario (sin `q`) no registran `zero_results` en `analytics_daily_searches`.
- **Propuesta de implementación:**
  1. Añadir en `page.tsx#L589` los atributos atómicos `data-search-results-count={jobs.length + featuredJobs.length}` y `data-search-query={q.trim().toLowerCase()}` en el contenedor de resultados (incluyendo también un marcador con `0` cuando solo se filtren facetas).
  2. Sincronizar la lectura del tracker verificando que `data-search-query` coincide con el `q` actual (o mediante `MutationObserver` breve) antes de enviar `eventType: 'search'`.
  3. Verificar en `/admin/metricas` y `v_ai_search_gaps_30d` tras realizar una búsqueda real con 0 resultados y otra con resultados destacados.
- **KPI / Resultado esperado:** Datos fiables en `analytics_daily_searches` y `v_ai_search_gaps_30d` para orientar nuevos scrapers y contenido SEO.

### [M01-017] Evitar queries redundantes en `app/page.tsx` durante búsquedas y deduplicar contra `generateMetadata` con `React.cache`
- **Prioridad:** `P0` | **Impacto:** `Rendimiento` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Optimización`
- **Archivos exactos:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/page.tsx#L46-L58), [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/page.tsx#L222-L231), [jobs.ts](file:///home/raul/proyecto_empleo/frontend/lib/jobs.ts#L108-L215)
- **Situación actual (Evidencia verificada):** En cada carga de Home con filtros (`/?q=react`), `generateMetadata` ejecuta `getFilteredJobsCount(filters)` y acto seguido `Home` ejecuta **7 promesas** en `Promise.all`: vuelve a llamar `getFilteredJobsCount(filters)`, llama `getJobsCount()` (que ni se renderiza cuando `hasSearchOrPage === true`), y llama `getJobOfTheDay()` (que tampoco se renderiza cuando `hasSearchOrPage === true`, líneas 342 vs 520, aunque sí va en el rail lateral para `JobOfTheDayWidget`), además de `getTrendingTech()` y `getLatestBlogPosts(3)` sin `unstable_cache`.
- **Propuesta de implementación:**
  1. Envolver `getJobs`, `getFilteredJobsCount` y `getFeaturedJobs` con `cache(...)` de React (o deduplicación por clave de filtros serializada) para compartir el resultado entre `generateMetadata` y `Home` en la misma request.
  2. Cachear `getJobOfTheDay`, `getTrendingTech` y `getLatestBlogPosts(3)` con `unstable_cache` (TTL `300s`–`900s`, tags `['jobs-daily', 'blog']`), al igual que `getCachedTotalActiveJobsCount`.
  3. Omitir `getJobsCount()` cuando `hasSearchOrPage === true` si no se renderiza el badge del Hero.
  4. Verificar midiendo número de queries MySQL por request en Home filtrada (reducción de 8 queries a 3 queries).
- **KPI / Resultado esperado:** Reducción de ~60 % de carga SQL por búsqueda interactiva y menor TTFB en `ecosierraserver` (`i3-7100`).

### [M01-018] Rediseñar estado `Zero-Results` en Home con relajación de filtros y alternativas inmediatas
- **Prioridad:** `P1` | **Impacto:** `UX` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/page.tsx#L659-L675)
- **Situación actual (Evidencia verificada):** Cuando la combinación de filtros no devuelve ofertas, `app/page.tsx#L660-L674` renderiza únicamente un texto estático (`"No se encontraron ofertas con esos filtros."`) sin botones interactivos para limpiar o relajar criterios, sin enlaces directos a búsquedas relacionadas y sin ofertas alternativas. El usuario queda bloqueado y debe volver manualmente arriba a editar los inputs.
- **Propuesta de implementación:**
  1. Incluir botones directos de recuperación: `"Limpiar todos los filtros"` (`<Link href={isEnglish ? '/?lang=en#explorador' : '/#explorador'}>`), `"Quitar filtro de ubicación"` (si `loc` está activo) y `"Ver en 100% Remoto"` (si `modality !== 'remoto'`).
  2. Cuando `jobs.length === 0 && featuredJobs.length === 0`, ejecutar una consulta ligera de fallback (`getJobs({ query: q || undefined }, 1, 3)` relajando `loc`/`minSalary`) para mostrar 3 alternativas activas bajo el título `"Quizá te interese sin restricciones de ubicación/salario"`.
  3. Integrar chips rápidos hacia `/trabajos/react`, `/trabajos/python`, `/trabajos/java` y `/trabajo-remoto`.
  4. Verificar navegando a `/?q=React&location=Soria&min_salary=60000` y comprobando que existen CTAs y alternativas accionables.
- **KPI / Resultado esperado:** Reducción de la tasa de rebote en búsquedas sin resultados exactos y mayor transición hacia páginas sectoriales o suscripción.

### [M01-019] Sincronizar `SearchFilters` con cambios externos de `searchParams` (navegación Atrás/Adelante y enlaces internos)
- **Prioridad:** `P1` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [SearchFilters.tsx](file:///home/raul/proyecto_empleo/frontend/app/components/SearchFilters.tsx#L14-L22), [SearchFilters.tsx](file:///home/raul/proyecto_empleo/frontend/app/components/SearchFilters.tsx#L73-L111)
- **Situación actual (Evidencia verificada):** En `SearchFilters.tsx#L14-L21`, los estados (`query`, `location`, `modality`, etc.) solo se inicializan al montar el componente. Si el usuario hace clic en un enlace externo/chip que cambia la URL (ej. pulsar `"React"` en el footer de una `JobCard` hacia `/?q=React`, o usar el botón **Atrás** del navegador desde `/?q=Python` a `/?q=React`), `SearchFilters` no actualiza sus estados locales con los nuevos `searchParams`. Peor aún: al dispararse el `useEffect` (línea 75), `nextQsWithoutPage !== currQsWithoutPage`, por lo que `400ms` después puede sobrescribir la URL de nuevo al valor antiguo del input.
- **Propuesta de implementación:**
  1. Añadir un `useEffect` que observe `searchParams.toString()` y actualice los estados locales cuando la URL haya cambiado desde fuera (comparando contra una `lastPushedQsRef` para no pisar lo que el usuario está tecleando).
  2. Aplicar `.trim()` también al comparar `query`/`location` al construir `params` (línea 77-78) para evitar disparar `replace` por espacios finales.
  3. Verificar navegando `/?q=Python` → clic en chip `React` de `JobCard` → botón Atrás del navegador y comprobando que el input y la URL permanecen coherentes.
- **KPI / Resultado esperado:** Navegación historial del navegador 100 % predecible sin regresiones fantasma de URL tras 400ms.

### [M01-020] Añadir patrón WAI-ARIA Combobox, navegación por teclado y `enterKeyHint="search"` en `SearchFilters`
- **Prioridad:** `P1` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `UX Polish`
- **Archivos exactos:** [SearchFilters.tsx](file:///home/raul/proyecto_empleo/frontend/app/components/SearchFilters.tsx#L150-L254)
- **Situación actual (Evidencia verificada):** Los desplegables de sugerencias de tecnología (`L184-L199`) y ubicación (`L238-L253`) son `<ul><li>` simples sin `role="listbox"`, `role="option"`, `aria-expanded`, ni soporte de teclas `ArrowDown`, `ArrowUp`, `Enter` o `Escape`. Además, los `<li>` usan `onMouseDown`, lo que en pantallas táctiles móviles puede seleccionar accidentalmente una opción cuando el usuario solo intenta deslizar la lista; y los `<input>` carecen de `enterKeyHint="search"`.
- **Propuesta de implementación:**
  1. Añadir `role="combobox"`, `aria-autocomplete="list"`, `aria-expanded`, `aria-controls` y `enterKeyHint="search"` a `#search-tech-input` y `#search-loc-input`.
  2. Implementar estado `activeIndex` con handlers `onKeyDown` (`ArrowDown`, `ArrowUp`, `Enter`, `Escape`) en ambos inputs y `role="listbox"` / `role="option"` / `aria-selected` en los `<ul>`/`<li>`.
  3. Cambiar `onMouseDown` por `onClick` (gestionando cierre con `onBlur` diferido o `contains` en `focusout`) para evitar selecciones accidentales al hacer scroll táctil.
  4. Verificar navegando solo con teclado (`/`, flechas, `Enter`, `Escape`) y con lector de pantalla.
- **KPI / Resultado esperado:** Accesibilidad WCAG 2.1 AA en el buscador principal y mejora de tasa de uso del autocompletado en escritorio y móvil.

### [M01-021] Mostrar contador de filtros avanzados activos y pills removibles en `SearchFilters`
- **Prioridad:** `P2` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `UX Polish`
- **Archivos exactos:** [SearchFilters.tsx](file:///home/raul/proyecto_empleo/frontend/app/components/SearchFilters.tsx#L66-L71), [SearchFilters.tsx](file:///home/raul/proyecto_empleo/frontend/app/components/SearchFilters.tsx#L395-L422)
- **Situación actual (Evidencia verificada):** `SearchFilters` oculta `modality`, `experience`, `minSalary` y `dateRange` bajo `showAdvanced`. Aunque se autoexpande si alguno viene en la URL al montar, si el usuario contrae el panel o aplica filtros rápidos (`Remoto`, `Con sueldo`, `Mayor salario`), no hay resumen visual de los criterios activos ni posibilidad de eliminar un filtro concreto con un clic sin abrir el desplegable.
- **Propuesta de implementación:**
  1. Calcular `activeAdvancedCount = [modality, experience, minSalary, dateRange].filter(Boolean).length` y mostrarlo como badge numérico en el botón `"Filtros avanzados (N)"`.
  2. Renderizar una barra compacta de *active filter chips* debajo de las acciones (`Modalidad: Híbrido ×`, `Experiencia: Senior ×`, `Salario: ≥40.000€ ×`) con targets táctiles `min-h-[44px]` o botón accesible de limpieza individual.
  3. Verificar aplicando 2 filtros avanzados, colapsando el panel y eliminando uno desde su chip.
- **KPI / Resultado esperado:** Menor fricción al refinar búsquedas multifacéticas y mayor claridad del estado actual del catálogo.

### [M01-022] Unificar taxonomía y ampliar capacidades de `AISearchBar` (seniority, modalidad híbrida, salarios `25k–80k`, `AI/IA`)
- **Prioridad:** `P1` | **Impacto:** `SEO` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Refactor`
- **Archivos exactos:** [AISearchBar.tsx](file:///home/raul/proyecto_empleo/frontend/components/AISearchBar.tsx#L46-L125), [AISearchBar.tsx](file:///home/raul/proyecto_empleo/frontend/components/AISearchBar.tsx#L167-L199), [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/page.tsx#L70-L84)
- **Situación actual (Evidencia verificada):** `AISearchBar` (actualmente no importado en ninguna página activa) duplica la tabla de tecnologías de `app/page.tsx#L70-L84` con divergencias graves: `AISearchBar` mapea `devops` → `/trabajos/devops` (línea 56), mientras `page.tsx` mapea `'devops': 'cloud'`; `AISearchBar` solo detecta `30k`, `40k` y `50k` (ignorando `60k`, `70k`, `80k`, `25k`), ignora seniority (`junior`, `senior`), ignora `híbrido`, y su dropdown de `recentSearches` no se cierra con `Escape`.
- **Propuesta de implementación:**
  1. Extraer un módulo único `frontend/lib/searchIntent.ts` compartido entre `AISearchBar` y `app/page.tsx` (`KNOWN_TECH_SLUGS`, `KNOWN_CITY_SLUGS`, `parseSearchIntent(q)`).
  2. Ampliar la detección a `25k..80k`, `junior`/`senior` y `híbrido`, enviando a `/trabajos/...` solo cuando exista ruta programática válida y al buscador paramétrico `/?q=...&modality=...&min_salary=...&experience=...` en combinaciones complejas.
  3. Añadir cierre por `Escape` y roles ARIA en el historial de búsquedas recientes de `AISearchBar`.
  4. Verificar con tests unitarios en Vitest cubriendo `"React 60k Madrid"`, `"DevOps remoto"`, `"C# .NET Barcelona"` y `"Junior Python híbrido"`.
- **KPI / Resultado esperado:** Enrutamiento semántico consistente hacia landings pSEO sin 404 ni discrepancias de canonical entre Home y `AISearchBar`.

### [M01-023] Convertir la barra simulada del Hero en Home en un buscador funcional above-the-fold
- **Prioridad:** `P1` | **Impacto:** `Conversión` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `UX Polish`
- **Archivos exactos:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/page.tsx#L399-L416), [AISearchBar.tsx](file:///home/raul/proyecto_empleo/frontend/components/AISearchBar.tsx#L134-L162)
- **Situación actual (Evidencia verificada):** En la Pantalla 1 del Hero Split (`app/page.tsx#L400-L415`), el recuadro visual de búsqueda `"Cargo, stack o ciudad (React, Go, Remoto...)"` con lupa y tecla `/` es en realidad un `<a href="#explorador">`. Cuando un usuario hace clic pensando que va a escribir directamente, la página pega un salto hacia abajo hasta `#explorador`, rompiendo la expectativa interactiva y el foco instantáneo.
- **Propuesta de implementación:**
  1. Sustituir el `<a href="#explorador">` de líneas 400-415 por un formulario compacto real (`<form action="/" method="GET">` o variante compacta de `AISearchBar`) con `<input name="q" ... />` y botón `"Buscar →"` accesible, o conectado al atajo `/`.
  2. Mantener los 4 chips rápidos (`React`, `Python`, `DevOps`, `Remoto`) debajo/al lado para navegación en 1 clic.
  3. Verificar en desktop y móvil que se puede escribir y enviar una búsqueda directamente desde el Hero sin saltos de scroll inesperados.
- **KPI / Resultado esperado:** Aumento de interacciones de búsqueda above-the-fold y reducción del abandono inicial en el Hero Split.

### [M01-024] Unificar parámetro `?location=` vs `?ubicacion=` y resetear `?page=` en `Search.tsx` y `LocationFilter.tsx`
- **Prioridad:** `P1` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [Search.tsx](file:///home/raul/proyecto_empleo/frontend/components/Search.tsx#L12-L37), [LocationFilter.tsx](file:///home/raul/proyecto_empleo/frontend/components/LocationFilter.tsx#L20-L84), [SearchFilters.tsx](file:///home/raul/proyecto_empleo/frontend/app/components/SearchFilters.tsx#L15-L15)
- **Situación actual (Evidencia verificada):** `LocationFilter.tsx` lee y escribe el query param `ubicacion` (líneas 24, 26, 56), mientras `SearchFilters.tsx`, `app/page.tsx` y `/api/jobs` utilizan `location`. Además, ni `Search.tsx#L20-L28` ni `LocationFilter.tsx#L21-L29` eliminan `page` al cambiar la búsqueda (dejando al usuario en `?page=4` con 0 resultados), `LocationFilter` es un input no controlado que no refleja cambios externos de URL ni muestra estado `aria-pressed` en los botones rápidos (`Remoto`, `Madrid`, `Barcelona`), y su título `<h3>` incluye un emoji `🌍` sin `aria-hidden="true"`.
- **Propuesta de implementación:**
  1. En `Search.tsx` y `LocationFilter.tsx`, ejecutar `params.delete('page')` dentro de `handleSearch` y `handleClear` / `handleQuickClick`.
  2. Convertir `LocationFilter` en componente controlado sincronizado con `searchParams.get('location') || searchParams.get('ubicacion') || ''`, añadiendo `aria-pressed` en los chips y `aria-hidden="true"` en `🌍`.
  3. Estandarizar en `location` (con fallback de lectura de `ubicacion` para no romper enlaces antiguos).
  4. Verificar desde `/trabajos/informatica-tecnologia` estando en página 3 al escribir una nueva tecnología o ciudad.
- **KPI / Resultado esperado:** Cero pantallas vacías por conservar `?page=N` tras refinar búsqueda y parámetros URL homogéneos en todo el portal.

### [M01-025] Añadir semántica `tablist`/`tab`, navegación por teclado y reset de `?page=` en `ScopeTabs`
- **Prioridad:** `P2` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `UX Polish`
- **Archivos exactos:** [ScopeTabs.tsx](file:///home/raul/proyecto_empleo/frontend/components/ScopeTabs.tsx#L5-L43)
- **Situación actual (Evidencia verificada):** `ScopeTabs.tsx` renderiza dos `<button>` simples dentro de un `<div>` sin `role="tablist"`, `role="tab"` ni `aria-selected`, con emojis `🇪🇸`/`🌍` expuestos a lectores de pantalla sin `aria-hidden="true"`, y `handleTabChange` (líneas 12-16) no borra `page` de `URLSearchParams`, lo que puede dejar al usuario en una página inexistente al cambiar entre `España` y `Global`.
- **Propuesta de implementación:**
  1. Añadir `role="tablist"` con `aria-label="Ámbito geográfico"`, `role="tab"`, `aria-selected={currentScope === '...'}` y soporte de flechas `ArrowLeft`/`ArrowRight`.
  2. Llamar `params.delete('page')` en `handleTabChange` y envolver los emojis en `<span aria-hidden="true">`.
  3. Verificar la accesibilidad con teclado y la URL resultante tras cambiar de pestaña desde `?page=2`.
- **KPI / Resultado esperado:** Cumplimiento de patrón ARIA Tabs y eliminación de paginación rota al alternar ámbito geográfico.

### [M01-026] Corregir página inicial en `LoadMoreJobs` al entrar en `/?page=N` y calcular `hasNextPage` por conteo real
- **Prioridad:** `P1` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/page.tsx#L274-L274), [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/page.tsx#L657-L657), [LoadMoreJobs.tsx](file:///home/raul/proyecto_empleo/frontend/components/LoadMoreJobs.tsx#L25-L55)
- **Situación actual (Evidencia verificada):** En `app/page.tsx#L274`, `hasNextPage` se calcula como `jobs.length === 20`. Si hay exactamente 20 resultados totales, el cliente cree que hay más y hace una petición vacía a `/api/jobs`. Más grave aún: `LoadMoreJobs.tsx#L35` y `#L53` hardcodean `useState(2)` y `setPage(2)`. Si un usuario o crawler aterriza en `/?page=3`, el servidor renderiza la página 3, pero al hacer scroll `LoadMoreJobs` pide `?page=2`, insertando ofertas anteriores duplicadas y sobreescribiendo la URL con `?page=2`.
- **Propuesta de implementación:**
  1. Calcular en `app/page.tsx`: `const hasNextPage = filteredCount > validPage * 20;`.
  2. Pasar `initialPage={validPage}` como prop a `<LoadMoreJobs lang={lang} initiallyHasMore={hasNextPage} initialPage={validPage} />` e inicializar `useState(initialPage + 1)` en `LoadMoreJobs`.
  3. Verificar entrando directamente en `/?page=2` y comprobando que al hacer scroll carga `?page=3` y no `?page=2`.
- **KPI / Resultado esperado:** Paginación progresiva SSR + cliente exacta sin duplicados ni saltos hacia atrás.

### [M01-027] Corregir lógica de `canonical` y `robots` en `generateMetadata` de `app/page.tsx` para filtros combinados
- **Prioridad:** `P1` | **Impacto:** `SEO` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/page.tsx#L69-L154)
- **Situación actual (Evidencia verificada):** En `app/page.tsx#L88-L114`, basta con que `q` coincida con `KNOWN_TECH_SLUGS` (ej. `q=React`) para fijar `canonical` en `/trabajos/react` **incluso si están activos `min_salary=50000`, `experience=senior`, `modality=hibrido` o una ciudad fuera de `KNOWN_CITY_SLUGS` (ej. `location=Soria`)** y sin marcar `noindex`! Así, una URL paramétrica con contenido ultra-filtrado (`?q=React&location=Soria`) declara canonical a `/trabajos/react` pero no está bloqueada con `noindex`, mientras `KNOWN_TECH_SLUGS` tampoco incluye `c++`, `rust`, `terraform` o `graphql` que sí tiene `AISearchBar`.
- **Propuesta de implementación:**
  1. Solo emitir `canonical` hacia `/trabajos/${sectorSlug}` cuando `hasExtraParamFilters === false` (`!minSalary && !modality && !dateRange && !experience && !withSalary && sort === 'recent'`) y, si existe `loc`, que `citySlug` esté definido en `KNOWN_CITY_SLUGS`.
  2. Para cualquier filtro paramétrico no programático (`Soria`, `min_salary`, `experience`, etc.), mantener `robots: { index: false, follow: true }` y `canonical` limpio a `/` (o `/en`).
  3. Verificar inspeccionando las etiquetas `<link rel="canonical">` y `<meta name="robots">` de `/?q=React&location=Soria` y `/?q=React&min_salary=50000`.
- **KPI / Resultado esperado:** Protección de presupuesto de rastreo (*crawl budget*) y prevención de señales canónicas contradictorias ante Googlebot.

### [M01-028] Alinear `app/loading.tsx` y `app/job/loading.tsx` con el sistema de tokens `--bg-*` y el layout real Hero Split / Ficha
- **Prioridad:** `P2` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `UX Polish`
- **Archivos exactos:** [loading.tsx](file:///home/raul/proyecto_empleo/frontend/app/loading.tsx#L4-L66), [loading.tsx](file:///home/raul/proyecto_empleo/frontend/app/job/loading.tsx#L1-L23), [loading.tsx](file:///home/raul/proyecto_empleo/frontend/app/job/[id]/loading.tsx#L4-L81)
- **Situación actual (Evidencia verificada):** `app/loading.tsx` y `app/job/loading.tsx` utilizan clases Tailwind genéricas heredadas (`bg-white dark:bg-slate-900`, `border-gray-100`, `bg-white/10`) que rompen la coherencia cromática con los tokens (`--bg-canvas`, `--bg-surface`, `--bg-subtle`, `ledger-card`). Además, `app/loading.tsx` dibuja un Hero centrado clásico (`text-center`, `-mt-8`) que no coincide con el Hero Split de `app/page.tsx#L344-L518`, generando un salto visual fuerte al completar la carga.
- **Propuesta de implementación:**
  1. Actualizar `app/loading.tsx` con `grid-12` (tesis izquierda + app-frame derecha) y tarjetas `ledger-card` con `--bg-subtle`.
  2. Alinear `app/job/loading.tsx` y `app/job/[id]/loading.tsx` (reemplazando `bg-gray-200 dark:bg-slate-700` en líneas 38-48 de `[id]/loading.tsx` por `bg-[var(--bg-subtle)]`).
  3. Verificar activando throttling `Slow 3G` en Chrome DevTools y comprobando transición sin parpadeo blanco ni CLS.
- **KPI / Resultado esperado:** Transición visual continua durante navegación SSR/ISR y reducción del CLS percibido.

### [M01-029] Evitar oferta duplicada dentro del App-Frame del Hero en `app/page.tsx` y añadir CTA B2B en `Ofertas destacadas`
- **Prioridad:** `P3` | **Impacto:** `Ingresos B2B/B2C` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `UX Polish`
- **Archivos exactos:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/page.tsx#L287-L289), [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/page.tsx#L570-L582)
- **Situación actual (Evidencia verificada):** En `app/page.tsx#L288`, `heroPreviewJobs` concatena `featuredJobs.slice(0, 1)` y `jobs`, y justo debajo (líneas 488-513) se muestra la card `jobOfTheDay`. Si `jobOfTheDay` coincide con el primer elemento de `featuredJobs` o `jobs`, la misma vacante aparece duplicada dentro del mismo recuadro del Hero. Además, la sección `"Ofertas destacadas"` (`L572-L575`) no incluye enlace para que un reclutador pueda destacar su propia vacante.
- **Propuesta de implementación:**
  1. Filtrar `jobOfTheDay?.id` al construir `heroPreviewJobs`:
     ```ts
     const heroPreviewJobs = [...featuredJobs.slice(0, 1), ...jobs]
       .filter((j, i, arr) => j.id !== jobOfTheDay?.id && arr.findIndex((x) => x.id === j.id) === i)
       .slice(0, 3);
     ```
  2. Añadir en la cabecera de `"Ofertas destacadas"` un enlace discreto `<Link href="/publicar-oferta?plan=destacada">Destacar vacante →</Link>`.
  3. Verificar en Home comprobando que el Hero muestra 4 vacantes distintas entre sí.
- **KPI / Resultado esperado:** Mejor aprovechamiento del escaparate above-the-fold y mayor visibilidad orgánica del producto B2B de ofertas destacadas.

### [M01-030] Sustituir multiplicadores salariales estáticos (`*0.72`, `*1.38`) en Home y Fichas por percentiles reales agregados de `jobs`
- **Prioridad:** `P2` | **Impacto:** `SEO` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Optimización`
- **Archivos exactos:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/page.tsx#L811-L826), [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/job/[id]/page.tsx#L826-L829), [jobs.ts](file:///home/raul/proyecto_empleo/frontend/lib/jobs.ts#L175-L215)
- **Situación actual (Evidencia verificada):** La tabla de `"Referencia salarial nacional"` de Home (`page.tsx#L812-L814`) y `SalaryPercentileBar` en `/job/[id]/page.tsx#L826-L828` calculan `P25` y `P75` multiplicando `TECH_DETAILS[slug].baseAvg` por constantes fijas (`0.72` y `1.38`). Aunque el texto afirma `"Analizamos cada vacante indexada para extraer... las bandas salariales reales en España"`, los valores no reflejan la distribución real actual de la base de datos.
- **Propuesta de implementación:**
  1. Crear `getCachedStackSalaryBenchmarks()` en `frontend/lib/jobs.ts` usando `unstable_cache` (TTL 6 horas) que calcule P25/P50/P75 reales sobre ofertas activas en EUR (`salary_min`/`salary_max`) de los últimos 90 días cuando haya `>= 5` muestras para el stack, con fallback a `TECH_DETAILS` cuando la muestra sea insuficiente.
  2. Consumir ese helper tanto en `app/page.tsx` como en `app/job/[id]/page.tsx`, mostrando el tamaño de muestra (`n = X vacantes`) cuando sea dato empírico.
  3. Verificar comparando la tabla de Home con una consulta SQL agregada real en MySQL.
- **KPI / Resultado esperado:** Mayor credibilidad E-E-A-T ante usuarios y Google, y coherencia de datos salariales entre Home, Fichas y `/salarios`.

### [M01-031] Modernizar `app/not-found.tsx` con tokens de diseño, enlaces a catálogos curados y búsqueda contextual desde la URL 404
- **Prioridad:** `P3` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `UX Polish`
- **Archivos exactos:** [not-found.tsx](file:///home/raul/proyecto_empleo/frontend/app/not-found.tsx#L1-L111), [error.tsx](file:///home/raul/proyecto_empleo/frontend/app/error.tsx#L20-L95)
- **Situación actual (Evidencia verificada):** `not-found.tsx` mezcla clases heredadas (`border-gray-200 dark:border-slate-800/80` en línea 104), tiene un botón de envío con carácter `→` plano sin icono SVG ni `min-h-[44px]` consistente con `SearchFilters`, y no enlaza a las rutas de descubrimiento diario (`/ofertas-hoy`, `/empleo-del-dia`, `/mejores-ofertas-semana`). Tampoco extrae posibles palabras clave si el usuario llega a una ruta `/job/react-developer-...` expirada sin tombstone.
- **Propuesta de implementación:**
  1. Reemplazar los bordes heredados por `border-[var(--border-subtle)]` y mejorar el botón de búsqueda con icono SVG accesible.
  2. Añadir un pequeño componente cliente en `not-found.tsx` que lea `usePathname()`, extraiga términos técnicos si coincide con `/job/...` o `/trabajos/...` y ofrezca un botón contextual `"Buscar ofertas de <tech> →"`.
  3. Añadir enlaces a `/ofertas-hoy` y `/mejores-ofertas-semana` en la barra de navegación rápida.
  4. Verificar visitando una URL inexistente como `/job/senior-python-barcelona-99999999`.
- **KPI / Resultado esperado:** Recuperación de tráfico orgánico que aterriza en URLs 404 históricas hacia búsquedas activas.

### [M01-032] Corregir riesgo de hidratación y enriquecer `FeaturedJobCard` con snippet, stack y acciones de retención
- **Prioridad:** `P1` | **Impacto:** `Ingresos B2B/B2C` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [FeaturedJobCard.tsx](file:///home/raul/proyecto_empleo/frontend/components/FeaturedJobCard.tsx#L18-L109), [JobCard.tsx](file:///home/raul/proyecto_empleo/frontend/components/JobCard.tsx#L50-L54)
- **Situación actual (Evidencia verificada):** En `FeaturedJobCard.tsx`, las líneas 22 y 79 ejecutan `new Date().getTime()` y `new Date(job.created_at).toLocaleDateString(...)` directamente en el render sin formato UTC determinista ni `useEffect`, exponiendo diferencias de fecha/zona horaria respecto al navegador y a `JobCard`. Adicionalmente, las ofertas destacadas de pago B2B muestran **menos información** que las ofertas gratuitas de `JobCard`: no muestran `description_snippet`/`description_snippet_es`, no muestran chips de stack tecnológico ni ofrecen los botones `SaveJobButton` / `CompareJobButton`.
- **Propuesta de implementación:**
  1. Reutilizar el formateador UTC determinista (`formatDeterministicShortDate`) para la fecha y mover el cálculo relativo (`Reciente`/`Últimos días`) a un helper determinista basado en UTC o `useEffect` en componente cliente.
  2. Renderizar `description_snippet_es || description_snippet` (máx. 2 líneas) y hasta 3 tags de stack detectados, además de `SaveJobButton` y `CompareJobButton` con `relative z-10`.
  3. Verificar en Home con una oferta `is_featured = TRUE` comprobando ausencia de warnings de hidratación y mayor información visual.
- **KPI / Resultado esperado:** Mayor CTR y tasa de guardado en vacantes patrocinadas B2B, incrementando el retorno para empresas anunciantes.

### [M01-033] Evitar falsos positivos en `compatScore` de `JobCard` (`includes("go")` / `includes("java")`) y extraer `TECH_PATTERNS` fuera del render
- **Prioridad:** `P1` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [JobCard.tsx](file:///home/raul/proyecto_empleo/frontend/components/JobCard.tsx#L65-L99), [JobCard.tsx](file:///home/raul/proyecto_empleo/frontend/components/JobCard.tsx#L169-L189)
- **Situación actual (Evidencia verificada):** En `JobCard.tsx#L75`, el cálculo de afinidad (`compatScore`) comprueba `combined.includes(kw)`. Si el candidato tiene `"go"` o `"java"` o `"c"` en `subscriber_tech_keywords`, `combined.includes("go")` coincide con `"código"`, `"cargo"`, `"algo"` o `"luego"` (mostrando `100% match` falso en casi todas las ofertas!), y `combined.includes("java")` da positivo en ofertas de `"JavaScript"`. Además, el array `techPatterns` con 16 expresiones regulares (`L169-L186`) se recrea en cada render de cada tarjeta.
- **Propuesta de implementación:**
  1. Extraer las constantes de patrones a un módulo compartido `frontend/lib/techExtract.ts` compilado una sola vez al cargar el bundle.
  2. Crear `matchesKeywordToken(text: string, kw: string): boolean` usando límites de palabra `\b...\b` (con manejo especial de `c#`, `c++`, `.net`, `node.js`, y evitando que `java` coincida con `javascript`), incorporando también `job.skills_json` y `job.description_snippet_es`.
  3. Añadir un atributo `title` explicativo en el badge (`Coincide con: React, TypeScript`).
  4. Verificar en tests unitarios que `"go"` no hace match con `"código fuente"` y `"java"` no hace match con `"JavaScript developer"`.
- **KPI / Resultado esperado:** Badge `% match` fiable en las tarjetas, aumentando la confianza y el CTR de los candidatos suscritos.

### [M01-034] Corregir enlaces rotos de `"Salarios →"` en `JobCard` y ampliar extracción de stack (`Go`, `C#`, `.NET`, `C++`, `Terraform`, `skills_json`)
- **Prioridad:** `P1` | **Impacto:** `SEO` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [JobCard.tsx](file:///home/raul/proyecto_empleo/frontend/components/JobCard.tsx#L169-L189), [JobCard.tsx](file:///home/raul/proyecto_empleo/frontend/components/JobCard.tsx#L278-L296), [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/job/[id]/page.tsx#L1161-L1167)
- **Situación actual (Evidencia verificada):** En `JobCard.tsx#L287-L295`, si `detectedTech` existe, se renderiza siempre `<Link href={/salarios/${detectedTech}}>Salarios →</Link>` sin validar si `detectedTech` está soportado en `TECH_DETAILS` (como sí hace `job/[id]/page.tsx#L1161`). Por ejemplo, una oferta cuyo primer match es `Next.js`, `Docker` o `Vue` apunta a `/salarios/nextjs` o `/salarios/docker` aunque no exista detalle en `TECH_DETAILS` (pudiendo devolver soft-404 o página genérica). Además, línea 184 busca solo `\bgolang\b` (omitiendo `"Go"`), y faltan `C#`, `.NET`, `C++`, `Kubernetes` (`/salarios` vs `/trabajos`) o `skills_json`.
- **Propuesta de implementación:**
  1. Comprobar `Boolean(detectedTech && TECH_DETAILS[detectedTech])` (o buscar el primer tech de `detectedTechs` presente en `TECH_DETAILS`) antes de renderizar el enlace `Salarios →`.
  2. Priorizar `job.skills_json` cuando esté poblado por el `enricher`, y usar `title + title_es + description_snippet + description_snippet_es` para detectar `Go` (`/\bGo\b/` sensible a mayúsculas o `/\bgolang\b/i`), `C#`/`.NET` y `C++`.
  3. Verificar que ninguna `JobCard` genera enlaces `/salarios/<slug>` fuera de `TECH_DETAILS`.
- **KPI / Resultado esperado:** Cero enlaces internos hacia páginas salariales sin soporte de datos y etiquetas de stack más precisas en cada tarjeta.

### [M01-035] Alinear umbral de expiración (`38–45d`), cálculo de `diffDays` y pill de modalidad (`Remoto`/`Híbrido`) en `JobCard`
- **Prioridad:** `P2` | **Impacto:** `UX` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [JobCard.tsx](file:///home/raul/proyecto_empleo/frontend/components/JobCard.tsx#L101-L122), [JobCard.tsx](file:///home/raul/proyecto_empleo/frontend/components/JobCard.tsx#L151-L157), [JobCard.tsx](file:///home/raul/proyecto_empleo/frontend/components/JobCard.tsx#L241-L266)
- **Situación actual (Evidencia verificada):** En `JobCard.tsx#L105`, `diffDays = Math.ceil(diffMs / 86400000)` hace que una vacante publicada hace 25 horas marque `"hace 2d"`. Más llamativo es `isExpiringSoon = diffDays >= 90` (línea 107): el ciclo de vida del portal caduca las ofertas a los **45 días** (`job/[id]/page.tsx#L532` y `docs/cerebro/02_NEGOCIO_Y_SEO/ciclo_vida_ofertas`), por lo que el badge `"Últimos días"` de `JobCard` nunca se muestra en ofertas activas. Asimismo, falta una insignia visual clara de modalidad (`100% Remoto` / `Híbrido`) cuando `work_mode` o `location` lo indican, dato decisivo para el CTR.
- **Propuesta de implementación:**
  1. Usar `Math.floor(diffMs / 86400000)` en `diffDays` para `relativeTime` (`hace 1d` entre 24h y 47h) y ajustar `isExpiringSoon = diffDays >= 38 && diffDays < 45`.
  2. Mostrar badge compacto de modalidad (`Remoto` / `Híbrido`) basado en `job.work_mode` o `location` junto al salario o ubicación (respetando el máximo de badges para no saturar).
  3. Verificar con una oferta de 40 días de antigüedad y `work_mode = 'remote'`.
- **KPI / Resultado esperado:** Urgencia real en vacantes próximas a cerrar (38–45d) y escaneo visual inmediato de la modalidad de trabajo en el feed.

### [M01-036] Indicar en `JobCard` si una oferta ya fue vista o solicitada localmente para orientar al candidato
- **Prioridad:** `P2` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** [JobCard.tsx](file:///home/raul/proyecto_empleo/frontend/components/JobCard.tsx#L191-L306), [ApplyButton.tsx](file:///home/raul/proyecto_empleo/frontend/components/ApplyButton.tsx#L43-L56)
- **Situación actual (Evidencia verificada):** Al navegar por feeds extensos en Home o listados curados y volver atrás, todas las `JobCard` mantienen exactamente el mismo estado visual (por el uso del enlace estirado `after:inset-0` sin estado `:visited` diferenciado ni indicador de postulación previa). El candidato pierde la referencia de qué vacantes ya consultó o en cuáles pulsó `"Solicitar empleo"`.
- **Propuesta de implementación:**
  1. En `ApplyButton.tsx`, al disparar `handleDirectRedirect` o completar `handleSubscribeAndRedirect`, guardar el `jobId` en una lista acotada (máx. 100 IDs, sin PII) bajo `localStorage.getItem('applied_job_ids')` y despachar un CustomEvent ligero.
  2. Leer `recently_viewed_jobs` (ya existente en `RecentlyViewedTracker`) y `applied_job_ids` desde un store compartido en memoria/efecto (evitando lecturas redundantes por tarjeta y manteniendo compatibilidad SSR).
  3. Mostrar un indicador discreto `"Solicitada"` o `"Vista"` junto a la fecha relativa tras la hidratación.
  4. Verificar aplicando a una oferta y regresando a `/` para comprobar el badge de estado.
- **KPI / Resultado esperado:** Mejor experiencia de seguimiento del candidato sin necesidad de login obligatorio y mayor percepción de utilidad del portal.

### [M01-037] Igualar la estructura vertical de `JobCardSkeleton` a `JobCard` (`variant="feed"`) para eliminar CLS
- **Prioridad:** `P3` | **Impacto:** `Rendimiento` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `UX Polish`
- **Archivos exactos:** [JobCardSkeleton.tsx](file:///home/raul/proyecto_empleo/frontend/components/JobCardSkeleton.tsx#L8-L38), [JobCard.tsx](file:///home/raul/proyecto_empleo/frontend/components/JobCard.tsx#L268-L305)
- **Situación actual (Evidencia verificada):** `JobCardSkeleton.tsx` dibuja únicamente cabecera, 2 chips de metadatos y botones de acción (~140 px de alto), pero omite las 2 líneas del `description_snippet` (`JobCard.tsx#L269-L273`) y la fila inferior con tags tecnológicos + `"Ver oferta →"` (`#L276-L305`), que elevan `JobCard` a ~240 px. Al sustituirse los 4 skeletons de `LoadMoreJobs` por tarjetas reales, se produce un salto de diseño de ~400 px.
- **Propuesta de implementación:**
  1. Añadir en `JobCardSkeleton.tsx` dos barras de texto para el resumen y una fila inferior con 3 píldoras skeleton + marcador de enlace derecho separada por `border-t border-[var(--border-subtle)]/70`.
  2. Verificar midiendo CLS en Chrome DevTools Performance al disparar la carga de página 2 en `LoadMoreJobs`.
- **KPI / Resultado esperado:** Reducción de Layout Shift (CLS ~0) durante la carga progresiva del feed.

### [M01-038] Bloquear acceso y metadata en `/job/[id]` cuando `moderation_status` sea `pending_ai`, `flagged_ai` o `manual_rejected`
- **Prioridad:** `P0` | **Impacto:** `Seguridad/RGPD` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Hardening`
- **Archivos exactos:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/job/[id]/page.tsx#L214-L225), [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/job/[id]/page.tsx#L346-L359), [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/job/[id]/page.tsx#L511-L547)
- **Situación actual (Evidencia verificada):** En `/job/[id]/page.tsx`, tanto `generateMetadata` (`L215`) como `getJob` (`L350`) consultan `FROM jobs WHERE id = $1` **sin filtrar `moderation_status`**. Por tanto, una oferta marcada como fraude, spam o pendiente por los agentes (`flagged_ai`, `manual_rejected`, `pending_ai`) sigue devolviendo HTTP `200`, metadatos indexables y botón de aplicación si se accede por URL directa. Además, la línea 544 solo redirige de `/job/<id>` al slug canónico cuando `!isExpired`, dejando las ofertas expiradas con URLs duplicadas sin slug.
- **Propuesta de implementación:**
  1. Añadir `AND COALESCE(moderation_status, 'auto_scraper') NOT IN ('pending_ai', 'flagged_ai', 'manual_rejected')` en `getJob` (y reutilizarlo en `generateMetadata`, ver `M01-041`), devolviendo `notFound()` y `robots: { index: false, follow: false }` cuando no cumpla.
  2. Verificar intentando abrir `/job/<id>` de una oferta de prueba con `moderation_status = 'flagged_ai'` y confirmando respuesta `404`.
- **KPI / Resultado esperado:** Blindaje total de la ficha individual frente a ofertas rechazadas por moderación o pendientes de revisión IA.

### [M01-039] Evitar bloqueo de popups tras `await subscribeUser` en `ApplyButton` y eliminar doble fricción a usuarios ya suscritos
- **Prioridad:** `P0` | **Impacto:** `Conversión` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [ApplyButton.tsx](file:///home/raul/proyecto_empleo/frontend/components/ApplyButton.tsx#L30-L122), [ApplyButton.tsx](file:///home/raul/proyecto_empleo/frontend/components/ApplyButton.tsx#L229-L247)
- **Situación actual (Evidencia verificada):** En `ApplyButton.tsx#L97-L115`, `handleSubscribeAndRedirect` llama `await subscribeUser(formData)` y posteriormente ejecuta `window.open(targetHref, '_blank', 'noopener,noreferrer')`. Al ocurrir tras un `await` de red, iOS Safari y navegadores móviles estrictos invalidan el gesto de usuario y bloquean la nueva pestaña (`opened === null`), forzando `window.location.href = targetHref` en la pestaña actual y sacando al usuario del portal. Además, el modal de captura de email se abre **en cada clic de candidatura** incluso si el candidato ya se suscribió previamente o ya tiene sesión activa.
- **Propuesta de implementación:**
  1. Detectar si existe estado local no sensible de suscripción previa (ej. `localStorage.getItem('portal_subscribed') === '1'` o sesión de candidato activa) para que `ApplyButton` abra `/redirect/${jobId}` directamente en `<a target="_blank">` sin interrumpir con el modal repetitivo.
  2. Cuando sí se muestre el modal y `subscribeUser` devuelva `success`, si `window.open` devuelve `null`, renderizar un botón/enlace `<a href={targetHref} target="_blank" rel="noopener noreferrer">` destacado dentro del estado `success` en lugar de secuestrar la pestaña actual con `window.location.href`.
  3. Añadir un badge o texto claro de confianza en el botón `"Ir directo a la oferta en ${company}"`.
  4. Verificar en Safari móvil / DevTools comprobando que no se bloquea la apertura externa y que un usuario ya suscrito aplica en 1 clic.
- **KPI / Resultado esperado:** Aumento significativo de clics completados hacia `/redirect/[id]` en móvil y eliminación de frustración por modales repetidos.

### [M01-040] Evitar triple montaje de `ApplyButton` en `/job/[id]` y ampliar detección de tecnologías al suscribirse desde la ficha
- **Prioridad:** `P1` | **Impacto:** `Rendimiento` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Refactor`
- **Archivos exactos:** [ApplyButton.tsx](file:///home/raul/proyecto_empleo/frontend/components/ApplyButton.tsx#L76-L95), [ApplyButton.tsx](file:///home/raul/proyecto_empleo/frontend/components/ApplyButton.tsx#L223-L227), [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/job/[id]/page.tsx#L1052-L1052), [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/job/[id]/page.tsx#L1325-L1325), [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/job/[id]/page.tsx#L1429-L1429)
- **Situación actual (Evidencia verificada):** En `/job/[id]/page.tsx` se renderizan **3 instancias completas** de `<ApplyButton>` en la misma página (card móvil `#L1052`, sidebar desktop `#L1325`, barra sticky inferior `#L1429`), duplicando 3 veces el estado React y nodos del modal en el árbol. Adicionalmente, `ApplyButton.tsx#L79` solo detecta 6 tecnologías fijas (`react, node, python, java, aws, flutter`) sobre `title`, de modo que un candidato que se suscribe desde una oferta de `Kubernetes`, `Go`, `C#`, `TypeScript` o `Angular` queda registrado sin `tech_keywords`.
- **Propuesta de implementación:**
  1. Pasar `detectedTech?: string | null` como prop desde `/job/[id]/page.tsx` (que ya calcula `detectedTec` en la línea 549) hacia `ApplyButton`, eliminando la lista hardcodeada de 6 tecnologías.
  2. Centralizar un único modal (`AccessibleModal` + `TurnstileWidget`) en un wrapper cliente de la ficha (o abrirlo vía evento/contexto compartido) de modo que los 3 botones solo disparen la apertura de una sola instancia del modal.
  3. Verificar inspeccionando el DOM de `/job/[id]` (solo 1 `AccessibleModal`) y comprobando `tech_keywords` al suscribirse en una oferta de `Go` o `Kubernetes`.
- **KPI / Resultado esperado:** Alertas por email segmentadas con las 40+ tecnologías reales del catálogo y menor peso de hidratación/DOM en la ficha de oferta.

### [M01-041] Deduplicar `getJob` entre `generateMetadata` y `JobPage`, y paralelizar `getIndexableSectorSlugsSet` + `getRelatedBlogPost`
- **Prioridad:** `P1` | **Impacto:** `Rendimiento` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/job/[id]/page.tsx#L212-L225), [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/job/[id]/page.tsx#L346-L359), [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/job/[id]/page.tsx#L598-L647)
- **Situación actual (Evidencia verificada):** Aunque `JobPage` utiliza `getJob = cache(...)` (`L346`), `generateMetadata` (`L214`) abre su propia conexión y ejecuta un `SELECT ... FROM jobs WHERE id = $1` separado, duplicando el round-trip a MySQL en cada vista de ficha no cacheada. Además, `getIndexableSectorSlugsSet` (`L637`) y `getRelatedBlogPost` (`L646`) se ejecutan secuencialmente *después* de terminar el `Promise.all` principal (`L599-L604`), sumando latencia en cascada.
- **Propuesta de implementación:**
  1. Reutilizar `getJob(numericId)` dentro de `generateMetadata` (aprovechando `React.cache` por request).
  2. Lanzar `getIndexableSectorSlugsSet` y `getRelatedBlogPost` en el mismo `Promise.all` que `getSimilarJobs`, `getJobReactions`, `fetchCompanyRating` y `fetchCompanyRecord` (todos dependen solo de `job`, que ya se obtuvo en la línea 511).
  3. Verificar midiendo el número de queries y el tiempo de render SSR de `/job/[id]` en logs de desarrollo.
- **KPI / Resultado esperado:** Eliminación de 1 query redundante a MySQL por carga de ficha y reducción de latencia SSR en cascada.

### [M01-042] Añadir bloque visual de Stack Técnico, formato de listas seguro y soporte `.net`/`c++` en `detectTechnology` y `autoLinkDescription`
- **Prioridad:** `P2` | **Impacto:** `UX` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Optimización`
- **Archivos exactos:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/job/[id]/page.tsx#L91-L161), [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/job/[id]/page.tsx#L1062-L1076)
- **Situación actual (Evidencia verificada):** En `app/job/[id]/page.tsx`: (1) `detectTechnology` (`L146-L161`) no detecta `.net` (`csharp`), `c++` ni `terraform`, y recorre `TECNOLOGIAS` en orden fijo (`react` antes que `nextjs` o `typescript`) buscando en `title + desc` sin priorizar el título; (2) `autoLinkDescription` (`L91-L144`) solo enlaza 1 ocurrencia de 21 keywords sobre un `<p className="whitespace-pre-line">` plano, sin dar estructura visual de lista (`<ul>`/`<li>`) ni mostrar un bloque resumen de **"Stack tecnológico"** con chips clicables en la ficha; además no usa `title_es` en `detectTechnology` (`L549`).
- **Propuesta de implementación:**
  1. Extraer las tecnologías detectadas (hasta 6 chips) usando `techExtract.ts` sobre `title`, `title_es`, `skills_json` y `displayDesc`, y renderizar un bloque **"Stack y competencias"** en la cabecera o inicio de `<article>`.
  2. Priorizar coincidencias en `title`/`title_es` sobre el cuerpo en `detectTechnology`, añadiendo `.net`/`c++`/`terraform`.
  3. En el formateador seguro de la descripción (`SafeHtml`), transformar líneas que comiencen por `- ` o `• ` en listas HTML limpias escapadas para mejorar la legibilidad de requisitos y beneficios.
  4. Verificar con fichas de `.NET`, `Next.js` y descripciones con viñetas comprobando que no existe HTML sin escapar.
- **KPI / Resultado esperado:** Mayor legibilidad de las fichas largas, mejor enlazado interno por stack y clasificación más fiel de tecnologías compuestas.

### [M01-043] Resolver contradicción entre banner de oferta cerrada y texto visible de `FAQ` en `/job/[id]`
- **Prioridad:** `P1` | **Impacto:** `UX` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/job/[id]/page.tsx#L767-L820), [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/job/[id]/page.tsx#L859-L861), [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/job/[id]/page.tsx#L1241-L1259)
- **Situación actual (Evidencia verificada):** Cuando `isExpired === true`, `page.tsx#L859` omite correctamente el script JSON-LD `faqJsonLd`, y la línea 877 muestra el aviso `"Esta oferta... ya se ha cerrado"`. Sin embargo, la sección HTML inferior (`L1242-L1259`) **se sigue renderizando incondicionalmente** con el texto de `faqJsonLd.mainEntity`, afirmando al usuario: `"Sí, la oferta para X en Y está disponible y activa en nuestro portal"` y `"Haz clic en el botón 'Solicitar Empleo'..."`.
- **Propuesta de implementación:**
  1. Condicionar la sección FAQ (`L1242-L1259`) con `{!isExpired && (...)}`, o bien adaptar sus respuestas cuando `isExpired` sea `true` indicando que la vacante ha finalizado y enlazando a las ofertas activas similares.
  2. Verificar abriendo una oferta con `is_active = FALSE` o >45 días y comprobando que ningún bloque contradice el estado cerrado.
- **KPI / Resultado esperado:** Eliminación de información contradictoria en fichas expiradas y mayor confianza del candidato.

### [M01-044] Corregir `getSimilarJobs` en `/job/[id]` (quitar `ILIKE` y palabra genérica `"Senior"`, filtrar `moderation_status` y antigüedad)
- **Prioridad:** `P1` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/job/[id]/page.tsx#L361-L411)
- **Situación actual (Evidencia verificada):** En `getSimilarJobs` (`L361-L411`): (1) cuando `category` es `null` o genérica, toma `title.split(' ')[0]` (`L386`), que suele ser `"Senior"`, `"Desarrollador"` o `"Ingeniero"`, devolviendo vacantes de disciplinas totalmente distintas (`"Senior HR"` junto a `"Senior React"`); (2) utiliza sintaxis PostgreSQL `ILIKE` (`L372, L388`) dependiente del traductor de `lib/db.ts`; (3) no filtra `moderation_status` ni excluye ofertas de más de 45 días (`created_at >= DATE_SUB(NOW(), INTERVAL 45 DAY)`), pudiendo recomendar vacantes ya caducadas por fecha.
- **Propuesta de implementación:**
  1. Filtrar stop-words del título (`senior`, `junior`, `lead`, `staff`, `developer`, `engineer`, `desarrollador`, `ingeniero`, `programador`) si hay que hacer fallback por palabra clave, y priorizar coincidencia por `tech` + `work_mode` + `category`.
  2. Usar `LOWER(...) LIKE LOWER(...)` estándar MySQL junto con `ACTIVE_MODERATED_JOB_SQL` y `created_at >= DATE_SUB(NOW(), INTERVAL 45 DAY)`.
  3. Verificar en ofertas sin `category` comprobando que las 6 recomendaciones pertenecen al mismo stack técnico y están activas (<45d).
- **KPI / Resultado esperado:** Mayor CTR en la sección `"Vacantes similares abiertas"` y en el bloque de recuperación de ofertas expiradas.

### [M01-045] Corregir desbordes tipográficos, iconos emoji sin fuente y estado cerrado/moderación en `opengraph-image.tsx`
- **Prioridad:** `P1` | **Impacto:** `SEO` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [opengraph-image.tsx](file:///home/raul/proyecto_empleo/frontend/app/job/[id]/opengraph-image.tsx#L35-L67), [opengraph-image.tsx](file:///home/raul/proyecto_empleo/frontend/app/job/[id]/opengraph-image.tsx#L126-L198)
- **Situación actual (Evidencia verificada):** En `app/job/[id]/opengraph-image.tsx`: (1) `getJobById` (`L35-L46`) no filtra `moderation_status`, exponiendo imágenes OG de vacantes `flagged_ai`/`manual_rejected`; (2) el `<h1>` usa `fontSize: '60px'` fijo con `maxLen: 110` (`L63, L128`), por lo que títulos de 70–110 caracteres ocupan 4–6 líneas y desbordan verticalmente los `630px` del lienzo expulsando la barra inferior de ubicación/salario; (3) usa emojis `📍` y `💰` literales (`L162, L179`) sin fuente emoji cargada en `ImageResponse`, que en servidores Linux headless suelen renderizarse como cajas vacías (`□`).
- **Propuesta de implementación:**
  1. Añadir filtro `moderation_status` en `getJobById` y devolver la imagen de fallback genérica si la oferta está rechazada/inactiva.
  2. Escalar dinámicamente `fontSize` según `title.length` (`56px` si <= 45 chars, `44px` si <= 75 chars, `36px` si > 75 chars) y acotar a `maxLen: 85`.
  3. Sustituir `📍` y `💰` por iconos `<svg>` inline simples compatibles con Satori.
  4. Verificar descargando `/job/<slug-largo>/opengraph-image` en producción/local y validando la imagen PNG generada.
- **KPI / Resultado esperado:** Miniaturas sociales limpias en LinkedIn, X, Telegram y WhatsApp, mejorando el CTR social entrante.

### [M01-046] Reducir fricción en `/redirect/[id]`, añadir fallback `<noscript>`/`<a>` y botón de reporte de enlace roto
- **Prioridad:** `P2` | **Impacto:** `Conversión` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/redirect/[id]/page.tsx#L94-L125), [RedirectClient.tsx](file:///home/raul/proyecto_empleo/frontend/app/redirect/[id]/RedirectClient.tsx#L16-L138)
- **Situación actual (Evidencia verificada):** Cuando el candidato pulsa `"Continuar"` o se suscribe en `ApplyButton`, ya pasó por un modal; al llegar a `/redirect/[id]`, `RedirectClient.tsx#L17` le impone otra espera de 2 segundos antes de redirigir mediante `window.location.replace(...)` (`L46`), lo que añade latencia innecesaria en móvil (y si JS tarda o falla, no existe `<noscript><meta httpEquiv="refresh" ...></noscript>`). Asimismo, si la URL externa está caída (404 en el ATS destino), el usuario no tiene un botón rápido para reportar el enlace roto y alimentar `jobs.link_fail_count`.
- **Propuesta de implementación:**
  1. Aceptar un parámetro ligero `?fast=1` cuando venga desde el modal de `ApplyButton` para reducir la cuenta atrás a `1s` (manteniendo `2s` de transparencia anti-phishing en accesos directos), y añadir `<noscript>` con enlace HTML directo en `RedirectClient`.
  2. Añadir un enlace/botón discreto en la tarjeta de `/redirect/[id]` y en `/job/[id]` (`"¿Enlace roto o puesto cerrado?"`) que registre un reporte sin PII para priorizar verificación en el agente `freshness`.
  3. Verificar probando `/redirect/<id>?fast=1` y comprobando redirección segura con `getSafeRedirectUrl` y `isSafePublicUrlWithDns`.
- **KPI / Resultado esperado:** Menor abandono entre el clic en `"Solicitar"` y la carga efectiva del ATS de la empresa anunciante, además de detección temprana de enlaces muertos.

### [M01-047] Sustituir el enlace `mailto:` de retirada DSA en `/job/[id]` por flujo web accesible y mejorar acciones en `/job/[id]/error.tsx`
- **Prioridad:** `P2` | **Impacto:** `Seguridad/RGPD` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `UX Polish`
- **Archivos exactos:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/job/[id]/page.tsx#L1228-L1236), [error.tsx](file:///home/raul/proyecto_empleo/frontend/app/job/[id]/error.tsx#L20-L78)
- **Situación actual (Evidencia verificada):** En `/job/[id]/page.tsx#L1230`, el canal de retirada/actualización DSA (Reglamento UE 2022/2065) depende exclusivamente de un `href="mailto:contacto@portalempleoit.com?..."` con una plantilla extensa en URL. En navegadores sin cliente de correo local configurado (muy común en escritorio con webmail o móviles corporativos), el clic no abre nada, frustrando solicitudes legítimas de empleadores. Por su parte, `app/job/[id]/error.tsx` carece de enlace de retorno a `/` (solo ofrece `/trabajos/informatica-tecnologia`) y no muestra un botón `"Volver atrás"`.
- **Propuesta de implementación:**
  1. Enlazar el CTA de retirada DSA a una ruta web o formulario de contacto pre-rellenado (`/contacto?motivo=retirada-dsa&job_id=${job.id}`), conservando el email visible como alternativa copiable.
  2. Añadir botón `"Volver al buscador"` (`/`) en `app/job/[id]/error.tsx` junto a las categorías sugeridas.
  3. Verificar que ambos flujos funcionan sin depender de cliente de correo nativo.
- **KPI / Resultado esperado:** Cumplimiento práctico efectivo del Art. 16 DSA para cualquier usuario independientemente de su configuración de correo.

### [M01-048] Añadir filtros rápidos, soporte `lang=en` en metadata, paginación y `ItemList` JSON-LD en `/ofertas-hoy` y `/mejores-ofertas-semana`
- **Prioridad:** `P2` | **Impacto:** `SEO` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Optimización`
- **Archivos exactos:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/ofertas-hoy/page.tsx#L17-L137), [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/mejores-ofertas-semana/page.tsx#L17-L137)
- **Situación actual (Evidencia verificada):** Ni `ofertas-hoy/page.tsx` ni `mejores-ofertas-semana/page.tsx` reciben `searchParams` en `generateMetadata()`, por lo que `/ofertas-hoy?lang=en` sirve `<title>`, `<meta description>` y `canonical` en español. Además: (a) `ofertas-hoy` renderiza hasta 100 tarjetas `JobCard` de una vez (`LIMIT 100`, `#L26`) sin paginación ni chips de filtro por modalidad/stack, inflando el DOM inicial; (b) ninguna de las dos páginas muestra el conteo total (`N vacantes`) ni emite JSON-LD `CollectionPage`/`ItemList`.
- **Propuesta de implementación:**
  1. Pasar `searchParams` a `generateMetadata()` para traducir título/descripción y ajustar `alternates` (`es-ES`/`en`).
  2. Soportar filtro rápido por query param (`?modality=remoto` o `?tech=react` con chips ligeros) y limitar el render inicial a 24 vacantes con paginación/carga progresiva.
  3. Añadir schema `CollectionPage` + `ItemList` (con los primeros 10 elementos) sanitizado con `safeJsonLdString`.
  4. Verificar en `/ofertas-hoy?lang=en` y validar el JSON-LD resultante.
- **KPI / Resultado esperado:** Reducción de nodos DOM en `/ofertas-hoy` (~70 % menos nodos iniciales), mejor LCP móvil y mayor captación de tráfico orgánico bilingüe.

### [M01-049] Corregir regresión salarial de divisas (`salary_currency`) y añadir fallback a 14 días en `/mejores-ofertas-semana` y `/ofertas-hoy`
- **Prioridad:** `P1` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/mejores-ofertas-semana/page.tsx#L17-L37), [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/ofertas-hoy/page.tsx#L21-L27), [salary.ts](file:///home/raul/proyecto_empleo/frontend/lib/salary.ts#L47-L53)
- **Situación actual (Evidencia verificada):** Los `SELECT` de `mejores-ofertas-semana/page.tsx#L22` y `ofertas-hoy/page.tsx#L22` omiten `salary_currency`, `description_snippet_es` y `work_mode`. Como `JobCard` llama a `formatSalaryEur(job)` y este consulta `job.salary_currency`, cualquier oferta con `salary_min = 70000`, `salary = "70000"` y `salary_currency = 'USD'` se muestra erróneamente como **70.000 €** en estas dos rutas (regresión parcial de `CAT-003`), y ordena por `salary_min DESC` sin conversión EUR. Asimismo, si durante un fin de semana o festivo hay menos de 5 ofertas en 7 días con `salary_min >= 45000`, `/mejores-ofertas-semana` queda casi vacía.
- **Propuesta de implementación:**
  1. Añadir `salary_currency, description_snippet_es, work_mode` al `SELECT` de ambas páginas.
  2. Ordenar `mejores-ofertas-semana` usando salario estimado en EUR (o `salary_min_eur`) y, si los últimos 7 días devuelven `< 6` ofertas, ampliar automáticamente a `INTERVAL 14 DAY` indicando la ventana en el subtítulo.
  3. Verificar con una oferta en `USD` comprobando que `JobCard` muestra la conversión `≈ ... €` en ambas páginas.
- **KPI / Resultado esperado:** Eliminación de salarios USD/GBP mostrados erróneamente como EUR y garantía de inventario útil en `/mejores-ofertas-semana`.

### [M01-050] Corregir regresión salarial, JSON-LD estático, soft-404 y selección determinista en `/empleo-del-dia`
- **Prioridad:** `P1` | **Impacto:** `SEO` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/empleo-del-dia/page.tsx#L59-L135), [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/empleo-del-dia/page.tsx#L172-L176), [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/empleo-del-dia/page.tsx#L281-L285), [jobs.ts](file:///home/raul/proyecto_empleo/frontend/lib/jobs.ts#L141-L173)
- **Situación actual (Evidencia verificada):** `empleo-del-dia/page.tsx` presenta cuatro fallos concretos: (1) renderiza `{job.salary}` crudo en las líneas `174` y `283` en lugar de usar `formatSalaryEur(job)` (regresión de `CAT-003`); (2) pasa `employmentTypes: ['FULL_TIME']` y `countryCode: 'ES'` hardcodeados en `buildJobPostingJsonLd` (`L102, L105`) sin inferir si es `CONTRACTOR`, `PART_TIME` o remoto internacional; (3) cuando `!job` (`L117-L129`), devuelve HTTP 200 con `"Cargando la oferta del día…"` (soft-404 indexable); (4) `getRecentJobs` (`L63-L68`) no filtra `moderation_status` ni selecciona `salary_min`/`salary_max`/`salary_currency`; y `getJobOfTheDay()` (`lib/jobs.ts#L152`) devuelve siempre la oferta más reciente `>= 35000` (cambiando cada 4h con cada ciclo de `scout` en lugar de ser una selección del día estable).
- **Propuesta de implementación:**
  1. Reemplazar `{job.salary}` en ficha principal y `recentJobs` por `formatSalaryEur(job)` añadiendo `salary_min, salary_max, salary_currency` y `ACTIVE_MODERATED_JOB_SQL` en `getRecentJobs`.
  2. Inferir `employmentTypes` y `countryCode` con la misma lógica que `/job/[id]/page.tsx` (extraída a un helper compartido en `lib/schemas/jobPosting.ts`).
  3. En `generateMetadata()` de `empleo-del-dia`, devolver `robots: { index: false, follow: true }` si `!job`.
  4. En `getJobOfTheDay()`, priorizar ofertas `is_featured = TRUE` o top 5 en EUR `>= 40000` de las últimas 72h seleccionando determinísticamente por `DAYOFYEAR(CURDATE()) % count` (cacheado 1h) para dar estabilidad diaria a la URL `/empleo-del-dia`.
  5. Verificar inspeccionando el JSON-LD y los badges salariales de `/empleo-del-dia`.
- **KPI / Resultado esperado:** Estabilidad editorial diaria de `/empleo-del-dia`, cero regresiones de divisas en UI y datos estructurados Google Jobs conformes.
