# Índice Maestro — Auditoría de Mejora Continua (500 Mejoras · `portalempleoit.com`)

> **Fecha:** 2026-12-15 · **Modo:** `AUDIT ONLY` (solo lectura de código; cero modificaciones al código fuente)  
> **Línea base respetada:** `272 / 273` hallazgos previos cerrados en [TASKS_PROGRESO.md](file:///home/raul/proyecto_empleo/docs/auditoria_funcional/TASKS_PROGRESO.md) (único pendiente manual: `UX-005` en Cloudflare Dashboard) + post-mortems de `2026-12-06`.  
> **Restricciones de arquitectura verificadas:** Producción nativa en `ecosierraserver` (`i3-7100` 2C/4T, 16 GB RAM, NVMe: Cloudflare → `cloudflared` → `nginx` → `PM2` Next.js 15 ↔ MySQL 8 + Redis 7 + `portal-agents.service`), coste IA `0,00 €` (`FreeLLMRouter` con `google-genai >= 3.5.0`, Groq, NVIDIA NIM, OpenRouter `:free`), esquema MySQL aditivo e idempotente en [consolidate_production_schema.py](file:///home/raul/proyecto_empleo/backend/consolidate_production_schema.py), rutas runtime en `PORTAL_RUNTIME_DIR` y cero envío de PII a LLMs/Telegram.

---

## 1. Tabla Resumen Consolidada (500 Mejoras Verificadas)

| # | Módulo | Informe | Total | `P0` | `P1` | `P2` | `P3` | `XS` | `S` | `M` | `L` | `XL` | Bug/Reg. | Opt. | Feat. | UX Pol. | Hard. | Ref. | Otros* |
| :---: | :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **01** | Home, Búsqueda y Catálogo | [01_HOME_BUSQUEDA_Y_CATALOGO_OFERTAS.md](file:///home/raul/proyecto_empleo/docs/auditoria_500/01_HOME_BUSQUEDA_Y_CATALOGO_OFERTAS.md) | **50** | 9 | 26 | 11 | 4 | 7 | 34 | 9 | 0 | 0 | 23 | 10 | 2 | 9 | 2 | 4 | 0 |
| **02** | Candidato, Auth y Retención | [02_CANDIDATO_AUTH_PERFIL_Y_RETENCION.md](file:///home/raul/proyecto_empleo/docs/auditoria_500/02_CANDIDATO_AUTH_PERFIL_Y_RETENCION.md) | **50** | 4 | 34 | 11 | 1 | 3 | 38 | 9 | 0 | 0 | 12 | 6 | 14 | 11 | 4 | 3 | 0 |
| **03** | Monetización B2B, Stripe y Productos | [03_MONETIZACION_B2B_STRIPE_Y_PRODUCTOS.md](file:///home/raul/proyecto_empleo/docs/auditoria_500/03_MONETIZACION_B2B_STRIPE_Y_PRODUCTOS.md) | **50** | 4 | 27 | 15 | 4 | 15 | 28 | 6 | 1 | 0 | 11 | 9 | 16 | 7 | 4 | 3 | 0 |
| **04** | UX/UI, Diseño, A11y y CWV | [04_UX_UI_SISTEMA_DISENO_ACCESIBILIDAD_Y_CWV.md](file:///home/raul/proyecto_empleo/docs/auditoria_500/04_UX_UI_SISTEMA_DISENO_ACCESIBILIDAD_Y_CWV.md) | **50** | 6 | 19 | 21 | 4 | 5 | 40 | 4 | 1 | 0 | 16 | 10 | 2 | 10 | 5 | 7 | 0 |
| **05** | Herramientas, Salarios y Directorio | [05_HERRAMIENTAS_INTERACTIVAS_SALARIOS_Y_DIRECTORIO.md](file:///home/raul/proyecto_empleo/docs/auditoria_500/05_HERRAMIENTAS_INTERACTIVAS_SALARIOS_Y_DIRECTORIO.md) | **50** | 5 | 24 | 20 | 1 | 8 | 31 | 11 | 0 | 0 | 8 | 10 | 17 | 8 | 1 | 2 | 4 |
| **06** | SEO Técnico, pSEO y Editorial | [06_SEO_TECNICO_PSEO_EDITORIAL_Y_GROWTH.md](file:///home/raul/proyecto_empleo/docs/auditoria_500/06_SEO_TECNICO_PSEO_EDITORIAL_Y_GROWTH.md) | **50** | 6 | 27 | 13 | 4 | 6 | 38 | 6 | 0 | 0 | 24 | 19 | 4 | 2 | 0 | 1 | 0 |
| **07** | Backend Ingesta, Scrapers, NLP y Mailers | [07_BACKEND_INGESTA_SCRAPERS_NLP_Y_MAILERS.md](file:///home/raul/proyecto_empleo/docs/auditoria_500/07_BACKEND_INGESTA_SCRAPERS_NLP_Y_MAILERS.md) | **50** | 7 | 27 | 15 | 1 | 7 | 33 | 9 | 1 | 0 | 18 | 15 | 5 | 2 | 4 | 6 | 0 |
| **08** | Oficina 16 Agentes IA y LLM Router | [08_OFICINA_16_AGENTES_IA_Y_LLM_ROUTER.md](file:///home/raul/proyecto_empleo/docs/auditoria_500/08_OFICINA_16_AGENTES_IA_Y_LLM_ROUTER.md) | **50** | 6 | 31 | 10 | 3 | 5 | 35 | 10 | 0 | 0 | 10 | 27 | 3 | 0 | 7 | 3 | 0 |
| **09** | Arquitectura API, BD y Seguridad | [09_ARQUITECTURA_API_BASE_DATOS_Y_SEGURIDAD.md](file:///home/raul/proyecto_empleo/docs/auditoria_500/09_ARQUITECTURA_API_BASE_DATOS_Y_SEGURIDAD.md) | **50** | 6 | 29 | 15 | 0 | 2 | 43 | 5 | 0 | 0 | 14 | 13 | 1 | 4 | 14 | 4 | 0 |
| **10** | Admin, Métricas, Infra, CI/CD y Testing | [10_ADMIN_METRICAS_INFRA_CICD_Y_TESTING.md](file:///home/raul/proyecto_empleo/docs/auditoria_500/10_ADMIN_METRICAS_INFRA_CICD_Y_TESTING.md) | **50** | 6 | 24 | 18 | 2 | 5 | 38 | 6 | 1 | 0 | 10 | 8 | 8 | 2 | 12 | 10 | 0 |
| **—** | **TOTAL** | **10 módulos auditados (`0` duplicados)** | **500** | **59** | **268** | **149** | **24** | **63** | **358** | **75** | **4** | **0** | **146** | **127** | **72** | **55** | **53** | **43** | **4** |

*\*Nota sobre la columna `Otros`: en el módulo 05 hay 2 mejoras tipadas como `Calidad Datos` (`M05-024`, `M05-038`) y 2 como `SEO` (`M05-026`, `M05-036`).*

---

## 2. Distribución Visual de las 500 Mejoras

### Distribución por Prioridad y Esfuerzo

```mermaid
xychart-beta
    title "Distribución Global por Prioridad (Total = 500)"
    x-axis ["P0 Crítica", "P1 Alta", "P2 Media", "P3 Estructural"]
    y-axis "Número de mejoras" 0 --> 300
    bar [59, 268, 149, 24]
```

```mermaid
xychart-beta
    title "Distribución por Esfuerzo y Tipo (Total = 500)"
    x-axis ["XS (<1h)", "S (1-3h)", "M (0.5-1d)", "L (2-3d)", "Bug/Reg", "Optimiz.", "Feature", "UX Pol.", "Harden.", "Refactor"]
    y-axis "Cantidad" 0 --> 380
    bar [63, 358, 75, 4, 146, 127, 72, 55, 53, 43]
```

### Mapa de Dependencias entre Capas

```mermaid
flowchart LR
    M07["M07 Scrapers/NLP"] -->|"skills_json, seniority_level, normalized_city"| M09["M09 MySQL 8 + Redis"]
    M08["M08 16 Agentes + FreeLLMRouter"] -->|"Enriquecimiento, Juez IA, Poda GSC"| M09
    M09 -->|"Índices compuestos, caché Redis, seguridad"| M01["M01 Home/Búsqueda/Ofertas"]
    M09 -->|"Telemetría, RGPD, sesiones"| M02["M02 Candidato/Retención"]
    M01 -->|"Tráfico cualificado y CTR"| M03["M03 Monetización B2B/Stripe"]
    M05["M05 Salarios/Empresas/Widgets"] -->|"Datos vivos MySQL + viralidad"| M06["M06 SEO/pSEO/Editorial"]
    M04["M04 UX/CWV/ISR"] -->|"LCP/INP/WCAG"| M01
    M10["M10 Admin/CI-CD/Playwright/Backups"] -->|"Quality gates & rollback <10s"| M09
```

---

## 3. Top 30 Quick Wins de Mayor ROI (`P0`/`P1` con Esfuerzo `XS`/`S`/`M`)

Ordenados por su impacto directo combinado en **ingresos B2B/B2C, conversión, tráfico SEO orgánico, seguridad y estabilidad en `ecosierraserver`**:

| # | ID | Módulo | Prio · Esf. | Mejora y archivo principal | KPI / Impacto esperado |
| :---: | :---: | :---: | :---: | :--- | :--- |
| 1 | `M03-013` | M03 | `P0 · M` | Renovación y upgrade en 1 clic por `job_id` desde `/empresa-dashboard` sin duplicar ofertas — [empresa-dashboard/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/empresa-dashboard/page.tsx) | `+35%–50%` tasa de renovación B2B al bajar de 11 campos a 1 clic. |
| 2 | `M03-003` | M03 | `P0 · S` | Soportar extensión y renovación de ofertas ya destacadas (`is_featured = TRUE`) en webhook Stripe — [webhooks/stripe/route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/webhooks/stripe/route.ts) | Desbloquea ingresos recurrentes B2B por renovación anticipada. |
| 3 | `M03-008` | M03 | `P1 · S` | Habilitar Apple Pay, Google Pay, Link y SEPA Débito en Stripe Checkout eliminando `payment_method_types: ['card']` — [checkout/route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/checkout/route.ts#L218-L220) | `+8%–15%` conversión en checkout móvil y B2B europeo. |
| 4 | `M03-002` | M03 | `P0 · S` | Verificar pago real en Stripe en `/publicidad?success=true` e incluir `session_id` en `/api/checkout/newsletter` — [publicidad/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/publicidad/page.tsx) | Cero falsos positivos en reservas de patrocinio y trazabilidad 1:1. |
| 5 | `M03-030` | M03 | `P1 · M` | Convertir "Banners de Marca (79€/mes)" de `mailto:` manual a suscripción Stripe autoservicio — [publicidad/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/publicidad/page.tsx) | MRR autoservicio de patrocinadores display sin gestión manual. |
| 6 | `M03-009` | M03 | `P1 · S` | Activar `allow_promotion_codes: true` en Stripe Checkout para campañas B2B y lanzamientos — [checkout/route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/checkout/route.ts#L218-L252) | Palanca directa de cierre comercial para agencias y consultoras. |
| 7 | `M03-027` | M03 | `P1 · S` | Plan anual de Candidato Premium (`39,90 €/año`, ahorro 33%) con selector mensual/anual en `/precios` — [pricingPlans.ts](file:///home/raul/proyecto_empleo/frontend/lib/pricingPlans.ts#L48) | Aumento de LTV y caja anticipada en suscripciones B2C. |
| 8 | `M01-039` | M01 | `P0 · M` | Evitar bloqueo de popups tras `await subscribeUser` en `ApplyButton` y eliminar doble fricción — [ApplyButton.tsx](file:///home/raul/proyecto_empleo/frontend/components/ApplyButton.tsx) | Más clics completados hacia `/redirect/[id]` en iOS/Chrome móvil. |
| 9 | `M01-001` | M01 | `P0 · S` | Incluir `title_es` y `description_snippet_es` en el índice `FULLTEXT` y en `buildJobFiltersWhere` — [jobFiltersSql.ts](file:///home/raul/proyecto_empleo/frontend/lib/jobFiltersSql.ts) | `+15%–30%` de recall en búsquedas en español sobre ofertas traducidas. |
| 10 | `M01-017` | M01 | `P0 · M` | Evitar queries redundantes en `app/page.tsx` durante búsquedas y deduplicar contra `generateMetadata` con `React.cache` — [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/page.tsx) | `-60%` de carga SQL por búsqueda interactiva y menor TTFB. |
| 11 | `M01-004` | M01 | `P0 · S` | Cerrar fuga de `moderation_status` en `/ofertas-hoy`, `/mejores-ofertas-semana`, `/empleo-del-dia` y `getSimilarJobs` — [jobs.ts](file:///home/raul/proyecto_empleo/frontend/lib/jobs.ts) | Cero exposición pública de ofertas rechazadas o en cuarentena. |
| 12 | `M01-038` | M01 | `P0 · S` | Bloquear acceso y metadata en `/job/[id]` cuando `moderation_status` sea `pending_ai`/`flagged_ai`/`manual_rejected` — [job/[id]/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/job/[id]/page.tsx) | Blindaje completo de fichas frente a spam o ofertas rechazadas. |
| 13 | `M02-001` | M02 | `P0 · S` | Reenvío público anti-enumeración de verificación de correo para cuentas recién registradas sin sesión — [login/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/login/page.tsx) | `+12%–18%` activación verificada tras el registro. |
| 14 | `M02-002` | M02 | `P0 · S` | Sincronizar `users.email_verified` y `email_notifications_enabled` al confirmar DOI en `/api/subscribe/confirm` — [confirm/route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/subscribe/confirm/route.ts) | Cero desincronizaciones RGPD entre `users` y `subscribers`. |
| 15 | `M02-004` | M02 | `P0 · M` | Reparar atribución de referidos en `/api/subscribe` y limpiar estado muerto en `SubscribeForm` — [SubscribeForm.tsx](file:///home/raul/proyecto_empleo/frontend/components/SubscribeForm.tsx) | Recupera el 100% de atribuciones virales fuera de `SubscribeForm`. |
| 16 | `M05-031` | M05 | `P0 · M` | Eliminar patrón N+1 (31 queries) en `/ranking-empresas-it` y full-scan en JS de `/empresas` con query agregada + Redis — [ranking-empresas-it/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/ranking-empresas-it/page.tsx) | Latencia p95 reducida a `<40 ms` y menor carga MySQL. |
| 17 | `M05-041` | M05 | `P0 · M` | Implementar `/api/widget/route.ts` (hoy 404 en `/herramientas/widget-empleo`) con iframe seguro y vista previa — [herramientas/widget-empleo/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/herramientas/widget-empleo/page.tsx) | Repara funcionalidad rota y habilita captación orgánica de backlinks. |
| 18 | `M05-002` | M05 | `P0 · M` | Motor fiscal Bruto → Neto real (IRPF 2026 estatal/autonómico + SS + 12/14 pagas) en `SalariosCalculator` — [SalariosCalculator.tsx](file:///home/raul/proyecto_empleo/frontend/components/SalariosCalculator.tsx) | `+30%–45%` tiempo en página y captación orgánica de queries salariales. |
| 19 | `M06-017` | M06 | `P0 · M` | Resolver canibalización triple entre `/trabajo-[ciudad]`, `/empleo-tech/[ciudad]` y `/trabajos/*-en-*` — [CityLandingPage.tsx](file:///home/raul/proyecto_empleo/frontend/components/CityLandingPage.tsx) | Concentra señales y PageRank en 1 único hub canónico por ciudad. |
| 20 | `M06-001` | M06 | `P0 · S` | Completar cobertura pSEO en `editorial.xml` y excluir `/afiliados-empresa` — [sitemaps/editorial.xml/route.ts](file:///home/raul/proyecto_empleo/frontend/app/sitemaps/editorial.xml/route.ts) | +100% descubrimiento de landings verticales indexables en Googlebot. |
| 21 | `M06-019` | M06 | `P0 · S` | Suprimir salarios ficticios hardcoded (`38.500€`/`48.000€`...) en landings pSEO — [pseoMatrix.ts](file:///home/raul/proyecto_empleo/frontend/lib/pseoMatrix.ts) | 100% veracidad estadística en métricas públicas y mejora E-E-A-T. |
| 22 | `M07-033` | M07 | `P0 · M` | Eliminar falsos positivos `LIKE '%go%'`/`'%ai%'`/`'%c%'` en segmentación de alertas email (`send_*.py` y `mailer.py`) — [mailer.py](file:///home/raul/proyecto_empleo/backend/mailer.py) | Mayor CTR en alertas de empleo y menor tasa de bajas. |
| 23 | `M07-028` | M07 | `P0 · M` | Añadir caché Redis en `translator.py`, validación anti-`PROTTECH*` huérfanos y fallback a `FreeLLMRouter` — [translator.py](file:///home/raul/proyecto_empleo/backend/logic/translator.py) | Cero títulos rotos con `PROTTECH*` y `-40%` llamadas externas repetidas. |
| 24 | `M07-050` | M07 | `P0 · XS` | Evitar re-envío de ofertas ya indexadas (`google_indexed_at IS NOT NULL`) en `index_new_jobs.py` — [index_new_jobs.py](file:///home/raul/proyecto_empleo/backend/index_new_jobs.py) | Ahorro inmediato del `40%–70%` de cuota diaria de Google Indexing API. |
| 25 | `M08-010` | M08 | `P0 · M` | Semáforo de concurrencia (`MAX_CONCURRENT_HEAVY_AGENTS = 2`) y guardia CPU en `ecosierraserver` (2C/4T) — [orchestrator.py](file:///home/raul/proyecto_empleo/backend/agents/orchestrator.py) | Cero picos de `loadavg > 4` nocturnos y TTFB `<200 ms` estable en Next.js. |
| 26 | `M08-003` | M08 | `P0 · S` | Cooldown compartido en Redis por proveedor LLM ante HTTP `429` o timeout entre subprocesos — [llm_router.py](file:///home/raul/proyecto_empleo/backend/agents/llm_router.py) | Cero reintentos redundantes entre agentes y menor tasa de fallo LLM. |
| 27 | `M09-001` | M09 | `P0 · S` | Eliminar predicados no-sargables `COALESCE(expired_at, created_at)` en `deactivate_expired_jobs.py` — [deactivate_expired_jobs.py](file:///home/raul/proyecto_empleo/backend/deactivate_expired_jobs.py) | `>85%` reducción de CPU e I/O en la purga diaria MySQL. |
| 28 | `M09-020` | M09 | `P0 · S` | Cerrar condición *fail-OPEN* en `middleware.ts` al verificar revocación de sesión `/admin/*` — [middleware.ts](file:///home/raul/proyecto_empleo/frontend/middleware.ts) | Cero acceso temporal con sesiones admin revocadas bajo carga. |
| 29 | `M10-001` | M10 | `P0 · S` | Exigir sesión válida y rate limiting en `DELETE /api/admin/auth` (evitar revocación global no autenticada) — [api/admin/auth/route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/admin/auth/route.ts) | Cierra vector de DoS no autenticado sobre todas las sesiones admin. |
| 30 | `M10-032` | M10 | `P0 · S` | Snapshot `.next` para rollback instantáneo y sincronización Nginx/systemd en `deploy_server.yml` — [.github/workflows/deploy_server.yml](file:///home/raul/proyecto_empleo/.github/workflows/deploy_server.yml) | MTTR en despliegue fallido reducido de `3–4 min` a `<10 s`. |

---

## 4. Top 15 Apuestas Estratégicas (Esfuerzo `L` e Iniciativas Estructurales `M`)

> **Transparencia exacta:** De las 500 mejoras auditadas, **4** fueron estimadas explícitamente como esfuerzo **`L (2-3d)`** (`M03-019`, `M04-003`, `M07-008`, `M10-024`) y **0** como `XL`. Se completan las **15 apuestas estratégicas** con las **11 iniciativas `M (0.5-1d)`** de mayor transformación de producto, arquitectura y crecimiento a medio plazo.

| # | ID | Módulo | Prio · Esf. | Apuesta estratégica | Valor transformador |
| :---: | :---: | :---: | :---: | :--- | :--- |
| 1 | **`M04-003`** | M04 | `P0 · L` | **Desbloquear ISR/estático en rutas públicas** eliminando `await headers()` incondicional en `RootLayout` — [layout.tsx](file:///home/raul/proyecto_empleo/frontend/app/layout.tsx) | Reduce TTFB de `>180–350 ms` a `<40 ms` y alivia MySQL/CPU en `ecosierraserver`. |
| 2 | **`M03-019`** | M03 | `P1 · L` | **Packs Multi-Vacante B2B (`3x Pro`, `5x Pro`, `10x Enterprise`)** con bolsa de créditos (`recruiter_credits`) — [pricingPlans.ts](file:///home/raul/proyecto_empleo/frontend/lib/pricingPlans.ts) | Multiplica el ticket medio B2B (ACV de `19 €` a `49–390 €`) y fideliza consultoras. |
| 3 | **`M07-008`** | M07 | `P1 · L` | **Conector TDM-compliant para APIs públicas ATS (Greenhouse, Lever, Ashby)** en empresas tech España/EMEA — [backend/scrapers/](file:///home/raul/proyecto_empleo/backend/scrapers/__init__.py) | `+150–300` vacantes tech de primer nivel directas de empresa sin intermediarios. |
| 4 | **`M10-024`** | M10 | `P1 · L` | **Suite E2E Playwright para flujos críticos** (Admin 2FA, Búsqueda, Cookies RGPD, Checkout Stripe) — [frontend/tests/](file:///home/raul/proyecto_empleo/frontend/tests) | Bloquea regresiones de hidratación, middleware y checkout antes de llegar a producción. |
| 5 | **`M07-011`** | M07 | `P0 · M` | **Pipeline NLP determinista (`0 €`) en ingesta** para poblar `skills_json`, `seniority_level` y `normalized_city` — [classifier.py](file:///home/raul/proyecto_empleo/backend/logic/classifier.py) | Convierte el catálogo en un grafo estructurado para búsqueda, pSEO y alertas sin coste LLM. |
| 6 | **`M02-026`** | M02 | `P1 · M` | **Pipeline personal de candidaturas** (*Guardada → Aplicada → Entrevista → Descartada*) + notas privadas — [mi-perfil/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/mi-perfil/page.tsx) | Transforma visitas puntuales en uso diario recurrente como CRM personal de empleo. |
| 7 | **`M05-003`** | M05 | `P1 · M` | **Simulador Cuenta Ajena vs Autónomo / Contractor Internacional** (EUR/USD/GBP) — [SalariosCalculator.tsx](file:///home/raul/proyecto_empleo/frontend/components/SalariosCalculator.tsx) | Posicionamiento diferencial para talento remoto España working-for-US/EU. |
| 8 | **`M05-034`** | M05 | `P1 · M` | **Fichas de empresa ricas** (`CompanyLogo`, `VerifiedBadge`, `SalaryPercentileBar`, reseñas y filtro ciudad/remoto) — [empresas/[slug]/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/empresas/[slug]/page.tsx) | Convierte `/empresas/*` en activo de retención B2C y gancho B2B para reclamar perfil. |
| 9 | **`M03-018`** | M03 | `P1 · M` | **Analítica temporal B2B (14/30d)** de impresiones, clics, CTR y benchmark sectorial en `/empresa-dashboard` — [empresa-dashboard/page.tsx](file:///home/raul/proyecto_empleo/frontend/app/empresa-dashboard/page.tsx) | Demuestra ROI cuantificable a recruiters y eleva la recompra recurrente. |
| 10 | **`M03-047`** | M03 | `P1 · M` | **Inventario publicitario directo (`79 €/mes`)** en `AdBanner.tsx` con prioridad sobre AdSense — [AdBanner.tsx](file:///home/raul/proyecto_empleo/frontend/components/AdBanner.tsx) | Monetización display nativa 100% inmune a ad-blockers y consentimiento de terceros. |
| 11 | **`M08-001`** | M08 | `P1 · M` | **Caché semántica/determinista en Redis para `FreeLLMRouter`** (`generate_structured` y `decide`) — [llm_router.py](file:///home/raul/proyecto_empleo/backend/agents/llm_router.py) | Reduce `20%–35%` el consumo de cuota diaria gratuita y acelera pipelines de agentes. |
| 12 | **`M09-012`** | M09 | `P1 · M` | **Capa unificada de caché JSON en Redis (`PooledLocalRedisClient`)** compartida entre Next.js y PM2 — [db.ts](file:///home/raul/proyecto_empleo/frontend/lib/db.ts) | Protege MySQL en la CPU `i3-7100` frente a picos de tráfico y bots. |
| 13 | **`M09-030`** | M09 | `P0 · M` | **Motor transaccional completo ARSOLP** en `gdprSubject.ts` cubriendo el 100% de tablas PII — [gdprSubject.ts](file:///home/raul/proyecto_empleo/frontend/lib/gdprSubject.ts) | Cumplimiento RGPD auditable de extremo a extremo ante inspecciones o solicitudes. |
| 14 | **`M10-023`** | M10 | `P0 · M` | **Unificación del runner `npm test`** en TypeScript eliminando compilaciones manuales en `/tmp` — [package.json](file:///home/raul/proyecto_empleo/frontend/package.json) | Cero tests huérfanos en CI y validación local en 1 comando. |
| 15 | **`M10-042`** | M10 | `P0 · M` | **Verificación `rclone check` y simulacro automatizado de restauración MySQL** desde Cloudflare R2 — [backup_mysql.sh](file:///home/raul/proyecto_empleo/scripts/backup_mysql.sh) | Garantía empírica de recuperación ante desastre (RPO/RTO verificado). |

---

## 5. Hoja de Ruta de Ejecución en 4 Olas (y Dependencias Cruzadas)

### Ola 1 — Contención `P0`, Seguridad, Veracidad y Quick Wins Críticos (`58` mejoras)
- **Objetivo:** Cerrar brechas de seguridad/RGPD (`M09-020..022`, `M09-030..031`, `M10-001..002`, `M10-015`, `M01-004`, `M01-038`), reparar bugs de conversión/checkout (`M01-039`, `M03-001..003`, `M03-013`, `M02-001..004`), estabilizar `ecosierraserver` (`M08-010`, `M08-003`, `M09-001`, `M05-031`, `M01-017`) y corregir canibalizaciones/datos falsos SEO (`M06-001..002`, `M06-017..019`, `M07-033`, `M07-050`).
- **Dependencias cruzadas clave:**
  - *MySQL (`consolidate_production_schema.py`) → Backend/Frontend:* Añadir índices `FULLTEXT` en `title_es`/`description_snippet_es` (`M01-001`), columna `seniority_level`/`skills_json`/`normalized_city` (`M01-002`, `M07-011`) y `last_refresh_at` en `blog_posts` (`M08-029`) **antes** de activar las queries frontend de `M01` y `M07`.
  - *Infra/CI (`M10-023`, `M10-032`, `M10-042`):* Unificar `npm test` y snapshot rollback `.next` al inicio de la ola para proteger todos los despliegues posteriores.

### Ola 2 — Crecimiento `P1`: Monetización, Retención, SEO/GEO y Observabilidad (`265` mejoras)
- **Objetivo:** Escalar ingresos B2B/B2C (`M03-008..009`, `M03-015`, `M03-027`, `M03-030`, `M03-047`, `M03-048`), retención de candidatos (`M02-011`, `M02-021`, `M02-023`, `M02-026`, `M02-036..038`), calculadoras/directorio con datos reales (`M05-003`, `M05-009`, `M05-016`, `M05-032`, `M05-034`, `M05-044..045`), tráfico SEO/pSEO/GEO (`M06-003..008`, `M06-011..012`, `M06-021..026`, `M06-032..034`, `M06-039..047`) y optimización de agentes/caché (`M08-001`, `M08-004`, `M08-012`, `M08-024`, `M08-026..028`, `M09-012`, `M09-014`).
- **Dependencias cruzadas clave:**
  - `M07-011` (`skills_json`) desbloquea `M07-040` (newsletter personalizada), `M06-025` (pSEO sin falsos positivos), `M01-007` (filtros) y `M02-021` (push segmentado).
  - `M09-012` (helper Redis) + `M09-014` (revalidación interna) preceden a la caché de `M05-045` (`/tendencias`) y `M06-023` (landings ISR).

### Ola 3 — Escala, Pulido UX y Refactorización `P2` (`149` mejoras)
- **Objetivo:** Elevar el acabado visual y accesibilidad (`M04-026..046`), refactorizar deuda técnica en parsers, mailers y endpoints (`M07-007..047`, `M09-009..050`, `M10-011..049`), perfeccionar comparadores, perfiles y tests secundarios (`M05-010..050`, `M02-032..049`) y afinar telemetría y alertas de la Oficina de Agentes (`M08-006..043`).

### Ola 4 — Apuestas Estratégicas `L` y Mejoras Estructurales `P3` (`28` mejoras)
- **Objetivo:** Ejecutar los 4 proyectos `L` de mayor calado (`M04-003` ISR global sin `headers()`, `M03-019` Packs B2B con bolsa de créditos, `M07-008` Conector ATS Greenhouse/Lever/Ashby, `M10-024` Suite E2E Playwright) junto a las 24 mejoras `P3` de largo alcance y saneamiento final de deuda.

---

## 6. Checklist Ejecutable por Lotes (500 / 500)

### Ola 1 — Contención `P0` y Quick Wins Críticos (`58` mejoras)
- [ ] **M01 (`9`):** `M01-001..005`, `M01-016..017`, `M01-038..039` → [01_HOME_BUSQUEDA_Y_CATALOGO_OFERTAS.md](file:///home/raul/proyecto_empleo/docs/auditoria_500/01_HOME_BUSQUEDA_Y_CATALOGO_OFERTAS.md)
- [ ] **M02 (`4`):** `M02-001..004` → [02_CANDIDATO_AUTH_PERFIL_Y_RETENCION.md](file:///home/raul/proyecto_empleo/docs/auditoria_500/02_CANDIDATO_AUTH_PERFIL_Y_RETENCION.md)
- [ ] **M03 (`4`):** `M03-001..003`, `M03-013` → [03_MONETIZACION_B2B_STRIPE_Y_PRODUCTOS.md](file:///home/raul/proyecto_empleo/docs/auditoria_500/03_MONETIZACION_B2B_STRIPE_Y_PRODUCTOS.md)
- [ ] **M04 (`5`):** `M04-001..002`, `M04-004..006` → [04_UX_UI_SISTEMA_DISENO_ACCESIBILIDAD_Y_CWV.md](file:///home/raul/proyecto_empleo/docs/auditoria_500/04_UX_UI_SISTEMA_DISENO_ACCESIBILIDAD_Y_CWV.md)
- [ ] **M05 (`5`):** `M05-001..002`, `M05-031`, `M05-041..042` → [05_HERRAMIENTAS_INTERACTIVAS_SALARIOS_Y_DIRECTORIO.md](file:///home/raul/proyecto_empleo/docs/auditoria_500/05_HERRAMIENTAS_INTERACTIVAS_SALARIOS_Y_DIRECTORIO.md)
- [ ] **M06 (`6`):** `M06-001..002`, `M06-017..019`, `M06-031` → [06_SEO_TECNICO_PSEO_EDITORIAL_Y_GROWTH.md](file:///home/raul/proyecto_empleo/docs/auditoria_500/06_SEO_TECNICO_PSEO_EDITORIAL_Y_GROWTH.md)
- [ ] **M07 (`7`):** `M07-001`, `M07-011`, `M07-021`, `M07-028`, `M07-033..034`, `M07-050` → [07_BACKEND_INGESTA_SCRAPERS_NLP_Y_MAILERS.md](file:///home/raul/proyecto_empleo/docs/auditoria_500/07_BACKEND_INGESTA_SCRAPERS_NLP_Y_MAILERS.md)
- [ ] **M08 (`6`):** `M08-003`, `M08-010..011`, `M08-019..020`, `M08-029` → [08_OFICINA_16_AGENTES_IA_Y_LLM_ROUTER.md](file:///home/raul/proyecto_empleo/docs/auditoria_500/08_OFICINA_16_AGENTES_IA_Y_LLM_ROUTER.md)
- [ ] **M09 (`6`):** `M09-001`, `M09-020..022`, `M09-030..031` → [09_ARQUITECTURA_API_BASE_DATOS_Y_SEGURIDAD.md](file:///home/raul/proyecto_empleo/docs/auditoria_500/09_ARQUITECTURA_API_BASE_DATOS_Y_SEGURIDAD.md)
- [ ] **M10 (`6`):** `M10-001..002`, `M10-015`, `M10-023`, `M10-032`, `M10-042` → [10_ADMIN_METRICAS_INFRA_CICD_Y_TESTING.md](file:///home/raul/proyecto_empleo/docs/auditoria_500/10_ADMIN_METRICAS_INFRA_CICD_Y_TESTING.md)

### Ola 2 — Crecimiento `P1`: Conversión, SEO, Retención y Eficiencia (`265` mejoras)
- [ ] **M01 (`26`):** `M01-006..010`, `M01-012..014`, `M01-018..020`, `M01-022..024`, `M01-026..027`, `M01-032..034`, `M01-040..041`, `M01-043..045`, `M01-049..050`
- [ ] **M02 (`34`):** `M02-005..019`, `M02-021..031`, `M02-036..043`
- [ ] **M03 (`26`):** `M03-004..009`, `M03-011`, `M03-014..018`, `M03-025`, `M03-027`, `M03-029..030`, `M03-034..035`, `M03-037..038`, `M03-041..042`, `M03-044..045`, `M03-047..048`
- [ ] **M04 (`19`):** `M04-007..025`
- [ ] **M05 (`24`):** `M05-003..009`, `M05-011`, `M05-016..020`, `M05-022`, `M05-025`, `M05-032..036`, `M05-040`, `M05-043..045`
- [ ] **M06 (`27`):** `M06-003..008`, `M06-011..012`, `M06-020..026`, `M06-032..034`, `M06-037..041`, `M06-044..047`
- [ ] **M07 (`26`):** `M07-002..006`, `M07-012..016`, `M07-022..024`, `M07-029..030`, `M07-035..040`, `M07-044..046`, `M07-048..049`
- [ ] **M08 (`31`):** `M08-001..002`, `M08-004..005`, `M08-007..008`, `M08-012..014`, `M08-016..018`, `M08-021..024`, `M08-026..028`, `M08-030`, `M08-035..037`, `M08-039..040`, `M08-044..046`, `M08-048..050`
- [ ] **M09 (`29`):** `M09-002..008`, `M09-012..015`, `M09-023..028`, `M09-032..037`, `M09-039..042`, `M09-046..047`
- [ ] **M10 (`23`):** `M10-003..010`, `M10-016..019`, `M10-025..027`, `M10-033..038`, `M10-043`, `M10-046`

### Ola 3 — Escala, Pulido UX y Refactorización `P2` (`149` mejoras)
- [ ] **M01 (`11`):** `M01-011`, `M01-021`, `M01-025`, `M01-028`, `M01-030`, `M01-035..036`, `M01-042`, `M01-046..048`
- [ ] **M02 (`11`):** `M02-020`, `M02-032..035`, `M02-044..049`
- [ ] **M03 (`15`):** `M03-010`, `M03-012`, `M03-020..021`, `M03-023..024`, `M03-026`, `M03-028`, `M03-031`, `M03-036`, `M03-039..040`, `M03-043`, `M03-049..050`
- [ ] **M04 (`21`):** `M04-026..046`
- [ ] **M05 (`20`):** `M05-010`, `M05-012..015`, `M05-021`, `M05-023..024`, `M05-026..030`, `M05-037..039`, `M05-046..048`, `M05-050`
- [ ] **M06 (`13`):** `M06-009..010`, `M06-015..016`, `M06-028..030`, `M06-035..036`, `M06-042..043`, `M06-049..050`
- [ ] **M07 (`15`):** `M07-007`, `M07-009..010`, `M07-017..020`, `M07-025..027`, `M07-032`, `M07-041..043`, `M07-047`
- [ ] **M08 (`10`):** `M08-006`, `M08-009`, `M08-025`, `M08-031..033`, `M08-038`, `M08-041..043`
- [ ] **M09 (`15`):** `M09-009..011`, `M09-016..019`, `M09-029`, `M09-038`, `M09-043..045`, `M09-048..050`
- [ ] **M10 (`18`):** `M10-011..014`, `M10-020..022`, `M10-028..030`, `M10-039..041`, `M10-044..045`, `M10-047..049`

### Ola 4 — Apuestas Estratégicas `L` y Mejoras `P3` (`28` mejoras)
- [ ] **M01 (`4`):** `M01-015`, `M01-029`, `M01-031`, `M01-037`
- [ ] **M02 (`1`):** `M02-050`
- [ ] **M03 (`5`):** `M03-019` (`L`), `M03-022`, `M03-032..033`, `M03-046`
- [ ] **M04 (`5`):** `M04-003` (`L`), `M04-047..050`
- [ ] **M05 (`1`):** `M05-049`
- [ ] **M06 (`4`):** `M06-013..014`, `M06-027`, `M06-048`
- [ ] **M07 (`2`):** `M07-008` (`L`), `M07-031`
- [ ] **M08 (`3`):** `M08-015`, `M08-034`, `M08-047`
- [ ] **M09 (`0`):** —
- [ ] **M10 (`3`):** `M10-024` (`L`), `M10-031`, `M10-050`
