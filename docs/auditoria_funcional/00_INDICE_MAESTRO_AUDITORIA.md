# Auditoría Integral Funcional, UX, SEO, Backend y Agentes — `portalempleoit.com`

> **Fecha de auditoría:** 2026-12-06 (`HEAD = c1c80d7`)  
> **Modo de ejecución:** 100% consultivo (`AUDIT ONLY`), sin modificaciones al código fuente.  
> **Cobertura real:** Stack nativo completo en `ecosierraserver` (`cloudflared` → `nginx` → `PM2` Next.js 15 ↔ MySQL 8 + Redis 7 + 15 agentes autónomos Python + scrapers + mailers + CI/CD) + navegación en vivo en modo solo lectura sobre `https://portalempleoit.com` (Desktop `1440×900` y Móvil `390×844`).  
> **Criterio de producto aplicado:** Fricción cero para candidatos sin sesión iniciada (`localStorage` / persistencia de intención a través de `/login` ↔ `/registro` ↔ `/recuperar-password` ↔ `/verificar-email` con sincronización automática tras autenticar).

---

## 1. Resumen Ejecutivo y Conteo Consolidado

Se documentan **273 hallazgos únicos verificados** (con `0` enlaces rotos y deduplicación estricta entre módulos), distribuidos en 8 módulos especializados:

