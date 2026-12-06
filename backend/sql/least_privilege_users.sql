-- SEC-052: Separación de privilegios en MySQL por rol operativo (mínimo privilegio).
-- Sustituir 'CHANGE_ME_*' por contraseñas fuertes generadas antes de ejecutar como root.

-- 1. Usuario para scrapers y pipelines de ingesta (solo lectura/escritura en catálogo de ofertas)
CREATE USER IF NOT EXISTS 'portal_scraper'@'127.0.0.1' IDENTIFIED BY 'CHANGE_ME_SCRAPER_PASSWORD';
GRANT SELECT, INSERT, UPDATE ON jobs TO 'portal_scraper'@'127.0.0.1';
GRANT SELECT ON companies TO 'portal_scraper'@'127.0.0.1';

-- 2. Usuario para mailers y notificaciones (sin permisos DDL ni acceso a tablas de pagos/admin)
CREATE USER IF NOT EXISTS 'portal_mailer'@'127.0.0.1' IDENTIFIED BY 'CHANGE_ME_MAILER_PASSWORD';
GRANT SELECT, UPDATE ON subscribers TO 'portal_mailer'@'127.0.0.1';
GRANT SELECT ON jobs TO 'portal_mailer'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE ON email_deliveries TO 'portal_mailer'@'127.0.0.1';
GRANT SELECT, INSERT ON email_suppression_list TO 'portal_mailer'@'127.0.0.1';

-- 3. Usuario aislado para migraciones DDL manuales
CREATE USER IF NOT EXISTS 'portal_migrator'@'127.0.0.1' IDENTIFIED BY 'CHANGE_ME_MIGRATOR_PASSWORD';
GRANT ALTER, CREATE, INDEX, DROP, SELECT, INSERT, UPDATE ON *.* TO 'portal_migrator'@'127.0.0.1';

-- 3b. Usuario dedicado de solo lectura para backups lógicos (scripts/backup_mysql.sh)
CREATE USER IF NOT EXISTS 'portal_backup'@'localhost' IDENTIFIED BY 'CHANGE_ME_BACKUP_PASSWORD';
GRANT SELECT, SHOW VIEW, TRIGGER, LOCK TABLES, EVENT ON portal_empleo.* TO 'portal_backup'@'localhost';
GRANT SHOW_ROUTINE ON *.* TO 'portal_backup'@'localhost';

-- 4. Usuario dedicado para la Oficina Autónoma de 8 Agentes (Fase 1 — Plan Maestro 8.3)
-- Prohibido globalmente: DROP, TRUNCATE, ALTER, CREATE, GRANT.
-- Tablas financieras e identidad blindadas: sin escritura en stripe_processed_events,
-- report_downloads, recruiter_affiliates ni users (solo lectura acotada para filtros RGPD).
-- Se crea tanto para '127.0.0.1' (TCP) como para 'localhost' (socket Unix local).
CREATE USER IF NOT EXISTS 'portal_agents'@'127.0.0.1' IDENTIFIED BY 'CHANGE_ME_AGENTS_PASSWORD';
CREATE USER IF NOT EXISTS 'portal_agents'@'localhost' IDENTIFIED BY 'CHANGE_ME_AGENTS_PASSWORD';

-- Lectura mínima de usuarios (solo flag de notificación RGPD y estado activo) y catálogos
GRANT SELECT (id, email_notifications_enabled, is_active) ON users TO 'portal_agents'@'127.0.0.1';
GRANT SELECT (id, email_notifications_enabled, is_active) ON users TO 'portal_agents'@'localhost';
GRANT SELECT ON sectors TO 'portal_agents'@'127.0.0.1';
GRANT SELECT ON sectors TO 'portal_agents'@'localhost';
GRANT SELECT ON subscriber_skills TO 'portal_agents'@'127.0.0.1';
GRANT SELECT ON subscriber_skills TO 'portal_agents'@'localhost';
GRANT SELECT ON company_reviews TO 'portal_agents'@'127.0.0.1';
GRANT SELECT ON company_reviews TO 'portal_agents'@'localhost';
GRANT SELECT ON consent_audit_log TO 'portal_agents'@'127.0.0.1';
GRANT SELECT ON consent_audit_log TO 'portal_agents'@'localhost';

