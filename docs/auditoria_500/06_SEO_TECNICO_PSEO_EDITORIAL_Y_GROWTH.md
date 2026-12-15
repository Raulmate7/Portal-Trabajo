# Auditoría 06 — SEO Técnico, pSEO, Editorial y Growth (`portalempleoit.com`)

**Fecha:** 2026-12-15 | **Modo:** `AUDIT ONLY` (solo lectura de código) | **Alcance:** 50 mejoras (`M06-001`..`M06-050`)  
**Línea base anti-duplicados:** Verificada contra [`TASKS_PROGRESO.md`](file:///home/raul/proyecto_empleo/docs/auditoria_funcional/TASKS_PROGRESO.md#L270-L304) (`SEO-001`..`SEO-032` cerrados) y entorno nativo `ecosierraserver` (Nginx → PM2 Next.js 15 ↔ MySQL 8 + Redis 7 + `portal-agents.service`).

---

## Resumen Ejecutivo

La arquitectura SEO de `portalempleoit.com` dispone ya de una base técnica sólida (sitemaps segmentados, matriz pSEO con `seo_category_metrics`, sanitización XML, `JobPosting` modular, `llms.txt` y `AuthorBox` con aviso AI Act). Sin embargo, la inspección exhaustiva del bloque asignado revela **6 bloqueos críticos (`P0`)**, **27 mejoras de alto impacto (`P1`)**, **13 optimizaciones tácticas (`P2`)** y **4 refinamientos (`P3`)**:

1. **Sitemaps e Indexación (`M06-001`..`M06-010`):** `sitemaps/editorial.xml` omite landings pSEO activas (`/primer-empleo-it/[tech]`, `/trabajo-freelance-it/[rol]`, `/empleo-tech/[ciudad]`, `/empleadores/[sector]`, `/newsletter/archivo/[slug]`); `sitemap-news.xml` mezcla guías evergreen de `/blog` en Google News; `sitemap-images.xml` usa el array estático `BLOG_POSTS` en lugar de MySQL y fuerza `force-dynamic`; y varios endpoints XML (`jobs-today`, `jobs-active`, `companies`, `sitemap-images`) no excluyen ofertas en moderación (`pending_ai`, `flagged_ai`, `manual_rejected`).
2. **GEO, OpenGraph y CTR (`M06-011`..`M06-016`):** `llms.txt` carece de datos salariales/geográficos agregados y `/llms-full.txt`; `trabajos/[sector]/opengraph-image.tsx` ignora `salary_min/max/currency` y filtros `hibrido`/`fullstack`/`devops`; y persisten años `[2026]` hardcodeados en >15 rutas.
3. **Control pSEO, Thin Content y Canibalización (`M06-017`..`M06-030`):** Coexisten `/trabajo-[ciudad]`, `/empleo-tech/[ciudad]` y `/trabajos/informatica-tecnologia-en-[ciudad]` compitiendo por la misma intención; cinco landings (`CityLandingPage`, `RemoteCountryLandingPage`, `empresas-remotas`, `trabajo-remoto`, `primer-empleo-it/[tech]`) muestran cifras salariales fijas inventadas cuando no hay muestra; `trabajos/[sector]` aún ejecuta `getFallbackJobs` y mezcla ofertas ajenas en JSON-LD; y múltiples landings carecen de `noindex` dinámico cuando `count < 5`.
4. **Internacionalización y `hreflang` (`M06-031`..`M06-036`):** Toda la sección `/recursos/*` declara `canonical` español cuando se solicita `?lang=en` mientras `hreflang="en"` apunta a `?lang=en` (invalidación mutua); `faq` y subpáginas de `/recursos` sirven el cuerpo íntegro en español bajo señales inglesas; y `ca/trabajo-barcelona` / `eu/trabajo-bilbao` no gestionan `noindex` en paginación.
5. **Schema.org, Editorial, Clusters y Growth (`M06-037`..`M06-050`):** `blog/[slug]` tipa guías evergreen como `NewsArticle`; `noticias/[slug]` falsea `dateModified` con `new Date()` en ISR; `eventos-it` marca eventos pasados como `EventScheduled`; `/blog` y `/mapa-del-sitio` enlazan noticias `tendencias-*` hacia `/blog/...` (generando redirects); `lib/markdown.tsx` rompe bloques Mermaid/código, `<hr>` y anclas TOC con tildes; y `blog-clusters.ts` / `newsletter-archive.ts` siguen desconectados de MySQL.

---

## Tabla Resumen de Mejoras (`M06-001`..`M06-050`)

| ID | Título | Prioridad | Impacto | Esfuerzo | Tipo |
| :--- | :--- | :---: | :--- | :---: | :--- |
| `M06-001` | Completar cobertura pSEO en `editorial.xml` y excluir `/afiliados-empresa` | `P0` | SEO | `S (1-3h)` | Bug/Regresión |
| `M06-002` | Aislar noticias reales en `sitemap-news.xml` y evitar XML vacío | `P0` | SEO | `S (1-3h)` | Bug/Regresión |
| `M06-003` | Conectar `sitemap-images.xml` a `getBlogPosts()`, moderación y `seo_category_metrics` | `P1` | SEO | `S (1-3h)` | Bug/Regresión |
| `M06-004` | Filtrar thin content y moderación en `sitemaps/companies.xml` | `P1` | SEO | `S (1-3h)` | Optimización |
| `M06-005` | Excluir ofertas no moderadas y estabilizar paginación en `jobs-today.xml` y `jobs-active` | `P1` | SEO | `S (1-3h)` | Optimización |
| `M06-006` | Alinear umbral real de `categories-pseo.xml` con `empresas-remotas/[tech]` | `P1` | SEO | `XS (<1h)` | Optimización |
| `M06-007` | Cola Redis, batching y cuota diaria 200/día en `googleIndexing.ts` | `P1` | Fiabilidad/DX | `M (0.5-1d)` | Optimización |
| `M06-008` | Validar dominio propio, backoff y trazabilidad en `indexNow.ts` | `P1` | Fiabilidad/DX | `S (1-3h)` | Optimización |
| `M06-009` | Ampliar `robots.ts` con landings nuevas y bloqueo de `?lang=` redundante | `P2` | SEO | `XS (<1h)` | Optimización |
| `M06-010` | Filtrar moderación, añadir `title_es` y modo editorial en `feed.xml` | `P2` | SEO | `S (1-3h)` | Optimización |
| `M06-011` | Enriquecer `llms.txt` con estadísticas reales y crear `/llms-full.txt` para GEO | `P1` | GEO/SEO | `S (1-3h)` | Nueva Feature |
| `M06-012` | Corregir salario estructurado y filtros de `trabajos/[sector]/opengraph-image.tsx` | `P1` | CTR/SEO | `S (1-3h)` | Bug/Regresión |
| `M06-013` | Diferenciar diseño OpenGraph de `/noticias/[slug]` frente a `/blog/[slug]` | `P3` | CTR/UX | `S (1-3h)` | UX Polish |
| `M06-014` | Cargar fuente tipográfica y filtrar moderación en `app/opengraph-image.tsx` | `P3` | Rendimiento | `S (1-3h)` | Optimización |
| `M06-015` | Sustituir año `[2026]` hardcoded por año dinámico en >15 rutas pSEO/editoriales | `P2` | SEO/CTR | `S (1-3h)` | Optimización |
| `M06-016` | Ajustar longitud y evitar sufijos redundantes en `<title>` de blog y newsletter | `P2` | CTR/SEO | `XS (<1h)` | Optimización |
| `M06-017` | Resolver canibalización triple entre `/trabajo-[ciudad]`, `/empleo-tech/[ciudad]` y `/trabajos/*-en-*` | `P0` | SEO/Calidad Datos | `M (0.5-1d)` | Bug/Regresión |
| `M06-018` | Eliminar `getFallbackJobs` y añadir filtro de moderación en `trabajos/[sector]` | `P0` | SEO/Calidad Datos | `S (1-3h)` | Bug/Regresión |
| `M06-019` | Suprimir salarios ficticios hardcoded (`38.500€`/`48.000€`/`44.500€`/`42.000€`) en pSEO | `P0` | Calidad Datos | `S (1-3h)` | Bug/Regresión |
| `M06-020` | Unificar filtro `moderation_status` y empresas anónimas en 11 landings pSEO | `P1` | Calidad Datos | `S (1-3h)` | Bug/Regresión |
| `M06-021` | Añadir `noindex` dinámico y retirar relleno impropio en landings verticales | `P1` | SEO | `S (1-3h)` | Bug/Regresión |
| `M06-022` | Validar slugs conocidos y aplicar `noindex` / `404` en `empleadores/[sector]` | `P1` | SEO | `S (1-3h)` | Bug/Regresión |
| `M06-023` | Migrar `trabajo-remoto` e `informatica-tecnologia` de `force-dynamic` a ISR y validar links | `P1` | Rendimiento/SEO | `S (1-3h)` | Optimización |
| `M06-024` | Filtrar enlaces tecnológicos por ciudad en `CityLandingPage.tsx` con `getIndexableSectorSlugsSet` | `P1` | SEO | `S (1-3h)` | Optimización |
| `M06-025` | Evitar falsos positivos en `title ILIKE '%go%'`/`'%rust%'` usando límites de palabra y `skills_json` | `P1` | Calidad Datos | `M (0.5-1d)` | Optimización |
| `M06-026` | Reducir de 4 a 2 queries en `pseoMatrix.ts` y validar destino de enlaces cruzados | `P1` | Rendimiento/SEO | `S (1-3h)` | Optimización |
| `M06-027` | Eliminar duplicación de `parseSector` consolidando `lib/sectorParser.ts` | `P3` | Fiabilidad/DX | `S (1-3h)` | Refactor |
| `M06-028` | Añadir paginación/enlaces "ver más" en verticales pSEO y filtrar `generateStaticParams` | `P2` | UX/SEO | `S (1-3h)` | Optimización |
| `M06-029` | Añadir `noindex, follow` en facetas `?q=`/`?ubicacion=`/`?scope=` de `informatica-tecnologia` | `P2` | SEO | `XS (<1h)` | Bug/Regresión |
| `M06-030` | Extender `seoInsights.ts` a `city_hub`, `salary` y `remote_companies` desde `seo_category_metrics` | `P2` | Rendimiento | `S (1-3h)` | Optimización |
| `M06-031` | Corregir contradicción `canonical` vs `hreflang=en` en las 6 rutas de `/recursos` | `P0` | SEO | `S (1-3h)` | Bug/Regresión |
| `M06-032` | Completar traducción inglesa real en `/faq?lang=en` y subpáginas de `/recursos` | `P1` | UX/SEO | `M (0.5-1d)` | Bug/Regresión |
| `M06-033` | Soportar paginación `noindex` en `/ca/trabajo-barcelona`, `/eu/trabajo-bilbao` y enlaces `/en/` limpios | `P1` | SEO | `S (1-3h)` | Bug/Regresión |
| `M06-034` | Pasar `lang` a `JobCard` en `RemoteCountryLandingPage` y traducir `Occupation` en `trabajos/[sector]` | `P1` | UX/SEO | `S (1-3h)` | Bug/Regresión |
| `M06-035` | Crear `/en/trabajo-remoto` y sitemap dedicado para capturar búsquedas en inglés | `P2` | SEO/Growth | `S (1-3h)` | Nueva Feature |
| `M06-036` | Corregir `autoLinkHtml` en `markdown.tsx` para enlazar a `/en/trabajos/[slug]` sin `?lang=en` | `P2` | SEO | `XS (<1h)` | Bug/Regresión |
| `M06-037` | Mejorar `applicantLocationRequirements` (UE/Global) y validación salarial en `jobPosting.ts` | `P1` | Calidad Datos | `S (1-3h)` | Optimización |
| `M06-038` | Usar `seniority_level` real y excluir becas de `12 monthsOfExperience` en `jobPosting.ts` | `P1` | Calidad Datos | `S (1-3h)` | Bug/Regresión |
| `M06-039` | Separar `BlogPosting`/`TechArticle` de `NewsArticle` y extraer pasos reales `HowTo` en `blog/[slug]` | `P1` | SEO | `S (1-3h)` | Bug/Regresión |
| `M06-040` | Corregir `dateModified` falso en `noticias/[slug]` y conflicto `Person`/`Organization` en `AuthorBox` | `P1` | SEO | `S (1-3h)` | Bug/Regresión |
| `M06-041` | Actualizar dinámicamente `EventStatus` (`EventCompleted`) y `url` en `eventos-it` | `P1` | SEO | `S (1-3h)` | Bug/Regresión |
| `M06-042` | Enriquecer `Dataset` JSON-LD en `alertas-mercado` y añadir `BreadcrumbList`/`<main>` faltantes | `P2` | GEO/SEO | `S (1-3h)` | Optimización |
| `M06-043` | Añadir `image` y `mainEntityOfPage` al `NewsArticle` de `newsletter/archivo/[slug]` | `P2` | SEO | `XS (<1h)` | Bug/Regresión |
| `M06-044` | Filtrar `tendencias-*` fuera de `/blog` y corregir sus enlaces en `mapa-del-sitio` | `P1` | SEO/UX | `S (1-3h)` | Bug/Regresión |
| `M06-045` | Excluir `blog_tombstones` en `noticias/page.tsx` y `getLatestBlogPosts` + timeout RSS | `P1` | Fiabilidad/SEO | `S (1-3h)` | Bug/Regresión |
| `M06-046` | Ampliar `getRelatedJobs` a 25+ stacks y llevar ofertas/salarios relacionados a `noticias/[slug]` | `P1` | Conversión/SEO | `S (1-3h)` | Optimización |
| `M06-047` | Soportar bloques de código, `<hr>`, un solo `<h1>` y anclas NFD en `lib/markdown.tsx` | `P1` | UX/SEO | `S (1-3h)` | Bug/Regresión |
| `M06-048` | Eliminar duplicación de aviso AI Act en `noticias/[slug]` y añadir anclas de autor en `AuthorBox` | `P3` | UX/E-E-A-T | `S (1-3h)` | UX Polish |
| `M06-049` | Sustituir métricas vanity estáticas en `/newsletter` y dinamizar `/newsletter/archivo` desde MySQL | `P2` | Conversión/Growth | `M (0.5-1d)` | Nueva Feature |
| `M06-050` | Dinamizar `blog-clusters.ts` con `blog_posts` de MySQL, hub-and-spoke pSEO y filtro en `/blog` | `P2` | SEO/Growth | `M (0.5-1d)` | Nueva Feature |

---

## Detalle de Mejoras (`M06-001`..`M06-020`)

### [M06-001] Completar cobertura pSEO en `editorial.xml` y excluir `/afiliados-empresa`
- **Prioridad:** `P0` | **Impacto:** `SEO` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [`editorial.xml/route.ts`](file:///home/raul/proyecto_empleo/frontend/app/sitemaps/editorial.xml/route.ts#L12-L172), [`categories-pseo.xml/route.ts`](file:///home/raul/proyecto_empleo/frontend/app/sitemaps/categories-pseo.xml/route.ts#L10-L66)
- **Situación actual (Evidencia verificada):** `STATIC_EDITORIAL_PATHS` en `editorial.xml/route.ts` (líneas 12–74) incluye `/afiliados-empresa` (página comercial de login/registro de afiliados B2B sin valor de búsqueda orgánica), mientras que ni `editorial.xml` ni `categories-pseo.xml` incluyen rutas pSEO vivas y relevantes como `/primer-empleo-it/[tech]`, `/trabajo-freelance-it/[rol]`, `/empleo-tech/[ciudad]`, `/empleadores/[sector]`, `/newsletter/archivo/[slug]`, `/en/trabajos/[sector]`, ni las landings regionales `/trabajo-*` si no están en `cities.xml` (`/trabajo-remoto-europa` sí está, pero faltan subrutas dinámicas). Adicionalmente, el bloque `newsRes` (líneas 143–151) no filtra por estado publicado ni excluye `noindex`, y mezcla entradas ya añadidas por `getBlogPosts()` (líneas 129–138).
- **Propuesta de implementación:**
  1. Retirar `/afiliados-empresa` (y `/publicar-oferta` si solo es checkout transaccional, o mantener solo landings informativas) de `STATIC_EDITORIAL_PATHS`.
  2. Añadir `NEWSLETTER_EDITIONS` (o consulta a tabla dinámica) hacia `/newsletter/archivo/${e.slug}` en `editorial.xml`.
  3. En `categories-pseo.xml` (o un nuevo shard `sitemaps/verticals-pseo.xml` enlazado desde `sitemap.xml`), consultar `jobs` / `seo_category_metrics` para emitir únicamente los slugs de `/primer-empleo-it/[tech]`, `/trabajo-freelance-it/[rol]` y `/empleadores/[sector]` que superen el umbral `>= 5` vacantes activas moderadas, además de incluir `<url>` propios para `/en/trabajos/[sector]` (hoy solo referenciados en `xhtml:link`).
- **Snippet ilustrativo:**
```ts
// En editorial.xml/route.ts
...NEWSLETTER_EDITIONS.map((ed) => ({
  url: `${BASE_URL}/newsletter/archivo/${ed.slug}`,
  lastModified: new Date(ed.date),
  changeFrequency: 'monthly' as const,
  priority: 0.65,
})),
```
- **Cómo verificarlo:** `curl -s http://127.0.0.1:3000/sitemaps/editorial.xml | xmllint --noout -` y comprobar presencia de `/primer-empleo-it/` y ausencia de `/afiliados-empresa`.
- **KPI / Resultado esperado:** +100% de descubrimiento por Googlebot de las landings verticales pSEO indexables y ahorro de crawl budget evitando URLs transaccionales.

---

### [M06-002] Aislar noticias reales en `sitemap-news.xml` y evitar XML vacío
- **Prioridad:** `P0` | **Impacto:** `SEO` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [`sitemap-news.xml/route.ts`](file:///home/raul/proyecto_empleo/frontend/app/sitemap-news.xml/route.ts#L5-L78)
- **Situación actual (Evidencia verificada):** `sitemap-news.xml/route.ts` ejecuta `export const dynamic = 'force-dynamic'` (línea 5), llama a `getBlogPosts()` (línea 26) —que devuelve tanto guías evergreen de `/blog` como noticias `tendencias-*`— y únicamente filtra por fecha `< 48h` (líneas 31–34). Esto provoca dos fallos: (a) cualquier guía evergreen publicada en las últimas 48h entra indebidamente en Google News; (b) cuando pasan >48h sin publicar una noticia (p. ej. fines de semana entre viernes 10:30 y lunes 10:30), devuelve un `<urlset>` completamente vacío (`${newsNodes}` vacío), lo que dispara alertas de "Sitemap vacío" en Google Search Console y `monitor_search_console.py`.
- **Propuesta de implementación:**
  1. Sustituir `getBlogPosts()` por una consulta SQL directa sobre `blog_posts` filtrando `LEFT JOIN blog_tombstones` (`bt.slug IS NULL`) y `(bp.slug LIKE 'tendencias-%' OR bp.post_type = 'news')` dentro de la ventana de 48h.
  2. Cambiar `dynamic = 'force-dynamic'` por `export const revalidate = 1800` para evitar hitting directo a MySQL en cada crawl de Googlebot-News.
  3. En [`sitemap.xml/route.ts`](file:///home/raul/proyecto_empleo/frontend/app/sitemap.xml/route.ts#L109-L112), omitir condicionalmente la referencia a `/sitemap-news.xml` cuando el `COUNT(*)` de noticias `< 48h` sea `0` (o devolver las últimas 3 noticias recientes sin `<news:news>` solo si la ruta se pide directamente, manteniendo limpio el `sitemapindex`).
- **Snippet ilustrativo:**
```sql
SELECT bp.slug, bp.title, bp.date
FROM blog_posts bp
LEFT JOIN blog_tombstones bt ON bt.slug COLLATE utf8mb4_unicode_ci = bp.slug COLLATE utf8mb4_unicode_ci
WHERE bt.slug IS NULL
  AND (bp.slug LIKE 'tendencias-%' OR bp.post_type = 'news')
  AND bp.date >= DATE_SUB(NOW(), INTERVAL 48 HOUR)
ORDER BY bp.date DESC
LIMIT 100;
```
- **Cómo verificarlo:** Inspeccionar `/sitemap.xml` y `/sitemap-news.xml` en días sin noticia `< 48h` y tras ejecución de `seo_writer`; validar con `xmllint --noout`.
- **KPI / Resultado esperado:** Cero alertas en Search Console por sitemaps de noticias vacíos y cumplimiento estricto de políticas de Google News Publisher.

---

### [M06-003] Conectar `sitemap-images.xml` a `getBlogPosts()`, moderación y `seo_category_metrics`
- **Prioridad:** `P1` | **Impacto:** `SEO` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [`sitemap-images.xml/route.ts`](file:///home/raul/proyecto_empleo/frontend/app/sitemap-images.xml/route.ts#L3-L149)
- **Situación actual (Evidencia verificada):** En `sitemap-images.xml/route.ts`:
  - Línea 7 declara `export const dynamic = 'force-dynamic'` y consulta hasta 5.000 ofertas y 1.000 empresas en cada petición sin caché ISR.
  - Líneas 30–36 y 40–45 no filtran `moderation_status` (`pending_ai`, `flagged_ai`, `manual_rejected`) ni excluyen empresas genéricas (`confidencial`, `startup`, etc.).
  - Línea 66 hardcodea 11 tecnologías (`TECNOLOGIAS`) sin comprobar si superan el umbral indexable (`active_count >= 5`).
  - Línea 101 itera sobre el array estático `BLOG_POSTS` en lugar de `await getBlogPosts()`, dejando fuera del sitemap de imágenes todos los artículos y noticias generados en MySQL.
- **Propuesta de implementación:**
  1. Cambiar `force-dynamic` a `export const revalidate = 14400` (4h).
  2. Añadir `AND (moderation_status IS NULL OR moderation_status NOT IN ('pending_ai','flagged_ai','manual_rejected'))` en las queries de `jobs` y `companies`, y excluir empresas anónimas.
  3. Obtener las tecnologías desde `seo_category_metrics WHERE route_type = 'jobs_sector' AND city_slug IS NULL AND active_count >= 5 LIMIT 30`.
  4. Usar `await getBlogPosts()` en lugar de `BLOG_POSTS`, mapeando `tendencias-*` a `/noticias/${post.slug}/opengraph-image` y guías a `/blog/${post.slug}/opengraph-image`.
- **Cómo verificarlo:** `curl -s http://127.0.0.1:3000/sitemap-images.xml | grep -c '<image:image>'` y verificar presencia de slugs dinámicos de `blog_posts`.
- **KPI / Resultado esperado:** Indexación en Google Imágenes de las tarjetas OG dinámicas del blog/noticias y reducción >80% de carga SQL por crawlers.

---

### [M06-004] Filtrar thin content y moderación en `sitemaps/companies.xml`
- **Prioridad:** `P1` | **Impacto:** `SEO` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [`sitemaps/companies.xml/route.ts`](file:///home/raul/proyecto_empleo/frontend/app/sitemaps/companies.xml/route.ts#L16-L60)
- **Situación actual (Evidencia verificada):** `sitemaps/companies.xml` (líneas 19–29) solo filtra `company IS NOT NULL AND company != 'Desconocida' AND company != ''`. Omite el filtro `moderation_status`, no excluye nombres placeholder (`confidencial`, `confidential`, `startup`, `n/a`, `unknown`, `empresa`) y emite URLs `/empresas/${cSlug}/${catSlug}` (líneas 44–49) para cualquier empresa que tenga incluso **1 sola oferta** en una categoría, pudiendo generar miles de URLs thin en el límite de 10.000 nodos.
- **Propuesta de implementación:**
  1. Incorporar el filtro estándar de moderación y la lista de exclusión `LOWER(TRIM(company)) NOT IN ('desconocida','confidencial','confidential','startup','n/a','unknown','empresa','')`.
  2. Seleccionar `COUNT(*) AS cnt` en el `GROUP BY company, category` y emitir `/empresas/${cSlug}/${catSlug}` solo cuando `cnt >= 3` (o `>= 2`), reservando `/empresas/${cSlug}` para empresas con `>= 1` oferta aprobada y slug válido `>= 2` caracteres.
  3. Reutilizar `slugify` y ordenar por volumen de vacantes para priorizar en el slice de 10.000 URLs a las empresas con mayor autoridad/oferta.
- **Cómo verificarlo:** Comprobar en `sitemaps/companies.xml` que no aparecen `/empresas/confidencial` ni subrutas de categoría con <3 ofertas.
- **KPI / Resultado esperado:** Eliminación de >60% de URLs thin de empresa/categoría en el índice y mejora de la tasa de páginas válidas indexadas.

---

### [M06-005] Excluir ofertas no moderadas y estabilizar paginación en `jobs-today.xml` y `jobs-active`
- **Prioridad:** `P1` | **Impacto:** `SEO` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [`sitemaps/jobs-today.xml/route.ts`](file:///home/raul/proyecto_empleo/frontend/app/sitemaps/jobs-today.xml/route.ts#L16-L34), [`sitemaps/jobs-active/[page]/route.ts`](file:///home/raul/proyecto_empleo/frontend/app/sitemaps/jobs-active/[page]/route.ts#L18-L39), [`sitemap.xml/route.ts`](file:///home/raul/proyecto_empleo/frontend/app/sitemap.xml/route.ts#L25-L40)
- **Situación actual (Evidencia verificada):** Tanto `sitemap.xml/route.ts` (líneas 25–40) como `jobs-today.xml/route.ts` (líneas 16–23) y `jobs-active/[page]/route.ts` (líneas 18–26) consultan `WHERE is_active = TRUE` **sin** excluir `moderation_status IN ('pending_ai', 'flagged_ai', 'manual_rejected')`. Además, `jobs-active/[page]` usa `LIMIT 10000 OFFSET ...` con `ORDER BY created_at DESC`, por lo que cuando entra una oferta nueva o pasa la ventana de 48h, las páginas 1 y 2 pueden desplazarse y solapar/omitir IDs entre cachés ISR distintas (30 min en `sitemap.xml` vs 1h en `jobs-active`).
- **Propuesta de implementación:**
  1. Añadir en las tres rutas la condición `AND (moderation_status IS NULL OR moderation_status NOT IN ('pending_ai','flagged_ai','manual_rejected'))`.
  2. En `jobs-active/[page]`, ordenar determinísticamente por `created_at DESC, id DESC` (o particionar por rango de `created_at`/mes) y alinear `revalidate = 1800` con `sitemap.xml`.
  3. Devolver HTTP `404` cuando `pageNum > 1` y `entries.length === 0` para evitar shards XML vacíos en Search Console si decrece el catálogo.
- **Cómo verificarlo:** Verificar con SQL en MySQL si alguna oferta `flagged_ai`/`pending_ai` aparece en `/sitemaps/jobs-today.xml` y comprobar `404` en `/sitemaps/jobs-active/99.xml`.
- **KPI / Resultado esperado:** Cero envío de ofertas rechazadas/en cuarentena a Googlebot y eliminación de shards fantasmas.

---

### [M06-006] Alinear umbral real de `categories-pseo.xml` con `empresas-remotas/[tech]`
- **Prioridad:** `P1` | **Impacto:** `SEO` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [`sitemaps/categories-pseo.xml/route.ts`](file:///home/raul/proyecto_empleo/frontend/app/sitemaps/categories-pseo.xml/route.ts#L53-L65), [`lib/pseoMatrix.ts`](file:///home/raul/proyecto_empleo/frontend/lib/pseoMatrix.ts#L75-L140)
- **Situación actual (Evidencia verificada):** En `categories-pseo.xml/route.ts` (línea 53), la inclusión de `/empresas-remotas/${r.slug}` se decide mediante una estimación por porcentaje redondeado (`Math.round((Number(r.active_count || 0) * Number(r.remote_pct || 0)) / 100) >= 5`). Sin embargo, `empresas-remotas/[tech]/page.tsx` calcula `isIndexable` mediante `queryPseoMatrix(tech, 'remote_companies')` (línea 139 de `pseoMatrix.ts`), que usa una cláusula SQL propia con `description_snippet` y `worldwide` + filtro de moderación. Un redondeo al alza (p. ej. 4.6 → 5) o diferencia de términos mete en el sitemap URLs que luego sirven `<meta name="robots" content="noindex">`.
- **Propuesta de implementación:**
  1. Sustituir la fórmula estimada en `categories-pseo.xml` por un chequeo exacto contra `jobs` (agrupado en memoria/SQL por `PSEO_ROLES`) o almacenar la columna aditiva `remote_count` exacta en `seo_category_metrics` vía `consolidate_production_schema.py` + `build_seo_metrics.py`.
  2. Como mejora inmediata sin esperar migración, elevar el filtro heurístico en `categories-pseo.xml` a `Math.floor(...) >= 6` o validar un listado de conteo remoto real en una única query ligera.
- **Cómo verificarlo:** Comparar todas las URLs `/empresas-remotas/*` presentes en `/sitemaps/categories-pseo.xml` contra su meta `robots` renderizado (`curl -s ... | grep robots`).
- **KPI / Resultado esperado:** 0% de discrepancias "URL enviada marcada como noindex" en Search Console para `/empresas-remotas/*`.

---

### [M06-007] Cola Redis, batching y cuota diaria 200/día en `googleIndexing.ts`
- **Prioridad:** `P1` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Optimización`
- **Archivos exactos:** [`lib/googleIndexing.ts`](file:///home/raul/proyecto_empleo/frontend/lib/googleIndexing.ts#L15-L126)
- **Situación actual (Evidencia verificada):** `googleIndexing.ts` guarda `cachedAccessToken` en una variable global de módulo (línea 15), no aplica `AbortSignal.timeout` en los `fetch` a `oauth2.googleapis.com` ni `indexing.googleapis.com` (líneas 61, 102), no deduplica envíos repetidos de la misma URL y no lleva control de la cuota estricta de Google Indexing API (200 peticiones/día por proyecto). Si un webhook de Stripe o moderación masiva dispara notificaciones sin control, o hay HTTP 429, no se reencolan ni registran.
- **Propuesta de implementación:**
  1. Añadir `AbortSignal.timeout(8000)` en las dos llamadas `fetch` de `googleIndexing.ts`.
  2. Usar Redis (`lib/redis.ts`) para: (a) compartir el `access_token` OAuth2 entre workers/procesos; (b) deduplicar notificaciones (`SETNX indexing:sent:${type}:${hash} EX 21600`); y (c) controlar contador diario `INCR indexing:quota:YYYY-MM-DD` (tope configurable, p. ej. 180 para dejar margen a `URL_DELETED` prioritarios).
  3. Validar que `url` pertenezca a `BASE_URL` y tenga formato `/job/...` (política oficial de Google Indexing API, que solo admite `JobPosting` y `BroadcastEvent`) antes de consumir cuota.
- **Cómo verificarlo:** Simular llamadas duplicadas en test unitario con mock de `fetch` y Redis y confirmar ahorro de cuota y respeto del timeout.
- **KPI / Resultado esperado:** 0% de desperdicio de cuota Google Indexing en URLs no elegibles/duplicadas y protección frente a cuelgues de red en webhooks.

---

### [M06-008] Validar dominio propio, backoff y trazabilidad en `indexNow.ts`
- **Prioridad:** `P1` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [`lib/indexNow.ts`](file:///home/raul/proyecto_empleo/frontend/lib/indexNow.ts#L3-L57)
- **Situación actual (Evidencia verificada):** `submitUrlsToIndexNow` (líneas 6–12) acepta cualquier URL `http://` o `https://` sin verificar que el `hostname` coincida con `new URL(BASE_URL).hostname`. Si una URL externa o de desarrollo (`localhost`) se cuela en `urlList`, `api.indexnow.org` rechaza **todo el lote** con HTTP 422 (`host mismatch`). Además, carece de reintento ante HTTP 429/5xx y no cachea/deduplica envíos recientes en Redis.
- **Propuesta de implementación:**
  1. Filtrar `cleanUrls` exigiendo `new URL(u).hostname === parsedBase.hostname` y `parsedBase.protocol === 'https:'` (en producción).
  2. Implementar 1 reintento con backoff exponencial (1.5s) ante `429`/`502`/`503` o timeout.
  3. Deduplicar URLs ya enviadas en las últimas 2 horas vía Redis (`MGET`/`pipeline`) antes de invocar `api.indexnow.org`, y registrar métricas agregadas (sin PII) de envíos exitosos/fallidos.
- **Cómo verificarlo:** Test unitario pasando mezcla de URLs válidas (`https://portalempleoit.com/...`) y externas (`https://evil.test/...` / `http://localhost/...`) verificando que solo se envían las del host canónico.
- **KPI / Resultado esperado:** 0% de rechazos HTTP 422 por host inválido y mayor tasa de aceptación en Bing/Yandex/ChatGPT Search.

---

### [M06-009] Ampliar `robots.ts` con landings nuevas y bloqueo de `?lang=` redundante
- **Prioridad:** `P2` | **Impacto:** `SEO` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [`robots.ts`](file:///home/raul/proyecto_empleo/frontend/app/robots.ts#L22-L116)
- **Situación actual (Evidencia verificada):** En `robots.ts` (líneas 84–111), la lista `allow` explícita para bots IA (`OAI-SearchBot`, `ChatGPT-User`, `PerplexityBot`, `ClaudeBot`, `Google-Extended`) omite rutas públicas de alto valor lanzadas recientemente: `/trabajo-freelance-it`, `/practicas-informatica`, `/trabajo-media-jornada-it`, `/empleo-tech`, `/empleadores`, `/alertas-mercado`, `/eventos-it`, `/newsletter`, `/mapa-empleo`, `/tendencias` ya está, pero faltan varias landings pSEO y `/sitemap-news.xml` / `/feed.xml`. Por otro lado, `DISALLOW_FACET_PARAMS` (líneas 22–53) permite `?lang=en` libremente en rutas que ya tienen versión dedicada `/en/...` (como `/en/trabajos/*` o `/en`), pudiendo generar rastreos duplicados.
- **Propuesta de implementación:**
  1. Añadir `/trabajo-freelance-it`, `/practicas-informatica`, `/trabajo-media-jornada-it`, `/empleo-tech`, `/empleadores`, `/alertas-mercado`, `/eventos-it`, `/newsletter`, `/faq` y `/feed.xml` a la lista `allow` de bots IA.
  2. Evaluar añadir `/trabajos/*?lang=` y `/?lang=` en `DISALLOW_FACET_PARAMS` una vez que los enlaces internos apunten 100% a `/en` y `/en/trabajos/*` (ver `M06-036`), manteniendo `?lang=en` permitido solo en rutas sin equivalente `/en/` hasta completar la migración de rutas.
- **Cómo verificarlo:** Inspeccionar `/robots.txt` generado tras build (`curl -s http://127.0.0.1:3000/robots.txt`) y probar con validador RFC 9309.
- **KPI / Resultado esperado:** Mayor visibilidad de landings verticales y datos en motores de respuesta IA sin desperdicio de presupuesto de rastreo.

---

### [M06-010] Filtrar moderación, añadir `title_es` y modo editorial en `feed.xml`
- **Prioridad:** `P2` | **Impacto:** `SEO` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [`feed.xml/route.ts`](file:///home/raul/proyecto_empleo/frontend/app/feed.xml/route.ts#L8-L139)
- **Situación actual (Evidencia verificada):** `feed.xml/route.ts` usa `export const dynamic = 'force-dynamic'` (línea 8), consulta `jobs` sin filtrar `moderation_status` (`pending_ai`, `flagged_ai`, `manual_rejected`) en la línea 41, busca `?q=` únicamente en `title` (línea 46, ignorando `title_es` y `description_snippet`) y a pesar de que `/blog` y `/blog/[slug]` enlazan `<link rel="alternate" type="application/rss+xml" href=".../feed.xml">` con título `"Feed de Noticias y Artículos Tech"`, `feed.xml` **solo** devuelve ofertas de empleo y nunca artículos ni noticias del portal.
- **Propuesta de implementación:**
  1. Añadir `AND (moderation_status IS NULL OR moderation_status NOT IN ('pending_ai','flagged_ai','manual_rejected'))` en la consulta de `jobs`.
  2. Ampliar filtro `?q=` a `(title ILIKE $i OR COALESCE(title_es,'') ILIKE $i OR COALESCE(description_snippet,'') ILIKE $i)`.
  3. Añadir parámetro opcional `?type=editorial` (o crear `/blog/feed.xml`) que sirva los últimos 30 artículos/noticias de `getBlogPosts()` para que lectores RSS y Google Discover/Follow desde `/blog` y `/noticias` reciban contenido editorial real en lugar de ofertas.
  4. Cachear respuestas por clave `rss:${type}:${q}:${category}:${location}` en Redis (TTL 900s) para proteger MySQL ante bots RSS agresivos.
- **Cómo verificarlo:** `curl -s "http://127.0.0.1:3000/feed.xml?type=editorial" | xmllint --noout -` y comprobar que no aparecen ofertas `flagged_ai`.
- **KPI / Resultado esperado:** Sindicación editorial real para Google Discover/agregadores y menor carga MySQL por peticiones RSS.

---

### [M06-011] Enriquecer `llms.txt` con estadísticas reales y crear `/llms-full.txt` para GEO
- **Prioridad:** `P1` | **Impacto:** `GEO/SEO` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** [`llms.txt/route.ts`](file:///home/raul/proyecto_empleo/frontend/app/llms.txt/route.ts#L13-L87)
- **Situación actual (Evidencia verificada):** `llms.txt/route.ts` solo consulta el total global de ofertas, `% remoto` (sin filtro de moderación en línea 19!) y las top 8 tecnologías globales (`route_type = 'jobs_sector'`, líneas 21–27). No incluye el resumen por ciudades principales (`Madrid`, `Barcelona`, `Valencia`, `Málaga`, `Sevilla`, `Bilbao`), ni rangos salariales P25/mediana/P75 por tecnología, ni los últimos informes editoriales de tendencias/blog que aumentan enormemente la citabilidad en Perplexity, ChatGPT Search y Google AI Overviews.
- **Propuesta de implementación:**
  1. Añadir filtro de moderación en `totRes` (línea 19).
  2. Incorporar en `llms.txt` una sección `## Ciudades Líderes y Salarios Medios` (desde `seo_category_metrics WHERE route_type = 'city_hub'`) y `## Últimos Informes de Mercado` (últimos 5 posts no tombstoned de `blog_posts` con sus URLs exactas).
  3. Crear ruta hermana `frontend/app/llms-full.txt/route.ts` (`revalidate = 3600`) con tabla Markdown completa de los 26 roles de `PSEO_ROLES` (vacantes activas, P25, mediana, P75 y % remoto) + metodología estadística y licencia de atribución (`CC-BY-4.0 con cita a portalempleoit.com`), referenciada desde `llms.txt` y `robots.ts`.
- **Cómo verificarlo:** `curl -s http://127.0.0.1:3000/llms.txt` y `/llms-full.txt`; comprobar formato Markdown limpio y ausencia total de PII.
- **KPI / Resultado esperado:** Incremento medible de citas y tráfico referral desde ChatGPT Search, Perplexity y AI Overviews.

---

### [M06-012] Corregir salario estructurado y filtros de `trabajos/[sector]/opengraph-image.tsx`
- **Prioridad:** `P1` | **Impacto:** `CTR/SEO` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [`trabajos/[sector]/opengraph-image.tsx`](file:///home/raul/proyecto_empleo/frontend/app/trabajos/[sector]/opengraph-image.tsx#L36-L155), [`trabajos/[sector]/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/trabajos/[sector]/page.tsx#L721-L835)
- **Situación actual (Evidencia verificada):** `trabajos/[sector]/opengraph-image.tsx` (línea 36) selecciona `SELECT salary, location, title, description_snippet FROM jobs WHERE is_active = TRUE`, omitiendo `salary_min`, `salary_max`, `salary_currency` y `moderation_status`. Como consecuencia, `extractAnnualSalaryEur(job, ...)` en la línea 134 devuelve `null` para todas las ofertas cuyo salario solo está en columnas estructuradas, mostrando `"Salario Medio: N/D"` en las tarjetas OpenGraph de Twitter/LinkedIn/WhatsApp. Además, `getJobsData` en `opengraph-image.tsx` ignora `modalidad === 'hibrido'` y omite los casos `fullstack`, `devops-engineer`, `data-analyst`, `scrum-master`, `product-manager`, `qa-engineer`, `ux-designer` y `cpp` que sí existen en `page.tsx` (líneas 742–774).
- **Propuesta de implementación:**
  1. Añadir `salary_min, salary_max, salary_currency` al `SELECT` y el filtro `moderation_status` en `getJobsData`.
  2. Extraer un constructor de cláusula SQL compartida en `lib/sectorParser.ts` (o `lib/sectorQueries.ts`) reutilizado por `page.tsx`, `opengraph-image.tsx` y `empresas/page.tsx` para garantizar 100% paridad de conteos y salarios entre la página y su imagen OG.
- **Cómo verificarlo:** Abrir `/trabajos/fullstack/opengraph-image` y `/trabajos/devops-engineer-hibrido/opengraph-image` y verificar conteo y salario medio coincidentes con la página HTML.
- **KPI / Resultado esperado:** Tarjetas sociales precisas con salario medio real visible (+CTR al compartir enlaces en LinkedIn/X/Telegram).

---

### [M06-013] Diferenciar diseño OpenGraph de `/noticias/[slug]` frente a `/blog/[slug]`
- **Prioridad:** `P3` | **Impacto:** `CTR/UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `UX Polish`
- **Archivos exactos:** [`noticias/[slug]/opengraph-image.tsx`](file:///home/raul/proyecto_empleo/frontend/app/noticias/[slug]/opengraph-image.tsx#L1), [`blog/[slug]/opengraph-image.tsx`](file:///home/raul/proyecto_empleo/frontend/app/blog/[slug]/opengraph-image.tsx#L17-L181)
- **Situación actual (Evidencia verificada):** `noticias/[slug]/opengraph-image.tsx` es una única línea que reexporta directamente `blog/[slug]/opengraph-image.tsx`. Por ello, todas las noticias de tendencias y Google Discover muestran el badge `PORTAL TRABAJO IT · BLOG` y el CTA `Leer Artículo →` en lugar de una identidad de actualidad/informe de datos (`TENDENCIAS IT · ACTUALIDAD`, fecha destacada y visual diferencial).
- **Propuesta de implementación:**
  1. Implementar un componente `Image` propio en `noticias/[slug]/opengraph-image.tsx` (o parametrizar un renderer compartido en `lib/ogRenderer.tsx`) que muestre la etiqueta `INFORME DE MERCADO & TENDENCIAS IT`, el año/mes de actualización y CTA `Ver Informe →`.
  2. Acortar títulos largos (`> 90` chars) con elipsis inteligente y ajustar `fontSize` dinámico (`46px` si `title.length > 65`) para evitar recortes verticales en tarjetas `1200x630`.
- **Cómo verificarlo:** Visualizar `/noticias/tendencias-.../opengraph-image` en navegador y con validador OpenGraph.
- **KPI / Resultado esperado:** Mejor CTR en Google Discover, Telegram y redes sociales al distinguir informes de tendencias de guías evergreen.

---

### [M06-014] Cargar fuente tipográfica y filtrar moderación en `app/opengraph-image.tsx`
- **Prioridad:** `P3` | **Impacto:** `Rendimiento` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [`app/opengraph-image.tsx`](file:///home/raul/proyecto_empleo/frontend/app/opengraph-image.tsx#L13-L44), [`blog/[slug]/opengraph-image.tsx`](file:///home/raul/proyecto_empleo/frontend/app/blog/[slug]/opengraph-image.tsx#L35-L40)
- **Situación actual (Evidencia verificada):** `app/opengraph-image.tsx` (línea 16) ejecuta `SELECT COUNT(*) FROM jobs WHERE is_active = TRUE` sin filtrar `moderation_status`, contando ofertas pendientes/rechazadas en la insignia pública de la imagen OG principal. Además, los tres generadores `opengraph-image.tsx` (raíz, blog, trabajos) declaran `fontFamily: 'sans-serif'` sin pasar `fonts: [...]` a `new ImageResponse(...)`, lo que hace que Satori use la fuente fallback genérica Noto/DejaVu y emojis que pueden no renderizarse de forma uniforme en Linux sin fuentes locales cargadas.
- **Propuesta de implementación:**
  1. Añadir el filtro `moderation_status` en `getJobsCount()` de `app/opengraph-image.tsx`.
  2. Cargar localmente el archivo `.ttf`/`.woff` de `Plus Jakarta Sans` o `Inter` (desde `public/fonts/` o `node_modules/@fontsource/...` mediante `fs.readFile` una sola vez a nivel de módulo) y pasarlo en el objeto `options.fonts` de `ImageResponse`, sustituyendo emojis dependientes del sistema por formas/iconos SVG inline compatibles con Satori.
- **Cómo verificarlo:** Generar `/opengraph-image` en local y comprobar tipografía consistente y cero errores de fuentes en logs de PM2.
- **KPI / Resultado esperado:** Renderizado visual consistente en `ecosierraserver` y cifra de vacantes alineada al 100% con la Home.

---

### [M06-015] Sustituir año `[2026]` hardcoded por año dinámico en >15 rutas pSEO/editoriales
- **Prioridad:** `P2` | **Impacto:** `SEO/CTR` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [`trabajo-madrid/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/trabajo-madrid/page.tsx#L19-L21), [`trabajo-barcelona/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/trabajo-barcelona/page.tsx#L19-L21), [`ca/trabajo-barcelona/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/ca/trabajo-barcelona/page.tsx#L13), [`eu/trabajo-bilbao/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/eu/trabajo-bilbao/page.tsx#L13), [`RemoteCountryLandingPage.tsx`](file:///home/raul/proyecto_empleo/frontend/components/RemoteCountryLandingPage.tsx#L96-L99), [`trabajo-remoto/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/trabajo-remoto/page.tsx#L88), [`trabajos/informatica-tecnologia/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/trabajos/informatica-tecnologia/page.tsx#L28), [`trabajos/ingles-requerido/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/trabajos/ingles-requerido/page.tsx#L86), [`trabajos/empresas-internacionales/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/trabajos/empresas-internacionales/page.tsx#L83), [`empleadores/[sector]/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/empleadores/[sector]/page.tsx#L242-L245), [`trabajos/[sector]/empresas/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/trabajos/[sector]/empresas/page.tsx#L410-L413), [`empresas-remotas/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/empresas-remotas/page.tsx#L14-L20), [`alertas-mercado/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/alertas-mercado/page.tsx#L14-L20), [`eventos-it/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/eventos-it/page.tsx#L9-L15), [`blog/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/blog/page.tsx#L79), [`recursos/guia-salarios-it/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/recursos/guia-salarios-it/page.tsx#L21-L50)
- **Situación actual (Evidencia verificada):** Mientras `trabajos/[sector]`, `primer-empleo-it/[tech]` y `lib/blog.ts` ya calculan el año dinámicamente (`new Date().getFullYear()`), al menos 16 páginas pSEO y editoriales (incluidas las 7 ciudades `trabajo-*`, `ca/trabajo-barcelona`, `eu/trabajo-bilbao`, los 8 países remotos vía `RemoteCountryLandingPage`, `trabajo-remoto`, `empleadores`, `empresas-remotas`, `alertas-mercado`, `eventos-it`, `blog/page.tsx` y `guia-salarios-it`) tienen `[2026]` o `2026` escrito como literal estático en `metadata` o JSX. En enero de 2027 todas quedarán automáticamente desfasadas en las SERP.
- **Propuesta de implementación:**
  1. Reemplazar los literales `[2026]` / `2026` en `metadata` (convirtiendo `export const metadata` estático a `export async function generateMetadata()` donde corresponda) y en encabezados JSX por `const currentYear = new Date().getFullYear()`.
  2. Mantener estáticos únicamente los textos históricos de ediciones concretas (`NEWSLETTER_EDITIONS`, eventos específicos de 2026 cuando sean archivo histórico).
- **Cómo verificarlo:** `grep -rnE "\b2026\b" frontend/app/ frontend/components/` sobre el bloque asignado y validar que solo permanecen fechas históricas explícitas.
- **KPI / Resultado esperado:** Frescura perpetua en títulos SERP sin mantenimiento manual anual y prevención de caída de CTR por cambio de año.

---

### [M06-016] Ajustar longitud y evitar sufijos redundantes en `<title>` de blog y newsletter
- **Prioridad:** `P2` | **Impacto:** `CTR/SEO` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [`blog/[slug]/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/blog/[slug]/page.tsx#L35-L37), [`newsletter/archivo/[slug]/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/newsletter/archivo/[slug]/page.tsx#L31-L33)
- **Situación actual (Evidencia verificada):** En `blog/[slug]/page.tsx` (línea 36), el título se construye como `` `${post.title} — Blog` `` y en `newsletter/archivo/[slug]/page.tsx` (línea 32) como `` `${edition.title} · Archivo Newsletter` ``. Como los títulos de artículos y boletines ya tienen entre 55 y 90 caracteres (ej. `"Cómo crear un portafolio técnico en GitHub que impresione a los reclutadores en 2026"` = 84 chars), al añadir el sufijo editorial más el `title.template` global (`| Portal Trabajo IT`) se supera sistemáticamente el límite visual de 60 caracteres (~580px) en Google, truncando el final y reduciendo el CTR.
- **Propuesta de implementación:**
  1. Eliminar el sufijo redundante `— Blog` / `· Archivo Newsletter` cuando `post.title.length > 48` (o usar `seoTitle` dedicado acotado a `<= 58` caracteres en `BlogPost` / `NewsletterEdition`).
  2. Asegurar en `newsletter/archivo/[slug]` que `openGraph.title` y `twitter` usen la versión limpia sin truncado innecesario.
- **Cómo verificarlo:** Revisar longitud de `<title>` renderizado en los artículos de `STATIC_BLOG_POSTS` y `NEWSLETTER_EDITIONS`.
- **KPI / Resultado esperado:** Títulos SERP legibles sin truncado prematuro y mejora estimada del +5–10% en CTR orgánico editorial.

---

### [M06-017] Resolver canibalización triple entre `/trabajo-[ciudad]`, `/empleo-tech/[ciudad]` y `/trabajos/*-en-*`
- **Prioridad:** `P0` | **Impacto:** `SEO/Calidad Datos` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [`empleo-tech/[ciudad]/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/empleo-tech/[ciudad]/page.tsx#L48-L177), [`CityLandingPage.tsx`](file:///home/raul/proyecto_empleo/frontend/components/CityLandingPage.tsx#L22-L174), [`trabajo-madrid/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/trabajo-madrid/page.tsx#L12-L59)
- **Situación actual (Evidencia verificada):** Existen tres familias de URLs indexables atacando exactamente las 7 mismas ciudades (`madrid`, `barcelona`, `valencia`, `sevilla`, `malaga`, `bilbao`, `zaragoza`):
  1. `/trabajo-madrid` (`CityLandingPage.tsx`, presente en `sitemaps/cities.xml`).
  2. `/empleo-tech/madrid` (`empleo-tech/[ciudad]/page.tsx`, ni siquiera en `sitemaps/cities.xml`, con bugs graves: líneas 88, 111, 135, 145 usan `location LIKE '%Madrid%'` case-sensitive en lugar de `ILIKE` —aunque MySQL sea ci por collation, el wrapper/lógica diverge—, líneas 95–109 carecen de filtro `moderation_status`, y el bloque `catch` líneas 160–173 devuelve **datos falsos inventados**: `count: 150`, `React: 45, Java: 35, TypeScript: 28`, `companies: ['Softtek', 'Indra', 'Capgemini']`!).
  3. `/trabajos/informatica-tecnologia-en-madrid` (`trabajos/[sector]/page.tsx`).
- **Propuesta de implementación:**
  1. Consolidar la autoridad de cada hub de ciudad en `/trabajo-[ciudad]` (`CityLandingPage.tsx`), incorporando en ella el bloque de demanda por tecnología de `empleo-tech/[ciudad]` (conectado a datos reales filtrados).
  2. Convertir `/empleo-tech/[ciudad]` (las 7 ciudades) en `permanentRedirect('/trabajo-' + ciudad)` (308/301) o fijar `canonical` hacia `/trabajo-[ciudad]` y `noindex` si se mantiene por compatibilidad; y eliminar inmediatamente el `catch` con datos sintéticos (`count: 150`, `Softtek/Indra/Capgemini`).
  3. En `/trabajos/informatica-tecnologia-en-[ciudad]`, evaluar `canonical` o `redirect` hacia `/trabajo-[ciudad]` para eliminar la tercera pata de canibalización, manteniendo indexables solo combinaciones específicas `/trabajos/[tecnologia]-en-[ciudad]` (ej. `/trabajos/react-en-madrid`).
- **Cómo verificarlo:** Comprobar redirección `308`/`301` de `/empleo-tech/madrid` → `/trabajo-madrid` y verificar ausencia de strings `Softtek` o `150` en `empleo-tech/[ciudad]/page.tsx`.
- **KPI / Resultado esperado:** Concentración de señales y PageRank en 1 único hub canónico por ciudad, eliminando canibalización y datos falsos.

---

### [M06-018] Eliminar `getFallbackJobs` y añadir filtro de moderación en `trabajos/[sector]`
- **Prioridad:** `P0` | **Impacto:** `SEO/Calidad Datos` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [`trabajos/[sector]/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/trabajos/[sector]/page.tsx#L430-L433), [`trabajos/[sector]/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/trabajos/[sector]/page.tsx#L721-L868), [`trabajos/[sector]/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/trabajos/[sector]/page.tsx#L1051-L1231)
- **Situación actual (Evidencia verificada):** Aunque `SEO-018` marcó resuelta la problemática de fallback sintético, en `trabajos/[sector]/page.tsx`:
  - `getJobsCount` (línea 430) y `getJobs` (línea 721) **no filtran** `moderation_status` (`pending_ai`, `flagged_ai`, `manual_rejected`).
  - Líneas 1055–1060 siguen ejecutando `getFallbackJobs(...)` cuando `jobs.length === 0`. Esos trabajos de relleno (de otras ciudades o de `informatica-tecnologia` general) se asignan a `jobs`, alimentando luego `calculateStats(jobs)`, `itemListJsonLd` (líneas 1198–1210) y `occupationSchema.estimatedSalary` (líneas 1217–1224)! Por tanto, una página sin ofertas de Rust en Zaragoza emite JSON-LD `ItemList` y salario de ofertas generales de Python/Java.
- **Propuesta de implementación:**
  1. Añadir `AND (moderation_status IS NULL OR moderation_status NOT IN ('pending_ai','flagged_ai','manual_rejected'))` en `getJobsCount` y `getJobs`.
  2. Mantener `jobs = []` para las estadísticas (`calculateStats`), `itemListJsonLd` y `occupationSchema` cuando `totalCount === 0` (no emitir `ItemList` con ofertas ajenas ni `estimatedSalary` de otra tecnología).
  3. Mostrar las sugerencias alternativas (`getFallbackJobs`) únicamente en un bloque visual separado `"Ofertas relacionadas en remoto o España"` marcado claramente y sin contaminar los metadatos/JSON-LD principales, o redirigir con `noindex` hacia la categoría padre.
- **Cómo verificarlo:** Consultar una ruta con 0 resultados (ej. `/trabajos/rust-en-zaragoza`) y verificar que `ItemList` no incluye ofertas de otras tecnologías y tiene `noindex`.
- **KPI / Resultado esperado:** Integridad total entre datos visibles, Schema.org y relevancia semántica de las landings pSEO.

---

### [M06-019] Suprimir salarios ficticios hardcoded (`38.500€`/`48.000€`/`44.500€`/`42.000€`) en pSEO
- **Prioridad:** `P0` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [`CityLandingPage.tsx`](file:///home/raul/proyecto_empleo/frontend/components/CityLandingPage.tsx#L325), [`RemoteCountryLandingPage.tsx`](file:///home/raul/proyecto_empleo/frontend/components/RemoteCountryLandingPage.tsx#L196), [`empresas-remotas/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/empresas-remotas/page.tsx#L204), [`trabajo-remoto/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/trabajo-remoto/page.tsx#L204), [`primer-empleo-it/[tech]/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/primer-empleo-it/[tech]/page.tsx#L107)
- **Situación actual (Evidencia verificada):** Cinco componentes/páginas pSEO muestran cifras salariales fijas inventadas cuando no existe muestra real en BD:
  - `CityLandingPage.tsx` L325: `stats.avgSalary ? ... : '38.500€'`
  - `RemoteCountryLandingPage.tsx` L196: `stats.avgSalary ? ... : '48.000€'`
  - `empresas-remotas/page.tsx` L204: `<p ...>44.500 €</p>` (siempre fijo, ni siquiera calcula media de las empresas!)
  - `trabajo-remoto/page.tsx` L204: `stats.avgSalary ? ... : '42.000€'`
  - `primer-empleo-it/[tech]/page.tsx` L107: `data.avgSalary ? ... : '22.000€ - 28.000€'` (y L75 en FAQ JSON-LD).
  Esto contradice la propia promesa de transparencia del portal (`/faq`: *"sin inventar ni estimar salarios"*) y daña el E-E-A-T ante Google y usuarios.
- **Propuesta de implementación:**
  1. En `empresas-remotas/page.tsx`, calcular el promedio real ponderado usando los salarios extraídos en `getRemoteCompanies()` (con `extractAnnualSalaryEur`) o mostrar `N/D` si la muestra es `< 3`.
  2. En las otras 4 vistas, reemplazar los literales `'38.500€'`, `'48.000€'`, `'42.000€'` y `'22.000€ - 28.000€'` por `'N/D'` (o `'Según oferta'`) junto con un enlace a `/salarios` (`"Consultar bandas en Calculadora Salarial →"`), y ajustar los queries de salario usando `extractAnnualSalaryEur` (con conversión FX USD/GBP) en lugar de `AVG((salary_min + salary_max)/2)` sin moneda.
- **Cómo verificarlo:** `grep -rnE "38\.500|48\.000|44\.500|42\.000|22\.000€ - 28\.000" frontend/` y verificar respuesta `N/D` cuando la muestra es nula.
- **KPI / Resultado esperado:** 100% veracidad estadística en métricas salariales públicas y mayor confianza E-E-A-T.

---

### [M06-020] Unificar filtro `moderation_status` y empresas anónimas en 11 landings pSEO
- **Prioridad:** `P1` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [`CityLandingPage.tsx`](file:///home/raul/proyecto_empleo/frontend/components/CityLandingPage.tsx#L28-L65), [`RemoteCountryLandingPage.tsx`](file:///home/raul/proyecto_empleo/frontend/components/RemoteCountryLandingPage.tsx#L26-L66), [`trabajo-remoto/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/trabajo-remoto/page.tsx#L23-L61), [`trabajo-freelance-it/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/trabajo-freelance-it/page.tsx#L23-L35), [`trabajo-media-jornada-it/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/trabajo-media-jornada-it/page.tsx#L23-L35), [`practicas-informatica/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/practicas-informatica/page.tsx#L42-L55), [`trabajos/ingles-requerido/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/trabajos/ingles-requerido/page.tsx#L30-L72), [`trabajos/empresas-internacionales/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/trabajos/empresas-internacionales/page.tsx#L31-L69), [`empleadores/[sector]/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/empleadores/[sector]/page.tsx#L161-L167), [`trabajos/[sector]/empresas/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/trabajos/[sector]/empresas/page.tsx#L266-L270), [`empleo-tech/[ciudad]/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/empleo-tech/[ciudad]/page.tsx#L53-L149)
- **Situación actual (Evidencia verificada):** Todas estas 11 rutas ejecutan `SELECT ... FROM jobs WHERE is_active = TRUE` sin el predicado `(moderation_status IS NULL OR moderation_status NOT IN ('pending_ai','flagged_ai','manual_rejected'))`, permitiendo que ofertas en cuarentena anti-spam/baja calidad o rechazadas manualmente aparezcan en landings SEO públicas. Adicionalmente, `empleadores/[sector]` y `trabajos/[sector]/empresas` solo filtran `company != 'Desconocida'`, dejando pasar `Confidencial`, `Confidential`, `Startup`, `Empresa`, `N/A`, etc.
- **Propuesta de implementación:**
  1. Centralizar en `lib/constants.ts` (o `lib/sqlUtils.ts`) las constantes SQL compartidas `ACTIVE_MODERATED_JOBS_SQL` y `EXCLUDED_ANONYMOUS_COMPANIES_SQL`.
  2. Aplicar ambas constantes en las consultas de listado, conteo y agregación de estas 11 páginas/componentes (y evitar `SELECT *` en `practicas-informatica`, `trabajo-freelance-it` y `trabajo-media-jornada-it`, seleccionando únicamente las columnas requeridas por `JobCard`).
- **Cómo verificarlo:** Insertar o localizar en entorno de staging una oferta con `moderation_status = 'flagged_ai'` y `company = 'Confidencial'` y comprobar que no se renderiza en ninguna de las 11 rutas.
- **KPI / Resultado esperado:** Cero exposición pública de ofertas rechazadas/spam y menor transferencia de datos MySQL→Next.js al eliminar `SELECT *`.

---

## Detalle de Mejoras (`M06-021`..`M06-035`)

### [M06-021] Añadir `noindex` dinámico y retirar relleno impropio en landings verticales
- **Prioridad:** `P1` | **Impacto:** `SEO` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [`practicas-informatica/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/practicas-informatica/page.tsx#L12-L64), [`trabajo-freelance-it/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/trabajo-freelance-it/page.tsx#L12-L43), [`trabajo-media-jornada-it/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/trabajo-media-jornada-it/page.tsx#L12-L43), [`trabajos/ingles-requerido/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/trabajos/ingles-requerido/page.tsx#L54-L119), [`trabajos/empresas-internacionales/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/trabajos/empresas-internacionales/page.tsx#L50-L116)
- **Situación actual (Evidencia verificada):** Las páginas `practicas-informatica`, `trabajo-freelance-it` y `trabajo-media-jornada-it` exportan `export const metadata: Metadata` estático sin `robots: { index: count >= 3 }` (o `>= 5`). Si en un ciclo de expiración hay 0 vacantes de media jornada o prácticas, Google sigue indexando la página con mensaje `"No hay ofertas activas ahora mismo"`. Por su parte, `ingles-requerido` (líneas 55–74) y `empresas-internacionales` (líneas 51–71) rellenan con ofertas genéricas hasta completar 30 resultados cuando hay `< 12` ofertas reales que cumplen el criterio, mezclando en `ItemList` JSON-LD ofertas que no requieren inglés o no son internacionales.
- **Propuesta de implementación:**
  1. Convertir `metadata` estática en `generateMetadata()` en las cinco páginas y aplicar `robots: { index: count >= 3, follow: true }` (o `>= 5` en las estrictamente transaccionales).
  2. En `ingles-requerido` y `empresas-internacionales`, usar un `getFallback` separado solo para un bloque visual auxiliar `"Otras ofertas IT en remoto"`, sin mezclarlas en el `ItemList` principal ni en el conteo mostrado del badge (`{jobs.length} ofertas`).
- **Cómo verificarlo:** Probar en local con 0 ofertas de media jornada y verificar `<meta name="robots" content="noindex, follow">` en el HTML devuelto.
- **KPI / Resultado esperado:** Cero indexación de páginas verticales vacías ("soft-404") y mejora de la relevancia temática en `ItemList`.

---

### [M06-022] Validar slugs conocidos y aplicar `noindex` / `404` en `empleadores/[sector]`
- **Prioridad:** `P1` | **Impacto:** `SEO` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [`empleadores/[sector]/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/empleadores/[sector]/page.tsx#L228-L282)
- **Situación actual (Evidencia verificada):** A diferencia de `trabajos/[sector]/page.tsx` (que valida contra `KNOWN_SECTOR_SLUGS` y devuelve `notFound()`), `empleadores/[sector]/page.tsx` acepta cualquier string en `[sector]` (`params: { sector }`), ejecuta `getCompaniesBySector` con `title ILIKE '%${tec}%'` (línea 189) y devuelve HTTP `200 OK` indexable incluso cuando `companies.length === 0` o el slug es inválido/spam (`/empleadores/asdf1234`), sin `noindex` ni `notFound()`.
- **Propuesta de implementación:**
  1. Validar `tec` y `ciudad` contra `KNOWN_SECTOR_SLUGS` / `categoryMap` y ciudades conocidas usando `parseSectorSlug`; si no es válido, llamar a `notFound()` en `EmpleadoresPage` y devolver `robots: { index: false, follow: false }` en `generateMetadata()`.
  2. Si el slug es válido pero `companies.length < 3`, establecer `robots: { index: false, follow: true }` para evitar indexar rankings de 0–2 empresas.
- **Cómo verificarlo:** `curl -I http://127.0.0.1:3000/empleadores/slug-invalido-xyz` debe responder `404`, y una combinación válida sin datos debe incluir `noindex`.
- **KPI / Resultado esperado:** Eliminación total de soft-404 indexables en `/empleadores/*`.

---

### [M06-023] Migrar `trabajo-remoto` e `informatica-tecnologia` de `force-dynamic` a ISR y validar links
- **Prioridad:** `P1` | **Impacto:** `Rendimiento/SEO` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [`trabajo-remoto/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/trabajo-remoto/page.tsx#L11-L76), [`trabajo-remoto/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/trabajo-remoto/page.tsx#L225-L246), [`trabajos/informatica-tecnologia/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/trabajos/informatica-tecnologia/page.tsx#L16-L92)
- **Situación actual (Evidencia verificada):** Tanto `trabajo-remoto/page.tsx` (línea 11) como `trabajos/informatica-tecnologia/page.tsx` (línea 16) mantienen `export const dynamic = 'force-dynamic'`. Cada petición de usuario o crawler ejecuta 2–3 consultas SQL completas (`COUNT(*)`, `AVG`, `ILIKE '%...%'` sobre `jobs`) directamente contra MySQL en un servidor `i3-7100` (2C/4T). Además, `trabajo-remoto/page.tsx` (líneas 225–234) hardcodea 8 enlaces hacia `/trabajos/*-remoto` (incluido `devops-engineer-remoto`) sin comprobar con `getIndexableSectorSlugsSet` si tienen >= 5 vacantes activas.
- **Propuesta de implementación:**
  1. En `trabajo-remoto/page.tsx`, usar `getIndexableSectorSlugsSet` para filtrar los 8 enlaces de tecnologías remotas y reemplazar el `force-dynamic` global por caché Redis de 900s (por número de página) o ISR `revalidate = 900` cuando no hay parámetros dinámicos.
  2. En `trabajos/informatica-tecnologia/page.tsx`, cachear en Redis (`TTL 600s`) el listado por defecto (`scope=espana`, sin `q` ni `ubicacion`, `page=1`) que recibe >80% del tráfico orgánico y de bots.
- **Cómo verificarlo:** Medir TTFB de `/trabajo-remoto` y `/trabajos/informatica-tecnologia` en 2 peticiones consecutivas y comprobar hit de caché / ausencia de enlaces `noindex`.
- **KPI / Resultado esperado:** Reducción de TTFB de ~250–400ms a <40ms en cache hit y menor presión CPU/I/O en MySQL.

---

### [M06-024] Filtrar enlaces tecnológicos por ciudad en `CityLandingPage.tsx` con `getIndexableSectorSlugsSet`
- **Prioridad:** `P1` | **Impacto:** `SEO` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [`CityLandingPage.tsx`](file:///home/raul/proyecto_empleo/frontend/components/CityLandingPage.tsx#L360-L384)
- **Situación actual (Evidencia verificada):** `CityLandingPage.tsx` (líneas 361–383) renderiza en todas las ciudades (`Madrid`, `Barcelona`, `Valencia`, `Málaga`, `Sevilla`, `Bilbao`, `Zaragoza`) la misma rejilla fija de 8 enlaces `/trabajos/${tech.slug}-en-${citySlug}` (`react`, `node`, `python`, `typescript`, `java`, `devops`, `backend`, `frontend`). En ciudades con menor volumen como Zaragoza, Bilbao o Málaga, varias de esas combinaciones tienen `< 5` ofertas y sirven `noindex`, desperdiciando autoridad interna y presupuesto de rastreo.
- **Propuesta de implementación:**
  1. Invocar `await getIndexableSectorSlugsSet(techs.map(t => `${t.slug}-en-${citySlug}`))` dentro de `CityLandingPage` (igual que ya hace `trabajos/[sector]/page.tsx`).
  2. Renderizar únicamente los enlaces presentes en `indexableSet` (si `indexableSet` tiene resultados), o enlazar al nivel nacional `/trabajos/${tech.slug}` cuando una tecnología no alcance el mínimo en esa ciudad.
- **Cómo verificarlo:** Visitar `/trabajo-zaragoza` y comprobar que todos los enlaces de tecnologías locales resuelven a páginas con `index` (`>= 5` ofertas).
- **KPI / Resultado esperado:** Concentración de PageRank interno exclusivamente en URLs ciudad+tecnología indexables.

---

### [M06-025] Evitar falsos positivos en `title ILIKE '%go%'`/`'%rust%'` usando límites de palabra y `skills_json`
- **Prioridad:** `P1` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Optimización`
- **Archivos exactos:** [`trabajos/[sector]/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/trabajos/[sector]/page.tsx#L483-L487), [`trabajos/[sector]/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/trabajos/[sector]/page.tsx#L774-L778)
- **Situación actual (Evidencia verificada):** En `trabajos/[sector]/page.tsx`, cuando `tec` no está en el `if/else` manual (por ejemplo `go`, `rust`, `scala`, `sql`, `java`, `aws`), tanto `getJobsCount` (línea 484) como `getJobs` (línea 775) ejecutan `title ILIKE '%${tec}%'`. Esto provoca falsos positivos severos:
  - `/trabajos/go` captura `"Go-to-Market"`, `"Django"`, `"Google Cloud"`, `"Cargo"`, `"Código"`, `"Senior Algorithm"`!
  - `/trabajos/java` captura `"JavaScript"` (si alguien consulta solo `java`, `%java%` incluye `javascript`!).
  - `/trabajos/rust` puede capturar `"Trusted"` / `"Infrastructure"`!
- **Propuesta de implementación:**
  1. Añadir reglas explícitas para slugs cortos/ambiguos en el constructor SQL compartido:
     - `go`: `REGEXP '\\b(go|golang)\\b'` (MySQL 8 `REGEXP_LIKE(title, '\\b(go|golang)\\b', 'i')`) o consultar `JSON_CONTAINS(skills_json, '"Go"')`.
     - `java`: `(title REGEXP '\\bjava\\b' AND title NOT LIKE '%javascript%')` o `skills_json`.
     - `rust`, `sql`, `aws`, `php`, `ruby`: usar `REGEXP_LIKE(..., '\\b<term>\\b', 'i')` o índice/columna `skills_json` ya poblada por `enricher`.
  2. Mantener el mismo criterio en `build_seo_metrics.py` para que `seo_category_metrics` y la página coincidan al 100%.
- **Cómo verificarlo:** Probar `/trabajos/go` y `/trabajos/java` en producción/staging y verificar que no aparecen ofertas de `"Google"`, `"Django"` ni `"JavaScript"` puro.
- **KPI / Resultado esperado:** Relevancia >98% en landings de lenguajes con nombre corto (`Go`, `Java`, `Rust`, `SQL`, `AWS`).

---

### [M06-026] Reducir de 4 a 2 queries en `pseoMatrix.ts` y validar destino de enlaces cruzados
- **Prioridad:** `P1` | **Impacto:** `Rendimiento/SEO` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [`lib/pseoMatrix.ts`](file:///home/raul/proyecto_empleo/frontend/lib/pseoMatrix.ts#L80-L153), [`primer-empleo-it/[tech]/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/primer-empleo-it/[tech]/page.tsx#L142-L155)
- **Situación actual (Evidencia verificada):** `queryPseoMatrix` en `lib/pseoMatrix.ts` (líneas 91–96) lanza 4 queries paralelas por cada renderizado (`jobsSql`, `countSql`, `statsSql` de 400 filas + `getProgrammaticMarketInsights`), pudiendo unificarse `countSql` y `statsSql` o usar `COUNT(*) OVER()` / `seo_category_metrics`. Además:
  - En `mode === 'salary_guide'` (línea 138), `isIndexable` devuelve `true` si `totalCount >= 5` aunque `salaries.length < 5` (guías salariales con <5 datos salariales reales).
  - En `primer-empleo-it/[tech]/page.tsx` (líneas 142–155), los enlaces cruzados hacia `/empresas-remotas/${data.slug}`, `/salarios/${data.slug}` y `/cuanto-gana-un-${data.slug}-en-espana` se muestran incondicionalmente aunque esas URLs destino sean `noindex` o no alcancen el umbral.
- **Propuesta de implementación:**
  1. Eliminar `countSql` sustituyendo por una query agregada o `SQL_CALC` / `COUNT(*) OVER()` en `statsSql`, reduciendo de 4 a 3 (o 2 si `insights` ya cubre `salary_guide`) queries por request.
  2. Exigir en `salary_guide` que `salaries.length >= 5 || (insights?.salarySampleCount ?? 0) >= 5` para `isIndexable = true`.
  3. Consultar `getIndexableSectorSlugsSet` / `seo_category_metrics` en `primer-empleo-it/[tech]` antes de renderizar los botones hacia `/empresas-remotas/${slug}` y `/salarios/${slug}`.
- **Cómo verificarlo:** Medir queries por request en `primer-empleo-it/rust` y confirmar que no enlaza a `/empresas-remotas/rust` si tiene `noindex`.
- **KPI / Resultado esperado:** -25% de carga SQL en matriz pSEO y cero enlaces internos hacia landings salariales/remotas sin masa crítica.

---

### [M06-027] Eliminar duplicación de `parseSector` consolidando `lib/sectorParser.ts`
- **Prioridad:** `P3` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Refactor`
- **Archivos exactos:** [`trabajos/[sector]/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/trabajos/[sector]/page.tsx#L73-L415), [`trabajos/[sector]/empresas/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/trabajos/[sector]/empresas/page.tsx#L24-L250), [`empleadores/[sector]/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/empleadores/[sector]/page.tsx#L25-L152), [`lib/sectorParser.ts`](file:///home/raul/proyecto_empleo/frontend/lib/sectorParser.ts#L1-L120)
- **Situación actual (Evidencia verificada):** Aunque ya existe `frontend/lib/sectorParser.ts` (usado por `opengraph-image.tsx`), tanto `trabajos/[sector]/page.tsx` (que lo importa pero solo usa `KNOWN_SECTOR_SLUGS` y `parseSectorSlug` en `generateMetadata`/`SectorPage`, manteniendo duplicados `categoryMap`, `displayNameMap`, `displayNameMapEn`, `EXPERIENCE_SUFFIXES`, `CONTRACT_TYPES` y una función local `parseSector` muerta en L333!), como `trabajos/[sector]/empresas/page.tsx` y `empleadores/[sector]/page.tsx` mantienen copias independientes ya desincronizadas (p. ej. `empresas/page.tsx` omite `mid`, `linux`, `azure`, `gcp`, `cpp` y usa regex `k?` sin `\b`).
- **Propuesta de implementación:**
  1. Mover `SECTOR_DISPLAY_NAME_MAP_EN` y un único builder `buildSectorWhereClause(...)` parametrizado a `lib/sectorParser.ts`.
  2. Eliminar las copias locales de `categoryMap`, `displayNameMap`, `EXPERIENCE_SUFFIXES`, `CONTRACT_TYPES` y `parseSector` en `trabajos/[sector]/page.tsx`, `trabajos/[sector]/empresas/page.tsx` y `empleadores/[sector]/page.tsx`.
- **Cómo verificarlo:** `npm run build` en `frontend/` y tests unitarios sobre `parseSectorSlug` cubriendo `salario-mas-de-40k`, `-mid-`, `-hibrido-en-madrid` y `cpp`.
- **KPI / Resultado esperado:** Cero divergencias entre rutas `/trabajos/[sector]`, `/empresas` y `/empleadores` y reducción de ~400 líneas duplicadas.

---

### [M06-028] Añadir paginación/enlaces "ver más" en verticales pSEO y filtrar `generateStaticParams`
- **Prioridad:** `P2` | **Impacto:** `UX/SEO` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [`trabajos/[sector]/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/trabajos/[sector]/page.tsx#L1527-L1555), [`primer-empleo-it/[tech]/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/primer-empleo-it/[tech]/page.tsx#L16-L43), [`trabajo-freelance-it/[rol]/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/trabajo-freelance-it/[rol]/page.tsx#L16-L42), [`empresas-remotas/[tech]/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/empresas-remotas/[tech]/page.tsx#L17-L38)
- **Situación actual (Evidencia verificada):** En `trabajos/[sector]/page.tsx` (líneas 1527–1555), `generateStaticParams` pre-genera ciegamente `12 * (1 + 3 + 3) = 84` rutas en build time sin consultar `seo_category_metrics`, incluyendo combinaciones con `< 5` ofertas (`noindex`) como `kubernetes-sin-experiencia` o `flutter-junior-en-barcelona`. Por otro lado, `primer-empleo-it/[tech]`, `trabajo-freelance-it/[rol]` y `empresas-remotas/[tech]` muestran hasta 24 ofertas (`LIMIT 24` en `pseoMatrix.ts`) sin paginación ni botón "Ver todas las N ofertas", dejando inaccesible el resto de vacantes cuando `totalCount > 24`.
- **Propuesta de implementación:**
  1. En `trabajos/[sector]/page.tsx` (`generateStaticParams`), consultar `seo_category_metrics WHERE route_type = 'jobs_sector' AND active_count >= 5 ORDER BY active_count DESC LIMIT 60` (con fallback a las 12 base si falla BD en build).
  2. En `primer-empleo-it/[tech]`, `trabajo-freelance-it/[rol]` y `empresas-remotas/[tech]`, añadir paginación `?page=2` (con `noindex, follow` en página 2+ y `rel="prev"`/`"next"`) o un enlace directo hacia `/trabajos/${slug}-junior` / `/?q=...` cuando `totalCount > 24`.
- **Cómo verificarlo:** Revisar output de `next build` viendo solo rutas indexables pre-renderizadas, y verificar botón `"Ver más"` cuando `totalCount > 24`.
- **KPI / Resultado esperado:** Builds más rápidos y mejor descubrimiento de vacantes de cola larga para usuarios y crawlers.

---

### [M06-029] Añadir `noindex, follow` en facetas `?q=`/`?ubicacion=`/`?scope=` de `informatica-tecnologia`
- **Prioridad:** `P2` | **Impacto:** `SEO` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [`trabajos/informatica-tecnologia/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/trabajos/informatica-tecnologia/page.tsx#L22-L45)
- **Situación actual (Evidencia verificada):** `trabajos/informatica-tecnologia/page.tsx` (líneas 22–45) únicamente asigna `robots: { index: false, follow: true }` cuando `isPaged` (`page > 1`). Si un usuario o bot enlaza una URL con parámetros `?q=`, `?ubicacion=`, `?location=` o `?scope=global`, Next.js genera `<meta name="robots" content="index, follow">` (aunque `canonical` apunte a `/trabajos/informatica-tecnologia`), dependiendo únicamente de `robots.ts` para bloquear su rastreo.
- **Propuesta de implementación:**
  1. Leer `q`, `ubicacion`, `location` y `scope` en `generateMetadata`.
  2. Establecer `robots: { index: false, follow: true }` siempre que exista cualquier filtro activo (`Boolean(q || ubicacion || location || (scope && scope !== 'espana') || isPaged)`).
- **Cómo verificarlo:** `curl -s "http://127.0.0.1:3000/trabajos/informatica-tecnologia?scope=global" | grep -i robots` debe mostrar `noindex`.
- **KPI / Resultado esperado:** Defensa en profundidad contra indexación de combinaciones de filtros infinitas.

---

### [M06-030] Extender `seoInsights.ts` a `city_hub`, `salary` y `remote_companies` desde `seo_category_metrics`
- **Prioridad:** `P2` | **Impacto:** `Rendimiento` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [`lib/seoInsights.ts`](file:///home/raul/proyecto_empleo/frontend/lib/seoInsights.ts#L22-L91)
- **Situación actual (Evidencia verificada):** `lib/seoInsights.ts` solo consulta `WHERE route_type = 'jobs_sector'` (línea 26), a pesar de que `seo_category_metrics` ya almacena métricas precalculadas para `city_hub` (usado en `sitemaps/cities.xml`) y `salary` (usado en `sitemaps/salaries.xml`). Como resultado, `CityLandingPage.tsx`, `RemoteCountryLandingPage.tsx` y `llms.txt` ejecutan agregaciones `COUNT(*)` / `AVG(...)` sobre la tabla `jobs` completa en vez de leer la tabla de rollups.
- **Propuesta de implementación:**
  1. Añadir `getCityHubInsights(citySlug: string)` y `getAllCityHubsInsights()` en `lib/seoInsights.ts` consultando `route_type = 'city_hub'` (con fallback a cálculo en vivo si la fila no existe).
  2. Cachear brevemente en memoria/Redis (`600s`) las lecturas de `getIndexableSectorSlugsSet` cuando recibe arrays recurrentes (p. ej. las 8 tecnologías de `CityLandingPage`).
- **Cómo verificarlo:** Medir reducción de consultas agregadas en `CityLandingPage` y comprobar paridad de totales con `seo_category_metrics`.
- **KPI / Resultado esperado:** Menor latencia SSR/ISR en hubs de ciudades y mayor aprovechamiento del rollup `build_seo_metrics.py`.

---

### [M06-031] Corregir contradicción `canonical` vs `hreflang=en` en las 6 rutas de `/recursos`
- **Prioridad:** `P0` | **Impacto:** `SEO` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [`recursos/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/recursos/page.tsx#L31-L38), [`recursos/[tech]/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/recursos/[tech]/page.tsx#L169-L176), [`recursos/guia-entrevistas/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/recursos/guia-entrevistas/page.tsx#L31-L38), [`recursos/guia-salarios-it/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/recursos/guia-salarios-it/page.tsx#L31-L38), [`recursos/plantillas-cv/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/recursos/plantillas-cv/page.tsx#L31-L38), [`recursos/portfolio/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/recursos/portfolio/page.tsx#L31-L38)
- **Situación actual (Evidencia verificada):** En las 6 rutas bajo `frontend/app/recursos/`, `generateMetadata()` fija `alternates.canonical` a la URL en español sin parámetro (ej. `${BASE_URL}/recursos`), **incluso cuando `lang === 'en'` (`?lang=en`)**, mientras que `alternates.languages['en']` declara `${BASE_URL}/recursos?lang=en`. Google Search Console marca esto como error grave de `hreflang` ("alternate page points to a non-canonical URL") e ignora las anotaciones `hreflang`.
- **Propuesta de implementación:**
  1. Calcular `const queryParam = isEnglish ? '?lang=en' : '';` en `generateMetadata()` de las 6 rutas y asignar `canonical: `${BASE_URL}/recursos/...${queryParam}`` (autorrerefenciado para cada idioma), manteniendo `languages['es-ES']` sin query y `languages['en']` con `?lang=en`.
  2. Mejor aún a medio plazo: alinear las versiones inglesas con `/en/recursos/...` o dejar `/recursos` solo en español si el cuerpo aún no está traducido (ver `M06-032`).
- **Cómo verificarlo:** `curl -s "http://127.0.0.1:3000/recursos?lang=en" | grep -E 'canonical|hreflang'` y confirmar que `canonical` termina en `?lang=en`.
- **KPI / Resultado esperado:** Cero errores de conflicto `canonical`/`hreflang` en Google Search Console para `/recursos/*`.

---

### [M06-032] Completar traducción inglesa real en `/faq?lang=en` y subpáginas de `/recursos`
- **Prioridad:** `P1` | **Impacto:** `UX/SEO` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [`faq/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/faq/page.tsx#L9-L197), [`recursos/guia-entrevistas/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/recursos/guia-entrevistas/page.tsx#L96-L213), [`recursos/guia-salarios-it/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/recursos/guia-salarios-it/page.tsx#L42-L272), [`recursos/plantillas-cv/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/recursos/plantillas-cv/page.tsx#L90-L221), [`recursos/portfolio/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/recursos/portfolio/page.tsx#L42-L159)
- **Situación actual (Evidencia verificada):** En `faq/page.tsx` (líneas 104–197), aunque `generateMetadata` y el `<h1>` cambian a inglés cuando `?lang=en` está activo, el array `FAQ_DATA` (líneas 9–98) y todo el JSON-LD `FAQPage` (líneas 150–161) y `<FaqClient categories={FAQ_DATA} />` se renderizan íntegramente en español. Exactamente lo mismo ocurre en `recursos/guia-entrevistas`, `recursos/guia-salarios-it`, `recursos/plantillas-cv` y `recursos/portfolio`, donde solo el título/HowTo está traducido y el contenido principal HTML permanece 100% en español.
- **Propuesta de implementación:**
  1. Añadir `FAQ_DATA_EN` en `faq/page.tsx` y seleccionar `isEnglish ? FAQ_DATA_EN : FAQ_DATA` tanto para `faqSchema` como para `<FaqClient>`.
  2. Traducir los bloques de texto de las 4 guías de `/recursos/` (o, si no se van a mantener traducidas, retirar `hreflang="en"` y añadir `noindex` a `?lang=en` en esas 4 guías para no servir contenido español marcado como `en`).
- **Cómo verificarlo:** Solicitar `/faq?lang=en` y `/recursos/guia-entrevistas?lang=en` y verificar que título, cuerpo y JSON-LD están al 100% en inglés.
- **KPI / Resultado esperado:** Cumplimiento de calidad lingüística `hreflang=en` y mejora de experiencia/conversión para candidatos internacionales.

---

### [M06-033] Soportar paginación `noindex` en `/ca/trabajo-barcelona`, `/eu/trabajo-bilbao` y enlaces `/en/` limpios
- **Prioridad:** `P1` | **Impacto:** `SEO` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [`ca/trabajo-barcelona/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/ca/trabajo-barcelona/page.tsx#L12-L35), [`eu/trabajo-bilbao/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/eu/trabajo-bilbao/page.tsx#L12-L34), [`trabajo-madrid/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/trabajo-madrid/page.tsx#L27-L38), [`CityLandingPage.tsx`](file:///home/raul/proyecto_empleo/frontend/components/CityLandingPage.tsx#L169-L374)
- **Situación actual (Evidencia verificada):**
  1. `ca/trabajo-barcelona/page.tsx` y `eu/trabajo-bilbao/page.tsx` definen `generateMetadata()` sin recibir `{ searchParams }`, por lo que `/ca/trabajo-barcelona?page=2` o `/eu/trabajo-bilbao?page=3` mantienen `index, follow` y `canonical` apuntando a página 1 (a diferencia de `trabajo-madrid`..`trabajo-zaragoza` que sí marcan `noindex` en paginación).
  2. `eu/trabajo-bilbao/page.tsx` (línea 17) usa `title` plano en lugar de `{ absolute: ... }`, heredando el sufijo español `"| Portal Trabajo IT"`.
  3. En `CityLandingPage.tsx` (líneas 169, 373), cuando `isEnglish` es true, el enlace de tecnologías por ciudad apunta a `/trabajos/${tech.slug}-en-${citySlug}?lang=en` en lugar de la ruta canónica sin query `/en/trabajos/${tech.slug}-en-${citySlug}`.
- **Propuesta de implementación:**
  1. Aceptar `{ searchParams }` en `generateMetadata()` de `ca/trabajo-barcelona` y `eu/trabajo-bilbao`, poniendo `robots: { index: false, follow: true }` y omitiendo `languages` cuando `page > 1`.
  2. Usar `title: { absolute: `${title} | Lan Ataria IT` }` en `eu/trabajo-bilbao`.
  3. En `CityLandingPage.tsx`, construir `techHref = isEnglish ? `/en/trabajos/${tech.slug}-en-${citySlug}` : `/trabajos/${tech.slug}-en-${citySlug}`` sin `?lang=en`.
- **Cómo verificarlo:** Inspeccionar meta `robots` en `/ca/trabajo-barcelona?page=2` y los `href` generados en `/trabajo-madrid?lang=en`.
- **KPI / Resultado esperado:** Cero indexación de páginas 2+ en catalán/euskera y enlazado interno limpio hacia `/en/trabajos/*`.

---

### [M06-034] Pasar `lang` a `JobCard` en `RemoteCountryLandingPage` y traducir `Occupation` en `trabajos/[sector]`
- **Prioridad:** `P1` | **Impacto:** `UX/SEO` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [`RemoteCountryLandingPage.tsx`](file:///home/raul/proyecto_empleo/frontend/components/RemoteCountryLandingPage.tsx#L229-L246), [`trabajos/[sector]/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/trabajos/[sector]/page.tsx#L1212-L1318)
- **Situación actual (Evidencia verificada):** En `RemoteCountryLandingPage.tsx`:
  - Línea 229 renderiza `<JobCard key={job.id} job={job} prefetch={index < 5} />` **sin** pasar `lang={lang}`, provocando que en `?lang=en` las tarjetas muestren textos y fechas en español.
  - Línea 245 renderiza `"Página {validPage}"` literalmente en español incluso cuando `isEnglish` es true.
  Por otra parte, en `trabajos/[sector]/page.tsx`:
  - Línea 1216 asigna `occupationSchema.description` usando `TECH_DESCRIPTIONS[tec]?.es` aunque `isEnglish === true` (ignorando `.en` definido en L218–283!).
  - Línea 1311 usa `'Actualizado: Hoy'` pero el nombre del supervisor `'Raúl M.'` enlaza a `/sobre-nosotros` sin `?lang=en` en versión inglesa.
- **Propuesta de implementación:**
  1. Pasar `lang={lang}` a `JobCard` y traducir `Page ${validPage}` en `RemoteCountryLandingPage.tsx`.
  2. Usar `(isEnglish ? TECH_DESCRIPTIONS[tec]?.en : TECH_DESCRIPTIONS[tec]?.es)` y traducir la descripción fallback de `occupationSchema` cuando `isEnglish` es true en `trabajos/[sector]/page.tsx`.
- **Cómo verificarlo:** Abrir `/trabajo-remoto-usa?lang=en` y `/en/trabajos/react` y comprobar idioma de tarjetas, paginación y JSON-LD `Occupation`.
- **KPI / Resultado esperado:** Coherencia lingüística 100% entre UI, JSON-LD y etiquetas `hreflang=en`.

---

### [M06-035] Crear `/en/trabajo-remoto` y sitemap dedicado para capturar búsquedas en inglés
- **Prioridad:** `P2` | **Impacto:** `SEO/Growth` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** [`en/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/en/page.tsx#L1-L18), [`en/trabajos/[sector]/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/en/trabajos/[sector]/page.tsx#L1-L29), [`en/glosario/[term]/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/en/glosario/[term]/page.tsx#L7-L10), [`en/entrevistas/[tech]/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/en/entrevistas/[tech]/page.tsx#L7-L10)
- **Situación actual (Evidencia verificada):** Las rutas limpias bajo `/en/` están incompletas: solo existen `/en`, `/en/trabajos/[sector]`, `/en/glosario/[term]` (redirect a español) y `/en/entrevistas/[tech]` (redirect a español). Las páginas de alto potencial internacional (talento extranjero buscando trabajo en España o remoto desde España, donde muchas vacantes de `WWR`/`Remotive`/`RemoteOK` ya vienen en inglés nativo) como `/trabajo-remoto` o `/trabajo-madrid` dependen del parámetro `?lang=en` y no tienen un `sitemaps/en.xml` dedicado que enumere todas las URLs `/en/*` indexables.
- **Propuesta de implementación:**
  1. Crear `frontend/app/en/trabajo-remoto/page.tsx` reutilizando la lógica de trabajo remoto con `locale="en"`, `canonical: ${BASE_URL}/en/trabajo-remoto` y `hreflang` recíproco con `/trabajo-remoto`.
  2. Crear un shard `sitemaps/international.xml` (o ampliar `cities.xml` y `categories-pseo.xml`) listando explícitamente `<url><loc>${BASE_URL}/en/...</loc>` para `/en`, `/en/trabajo-remoto` y todos los `/en/trabajos/[sector]` indexables (`active_count >= 5`).
- **Cómo verificarlo:** Verificar HTTP 200 en `/en/trabajo-remoto`, reciprocidad `hreflang` y presencia en el índice XML de sitemaps.
- **KPI / Resultado esperado:** Captura de tráfico orgánico internacional en inglés (`"remote tech jobs spain"`, `"software engineer jobs madrid english"`) con RPM AdSense típicamente mayor.

---

## Detalle de Mejoras (`M06-036`..`M06-050`)

### [M06-036] Corregir `autoLinkHtml` en `markdown.tsx` para enlazar a `/en/trabajos/[slug]` sin `?lang=en`
- **Prioridad:** `P2` | **Impacto:** `SEO` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [`lib/markdown.tsx`](file:///home/raul/proyecto_empleo/frontend/lib/markdown.tsx#L57-L128)
- **Situación actual (Evidencia verificada):** En `lib/markdown.tsx`, `autoLinkHtml` construye `const queryParam = isEnglish ? '?lang=en' : '';` (línea 90) y genera enlaces internos hacia `/trabajos/${slug}${queryParam}` (líneas 119 y 127). Cuando se usa `isEnglish = true`, en lugar de apuntar a la ruta canónica `/en/trabajos/${slug}`, genera una URL con parámetro `?lang=en` que no coincide con el `canonical` de `trabajos/[sector]`. Además, `techSlugMap` (líneas 61, 68, 69, 72) enlaza a slugs (`nextjs`, `kotlin`, `swift`, `ruby`) que pueden estar en `noindex` si tienen `< 5` ofertas activas.
- **Propuesta de implementación:**
  1. Cambiar la generación de ruta en `autoLinkHtml` a `const prefix = isEnglish ? '/en/trabajos' : '/trabajos';` sin `?lang=en`.
  2. Pasar opcionalmente `allowedSlugs?: Set<string>` en `context` (alimentado desde `getIndexableSectorSlugsSet`) para enlazar únicamente tecnologías con `>= 5` vacantes activas, redirigiendo los términos sin masa crítica hacia su categoría padre (`/trabajos/frontend`, `/trabajos/backend`, `/trabajos/mobile`).
- **Cómo verificarlo:** Renderizar `<Markdown isEnglish autoLink content="React and Next.js" />` y verificar `<a href="/en/trabajos/react">`.
- **KPI / Resultado esperado:** Transmisión limpia de PageRank interno hacia URLs canónicas sin saltos de canonicalización.

---

### [M06-037] Mejorar `applicantLocationRequirements` (UE/Global) y validación salarial en `jobPosting.ts`
- **Prioridad:** `P1` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [`lib/schemas/jobPosting.ts`](file:///home/raul/proyecto_empleo/frontend/lib/schemas/jobPosting.ts#L263-L304)
- **Situación actual (Evidencia verificada):** En `lib/schemas/jobPosting.ts`:
  - Cuando `isWorldwide` es `true` (líneas 263–267), `applicantLocationRequirements` se fija a una lista arbitraria de 7 códigos (`['ES', 'PT', 'FR', 'DE', 'NL', 'GB', 'US']`), excluyendo otros países reales de la UE (`IT`, `IE`, `PL`, `BE`, `SE`) o Latinoamérica (`MX`, `AR`, `CO`) presentes en las fuentes globales.
  - En `baseSalary` (líneas 280–304), el constructor acepta cualquier `minValue`/`maxValue` que llegue en `baseSalaryObj` sin validar rangos absurdos (p. ej. si un parser dejó un salario anual de `60` o `500` cuando `unitText === 'YEAR'`, o `maxValue > 500000`), lo cual provoca rechazos o advertencias de Rich Results de Google Jobs.
- **Propuesta de implementación:**
  1. Detectar en `job.location` señales de ámbito (`EMEA`/`Europe`/`Europa`/`EU` → añadir principales países UE + `ES`; `LATAM` → añadir `ES`, `MX`, `AR`, `CO`, `CL`; `Anywhere`/`Worldwide` → ampliar la lista UE + `US`/`GB`/`CA` o usar `Place` / `Country` según soporte de Google for Jobs).
  2. Añadir guarda de sanidad en `baseSalary`: si `unitText === 'YEAR'` y `val < 6000` o `val > 350000` (o `unitText === 'HOUR'` fuera de `[5, 500]`), omitir `schema.baseSalary` en lugar de emitir un valor anómalo en JSON-LD.
- **Cómo verificarlo:** Probar `buildJobPostingJsonLd` en tests unitarios con ofertas `Worldwide`, `Europe` y salarios extremos (`50 EUR/YEAR`).
- **KPI / Resultado esperado:** Cero advertencias de `baseSalary` anómalo en Google Search Console (Empleos) y cobertura precisa de elegibilidad remota.

---

### [M06-038] Usar `seniority_level` real y excluir becas de `12 monthsOfExperience` en `jobPosting.ts`
- **Prioridad:** `P1` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [`lib/schemas/jobPosting.ts`](file:///home/raul/proyecto_empleo/frontend/lib/schemas/jobPosting.ts#L310-L342)
- **Situación actual (Evidencia verificada):** `buildJobPostingJsonLd` (líneas 310–342) ignora la columna `job.seniority_level` (ya enriquecida por el agente `enricher`) y depende únicamente de `job.title.toLowerCase()`:
  - Si un título dice `"Prácticas / Becario Desarrollo Web (sin experiencia)"` o `"Trainee"`, línea 311 coincide con `'sin experiencia'` y emite `experienceRequirements: { monthsOfExperience: 12 }` (contradiciendo literalmente "sin experiencia"!).
  - No existe rama para `mid` (`24` meses) ni se distingue `noRequirements` cuando es beca/trainee.
  - En líneas 323–342 asume `educationRequirements: grado universitario` por la mera presencia de la palabra `senior` o `junior` en el título, aunque muchas vacantes tech valoran experiencia o FP sin exigir título universitario (Google recomienda usar `noRequirements` o `educationRequirements` solo si se menciona explícitamente).
- **Propuesta de implementación:**
  1. Priorizar `job.seniority_level` (`junior`, `mid`, `senior`, `lead`, `intern`) si existe, y reservar `monthsOfExperience: 0` / `noRequirements: true` para `intern`/`becario`/`prácticas`/`sin experiencia`.
  2. Emitir `monthsOfExperience: 12` para `junior`, `24` para `mid` y `48` (o `36`) para `senior`/`lead`.
  3. Emitir `educationRequirements` solo cuando el texto (`rawDesc`) mencione explícitamente titulación (`grado`, `ingeniería`, `fp`, `degree`, `bachelor`, `master`), evitando inferencias falsas en el título.
- **Cómo verificarlo:** Validar salida JSON-LD con Rich Results Test de Google para una oferta `becario` y una `senior` sin titulación explícita.
- **KPI / Resultado esperado:** Datos estructurados `JobPosting` fieles al contenido real de la oferta y libres de contradicciones con el texto visible.

---

### [M06-039] Separar `BlogPosting`/`TechArticle` de `NewsArticle` y extraer pasos reales `HowTo` en `blog/[slug]`
- **Prioridad:** `P1` | **Impacto:** `SEO` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [`blog/[slug]/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/blog/[slug]/page.tsx#L113-L150), [`blog/[slug]/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/blog/[slug]/page.tsx#L242-L303)
- **Situación actual (Evidencia verificada):** En `blog/[slug]/page.tsx`:
  - Línea 244 declara `'@type': ['BlogPosting', 'NewsArticle']` para todas las guías evergreen del blog (p. ej. `"Cómo crear un portafolio técnico en GitHub"`), enviando una señal incorrecta de noticia periodística.
  - Líneas 281–302 generan `HowTo` JSON-LD con texto genérico sintético para cada paso: `` `Consulta los detalles sobre ${h.text} en nuestro artículo de empleo.` ``, en lugar de resumir el contenido real bajo cada `##`.
  - Líneas 127–131 (`extractFaqsFromContent`) truncan con `.substring(0, 300) + '...'` incluso si la respuesta tiene 80 caracteres y dejan sintaxis Markdown residual (en contraste con la versión mejorada de `noticias/[slug]/page.tsx`).
- **Propuesta de implementación:**
  1. Cambiar `'@type'` en `blog/[slug]/page.tsx` a `['BlogPosting', 'TechArticle']` (reservando `NewsArticle` exclusivamente para `/noticias/[slug]`), añadiendo `articleSection`, `wordCount` y `inLanguage: 'es-ES'`.
  2. Extraer el primer párrafo limpio de cada sección `##` para poblar `HowToDirection.text` con contenido real (y solo emitir `HowTo` si existen `>= 3` pasos con texto `>= 40` chars).
  3. Unificar `extractFaqsFromContent` en un helper compartido (p. ej. en `lib/blog.ts` o `lib/markdown.tsx`) con limpieza Markdown completa y truncado condicional únicamente si `> 300` chars.
- **Cómo verificarlo:** Inspeccionar el JSON-LD de `/blog/portfolio-programador-github-2026` con el Validador de Schema.org.
- **KPI / Resultado esperado:** Mejor clasificación semántica en Google Search / AI Overviews como guías técnicas evergreen (`TechArticle`) y rich results `HowTo`/`FAQPage` de alta calidad.

---

### [M06-040] Corregir `dateModified` falso en `noticias/[slug]` y conflicto `Person`/`Organization` en `AuthorBox`
- **Prioridad:** `P1` | **Impacto:** `SEO` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [`noticias/[slug]/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/noticias/[slug]/page.tsx#L183-L198), [`components/AuthorBox.tsx`](file:///home/raul/proyecto_empleo/frontend/components/AuthorBox.tsx#L55-L61)
- **Situación actual (Evidencia verificada):** En `noticias/[slug]/page.tsx` (línea 184), `dateModified` se calcula como: `post.updatedAt ? new Date(post.updatedAt).toISOString() : new Date().toISOString()`. Cuando `updated_at` es `NULL` en `blog_posts`, **cada revalidación ISR** emite la hora actual como `dateModified` (spoofing de frescura penalizado por Google News/Discover). Adicionalmente, mientras `noticias/[slug]/page.tsx` (línea 186) marca correctamente `author.@type = 'Organization'` para `'Sistema de Tendencias IT'`, el componente `<AuthorBox />` (líneas 55–61 de `AuthorBox.tsx`) inyecta un segundo bloque JSON-LD con `'@type': 'Person'` y `name: 'Sistema de Tendencias IT'`.
- **Propuesta de implementación:**
  1. En `noticias/[slug]/page.tsx` (línea 184), cambiar el fallback a `new Date(post.date).toISOString()` igual que `blog/[slug]/page.tsx`.
  2. En `AuthorBox.tsx`, aceptar `emitSchema?: boolean` (o comprobar `/sistema|equipo|redacci[oó]n/i.test(author)`) para no emitir un esquema `Person` contradictorio cuando la noticia/post ya define el autor principal en `NewsArticle`/`BlogPosting`.
- **Cómo verificarlo:** Inspeccionar el `<script type="application/ld+json">` de `/noticias/tendencias-...` tras recargar pasados 2 minutos: `dateModified` debe mantenerse igual a `datePublished` si no hubo edición, y no debe haber `Person` con nombre de sistema.
- **KPI / Resultado esperado:** Cero señales de manipulación de frescura en Google Discover/News y grafo Schema.org libre de contradicciones.

---

### [M06-041] Actualizar dinámicamente `EventStatus` (`EventCompleted`) y `url` en `eventos-it`
- **Prioridad:** `P1` | **Impacto:** `SEO` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [`eventos-it/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/eventos-it/page.tsx#L22-L45), [`lib/eventos.ts`](file:///home/raul/proyecto_empleo/frontend/lib/eventos.ts#L14-L75)
- **Situación actual (Evidencia verificada):** En `lib/eventos.ts` (líneas 14–75), los 5 eventos tienen fechas entre enero y octubre de 2026 (`2026-01-31` a `2026-10-04`), todas ya pasadas respecto a diciembre de 2026. Sin embargo, `eventos-it/page.tsx` (línea 29) hardcodea `eventStatus: 'https://schema.org/EventScheduled'` para todos ellos, omite `url: event.url` e `image` dentro del JSON-LD `Event`, y los renderiza todos sin separar "Próximos eventos" de "Ediciones pasadas".
- **Propuesta de implementación:**
  1. Calcular dinámicamente `const isPast = new Date(event.endDate) < new Date()` en `eventos-it/page.tsx` y asignar `EventScheduled` solo a futuros (o omitir eventos expirados >6 meses del bloque `EventScheduled`, marcando pasados como `https://schema.org/EventCompleted` o `EventPostponed` / archivándolos).
  2. Añadir `url: event.url` e `image: `${BASE_URL}/og-image.png`` al objeto `Event` JSON-LD y separar en la UI "Próximos Eventos" vs "Archivo de Ediciones".
  3. Añadir `revalidate = 86400` en `eventos-it/page.tsx` y actualizar el calendario con las ediciones de 2027 (p. ej. Bilbostack, T3chFest, OpenExpo, PyCon ES) desde BD o config actualizable.
- **Cómo verificarlo:** Validar `/eventos-it` con Rich Results Test de Google comprobando que ningún evento pasado figura como `EventScheduled`.
- **KPI / Resultado esperado:** Elegibilidad limpia de Rich Snippets de Eventos y cero señales de calendario desactualizado para usuarios.

---

### [M06-042] Enriquecer `Dataset` JSON-LD en `alertas-mercado` y añadir `BreadcrumbList`/`<main>` faltantes
- **Prioridad:** `P2` | **Impacto:** `GEO/SEO` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [`alertas-mercado/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/alertas-mercado/page.tsx#L157-L165), [`CityLandingPage.tsx`](file:///home/raul/proyecto_empleo/frontend/components/CityLandingPage.tsx#L245-L263), [`trabajos/[sector]/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/trabajos/[sector]/page.tsx#L1198-L1210), [`RemoteCountryLandingPage.tsx`](file:///home/raul/proyecto_empleo/frontend/components/RemoteCountryLandingPage.tsx#L160-L165)
- **Situación actual (Evidencia verificada):**
  1. `alertas-mercado/page.tsx` (líneas 157–164) emite un `Dataset` JSON-LD con solo 4 propiedades (`name`, `description`, `url`, `keywords`), faltando campos exigidos por Google Dataset Search y GEO: `creator`, `license`, `temporalCoverage`, `spatialCoverage` (`ES`), `dateModified`, `variableMeasured` y `isAccessibleForFree: true`.
  2. `RemoteCountryLandingPage.tsx`, `empleo-tech/[ciudad]/page.tsx` y `noticias/page.tsx` no renderizan `<Breadcrumbs />` (ni `BreadcrumbList`).
  3. `CityLandingPage.tsx`, `RemoteCountryLandingPage.tsx`, `trabajo-remoto/page.tsx`, `practicas-informatica/page.tsx`, `trabajo-freelance-it/page.tsx`, `trabajo-media-jornada-it/page.tsx`, `trabajos/informatica-tecnologia/page.tsx`, `trabajos/ingles-requerido/page.tsx`, `trabajos/empresas-internacionales/page.tsx` y `faq/page.tsx` envuelven su contenido en `<div>`/`<>` en lugar de `<main>` semántico, y en `CityLandingPage` / `trabajos/[sector]` la propiedad `position` de `ItemList` empieza siempre en `1` incluso en `?page=2+`.
- **Propuesta de implementación:**
  1. Completar `Dataset` JSON-LD en `alertas-mercado/page.tsx` con `creator` (`Organization`), `license: 'https://creativecommons.org/licenses/by/4.0/'`, `spatialCoverage: { '@type': 'Place', name: 'España' }`, `temporalCoverage` y `variableMeasured: ['Vacantes activas IT', 'Salario bruto anual EUR', 'Porcentaje de teletrabajo']`.
  2. Añadir `<Breadcrumbs />` en `RemoteCountryLandingPage.tsx`, `empleo-tech/[ciudad]` y `noticias/page.tsx`, y migrar el contenedor raíz de las páginas listadas a `<main>`.
  3. Ajustar `position: (validPage - 1) * pageSize + idx + 1` en `ItemList` paginados.
- **Cómo verificarlo:** Probar `/alertas-mercado` en Google Dataset Search / Schema Validator y verificar landmark `<main>` y `<nav aria-label="Breadcrumb">` en todas las rutas.
- **KPI / Resultado esperado:** Indexación en Google Dataset Search, mejor citabilidad GEO y cumplimiento de accesibilidad landmark `<main>`.

---

### [M06-043] Añadir `image` y `mainEntityOfPage` al `NewsArticle` de `newsletter/archivo/[slug]`
- **Prioridad:** `P2` | **Impacto:** `SEO` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [`newsletter/archivo/[slug]/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/newsletter/archivo/[slug]/page.tsx#L54-L75)
- **Situación actual (Evidencia verificada):** En `newsletter/archivo/[slug]/page.tsx` (líneas 54–75), el bloque JSON-LD declara `'@type': 'NewsArticle'` pero omite la propiedad `image` (obligatoria para validaciones Rich Results de `NewsArticle`/`Article`) y `mainEntityOfPage`, y también faltan `openGraph.images` en `generateMetadata()` (líneas 37–42). Asimismo, usa `NewsArticle` para boletines archivados en lugar de `Article`/`BlogPosting`.
- **Propuesta de implementación:**
  1. Cambiar `'@type'` a `'Article'` (o `'BlogPosting'`) con `image: [`${BASE_URL}/og-image.png`]`, `mainEntityOfPage: { '@type': 'WebPage', '@id': `${BASE_URL}/newsletter/archivo/${slug}` }` y `inLanguage: 'es-ES'`.
  2. Añadir `images` en `openGraph` y `twitter` dentro de `generateMetadata()`, además de validar `featuredTechs` (línea 161) para no enlazar a `/trabajos/nextjs` o `/trabajos/cloud` si tienen `< 5` ofertas.
- **Cómo verificarlo:** Pasar `/newsletter/archivo/edicion-32-subida-salarios-ia-remoto-2026` por Rich Results Test y Meta Sharing Debugger.
- **KPI / Resultado esperado:** Cero advertencias por campo `image` faltante en datos estructurados de boletines archivados.

---

### [M06-044] Filtrar `tendencias-*` fuera de `/blog` y corregir sus enlaces en `mapa-del-sitio`
- **Prioridad:** `P1` | **Impacto:** `SEO/UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [`blog/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/blog/page.tsx#L17-L117), [`mapa-del-sitio/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/mapa-del-sitio/page.tsx#L50-L166)
- **Situación actual (Evidencia verificada):**
  1. `blog/page.tsx` (línea 17) llama a `getBlogPosts()`, que devuelve **tanto** artículos de `/blog` como noticias `tendencias-*` (de `/noticias`). Luego, líneas 30–31 y 99 enlazan cada ítem a `/blog/${post.slug}` — lo que dispara un `permanentRedirect` hacia `/noticias/${post.slug}` (definido en `blog/[slug]/page.tsx` L179) y emite `BlogPosting` JSON-LD en `/blog` apuntando a URLs que redirigen!
  2. `mapa-del-sitio/page.tsx` (línea 159) comete exactamente el mismo error al enlazar todos los `blogPosts` hacia `/blog/${post.slug}`, e igualmente deja fuera del directorio HTML las secciones clave (`/trabajo-madrid`..`/trabajo-zaragoza`, `/trabajo-remoto`, `/primer-empleo-it`, `/trabajo-freelance-it`, `/noticias`, `/recursos`, `/eventos-it`, `/faq`, `/ca/trabajo-barcelona`, `/eu/trabajo-bilbao`, `/en`), y no filtra `POPULAR_TECHS` (líneas 28–48, incluyendo `nextjs`, `ruby`, `kotlin`, `swift`) con `getIndexableSectorSlugsSet`.
- **Propuesta de implementación:**
  1. En `blog/page.tsx`, filtrar `const blogOnlyPosts = posts.filter(p => !p.slug.startsWith('tendencias-'));` (o añadir parámetro `{ type: 'guide' | 'news' | 'all' }` en `getBlogPosts()`).
  2. En `mapa-del-sitio/page.tsx`: (a) separar enlaces a `/noticias/${post.slug}` cuando `post.slug.startsWith('tendencias-')`; (b) filtrar `POPULAR_TECHS` con `getIndexableSectorSlugsSet`; y (c) añadir columna/bloque de Hubs por Ciudad, Trabajo Remoto, Recursos, Noticias e Idiomas (`/ca`, `/eu`, `/en`).
- **Cómo verificarlo:** Inspeccionar todos los `href` en `/blog` y `/mapa-del-sitio` verificando que devuelven HTTP `200` directo sin `301`/`308` intermedio.
- **KPI / Resultado esperado:** Cero redirecciones internas en `/blog` y `/mapa-del-sitio` y mejor distribución de crawl equity hacia todos los hubs principales.

---

### [M06-045] Excluir `blog_tombstones` en `noticias/page.tsx` y `getLatestBlogPosts` + timeout RSS
- **Prioridad:** `P1` | **Impacto:** `Fiabilidad/SEO` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [`noticias/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/noticias/page.tsx#L33-L98), [`lib/blog.ts`](file:///home/raul/proyecto_empleo/frontend/lib/blog.ts#L2949-L2965)
- **Situación actual (Evidencia verificada):**
  1. `fetchLocalNews()` en `noticias/page.tsx` (líneas 33–51) consulta `FROM blog_posts` **sin** hacer `LEFT JOIN blog_tombstones` ni filtrar `bt.slug IS NULL`, por lo que noticias podadas (`410 Gone` o `301`) por `blog_pruner` siguen enlazadas en `/noticias`, provocando enlaces rotos 410 internos.
  2. `fetchRssFeed()` en `noticias/page.tsx` (línea 55) realiza `fetch(url, { next: { revalidate: 3600 } })` hacia Xataka y Genbeta **sin `AbortSignal.timeout`**, arriesgando bloqueos largos en la regeneración ISR de la página si un feed externo tarda.
  3. `getLatestBlogPosts()` en `lib/blog.ts` (líneas 2949–2965) tampoco excluye `blog_tombstones` ni `tendencias-*`, y ejecuta `.replace(/2026/g, currentYear)` incondicionalmente ignorando `is_evergreen`.
- **Propuesta de implementación:**
  1. Añadir `LEFT JOIN blog_tombstones bt ON bt.slug COLLATE utf8mb4_unicode_ci = bp.slug COLLATE utf8mb4_unicode_ci WHERE bt.slug IS NULL` tanto en `fetchLocalNews()` (`noticias/page.tsx`) como en `getLatestBlogPosts()` (`lib/blog.ts`).
  2. En `getLatestBlogPosts()`, seleccionar `is_evergreen` y aplicar reemplazo de año solo cuando `isEvergreen` sea verdadero (y añadir filtro opcional `excludeNews = true`).
  3. Añadir `signal: AbortSignal.timeout(3500)` en `fetchRssFeed()` (`noticias/page.tsx`).
- **Cómo verificarlo:** Verificar que un slug insertado en `blog_tombstones` desaparece inmediatamente de `/noticias` y de `getLatestBlogPosts()`.
- **KPI / Resultado esperado:** Cero enlaces internos hacia tombstones `410` y tolerancia a fallos ante lentitud de RSS externos.

---

### [M06-046] Ampliar `getRelatedJobs` a 25+ stacks y llevar ofertas/salarios relacionados a `noticias/[slug]`
- **Prioridad:** `P1` | **Impacto:** `Conversión/SEO` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** [`blog/[slug]/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/blog/[slug]/page.tsx#L83-L111), [`noticias/[slug]/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/noticias/[slug]/page.tsx#L240-L303)
- **Situación actual (Evidencia verificada):** En `blog/[slug]/page.tsx` (líneas 83–111), `getRelatedJobs(slug)` únicamente detecta 3 palabras (`react`, `python`, `java`) y omite el filtro `moderation_status`: en artículos sobre AWS, Docker, DevOps, Node.js, TypeScript, Go, PHP o Ciberseguridad devuelve 3 ofertas genéricas aleatorias. Por otro lado, `noticias/[slug]/page.tsx` **no muestra ninguna caja de ofertas activas relacionadas** ni acceso directo a la calculadora salarial del stack detectado ni `<ReadingProgressBar />`, perdiendo la principal vía de conversión editorial → aplicación a ofertas.
- **Propuesta de implementación:**
  1. Reutilizar `detectPostTechnology(slug, title, content)` + diccionario `PSEO_ROLES` para filtrar `getRelatedJobs` por los `searchTerms` reales de >25 tecnologías (con `moderation_status` activo) y un CTA directo a `/trabajos/${tech}` y `/salarios/${tech}`.
  2. Extraer `getRelatedJobsByPost(...)` a `lib/blog.ts` y renderizarlo tanto en `blog/[slug]/page.tsx` como en `noticias/[slug]/page.tsx`, añadiendo `<ReadingProgressBar />` en `noticias/[slug]`.
- **Cómo verificarlo:** Abrir `/blog/certificaciones-cloud-aws-azure-gcp` y un post de `/noticias/tendencias-*` y verificar que las 3 ofertas mostradas corresponden al stack del artículo.
- **KPI / Resultado esperado:** Aumento de CTR editorial → oferta (+15–25% en páginas de blog/noticias) y mayor profundidad de sesión.

---

### [M06-047] Soportar bloques de código, `<hr>`, un solo `<h1>` y anclas NFD en `lib/markdown.tsx`
- **Prioridad:** `P1` | **Impacto:** `UX/SEO` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** [`lib/markdown.tsx`](file:///home/raul/proyecto_empleo/frontend/lib/markdown.tsx#L119-L339), [`blog/[slug]/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/blog/[slug]/page.tsx#L225-L238), [`noticias/[slug]/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/noticias/[slug]/page.tsx#L159-L173)
- **Situación actual (Evidencia verificada):** El parser propio `Markdown` en `lib/markdown.tsx` presenta 5 defectos reales verificables frente al contenido de `lib/blog.ts`:
  1. **Sin bloques de código (` ``` `):** Bloques como ` ```mermaid ` o ` ```bash ` en `lib/blog.ts` (líneas 82–87) se renderizan como párrafos sueltos `<p>\`\`\`mermaid</p>` en lugar de `<pre><code>`.
  2. **Sin regla horizontal (`---`):** Líneas `---` (p. ej. `lib/blog.ts` L25, L47, L57) se renderizan como `<p>---</p>` literal en pantalla.
  3. **Doble `<h1>`:** Un `# Título` en el cuerpo genera otro `<h1>` (L314), rompiendo la jerarquía `H1` único en `/blog/[slug]` y `/noticias/[slug]`.
  4. **Anclas TOC rotas en español:** `replace(/[^\w\-]+/g, '')` en L321 (y replicado en `blog/[slug]/page.tsx` L233 y `noticias/[slug]/page.tsx` L168) elimina letras con tilde (`información` → `informacin`) y `h2Regex = /\n##\s+/g` omite encabezados en línea 1.
  5. **Clases Tailwind inválidas:** `autoLinkHtml` (L119, L127) usa `text-indigo-650 hover:text-indigo-850` que no existen en Tailwind (`600`/`700`/`800`), dejando los enlaces autogenerados sin color de contraste.
- **Propuesta de implementación:**
  1. Añadir soporte de bloques fenced ```` ``` ```` (`<pre className="..."><code>...</code></pre>`) sin ejecutar `autoLinkHtml` dentro, y soporte de `^---+$` → `<hr className="my-8 border-[var(--border-subtle)]" />`.
  2. Mapear `level === 1` dentro de Markdown a `<h2>` (para preservar `<h1>` único en el header de página), usar `slugify()` de `lib/slug.ts` para los `id` tanto en `Markdown` como en la extracción del TOC (`^##\s+` con flag `gm`), y corregir las clases a `text-[var(--accent-primary)] hover:underline`.
- **Cómo verificarlo:** Inspeccionar `/blog/portfolio-programador-github-2026` comprobando ausencia de `<p>---</p>`, renderizado `<pre>` de bloques de código y salto funcional de todos los enlaces del TOC con tildes (`#2-la-seleccion...`).
- **KPI / Resultado esperado:** Legibilidad editorial limpia, accesibilidad semántica (`<h1>` único) y anclas TOC 100% funcionales.

---

### [M06-048] Eliminar duplicación de aviso AI Act en `noticias/[slug]` y añadir anclas de autor en `AuthorBox`
- **Prioridad:** `P3` | **Impacto:** `UX/E-E-A-T` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `UX Polish`
- **Archivos exactos:** [`components/AuthorBox.tsx`](file:///home/raul/proyecto_empleo/frontend/components/AuthorBox.tsx#L50-L128), [`noticias/[slug]/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/noticias/[slug]/page.tsx#L259-L300)
- **Situación actual (Evidencia verificada):** En `noticias/[slug]/page.tsx`, la cabecera ya muestra el aviso obligatorio de transparencia AI Act (líneas 259–261) y al pie renderiza `<AuthorBox />` que vuelve a mostrar un segundo bloque de Transparencia Editorial AI Act (líneas 123–125 de `AuthorBox.tsx`). Además, `AuthorBox` recibe `slug: string` en sus props (línea 8) sin utilizarlo, y en `AUTHOR_META` todos los autores apuntan al mismo `/sobre-nosotros` genérico sin ancla de perfil (`#raul-m`, `#ana-garcia`, `#carlos-ruiz`) ni `sameAs`.
- **Propuesta de implementación:**
  1. Añadir prop opcional `hideAiNotice?: boolean` en `AuthorBox` (activada en `noticias/[slug]` donde ya se muestra en cabecera para cumplimiento inmediato above-the-fold) y eliminar la prop `slug` no usada o emplearla para enlace de reporte/edición.
  2. Enlazar a `/sobre-nosotros#${slugify(meta.name)}` para reforzar la entidad de autor (`Person` E-E-A-T).
- **Cómo verificarlo:** Comprobar visualmente `/noticias/tendencias-...` verificando que el aviso AI Act aparece exactamente 1 vez (en cabecera) y sin redundancia al pie.
- **KPI / Resultado esperado:** Interfaz más limpia en artículos de tendencias y mejor trazabilidad de identidad de autores E-E-A-T.

---

### [M06-049] Sustituir métricas vanity estáticas en `/newsletter` y dinamizar `/newsletter/archivo` desde MySQL
- **Prioridad:** `P2` | **Impacto:** `Conversión/Growth` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** [`newsletter/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/newsletter/page.tsx#L99-L113), [`newsletter/archivo/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/newsletter/archivo/page.tsx#L23-L75), [`lib/newsletter-archive.ts`](file:///home/raul/proyecto_empleo/frontend/lib/newsletter-archive.ts#L17-L77), [`consolidate_production_schema.py`](file:///home/raul/proyecto_empleo/backend/consolidate_production_schema.py#L1-L50)
- **Situación actual (Evidencia verificada):**
  1. `newsletter/page.tsx` (líneas 99–105) muestra cifras estáticas sin respaldo de base de datos (`"+8.500 suscriptores · 42% apertura · 4.8/5 valoración"`) y no incluye `<Breadcrumbs />` ni un enlace destacado hacia `/newsletter/archivo` para que el usuario inspeccione ediciones reales antes de suscribirse.
  2. `lib/newsletter-archive.ts` contiene únicamente 3 ediciones estáticas de julio 2026 (`edicion-30`, `31`, `32`), por lo que `/newsletter/archivo` parece abandonado desde hace meses pese a que el portal envía boletines/resúmenes reales.
- **Propuesta de implementación:**
  1. En `newsletter/page.tsx`, reemplazar los números estáticos por métricas reales agregadas desde `subscribers` (`COUNT(*) WHERE is_verified = TRUE` redondeado) o atributos objetivos de producto (`"Envío semanal · Datos reales MySQL · 0% spam"`), añadir `<Breadcrumbs />` y bloque "Últimas ediciones publicadas" enlazando a `/newsletter/archivo`.
  2. Añadir tabla aditiva e idempotente `newsletter_editions` en `backend/consolidate_production_schema.py` (con `slug`, `title`, `summary`, `editorial_md`, `highlights_json`, `featured_techs_json`, `published_at`) para que `mailer.py` publique automáticamente cada envío semanal en el archivo web y `lib/newsletter-archive.ts` haga merge MySQL + fallback estático (como ya hace `lib/blog.ts`).
- **Cómo verificarlo:** Verificar que `/newsletter` no muestra cifras estáticas inventadas y que un registro nuevo en `newsletter_editions` aparece en `/newsletter/archivo` y `sitemaps/editorial.xml`.
- **KPI / Resultado esperado:** Mayor tasa de conversión a suscriptor en `/newsletter` y archivo semanal vivo indexable por long-tail.

---

### [M06-050] Dinamizar `blog-clusters.ts` con `blog_posts` de MySQL, hub-and-spoke pSEO y filtro en `/blog`
- **Prioridad:** `P2` | **Impacto:** `SEO/Growth` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** [`lib/blog-clusters.ts`](file:///home/raul/proyecto_empleo/frontend/lib/blog-clusters.ts#L14-L76), [`blog/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/blog/page.tsx#L96-L128), [`blog/[slug]/page.tsx`](file:///home/raul/proyecto_empleo/frontend/app/blog/[slug]/page.tsx#L193-L202)
- **Situación actual (Evidencia verificada):** `lib/blog-clusters.ts` define únicamente 3 clusters estáticos (`carrera-it`, `formacion-cloud`, `mercado-laboral`) cubriendo 14 slugs fijos antiguos. Todos los artículos nuevos generados semanalmente por `seo_writer` en la tabla `blog_posts` quedan **huérfanos** de cluster (`getClusterBySlug(slug)` devuelve `undefined`), por lo que no renderizan el módulo de "Serie / Artículos relacionados" en `blog/[slug]/page.tsx` (líneas 474–496). Además, `blog/page.tsx` muestra un listado plano sin agrupar ni filtrar por cluster temático ni enlazar bidireccionalmente desde el cluster hacia las Pillar Pages y landings pSEO/salarios del tópico.
- **Propuesta de implementación:**
  1. Añadir columna aditiva opcional `cluster_id VARCHAR(64) NULL` en `blog_posts` dentro de `backend/consolidate_production_schema.py` (con índice) y fallback automático por palabras clave (`classifyPostCluster(slug, title)`) en `lib/blog-clusters.ts` para posts sin `cluster_id` explícito.
  2. Crear `getRelatedPostsForCluster(slug, posts)` en `lib/blog-clusters.ts` que combine los `slugs` estáticos con los posts dinámicos de `getBlogPosts()` pertenecientes al mismo cluster + enlace directo a su Pillar Page (`cluster.pillarSlug`) y al hub pSEO/salarial correspondiente (`/salarios/...`, `/trabajos/...`).
  3. Añadir tarjetas/pestañas de los 3–4 Pillar Clusters en `blog/page.tsx` (enlazando directamente a las Pillar Pages y filtrando `?topic=` con `canonical` limpio si se implementa filtro SSR, o anclas `#cluster-...` en cliente sin duplicar URLs).
- **Cómo verificarlo:** Abrir un post dinámico reciente de `blog_posts` y comprobar que muestra la tarjeta de serie de su cluster y su Pillar Page; validar el migrador idempotente en `--dry-run`.
- **KPI / Resultado esperado:** Eliminación de artículos editoriales huérfanos, refuerzo de autoridad temática (Topical Authority) por clusters y mayor páginas/sesión en el blog.
