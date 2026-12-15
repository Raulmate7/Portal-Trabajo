# Auditoría 05 — Herramientas Interactivas, Salarios y Directorio

**Fecha:** 2026-12-15  
**Modo:** `AUDIT ONLY` (solo lectura sobre código fuente; sin alteración de producción)  
**Alcance:** Calculadoras salariales (`/salarios/*`, `/cuanto-gana/[rol]/`, `/api/salarios/`), herramientas interactivas (`/test-nivel/*`, `/orientacion-profesional/`, `/comparar/*`, `/glosario/*`, `/entrevistas/*`, `/certificaciones/*`, `/convertirse-en/*`, `/herramientas/*`), directorio y radar de empresas (`/empresas/*`, `/ranking-empresas-it/`, `/api/company-logo/`), mapa y tendencias (`/mapa-empleo/`, `/api/stats/ccaa/`, `/tendencias/`), widgets embebibles (`/api/widget/*`, `/herramientas/widget-empleo/`) y documentación pública (`/api-docs/`).  
**Entorno de referencia:** `ecosierraserver` (`i3-7100` 2C/4T, 16 GB RAM, NVMe) · Cloudflare → `cloudflared` → `nginx` → `PM2` (`portal-trabajo`, Next.js 15) ↔ MySQL 8 + Redis 7.

---

## Resumen Ejecutivo