-- Escritura operativa en observabilidad, curación SEO, catálogo y mensajería
GRANT SELECT, INSERT, UPDATE ON agent_registry TO 'portal_agents'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE ON agent_registry TO 'portal_agents'@'localhost';
GRANT SELECT, INSERT, UPDATE ON agent_runs TO 'portal_agents'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE ON agent_runs TO 'portal_agents'@'localhost';
GRANT SELECT, INSERT, UPDATE ON agent_events TO 'portal_agents'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE ON agent_events TO 'portal_agents'@'localhost';
GRANT SELECT, INSERT, UPDATE ON agent_daily_budgets TO 'portal_agents'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE ON agent_daily_budgets TO 'portal_agents'@'localhost';
GRANT SELECT, INSERT, UPDATE ON agent_content_drafts TO 'portal_agents'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE ON agent_content_drafts TO 'portal_agents'@'localhost';
GRANT SELECT, INSERT, UPDATE ON blog_post_metrics_daily TO 'portal_agents'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE ON blog_post_metrics_daily TO 'portal_agents'@'localhost';
GRANT SELECT, INSERT, UPDATE ON blog_tombstones TO 'portal_agents'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE ON blog_tombstones TO 'portal_agents'@'localhost';
GRANT SELECT, INSERT, UPDATE ON expired_jobs_tombstones TO 'portal_agents'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE ON expired_jobs_tombstones TO 'portal_agents'@'localhost';
GRANT SELECT, INSERT, UPDATE ON seo_category_metrics TO 'portal_agents'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE ON seo_category_metrics TO 'portal_agents'@'localhost';
GRANT SELECT, INSERT, UPDATE ON companies TO 'portal_agents'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE ON companies TO 'portal_agents'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON subscribers TO 'portal_agents'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE, DELETE ON subscribers TO 'portal_agents'@'localhost';
GRANT SELECT, INSERT, UPDATE ON email_deliveries TO 'portal_agents'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE ON email_deliveries TO 'portal_agents'@'localhost';
GRANT SELECT, INSERT, UPDATE ON email_suppression_list TO 'portal_agents'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE ON email_suppression_list TO 'portal_agents'@'localhost';
GRANT SELECT, INSERT, UPDATE ON email_tracking_daily TO 'portal_agents'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE ON email_tracking_daily TO 'portal_agents'@'localhost';
GRANT SELECT, INSERT, UPDATE ON subscriber_job_notifications TO 'portal_agents'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE ON subscriber_job_notifications TO 'portal_agents'@'localhost';
GRANT SELECT, INSERT, UPDATE ON saved_jobs_reminders TO 'portal_agents'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE ON saved_jobs_reminders TO 'portal_agents'@'localhost';
GRANT SELECT, INSERT, UPDATE ON streak_reminders TO 'portal_agents'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE ON streak_reminders TO 'portal_agents'@'localhost';

-- Purga controlada y tombstones (SELECT, INSERT, UPDATE, DELETE acotado a tablas con ciclo de vida/RGPD)
GRANT SELECT, INSERT, UPDATE, DELETE ON jobs TO 'portal_agents'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE, DELETE ON jobs TO 'portal_agents'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON blog_posts TO 'portal_agents'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE, DELETE ON blog_posts TO 'portal_agents'@'localhost';
GRANT SELECT, DELETE ON user_saved_jobs TO 'portal_agents'@'127.0.0.1';
GRANT SELECT, DELETE ON user_saved_jobs TO 'portal_agents'@'localhost';
GRANT SELECT, DELETE ON sponsored_jobs TO 'portal_agents'@'127.0.0.1';
GRANT SELECT, DELETE ON sponsored_jobs TO 'portal_agents'@'localhost';
GRANT SELECT, DELETE ON newsletter_sponsors TO 'portal_agents'@'127.0.0.1';
GRANT SELECT, DELETE ON newsletter_sponsors TO 'portal_agents'@'localhost';
GRANT SELECT, DELETE ON email_tracking TO 'portal_agents'@'127.0.0.1';
GRANT SELECT, DELETE ON email_tracking TO 'portal_agents'@'localhost';
GRANT SELECT, DELETE ON user_sessions TO 'portal_agents'@'127.0.0.1';
GRANT SELECT, DELETE ON user_sessions TO 'portal_agents'@'localhost';
GRANT SELECT, DELETE ON user_password_resets TO 'portal_agents'@'127.0.0.1';
GRANT SELECT, DELETE ON user_password_resets TO 'portal_agents'@'localhost';
GRANT SELECT, DELETE ON review_reports TO 'portal_agents'@'127.0.0.1';
GRANT SELECT, DELETE ON review_reports TO 'portal_agents'@'localhost';
GRANT SELECT, DELETE ON user_email_verifications TO 'portal_agents'@'127.0.0.1';
GRANT SELECT, DELETE ON user_email_verifications TO 'portal_agents'@'localhost';
GRANT SELECT, DELETE ON revoked_admin_sessions TO 'portal_agents'@'127.0.0.1';
GRANT SELECT, DELETE ON revoked_admin_sessions TO 'portal_agents'@'localhost';
GRANT SELECT, DELETE ON revoked_magic_tokens TO 'portal_agents'@'127.0.0.1';
GRANT SELECT, DELETE ON revoked_magic_tokens TO 'portal_agents'@'localhost';
GRANT SELECT, DELETE ON admin_trusted_devices TO 'portal_agents'@'127.0.0.1';
GRANT SELECT, DELETE ON admin_trusted_devices TO 'portal_agents'@'localhost';

