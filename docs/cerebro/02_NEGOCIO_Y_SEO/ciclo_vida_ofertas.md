---
title: Ciclo de Vida de Ofertas IT
tags: [negocio, seo, ofertas, scrapers, freshness]
updated: 2026-12-01
status: activo
---

# 🔄 Ciclo de Vida de Ofertas IT

Volver a [[00_INDICE]].

## 1. Ingesta Determinista (`scout` — 0 tokens)
- **Fuentes autorizadas (`SOURCES_REGISTRY.md`):** `WWR`, `Remotive`, `RemoteOK`, `Himalayas`, `WorkingNomads`, `JobFluent`, `Python.org`, `Tecnoempleo` (acotado por páginas recientes) y `Stratos`.
- **Controles obligatorios:** Validación anti-SSRF (`backend/logic/ssrf.py`), respeto *fail-closed* de `robots.txt` y `TDM-Reservation` (`backend/logic/tdm.py`), extractos factuales acotados (`240`–`280` chars) y deduplicación por `url_source` + `dedup_hash` + similitud Jaccard (`backend/logic/dedup.py`).
- **Publicación:** Las ofertas de scrapers entran directamente con `is_active = TRUE` y `moderation_status = 'auto_scraper'`, notifican a Google Indexing API / IndexNow y se encolan para enriquecimiento.

## 2. Enriquecimiento (`enricher`)
- **Paso 1 (0 tokens):** `classifier.py`, `salary_parser.py`, `job_identity.py` y diccionario de tecnologías.
- **Paso 2 (LLM por lotes de hasta 5):** Solo cuando faltan `skills_json`, `seniority_level`, `work_mode`, `normalized_city` o traducción limpia (`enriched_at`, `enrichment_version`).
- Recalcula métricas pSEO en `seo_category_metrics` (`build_seo_metrics.py`).

## 3. Frescura, Expiración y Tombstones (`freshness` — 0 tokens)
- Verificación HTTP asíncrona (`asyncio` + `httpx`, máx. 5 conexiones concurrentes) rotando `250` ofertas activas/día:
  - **2 fallos consecutivos `404`/`410`** (tracking en `link_fail_count` y `last_link_check_at`) → `is_active = FALSE` inmediato.
  - **> 45 días activa** → expira (`is_active = FALSE`, `URL_DELETED` a Google/IndexNow).
  - **+30 días inactiva** (+40d si está en `user_saved_jobs`) → registra tombstone en `expired_jobs_tombstones` (`301` si tuvo `>=500` impresiones o `>=50` clics; `410` el resto) y purga la fila.
  - Expiración automática de `is_featured` vencidos y borradores impagados `>48h`.
