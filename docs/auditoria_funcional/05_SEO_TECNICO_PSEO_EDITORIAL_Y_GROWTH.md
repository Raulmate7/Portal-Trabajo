# Módulo 05 — SEO Técnico, pSEO, Sitemaps, Feeds y Motor Editorial

> **Volver al índice:** [00_INDICE_MAESTRO_AUDITORIA.md](file:///home/raul/proyecto_empleo/docs/auditoria_funcional/00_INDICE_MAESTRO_AUDITORIA.md)  
> **Modo:** Solo lectura (`AUDIT ONLY`) sobre `HEAD` (`c1c80d7`) y verificación en vivo sobre `https://portalempleoit.com`.  
> **Alcance del módulo:** Sitemaps XML (`sitemap.ts` vs `sitemap.xml/route.ts`, subsitemaps), `robots.ts`, `JobPosting` y `BreadcrumbList` JSON-LD, títulos/canonicals, rutas pSEO (`/trabajos/*`, `/trabajo-*`, `/ca/*`), `/blog`, `/noticias`, `feed.xml`, `llms.txt` y feeds Jooble/Talent.

## Resumen Cuantitativo

| Total Hallazgos | P0 - Crítico | P1 - Alto | P2 - Medio | P3 - Mejora/Bajo |
| :---: | :---: | :---: | :---: | :---: |
| **32** | **4** | **19** | **7** | **2** |

---

## Hallazgos Verificados

### `SEO-001` — [Severidad: P0] Colisión y divergencia entre sitemap.ts y sitemap.xml/route.ts
- **Categoría:** SEO
- **Esfuerzo:** S
- **Ubicación:** [sitemap.ts](file:///home/raul/proyecto_empleo/frontend/app/sitemap.ts#L301-L315)
- **Diagnóstico verificado:** Existen ambos `frontend/app/sitemap.ts` (con `generateSitemaps()` que expone `/sitemap/0..3.xml` sin gateo de `seo_category_metrics`, incluyendo combinaciones finas y listas hardcoded de `/comparar/*` y `/certificaciones/*`) y `frontend/app/sitemap.xml/route.ts` (que sirve el índice `/sitemap.xml` apuntando a `/sitemaps/*.xml` e ignorando `sitemap.ts`). Esto provoca colisión de convención App Router y dos árboles de sitemaps divergentes en producción.
- **Solución recomendada:** Eliminar `frontend/app/sitemap.ts` y consolidar toda la generación XML en `frontend/app/sitemap.xml/route.ts` y los route handlers bajo `frontend/app/sitemaps/`, moviendo cualquier ruta editorial faltante (como certificaciones y comparativas activas) a `frontend/app/sitemaps/editorial.xml/route.ts`.

### `SEO-002` — [Severidad: P0] Etiquetas <title> con marca duplicada por conflicto con title.template global
- **Categoría:** SEO
- **Esfuerzo:** S
- **Ubicación:** [layout.tsx](file:///home/raul/proyecto_empleo/frontend/app/layout.tsx#L38-L42)
- **Diagnóstico verificado:** `frontend/app/layout.tsx` define `title: { default: "Portal Trabajo IT | Ofertas de Empleo Tech en España", template: "%s | Portal Trabajo IT" }`, pero más de 25 páginas hijas incluyen `| Portal Trabajo IT`, `| Portal Trabajo`, `| Portal Empleo` o `| IT Job Portal` dentro de su `metadata.title` (p. ej. `/salarios`, `/blog`, `/empresas`, `/comparar-ofertas`, `/job/[id]`, `/trabajos/[sector]`, `/?q=...`), generando `<title>` con marca duplicada como `| Portal Trabajo IT | Portal Trabajo IT`.
- **Solución recomendada:** Eliminar los sufijos de marca (`| Portal Trabajo`, `| Portal Trabajo IT`, `| Portal Empleo`) de los `title` en todas las rutas hijas para que el `template` del `RootLayout` añada `| Portal Trabajo IT` una única vez, y usar `{ absolute: "..." }` en las páginas en inglés (`| IT Job Portal`) o encabezados personalizados.

### `SEO-003` — [Severidad: P0] Emisión duplicada de JSON-LD BreadcrumbList en 20 rutas públicas
- **Categoría:** SEO
- **Esfuerzo:** S
- **Ubicación:** [Breadcrumbs.tsx](file:///home/raul/proyecto_empleo/frontend/components/Breadcrumbs.tsx#L13-L30)
- **Diagnóstico verificado:** `frontend/components/Breadcrumbs.tsx` ya inyecta su propio `<script type="application/ld+json">` con `@type: 'BreadcrumbList'`, pero 20 rutas públicas (`job/[id]`, `trabajos/[sector]`, `CityLandingPage`, `salarios`, `empresas`, `glosario/[term]`, `entrevistas/[tech]`, etc.) emiten además un segundo `BreadcrumbList` manual en la misma página. En `empresas/[slug]/page.tsx` (línea 426), el bloque manual incluso emite `"item": "https://portalempleoit.comundefined"` en el último ítem.
- **Solución recomendada:** Mantener la emisión del JSON-LD `BreadcrumbList` únicamente dentro de `frontend/components/Breadcrumbs.tsx` (omitiendo `item` cuando `href` sea `undefined` o inválido) y eliminar los bloques manuales `breadcrumbJsonLd` duplicados en las 20 páginas consumidoras.

### `SEO-004` — [Severidad: P0] Enlaces internos rotos (404) por slugs sin normalización NFD en mapa-del-sitio, empresas y tendencias
- **Categoría:** SEO
- **Esfuerzo:** S
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/mapa-del-sitio/page.tsx#L71-L75)
- **Diagnóstico verificado:** `frontend/app/mapa-del-sitio/page.tsx` construye slugs de empresa con `row.company.toLowerCase().replace(/[^a-z0-9]+/g, '-')` en lugar de `slugify()` de `frontend/lib/slug.ts`, generando URLs rotas con guiones por acentos (ej. `/empresas/cajamar-tecnolog-a` en lugar de `/empresas/cajamar-tecnologia`). El mismo patrón roto existe en `frontend/app/ranking-empresas-it/page.tsx:67`, `frontend/app/empresas/[slug]/page.tsx:383` (`Málaga` → `/trabajos/...-en-m-laga`), `frontend/app/empresas/[slug]/opengraph-image.tsx:22` y `frontend/app/tendencias/page.tsx:527` (`Node.js` → `/salarios/node-js`, `C# / .NET` → `/salarios/c-net`).
- **Solución recomendada:** Reemplazar todas las expresiones regulares ad-hoc por `slugify()` de `frontend/lib/slug.ts` (que normaliza Unicode NFD y elimina diacríticos y guiones extremos) y mapear cada tecnología de `tendencias/page.tsx` a su clave exacta en `TECH_DETAILS`.

### `SEO-005` — [Severidad: P1] JobPosting JSON-LD con industry hardcoded y description truncada
- **Categoría:** SEO
- **Esfuerzo:** S
- **Ubicación:** [jobPosting.ts](file:///home/raul/proyecto_empleo/frontend/lib/schemas/jobPosting.ts#L134-L198)
- **Diagnóstico verificado:** `buildJobPostingJsonLd` fija `industry: 'Information Technology'` de forma indiscriminada para todas las ofertas (incluidas vacantes no-IT o de categoría `'Otros'`), alimenta `description` exclusivamente con `description_snippet` / `description_snippet_es` (extractos cortos truncados de ~200 caracteres) y su propiedad `speakable` apunta al selector CSS `.job-description` que no existe en el DOM renderizado, degradando la calidad semántica para Google for Jobs.
- **Solución recomendada:** Derivar `industry` según `job.category` y la detección técnica (omitiéndolo o usando un valor neutro cuando la categoría sea `'Otros'` sin stack IT), enriquecer `formatJobDescriptionHtml` combinando el extracto completo disponible con ficha estructurada de requisitos, modalidad y salario, y añadir la clase `.job-description` real o ajustar el selector de `speakable`.

### `SEO-006` — [Severidad: P1] JobPosting marca ofertas híbridas como TELECOMMUTE y asigna postalCode 28001 por defecto
- **Categoría:** SEO
- **Esfuerzo:** S
- **Ubicación:** [jobPosting.ts](file:///home/raul/proyecto_empleo/frontend/lib/schemas/jobPosting.ts#L225-L270)
- **Diagnóstico verificado:** `buildJobPostingJsonLd` emite `jobLocationType: 'TELECOMMUTE'` también cuando `isHybrid` es `true` (Google Jobs restringe `TELECOMMUTE` a puestos 100% remotos), asigna el código postal de Madrid (`28001`) por defecto a cualquier localidad española no listada en `PROVINCIAL_GEO_MAP`, y limita `applicantLocationRequirements` de ofertas globales (`isWorldwide`) únicamente a `ES`, `US`, `GB` y `DE`.
- **Solución recomendada:** Emitir `jobLocationType: 'TELECOMMUTE'` y `applicantLocationRequirements` únicamente cuando `workMode === 'remote'`, omitir `postalCode` si `geoMatch` es nulo, y definir cobertura coherente para ofertas `worldwide` (o países de la UE/remoto global).

### `SEO-007` — [Severidad: P1] JobPosting incompleto en /empleo-del-dia y FAQPage contradictorio en ofertas expiradas
- **Categoría:** SEO
- **Esfuerzo:** S
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/empleo-del-dia/page.tsx#L79-L96)
- **Diagnóstico verificado:** `frontend/app/empleo-del-dia/page.tsx` emite un JSON-LD `JobPosting` manual sin `validThrough`, `employmentType`, `identifier`, `baseSalary` ni `jobLocationType`, y con `url` apuntando a `/empleo-del-dia` en lugar de la oferta real. Adicionalmente, `frontend/app/job/[id]/page.tsx` (líneas 758-773, 854) emite `FAQPage` declarando que la vacante *"está disponible y activa"* incluso cuando `isExpired` es `true`.
- **Solución recomendada:** Reutilizar `buildJobPostingJsonLd` en `/empleo-del-dia` pasando la URL canónica `/job/${getJobSlug(job)}`, y condicionar la emisión de `faqJsonLd` en `frontend/app/job/[id]/page.tsx` a `!isExpired`.

### `SEO-008` — [Severidad: P1] Contradicción sitemap vs X-Robots-Tag noindex en /afiliados-empresa
- **Categoría:** SEO
- **Esfuerzo:** XS
- **Ubicación:** [middleware.ts](file:///home/raul/proyecto_empleo/frontend/middleware.ts#L344-L357)
- **Diagnóstico verificado:** Contradicción directa de directivas de indexación en `/afiliados-empresa`: `frontend/app/sitemaps/editorial.xml/route.ts` (línea 45) y `sitemap.ts` (línea 93) la incluyen como URL indexable y `afiliados-empresa/layout.tsx` define su canonical, mientras `frontend/middleware.ts` (líneas 354-356) sirve `X-Robots-Tag: noindex, nofollow`.
- **Solución recomendada:** Si `/afiliados-empresa` es una landing comercial pública, retirarla del bloque `X-Robots-Tag: noindex, nofollow` en `frontend/middleware.ts`; si es privada, eliminarla de `sitemaps/editorial.xml/route.ts`.

### `SEO-009` — [Severidad: P1] categories-pseo.xml envía URLs /empresas-remotas/[tech] que sirven noindex
- **Categoría:** SEO
- **Esfuerzo:** XS
- **Ubicación:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/sitemaps/categories-pseo.xml/route.ts#L53-L64)
- **Diagnóstico verificado:** `frontend/app/sitemaps/categories-pseo.xml/route.ts` añade `/empresas-remotas/${r.slug}` siempre que `remote_pct > 0` y `active_count >= 10` (incluso con 1 sola oferta remota). Sin embargo, `frontend/lib/pseoMatrix.ts:161` y `frontend/app/empresas-remotas/[tech]/page.tsx:35` emiten `robots: { index: false, follow: true }` cuando las vacantes remotas de esa tecnología son `< 5`, enviando URLs `noindex` en el sitemap.
- **Solución recomendada:** Filtrar las URLs `/empresas-remotas/${slug}` en `sitemaps/categories-pseo.xml/route.ts` exigiendo `ROUND(active_count * remote_pct / 100) >= 5` o consultando `route_type = 'remote_tech' AND active_count >= 5` en `seo_category_metrics`.

### `SEO-010` — [Severidad: P1] /api-docs indexada en sitemap documenta endpoints /api/v1/* inexistentes
- **Categoría:** SEO
- **Esfuerzo:** S
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/api-docs/page.tsx#L23-L56)
- **Diagnóstico verificado:** `frontend/app/sitemaps/editorial.xml/route.ts` (línea 49) indexa `/api-docs`, pero `frontend/app/api-docs/page.tsx` documenta endpoints ficticios (`/api/v1/jobs`, `/api/v1/salaries`) que no existen en `frontend/app/api/` (donde las rutas reales son `/api/jobs` y `/api/salarios`).
- **Solución recomendada:** Actualizar `frontend/app/api-docs/page.tsx` para documentar las rutas reales disponibles (`/api/jobs`, `/api/salarios`, `/api/widget/vacantes-count`) o marcarla `noindex` y retirarla de `sitemaps/editorial.xml` hasta exponer `/api/v1/*`.

### `SEO-011` — [Severidad: P1] Metadatos <lastmod> erróneos en sitemap.xml, shard vacío y límite duro en jobs-today.xml
- **Categoría:** SEO
- **Esfuerzo:** S
- **Ubicación:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/sitemap.xml/route.ts#L31-L71)
- **Diagnóstico verificado:** `frontend/app/sitemap.xml/route.ts` asigna `latestJobDate` (última oferta) como `<lastmod>` de `cities.xml`, `categories-pseo.xml`, `salaries.xml`, `companies.xml`, `sitemap-images.xml` y `sitemap-news.xml`, omite `<lastmod>` en `editorial.xml` (línea 61), y con `Math.max(1, ...)` anuncia `jobs-active/1.xml` aunque no existan ofertas >48h. Además, `sitemaps/jobs-today.xml/route.ts:16` trunca silenciosamente con `LIMIT 5000`.
- **Solución recomendada:** Consultar `MAX(updated_at)` de `seo_category_metrics` y `MAX(date)` de `blog_posts` para los `<lastmod>` específicos, omitir `jobs-active/*` si `totalOlderActive === 0`, y añadir shard paginado en `jobs-today.xml` si el volumen supera 5.000 vacantes.

### `SEO-012` — [Severidad: P1] Páginas use client y /perfil sin metadata heredan title y canonical de la Home
- **Categoría:** SEO
- **Esfuerzo:** S
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/perfil/page.tsx#L1-L5)
- **Diagnóstico verificado:** Nueve páginas `'use client'` (`login`, `registro`, `recuperar-password`, `darse-de-baja`, `ofertas-guardadas`, `mi-perfil`, `empresa-dashboard`, `referidos`, `offline`) carecen de `layout.tsx` con `metadata`, y `frontend/app/perfil/page.tsx` tampoco exporta `metadata`. Al heredar `title.default` y `alternates.canonical: BASE_URL` de `frontend/app/layout.tsx`, todas muestran el título y canonical de la Home `/`; además `/referidos` y `/offline` no tienen `noindex` en `middleware.ts` ni en `robots.ts`.
- **Solución recomendada:** Crear `layout.tsx` con `metadata` específica (`title`, `canonical`, `robots: { index: false, follow: false }` en rutas privadas/autenticación/offline, e `index: true` con canonical propio en `/referidos`) y añadir `metadata` con `noindex` en `perfil/page.tsx`.

### `SEO-013` — [Severidad: P1] Soft-404 indexable con canonical propio para slugs inexistentes en /test-nivel/[tech]
- **Categoría:** SEO
- **Esfuerzo:** S
- **Ubicación:** [layout.tsx](file:///home/raul/proyecto_empleo/frontend/app/test-nivel/[tech]/layout.tsx#L9-L27)
- **Diagnóstico verificado:** `frontend/app/test-nivel/[tech]/layout.tsx` genera `title`, `canonical: ${BASE_URL}/test-nivel/${tech}` e `index: true` para cualquier parámetro `tech` aunque no exista en `QUIZZES`, y `frontend/app/test-nivel/[tech]/page.tsx:17-26` renderiza `"Test no encontrado"` con HTTP 200 (soft 404). Además, el layout promete `"10 preguntas reales"` cuando `test-nivel/page.tsx:38` indica `"5 preguntas clave"`.
- **Solución recomendada:** Validar `QUIZZES[tech]` en `test-nivel/[tech]/layout.tsx` llamando a `notFound()` o marcando `robots: { index: false, follow: false }` si no existe, exportar `generateStaticParams` desde un wrapper Server Component y corregir el texto del número de preguntas.

### `SEO-014` — [Severidad: P1] Rutas /en/glosario/[term] y /en/entrevistas/[tech] sirven español bajo hreflang=en
- **Categoría:** SEO
- **Esfuerzo:** M
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/en/glosario/[term]/page.tsx#L13-L31)
- **Diagnóstico verificado:** `frontend/app/en/glosario/[term]/page.tsx` y `frontend/app/en/entrevistas/[tech]/page.tsx` reexportan los componentes y metadatos españoles (`GlossaryDetailPage`, `InterviewTechPage`) sin traducir título, descripción ni contenido, emitiendo `canonical: /en/...` y `hreflang="en"` (también en `sitemaps/editorial.xml:78-93`) sobre páginas 100% en español.
- **Solución recomendada:** Implementar versión bilingüe real en `glosario/[term]` y `entrevistas/[tech]` (o eliminar las rutas `/en/glosario/*`, `/en/entrevistas/*` y sus anotaciones `hreflang="en"` en páginas y en `sitemaps/editorial.xml` hasta disponer de traducción).

### `SEO-015` — [Severidad: P1] hreflang=en sin traducción en blog/[slug] e imagen JSON-LD errónea en noticias/[slug]
- **Categoría:** SEO
- **Esfuerzo:** XS
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/blog/[slug]/page.tsx#L37-L44)
- **Diagnóstico verificado:** `frontend/app/blog/[slug]/page.tsx` anuncia `languages: { 'en': '${BASE_URL}/blog/${slug}?lang=en' }` pese a no leer `searchParams` ni soportar traducción inglesa en artículos. Paralelamente, `frontend/app/noticias/[slug]/page.tsx` (línea 181) apunta `NewsArticle.image` JSON-LD a `/blog/${slug}/opengraph-image` en lugar de `/noticias/${slug}/opengraph-image`.
- **Solución recomendada:** Retirar la alternativa `en: ...?lang=en` en `frontend/app/blog/[slug]/page.tsx` hasta que exista traducción real, y corregir `NewsArticle.image` en `frontend/app/noticias/[slug]/page.tsx` a `${BASE_URL}/noticias/${resolvedParams.slug}/opengraph-image`.

### `SEO-016` — [Severidad: P1] Atributo <html lang> erróneo en rutas /en, /ca, /eu e inconsistencia regional en CityLandingPage
- **Categoría:** SEO
- **Esfuerzo:** M
- **Ubicación:** [layout.tsx](file:///home/raul/proyecto_empleo/frontend/app/layout.tsx#L130-L140)
- **Diagnóstico verificado:** `frontend/app/layout.tsx` determina `<html lang>` únicamente por el header `Accept-Language` (`es` o `en`), ignorando `currentPathname` (`/en/*`, `/ca/*`, `/eu/*`). Además, `ca/trabajo-barcelona` y `eu/trabajo-bilbao` declaran `hreflang` `'ca'`/`'eu'` mientras `sitemap.ts` (líneas 514, 522) usa `'ca-ES'`/`'eu-ES'`, y `CityLandingPage.tsx` (líneas 139-140, 356, 385, 398) deja editorial, FAQ y enlaces de paginación en español apuntando a `/trabajo-${citySlug}` sin prefijo `/ca/` o `/eu/`.
- **Solución recomendada:** Derivar `<html lang>` en `layout.tsx` desde `currentPathname` (`/en` → `en`, `/ca` → `ca`, `/eu` → `eu`), unificar códigos `hreflang` (`ca`/`eu`) con sitemaps, y localizar editorial, breadcrumbs y rutas de paginación en `CityLandingPage.tsx`.

### `SEO-017` — [Severidad: P1] Cadenas de redirección en paginación /en/trabajos y conflicto canonical/hreflang en remoto
- **Categoría:** SEO
- **Esfuerzo:** S
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/trabajos/[sector]/page.tsx#L1225-L1229)
- **Diagnóstico verificado:** En `frontend/app/trabajos/[sector]/page.tsx`, `<link rel="prev">` y `<link rel="next">` en inglés apuntan a `/trabajos/${sectorSlug}?page=...&lang=en`, provocando un `301` inmediato en `middleware.ts:287-296` hacia `/en/trabajos/...`. Además, `RemoteCountryLandingPage.tsx:104,117` fija `canonical` sin `?lang=en` aunque `hreflang="en"` apunta a `?lang=en`, y `trabajo/[ciudad]/[tech]/page.tsx:72-83,202` precompila 630 params estáticos que redirigen permanentemente duplicando la regla de `next.config.ts:118`.
- **Solución recomendada:** Construir `prevUrl`/`nextUrl` con `sectorPrefix` (`/en/trabajos` o `/trabajos`) sin `?lang=en`, incluir `?lang=en` en el `canonical` de `RemoteCountryLandingPage` cuando `isEnglish` sea `true`, y eliminar `frontend/app/trabajo/[ciudad]/[tech]/page.tsx` dejando la redirección en `next.config.ts`.

### `SEO-018` — [Severidad: P1] Soft-404 indexable en /comparar/[slug] y /trabajos/[sector] con datos sintéticos en fallback
- **Categoría:** SEO
- **Esfuerzo:** S
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/comparar/[slug]/page.tsx#L141-L167)
- **Diagnóstico verificado:** `frontend/app/comparar/[slug]/page.tsx` devuelve HTTP 200 indexable con 0 vacantes para cualquier slug `*-vs-*` inventado fuera de `ALL_COMPARE_SLUGS` y, ante fallo SQL en `catch`, fabrica métricas sintéticas (`150 + ...`, `38000 + ...`, empresas hardcoded). Asimismo, `frontend/app/trabajos/[sector]/page.tsx:991-996` responde HTTP 200 con ofertas genéricas de fallback para cualquier slug inexistente.
- **Solución recomendada:** Validar los tokens de `/comparar/[slug]` contra el catálogo soportado devolviendo `notFound()` si no existen (y eliminar métricas ficticias del `catch`), y devolver `notFound()` en `/trabajos/[sector]` cuando el slug no corresponda a ninguna tecnología, categoría, ciudad o filtro válido.

### `SEO-019` — [Severidad: P1] Imágenes OpenGraph 404 en /trabajos/ingles-requerido y /trabajos/empresas-internacionales
- **Categoría:** SEO
- **Esfuerzo:** XS
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/trabajos/ingles-requerido/page.tsx#L100-L110)
- **Diagnóstico verificado:** `frontend/app/trabajos/ingles-requerido/page.tsx` (línea 105) y `frontend/app/trabajos/empresas-internacionales/page.tsx` (línea 102) referencian `${BASE_URL}/images/og-english.png` y `${BASE_URL}/images/og-international.png` en sus metadatos OpenGraph, pero el directorio `frontend/public/images/` no existe en el repositorio, devolviendo 404 a crawlers sociales.
- **Solución recomendada:** Añadir `opengraph-image.tsx` dinámico en ambas rutas o actualizar `openGraph.images` / `twitter.images` para usar `${BASE_URL}/og-image.png`.

### `SEO-020` — [Severidad: P1] Enlace roto a /politica-de-privacidad en mapa-del-sitio y enlace redirigido en blog.ts
- **Categoría:** SEO
- **Esfuerzo:** XS
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/mapa-del-sitio/page.tsx#L55-L58)
- **Diagnóstico verificado:** `frontend/app/mapa-del-sitio/page.tsx` (línea 57) enlaza a `/politica-de-privacidad` (404, ya que la ruta real es `/privacy`). Además, `frontend/lib/blog.ts` (línea 615) enlaza internamente a `/blog/tendencias-tecnologia-2026-2027`, provocando una redirección permanente en `blog/[slug]/page.tsx:183` hacia `/noticias/tendencias-tecnologia-2026-2027`.
- **Solución recomendada:** Corregir el href en `mapa-del-sitio/page.tsx` a `/privacy` y actualizar el enlace interno en `frontend/lib/blog.ts:615` a `/noticias/tendencias-tecnologia-2026-2027`.

### `SEO-021` — [Severidad: P1] Metadatos de /job/[id] hardcodean € para salarios USD/GBP y omiten job.location en modalidad
- **Categoría:** Bug Lógico
- **Esfuerzo:** S
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/job/[id]/page.tsx#L210-L256)
- **Diagnóstico verificado:** `generateMetadata` en `frontend/app/job/[id]/page.tsx` no consulta `salary_currency` y hardcodea el símbolo `€` en `<title>` y `<meta description>` incluso para vacantes en `USD` o `GBP`. Además, en la vista principal (línea 626), `isRemote` excluye `job.location` (`${job.title} ${job.description_snippet || ''}`), etiquetando como `"Presencial"` (línea 833) ofertas cuya ubicación es `"Remoto"`.
- **Solución recomendada:** Añadir `salary_currency` a la consulta de `generateMetadata` usando el formateador de divisa real (`formatSalaryEur` o símbolo por divisa) e incluir `job.location` dentro de `textForInference` en `JobPage`.

### `SEO-022` — [Severidad: P1] Páginas salariales calculan medias con ofertas inactivas y sin conversión de divisas
- **Categoría:** Bug Lógico
- **Esfuerzo:** M
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/salarios/[tecnologia]/page.tsx#L20-L56)
- **Diagnóstico verificado:** `frontend/app/salarios/[tecnologia]/page.tsx`, `[ciudad]/page.tsx` y `[nivel]/page.tsx` calculan los rangos salariales sobre `jobs` sin filtrar `is_active = TRUE` ni normalizar `salary_currency`, mezclando ofertas caducadas y sueldos en USD/GBP como si fueran EUR anuales; cuando no hay muestra, muestran cifras sintéticas (`42.000€` o factores escalados).
- **Solución recomendada:** Filtrar siempre `is_active = TRUE` y convertir divisas según `salary_currency` (o consumir directamente `seo_category_metrics` precalculadas en `backend/build_seo_metrics.py`), mostrando estado explícito cuando no haya muestra suficiente.

### `SEO-023` — [Severidad: P1] Metadatos en conflicto en /salarios y falta de noindex en guías salariales sin datos
- **Categoría:** SEO
- **Esfuerzo:** S
- **Ubicación:** [layout.tsx](file:///home/raul/proyecto_empleo/frontend/app/salarios/layout.tsx#L4-L29)
- **Diagnóstico verificado:** `frontend/app/salarios/layout.tsx` y `frontend/app/salarios/page.tsx` definen ambos `metadata` con títulos divergentes (y `page.tsx` pisa `title` sin replicar `openGraph`/`twitter`). Asimismo, `salarios/[tecnologia]/page.tsx`, `[ciudad]/page.tsx` y `[nivel]/page.tsx` permanecen indexables (`index: true`) aunque `stats.count === 0`, mientras `sitemaps/salaries.xml` exige `salary_sample_count >= 5`.
- **Solución recomendada:** Unificar la `metadata` de `/salarios` en un único archivo (eliminando la duplicidad entre `layout.tsx` y `page.tsx`) y establecer `robots: { index: stats.count >= 5, follow: true }` en las rutas dinámicas de `/salarios/*`.

### `SEO-024` — [Severidad: P2] Autor hardcoded en UI del blog frente a JSON-LD y ofertas relacionadas inactivas
- **Categoría:** SEO
- **Esfuerzo:** XS
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/blog/[slug]/page.tsx#L99-L106)
- **Diagnóstico verificado:** `frontend/app/blog/page.tsx:106` y `frontend/app/blog/[slug]/page.tsx:395` muestran literalmente `"Raúl M."` en el HTML visible aunque el JSON-LD (`blog/page.tsx:34`, `blog/[slug]/page.tsx:259`) declara `post.author` (E-E-A-T inconsistente). Además, `getRelatedJobs()` en `blog/[slug]/page.tsx:99-105` no filtra `is_active = TRUE`, enlazando ofertas caducadas.
- **Solución recomendada:** Renderizar `post.author` en la cabecera de las tarjetas y del artículo (manteniendo coherencia exacta con JSON-LD) y añadir `is_active = TRUE` en la query de `getRelatedJobs()`.

### `SEO-025` — [Severidad: P2] Títulos de noticias con sufijo [YYYY-MM-DD] y NewsArticle marca sistema como Person
- **Categoría:** SEO
- **Esfuerzo:** XS
- **Ubicación:** [generate_trends_post.py](file:///home/raul/proyecto_empleo/backend/generate_trends_post.py#L102-L105)
- **Diagnóstico verificado:** `backend/generate_trends_post.py` genera titulares con el sufijo de fecha cruda `[{slug_date}]` (ej. `...[2026-11-30]`), reduciendo legibilidad y CTR en resultados. Por otro lado, `frontend/app/noticias/[slug]/page.tsx:185-189` emite `author: { '@type': 'Person', name: post.author }` incluso cuando `post.author` es `'Sistema de Tendencias IT'`.
- **Solución recomendada:** Sustituir `[{slug_date}]` por formato editorial legible (`({mes_str} {now.year})`) en `generate_trends_post.py` y emitir `@type: 'Organization'` en `noticias/[slug]/page.tsx` cuando el autor sea un sistema o equipo editorial.

### `SEO-026` — [Severidad: P2] Falta de landmark <main> en /empresas, /blog, /bot y subrutas, y salto H1->H3 en /blog
- **Categoría:** Accesibilidad/Móvil
- **Esfuerzo:** XS
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/blog/page.tsx#L39-L42)
- **Diagnóstico verificado:** `frontend/app/layout.tsx:396` usa `<div id="top">` como contenedor general, por lo que las páginas que no renderizan `<main>` propio (`frontend/app/empresas/page.tsx:177`, `frontend/app/blog/page.tsx:40`, `frontend/app/bot/page.tsx:20`, `frontend/app/empresas/[slug]/[categoria]/page.tsx:428` y `frontend/app/trabajos/[sector]/empresas/page.tsx:485`) carecen de landmark `<main>`. Además, `blog/page.tsx:81` salta de `<h1>` a `<h3>`.
- **Solución recomendada:** Sustituir el `<div>` contenedor principal de esas cinco páginas por `<main>` y corregir el encabezado de `blog/page.tsx:81` de `<h3>` a `<h2>`.

### `SEO-027` — [Severidad: P2] Feed Talent.com marca ofertas remotas de España como US y los feeds ignoran campos traducidos/salario numérico
- **Categoría:** SEO
- **Esfuerzo:** S
- **Ubicación:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/feeds/talent/route.ts#L36-L58)
- **Diagnóstico verificado:** `frontend/app/api/feeds/talent/route.ts` asigna `country = 'US'` a cualquier vacante cuya ubicación contenga `'remote'` o `'worldwide'` (incluyendo ofertas remotas en España como `"Remoto / Remote (España)"`), y tanto `talent/route.ts`, `jooble/route.ts` como `feed.xml/route.ts` leen únicamente `title` y `description_snippet` sin `title_es`/`description_snippet_es` ni columnas `salary_min`/`salary_max`.
- **Solución recomendada:** Detectar primero país explícito (`España`/`Spain`/`Madrid`/`Barcelona` → `'ES'`) antes de inferir `'US'` en el feed de Talent.com, y priorizar `title_es`/`description_snippet_es` y rango salarial numérico en los feeds RSS/Jooble/Talent.

### `SEO-028` — [Severidad: P2] sitemap-images.xml sin escapeXml en URLs y desajuste de slugs en opengraph-image de empresas
- **Categoría:** SEO
- **Esfuerzo:** S
- **Ubicación:** [route.ts](file:///home/raul/proyecto_empleo/frontend/app/sitemap-images.xml/route.ts#L49-L97)
- **Diagnóstico verificado:** `frontend/app/sitemap-images.xml/route.ts` interpola URLs (`jobUrl`, `imageUrl`, `sectorUrl`, `companyUrl`) en XML sin pasarlas por `escapeXml()`, y lista imágenes OG `/empresas/${companySlug}/opengraph-image` generadas con `slugify(c.company)` mientras `frontend/app/empresas/[slug]/opengraph-image.tsx:22` busca por `REGEXP_REPLACE(LOWER(company), '[^a-z0-9]+', '-')` sin normalizar tildes.
- **Solución recomendada:** Aplicar `escapeXml()` a todas las etiquetas `<loc>` e `<image:loc>` en `sitemap-images.xml/route.ts` y corregir la consulta SQL de `empresas/[slug]/opengraph-image.tsx` (y añadir `is_active = TRUE` y seleccionar `title`) para que coincida con `slugify()`.

### `SEO-029` — [Severidad: P2] parseSector desfasado en opengraph-image de /trabajos y consulta sin route_type en seoInsights.ts
- **Categoría:** SEO
- **Esfuerzo:** S
- **Ubicación:** [opengraph-image.tsx](file:///home/raul/proyecto_empleo/frontend/app/trabajos/[sector]/opengraph-image.tsx#L92-L140)
- **Diagnóstico verificado:** `frontend/lib/seoInsights.ts` consulta `SELECT * FROM seo_category_metrics WHERE slug = $1 LIMIT 1` sin restringir `route_type = 'jobs_sector'`. En paralelo, `frontend/app/trabajos/[sector]/opengraph-image.tsx` duplica un `parseSector` desfasado que extrae `experiencia` antes que `-en-${ciudad}` (fallando en slugs como `react-junior-en-madrid`) y carece de soporte para rangos salariales y roles nuevos.
- **Solución recomendada:** Añadir `AND route_type = 'jobs_sector'` en `frontend/lib/seoInsights.ts:26` y extraer `parseSector` junto con los diccionarios de tecnologías a un helper compartido importado tanto por `trabajos/[sector]/page.tsx` como por `opengraph-image.tsx`.

### `SEO-030` — [Severidad: P2] robots.ts omite rutas públicas clave para bots IA y duplica sitemaps del índice maestro
- **Categoría:** SEO
- **Esfuerzo:** XS
- **Ubicación:** [robots.ts](file:///home/raul/proyecto_empleo/frontend/app/robots.ts#L80-L107)
- **Diagnóstico verificado:** `frontend/app/robots.ts` restringe con una lista `allow` específica a los bots de búsqueda con IA (`OAI-SearchBot`, `ChatGPT-User`, `PerplexityBot`, `ClaudeBot`, `Google-Extended`), omitiendo rutas públicas sí promocionadas en `llms.txt` y los sitemaps (`/empresas`, `/blog`, `/convertirse-en`, `/certificaciones`, `/empresas-remotas`, `/cuanto-gana-un-`, `/primer-empleo-it`), y declara sitemaps redundantes junto al índice maestro `sitemap.xml`.
- **Solución recomendada:** Sincronizar las rutas `allow` de bots IA en `frontend/app/robots.ts` con todas las secciones públicas documentadas en `llms.txt` y dejar únicamente `${BASE_URL}/sitemap.xml` como índice maestro (que ya referencia `sitemap-images.xml` y `sitemap-news.xml`).

### `SEO-031` — [Severidad: P3] Esquema Occupation en /trabajos/[sector] con ciudades sin tildes y promedio como mediana
- **Categoría:** SEO
- **Esfuerzo:** S
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/trabajos/[sector]/page.tsx#L1159-L1178)
- **Diagnóstico verificado:** `frontend/app/trabajos/[sector]/page.tsx` reconstruye el nombre de la ciudad como `ciudad.charAt(0).toUpperCase() + ciudad.slice(1)` desde el slug sin tildes (p. ej. `'Malaga'`, `'Coruna'`, `'San sebastian'`), emite `@type: 'City', name: 'Remoto'` en `Occupation.occupationLocation` cuando `ciudad === 'remoto'`, y asigna `stats.averageSalary` al campo `median` de `MonetaryAmountDistribution`.
- **Solución recomendada:** Mapear cada slug de ciudad a su nombre ortográfico canónico (`Málaga`, `A Coruña`, `San Sebastián`), emitir `@type: 'Country', name: 'España'` cuando `ciudad === 'remoto'`, y poblar `MonetaryAmountDistribution.median` con la mediana real desde `seo_category_metrics`.

### `SEO-032` — [Severidad: P3] ItemList JSON-LD en /noticias mezcla URLs externas de RSS con contenido propio
- **Categoría:** SEO
- **Esfuerzo:** XS
- **Ubicación:** [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/noticias/page.tsx#L111-L131)
- **Diagnóstico verificado:** `frontend/app/noticias/page.tsx` combina artículos propios (`/noticias/${news.slug}`) con enlaces externos de RSS (Xataka y Genbeta) dentro de un único JSON-LD `ItemList` (mezclando URLs de terceros en el `ItemList` del dominio). Asimismo, `frontend/app/comparar/page.tsx` (líneas 10, 16, 30) mezcla sufijos `| Portal Trabajo IT` y `| Portal Trabajo` duplicando marca con el template raíz.
- **Solución recomendada:** Limitar el `ItemList` JSON-LD de `noticias/page.tsx` exclusivamente a las noticias propias en `/noticias/[slug]` y retirar los sufijos de marca redundantes en `comparar/page.tsx`.