-- Analítica propia sin PII (rollup diario y purga 30d; solo lectura financiera en payments_ledger)
GRANT SELECT, INSERT, UPDATE, DELETE ON analytics_events_raw TO 'portal_agents'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE, DELETE ON analytics_events_raw TO 'portal_agents'@'localhost';
GRANT SELECT, INSERT, UPDATE ON analytics_daily_pages TO 'portal_agents'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE ON analytics_daily_pages TO 'portal_agents'@'localhost';
GRANT SELECT, INSERT, UPDATE ON analytics_daily_sources TO 'portal_agents'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE ON analytics_daily_sources TO 'portal_agents'@'localhost';
GRANT SELECT, INSERT, UPDATE ON analytics_daily_searches TO 'portal_agents'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE ON analytics_daily_searches TO 'portal_agents'@'localhost';
GRANT SELECT, INSERT, UPDATE ON metrics_ingest_state TO 'portal_agents'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE ON metrics_ingest_state TO 'portal_agents'@'localhost';
GRANT SELECT ON payments_ledger TO 'portal_agents'@'127.0.0.1';
GRANT SELECT ON payments_ledger TO 'portal_agents'@'localhost';
GRANT SELECT ON v_ai_overview_30d TO 'portal_agents'@'127.0.0.1';
GRANT SELECT ON v_ai_overview_30d TO 'portal_agents'@'localhost';
GRANT SELECT ON v_ai_top_pages_30d TO 'portal_agents'@'127.0.0.1';
GRANT SELECT ON v_ai_top_pages_30d TO 'portal_agents'@'localhost';
GRANT SELECT ON v_ai_search_gaps_30d TO 'portal_agents'@'127.0.0.1';
GRANT SELECT ON v_ai_search_gaps_30d TO 'portal_agents'@'localhost';
GRANT SELECT ON v_ai_revenue_monthly TO 'portal_agents'@'127.0.0.1';
GRANT SELECT ON v_ai_revenue_monthly TO 'portal_agents'@'localhost';

-- Oficina de Cumplimiento (Seguridad y Legal): hallazgos y lectura mínima de auditoría admin
GRANT SELECT, INSERT, UPDATE ON security_legal_findings TO 'portal_agents'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE ON security_legal_findings TO 'portal_agents'@'localhost';
GRANT SELECT ON admin_audit_logs TO 'portal_agents'@'127.0.0.1';
GRANT SELECT ON admin_audit_logs TO 'portal_agents'@'localhost';
GRANT SELECT ON admin_security_state TO 'portal_agents'@'127.0.0.1';
GRANT SELECT ON admin_security_state TO 'portal_agents'@'localhost';

-- Panel web /admin/seguridad-legal (usuario portal_user)
GRANT SELECT, INSERT, UPDATE ON security_legal_findings TO 'portal_user'@'localhost';

-- 5. Usuario exclusivo de solo lectura sin PII para IAs / herramientas de análisis
CREATE USER IF NOT EXISTS 'portal_analyst'@'127.0.0.1' IDENTIFIED BY 'CHANGE_ME_ANALYST_PASSWORD';
CREATE USER IF NOT EXISTS 'portal_analyst'@'localhost' IDENTIFIED BY 'CHANGE_ME_ANALYST_PASSWORD';
GRANT SELECT ON v_ai_overview_30d TO 'portal_analyst'@'127.0.0.1';
GRANT SELECT ON v_ai_overview_30d TO 'portal_analyst'@'localhost';
GRANT SELECT ON v_ai_top_pages_30d TO 'portal_analyst'@'127.0.0.1';
GRANT SELECT ON v_ai_top_pages_30d TO 'portal_analyst'@'localhost';
GRANT SELECT ON v_ai_search_gaps_30d TO 'portal_analyst'@'127.0.0.1';
GRANT SELECT ON v_ai_search_gaps_30d TO 'portal_analyst'@'localhost';
GRANT SELECT ON v_ai_revenue_monthly TO 'portal_analyst'@'127.0.0.1';
GRANT SELECT ON v_ai_revenue_monthly TO 'portal_analyst'@'localhost';
GRANT SELECT ON blog_post_metrics_daily TO 'portal_analyst'@'127.0.0.1';
GRANT SELECT ON blog_post_metrics_daily TO 'portal_analyst'@'localhost';
GRANT SELECT ON seo_category_metrics TO 'portal_analyst'@'127.0.0.1';
GRANT SELECT ON seo_category_metrics TO 'portal_analyst'@'localhost';

FLUSH PRIVILEGES;
