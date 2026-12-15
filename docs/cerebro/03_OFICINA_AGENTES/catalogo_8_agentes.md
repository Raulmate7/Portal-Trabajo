---
title: Catálogo de los 16 Agentes Autónomos
tags: [agentes, catalogo, oficina]
updated: 2026-12-15
status: activo
---

# 🤖 Catálogo de los 16 Agentes Autónomos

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
| **9** | `sec_perimeter` | `security` | Python determinista (0 tokens) | Horario (`minuto 10`) | Cabeceras HTTP, rutas expuestas, TLS, puertos escuchando, permisos `.env` y updates Ubuntu (`03h`). |
| **10** | `sec_codeguard` | `security` | Híbrido (OSV/Bandit/Regex + PR Modo A) | Diario `03:15` | Vulnerabilidades OSV (npm + PyPI), PR Modo A PyPI trivial, SAST Bandit y reglas estáticas Next.js. |
| **11** | `sec_threatwatch` | `security` | Python determinista (0 tokens) | Horario (`minuto 40`) | Secretos filtrados en repo/commits 48h, fuerza bruta admin (`admin_audit_logs`) y anomalías Nginx. |
| **12** | `legal_sources` | `legal` | Híbrido (TDM/ToS + LLM) | Diario `03:45` (licencias D) | Cumplimiento `robots.txt`/TDM, inventario `SOURCES_REGISTRY`, cambios en ToS y licencias OSS (domingos). |
| **13** | `legal_privacy` | `legal` | Híbrido (SQL/HTTP + terceros) | Diario `05:15` | Retención RGPD (`RETENTION_TASKS`), fugas PII en logs/eventos, páginas legales/cookies y terceros. |
| **14** | `legal_content` | `legal` | Híbrido (SQL/Regex/RSS + LLM) | Diario `05:45` (BOE/UE L) | Transparencia Art. 50 AI Act, ofertas potencialmente discriminatorias y vigilancia normativa BOE/EUR-Lex (lunes). |
| **15** | `maint_inspector` | `sre` | Python determinista (0 tokens) | Horario `:20` y `:50` + parte `12:50` | Dead-man's switch de agentes, fallos crónicos, runs zombi, bandeja envejecida, flapping, cola Telegram, systemd/PM2, presupuestos LLM, runtime y árbol Git. Solo informa, nunca repara. |
| **16** | `error_sentinel` | `sre` | Python determinista (0 tokens) | Horario `:05` y `:35` | Lectura incremental de logs PM2/`portal_empleo`/Nginx, `journalctl`, OOM killer, RAM/swap/load/inodos, conexiones MySQL y smoke de rutas críticas; alertas en `/admin/oficina` y Telegram. Diagnóstico bajo demanda con `agents.server_doctor`. |
