---
title: Métricas Privadas, KPIs y Libro de Pagos
tags: [negocio, metricas, analytics, pagos, ia]
updated: 2026-12-16
status: activo
---

# 📊 Métricas Privadas, KPIs y Puente Seguro para IAs

Volver a [[00_INDICE]].

## 1. Fuentes para ti (Panel Privado con 2FA)
- **Panel visual:** `https://portalempleoit.com/admin/metricas` (protegido por `verifyAdminSessionTokenAsync` y 2FA, `noindex, nofollow`).
- **Panel operativo de agentes:** `https://portalempleoit.com/admin/oficina` (`/api/admin/oficina`), incluyendo estado de los 16 agentes y `lastRollupAt` / `lastRollupStatus` del rollup diario.
- **Colector general de tráfico sin cookies:** `POST /api/metrics/collect` ([route.ts](../../../frontend/app/api/metrics/collect/route.ts)) + [SiteMetricsTracker.tsx](../../../frontend/components/SiteMetricsTracker.tsx). Registra pageviews, búsquedas, clics de aplicación (`apply`) y CTAs en `analytics_events_raw` (retención 30 días antes del rollup diario a `analytics_daily_pages`, `analytics_daily_sources` y `analytics_daily_searches`). Excluye bots, prefetches, rutas `/admin`/`/api`/`/_next`/`/opengraph-image` y sesiones de administrador.
- **Colector editorial de guías/noticias:** `POST /api/metrics/content` ([route.ts](../../../frontend/app/api/metrics/content/route.ts)) + [ContentMetricsTracker.tsx](../../../frontend/components/ContentMetricsTracker.tsx). Registra de forma deduplicada por visitante/día (`view` 30m, `cta_click` 60s, sin cookies ni PII) el rendimiento diario por artículo en `blog_post_metrics_daily` y totales en `blog_posts` (`views_count`, `cta_clicks_count`), alimentando directamente las decisiones de `blog_pruner` y `seo_writer`.
- **Libro contable unificado (`payments_ledger` + `recruiter_credits`):** alimentado automáticamente desde el webhook de Stripe ([route.ts](../../../frontend/app/api/webhooks/stripe/route.ts)) —incluidos packs B2B de vacantes (`job_pack` -> `recruiter_credits`)— y desde el formulario de apuntes externos en `/admin/metricas` (AdSense, afiliados, ajustes).

## 2. Cómo deben consultar las IAs los datos (Cero PII)
Ningún agente ni asistente debe consultar `users`, `subscribers`, `admin_audit_logs` ni correos/IPs para analizar rendimiento. Usa siempre **una de estas dos vías seguras**:

1. **Snapshot diario pregenerado (sin consultar MySQL):**
   - `/var/lib/portal_empleo/runtime/metrics/latest_summary.md` (lectura rápida humana/LLM)
   - `/var/lib/portal_empleo/runtime/metrics/latest_summary.json` (JSON estructurado generado cada madrugada a las `03:30` por [metrics_rollup.py](../../../backend/agents/metrics_rollup.py))
2. **Usuario MySQL de mínimo privilegio `portal_analyst`:**
   - Credenciales en `/etc/proyecto_empleo/analyst_db.env` (`0600`).
   - Solo tiene permiso `SELECT` sobre:
     - `v_ai_overview_30d` (visitas, únicos diarios, clics aplicar 30d)
     - `v_ai_top_pages_30d` (top 100 URLs por tráfico y conversión)
     - `v_ai_search_gaps_30d` (top búsquedas sin oferta — insumo directo para `scout` y `seo_writer`)
     - `v_ai_revenue_monthly` (ingresos agregados por mes/proveedor/producto sin emails ni `customer_hash`)
     - `blog_post_metrics_daily` y `seo_category_metrics`
   - Nota de mantenimiento: la inspección ad-hoc de esquema usa `SHOW COLUMNS` con `portal_analyst` o `mysql` (el script legado `backend/check_db.py` fue retirado).

## 3. Parte Semanal en Telegram
Cada **lunes** dentro de la ventana diurna (`12:00–20:00` `Europe/Madrid`), `messenger` envía un resumen semanal agregado (`analytics_daily_pages`, `analytics_daily_searches` y `payments_ledger`) registrado de forma idempotente bajo `last_weekly_metrics_digest_week` en `metrics_ingest_state`.
