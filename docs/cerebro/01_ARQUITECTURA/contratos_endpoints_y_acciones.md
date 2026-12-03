---
title: Contratos de Endpoints API y Server Actions
tags: [arquitectura, api, nextjs, contratos]
updated: 2026-12-01
status: activo
---

# 🔌 Contratos de Endpoints y Server Actions

Volver a [[00_INDICE]].

## 1. Rutas `/api/*` Existentes en Next.js (`frontend/app/api/`)

| Categoría | Rutas | Propósito |
| :--- | :--- | :--- |
| **Salud y Operación** | `/api/health`, `/api/health/deep` | `/api/health` responde `200 ok` ligero; `/api/health/deep` exige cabecera `x-health-secret` o `Bearer <HEALTH_CHECK_SECRET\|CRON_SECRET>` y valida latencia MySQL, frescura de `jobs` (<48h), configuración Stripe y configuración legal. |
| **Autenticación Candidatos** | `/api/auth/register`, `/api/auth/login`, `/api/auth/logout`, `/api/auth/me`, `/api/auth/forgot-password`, `/api/auth/reset-password`, `/api/auth/saved-jobs` | Gestión de cuentas con cookies `HttpOnly`, sesiones revocables en `user_sessions` y ofertas guardadas en nube. |
| **Administración y RGPD** | `/api/admin/auth`, `/api/admin/jobs`, `/api/admin/gdpr` | Moderación de vacantes y atención de derechos ARSOLP. *(En Fase 2 `/admin` filtrará `moderation_status IN ('pending_ai', 'flagged_ai')` y se añadirá `/admin/oficina` en Fase 4).* |
| **Suscripciones y Mailing** | `/api/subscribe`, `/api/subscribe/confirm`, `/api/unsubscribe`, `/api/track-open`, `/api/track-click`, `/api/fresh-alerts` | Double Opt-In, baja RFC 8058 y tracking con tokens `v2.` cifrados AES-256-GCM. |
| **Pagos Stripe** | `/api/checkout`, `/api/checkout/newsletter`, `/api/checkout/premium-candidate`, `/api/checkout/report`, `/api/checkout/report/verify`, `/api/checkout/report/download`, `/api/webhooks/stripe` | Checkout B2B/B2C y procesamiento idempotente mediante `stripe_processed_events`. |
| **Catálogo, Salarios y Feeds** | `/api/jobs`, `/api/salarios`, `/api/streak`, `/api/company-logo`, `/api/index-job`, `/api/indexnow-key`, `/api/feeds/jooble`, `/api/feeds/talent`, `/api/widget/vacantes-count` | Consultas públicas, proxy seguro de logos, feeds para agregadores y widget embebible. |

## 2. Endpoints Planificados en Fases Siguientes
- **`POST /api/internal/revalidate` (Fase 2):** Solo accesible desde `127.0.0.1` con `CRON_SECRET` para invalidar caché ISR (`/`, `/blog`, `/noticias`, `/trabajos/*`, sitemaps) tras publicaciones o podas.

## 3. Sitemaps y Feeds XML (`frontend/app/`)
- `sitemap.xml`, `sitemap-images.xml`, `sitemap-news.xml`, `feed.xml`, `llms.txt`
- Sub-sitemaps en `/sitemaps/`: `jobs-active/[page]`, `jobs-today.xml`, `categories-pseo.xml`, `cities.xml`, `companies.xml`, `editorial.xml`, `salaries.xml`.

## 4. Server Actions (`frontend/app/actions.ts`)
- Suscripción y preferencias: `subscribeUser`, `validateCandidateToken`, `getSubscriberPreferences`, `updateSubscriberPreferences`, `generateCandidateLoginLink`, `revokeSecureToken`.
- Ofertas y reacciones: `submitSponsoredJob`, `reactToJob`, `getJobReactions`.
- Empresas, reseñas y afiliados: `submitCompanyReview`, `reportCompanyReview`, `getCompanyReviews`, `generateRecruiterLoginLink`, `getRecruiterJobs`, `registerRecruiterAffiliate`.
- Referidos y leads: `getReferralLink`, `getReferralStats`, `submitPremiumLead`.
