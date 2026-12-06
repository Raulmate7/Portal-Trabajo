---
title: Modelo de Datos MySQL
tags: [arquitectura, mysql, esquema, seguridad]
updated: 2026-12-06
status: activo
---

# 🗄️ Modelo de Datos MySQL — Fuente de Verdad

Volver a [[00_INDICE]]. Fuente ejecutable: [consolidate_production_schema.py](file:///home/raul/proyecto_empleo/backend/consolidate_production_schema.py).

## 1. Reglas de Migración
- **Idempotencia obligatoria:** Todo cambio DDL se añade en `backend/consolidate_production_schema.py` usando `CREATE TABLE IF NOT EXISTS`, `ensure_column()` e índices verificados contra `information_schema.STATISTICS`.
- **Conexión directa en producción:** Prohíbe ejecutar DDL a través de `db_proxy.php` (`SEC-013`).
- **Motor y charset:** `InnoDB` con `utf8mb4` / `utf8mb4_unicode_ci`.

## 2. Catálogo de Tablas Existentes (27 Tablas de Negocio)
| Grupo | Tablas | Notas Clave |
| :--- | :--- | :--- |
| **Ofertas y Empresas** | `sectors`, `jobs`, `companies`, `company_reviews`, `review_reports`, `job_reactions`, `expired_jobs_tombstones` | `jobs` incluye `dedup_hash`, `work_mode`, `skills_json`, `normalized_city`, `seniority_level`, `expired_at` y columnas aditivas de Fase 1 (`enriched_at`, `enrichment_version`, `last_link_check_at`, `link_fail_count`, `archived_reason`, `moderation_status`, `moderation_notes`). |
| **Suscriptores y Email** | `subscribers`, `subscriber_skills`, `email_deliveries`, `email_suppression_list`, `consent_audit_log`, `email_tracking`, `email_tracking_daily`, `subscriber_job_notifications`, `saved_jobs_reminders`, `streak_reminders` | Cumplimiento RGPD: `confirmed_at`, `is_active`, `email_suppression_list` por SHA-256 y tracking agregado. |
| **Usuarios y Sesiones** | `users`, `user_sessions`, `user_password_resets`, `user_saved_jobs` | Sesiones revocables (`jti`, `session_version`) y filtro `email_notifications_enabled`. |
| **Monetización (Stripe)** | `sponsored_jobs`, `premium_leads`, `newsletter_sponsors`, `recruiter_affiliates`, `stripe_processed_events`, `report_downloads` | Tablas financieras protegidas frente al usuario de agentes. |
| **Editorial y pSEO** | `blog_posts`, `seo_category_metrics` | `blog_posts` ampliada en Fase 1 con `post_type`, `is_protected`, `views_count`, `cta_clicks_count`, `gsc_impressions_28d`, `gsc_clicks_28d`, `gsc_position_28d`, `quality_score`, `last_pruner_eval_at`. |

## 3. Tablas de Observabilidad, Agentes, SEO y Cumplimiento (8 Tablas)
1. `agent_registry`: Estado en tiempo real, kill-switch `is_enabled`, locks (`lock_token`, `lock_expires_at`), XP/nivel, zona de oficina y configuración JSON de los 14 agentes.
2. `agent_runs`: Historial de ejecuciones (`trigger_type`, `status`, duración, métricas, proveedor/modelo LLM, `tokens_in`/`tokens_out`, `xp_gained`, `error_trace`).
3. `agent_events`: Eventos operativos, revisión humana (`requires_human_review`, `review_status`) y cola de horario silencioso Telegram (`telegram_delivery`: `queued_window` / `sent_immediate` / `sent_digest`).
4. `agent_daily_budgets`: Cuotas diarias anti-bucle por proveedor y agente (`max_runs`, `max_requests`, `max_tokens`, `max_cost_usd`).
5. `agent_content_drafts`: Borradores generados por `seo_writer` y evaluados por `quality_gate` (`judge_score`, `judge_rubric_json`, `rewrite_attempts`).
6. `blog_post_metrics_daily`: Lecturas internas sin PII, clics a ofertas/salarios y métricas sincronizadas de Google Search Console.
7. `blog_tombstones`: Registro `301`/`410` para rutas `/blog/[slug]` y `/noticias/[slug]` podadas por `blog_pruner`.
8. `security_legal_findings`: Inventario deduplicado por `fingerprint` (SHA-256) de hallazgos de la Oficina de Cumplimiento (`sec_*` y `legal_*`), severidad, complejidad, estados (`open`, `resolved`, `accepted_risk`, `false_positive`) y trazabilidad de notificaciones.

## 4. Usuarios MySQL de Mínimo Privilegio
Definidos en [least_privilege_users.sql](file:///home/raul/proyecto_empleo/backend/sql/least_privilege_users.sql) y reforzados por [apply_security_legal_grants.sh](file:///home/raul/proyecto_empleo/scripts/hardening/apply_security_legal_grants.sh):
- `portal_scraper`: `SELECT, INSERT, UPDATE` en `jobs`; `SELECT` en `companies`.
- `portal_mailer`: acceso acotado a `subscribers`, `jobs`, `email_deliveries`, `email_suppression_list`.
- `portal_migrator`: DDL (`ALTER, CREATE, INDEX, DROP, SELECT, INSERT, UPDATE`) solo para despliegues controlados.
- `portal_user`: acceso web acotado; incluye `SELECT, INSERT, UPDATE` sobre `security_legal_findings` para `/admin/seguridad-legal`.
- **`portal_agents` (Fase 1 + Seguridad/Legal):** Prohibido `DROP`, `TRUNCATE`, `ALTER`, `CREATE`, `GRANT`. Sin escritura en `stripe_processed_events`, `report_downloads`, `recruiter_affiliates`, `users` (solo `SELECT(id, email_notifications_enabled, is_active)` para filtros RGPD de mailing). Incluye `SELECT, INSERT, UPDATE` en `security_legal_findings` y `SELECT` en `admin_audit_logs` y `admin_security_state`. Escritura operativa en tablas de agentes, catálogo y mailing, con `DELETE` acotado exclusivamente a tablas con purga técnica/RGPD.
