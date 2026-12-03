---
title: Catálogo de los 8 Agentes Autónomos
tags: [agentes, catalogo, oficina]
updated: 2026-12-01
status: planificado-fase-2-4
---

# 🤖 Catálogo de los 8 Agentes

Volver a [[00_INDICE]].

| # | `agent_key` | Zona Oficina | Motor | Frecuencia | Responsabilidad Principal |
| :-: | :--- | :--- | :--- | :--- | :--- |
| **1** | `scout` | `ingesta` | Python determinista (0 tokens) | Cada 4h (`02,06,10,14,18,22`) | Scrapers por fuente con timeout aislado, SSRF/TDM, dedup, alta `is_active=TRUE`, Indexing API/IndexNow. |
| **2** | `enricher` | `ingesta` | Híbrido (Regex → LLM lotes 5) | Tras `scout` (máx. 50/corrida) | `classifier`, `salary_parser`, `skills_json`, `work_mode`, `seniority_level`, `normalized_city` y `seo_category_metrics`. |
| **3** | `freshness` | `ingesta` | `asyncio` + `httpx` (0 tokens) | Diario `04:00` | Verifica 250 URLs/día (2 fallos `404/410` -> inactiva), expira `>45d`, tombstones `301/410` y `cleanup_retention.py`. |
| **4** | `seo_writer` | `editorial` | SQL + RSS + Search Grounding + LLM | L-X-V `10:30`, J `11:00` | Redacción E-E-A-T basada en cifras de BD, interlinking verificado y aviso Art. 50 AI Act. |
| **5** | `quality_gate` | `editorial` | Reglas Python + `gemini-decision-1` | Por evento (draft u oferta gratis) | Aprueba posts `>=85/100` (1 reescritura en `65-84`) y modera ofertas gratis con cuarentena `flagged_ai`. |
| **6** | `blog_pruner` | `editorial` | Search Console API + SQL | Domingos `05:00` | Protege `is_protected=TRUE` y URLs con impresiones GSC; refresca o poda `410`/`301` según etapa. |
| **7** | `watchdog_maintainer` | `sre` | 0 tokens cada 15m + LLM ante fallo | Salud 15m; SEO `06:30` | Salud `/api/health/deep`, R2, disco, sitemaps; Modo B (`--dry-run` + `pytest` en scrapers) y Modo A (PR + post-mortem). |
| **8** | `messenger` | `comms` | Python determinista (0 tokens) | Continua + Parte `13:00` | Telegram Admin (`12:00-20:00`, silencio nocturno salvo P0), Telegram público, Email, OneSignal y adaptadores apagados. |