Tras auditar los 72+ archivos asignados y contrastarlos con los hallazgos ya cerrados en [`TASKS_PROGRESO.md`](file:///home/raul/proyecto_empleo/docs/auditoria_funcional/TASKS_PROGRESO.md), se detectan **50 oportunidades concretas de alto impacto** agrupadas en cinco ejes:

1. **Fallos funcionales críticos en producción (`P0`):**
   - El generador de widget embebible (`/herramientas/widget-empleo`) produce `<iframe src="/api/widget?...">` apuntando a una ruta inexistente (`404`), y `/api-docs` documenta parámetros y claves JSON (`city`, `avg`, `tech` -> `count`) incompatibles con las respuestas reales de `/api/salarios` y `/api/widget/vacantes-count`.
   - En `/salarios/[tecnologia]/[ciudad]/[nivel]`, `getRecentJobs` colisiona en marcadores SQL (`$2..$5`) cuando `tecnologia=csharp`, rompiendo la consulta SQL en producción.
   - `/ranking-empresas-it` ejecuta un patrón **N+1 de 31 consultas secuenciales** a MySQL en cada revalidación y `/empresas` realiza un full-scan sin paginación ni búsqueda.
2. **Calculadoras fiscales y salariales reales:** La calculadora `/salarios` y `/cuanto-gana/[rol]` carecen de motor Bruto → Neto (IRPF 2026 estatal/autonómico + Seguridad Social 6,47%, 12/14 pagas) y simulador **Cuenta Ajena vs Autónomo / Contractor Remoto Internacional (EUR/USD/GBP)**.
3. **Rendimiento MySQL + Redis en servidor `i3-7100`:** Múltiples rutas (`/salarios`, `/api/salarios`, `/comparar/[slug]`, `/tendencias`, `/mapa-empleo`, `/empresas`) escanean miles de filas de `jobs` con `LIKE`/`REGEXP` y ordenan en Node.js en lugar de leer `seo_category_metrics` y cachear en Redis 7.
4. **Viralidad y compartibilidad:** Faltan tarjetas OpenGraph dinámicas parametrizadas para comparativas salariales personales (`?current=`), resultados de `/test-nivel/[tech]`, `/salarios/resultado` y `/salarios/[tecnologia]/[ciudad]/[nivel]`.
5. **Calidad de datos y UX unificada:** Normalización inconsistente de tecnologías (`csharp`, `go`, `java`, `net`), fallbacks sintéticos (`42000€`, `44000€`, `41000€`, `37.500€`) en OG/vistas con muestra 0, y ausencia de filtros interactivos en directorio, glosario, entrevistas y mapa.

| Prioridad | Total | Esfuerzo `XS` | Esfuerzo `S` | Esfuerzo `M` |
| --- | ---: | ---: | ---: | ---: |
| `P0` | **5** | 0 | 2 | 3 |
| `P1` | **24** | 0 | 16 | 8 |
| `P2` | **20** | 7 | 13 | 0 |
| `P3` | **1** | 1 | 0 | 0 |
| **Total** | **50** | **8** | **31** | **11** |

---

## Tabla Resumen de Mejoras (`M05-001`..`M05-050`)

| ID | Prioridad | Esfuerzo | Impacto | Título |
| --- | :---: | :---: | --- | --- |
| `M05-001` | `P0` | `S (1-3h)` | `Fiabilidad/DX` | Corregir colisión de parámetros SQL para `csharp` en `getRecentJobs` y unificar `getTechSalaryTitleFilter` |
| `M05-002` | `P0` | `M (0.5-1d)` | `Conversión` | Motor fiscal Bruto → Neto real (IRPF 2026 + SS + 12/14 pagas) en `SalariosCalculator` y `/cuanto-gana/[rol]` |
| `M05-003` | `P1` | `M (0.5-1d)` | `UX` | Simulador Cuenta Ajena vs Autónomo / Contractor Remoto Internacional (EUR/USD/GBP) en `SalariosCalculator` |
| `M05-004` | `P1` | `S (1-3h)` | `Rendimiento` | Caché Redis compartida en `/api/salarios` y eliminación de doble fetch inicial en `SalariosCalculator` |
| `M05-005` | `P1` | `S (1-3h)` | `UX` | Completar selectores de `SalariosCalculator` con `mid`, 25 tecnologías y 12 ciudades de `salarios.ts` |
| `M05-006` | `P1` | `S (1-3h)` | `Conversión` | OG dinámico personalizado con comparativa salarial (`?tech=&location=&experience=&current=`) y botones share |
| `M05-007` | `P1` | `S (1-3h)` | `Calidad Datos` | Unificar exclusión geográfica no-española en `/salarios/[tecnologia]` y `/salarios/por-nivel` + lectura `seo_category_metrics` |
| `M05-008` | `P1` | `S (1-3h)` | `Calidad Datos` | Corregir clasificación de senioridad por defecto en `/salarios/por-nivel` y exponer mediana + P25–P75 |
| `M05-009` | `P1` | `M (0.5-1d)` | `UX` | Rediseñar `/salarios/por-empresa` con filtro por stack, `CompanyLogo`, banda P25–P75 y % transparencia salarial |
| `M05-010` | `P2` | `S (1-3h)` | `SEO` | Añadir `opengraph-image.tsx` en `/salarios/[tecnologia]/[ciudad]/[nivel]` y eliminar cifras sintéticas en OG sin muestra |
| `M05-011` | `P1` | `S (1-3h)` | `Calidad Datos` | Tipos de cambio FX dinámicos diarios (BCE en Redis) y soporte de tarifas diarias/14 pagas en `salary.ts` |
| `M05-012` | `P2` | `S (1-3h)` | `UX` | Widget interactivo "¿Encaja tu sueldo?" embebido en `SalaryReportView` y `/cuanto-gana/[rol]` |
| `M05-013` | `P2` | `XS (<1h)` | `UX` | Mejorar accesibilidad táctil/teclado y anti-solapamiento de marcadores en `SalaryPercentileBar` |
| `M05-014` | `P2` | `S (1-3h)` | `SEO` | Interlinking completo desde `/salarios` hacia `/salarios/por-empresa`, `/salarios/por-nivel` y `/cuanto-gana/*` |
| `M05-015` | `P2` | `S (1-3h)` | `Calidad Datos` | Añadir exportación CSV/JSON (`?format=csv`) en `/api/salarios` alineada con `DataDownload` de Schema.org |
| `M05-016` | `P1` | `M (0.5-1d)` | `Conversión` | Ampliar `/test-nivel` a 12 tecnologías, dificultad ponderada, flujo paso a paso e insignia local |
| `M05-017` | `P1` | `S (1-3h)` | `Conversión` | Tarjeta OG de resultado, compartibilidad social y enlace de ofertas filtrado por nivel real en `/test-nivel/[tech]` |
| `M05-018` | `P1` | `S (1-3h)` | `Calidad Datos` | Conectar `/orientacion-profesional` a salarios/vacantes vivos de MySQL y corregir preguntas neutras Q4/Q5 |
| `M05-019` | `P1` | `M (0.5-1d)` | `Rendimiento` | Sustituir `REGEXP` full-scan en `/comparar/[slug]` y corregir filtro roto de `csharp` y slugs duplicados |
| `M05-020` | `P1` | `S (1-3h)` | `UX` | Constructor interactivo "A vs B" en `/comparar` y mediana/percentiles P25–P75 en `/comparar/[slug]` |
| `M05-021` | `P2` | `S (1-3h)` | `Calidad Datos` | Sincronizar `LABELS` de `/comparar/[slug]/opengraph-image.tsx` con `comparar.ts` y eliminar fallback `41000` |
| `M05-022` | `P1` | `S (1-3h)` | `UX` | Activar las 40+ tecnologías de `getExpandedInterviewTech` con filtro Junior/Mid/Senior y modo práctica en `/entrevistas` |
| `M05-023` | `P2` | `XS (<1h)` | `SEO` | Corregir `url`/`image` vacíos y `NEXT_PUBLIC_BASE_URL` en `generateHowToSteps` (`howto.ts`) |
| `M05-024` | `P2` | `S (1-3h)` | `SEO` | Enriquecer `/entrevistas/[tech]/opengraph-image.tsx` con datos vivos de MySQL y enlazar a `/test-nivel/[tech]` |
| `M05-025` | `P1` | `S (1-3h)` | `UX` | Buscador instantáneo y filtro temático en `/glosario` + términos relacionados dinámicos en `/glosario/[term]` |
| `M05-026` | `P2` | `S (1-3h)` | `Rendimiento` | Unificar SQL de `/glosario/[term]` con `getTechSalaryTitleFilter` y corregir fechas estáticas de actualización |
| `M05-027` | `P2` | `S (1-3h)` | `Calidad Datos` | Conectar `/certificaciones/[slug]` a demanda explícita de certificaciones en MySQL y calculadora ROI |
| `M05-028` | `P2` | `XS (<1h)` | `Calidad Datos` | Deduplicar `fullstack` vs `fullstack-developer`, añadir `moderation_status` y corregir `techKey` en `/convertirse-en` |
| `M05-029` | `P2` | `S (1-3h)` | `UX` | Checklist de progreso persistente por fase y enlace a `/test-nivel` en `/convertirse-en/[profesion]` |
| `M05-030` | `P2` | `XS (<1h)` | `UX` | Buscador en vivo, anclaje por URL y migración a tokens CSS en `FaqClient.tsx` |
| `M05-031` | `P0` | `M (0.5-1d)` | `Rendimiento` | Eliminar N+1 (31 queries) en `/ranking-empresas-it` y full-scan en JS de `/empresas` con query agregada + Redis |
| `M05-032` | `P1` | `M (0.5-1d)` | `UX` | Buscador en vivo, ordenación multicriterio, paginación, `CompanyLogo` y rating en `/empresas` y `/ranking-empresas-it` |
| `M05-033` | `P1` | `S (1-3h)` | `Rendimiento` | Eliminar fallback `SELECT DISTINCT company` sincronizando `companies` en `/empresas/[slug]` y su OG |
| `M05-034` | `P1` | `M (0.5-1d)` | `UX` | Ficha de empresa rica: `CompanyLogo`, `VerifiedBadge`, `SalaryPercentileBar` y filtro por ciudad/remoto en `/empresas/[slug]` |
| `M05-035` | `P1` | `S (1-3h)` | `SEO` | Paginación SQL `LIMIT/OFFSET` real, `logo` corporativo en `Organization` JSON-LD y canonical absoluto en `/empresas` |
| `M05-036` | `P1` | `S (1-3h)` | `UX` | Valoración multidimensional (Salario, Remoto, Cultura, Entrevista) en `CompanyReviewForm` y `company_reviews` |
| `M05-037` | `P2` | `S (1-3h)` | `Rendimiento` | Caché Redis en `/api/company-logo`, match exacto por dominio y ampliación de `CompanyLogo` con prop `domain`/`logoUrl` |
| `M05-038` | `P2` | `XS (<1h)` | `Fiabilidad/DX` | Contador mínimo, validación Turnstile previa y limpieza de timer al cerrar `ReportReviewModal` |
| `M05-039` | `P2` | `XS (<1h)` | `UX` | Alinear `VerifiedBadge` con tokens CSS, añadir soporte i18n y tooltip de criterios de verificación |
| `M05-040` | `P1` | `S (1-3h)` | `Calidad Datos` | Índice de transparencia salarial (% ofertas con sueldo visible) y metadatos en `companies` (`consolidate_production_schema.py`) |
| `M05-041` | `P0` | `M (0.5-1d)` | `Fiabilidad/DX` | Implementar `/api/widget/route.ts` (HTML iframe seguro + JSON) y vista previa en vivo en `/herramientas/widget-empleo` |
| `M05-042` | `P0` | `S (1-3h)` | `Fiabilidad/DX` | Corregir contratos en `/api-docs`, añadir CORS a `/api/salarios`, probar endpoints en vivo y servir `/api-docs/openapi.json` |
| `M05-043` | `P1` | `S (1-3h)` | `Fiabilidad/DX` | Corregir fuga de conexión en `ccaaStats.ts`, añadir caché Redis y evitar clasificar `"España"` en `"Otros"` |
| `M05-044` | `P1` | `M (0.5-1d)` | `UX` | Mapa SVG coroplético interactivo de España y filtro `?tech=` en `/mapa-empleo` y `/api/stats/ccaa` |
| `M05-045` | `P1` | `M (0.5-1d)` | `Rendimiento` | Migrar métricas de `/tendencias` a `seo_category_metrics`, añadir comparativa semanal/mensual (delta %) y selector temporal |
| `M05-046` | `P2` | `S (1-3h)` | `Calidad Datos` | Evitar doble conteo remoto/híbrido en `/tendencias` y añadir `moderation_status` + filtro Java exacto en `tendencias/opengraph-image.tsx` |
| `M05-047` | `P2` | `S (1-3h)` | `Conversión` | Soporte `?tech=` en `/api/widget/vacantes-count` y endpoint `/api/widget/badge.svg` para READMEs y blogs |
| `M05-048` | `P2` | `XS (<1h)` | `UX` | Destacar suite de herramientas propias en `/herramientas` y corregir offset `--nav` del `<header>` |
| `M05-049` | `P3` | `XS (<1h)` | `Refactor` | Retirar código muerto `ResourceCard.tsx` y reemplazar heurística `text.includes()` en `FaqClient.tsx` |
| `M05-050` | `P2` | `S (1-3h)` | `Calidad Datos` | Taxonomía unificada con aliases entre `sectorParser.ts`, `salarios.ts`, `comparar.ts` y `empresas/[slug]` |

---

## Hallazgos y Mejoras Detalladas (`M05-001`..`M05-020`)

### [M05-001] Corregir colisión de parámetros SQL para `csharp` en `getRecentJobs` y unificar `getTechSalaryTitleFilter`
- **Prioridad:** `P0` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/salarios/[tecnologia]/[ciudad]/[nivel]/page.tsx#L74-L87)`, `[salarios.ts](file:///home/raul/proyecto_empleo/frontend/lib/salarios.ts#L52-L70)`, `[salarios.ts](file:///home/raul/proyecto_empleo/frontend/lib/salarios.ts#L140-L144)`, `[opengraph-image.tsx](file:///home/raul/proyecto_empleo/frontend/app/salarios/[tecnologia]/opengraph-image.tsx#L23-L35)`, `[opengraph-image.tsx](file:///home/raul/proyecto_empleo/frontend/app/salarios/[tecnologia]/[ciudad]/opengraph-image.tsx#L26-L45)`
- **Situación actual (Evidencia verificada):**
  1. En `frontend/app/salarios/[tecnologia]/[ciudad]/[nivel]/page.tsx` líneas 74–87 (`getRecentJobs`), se obtiene `titleFilter = getTechSalaryTitleFilter(techSlug, techLabel, 1)` y `let paramIndex = titleFilter.nextParamIndex`, pero justo después se concatena SQL con placeholders hardcodeados `$2..$5` (para `remoto`) o `$2` (para ciudad). Cuando `techSlug === 'csharp'`, `titleFilter` ya ocupa `$1` (`%c#%`) y `$2` (`%.net%`) con `nextParamIndex = 3`, provocando colisión de `$2` y desajuste entre número de placeholders y `params` (`ER_WRONG_ARGUMENTS` / error SQL en `catch` que devuelve `[]`).
  2. Además, `calculateSalaryStats` (`frontend/lib/salarios.ts#L140-L144`) y los dos `opengraph-image.tsx` de `/salarios/[tecnologia]` y `/salarios/[tecnologia]/[ciudad]` no invocan `getTechSalaryTitleFilter`: buscan `%csharp%` (0 resultados) y `%go%` (captura falsos positivos como Django, MongoDB o Google).
- **Propuesta de implementación:**
  1. Reemplazar los placeholders fijos `$2..$5` en `getRecentJobs` (`[tecnologia]/[ciudad]/[nivel]/page.tsx#L79-L87`) usando `${paramIndex}..${paramIndex + 3}` igual que ya hace `getSalaryStatsForTechCityAndLevel` en las líneas 38–46 del mismo archivo.
  2. Refactorizar `getTechSalaryTitleFilter` en `frontend/lib/salarios.ts` para usar `escapeLikePattern` y tratar también `go`, `java`, `rust` y `node` con límites seguros o patrones exactos (`% golang%`, `%go %`, `%node.js%`, `%nodejs%`), reutilizándolo en `calculateSalaryStats` y en ambos `opengraph-image.tsx`.
  3. Snippet de corrección en `getRecentJobs`:
```ts
if (citySlug === 'remoto') {
  sql += ` AND (location ILIKE $${paramIndex} OR location ILIKE $${paramIndex + 1} OR location ILIKE $${paramIndex + 2} OR location ILIKE $${paramIndex + 3})`;
  params.push('%remoto%', '%remote%', '%worldwide%', '%teletrabajo%');
  paramIndex += 4;
} else {
  sql += ` AND location ILIKE $${paramIndex}`;
  params.push(`%${citySlug}%`);
  paramIndex++;
}
```
  4. **Verificación:** Ejecutar `curl -sI http://127.0.0.1:3000/salarios/csharp/remoto/senior` y comprobar que `recentJobs` devuelve vacantes reales sin errores en logs de `PM2`, y validar `/salarios/csharp/opengraph-image` con respuesta HTTP `200`.
- **KPI / Resultado esperado:** 0 errores SQL silenciosos en rutas de C#/.NET y eliminación de falsos positivos salariales en Go y Java.

---

### [M05-002] Motor fiscal Bruto → Neto real (IRPF 2026 + Seguridad Social + 12/14 pagas) en `SalariosCalculator` y `/cuanto-gana/[rol]`
- **Prioridad:** `P0` | **Impacto:** `Conversión` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** `[SalariosCalculator.tsx](file:///home/raul/proyecto_empleo/frontend/components/SalariosCalculator.tsx#L244-L283)`, `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/cuanto-gana/[rol]/page.tsx#L70-L74)`, `[salary.ts](file:///home/raul/proyecto_empleo/frontend/lib/salary.ts#L1-L225)`
- **Situación actual (Evidencia verificada):**
  `SalariosCalculator.tsx` muestra exclusivamente salario bruto anual (`formatEur(data.average)` y `data.median`), y `frontend/app/cuanto-gana/[rol]/page.tsx#L73` estima el neto mensual con un porcentaje plano arbitrario `Math.round((avg * 0.75) / 12)` que subestima el neto en sueldos junior (24k € tienen ~19% retención total, no 25%) y lo sobrestima en perfiles senior (>65k € superan el 32% efectivo entre IRPF y SS).
- **Propuesta de implementación:**
  1. Crear un módulo puro y determinista `frontend/lib/spanishTax.ts` (o extender `frontend/lib/salary.ts`) con el cálculo oficial por tramos IRPF España 2026 (escala estatal + escalas autonómicas principales: Madrid, Cataluña, Andalucía, C. Valenciana, País Vasco/Navarra orientativa y resto de CCAA), cotización del trabajador a la Seguridad Social (`6,47%` incluyendo MEI, con tope de base máxima vigente), reducción por rendimientos del trabajo (Art. 20 LIRPF) y mínimo personal/descendientes.
  2. Añadir un bloque interactivo en `SalariosCalculator.tsx` con selector de **Comunidad Autónoma** (autocompletado según `location`), **Pagas (12 / 14)** y **Situación básica**, mostrando **Neto mensual**, **Neto anual**, **Tipo efectivo IRPF (%)** y **Cotización SS**.
  3. Sustituir `(avg * 0.75) / 12` en `cuanto-gana/[rol]/page.tsx#L73` y en la tabla AEO (`#L130-L148`) por la función `estimateSpanishNetSalary(grossEur, { payments: 12 })`.
```ts
export interface NetSalaryBreakdown {
  grossAnnual: number;
  netAnnual: number;
  netMonthly: number;
  irpfAnnual: number;
  socialSecurityAnnual: number;
  effectiveTaxRatePct: number;
}
```
  4. **Verificación:** Añadir tests unitarios deterministas para tramos clave (22.000 €, 35.000 €, 50.000 €, 80.000 € en Madrid vs Cataluña, 12 vs 14 pagas) y verificar en UI que el desglose bruto/neto se actualiza instantáneamente sin llamadas extra al servidor.
- **KPI / Resultado esperado:** +30–45% en tiempo de permanencia en `/salarios` y `/cuanto-gana-*` y mayor captación orgánica para búsquedas de alta intención ("sueldo neto programador españa").

---

### [M05-003] Simulador Cuenta Ajena vs Autónomo / Contractor Remoto Internacional (EUR/USD/GBP) en `SalariosCalculator`
- **Prioridad:** `P1` | **Impacto:** `UX` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** `[SalariosCalculator.tsx](file:///home/raul/proyecto_empleo/frontend/components/SalariosCalculator.tsx#L182-L215)`, `[salary.ts](file:///home/raul/proyecto_empleo/frontend/lib/salary.ts#L8-L29)`
- **Situación actual (Evidencia verificada):**
  Gran parte del tráfico IT senior evalúa ofertas remotas internacionales como *contractor* B2B (facturación en USD, GBP o EUR a empresas fuera de España) frente a contrato indefinido por cuenta ajena en España. Actualmente `SalariosCalculator.tsx` solo compara un bruto anual introducido manualmente contra la media española, y `salary.ts` define `FX_TO_EUR` sin exponer ninguna herramienta al usuario.
- **Propuesta de implementación:**
  1. Incorporar una pestaña o toggle **"Comparar Cuenta Ajena vs Autónomo / Remoto USD-GBP"** dentro de `SalariosCalculator.tsx`.
  2. Permitir introducir importe en `EUR`, `USD` o `GBP` (anual o tarifa por hora/día), aplicando:
     - **Cuenta ajena:** salario bruto → coste total empresa (~+31,5% SS empresarial) vs neto trabajador.
     - **Autónomo B2B:** facturación anual equivalente, cuota RETA por tramos de rendimientos netos 2026 (opción tarifa plana 80 €/mes primer año), deducción de gastos justificables/7% gastos de difícil justificación en estimación directa simplificada, e IRPF resultante (IVA exento/no sujeto en B2B intracomunitario o exportación de servicios).
  3. Mostrar el umbral de facturación necesario como autónomo para igualar el neto y vacaciones/bajas de una oferta por cuenta ajena.
  4. **Verificación:** Probar en navegador la conversión `75.000 USD` *contractor* vs `55.000 EUR` cuenta ajena y verificar consistencia numérica con el módulo `spanishTax.ts`.
- **KPI / Resultado esperado:** Diferenciación única frente a calculadoras genéricas (Cinco Días/InfoJobs), captando el segmento IT remoto internacional de mayor valor (y mayor RPM publicitario/afiliación).

---

### [M05-004] Caché Redis compartida en `/api/salarios` y eliminación de doble fetch inicial en `SalariosCalculator`
- **Prioridad:** `P1` | **Impacto:** `Rendimiento` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** `[route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/salarios/route.ts#L5-L29)`, `[salarios.ts](file:///home/raul/proyecto_empleo/frontend/lib/salarios.ts#L119-L243)`, `[SalariosCalculator.tsx](file:///home/raul/proyecto_empleo/frontend/components/SalariosCalculator.tsx#L85-L107)`, `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/salarios/page.tsx#L63-L81)`
- **Situación actual (Evidencia verificada):**
  1. `GET /api/salarios` (`route.ts#L5`) fuerza `dynamic = 'force-dynamic'` y llama a `calculateSalaryStats()` sin caché Redis, ejecutando en cada petición un `SELECT ... ORDER BY created_at DESC LIMIT 5000` y ordenando en memoria en Node.js (`salarios.ts#L182-L210`).
  2. `SalariosCalculator.tsx#L102-L103` dispara `triggerCalculate(pTech, pLoc, pExp)` en `useEffect` al montar la página siempre que haya algún parámetro en la URL (`?tech=react`), duplicando la consulta que el Server Component `SalariosPage` ya ejecutó por SSR (`page.tsx#L54`).
  3. `SalariosPage` (`page.tsx#L63-L81`) lanza 9 consultas paralelas a `calculateSalaryStats` (la principal + 8 filas de tabla).
- **Propuesta de implementación:**
  1. Cachear los resultados de `calculateSalaryStats(tech, location, experience)` en Redis 7 (`execLocalRedisCommands`, clave `salarios:stats:v1:${tech}:${loc}:${exp}`, TTL `1800s`) y añadir `Cache-Control: public, max-age=600, s-maxage=1800` en `/api/salarios/route.ts`.
  2. En `/salarios/page.tsx`, leer las 8 filas de la tabla comparativa desde `seo_category_metrics` (`WHERE route_type = 'salary' AND city_slug IS NULL`) en 1 sola query SQL, cayendo a `calculateSalaryStats` solo para slugs ausentes.
  3. En `SalariosCalculator.tsx`, guardar una referencia `isFirstMountRef` o comparar contra `initialParams` para omitir `triggerCalculate` cuando los `searchParams` coincidan con los valores ya hidratados por SSR.
  4. **Verificación:** Visitar `/salarios?tech=react` con DevTools Network y comprobar `0` peticiones XHR a `/api/salarios` en la carga inicial; tras cambiar filtro por segunda vez, verificar cabecera `X-Cache: HIT` en `/api/salarios`.
- **KPI / Resultado esperado:** Reducción >80% de carga de CPU/MySQL en `ecosierraserver` para consultas salariales y mejora directa del LCP/INP en `/salarios`.

---

### [M05-005] Completar selectores de `SalariosCalculator` con `mid`, 25 tecnologías y 12 ciudades de `salarios.ts`
- **Prioridad:** `P1` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `UX Polish`
- **Archivos exactos:** `[SalariosCalculator.tsx](file:///home/raul/proyecto_empleo/frontend/components/SalariosCalculator.tsx#L10-L39)`, `[salarios.ts](file:///home/raul/proyecto_empleo/frontend/lib/salarios.ts#L24-L106)`
- **Situación actual (Evidencia verificada):**
  `SalariosCalculator.tsx` define arrays manuales reducidos: `TECH_OPTIONS` tiene solo 11 tecnologías (faltan `kubernetes`, `go`, `rust`, `cybersecurity`, `terraform`, `angular`, `vue`, `swift`, `ruby`, `scala`, `elixir`, `salesforce`, `cobol`), `LOCATION_OPTIONS` omite 6 ciudades (`malaga`, `zaragoza`, `alicante`, `vigo`, `coruna`, `granada`), y `EXPERIENCE_OPTIONS` (`#L35-L39`) omite `mid`, pese a que `DISPLAY_LEVELS` en `salarios.ts#L87-L106` sí incluye `mid` y `calculateSalaryStats` (`#L172-L175`) ya soporta `cleanExperience === 'mid'`. Además, si el usuario llega desde `/salarios/go/malaga/mid` con `?tech=go&location=malaga&experience=mid`, el `<select>` muestra vacío o la primera opción al no existir en `TECH_OPTIONS`/`LOCATION_OPTIONS`/`EXPERIENCE_OPTIONS`.
- **Propuesta de implementación:**
  1. Exportar listas derivadas desde `TECH_DETAILS`, `DISPLAY_CITIES` y `DISPLAY_LEVELS` en `frontend/lib/salarios.ts` (o un submódulo cliente `salariosOptions.ts` sin importar `pool`/`pg` para no arrastrar dependencias servidor al bundle cliente).
  2. Añadir un enlace dinámico contextual bajo los resultados de `SalariosCalculator.tsx` hacia el informe SEO completo (`/salarios/${tech}/${location}/${experience}` según los filtros elegidos) cuando exista combinación válida.
  3. **Verificación:** Navegar a `/salarios?tech=kubernetes&location=malaga&experience=mid` y comprobar que los tres `<select>` reflejan correctamente `Kubernetes`, `Málaga` y `Mid (2–5 años)` y muestran sus percentiles.
- **KPI / Resultado esperado:** Cobertura del 100% de los perfiles configurados en el portal y aumento del flujo cruzado entre la calculadora y las páginas pSEO salariales.

---

### [M05-006] OG dinámico personalizado con comparativa salarial y compartibilidad viral en `/salarios` y `/salarios/resultado`
- **Prioridad:** `P1` | **Impacto:** `Conversión` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** `[opengraph-image.tsx](file:///home/raul/proyecto_empleo/frontend/app/salarios/opengraph-image.tsx#L37-L208)`, `[SalariosCalculator.tsx](file:///home/raul/proyecto_empleo/frontend/components/SalariosCalculator.tsx#L285-L329)`, `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/salarios/resultado/page.tsx#L46-L56)`, `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/salarios/resultado/page.tsx#L96-L99)`
- **Situación actual (Evidencia verificada):**
  1. `SalariosCalculator.tsx#L289-L328` genera URLs con parámetros vacíos (`?tech=&location=&experience=`), ignora `currentSalary` al compartir, y apunta a la imagen OG estática general de `/salarios/opengraph-image` (que ignora filtros).
  2. `/salarios/resultado/page.tsx` tampoco tiene `opengraph-image` dinámico ni botón de copiar enlace / LinkedIn / WhatsApp (solo tiene botón de X/Twitter en `#L152-L159`, y construye `shareUrl` sin `encodeURIComponent` en cada parámetro).
- **Propuesta de implementación:**
  1. Crear un endpoint ligero `GET /api/og/salarios?tech=...&location=...&experience=...&current=...` (con `ImageResponse` de `next/og`, caché CDN 1h y sin PII) o `frontend/app/salarios/resultado/opengraph-image.tsx` para generar tarjetas compartibles con: rol/tecnología, salario medio, mediana P50 y delta porcentual del usuario (ej. *"Tu perfil está un +14% sobre la media"* sin mostrar la cifra exacta si el usuario activa "Ocultar mi sueldo exacto" para privacidad).
  2. Actualizar `generateMetadata` de `/salarios/page.tsx` (cuando reciba query params) y `/salarios/resultado/page.tsx` para enlazar la OG personalizada, y añadir botones unificados de WhatsApp, LinkedIn, X y "Descargar imagen PNG" en `SalariosCalculator.tsx`.
  3. **Verificación:** Probar `curl -sI "http://127.0.0.1:3000/api/og/salarios?tech=react&location=madrid"` y verificar `Content-Type: image/png` y tamaño 1200×630.
- **KPI / Resultado esperado:** Incremento orgánico de tráfico referido desde WhatsApp, Telegram y LinkedIn mediante tarjetas visuales de benchmarking salarial.

---

### [M05-007] Unificar exclusión geográfica no-española en `/salarios/[tecnologia]` y `/salarios/por-nivel` + lectura `seo_category_metrics`
- **Prioridad:** `P1` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/salarios/[tecnologia]/page.tsx#L15-L39)`, `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/salarios/por-nivel/page.tsx#L38-L48)`, `[salarios.ts](file:///home/raul/proyecto_empleo/frontend/lib/salarios.ts#L151-L165)`
- **Situación actual (Evidencia verificada):**
  Mientras `calculateSalaryStats` (`salarios.ts#L151-L165`) filtra ofertas con divisas extranjeras y hubs fuera de España (`United States`, `USA`, `United Kingdom`, `London`, `Switzerland`, `Germany`, `Canada`, `Worldwide`, `San Francisco`, `New York`) cuando se consultan medias nacionales, ni `getSalaryStatsForTech` en `/salarios/[tecnologia]/page.tsx#L22-L31` ni `getSalaryByLevelStats` en `/salarios/por-nivel/page.tsx#L41-L48` aplican dicho filtro, inflando las medias de España con sueldos de EE.UU./Suiza en `remoto` global o puestos internacionales. Además, `/salarios/[tecnologia]` hace `LIMIT 500` y procesa filas en Node en lugar de consultar `seo_category_metrics` cuando existe.
- **Propuesta de implementación:**
  1. Extraer la cláusula `SPAIN_NATIONAL_SALARY_FILTER` como constante compartida en `frontend/lib/salarios.ts` y aplicarla tanto en `calculateSalaryStats` como en `getSalaryStatsForTech`, `getSalaryByLevelStats` y `salarios/opengraph-image.tsx`.
  2. Consultar primero `seo_category_metrics` (`WHERE slug = $1 AND route_type = 'salary'`) en `/salarios/[tecnologia]/page.tsx` y `/salarios/[tecnologia]/[ciudad]/page.tsx` si `updated_at > NOW() - INTERVAL 6 HOUR`, usando la query sobre `jobs` solo como fallback.
  3. **Verificación:** Comparar la media mostrada en `/salarios/python` frente a `/salarios?tech=python`; deben coincidir exactamente.
- **KPI / Resultado esperado:** Coherencia matemática 100% entre calculadora y guías salariales y menor latencia SSR.

---

### [M05-008] Corregir clasificación de senioridad por defecto en `/salarios/por-nivel` y exponer mediana + P25–P75
- **Prioridad:** `P1` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Calidad Datos`
- **Archivos exactos:** `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/salarios/por-nivel/page.tsx#L50-L95)`, `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/salarios/por-nivel/page.tsx#L171-L231)`
- **Situación actual (Evidencia verificada):**
  1. En `salarios/por-nivel/page.tsx#L60-L73`, toda oferta cuyo título no contenga explícitamente `junior/trainee/becario/practicas` ni `senior/sr/lead/architect/principal` cae en el `else { levels.mid.push(eur); }`, mezclando ofertas sin nivel declarado (incluyendo `VP`, `CTO`, `Head`, `Staff` o prácticas en inglés como `intern`/`graduate`) dentro de `Mid-Level`.
  2. Además, `calcAvg` (`#L76-L77`) calcula la media aritmética en vez de `computeSalaryStatsSummary` (mediana + P25–P75), el bloque `catch` (`#L94`) devuelve un `totalAnalyzed: 1200` inventado (aunque no se muestra), y las tarjetas de `Mid-Level` y `Senior` (`#L188`, `#L197`) enlazan ambas a `/trabajos/informatica-tecnologia` sin filtro de nivel.
- **Propuesta de implementación:**
  1. Usar `DISPLAY_LEVELS` (`junior`, `mid`, `senior`) y palabras clave de `lead`/`staff`/`principal`/`head` para clasificar explícitamente cada grupo (excluyendo del cálculo de `Mid` las vacantes genéricas sin señal de experiencia, o mostrándolas aparte como referencia general).
  2. Reemplazar `calcAvg` por `computeSalaryStatsSummary` para mostrar mediana (P50), horquilla P25–P75 y número real de ofertas analizadas por nivel (y `0` en `catch`, nunca `1200`).
  3. Actualizar los enlaces de las tarjetas a `/trabajos/informatica-tecnologia-junior`, `/trabajos/informatica-tecnologia-mid` y `/trabajos/informatica-tecnologia-senior` y añadir CTA a `/salarios?experience=...`.
  4. **Verificación:** Cargar `/salarios/por-nivel` y comprobar que cada nivel muestra muestra real (`N ofertas`), mediana y enlaces diferenciados.
- **KPI / Resultado esperado:** Datos de senioridad estadísticamente defendibles y mejora del CTR hacia listados segmentados por experiencia.

---

### [M05-009] Rediseñar `/salarios/por-empresa` con filtro por stack, `CompanyLogo`, banda P25–P75 y % transparencia salarial
- **Prioridad:** `P1` | **Impacto:** `UX` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `UX Polish`
- **Archivos exactos:** `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/salarios/por-empresa/page.tsx#L39-L95)`, `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/salarios/por-empresa/page.tsx#L154-L196)`
- **Situación actual (Evidencia verificada):**
  `getCompanySalaries()` (`salarios/por-empresa/page.tsx#L42-L88`) descarga todas las filas activas de `jobs`, agrupa en JS, filtra `jobCount >= 2`, toma las primeras 25 por volumen de vacantes y luego ordena por `avgSalary`, lo que provoca que empresas con muchas vacantes pero **0 salarios visibles** aparezcan en la tabla con `"Consultar"` (`#L181`) desplazando a empresas transparentes con salarios reales. Además carece de `CompanyLogo`, banda P25–P75, filtro por tecnología/remoto y caché Redis.
- **Propuesta de implementación:**
  1. Filtrar priorizando empresas con al menos `2` ofertas con salario extraíble (`countWithSalary >= 2`), calculando `computeSalaryStatsSummary` (mediana + P25–P75) y el **% de transparencia salarial** (`countWithSalary / jobCount * 100`).
  2. Añadir un componente cliente ligero de filtrado/ordenación (por salario mediano, transparencia o volumen de vacantes) y renderizar `<CompanyLogo company={company.name} size={10} />` junto a cada empresa.
  3. Cachear el resumen agregado en Redis 7 (`salarios:por_empresa:v1`, TTL `3600s`).
  4. **Verificación:** Inspeccionar `/salarios/por-empresa` verificando que las 25 empresas listadas tienen banda salarial real (sin `"Consultar"` arriba) y logos alineados sin CLS.
- **KPI / Resultado esperado:** Mayor utilidad para candidatos que comparan empleadores y reducción de consultas repetitivas a `jobs`.

---

### [M05-010] Añadir `opengraph-image.tsx` en `/salarios/[tecnologia]/[ciudad]/[nivel]` y eliminar cifras sintéticas en OG sin muestra
- **Prioridad:** `P2` | **Impacto:** `SEO` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `SEO`
- **Archivos exactos:** `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/salarios/[tecnologia]/[ciudad]/[nivel]/page.tsx#L139-L148)`, `[opengraph-image.tsx](file:///home/raul/proyecto_empleo/frontend/app/salarios/[tecnologia]/opengraph-image.tsx#L38-L50)`, `[opengraph-image.tsx](file:///home/raul/proyecto_empleo/frontend/app/salarios/[tecnologia]/[ciudad]/opengraph-image.tsx#L49-L63)`
- **Situación actual (Evidencia verificada):**
  1. La ruta `/salarios/[tecnologia]/[ciudad]/[nivel]/page.tsx` no declara `images` en `openGraph`/`twitter` ni dispone de archivo `opengraph-image.tsx`.
  2. Las imágenes OG de `/salarios/[tecnologia]/opengraph-image.tsx#L39` y `/salarios/[tecnologia]/[ciudad]/opengraph-image.tsx#L50` devuelven valores sintéticos hardcodeados (`average: 42000`, `44000`) cuando `summary.count === 0`, contradiciendo el contenido visible de la página (que muestra `N/D` si `count < 3`).
- **Propuesta de implementación:**
  1. Crear `frontend/app/salarios/[tecnologia]/[ciudad]/[nivel]/opengraph-image.tsx` reutilizando `getTechSalaryTitleFilter` y mostrando el nivel (`Junior`, `Mid`, `Senior`), ciudad y percentiles reales.
  2. En los tres `opengraph-image.tsx`, cuando `summary.count < 3`, renderizar `"En análisis · N ofertas"` o el rango orientativo etiquetado explícitamente como estimación en lugar de un número falso presentado como media real.
  3. **Verificación:** Solicitar `/salarios/react/madrid/senior/opengraph-image` y comprobar `200 OK` e imagen PNG válida, así como una tecnología sin muestra suficiente para confirmar la ausencia de `42.000€` falso.
- **KPI / Resultado esperado:** Consistencia total entre snippet social (WhatsApp/LinkedIn/X) y datos mostrados en página, evitando pérdida de confianza.

---

### [M05-011] Tipos de cambio FX dinámicos diarios (BCE en Redis) y soporte de tarifas diarias/14 pagas en `salary.ts`
- **Prioridad:** `P1` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** `[salary.ts](file:///home/raul/proyecto_empleo/frontend/lib/salary.ts#L8-L92)`
- **Situación actual (Evidencia verificada):**
  `FX_TO_EUR` (`salary.ts#L8-L12`) usa constantes fijas `USD: 0.92`, `GBP: 1.17` y no contempla otras divisas frecuentes en remoto europeo (`CHF`, `CAD`). Además, `extractAnnualSalaryEur` (`#L82-L86`) multiplica `/h` por `1760` y mensual por `12`, pero no detecta tarifas diarias freelance (`400€/día`, `450/day` → `* 220` días laborables, que hoy quedan descartadas por `< 12000` o multiplicadas erróneamente por `12` como mensuales!) ni reconoce `"14 pagas"` cuando se acompaña un salario mensual (`2.000€/mes en 14 pagas`).
- **Propuesta de implementación:**
  1. Añadir detección de tarifa diaria (`/(?:\/d\b|\/día|\/dia|per day|daily|al día|al dia)/`) multiplicando por `220` días, y detección de `14 pagas` (`/\b14\s*pagas\b/`) cuando el importe mensual esté entre `1.000` y `6.000` (`* 14` en lugar de `* 12`).
  2. Añadir `CHF` y `CAD` a `FX_TO_EUR`, e incorporar un refresco diario asíncrono no bloqueante (en un agente o ruta cacheada en Redis desde el feed XML público del Banco Central Europeo `eurofxref-daily.xml`) con fallback seguro a las constantes actuales.
  3. **Verificación:** Añadir casos de test en `salary.ts` para `"400€/día"`, `"2.500€/mes 14 pagas"`, `"90k CHF"` y verificar extracción anual en EUR dentro de rango.
- **KPI / Resultado esperado:** Menos ofertas válidas descartadas en `/salarios` y estadísticas de freelance/remoto internacional más exactas.

---

### [M05-012] Widget interactivo "¿Encaja tu sueldo?" embebido en `SalaryReportView` y `/cuanto-gana/[rol]`
- **Prioridad:** `P2` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** `[SalaryReportView.tsx](file:///home/raul/proyecto_empleo/frontend/components/SalaryReportView.tsx#L145-L153)`, `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/cuanto-gana/[rol]/page.tsx#L120-L152)`
- **Situación actual (Evidencia verificada):**
  En las páginas `/salarios/[tecnologia]`, `/salarios/[tecnologia]/[ciudad]` y `/salarios/[tecnologia]/[ciudad]/[nivel]`, `SalaryReportView.tsx#L145-L153` muestra `SalaryPercentileBar` de forma estática sin `jobSalary`, obligando al usuario a salir hacia `/salarios` si quiere situar su sueldo propio en la barra. Por su parte, `/cuanto-gana/[rol]/page.tsx` ni siquiera renderiza `SalaryPercentileBar`.
- **Propuesta de implementación:**
  1. Extraer un micro-componente cliente `InlineSalaryBenchmark.tsx` que envuelva `SalaryPercentileBar` con un input numérico opcional `"Introduce tu bruto actual (€)"` (10.000–300.000 €) y muestre al vuelo el percentil estimado (`Por debajo de P25`, `Entre P25 y P50`, `Sobre P75`) más un enlace a `/salarios?tech=...&current=...`.
  2. Integrar `InlineSalaryBenchmark` tanto en `SalaryReportView.tsx` (cuando existan `p25`, `med`, `p75`) como en `/cuanto-gana/[rol]/page.tsx`.
  3. **Verificación:** Introducir `48000` en `/salarios/react` y verificar que el marcador azul de `SalaryPercentileBar` aparece en tiempo real y actualiza la insignia de delta porcentual.
- **KPI / Resultado esperado:** Conversión de páginas informativas pSEO en experiencias interactivas con mayor retención y clics hacia calculadora/ofertas.

---

### [M05-013] Mejorar accesibilidad táctil/teclado y anti-solapamiento de marcadores en `SalaryPercentileBar`
- **Prioridad:** `P2` | **Impacto:** `UX` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `UX Polish`
- **Archivos exactos:** `[SalaryPercentileBar.tsx](file:///home/raul/proyecto_empleo/frontend/components/SalaryPercentileBar.tsx#L66-L96)`
- **Situación actual (Evidencia verificada):**
  1. Los marcadores `P50` y `jobSalary` en `SalaryPercentileBar.tsx#L82-L95` dependen únicamente del atributo HTML `title`, que no es visible en pantallas táctiles (móviles/tablets) ni al navegar con teclado.
  2. Cuando `p25` y `p75` están próximos o `jobSalary` coincide cerca de `medianPct`, las líneas verticales de `2px`/`3px` se superponen visualmente sin leyenda clara que distinga la mediana nacional del sueldo consultado.
- **Propuesta de implementación:**
  1. Añadir una leyenda compacta accesible debajo de la barra cuando `jobSalary` esté presente (`■ Mediana P50` vs `● Tu salario: XX.XXX€`) y ampliar el `aria-label` del contenedor `role="img"` para incluir `jobSalary` y `deltaPct`.
  2. Diferenciar verticalmente el marcador de `jobSalary` con un pin circular superior (`-top-2 w-3 h-3 rounded-full`) y `z-10` para que no quede oculto por la línea de `P50`.
  3. **Verificación:** Inspeccionar en viewport móvil (375px) con `jobSalary === p50` y verificar legibilidad y contraste AA en tema claro/oscuro.
- **KPI / Resultado esperado:** Cumplimiento WCAG 2.1 AA en visualizaciones salariales y mejor comprensión móvil.

---

### [M05-014] Interlinking completo desde `/salarios` hacia `/salarios/por-empresa`, `/salarios/por-nivel` y `/cuanto-gana/*`
- **Prioridad:** `P2` | **Impacto:** `SEO` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `SEO`
- **Archivos exactos:** `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/salarios/page.tsx#L263-L302)`, `[SalaryReportView.tsx](file:///home/raul/proyecto_empleo/frontend/components/SalaryReportView.tsx#L210-L230)`
- **Situación actual (Evidencia verificada):**
  El bloque de interlinking en `/salarios/page.tsx#L263-L302` enlaza únicamente 5 tecnologías, 5 combinaciones por ciudad y 5 por experiencia. No incluye ningún enlace hacia `/salarios/por-empresa`, `/salarios/por-nivel`, `/mapa-empleo`, `/tendencias` ni hacia las páginas `/cuanto-gana-un-*-en-espana`.
- **Propuesta de implementación:**
  1. Añadir en el sidebar o sección inferior de `/salarios/page.tsx` una tarjeta de **"Explora otros informes salariales"** con enlaces directos a `/salarios/por-empresa`, `/salarios/por-nivel`, `/mapa-empleo` y top 6 roles de `/cuanto-gana-un-[rol]-en-espana`, más acceso completo a las 25 tecnologías de `TECH_DETAILS`.
  2. Añadir en `SalaryReportView.tsx` enlace contextual al rol equivalente `/cuanto-gana-*` o a `/salarios/por-empresa` cuando proceda.
  3. **Verificación:** Comprobar en DOM renderizado de `/salarios` la presencia de enlaces `<a href="/salarios/por-empresa">`, `<a href="/salarios/por-nivel">` y al menos 6 rutas `/cuanto-gana-*` sin 404.
- **KPI / Resultado esperado:** Mejor distribución de PageRank interno hacia subrutas salariales de alta conversión y reducción de páginas huérfanas.

---

### [M05-015] Añadir exportación CSV/JSON (`?format=csv`) en `/api/salarios` alineada con `DataDownload` de Schema.org
- **Prioridad:** `P2` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/salarios/page.tsx#L113-L119)`, `[route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/salarios/route.ts#L18-L29)`
- **Situación actual (Evidencia verificada):**
  El bloque JSON-LD `Dataset` en `/salarios/page.tsx#L113-L119` declara `"distribution": [{ "@type": "DataDownload", "encodingFormat": "text/html", "contentUrl": "${BASE_URL}/salarios" }]`, lo que ofrece HTML en lugar de un dataset estructurado descargable (JSON/CSV) pese a declarar licencia `CC-BY 4.0`.
- **Propuesta de implementación:**
  1. Soportar `?format=csv` en `GET /api/salarios` (y añadir un parámetro `?summary=all` cacheado en Redis que devuelva la tabla agregada de las 25 tecnologías de `TECH_DETAILS` sin PII).
  2. Neutralizar posible CSV formula injection prefijando `'` si algún campo empieza por `=`, `+`, `-`, `@` y fijar `Content-Disposition: attachment; filename="salarios-it-espana-2026.csv"`.
  3. Actualizar `distribution` en `datasetSchema` de `/salarios/page.tsx` para apuntar a `application/json` y `text/csv` en `/api/salarios?summary=all`.
  4. **Verificación:** Ejecutar `curl -s "http://127.0.0.1:3000/api/salarios?summary=all&format=csv" | head -n 5` y validar formato UTF-8 y cabeceras MIME.
- **KPI / Resultado esperado:** Elegibilidad mejorada en Google Dataset Search y citas de prensa/blogs tech (backlinks naturales con atribución CC-BY 4.0).

---

### [M05-016] Ampliar `/test-nivel` a 12 tecnologías, dificultad ponderada, flujo paso a paso e insignia local
- **Prioridad:** `P1` | **Impacto:** `Conversión` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** `[test-nivel.ts](file:///home/raul/proyecto_empleo/frontend/lib/test-nivel.ts#L20-L251)`, `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/test-nivel/[tech]/page.tsx#L14-L185)`, `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/test-nivel/page.tsx#L42-L86)`
- **Situación actual (Evidencia verificada):**
  `QUIZZES` en `test-nivel.ts` solo cubre 5 stacks (`python`, `javascript`, `react`, `sql`, `aws`) de 5 preguntas planas sin nivel de dificultad asignado (`weight`). En `test-nivel/[tech]/page.tsx`, todas las preguntas se muestran en una lista vertical larga sin barra de progreso, sin modo cronometrado opcional y sin guardar la puntuación en `localStorage` para mostrar "Test completado: Senior (90%)" en `/test-nivel` ni sugerir la siguiente tecnología.
- **Propuesta de implementación:**
  1. Ampliar `QUIZZES` a 12 tecnologías alineadas con el mercado español (`typescript`, `node`, `java`, `docker`, `kubernetes`, `go`, `csharp` además de las 5 actuales) con 8–10 preguntas por test clasificadas en `difficulty: 'junior' | 'mid' | 'senior'` y ponderación (`1 / 2 / 3` puntos) para un diagnóstico mucho más preciso que un conteo simple.
  2. Añadir barra de progreso en `test-nivel/[tech]/page.tsx`, selector de modo ("Paso a paso" vs "Vista completa") y guardado local anónimo en `localStorage` (`portal_quiz_results_v1`) para mostrar insignias de nivel obtenido en `/test-nivel/page.tsx`.
  3. **Verificación:** Completar un test en `/test-nivel/typescript`, recargar `/test-nivel` y verificar la insignia de resultado persistida y el cálculo ponderado.
- **KPI / Resultado esperado:** +40% tasa de finalización de tests y mayor recurrencia de usuarios que evalúan múltiples stacks.

---

### [M05-017] Tarjeta OG de resultado, compartibilidad social y enlace de ofertas filtrado por nivel real en `/test-nivel/[tech]`
- **Prioridad:** `P1` | **Impacto:** `Conversión` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/test-nivel/[tech]/page.tsx#L93-L106)`, `[layout.tsx](file:///home/raul/proyecto_empleo/frontend/app/test-nivel/[tech]/layout.tsx#L25-L37)`
- **Situación actual (Evidencia verificada):**
  1. Tras completar el test en `test-nivel/[tech]/page.tsx#L94-L99`, el CTA dice *"Ver Ofertas de Nivel {levelText}"* pero enlaza siempre a `/trabajos/${quiz.jobsSlug}` sin aplicar la senioridad detectada (`-junior`, `-mid`, `-senior`), ignorando el resultado del usuario.
  2. Tampoco enlaza a `quiz.salariesSlug` (`/salarios/${quiz.salariesSlug}`), a las preguntas de entrevista (`/entrevistas/${quiz.slug}`), ni ofrece botones para compartir el nivel obtenido o una `opengraph-image.tsx` para `/test-nivel/[tech]`.
- **Propuesta de implementación:**
  1. Mapear `levelText` a slug (`junior`, `mid`, `senior`) para enlazar al listado real filtrado: `/trabajos/${quiz.jobsSlug}-${levelSlug}` (o `/trabajos/${quiz.jobsSlug}` si se prefiere fallback) y añadir CTA secundario a `/salarios/${quiz.salariesSlug || quiz.jobsSlug}?experience=${levelSlug}` y `/entrevistas/${quiz.slug}`.
  2. Crear `frontend/app/test-nivel/[tech]/opengraph-image.tsx` y añadir botones de compartir resultado en LinkedIn, WhatsApp, X y copiar enlace en la vista `submitted`.
  3. **Verificación:** Completar `/test-nivel/python` con >=80% y comprobar que el CTA enlaza a `/trabajos/python-senior` y aparece el enlace salarial `/salarios/python?experience=senior`.
- **KPI / Resultado esperado:** Mayor CTR desde tests hacia ofertas y salarios adecuados al nivel real del candidato, más tráfico viral compartido en LinkedIn.

---

### [M05-018] Conectar `/orientacion-profesional` a salarios/vacantes vivos de MySQL y corregir preguntas neutras Q4/Q5
- **Prioridad:** `P1` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Calidad Datos`
- **Archivos exactos:** `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/orientacion-profesional/page.tsx#L47-L147)`, `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/orientacion-profesional/page.tsx#L213-L253)`, `[layout.tsx](file:///home/raul/proyecto_empleo/frontend/app/orientacion-profesional/layout.tsx#L1-L14)`
- **Situación actual (Evidencia verificada):**
  1. En `orientacion-profesional/page.tsx#L47-L63`, la pregunta 4 y las opciones 1 y 2 de la pregunta 5 asignan `{ frontend: 1, backend: 1, devops: 1, data: 1 }` idéntico a las cuatro ramas, por lo que no aportan discriminación ni adaptan el resultado al nivel de experiencia o modalidad elegida.
  2. `RECOMMENDATIONS` (`#L75-L108`) hardcodea sueldos medios estáticos (`41.000€`, `43.500€`, `47.500€`, `44.000€`) desconectados de MySQL; en empates (`#L129-L142`) siempre gana la primera rama por orden (`> maxVal`); falta botón **"Anterior"** para corregir una respuesta; y el resultado no enlaza a `/test-nivel` ni a `/convertirse-en`.
- **Propuesta de implementación:**
  1. Convertir `orientacion-profesional/page.tsx` en Server Component que consulte las medias y conteos reales por categoría (`frontend`, `backend`, `cloud`, `data`) desde `seo_category_metrics` (con caché ISR 1h) y pase las métricas vivas como props al componente cliente `OrientacionQuizClient.tsx`.
  2. Hacer que la respuesta de experiencia (Q4) y modalidad (Q5) personalice las recomendaciones finales (mostrando salario P25/P50/P75 según el nivel elegido en Q4 y enlace a ofertas remotas/híbridas según Q5), añadir botón **"← Pregunta anterior"** y enlaces directos a `/test-nivel/[tech]` y `/convertirse-en/[profesion]`.
  3. **Verificación:** Completar el quiz eligiendo perfil Junior + Remoto + Datos y comprobar que muestra salario real de MySQL para Data y enlaces a `/trabajos/data-junior-remoto` y `/convertirse-en/data-scientist`.
- **KPI / Resultado esperado:** Fin de datos salariales estáticos obsoletos y mejora de relevancia en recomendaciones para junior y cambio de carrera.

---

### [M05-019] Sustituir `REGEXP` full-scan en `/comparar/[slug]` y corregir filtro roto de `csharp` y slugs duplicados
- **Prioridad:** `P1` | **Impacto:** `Rendimiento` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Optimización`
- **Archivos exactos:** `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/comparar/[slug]/page.tsx#L64-L162)`, `[opengraph-image.tsx](file:///home/raul/proyecto_empleo/frontend/app/comparar/[slug]/opengraph-image.tsx#L30-L75)`, `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/comparar/page.tsx#L38-L41)`
- **Situación actual (Evidencia verificada):**
  1. `getTechStats` (`comparar/[slug]/page.tsx#L76-L85`) y `getEntityMetrics` (`comparar/[slug]/opengraph-image.tsx#L45-L54`) lanzan `title REGEXP ... OR description_snippet REGEXP ...` para `go` y `java` en 3 queries consecutivas por entidad (6 full-table scans por carga), y para `csharp` buscan `%C# / .NET%` (`labelMap['csharp']`), lo que devuelve `0` vacantes reales.
  2. En `comparar/page.tsx#L39-L40` figuran duplicados inversos (`vue-vs-react` y `react-vs-vue`), compitiendo SEO entre sí.
- **Propuesta de implementación:**
  1. Reemplazar el query builder de `getTechStats` y `getEntityMetrics` por una sola consulta agregada `SELECT COUNT(*) AS total, SUM(CASE WHEN ... END) AS remote_cnt` cuando no exista entrada fresca en `seo_category_metrics` (para las ~25 tecnologías principales, leer `seo_category_metrics` directamente en <2ms), y añadir regla específica para `csharp`/`net` (`%c#%` OR `%.net%`).
  2. Para `go` y `java` cuando se consulte `jobs`, filtrar primero por candidatos indexables o `category` / palabras acotadas y cachear cada entidad en Redis 7 (`compare:entity:v1:${key}`, TTL `3600s`) para que `/comparar/react-vs-angular` y `/comparar/react-vs-vue` compartan caché de `react`.
  3. Unificar `comparar/page.tsx` eliminando el duplicado `vue-vs-react` (o redirigiendo inversos canónicamente hacia el orden de `ALL_COMPARE_SLUGS`).
  4. **Verificación:** Visitar `/comparar/csharp-vs-java` y comprobar que `C# / .NET` muestra vacantes y salarios reales (>0) y que el segundo hit en Redis tarda <50ms.
- **KPI / Resultado esperado:** Reducción >70% de carga CPU en MySQL al rastrear `/comparar/*` y corrección de `csharp-vs-java`.

---

### [M05-020] Constructor interactivo "A vs B" en `/comparar` y mediana/percentiles P25–P75 en `/comparar/[slug]`
- **Prioridad:** `P1` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/comparar/page.tsx#L106-L176)`, `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/comparar/[slug]/page.tsx#L106-L147)`, `[comparar.ts](file:///home/raul/proyecto_empleo/frontend/lib/comparar.ts#L1-L142)`
- **Situación actual (Evidencia verificada):**
  1. `comparar/page.tsx` solo lista 28 enlaces estáticos, aunque `COMPARE_LABELS` y `comparar/[slug]/page.tsx` soportan más de 250 combinaciones entre 64 tecnologías y 8 ciudades/remoto. El usuario no puede elegir libremente "Elemento A vs Elemento B" en la página índice.
  2. En `comparar/[slug]/page.tsx#L117-L125` solo se calcula la media aritmética (`averageSalary`), ocultando la mediana (P50) y los percentiles Junior (P25) y Senior (P75), que son clave para comparar stacks con distribuciones asimétricas (ej. Go vs PHP).
- **Propuesta de implementación:**
  1. Añadir un componente cliente `CompareBuilder.tsx` en la cabecera de `/comparar/page.tsx` con dos selectores (`Opción A` y `Opción B`, separados en Tecnologías y Ciudades) + botón `"Comparar ahora →"` que navegue a `/comparar/${a}-vs-${b}`.
  2. Usar `computeSalaryStatsSummary` en `getTechStats` (`comparar/[slug]/page.tsx#L117-L125`) para mostrar en la tabla comparativa: **Mediana (P50)**, **P25 (Junior)**, **P75 (Senior)** y barra visual dual.
  3. **Verificación:** Seleccionar `Rust` vs `Go` en el constructor de `/comparar`, navegar a `/comparar/rust-vs-go` y validar las filas de P25/P50/P75 en la tabla.
- **KPI / Resultado esperado:** Descubrimiento efectivo de las 250+ páginas comparativas y mayor valor analítico para decisiones de carrera.

---

## Hallazgos y Mejoras Detalladas (`M05-021`..`M05-035`)

### [M05-021] Sincronizar `LABELS` de `/comparar/[slug]/opengraph-image.tsx` con `comparar.ts` y eliminar fallback `41000`
- **Prioridad:** `P2` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** `[opengraph-image.tsx](file:///home/raul/proyecto_empleo/frontend/app/comparar/[slug]/opengraph-image.tsx#L17-L88)`, `[comparar.ts](file:///home/raul/proyecto_empleo/frontend/lib/comparar.ts#L1-L86)`
- **Situación actual (Evidencia verificada):**
  `comparar/[slug]/opengraph-image.tsx#L17-L28` duplica manualmente un diccionario `LABELS` reducido de 32 entradas frente a las 66 de `COMPARE_LABELS` en `frontend/lib/comparar.ts#L1-L75` (faltan `zaragoza`, `svelte`, `spring-boot`, `django`, `fastapi`, `postgresql`, `mysql`, `mongodb`, `redis`, `kafka`, `ruby`, `scala`, `elixir`, etc.), provocando que en la imagen OG aparezcan etiquetas sin formatear (`SPRING-BOOT`, `ZARAGOZA`) y búsquedas erróneas. Además, en la línea 82, si `salaries.length === 0`, devuelve `avgSalary: 41000` sintético.
- **Propuesta de implementación:**
  1. Importar directamente `COMPARE_LABELS` y `COMPARE_CITY_KEYS` desde `@/lib/comparar` en `comparar/[slug]/opengraph-image.tsx` (archivo puro sin dependencias de BD).
  2. Cuando `salaries.length < 3`, devolver `avgSalary: null` y renderizar `"N/D"` en la tarjeta OG en lugar de un `41.000€` inventado.
  3. **Verificación:** Consultar `curl -sI http://127.0.0.1:3000/comparar/fastapi-vs-django/opengraph-image` y validar respuesta `200` y etiquetado correcto (`FastAPI` vs `Django`).
- **KPI / Resultado esperado:** Cero desincronización entre la página comparativa y su imagen social en LinkedIn/X/WhatsApp.

---

### [M05-022] Activar las 40+ tecnologías de `getExpandedInterviewTech` con filtro Junior/Mid/Senior y modo práctica en `/entrevistas`
- **Prioridad:** `P1` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** `[entrevistas.ts](file:///home/raul/proyecto_empleo/frontend/lib/entrevistas.ts#L299-L395)`, `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/entrevistas/page.tsx#L86-L119)`, `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/entrevistas/[tech]/page.tsx#L168-L203)`
- **Situación actual (Evidencia verificada):**
  1. En `entrevistas.ts#L385-L395`, `EXTRA_INTERVIEW_TECHS` se inserta en `INTERVIEW_TECHS` por efecto secundario al importar el módulo y existe `getExpandedInterviewTech`, pero las páginas solo importan `getInterviewTech` y en `/entrevistas` se muestran juntas tecnologías con 9 preguntas detalladas (`react`, `python`) y otras de 3 preguntas compactas sin buscador ni filtro por categoría.
  2. En `entrevistas/[tech]/page.tsx#L175-L201`, las preguntas usan `<details>` estáticos sin filtro interactivo por nivel (`Todos / Junior / Mid / Senior`), sin botón `"Expandir/Colapsar todas"` ni seguimiento de preguntas dominadas (`Modo Práctica`).
- **Propuesta de implementación:**
  1. Limpiar el efecto secundario en `entrevistas.ts` exportando una colección única consolidada `ALL_INTERVIEW_TECHS` y usar `getExpandedInterviewTech` explícitamente en `entrevistas/[tech]/page.tsx`.
  2. Añadir un filtro interactivo ligero (componente cliente `InterviewPracticeControls.tsx` progresivo sobre los `<details>` SSR para no perder SEO ni texto en HTML inicial) con: pills de nivel (`Todas`, `Junior`, `Mid`, `Senior`), botón `"Modo autoevaluación"` (marca preguntas como *"Dominada"* / *"Repasar"* en `localStorage`) y barra de progreso.
  3. Añadir filtro por categoría (`Frontend`, `Backend`, `Cloud & DevOps`, `Data & AI`, `Mobile`) en `/entrevistas/page.tsx`.
  4. **Verificación:** Visitar `/entrevistas/fastapi` y `/entrevistas/react`, filtrar por `Senior` y verificar que solo quedan visibles las preguntas senior sin romper el HTML SSR ni el `FAQPage` JSON-LD.
- **KPI / Resultado esperado:** +35% páginas vistas por sesión en `/entrevistas` y mejor preparación práctica del candidato antes de aplicar.

---

### [M05-023] Corregir `url`/`image` vacíos y `NEXT_PUBLIC_BASE_URL` en `generateHowToSteps` (`howto.ts`)
- **Prioridad:** `P2` | **Impacto:** `SEO` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** `[howto.ts](file:///home/raul/proyecto_empleo/frontend/lib/howto.ts#L9-L51)`, `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/entrevistas/[tech]/page.tsx#L119-L127)`
- **Situación actual (Evidencia verificada):**
  En `frontend/lib/howto.ts#L14-L15`, el primer `HowToStep` emite `"url": ""` e `"image": ""` porque ningún objeto de `INTERVIEW_TECHS` define `item.url` ni `item.image`. Además, la línea 48 usa `process.env.NEXT_PUBLIC_BASE_URL || ''` produciendo `"/logo.png"` relativo si la variable no está en entorno de build, en lugar de importar `BASE_URL` desde `@/lib/constants`.
- **Propuesta de implementación:**
  1. Importar `BASE_URL` de `@/lib/constants` en `frontend/lib/howto.ts`.
  2. Construir cada `HowToStep.url` con ancla válida (`${BASE_URL}/entrevistas/${item.slug}#step-${idx + 1}`), omitir el campo `image` cuando no exista URL real válida, y usar `${BASE_URL}/logo.png` en `publisher.logo.url`.
  3. **Verificación:** Inspeccionar el `<script type="application/ld+json">` de `HowTo` en `/entrevistas/react` y validar que no contiene `""` ni URLs relativas en Rich Results Test.
- **KPI / Resultado esperado:** Schema `HowTo` 100% válido sin advertencias de propiedades vacías en Google Search Console.

---

### [M05-024] Enriquecer `/entrevistas/[tech]/opengraph-image.tsx` con datos vivos de MySQL y enlazar a `/test-nivel/[tech]`
- **Prioridad:** `P2` | **Impacto:** `SEO` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** `[opengraph-image.tsx](file:///home/raul/proyecto_empleo/frontend/app/entrevistas/[tech]/opengraph-image.tsx#L12-L80)`, `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/entrevistas/[tech]/page.tsx#L239-L252)`
- **Situación actual (Evidencia verificada):**
  `entrevistas/[tech]/opengraph-image.tsx` solo lee `entrevistas.ts` y muestra el número estático de preguntas (`9+ Preguntas...`, o fallback `20` si no encuentra la clave), sin indicar vacantes activas ni rango salarial en España. Asimismo, el sidebar de `entrevistas/[tech]/page.tsx#L239-L252` enlaza a ofertas y salarios, pero no enlaza a `/test-nivel/[tech]` cuando existe quiz técnico para esa tecnología (`python`, `react`, `sql`, `aws`, `javascript`).
- **Propuesta de implementación:**
  1. Consultar `seo_category_metrics` en `entrevistas/[tech]/opengraph-image.tsx` (fallback rápido sin bloquear) para mostrar en el badge inferior `"X ofertas activas · Salario medio Y€"` cuando haya datos reales.
  2. En `entrevistas/[tech]/page.tsx`, comprobar si `QUIZZES[tech]` (o `getQuiz(tech)`) existe y renderizar una tarjeta CTA `"Pon a prueba tu nivel de ${item.name} en 5 min → /test-nivel/${tech}"` en el sidebar.
  3. **Verificación:** Abrir `/entrevistas/react` y verificar el enlace a `/test-nivel/react` y la tarjeta OG `/entrevistas/react/opengraph-image` con conteo vivo.
- **KPI / Resultado esperado:** Flujo circular virtuoso entre preparación teórica (`/entrevistas`), evaluación (`/test-nivel`) y candidatura (`/trabajos`).

---

### [M05-025] Buscador instantáneo y filtro temático en `/glosario` + términos relacionados dinámicos en `/glosario/[term]`
- **Prioridad:** `P1` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/glosario/page.tsx#L92-L147)`, `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/glosario/[term]/page.tsx#L247-L284)`, `[glosario.ts](file:///home/raul/proyecto_empleo/frontend/lib/glosario.ts#L1-L10)`
- **Situación actual (Evidencia verificada):**
  1. `/glosario/page.tsx` renderiza más de 100 términos en bloques A–Z con enlaces de ancla alfabéticos, sin buscador en tiempo real por palabra clave ni etiquetas de área (`Frontend`, `Backend`, `Cloud`, `Datos`, `Seguridad`).
  2. En `/glosario/[term]/page.tsx#L277-L282`, el bloque lateral *"Recursos Relacionados"* repite enlaces fijos idénticos en todos los términos (como `/comparar/madrid-vs-barcelona`), desaprovechando el grafo semántico entre términos del glosario (ej. `kubernetes` ↔ `docker` ↔ `terraform` ↔ `aws`).
- **Propuesta de implementación:**
  1. Añadir un campo opcional `category?: string` o agrupar por `linkedJobsSlug` en `glosario.ts`, e incorporar un componente cliente de filtrado rápido (`GlossaryFilterClient.tsx`) que filtre las tarjetas en el navegador manteniendo el HTML completo SSR indexable.
  2. En `/glosario/[term]/page.tsx`, calcular 4 **Términos relacionados** compartiendo `linkedJobsSlug` o `linkedSalariesSlug` y sustituir el enlace fijo de Madrid vs BCN por enlaces a comparativas relevantes (`${item.linkedSalariesSlug}-vs-...` si existe en `ALL_COMPARE_SLUGS`).
  3. **Verificación:** Buscar `"kubernetes"` en `/glosario` y comprobar filtrado instantáneo <16ms, y verificar en `/glosario/docker` la aparición de términos relacionados reales (Kubernetes, CI/CD, AWS).
- **KPI / Resultado esperado:** Menor tasa de rebote en tráfico informacional SEO y +20% páginas vistas por sesión en el glosario.

---

### [M05-026] Unificar SQL de `/glosario/[term]` con `getTechSalaryTitleFilter` y corregir fechas estáticas de actualización
- **Prioridad:** `P2` | **Impacto:** `Rendimiento` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/glosario/[term]/page.tsx#L20-L68)`, `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/glosario/[term]/page.tsx#L148-L189)`
- **Situación actual (Evidencia verificada):**
  1. `getGlossaryTechData` (`glosario/[term]/page.tsx#L25-L44`) solo implementa casos especiales `REGEXP` para `java` y `go`; para `csharp`, `node`, `scrum-master`, `cloud`, etc. ejecuta `title ILIKE '%csharp%' OR category ILIKE '%csharp%'` (0 matches para C#) y escanea hasta 300 filas en cada revalidación sin consultar `seo_category_metrics`.
  2. Además, la línea 149 imprime literalmente `"Actualizado: Hoy"` en la cabecera mientras `AuthorBox` en la línea 187 pasa `date="2026-07-01"` hardcodeado, generando contradicción visible de frescura.
- **Propuesta de implementación:**
  1. Leer primero métricas salariales desde `seo_category_metrics` (cuando `linkedSalariesSlug` exista) y usar `getTechSalaryTitleFilter` de `salarios.ts` para las ofertas relacionadas, cacheando el resultado por slug en Redis (`glossary:tech:v1:${tech}`, TTL `3600s`).
  2. Reemplazar `"Actualizado: Hoy"` y `date="2026-07-01"` por una fecha real coherente (o fecha de la última oferta indexada de esa tecnología).
  3. **Verificación:** Abrir `/glosario/csharp` o `/glosario/net` y verificar que muestra ofertas y salario medio reales en lugar de vacío, y sin fechas contradictorias.
- **KPI / Resultado esperado:** Datos consistentes entre glosario y calculadoras salariales y eliminación de queries redundantes a `jobs`.

---

### [M05-027] Conectar `/certificaciones/[slug]` a demanda explícita de certificaciones en MySQL y calculadora ROI
- **Prioridad:** `P2` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/certificaciones/[slug]/page.tsx#L19-L39)`, `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/certificaciones/[slug]/page.tsx#L137-L164)`, `[certificaciones.ts](file:///home/raul/proyecto_empleo/frontend/lib/certificaciones.ts#L34-L237)`
- **Situación actual (Evidencia verificada):**
  `getRelatedJobs` (`certificaciones/[slug]/page.tsx#L19-L39`) busca únicamente `%${cert.techKey}%` (por ejemplo `%cloud%` para Google Cloud o `%fullstack%` para Scrum Master!) y se limita a `LIMIT 3` ofertas sin contar cuántas vacantes mencionan explícitamente certificaciones (`AWS`, `CKA`, `Kubernetes`, `CISSP`, `Security+`, `Scrum Master`, `PSM`) ni calcular el salario medio real en MySQL ni el retorno de inversión frente al coste del examen (`150–749 USD`).
- **Propuesta de implementación:**
  1. Añadir en `CertificationGuide` (`certificaciones.ts`) un campo `jobMatchKeywords: string[]` preciso (ej. `['scrum master', 'psm', 'agile']` para `scrum` en vez de `fullstack`; `['gcp', 'google cloud', 'cloud architect']` para `google-cloud`).
  2. Consultar en `certificaciones/[slug]/page.tsx` el conteo real de vacantes activas y su mediana salarial mediante `computeSalaryStatsSummary`, mostrándolo junto a la referencia del sector.
  3. Añadir un mini bloque **"Calculadora ROI de Certificación"** cliente (coste examen + horas de preparación vs incremento salarial estimado → meses para amortizar la inversión).
  4. **Verificación:** Visitar `/certificaciones/scrum` y `/certificaciones/google-cloud` verificando ofertas coherentes con Scrum/GCP y el cálculo de amortización interactivo.
- **KPI / Resultado esperado:** Mayor relevancia en ofertas laterales y mayor CTR hacia cursos de preparación afiliados (Udemy/Coursera).

---

### [M05-028] Deduplicar `fullstack` vs `fullstack-developer`, añadir `moderation_status` y corregir `techKey` en `/convertirse-en`
- **Prioridad:** `P2` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** `[convertirse.ts](file:///home/raul/proyecto_empleo/frontend/lib/convertirse.ts#L18-L93)`, `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/convertirse-en/[profesion]/page.tsx#L70-L82)`, `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/convertirse-en/[profesion]/page.tsx#L200-L202)`, `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/convertirse-en/[profesion]/page.tsx#L309-L315)`
- **Situación actual (Evidencia verificada):**
  1. `PROFESSIONS` (`convertirse.ts#L18-L93`) contiene dos entradas gemelas idénticas (`'fullstack'` y `'fullstack-developer'`) con el mismo título, descripción y pasos, generando contenido 100% duplicado en `/convertirse-en` y en `/convertirse-en/fullstack` vs `/convertirse-en/fullstack-developer`.
  2. En `convertirse-en/[profesion]/page.tsx#L71`, `jobsSql` omite el filtro `moderation_status`, permitiendo mostrar vacantes `pending_ai` o `flagged_ai`; la línea 201 muestra `'37.500€'` inventado cuando `averageSalary` es `null`; y la línea 310 enlaza `/trabajos/${data.techKey}`, que para varias entradas (`linux`, `rust`, `sap`, `unity`, `bi`) puede no corresponder a un slug optimizado o fallar sin mapeo.
- **Propuesta de implementación:**
  1. Mantener una única clave canónica `'fullstack-developer'` en `PROFESSIONS` (eliminando `'fullstack'` del índice/sitemap y añadiendo redirección `301` o `permanentRedirect('/convertirse-en/fullstack-developer')` para `/convertirse-en/fullstack`).
  2. Añadir el filtro estándar `moderation_status` en `jobsSql` (`#L71`), mostrar `'N/D'` (o horquilla desde `seo_category_metrics`) en lugar de `'37.500€'` hardcodeado, y mapear `jobsHref` con `KNOWN_SECTOR_SLUGS` (fallback `/?q=...`).
  3. **Verificación:** Acceder a `/convertirse-en/fullstack` (redirige 308/301 a `fullstack-developer`) y comprobar `/convertirse-en` sin tarjetas duplicadas.
- **KPI / Resultado esperado:** Eliminación de canibalización SEO interna y cumplimiento estricto de moderación de vacantes.

---

### [M05-029] Checklist de progreso persistente por fase y enlace a `/test-nivel` en `/convertirse-en/[profesion]`
- **Prioridad:** `P2` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `UX Polish`
- **Archivos exactos:** `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/convertirse-en/[profesion]/page.tsx#L213-L243)`, `[convertirse.ts](file:///home/raul/proyecto_empleo/frontend/lib/convertirse.ts#L1-L15)`
- **Situación actual (Evidencia verificada):**
  La hoja de ruta de `convertirse-en/[profesion]/page.tsx#L218-L242` es una lista estática de pasos y badges de habilidades sin posibilidad de marcar pasos completados, sin estimación de duración por etapa ni enlace directo hacia `/test-nivel` o `/entrevistas` para validar lo aprendido. Asimismo, el `<header>` (`#L169`) usa `pt-10` sin `calc(var(--nav)+24px)`.
- **Propuesta de implementación:**
  1. Crear un componente cliente ligero `RoadmapChecklist.tsx` que reciba `professionSlug` y `steps`, permita marcar cada paso o habilidad como completado guardando el progreso en `localStorage` (`portal_roadmap_v1`) y muestre una barra `% de avance`.
  2. Añadir enlaces de validación al final de la hoja de ruta hacia `/test-nivel/[tech]`, `/entrevistas/[tech]` y `/salarios/[tech]`, y corregir `pt-[calc(var(--nav)+24px)]` en `<header>`.
  3. **Verificación:** Marcar 2 pasos en `/convertirse-en/backend-developer`, recargar la página y comprobar que el progreso se conserva en `50%`.
- **KPI / Resultado esperado:** Mayor engagement recurrente de estudiantes y perfiles en reconversión hacia IT.

---

### [M05-030] Buscador en vivo, anclaje por URL y migración a tokens CSS en `FaqClient.tsx`
- **Prioridad:** `P2` | **Impacto:** `UX` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `UX Polish`
- **Archivos exactos:** `[FaqClient.tsx](file:///home/raul/proyecto_empleo/frontend/components/FaqClient.tsx#L118-L177)`
- **Situación actual (Evidencia verificada):**
  `FaqClient.tsx` renderiza acordeones con clases claras hardcodeadas (`bg-white`, `border-gray-100`, `text-gray-800`, `text-gray-650` en `#L119-L138`) que rompen el tema oscuro y desentonan con el sistema `ledger-card` (`--bg-surface`, `--text-primary`, `--border-subtle`). Además, carece de buscador de preguntas frecuentes, botón "Abrir/cerrar todas" y soporte de anclas en URL para enlazar respuestas concretas desde soporte/redes.
- **Propuesta de implementación:**
  1. Reemplazar todas las clases fijas blancas/grises por variables CSS (`bg-[var(--bg-surface)]`, `border-[var(--border-subtle)]`, `text-[var(--text-primary)]`, `text-[var(--text-secondary)]`).
  2. Añadir un input de búsqueda instantánea que filtre `categories` por `q` o `plainText`, y abrir automáticamente el ítem cuyo `#hash` coincida al montar.
  3. **Verificación:** Probar `FaqClient` en tema claro y oscuro buscando `"salario"` y comprobar contraste y filtrado correcto.
- **KPI / Resultado esperado:** Consistencia visual del sistema de diseño en modo oscuro y resolución más rápida de dudas de candidatos/empresas.

---

### [M05-031] Eliminar N+1 (31 queries) en `/ranking-empresas-it` y full-scan en JS de `/empresas` con query agregada + Redis
- **Prioridad:** `P0` | **Impacto:** `Rendimiento` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Optimización`
- **Archivos exactos:** `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/ranking-empresas-it/page.tsx#L73-L155)`, `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/empresas/page.tsx#L55-L127)`
- **Situación actual (Evidencia verificada):**
  1. En `ranking-empresas-it/page.tsx#L76-L148`, `getTopHiringCompanies` ejecuta 1 consulta `GROUP BY company LIMIT 15` y acto seguido, dentro de un `for (const row of rawCompanies)` secuencial, lanza **2 queries por empresa** (`SELECT ... FROM jobs WHERE company = $1` y `SELECT rating FROM company_reviews WHERE company_slug = $1`), totalizando **31 round-trips secuenciales** a MySQL por cada regeneración ISR.
  2. En `empresas/page.tsx#L58-L120`, `getCompanies` descarga TODAS las filas activas de `jobs` sin `LIMIT` ni agrupación SQL y procesa salarios y conteos en Node.js en cada expiración de ISR (`1800s`).
- **Propuesta de implementación:**
  1. En `ranking-empresas-it/page.tsx`, reemplazar el bucle N+1 por 2 queries en paralelo: (a) una consulta sobre `jobs` para las top empresas (`WHERE company IN (...)` o agregación en SQL con `COUNT(*)`, `SUM(remote)`) y (b) una única consulta `SELECT company_slug, AVG(rating) AS avg_rating, COUNT(*) AS reviews_count FROM company_reviews WHERE (is_hidden IS NULL OR is_hidden = FALSE) AND company_slug IN (...) GROUP BY company_slug`.
  2. En `empresas/page.tsx`, agregar en SQL (`GROUP BY company`) para obtener `jobCount` y `remoteCount` paginados y calcular `averageSalary` solo sobre las empresas mostradas (o desde caché Redis `empresas:directory:v1`, TTL `1800s` compartida con `ranking-empresas-it`).
  3. **Verificación:** Medir latencia SSR de `/ranking-empresas-it` y `/empresas` en local (`time curl -s ... > /dev/null`) y verificar en MySQL `general_log` o instrumentación que se pasa de 31 queries a <=3 queries.
- **KPI / Resultado esperado:** Reducción de latencia p95 en `ecosierraserver` de cientos de milisegundos a <40ms y menor contención de conexiones MySQL.

---

### [M05-032] Buscador en vivo, ordenación multicriterio, paginación, `CompanyLogo` y rating en `/empresas` y `/ranking-empresas-it`
- **Prioridad:** `P1` | **Impacto:** `UX` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `UX Polish`
- **Archivos exactos:** `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/empresas/page.tsx#L199-L244)`, `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/ranking-empresas-it/page.tsx#L243-L299)`
- **Situación actual (Evidencia verificada):**
  1. `/empresas/page.tsx` renderiza todas las empresas activas de la BD en una sola lista gigante (sin paginación, sin buscador por nombre, sin ordenación por salario o teletrabajo, sin `<CompanyLogo>` ni puntuación de reseñas). Además, genera un `ItemList` JSON-LD con cientos de elementos sin cota.
  2. `/ranking-empresas-it/page.tsx` muestra el top 15 ordenado solo por número de vacantes, sin `<CompanyLogo>`, sin selector para reordenar por **"Mejor salario"**, **"Mayor % teletrabajo"** o **"Mejor valoración"**, y sin enlace al directorio completo `/empresas`.
- **Propuesta de implementación:**
  1. Añadir un componente cliente `CompanyDirectoryClient.tsx` en `/empresas` con: barra de búsqueda instantánea, filtro `"Solo empresas con salario visible"` / `"Solo >50% remoto"`, selector de ordenación (`Más ofertas`, `Mayor salario`, `Más teletrabajo`, `Mejor valoradas`) y paginación de 24 tarjetas por página (limitando `ItemList` JSON-LD a las primeras 30).
  2. Integrar `<CompanyLogo company={company.name} size={10} />` (y badge de rating real si `reviewsCount > 0`) tanto en las tarjetas de `/empresas` como en las filas de `/ranking-empresas-it`, añadiendo pestañas de ordenación en `/ranking-empresas-it`.
  3. **Verificación:** Probar búsqueda de `"Indra"`, ordenación por salario y paginación en `/empresas`, comprobando ausencia de CLS al cargar logos.
- **KPI / Resultado esperado:** Mejora drástica de navegabilidad y descubrimiento de empresas empleadoras en el directorio B2C/B2B.

---

### [M05-033] Eliminar fallback `SELECT DISTINCT company` sincronizando `companies` en `/empresas/[slug]` y su OG
- **Prioridad:** `P1` | **Impacto:** `Rendimiento` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/empresas/[slug]/page.tsx#L95-L127)`, `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/empresas/[slug]/[categoria]/page.tsx#L138-L169)`, `[opengraph-image.tsx](file:///home/raul/proyecto_empleo/frontend/app/empresas/[slug]/opengraph-image.tsx#L19-L33)`
- **Situación actual (Evidencia verificada):**
  Pese a la mejora parcial en `CAT-015` (consulta inicial a `companies WHERE slug = $1`), las tres rutas conservan un fallback costoso (`SELECT DISTINCT company FROM jobs` sin `LIMIT` seguido de `rows.find(r => slugify(r.company) === companySlug)` en JS) siempre que una empresa nueva aún no exista en la tabla `companies`. En `opengraph-image.tsx#L22-L31`, ni siquiera consulta `companies` primero: ejecuta `SELECT DISTINCT company FROM jobs` **siempre**!
- **Propuesta de implementación:**
  1. Hacer que `empresas/[slug]/opengraph-image.tsx` consulte `SELECT canonical_name FROM companies WHERE slug = $1 LIMIT 1` en primer lugar, igual que `page.tsx`.
  2. Añadir una columna opcional indexada `company_slug VARCHAR(255) NULL` en `jobs` (aditiva e idempotente en `backend/consolidate_production_schema.py` con `INDEX idx_jobs_company_slug (company_slug, is_active)`) o garantizar un upsert en `companies` durante la ingesta/normalización de ofertas, acotando cualquier fallback por `LIKE` de prefijo antes de iterar con `slugify`.
  3. **Verificación:** Consultar `/empresas/empresa-inexistente` y `/empresas/telefonica/opengraph-image` y comprobar que no se dispara `SELECT DISTINCT company FROM jobs` cuando `companies` contiene el slug.
- **KPI / Resultado esperado:** Protección contra 404 scans abusivos (bots escaneando `/empresas/<random>`) y menor CPU en generación de OG images.

---

### [M05-034] Ficha de empresa rica: `CompanyLogo`, `VerifiedBadge`, `SalaryPercentileBar` y filtro por ciudad/remoto en `/empresas/[slug]`
- **Prioridad:** `P1` | **Impacto:** `UX` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/empresas/[slug]/page.tsx#L547-L613)`, `[CompanyLogo.tsx](file:///home/raul/proyecto_empleo/frontend/components/CompanyLogo.tsx#L75-L134)`, `[VerifiedBadge.tsx](file:///home/raul/proyecto_empleo/frontend/components/VerifiedBadge.tsx#L8-L18)`
- **Situación actual (Evidencia verificada):**
  La cabecera de `/empresas/[slug]/page.tsx#L547-L613` muestra un `<h1>` plano sin `<CompanyLogo>`, sin `<VerifiedBadge>` (aunque la tabla `companies` ya tiene columna `verified BOOLEAN`), sin distribución salarial `SalaryPercentileBar` (solo muestra un único número medio), y sin filtros interactivos de ciudad/modalidad dentro de sus vacantes (si la empresa tiene 80 ofertas, hay que paginar de 20 en 20 a ciegas). Además, el `<h1>` usa clases legacy `text-3xl font-extrabold text-gray-900` en lugar de tokens `--text-primary` (rompiendo modo oscuro).
- **Propuesta de implementación:**
  1. Cargar `{ verified, domain, logo_url }` desde `companies` junto al nombre canónico en `empresas/[slug]/page.tsx` y renderizar `<CompanyLogo company={companyName} size={16} />` + `{isVerified && <VerifiedBadge />}` junto al `<h1>` (corregido a `text-[var(--text-primary)]`).
  2. Calcular `computeSalaryStatsSummary(allJobs)` y renderizar `<SalaryPercentileBar />` cuando existan >=3 vacantes con salario, comparando la mediana de la empresa frente a la mediana IT nacional.
  3. Añadir filtros rápidos por URL/cliente (`?city=...&remote=1`) sobre las ofertas de la empresa sin perder los enlaces por departamento (`/empresas/[slug]/[categoria]`).
  4. **Verificación:** Abrir `/empresas/telefonica` o `/empresas/indra` en modo claro y oscuro y comprobar logo, distribución salarial y filtrado rápido por remoto.
- **KPI / Resultado esperado:** Fichas de empresa competitivas frente a Glassdoor/Landing.jobs, aumentando la retención y la atracción de leads B2B (empresas interesadas en verificarse).

---

### [M05-035] Paginación SQL `LIMIT/OFFSET` real, `logo` corporativo en `Organization` JSON-LD y canonical absoluto en `/empresas`
- **Prioridad:** `P1` | **Impacto:** `SEO` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/empresas/[slug]/page.tsx#L129-L139)`, `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/empresas/[slug]/page.tsx#L414-L491)`, `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/empresas/page.tsx#L16-L18)`
- **Situación actual (Evidencia verificada):**
  1. En `empresas/[slug]/page.tsx#L136` y `#L414-L417`, se traen hasta `500` filas completas de `jobs` (incluyendo `description_snippet`) para paginar en JS (`allJobs.slice(offset, offset + 20)`), y `itemListJsonLd` (`#L485-L490`) serializa las 500 ofertas en todas las páginas incluyendo `?page=2`.
  2. La línea 436 (`organizationJsonLd`) y línea 393 de `[categoria]/page.tsx` asignan `logo: "${BASE_URL}/og-image.png"` genérico en lugar del logo/OG de la empresa, y en `empresas/page.tsx#L17` se usa `canonical: '/empresas'` relativo en lugar de `${BASE_URL}/empresas`.
- **Propuesta de implementación:**
  1. Separar en `empresas/[slug]/page.tsx` una query ligera agregada para estadísticas/categorías y una query paginada `LIMIT 20 OFFSET $2` para las tarjetas mostradas, acotando `itemListJsonLd` a los 20 ítems de la página actual (y omitiéndolo o marcándolo correctamente si `isPaged`).
  2. Asignar `logo: "${BASE_URL}/empresas/${slug}/opengraph-image"` (o la URL real de `/api/company-logo?domain=...` si existe dominio) en `organizationJsonLd`, y usar `${BASE_URL}/empresas` en `empresas/page.tsx#L17`.
  3. **Verificación:** Inspeccionar el HTML fuente de `/empresas/indra` y comprobar `canonical` absoluto, `organizationJsonLd.logo` específico y `itemListElement.length <= 20`.
- **KPI / Resultado esperado:** HTML SSR más ligero (menos payload JSON-LD duplicado) y mayor precisión semántica en datos estructurados `Organization`.

---

## Hallazgos y Mejoras Detalladas (`M05-036`..`M05-050`)

### [M05-036] Valoración multidimensional (Salario, Remoto, Cultura, Entrevista) en `CompanyReviewForm` y `company_reviews`
- **Prioridad:** `P1` | **Impacto:** `UX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** `[CompanyReviewForm.tsx](file:///home/raul/proyecto_empleo/frontend/components/CompanyReviewForm.tsx#L12-L145)`, `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/empresas/[slug]/page.tsx#L752-L798)`, `[consolidate_production_schema.py](file:///home/raul/proyecto_empleo/backend/consolidate_production_schema.py#L397-L408)`
- **Situación actual (Evidencia verificada):**
  `CompanyReviewForm.tsx` recoge únicamente un `rating` global (1–5), `review_text` y `role` opcional, sin desglose por dimensiones clave del sector IT (compensación, flexibilidad/teletrabajo, ambiente técnico y proceso de entrevista) ni recomendación binaria (`¿Recomendarías trabajar aquí?`). Además, el formulario (`#L71-L110`) y el listado de reseñas en `empresas/[slug]/page.tsx#L730-L795` mezclan clases legacy claras (`bg-white`, `text-gray-900`, `border-gray-150`) incompatibles con el modo oscuro.
- **Propuesta de implementación:**
  1. Añadir de forma aditiva e idempotente en `backend/consolidate_production_schema.py` sobre `company_reviews` las columnas opcionales `salary_rating TINYINT NULL`, `culture_rating TINYINT NULL`, `remote_rating TINYINT NULL`, `recommends BOOLEAN NULL`, `pros VARCHAR(500) NULL`, `cons VARCHAR(500) NULL`.
  2. Actualizar `CompanyReviewForm.tsx` para permitir sub-valoraciones opcionales (1–5), campos estructurados breves (*Lo mejor* / *A mejorar*) y migrar sus estilos `bg-white`/`text-gray-900` a `ledger-card`, `--bg-surface`, `--text-primary` y `--border-subtle`.
  3. Mostrar el promedio de cada sub-dimensión en `/empresas/[slug]/page.tsx` manteniendo la etiqueta de transparencia de la Directiva Omnibus UE (`#L735-L750`).
  4. **Verificación:** Ejecutar migración idempotente `--dry-run`, enviar una reseña de prueba en local con sub-valoraciones y verificar persistencia y renderizado en modo claro y oscuro.
- **KPI / Resultado esperado:** Reseñas UGC de mayor utilidad cualitativa para candidatos y mayor tasa de participación en fichas de empresa.

---

### [M05-037] Caché Redis en `/api/company-logo`, match exacto por dominio y ampliación de `CompanyLogo` con prop `domain`/`logoUrl`
- **Prioridad:** `P2` | **Impacto:** `Rendimiento` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Optimización`
- **Archivos exactos:** `[route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/company-logo/route.ts#L68-L104)`, `[CompanyLogo.tsx](file:///home/raul/proyecto_empleo/frontend/components/CompanyLogo.tsx#L6-L97)`
- **Situación actual (Evidencia verificada):**
  1. `GET /api/company-logo` (`route.ts#L69-L76`) realiza en cada cache-miss una consulta con doble wildcard `LOWER(domain) LIKE '%${rawDomain}%' OR LOWER(canonical_name) LIKE '%${rawDomain.split('.')[0]}%'`, lo cual impide usar `idx_companies_domain` y puede asociar dominios cortos ambiguos (`go.com` con `glovo`), además de no cachear en Redis el `logo_url` resuelto o la ausencia de logo (repitiendo la query SQL y el `fetch` externo hasta 1.8s).
  2. `CompanyLogo.tsx#L6-L43` mantiene solo 37 dominios en `COMMON_DOMAINS` y no acepta una prop opcional `domain?: string | null` para cuando el servidor ya conoce el dominio desde `companies`.
- **Propuesta de implementación:**
  1. Sustituir `LIKE %...%` en `api/company-logo/route.ts#L73` por igualdad exacta indexada `LOWER(domain) = $1` (con fallback `LOWER(domain) LIKE '%.${rawDomain}'` solo para subdominios) y cachear en Redis 7 (`logo:url:v1:${rawDomain}`, TTL `86400s`) tanto la URL resuelta como el estado `'NONE'` para responder el monograma SVG al instante sin golpear MySQL.
  2. Añadir `domain?: string | null` a `CompanyLogoProps` y ampliar `COMMON_DOMAINS` con los 50 empleadores IT más frecuentes de España (`bbva`, `santander`, `caixabank`, `inditex`, `iberia`, `amadeus`, `redhat`, `datadog`, `celonis`, `travelperk`, `typeform`, `factorial`, etc.).
  3. **Verificación:** Llamar dos veces a `/api/company-logo?domain=cabify.com` y verificar que la segunda petición no ejecuta query a MySQL (cache hit Redis/CDN).
- **KPI / Resultado esperado:** Cero colisiones falsas de logos corporativos y respuesta <5ms para monogramas y logos cacheados.

---

### [M05-038] Contador mínimo, validación Turnstile previa y limpieza de timer al cerrar `ReportReviewModal`
- **Prioridad:** `P2` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `Hardening`
- **Archivos exactos:** `[ReportReviewModal.tsx](file:///home/raul/proyecto_empleo/frontend/components/ReportReviewModal.tsx#L34-L78)`, `[ReportReviewModal.tsx](file:///home/raul/proyecto_empleo/frontend/components/ReportReviewModal.tsx#L147-L217)`
- **Situación actual (Evidencia verificada):**
  En `ReportReviewModal.tsx#L65-L68`, tras un envío exitoso, se programa `setTimeout(() => { setIsOpen(false); setMessage(null); }, 3500)` sin guardar ni limpiar el `timerId` al cerrar el modal manualmente o desmontar el componente (lo que puede cerrar un modal recién reabierto). Además, la descripción exigida de mínimo 15 caracteres (`#L40`) no muestra contador visual al usuario y el botón submit (`#L211`) solo se deshabilita por `loading`, no indicando cuándo falta completar Turnstile o `goodFaith`.
- **Propuesta de implementación:**
  1. Guardar la referencia del `timeout` en un `useRef<number | null>` y limpiarla dentro de `handleClose` y en el cleanup de un `useEffect`.
  2. Mostrar contador en vivo `${explanation.trim().length}/15 mín.` bajo el `<textarea>` (`#L158`) y añadir `aria-describedby` y mensajes inline claros si falta Turnstile antes del submit.
  3. **Verificación:** Enviar un reporte en modo test, cerrar manualmente antes de 3.5s, reabrir inmediatamente el modal y comprobar que no se cierra solo ni lanza warnings de estado desmontado.
- **KPI / Resultado esperado:** Canal Notice & Action (Art. 16 DSA) libre de race conditions UI y con menor tasa de errores de validación.

---

### [M05-039] Alinear `VerifiedBadge` con tokens CSS, añadir soporte i18n y tooltip de criterios de verificación
- **Prioridad:** `P2` | **Impacto:** `UX` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `UX Polish`
- **Archivos exactos:** `[VerifiedBadge.tsx](file:///home/raul/proyecto_empleo/frontend/components/VerifiedBadge.tsx#L1-L18)`
- **Situación actual (Evidencia verificada):**
  `VerifiedBadge.tsx` usa clases de color claras estáticas (`bg-blue-50 text-blue-700 border-blue-200`, `text-blue-600`) sin soporte para modo oscuro, texto fijo en español (`"Verificada"`) sin soporte `isEnglish`, `aria-label` ausente en el SVG y sin uso actual en `/empresas/[slug]` o `/ranking-empresas-it`.
- **Propuesta de implementación:**
  1. Actualizar `VerifiedBadge.tsx` para usar los tokens del sistema (`bg-[var(--accent-tint)] text-[var(--accent-primary)] border-[var(--border-accent)]`), añadir `isEnglish?: boolean` (`"Verified"` / `"Verificada"`) y `aria-hidden="true"` en el `<svg>`.
  2. Exponer una variante compacta opcional con tooltip explicativo (`"Dominio corporativo verificado y ofertas directas"`), evitando crear falsas expectativas de verificación de reseñas (que permanecen marcadas según Directiva Omnibus UE).
  3. **Verificación:** Renderizar `<VerifiedBadge />` y `<VerifiedBadge isEnglish />` en modo claro y oscuro verificando contraste WCAG AA.
- **KPI / Resultado esperado:** Consistencia visual de señales de confianza B2B en todo el portal.

---

### [M05-040] Índice de transparencia salarial (% ofertas con sueldo visible) y metadatos en `companies` (`consolidate_production_schema.py`)
- **Prioridad:** `P1` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** `[consolidate_production_schema.py](file:///home/raul/proyecto_empleo/backend/consolidate_production_schema.py#L472-L482)`, `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/empresas/[slug]/page.tsx#L148-L173)`, `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/ranking-empresas-it/page.tsx#L105-L148)`
- **Situación actual (Evidencia verificada):**
  La tabla `companies` (`consolidate_production_schema.py#L472-L481`) solo almacena `canonical_name`, `slug`, `domain`, `logo_url` y `verified`. Por su parte, `calculateCompanyStats` en `empresas/[slug]/page.tsx#L148-L173` calcula `countWithSalary` internamente pero **descarta ese dato** y no expone ni el tamaño de muestra salarial ni el porcentaje de transparencia salarial (`countWithSalary / jobs.length`), un indicador muy valorado por desarrolladores (especialmente ante la Directiva UE 2023/970).
- **Propuesta de implementación:**
  1. Ampliar `companies` de forma aditiva e idempotente en `backend/consolidate_production_schema.py` con columnas opcionales `industry VARCHAR(120) NULL`, `headquarters VARCHAR(120) NULL`, `career_page_url VARCHAR(500) NULL`, `salary_transparency_pct TINYINT UNSIGNED NULL`.
  2. Retornar `countWithSalary` y `transparencyPct` en `calculateCompanyStats` y mostrarlos en la tarjeta salarial de `/empresas/[slug]` (`"8 de 10 ofertas publican salario (80% transparencia)"`) y en `/ranking-empresas-it`.
  3. **Verificación:** Ejecutar `python3 backend/consolidate_production_schema.py --dry-run` (o inspección SQL) y comprobar el badge de transparencia en `/empresas/[slug]`.
- **KPI / Resultado esperado:** Diferenciación competitiva centrada en transparencia retributiva e incentivo a empresas B2B para publicar sueldos.

---

### [M05-041] Implementar `/api/widget/route.ts` (HTML iframe seguro + JSON) y vista previa en vivo en `/herramientas/widget-empleo`
- **Prioridad:** `P0` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/herramientas/widget-empleo/page.tsx#L8-L134)`, `[route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/widget/vacantes-count/route.ts#L1-L163)`
- **Situación actual (Evidencia verificada):**
  En `frontend/app/herramientas/widget-empleo/page.tsx#L14`, el generador produce literalmente:
  `<iframe src="${BASE_URL}/api/widget?tech=${tech}&city=${city}&theme=${theme}" ...>`
  Sin embargo, **el endpoint `/api/widget` NO existe en el repositorio** (en `frontend/app/api/widget/` únicamente existe `vacantes-count/route.ts`). Cualquier blog, universidad o comunidad que pegue el código generado obtiene un **HTTP 404** dentro del iframe. Además, la página `/herramientas/widget-empleo` no muestra ninguna **vista previa en vivo** del widget y solo permite elegir entre 6 tecnologías y 4 ciudades.
- **Propuesta de implementación:**
  1. Crear `frontend/app/api/widget/route.ts` que acepte `tech`, `city` y `theme` (`light` | `dark`), consulte las últimas 5 vacantes activas moderadas (con caché Redis 30m y `getTechSalaryTitleFilter`) y devuelva una respuesta `text/html; charset=utf-8` autosuficiente (sin scripts externos, estilos inline escapando toda entidad HTML para prevenir XSS, enlaces con `rel="noopener"` hacia `/job/[slug]` y atribuciones a `portalempleoit.com`), permitiendo `frame-ancestors *` en su CSP específica y `Cache-Control: public, max-age=900, s-maxage=1800`.
  2. Añadir un panel de **Vista previa en tiempo real** (`<iframe src="/api/widget?..." />`) en `frontend/app/herramientas/widget-empleo/page.tsx` junto al generador de código, ampliar las opciones a las 25 tecnologías y 12 ciudades de `salarios.ts`, y añadir un modo opcional de tarjeta compacta (`height=220`).
  3. **Verificación:** Abrir `/herramientas/widget-empleo`, comprobar que el iframe de vista previa carga con `200 OK` mostrando vacantes reales en tema claro/oscuro, y probar inyección `?tech=<script>` para confirmar escape HTML estricto.
- **KPI / Resultado esperado:** Reparación de una funcionalidad rota (`404`) y captación de backlinks y tráfico referido desde comunidades, bootcamps y blogs tech.

---

### [M05-042] Corregir contratos en `/api-docs`, añadir CORS a `/api/salarios`, probar endpoints en vivo y servir `/api-docs/openapi.json`
- **Prioridad:** `P0` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/api-docs/page.tsx#L23-L115)`, `[route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/salarios/route.ts#L7-L30)`, `[route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/widget/vacantes-count/route.ts#L7-L13)`
- **Situación actual (Evidencia verificada):**
  Aunque `SEO-010` eliminó el prefijo `/api/v1/*`, `/api-docs/page.tsx` sigue documentando contratos **falsos e incompatibles** con la API real:
  1. Para `GET /api/salarios` (`#L49-L60`) documenta el query param `city` y respuesta `{"avg": 52000, "min": 38000, "max": 68000, "count": 85}`, cuando `frontend/app/api/salarios/route.ts#L19-L25` acepta `location` y `experience` (NO `city`) y devuelve `count, average, median, min, max, p25, p75`.
  2. Para `GET /api/widget/vacantes-count` (`#L64-L71`) documenta param `tech` y respuesta `{"count": 412}`, cuando `frontend/app/api/widget/vacantes-count/route.ts#L7-L13` devuelve `{ python, react, nodejs, java, devops }`.
  3. Además, la línea 110 afirma *"Todos los endpoints admiten cabeceras CORS"*, pero `/api/salarios/route.ts` **no incluye** `Access-Control-Allow-Origin` ni handler `OPTIONS` (a diferencia de `vacantes-count/route.ts#L20-L30`), ni existen endpoints documentados de `/api/stats/ccaa` y `/api/widget`.
- **Propuesta de implementación:**
  1. Corregir los parámetros y ejemplos JSON de `ENDPOINTS` en `/api-docs/page.tsx`, añadiendo también `GET /api/stats/ccaa` y `GET /api/widget` y un botón interactivo **"Probar endpoint"** (`ApiPlayground.tsx`) que lance un `fetch` en vivo mostrando el JSON real y el snippet `curl`.
  2. Añadir cabeceras CORS (`Access-Control-Allow-Origin: *`, `GET, OPTIONS`) en `/api/salarios/route.ts` (y aceptar alias `city` → `location` por compatibilidad retroactiva).
  3. Exponer un descriptor estático `GET /api-docs/openapi.json` (OpenAPI 3.1) para clientes Swagger/Postman/IA.
  4. **Verificación:** Ejecutar `curl` contra cada endpoint documentado en `/api-docs` y confirmar coincidencia 100% de claves JSON, parámetros y cabeceras `Access-Control-Allow-Origin`.
- **KPI / Resultado esperado:** Documentación técnica veraz para desarrolladores externos, cero errores de integración 400/undefined y cumplimiento real de CORS.

---

### [M05-043] Corregir fuga de conexión en `ccaaStats.ts`, añadir caché Redis y evitar clasificar `"España"` en `"Otros"`
- **Prioridad:** `P1` | **Impacto:** `Fiabilidad/DX` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** `[ccaaStats.ts](file:///home/raul/proyecto_empleo/frontend/lib/ccaaStats.ts#L12-L119)`, `[route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/stats/ccaa/route.ts#L6-L31)`
- **Situación actual (Evidencia verificada):**
  1. En `frontend/lib/ccaaStats.ts#L58-L65`, `getJobStatsByCcaa` ejecuta `const client = await pool.connect();` en la línea 58 y acto seguido realiza `const res = await pool.query(...)` en la línea 60 en lugar de `client.query(...)`, reteniendo una conexión del pool sin usarla hasta el `finally` y consumiendo otra conexión adicional para la query (riesgo de agotamiento del pool bajo concurrencia).
  2. Además, `getJobStatsByCcaa` realiza un full-scan de todos los registros activos de `jobs` sin caché Redis, y `mapLocationToCcaa` (`#L12-L33`) envía ofertas cuya localización es `"España"`, `"Spain"` o `"Todo el país"` a `"Otros"`, mezclándolas con ubicaciones internacionales no filtradas; tampoco diferencia cuando una oferta es `"Madrid (Híbrido)"` vs `"Remoto (España)"` ni devuelve mediana P50 ni tasa de teletrabajo por CCAA.
- **Propuesta de implementación:**
  1. Corregir `pool.query` → `client.query` en `ccaaStats.ts#L60` y cachear el resultado completo en Redis 7 (`stats:ccaa:v1`, TTL `1800s`) mediante `execLocalRedisCommands`.
  2. Excluir hubs extranjeros no españoles (usando el mismo criterio que `salarios.ts`) en el cálculo salarial de `ccaaStats.ts`, clasificar `'España'`/`'Spain'` claramente como `'Nacional / Multi-sede'` (separado de `'Otros'`) y añadir `medianSalary` y `remotePct` por comunidad autónoma.
  3. **Verificación:** Llamar a `GET /api/stats/ccaa` tras limpiar caché y revisar `SHOW PROCESSLIST` en MySQL verificando 1 sola conexión breve y caché Redis posterior.
- **KPI / Resultado esperado:** Eliminación de desperdicio de conexiones del pool MySQL y estadísticas regionales mucho más precisas.

---

### [M05-044] Mapa SVG coroplético interactivo de España y filtro `?tech=` en `/mapa-empleo` y `/api/stats/ccaa`
- **Prioridad:** `P1` | **Impacto:** `UX` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/mapa-empleo/page.tsx#L105-L185)`, `[route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/stats/ccaa/route.ts#L6-L31)`, `[ccaaStats.ts](file:///home/raul/proyecto_empleo/frontend/lib/ccaaStats.ts#L57-L119)`
- **Situación actual (Evidencia verificada):**
  Pese a llamarse `/mapa-empleo`, la página (`mapa-empleo/page.tsx#L115-L136`) muestra únicamente 9 cajas en una cuadrícula `grid-cols-3` (`stats.slice(0, 9)`) y una tabla inferior, sin mapa geográfico SVG de España ni interactividad alguna (no permite filtrar por tecnología como Python, React, Java o DevOps para ver dónde se paga mejor cada stack ni inspeccionar las otras comunidades autónomas haciendo clic).
- **Propuesta de implementación:**
  1. Añadir soporte opcional `?tech=` en `getJobStatsByCcaa(tech?: string)` (`ccaaStats.ts`) y en `GET /api/stats/ccaa?tech=...` (cacheado en Redis por `tech`, reutilizando `getTechSalaryTitleFilter` y validado contra lista blanca de `TECH_DETAILS` para evitar abuso de caché).
  2. Crear un componente cliente `SpainEmploymentMap.tsx` con un **mapa SVG ligero de las 17 CCAA + Remoto** (coloreado dinámicamente por densidad de vacantes o salario medio con toggle *"Ver por Vacantes / Ver por Salario"*, tooltip accesible al hover/focus y panel de detalle al hacer clic que enlaza a `/trabajos/...` y `/salarios/...`).
  3. **Verificación:** Seleccionar `"Python"` en `/mapa-empleo`, hacer clic en `Cataluña` o `Andalucía` en el SVG y comprobar actualización del panel lateral y llamada cacheada a `/api/stats/ccaa?tech=python`.
- **KPI / Resultado esperado:** Recurso visual emblemático de alto potencial de enlaces entrantes (prensa tech, universidades y blogs) y +45% de interacción en `/mapa-empleo`.

---

### [M05-045] Migrar métricas de `/tendencias` a `seo_category_metrics`, añadir comparativa semanal/mensual (delta %) y selector temporal
- **Prioridad:** `P1` | **Impacto:** `Rendimiento` | **Esfuerzo:** `M (0.5-1d)` | **Tipo:** `Optimización`
- **Archivos exactos:** `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/tendencias/page.tsx#L39-L264)`, `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/tendencias/page.tsx#L374-L531)`
- **Situación actual (Evidencia verificada):**
  1. `getTrendsData` (`tendencias/page.tsx#L39-L264`) lanza 6 consultas agregadas muy pesadas sobre `jobs` con decenas de `LIKE '%...%'` y `REGEXP` (además de descargar `LIMIT 1500` filas para salarios), pese a existir la tabla `seo_category_metrics` ya precalculada.
  2. La página muestra una fotografía estática sin evolución temporal real: no compara los últimos 7 días frente a los 7 días anteriores (o últimos 30 días vs mes previo), por lo que el usuario no sabe qué tecnologías **suben** o **bajan** en demanda/salario (que es la esencia de una página de *Tendencias*).
- **Propuesta de implementación:**
  1. Leer el ranking de tecnologías y ciudades principalmente desde `seo_category_metrics` (`route_type IN ('jobs_sector', 'city_hub')`) reduciendo de 6 full-scans a 1 query rápida sobre índices.
  2. Añadir en la consulta semanal (`#L190-L228`) la comparación `Últimos 7 días` vs `7–14 días atrás` (o una tabla histórica ligera `market_trends_snapshots` aditiva e idempotente en `consolidate_production_schema.py` poblada diariamente por el orquestador) para mostrar badges reales `+12% vs sem. ant.` o `-4%` junto a cada tecnología y modalidad.
  3. Añadir un selector cliente de vista (`Últimos 7 días` / `Últimos 30 días` / `Todas activas`) y gráfico comparativo de barras de salario vs volumen.
  4. **Verificación:** Inspeccionar `/tendencias` verificando badges de variación semanal real (`+X%`) y reducción de tiempo de consulta SQL en servidor.
- **KPI / Resultado esperado:** Transformación de `/tendencias` en un verdadero observatorio dinámico del mercado IT español con menor consumo de CPU en `ecosierraserver`.

---

### [M05-046] Evitar doble conteo remoto/híbrido en `/tendencias` y añadir `moderation_status` + filtro Java exacto en `tendencias/opengraph-image.tsx`
- **Prioridad:** `P2` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Bug/Regresión`
- **Archivos exactos:** `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/tendencias/page.tsx#L50-L64)`, `[opengraph-image.tsx](file:///home/raul/proyecto_empleo/frontend/app/tendencias/opengraph-image.tsx#L15-L40)`
- **Situación actual (Evidencia verificada):**
  1. En `tendencias/page.tsx#L50-L59`, `remoteCount` y `hybridCount` se suman independientemente con `SUM(CASE WHEN ...)`; si una oferta contiene `"remoto"` en `location` e `"híbrido"` en `description_snippet` (caso habitual en *"modelo híbrido o remoto"*), se contabiliza en **ambos** contadores, haciendo que `remotePct + hybridPct` pueda superar el 100% y dejando `onsiteCount = Math.max(0, totalJobs - remoteCount - hybridCount)` subestimado.
  2. En `tendencias/opengraph-image.tsx#L15-L25`, la consulta omite el filtro `moderation_status`, usa `title ILIKE '%java%'` (incluyendo ofertas de JavaScript como si fueran Java!) y tampoco coincide con los totales mostrados en `/tendencias`.
- **Propuesta de implementación:**
  1. Usar un `CASE` mutuamente excluyente en SQL (`WHEN hybrid_cond THEN 'hybrid' WHEN remote_cond THEN 'remote' ELSE 'onsite'`) o priorizar `work_mode` estructurado para garantizar que `remotePct + hybridPct + onsitePct === 100%`.
  2. En `tendencias/opengraph-image.tsx`, aplicar `activeModerationFilter` y leer las cifras desde `seo_category_metrics` (o usar el mismo patrón exacto para `java` sin capturar `javascript`).
  3. **Verificación:** Comprobar en `/tendencias` que `remotePct + hybridPct + onsitePct === 100` y comparar los valores mostrados en `/tendencias/opengraph-image` frente a la página principal.
- **KPI / Resultado esperado:** Integridad aritmética del 100% en gráficas de modalidad y coherencia entre OG social y datos reales.

---

### [M05-047] Soporte `?tech=` en `/api/widget/vacantes-count` y endpoint `/api/widget/badge.svg` para READMEs y blogs
- **Prioridad:** `P2` | **Impacto:** `Conversión` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Nueva Feature`
- **Archivos exactos:** `[route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/widget/vacantes-count/route.ts#L61-L163)`, `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/herramientas/widget-empleo/page.tsx#L41-L131)`
- **Situación actual (Evidencia verificada):**
  `GET /api/widget/vacantes-count` (`route.ts#L61-L135`) devuelve un objeto fijo con solo 5 tecnologías (`python, react, nodejs, java, devops`) ignorando cualquier query param `?tech=`, y además registra `console.log("Widget cargado desde referer: ...")` en el stdout de PM2 en cada hit (`#L71`) sin agregar métricas reales ni ofrecer un formato badge SVG estilo Shields.io para GitHub READMEs / portfolios.
- **Propuesta de implementación:**
  1. Soportar `?tech=<slug>` en `/api/widget/vacantes-count` leyendo `seo_category_metrics` (devolviendo `{ tech, count, averageSalaryEur, updatedAt }`) mientras se mantiene la respuesta por defecto de 5 claves cuando no se pasa `tech` (compatibilidad 100% hacia atrás).
  2. Crear `GET /api/widget/badge.svg?tech=python` que devuelva un badge SVG ligero (estilo Shields.io, CSP sandboxed `default-src 'none'`, cacheado 30m en Redis/CDN) mostrando `"Empleo Python | XXX ofertas"` y añadir el código Markdown `[![...](...)](...)` dentro de `/herramientas/widget-empleo`.
  3. Reemplazar el `console.log` de `referer` en cada petición (`#L71`) por un contador diario agregado por dominio (solo `new URL(referer).hostname` sin query ni PII) en Redis si se desea medir adopción.
  4. **Verificación:** Probar `curl -s "http://127.0.0.1:3000/api/widget/vacantes-count?tech=rust"` y `curl -sI "http://127.0.0.1:3000/api/widget/badge.svg?tech=python"`.
- **KPI / Resultado esperado:** Adopción orgánica en repositorios GitHub y portfolios de desarrolladores españoles generando tráfico y marca recurrente.

---

### [M05-048] Destacar suite de herramientas propias en `/herramientas` y corregir offset `--nav` del `<header>`
- **Prioridad:** `P2` | **Impacto:** `UX` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `UX Polish`
- **Archivos exactos:** `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/herramientas/page.tsx#L67-L217)`
- **Situación actual (Evidencia verificada):**
  1. `/herramientas/page.tsx` presenta exclusivamente enlaces externos y de afiliación (JetBrains, VS Code, Warp, DigitalOcean, Hostinger, Supabase, Udemy, Coursera) sin destacar las **herramientas interactivas gratuitas propias del portal** (`/salarios`, `/test-nivel`, `/orientacion-profesional`, `/comparar`, `/mapa-empleo`, `/herramientas/widget-empleo`, `/api-docs`).
  2. El `<header>` (`#L195`) usa `pt-10` en lugar de `pt-[calc(var(--nav)+24px)]`, quedando pegado/parcialmente oculto bajo la barra de navegación fija en ciertos viewports, a diferencia de `/salarios` y `/test-nivel`.
- **Propuesta de implementación:**
  1. Añadir una sección superior **"Herramientas Interactivas de Portal Trabajo IT"** en `/herramientas/page.tsx` con 6 tarjetas `ledger-card-interactive` enlazando directamente a las utilidades internas (Calculadora Salarial, Test de Nivel, Orientación Profesional, Comparador A vs B, Mapa de Empleo y Widget Embebible / API Docs).
  2. Actualizar la clase del `<header>` en la línea 195 a `pt-[calc(var(--nav)+24px)] pb-8` e integrar `<Breadcrumbs>` dentro del `<header>` como en el resto de páginas modernas.
  3. **Verificación:** Inspeccionar `/herramientas` en móvil (375px) y escritorio (1280px) en `ES` y `?lang=en` comprobando espaciado del navbar y enlaces internos válidos.
- **KPI / Resultado esperado:** Descubrimiento centralizado de todas las utilidades interactivas del portal y reducción de rebote en `/herramientas`.

---

### [M05-049] Retirar código muerto `ResourceCard.tsx` y reemplazar heurística `text.includes()` en `FaqClient.tsx`
- **Prioridad:** `P3` | **Impacto:** `Refactor` | **Esfuerzo:** `XS (<1h)` | **Tipo:** `Refactor`
- **Archivos exactos:** `[ResourceCard.tsx](file:///home/raul/proyecto_empleo/frontend/components/ResourceCard.tsx#L1-L28)`, `[FaqClient.tsx](file:///home/raul/proyecto_empleo/frontend/components/FaqClient.tsx#L20-L140)`
- **Situación actual (Evidencia verificada):**
  1. `frontend/components/ResourceCard.tsx` no se importa en ningún archivo del proyecto y referencia clases (`resource-card`, `card-image`) de un archivo `styles/resources.css` inexistente (`frontend/styles/` no existe).
  2. `FaqClient.tsx#L20-L116` declara `a: React.ReactNode` en la interfaz `FaqItem` (`#L8`), pero en `AccordionItem` (`#L137`) ignora `item.a` y reescribe respuestas mediante 10 `if (text.includes(...))` duros sobre `item.plainText`, lo que provoca que cualquier pregunta nueva que no coincida con esos textos pierda enlaces o que cambiar una palabra en la página padre de FAQ rompa el enlace sin aviso de TypeScript.
- **Propuesta de implementación:**
  1. Eliminar `frontend/components/ResourceCard.tsx` tras verificar cero referencias en producción/tests.
  2. En `FaqClient.tsx`, soportar enlaces estructurados en el propio dato (`links?: Array<{ label: string; href: string }>`) o renderizar segmentos estructurados en lugar de `if (text.includes(...))` hardcodeados dentro de `AccordionItem`.
  3. **Verificación:** Ejecutar `npm run typecheck` y `npm run build` en `frontend/` tras la limpieza para confirmar cero roturas y revisar `/faq`.
- **KPI / Resultado esperado:** Código frontend más mantenible, tipado seguro y eliminación de deuda técnica muerta.

---

### [M05-050] Taxonomía unificada con aliases entre `sectorParser.ts`, `salarios.ts`, `comparar.ts` y `empresas/[slug]`
- **Prioridad:** `P2` | **Impacto:** `Calidad Datos` | **Esfuerzo:** `S (1-3h)` | **Tipo:** `Refactor`
- **Archivos exactos:** `[sectorParser.ts](file:///home/raul/proyecto_empleo/frontend/lib/sectorParser.ts#L11-L70)`, `[salarios.ts](file:///home/raul/proyecto_empleo/frontend/lib/salarios.ts#L24-L70)`, `[comparar.ts](file:///home/raul/proyecto_empleo/frontend/lib/comparar.ts#L1-L75)`, `[page.tsx](file:///home/raul/proyecto_empleo/frontend/app/empresas/[slug]/page.tsx#L44-L66)`
- **Situación actual (Evidencia verificada):**
  Cada módulo mantiene diccionarios manuales independientes y ligeramente divergentes:
  - `sectorParser.ts` usa `csharp`, `dotnet`, `golang`, `ciberseguridad`, `data-analyst` en `KNOWN_SECTOR_SLUGS`.
  - `salarios.ts` usa `csharp` (`C# / .NET`), `go`, `cybersecurity`, sin aliases para `golang`, `dotnet` o `ciberseguridad`.
  - `comparar.ts` define `csharp` y `net` por separado.
  - `empresas/[slug]/page.tsx#L44-L66` mantiene un quinto mapa manual `techSlugMap` (donde `Spring Boot` y `Symfony` mapean genéricamente a `java` y `php` mientras `Laravel` pierde contexto, y falta `Rust`, `Scala`, `Terraform`, `Elixir`).
  Esto provoca enlaces cruzados perdidos o URLs inconsistentes entre fichas de empresa, glosario, entrevistas, orientación y salarios.
- **Propuesta de implementación:**
  1. Crear una fuente canónica ligera `frontend/lib/techTaxonomy.ts` (sin dependencias de BD para ser importable tanto en Server como Client Components y `opengraph-image.tsx`) con cada tecnología, su `canonicalSlug`, `displayName`, `sqlPatterns` (`['%c#%', '%.net%']`), `jobsSlug`, `salariesSlug` y `aliases` (`['golang' -> 'go', 'dotnet' -> 'csharp', 'net' -> 'csharp', 'ciberseguridad' -> 'cybersecurity']`).
  2. Hacer que `salarios.ts`, `sectorParser.ts`, `comparar.ts` y `empresas/[slug]/page.tsx` consuman esa taxonomía única para resolver rutas y filtros SQL de manera coherente.
  3. **Verificación:** Validar con un script de test unitario que todo `salariesSlug` y `jobsSlug` referenciado en `glosario.ts`, `entrevistas.ts`, `test-nivel.ts` y `empresas/[slug]` resuelve a un slug válido sin 404.
- **KPI / Resultado esperado:** Cero divergencias de slugs entre las 7+ secciones interactivas del portal y mantenimiento centralizado de nuevas tecnologías (ej. AI Engineer, Polars, Astro).
