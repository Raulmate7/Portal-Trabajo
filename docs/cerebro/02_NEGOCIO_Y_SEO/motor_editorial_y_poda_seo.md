---
title: Motor Editorial E-E-A-T y Podador Adaptativo SEO
tags: [seo, editorial, gsc, pruner]
updated: 2026-12-01
status: activo
---

# ✍️ Motor Editorial y Poda SEO

Volver a [[00_INDICE]].

## 1. Redacción con Datos Reales (`seo_writer`)
- **Ritmo Etapa 1:** 4 piezas/semana (L-X-V `10:30` actualidad `/noticias`; Jueves `11:00` guía/tendencias `/blog`) + actualización mensual `/informe-mercado-it`.
- **Fuentes de valor:** Estadísticas reales de MySQL (salarios, stacks con más vacantes, ciudades líderes) + feeds RSS oficiales + Google Search Grounding.
- **Requisitos técnicos obligatorios:**
  - Interlinking verificado contra `/trabajos/[sector]` y `/salarios` con vacantes activas.
  - Preguntas estructuradas compatibles con `FAQPage` JSON-LD.
  - Nota de transparencia **Art. 50 del Reglamento (UE) 2024/1689 (AI Act)**.

## 2. Validación Antes de Publicar (`quality_gate`)
1. **Filtro determinista:** Sanitización con `bleach`, extensión mínima, comprobación en BD de enlaces internos y similitud título/slug `< 0.70` contra `blog_posts` para evitar canibalización.
2. **Juez IA calibrado (`gemini-decision-1`):** Rúbrica 0–100 guardada en `agent_content_drafts`:
   - `>= 85/100` → Autopublica en `blog_posts` y notifica IndexNow.
   - `65–84` → Máximo 1 solicitud de autocorrección a `seo_writer`.
   - `< 65` → Rechaza y archiva en `agent_content_drafts`.

## 3. Podador Adaptativo con Search Console (`blog_pruner`)
- Sincroniza métricas 28/90 días desde Google Search Console (`blog_post_metrics_daily`) y lecturas/clics propios (sin PII ni cookies).
- **Blindaje:** Nunca toca posts con `is_protected = TRUE` (~20 fundacionales).
- **Etapa 1 (`< 1.000` clics orgánicos/mes):**
  - Nunca toca noticias `< 60d` ni guías `< 90d`.
  - Si tiene `impresiones > 0` en GSC, **jamás se borra** (si tiene impresiones con bajo CTR o pos. 11–40, solicita refresco real a `seo_writer`).
  - Solo da baja `410 Gone` (`blog_tombstones`) a noticias `>60d` con `0` impresiones y `0` lecturas, o fusiona con `301` si detecta canibalización.
- **Hitos de transición:** Al alcanzar 500 / 1.500 / 5.000 visitas/mes avisa en Telegram para activar Etapa 2.
