---
title: Monetización y Moderación Anti-Falsos-Negativos
tags: [negocio, monetizacion, stripe, moderacion]
updated: 2026-12-01
status: activo
---

# 💳 Monetización y Moderación

Volver a [[00_INDICE]].

## 1. Líneas de Monetización Activas (Stripe)
- **Ofertas patrocinadas** (`/publicar-oferta`, `/api/checkout`, `sponsored_jobs`).
- **Patrocinio de Newsletter** (`/api/checkout/newsletter`, `newsletter_sponsors`).
- **Candidato Premium** (`/api/checkout/premium-candidate`, `subscribers.is_premium`).
- **Informes de Mercado IT** (`/api/checkout/report`, `report_downloads`).
- **Afiliados B2B** (`/afiliados-empresa`, `recruiter_affiliates`).

## 2. Flujo de Moderación de Ofertas (`/publicar-oferta` y `/admin`)
- **Ofertas pagadas:** `moderation_status = 'auto_paid'` tras confirmar webhook idempotente en `stripe_processed_events`.
- **Ofertas gratuitas:** Entran como `pending_ai` para evaluación inmediata de `quality_gate`:
  - Verifica HTTP 200 de `job_url`, ausencia de acortadores/estafas/cripto-phishing, rol IT real, cumplimiento Ley 15/2022 y transparencia salarial (Directiva UE 2023/970).
  - Si aprueba → `moderation_status = 'auto_approved_ai'` e `is_active = TRUE`.
  - **Red anti-falsos-negativos:** Si rechaza o duda, nunca destruye la oferta; la marca `moderation_status = 'flagged_ai'` (`is_active = FALSE`) y avisa por Telegram al admin para revisión humana.
- **Corrección de `/admin` (Fase 2):** El panel `/admin` debe listar pendientes mediante `WHERE moderation_status IN ('pending_ai', 'flagged_ai')` en lugar de `WHERE is_active = FALSE` para no mezclar ofertas expiradas de scrapers con envíos de empresas.