| Módulo | Informe | Prefijo | Total | P0 Crítico | P1 Alto | P2 Medio | P3 Bajo | % del Total |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **1. Autenticación, Sesiones y Flujos del Candidato (Fricción Cero)** | [01_AUTENTICACION_SESIONES_Y_FLUJOS_CANDIDATO.md](file:///home/raul/proyecto_empleo/docs/auditoria_funcional/01_AUTENTICACION_SESIONES_Y_FLUJOS_CANDIDATO.md) | `CAND` | **41** | 5 | 29 | 7 | 0 | 15.0% |
| **2. Búsqueda, Catálogo, Fichas de Oferta y Herramientas Interactivas** | [02_BUSQUEDA_CATALOGO_FICHAS_Y_HERRAMIENTAS_INTERACTIVAS.md](file:///home/raul/proyecto_empleo/docs/auditoria_funcional/02_BUSQUEDA_CATALOGO_FICHAS_Y_HERRAMIENTAS_INTERACTIVAS.md) | `CAT` | **28** | 2 | 20 | 6 | 0 | 10.3% |
| **3. Empresas, Monetización, Checkout Stripe y Productos de Pago** | [03_EMPRESAS_MONETIZACION_STRIPE_Y_B2B.md](file:///home/raul/proyecto_empleo/docs/auditoria_funcional/03_EMPRESAS_MONETIZACION_STRIPE_Y_B2B.md) | `B2B` | **36** | 8 | 20 | 8 | 0 | 13.2% |
| **4. UX/UI, Accesibilidad (WCAG 2.2 AA), Móvil, PWA y Rendimiento Web** | [04_UX_UI_ACCESIBILIDAD_MOVIL_Y_RENDIMIENTO_WEB.md](file:///home/raul/proyecto_empleo/docs/auditoria_funcional/04_UX_UI_ACCESIBILIDAD_MOVIL_Y_RENDIMIENTO_WEB.md) | `UX` | **24** | 5 | 11 | 8 | 0 | 8.8% |
| **5. SEO Técnico, pSEO, Sitemaps, Feeds y Motor Editorial** | [05_SEO_TECNICO_PSEO_EDITORIAL_Y_GROWTH.md](file:///home/raul/proyecto_empleo/docs/auditoria_funcional/05_SEO_TECNICO_PSEO_EDITORIAL_Y_GROWTH.md) | `SEO` | **32** | 4 | 19 | 7 | 2 | 11.7% |
| **6. Paneles Admin, Gobernanza, Métricas, Consentimiento y Cumplimiento Legal** | [06_ADMIN_GOBERNANZA_METRICAS_Y_CUMPLIMIENTO_LEGAL.md](file:///home/raul/proyecto_empleo/docs/auditoria_funcional/06_ADMIN_GOBERNANZA_METRICAS_Y_CUMPLIMIENTO_LEGAL.md) | `ADM` | **34** | 4 | 21 | 9 | 0 | 12.5% |
| **7. Backend Python, Scrapers, Ingesta, Mailers y Modelo MySQL** | [07_BACKEND_SCRAPERS_INGESTA_MAILERS_Y_DATOS.md](file:///home/raul/proyecto_empleo/docs/auditoria_funcional/07_BACKEND_SCRAPERS_INGESTA_MAILERS_Y_DATOS.md) | `BACK` | **42** | 7 | 23 | 12 | 0 | 15.4% |
| **8. Orquestador, 15 Agentes Autónomos, Cumplimiento SecLegal, CI/CD e Infraestructura** | [08_ORQUESTADOR_15_AGENTES_IA_CI_CD_E_INFRAESTRUCTURA.md](file:///home/raul/proyecto_empleo/docs/auditoria_funcional/08_ORQUESTADOR_15_AGENTES_IA_CI_CD_E_INFRAESTRUCTURA.md) | `AGT` | **36** | 3 | 21 | 12 | 0 | 13.2% |
| **TOTAL CONSOLIDADO** | **8 módulos auditados** | — | **273** | **38** | **164** | **69** | **2** | **100%** |

### Distribución por Severidad

- **P0 - Crítico (`38`):** Fallos bloqueantes en producción o flujos rotos de extremo a extremo (bloqueo/pérdida de favoritos sin sesión, bucles de redirección, hidratación React `#418` global, checkout B2B/informes desviado a PayPal sin activación, newsletter sponsors pagados no enviados, barra CTA oculta tras `StickyMobileAd`, CSRF bloqueando RFC 8058, borrado RGPD roto, bug `'todas'` en mailers, permisos denegados en `messenger`, ofertas no-IT/US colándose sin filtro).
- **P1 - Alto (`164`):** Errores funcionales graves, pérdida de conversión, inconsistencias de datos/moneda (`USD` vs `EUR`), problemas móviles (`<44px`, colisiones de overlays), colisiones sitemap/JSON-LD, fallos de idempotencia Stripe y bugs operativos en agentes/scrapers.
- **P2 - Medio (`69`):** Deuda estructural, carencias de UX/a11y, optimizaciones de consultas SQL/índices, edge cases en herramientas interactivas y mejoras de observabilidad/CI.
- **P3 - Bajo/Mejora (`2`):** Pulido incremental y mejoras menores.

```mermaid
xychart-beta
    title "Distribución de Hallazgos por Severidad (Total: 273)"
    x-axis ["P0 Crítico", "P1 Alto", "P2 Medio", "P3 Bajo"]
    y-axis "Hallazgos" 0 --> 184
    bar [38, 164, 69, 2]
```

---

## 2. Verificación Estática y Pruebas Realizadas

- **Frontend TypeScript (`npx tsc --noEmit`):** 0 errores de compilación.
- **Frontend ESLint (`npm run lint`):** 0 errores/warnings bloqueantes.
- **Suites de Tests Frontend (`npm run test:2fa`, `test:metrics`, `test:security-legal`, `test:security`):** Todas en verde (`6/6`, `6/6`, `2/2`, `24/24`).
- **Suite de Tests Backend (`pytest -q tests/`):** Colección bloqueada en el entorno global del sistema por falta de virtualenv activo con dependencias (`pymysql`, `scrapy`, `pydantic`, `deep_translator`), hallazgo documentado en el Módulo 08.
- **Navegación en vivo (`https://portalempleoit.com`, Desktop `1440×900` y Móvil `390×844`):** Confirmó en producción errores de hidratación React `#418`, consola `401` anónima, doble `POST /api/streak` con `429`, colisión `CookieBanner` vs `WelcomeToast` vs `CompareFloatingPill`, recorte del botón menú en `390px`, CTA oculto por `StickyMobileAd`, `{0}` literal en tarjetas, doble flecha `→ →`, `<title>` duplicados, breadcrumbs invertidos en `/test-nivel`, slugs rotos con tilde en `/mapa-del-sitio` y rutas `404` (`/guardados`, `/publicar`, `/calculadora-sueldo-neto`, `/preferencias`).

---

## 3. Top 25 Hallazgos Críticos Prioritarios (`P0`)

| # | ID | Módulo | Archivo Principal | Diagnóstico Resumido |
| :---: | :--- | :--- | :--- | :--- |
| **1** | [`CAND-001`](file:///home/raul/proyecto_empleo/docs/auditoria_funcional/01_AUTENTICACION_SESIONES_Y_FLUJOS_CANDIDATO.md) | M01 | [SaveJobButton.tsx](file:///home/raul/proyecto_empleo/frontend/components/SaveJobButton.tsx#L117-L133) | SaveJobButton bloquea el guardado anónimo en lugar de persistir en localStorage y sincronizar tras login |
| **2** | [`CAND-002`](file:///home/raul/proyecto_empleo/docs/auditoria_funcional/01_AUTENTICACION_SESIONES_Y_FLUJOS_CANDIDATO.md) | M01 | [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/mi-perfil/page.tsx#L124-L214) | Desincronización localStorage vs BD entre SaveJobButton, mi-perfil y offline, y evento erróneo en borrado |
| **3** | [`CAND-003`](file:///home/raul/proyecto_empleo/docs/auditoria_funcional/01_AUTENTICACION_SESIONES_Y_FLUJOS_CANDIDATO.md) | M01 | [middleware.ts](file:///home/raul/proyecto_empleo/frontend/middleware.ts#L324-L330) | Bucle infinito /mi-perfil ↔ /login con sesiones revocadas en BD y pérdida de ?next= en middleware |
| **4** | [`CAND-004`](file:///home/raul/proyecto_empleo/docs/auditoria_funcional/01_AUTENTICACION_SESIONES_Y_FLUJOS_CANDIDATO.md) | M01 | [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/auth/register/route.ts#L84-L209) | /api/auth/register pierde preferencias de alerta, desactiva suscriptores previos y filtra existencia de cuenta |
| **5** | [`CAND-005`](file:///home/raul/proyecto_empleo/docs/auditoria_funcional/01_AUTENTICACION_SESIONES_Y_FLUJOS_CANDIDATO.md) | M01 | [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/auth/me/route.ts#L193-L236) | PATCH /api/auth/me devuelve emailNotificationsEnabled: true a usuarios sin verificar aunque emailSync lo revierte a FALSE |
| **6** | [`CAT-001`](file:///home/raul/proyecto_empleo/docs/auditoria_funcional/02_BUSQUEDA_CATALOGO_FICHAS_Y_HERRAMIENTAS_INTERACTIVAS.md) | M02 | [JobCard.tsx](file:///home/raul/proyecto_empleo/frontend/components/JobCard.tsx#L152-L211) | Renderizado de "0" literal en JobCard y Hero por coerción de is_featured (TINYINT) |
| **7** | [`CAT-002`](file:///home/raul/proyecto_empleo/docs/auditoria_funcional/02_BUSQUEDA_CATALOGO_FICHAS_Y_HERRAMIENTAS_INTERACTIVAS.md) | M02 | [CompanyReviewForm.tsx](file:///home/raul/proyecto_empleo/frontend/components/CompanyReviewForm.tsx#L38-L45) | Reseñas de empresas, denuncias DSA y ApplyButton fallan siempre en producción por falta de token Turnstile |
| **8** | [`B2B-001`](file:///home/raul/proyecto_empleo/docs/auditoria_funcional/03_EMPRESAS_MONETIZACION_STRIPE_Y_B2B.md) | M03 | [PublishForm.tsx](file:///home/raul/proyecto_empleo/frontend/app/publicar-oferta/PublishForm.tsx#L103-L189) | Checkout de ofertas destacadas desvía a PayPal sin verificación ni activación y deja muerto /api/checkout |
| **9** | [`B2B-002`](file:///home/raul/proyecto_empleo/docs/auditoria_funcional/03_EMPRESAS_MONETIZACION_STRIPE_Y_B2B.md) | M03 | [PublishForm.tsx](file:///home/raul/proyecto_empleo/frontend/app/publicar-oferta/PublishForm.tsx#L36-L94) | Atribución de afiliados B2B (?ref=RECR-...) rota de extremo a extremo en /publicar-oferta |
| **10** | [`B2B-003`](file:///home/raul/proyecto_empleo/docs/auditoria_funcional/03_EMPRESAS_MONETIZACION_STRIPE_Y_B2B.md) | M03 | [mailer.py](file:///home/raul/proyecto_empleo/backend/mailer.py#L189-L200) | Patrocinios de newsletter pagados (newsletter_sponsors) nunca se envían en mailer.py ni notifican al admin |
| **11** | [`B2B-004`](file:///home/raul/proyecto_empleo/docs/auditoria_funcional/03_EMPRESAS_MONETIZACION_STRIPE_Y_B2B.md) | M03 | [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/webhooks/stripe/route.ts#L203-L242) | Altas nuevas de Candidato Premium en webhook quedan sin confirmed_at ni marketing_accepted y no reciben alertas |
| **12** | [`B2B-005`](file:///home/raul/proyecto_empleo/docs/auditoria_funcional/03_EMPRESAS_MONETIZACION_STRIPE_Y_B2B.md) | M03 | [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/precios/page.tsx#L250-L284) | Suscripción Candidato Premium (4,99 €/mes) carece de beneficios funcionales y de portal de autocancelación |
| **13** | [`B2B-006`](file:///home/raul/proyecto_empleo/docs/auditoria_funcional/03_EMPRESAS_MONETIZACION_STRIPE_Y_B2B.md) | M03 | [route.ts](file:///home/raul/proyecto_empleo/frontend/app/api/webhooks/stripe/route.ts#L78-L104) | Idempotencia de stripe_processed_events bloquea reintentos de Stripe tras errores 500 en cancelaciones, impagos y reembolsos |
| **14** | [`B2B-007`](file:///home/raul/proyecto_empleo/docs/auditoria_funcional/03_EMPRESAS_MONETIZACION_STRIPE_Y_B2B.md) | M03 | [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/informe-mercado-it/page.tsx#L91-L121) | Informe gratuito de /informe-mercado-it no envía el PDF prometido y falla por falta de TurnstileWidget |
| **15** | [`B2B-008`](file:///home/raul/proyecto_empleo/docs/auditoria_funcional/03_EMPRESAS_MONETIZACION_STRIPE_Y_B2B.md) | M03 | [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/informe-mercado-it/page.tsx#L123-L157) | Checkout de informes de pago desvía a PayPal ignorando /api/checkout/report y omite Turnstile y payments_ledger |
| **16** | [`UX-001`](file:///home/raul/proyecto_empleo/docs/auditoria_funcional/04_UX_UI_ACCESIBILIDAD_MOVIL_Y_RENDIMIENTO_WEB.md) | M04 | [AdBanner.tsx](file:///home/raul/proyecto_empleo/frontend/components/AdBanner.tsx#L464-L468) | Error de hidratación React #418 (args[]=text) en todas las rutas por uso de hora/reloj en render SSR vs cliente |
| **17** | [`UX-002`](file:///home/raul/proyecto_empleo/docs/auditoria_funcional/04_UX_UI_ACCESIBILIDAD_MOVIL_Y_RENDIMIENTO_WEB.md) | M04 | [globals.css](file:///home/raul/proyecto_empleo/frontend/app/globals.css#L282-L296) | Botón hamburguesa del Header recortado fuera del viewport en móvil (390px) porque `.btn-primary` sin `@layer` anula `hidden` |
| **18** | [`UX-003`](file:///home/raul/proyecto_empleo/docs/auditoria_funcional/04_UX_UI_ACCESIBILIDAD_MOVIL_Y_RENDIMIENTO_WEB.md) | M04 | [WelcomeToast.tsx](file:///home/raul/proyecto_empleo/frontend/components/WelcomeToast.tsx#L10-L34) | Colisión total entre `CookieBanner` (z-50) y `WelcomeToast` (z-[85]) que impide leer y pulsar el consentimiento RGPD |
| **19** | [`UX-004`](file:///home/raul/proyecto_empleo/docs/auditoria_funcional/04_UX_UI_ACCESIBILIDAD_MOVIL_Y_RENDIMIENTO_WEB.md) | M04 | [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/job/[id]/page.tsx#L1368-L1376) | Barra sticky "Solicitar empleo" en `/job/[id]` (z-40) queda 100% oculta tras `StickyMobileAd` (z-50) en móvil |
| **20** | [`UX-005`](file:///home/raul/proyecto_empleo/docs/auditoria_funcional/04_UX_UI_ACCESIBILIDAD_MOVIL_Y_RENDIMIENTO_WEB.md) | M04 | [middleware.ts](file:///home/raul/proyecto_empleo/frontend/middleware.ts#L16-L18) | Script `email-decode.min.js` de Cloudflare bloqueado por CSP `'strict-dynamic'` y mutación de texto SSR |
| **21** | [`SEO-001`](file:///home/raul/proyecto_empleo/docs/auditoria_funcional/05_SEO_TECNICO_PSEO_EDITORIAL_Y_GROWTH.md) | M05 | [sitemap.ts](file:///home/raul/proyecto_empleo/frontend/app/sitemap.ts#L301-L315) | Colisión y divergencia entre sitemap.ts y sitemap.xml/route.ts |
| **22** | [`SEO-002`](file:///home/raul/proyecto_empleo/docs/auditoria_funcional/05_SEO_TECNICO_PSEO_EDITORIAL_Y_GROWTH.md) | M05 | [layout.tsx](file:///home/raul/proyecto_empleo/frontend/app/layout.tsx#L38-L42) | Etiquetas <title> con marca duplicada por conflicto con title.template global |
| **23** | [`SEO-003`](file:///home/raul/proyecto_empleo/docs/auditoria_funcional/05_SEO_TECNICO_PSEO_EDITORIAL_Y_GROWTH.md) | M05 | [Breadcrumbs.tsx](file:///home/raul/proyecto_empleo/frontend/components/Breadcrumbs.tsx#L13-L30) | Emisión duplicada de JSON-LD BreadcrumbList en 20 rutas públicas |
| **24** | [`SEO-004`](file:///home/raul/proyecto_empleo/docs/auditoria_funcional/05_SEO_TECNICO_PSEO_EDITORIAL_Y_GROWTH.md) | M05 | [page.tsx](file:///home/raul/proyecto_empleo/frontend/app/mapa-del-sitio/page.tsx#L71-L75) | Enlaces internos rotos (404) por slugs sin normalización NFD en mapa-del-sitio, empresas y tendencias |
| **25** | [`ADM-001`](file:///home/raul/proyecto_empleo/docs/auditoria_funcional/06_ADMIN_GOBERNANZA_METRICAS_Y_CUMPLIMIENTO_LEGAL.md) | M06 | [gdprSubject.ts](file:///home/raul/proyecto_empleo/frontend/lib/gdprSubject.ts#L146-L154) | Borrado RGPD falla silenciosamente en subscriber_job_notifications por columna inexistente subscriber_id |

---

## 4. Hoja de Ruta Recomendada de Ejecución

```mermaid
flowchart LR
    F1["Fase 1 (Días 1-3): Contención P0 UX/Auth/Pagos"] --> F2["Fase 2 (Sem 1-2): Fricción Cero + B2B/Stripe + RGPD"]
    F2 --> F3["Fase 3 (Sem 2-3): Ingesta IT/ES + Traducción + Mailers + BD"]
    F3 --> F4["Fase 4 (Sem 4): SEO Técnico/pSEO + Agentes/SRE + Tests E2E"]
```

### Fase 1 — Contención Inmediata en Producción (Días 1–3)
1. Corregir hidratación React `#418` (`AdBanner`), `{0}` literal (`JobCard`, `page.tsx`), `.btn-primary` sin `@layer` que expulsa el menú móvil en `390px`, colisión de `CookieBanner` vs `WelcomeToast` y barra CTA oculta tras `StickyMobileAd`.
2. Arreglar la fuga PayPal en `/publicar-oferta` e `/informe-mercado-it` para restaurar `/api/checkout` y `/api/checkout/report`, corregir idempotencia de `stripe_processed_events` y activar alertas/envío de `newsletter_sponsors` en `mailer.py`.
3. Resolver el fallo `'todas'` en `send_custom_alerts.py` / `mailer.py`, los permisos de `portal_agents` sobre `users` para `messenger` y la excepción CSRF sobre RFC 8058 en `/api/unsubscribe`.

### Fase 2 — Fricción Cero Candidato, Monetización B2B y Cumplimiento RGPD (Semanas 1–2)
1. Rediseñar `SaveJobButton`, `/ofertas-guardadas`, `/comparar-ofertas`, `/mi-perfil`, `UserStreak` y el flujo `/login` ↔ `/registro` ↔ `/recuperar-password` ↔ `/verificar-email` preservando `?next=` e intenciones pendientes en `localStorage` con sincronización automática al autenticar (eliminando además los `401` y `429` dobles en carga anónima).
2. Añadir `TurnstileWidget` en reseñas, denuncias DSA, `ApplyButton` y formularios gratuitos de informes; implementar portal de cancelación/beneficios reales de Candidato Premium y alinear `gdprSubject.ts` con todas las tablas PII del esquema.

### Fase 3 — Calidad de Datos, Ingesta, Salarios y Esquema MySQL (Semanas 2–3)
1. Blindar `classifier.py` y los scrapers (`himalayas`, `remotive`, `wwr`, `pythonorg`) con filtro estricto IT + España/UE/remoto elegible, corregir `BeautifulSoup.get_text(' ')` y asegurar traducción real antes de mostrar el badge `Traducido`.
2. Unificar parseo/conversión FX (`USD`/`GBP` → `EUR`) en `salary_parser.py`, `/salarios`, `/empresas` y `/job/[id]`; consolidar índices/permisos en `backend/consolidate_production_schema.py` y `least_privilege_users.sql` (regla aditiva e idempotente).

### Fase 4 — SEO Técnico, pSEO, Orquestación de Agentes y CI/CD (Semana 4)
1. Eliminar la colisión `sitemap.ts` vs `sitemap.xml/route.ts`, corregir `<title>` duplicados en `layout.tsx`, emitir un único `BreadcrumbList`, normalizar slugs NFD en `/mapa-del-sitio` y añadir redirecciones para `/guardados`, `/publicar`, `/calculadora-sueldo-neto` y `/preferencias`.
2. Corregir `freshness.py` (tombstones para ofertas patrocinadas y límite de borrado), deduplicación en `record_agent_event` para `seclegal`, rutas `PORTAL_RUNTIME_DIR` y cobertura E2E en CI.

---

## 5. Índice Navegable de Módulos

- **[01_AUTENTICACION_SESIONES_Y_FLUJOS_CANDIDATO.md](file:///home/raul/proyecto_empleo/docs/auditoria_funcional/01_AUTENTICACION_SESIONES_Y_FLUJOS_CANDIDATO.md)** (`41` hallazgos) — Favoritos (`SaveJobButton`, `/ofertas-guardadas`), comparador (`/comparar-ofertas`), login/registro/recuperación (`?next=`), verificación de email, enlace mágico, racha (`UserStreak`), reacciones, perfil y referidos.
- **[02_BUSQUEDA_CATALOGO_FICHAS_Y_HERRAMIENTAS_INTERACTIVAS.md](file:///home/raul/proyecto_empleo/docs/auditoria_funcional/02_BUSQUEDA_CATALOGO_FICHAS_Y_HERRAMIENTAS_INTERACTIVAS.md)** (`28` hallazgos) — Home y filtros (`SearchFilters`, `AISearchBar`, `LoadMoreJobs`), fichas `/job/[id]`, redirección `/redirect/[id]`, directorio `/empresas`, calculadora y páginas `/salarios`, `/test-nivel`, `/comparar`, `/glosario` y `/entrevistas`.
- **[03_EMPRESAS_MONETIZACION_STRIPE_Y_B2B.md](file:///home/raul/proyecto_empleo/docs/auditoria_funcional/03_EMPRESAS_MONETIZACION_STRIPE_Y_B2B.md)** (`36` hallazgos) — Flujo de publicación (`/publicar-oferta`), checkout Stripe (`/api/checkout/*`), webhooks (`/api/webhooks/stripe`), `/panel-empresa`, `/patrocinar-newsletter`, `/talento-premium`, informes PDF (`/informe-mercado-it`), `/afiliados-empresa` y `/precios`.
- **[04_UX_UI_ACCESIBILIDAD_MOVIL_Y_RENDIMIENTO_WEB.md](file:///home/raul/proyecto_empleo/docs/auditoria_funcional/04_UX_UI_ACCESIBILIDAD_MOVIL_Y_RENDIMIENTO_WEB.md)** (`24` hallazgos) — Auditoría en vivo de `https://portalempleoit.com` (1440×900 y 390×844) + código fuente: hidratación React `#418`, CSS/overlays (`CookieBanner`, `WelcomeToast`, `StickyMobileAd`), `Header`, `AdBanner`, `sw.js`, `manifest.json`, CSP y Core Web Vitals.
- **[05_SEO_TECNICO_PSEO_EDITORIAL_Y_GROWTH.md](file:///home/raul/proyecto_empleo/docs/auditoria_funcional/05_SEO_TECNICO_PSEO_EDITORIAL_Y_GROWTH.md)** (`32` hallazgos) — Sitemaps XML (`sitemap.ts` vs `sitemap.xml/route.ts`, subsitemaps), `robots.ts`, `JobPosting` y `BreadcrumbList` JSON-LD, títulos/canonicals, rutas pSEO (`/trabajos/*`, `/trabajo-*`, `/ca/*`), `/blog`, `/noticias`, `feed.xml`, `llms.txt` y feeds Jooble/Talent.
- **[06_ADMIN_GOBERNANZA_METRICAS_Y_CUMPLIMIENTO_LEGAL.md](file:///home/raul/proyecto_empleo/docs/auditoria_funcional/06_ADMIN_GOBERNANZA_METRICAS_Y_CUMPLIMIENTO_LEGAL.md)** (`34` hallazgos) — `/admin`, `/admin/oficina`, `/admin/metricas`, `/admin/seguridad-legal`, `/api/admin/*`, telemetría `/api/metrics/*`, salud `/api/health/*`, RGPD (`gdprSubject.ts`), suscripciones/bajas (`/api/subscribe`, `/api/unsubscribe`), `CookieBanner` y páginas legales.
- **[07_BACKEND_SCRAPERS_INGESTA_MAILERS_Y_DATOS.md](file:///home/raul/proyecto_empleo/docs/auditoria_funcional/07_BACKEND_SCRAPERS_INGESTA_MAILERS_Y_DATOS.md)** (`42` hallazgos) — Scrapers (`himalayas`, `remotive`, `remoteok`, `wwr`, `pythonorg`, `workingnomads`, `jobfluent`, `scraper_infoempleo`, `job_aggregator`), lógica (`classifier`, `salary_parser`, `translator`, `dedup`, `tdm`, `ssrf`), `mailer.py` + 8 `send_*.py`, `cleanup_retention.py`, `deactivate_expired_jobs.py` y `least_privilege_users.sql`.
- **[08_ORQUESTADOR_15_AGENTES_IA_CI_CD_E_INFRAESTRUCTURA.md](file:///home/raul/proyecto_empleo/docs/auditoria_funcional/08_ORQUESTADOR_15_AGENTES_IA_CI_CD_E_INFRAESTRUCTURA.md)** (`36` hallazgos) — `backend/agents/*` (`orchestrator`, `base`, `db`, `llm_router`, `scout`, `enricher`, `freshness`, `seo_writer`, `quality_gate`, `blog_pruner`, `messenger`, `metrics_rollup`, `watchdog`, `maintainer`, `maint_inspector`, 6 agentes `seclegal`), `telegram_admin.py`, `.github/workflows/*.yml`, `scripts/*` y suites de tests.
