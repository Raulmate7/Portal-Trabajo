# Estrategia de Monetización — `portalempleoit.com` (2026–2027)

Este documento define los pilares de monetización escalonada y los **requisitos reales** antes de solicitar cada red o activar APIs de afiliación.

## Feature flags (`frontend/lib/monetizationFlags.ts`)

| Variable | Por defecto | Descripción |
| --- | --- | --- |
| `NEXT_PUBLIC_MONETIZE_FEATURED` | `true` | Ofertas destacadas/patrocinadas B2B (`/publicar-oferta`) |
| `NEXT_PUBLIC_MONETIZE_SPONSORS` | `true` | Bloques nativos `SponsorSlot` y `/patrocinar` |
| `NEXT_PUBLIC_MONETIZE_AFFILIATES` | `true` | Recomendaciones contextuales (`rel="sponsored nofollow"`) |
| `ENABLE_BACKFILL_FEEDS` | `false` | Proveedores de relleno (`JobFeedProvider`) — **desactivado** |
| `NEXT_PUBLIC_MONETIZE_DISPLAY` | `true` (requiere `NEXT_PUBLIC_ADSENSE_CLIENT_ID`) | Display solo en rutas editoriales/calculadoras/guías |

## Pilares por margen y prioridad

1. **Publicación directa B2B y ofertas destacadas (`/publicar-oferta`)**
   - Mayor margen para un portal de nicho español.
   - Planes editables en config, insignia clara `Destacada`/`Patrocinada`, `rel="sponsored"`, recordatorio legal RDL 39/2026 y expiración automática a 30 días.
2. **Patrocinios nativos propios (`SponsorSlot`, `/patrocinar`)**
   - Posiciones sin CLS: `listing_mid`, `job_sidebar`, `newsletter_header`, `telegram_footer`.
   - Media kit en `/patrocinar` alimentado únicamente por métricas reales de BD.
3. **Afiliación contextual tech & carrera**
   - Certificaciones cloud, cursos ligados al stack, inglés tech y gestorías para devs freelance.
   - Siempre con `rel="sponsored nofollow"` y aviso visible de enlace patrocinado.
4. **Backfill / APIs de empleo (`backend/logic/job_feed_provider.py`)**
   - **No activar** sin licencia escrita.
   - **Adzuna:** requiere autorización comercial por escrito; prohíbe almacenar agregados salariales sin permiso.
   - **Careerjet:** cada llamada API debe vincularse a una vista real del usuario final y usar URLs de tracking.
   - **Jooble / Talent.com:** requieren aprobación previa y atribución.
5. **Redes display (capa secundaria, opcional)**
   - Restringidas mediante `isDisplayAdsAllowedOnPath()` a páginas editoriales, calculadoras y guías (`/blog/*`, `/noticias/*`, `/salarios`, `/calculadora-sueldo-neto`, `/comparador-nomina-freelance`, `/observatorio-transparencia-salarial`, `/mapa-empleo`, `/informe-mercado-it`, `/metodologia`).
   - Prohibidas redes intrusivas (*popunders* o redirecciones).

## Requisitos reales de redes display (diciembre 2026)

| Red | Requisitos / Notas | Encaje para audiencia ES |
| --- | --- | --- |
| **Google AdSense** | Rechazado por *Contenido de poco valor* (jul 2026). Re-solicitar **solo tras Fases 1–4** (Metodología, autoría real, páginas salariales depuradas, Observatorio y calculadoras). | Capa secundaria tras aprobar. |
| **Journey by Mediavine** | Desde ~1.000 sesiones/30d tráfico *tier-1* (US/CA/UK/AU), Grow activo ≥30 días, reparto 70 %. | Bajo si la mayoría es tráfico España. |
| **Raptive** | Desde 25.000 páginas vistas/mes con mayoría *tier-1*. | Bajo si la mayoría es tráfico España. |
| **Monumetric Propel** | 10.000–80.000 páginas vistas/mes, fee de alta \$99. | Evaluar al superar 10k PV/mes. |
| **Ezoic** | 250.000 MAU desde febrero de 2026. | Solo a gran escala. |
| **Carbon by BuySellAds** | Revisión manual orientada a sitios tech/design con audiencia desarrolladora. | Buen encaje futuro cuando haya tráfico recurrente. |
