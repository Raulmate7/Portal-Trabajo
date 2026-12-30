#!/usr/bin/env python3
"""
Script unificado e idempotente de verificación y migración de esquema MySQL para producción.
Soporta ejecución directa (PyMySQL / DATABASE_URL) o a través de db_proxy.php (DB_PROXY_URL / DB_PROXY_TOKEN).
Garantiza que todas las tablas, columnas e índices requeridos por Next.js y los scrapers de Python estén presentes.
"""

import os
import sys
import json
import urllib.request
import urllib.error
from dotenv import load_dotenv

load_dotenv(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".env"))
load_dotenv()

def get_executor():
    """Conecta directamente a MySQL (BACK-039: sin abortar si DB_PROXY_URL residual existe en el entorno)."""
    if not os.getenv("MYSQL_HOST") and not os.getenv("DATABASE_URL"):
        print("❌ Error crítico: Configure MYSQL_HOST/MYSQL_USER/MYSQL_PASSWORD o DATABASE_URL.")
        sys.exit(1)

    try:
        from db_helper import get_db_connection
        conn = get_db_connection()
        print("🔌 Conectando directamente a MySQL con credenciales de entorno...")

        def run_direct(sql, params=None):
            with conn.cursor() as cursor:
                parsed_sql = sql
                if params:
                    import re
                    parsed_sql = re.sub(r'\$\d+', '%s', sql)
                    cursor.execute(parsed_sql, params)
                else:
                    cursor.execute(parsed_sql)
                try:
                    return cursor.fetchall()
                except Exception:
                    return []

        return run_direct, conn
    except Exception as e:
        print(f"⚠️ No se pudo conectar directamente a MySQL ({e}).")
        print("Configure MYSQL_USER/MYSQL_DATABASE o DATABASE_URL directa en .env")
        sys.exit(1)

def run_migration():
    execute, conn = get_executor()
    try:
        _run_migration_steps(execute)
    finally:
        try:
            conn.close()
        except Exception:
            pass

def _run_migration_steps(execute):

    print("\n📦 [1/10] Verificando tabla 'sectors'...")
    execute("""
        CREATE TABLE IF NOT EXISTS sectors (
            id INT AUTO_INCREMENT PRIMARY KEY,
            name VARCHAR(255) NOT NULL,
            slug VARCHAR(255) UNIQUE NOT NULL,
            keywords JSON NOT NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    """)

    print("\n📦 [2/10] Verificando tabla 'jobs'...")
    execute("""
        CREATE TABLE IF NOT EXISTS jobs (
            id VARCHAR(255) PRIMARY KEY,
            sector_id INT NULL,
            title VARCHAR(500) NOT NULL,
            title_es VARCHAR(500) NULL,
            company VARCHAR(255) NOT NULL,
            company_email VARCHAR(255) NULL,
            location VARCHAR(255) DEFAULT 'Remoto',
            salary VARCHAR(100) DEFAULT 'Consultar',
            salary_min DECIMAL(12, 2) NULL,
            salary_max DECIMAL(12, 2) NULL,
            salary_currency VARCHAR(10) DEFAULT 'EUR',
            description_snippet MEDIUMTEXT NULL,
            description_snippet_es MEDIUMTEXT NULL,
            url_source VARCHAR(1000) NOT NULL,
            category VARCHAR(100) DEFAULT 'Otros',
            is_active BOOLEAN DEFAULT TRUE,
            is_featured BOOLEAN DEFAULT FALSE,
            plan VARCHAR(50) DEFAULT 'basico',
            featured_expires_at TIMESTAMP NULL,
            stripe_session_id VARCHAR(255) NULL,
            views_count INT DEFAULT 0,
            applications_count INT DEFAULT 0,
            impressions_count INT DEFAULT 0,
            clicks_count INT DEFAULT 0,
            last_tweeted_at TIMESTAMP NULL,
            last_linkedin_posted_at TIMESTAMP NULL,
            last_tooted_at TIMESTAMP NULL,
            last_bluesky_posted_at TIMESTAMP NULL,
            last_pinterest_posted_at TIMESTAMP NULL,
            last_threads_posted_at TIMESTAMP NULL,
            last_youtube_posted_at TIMESTAMP NULL,
            last_instant_alert_sent_at TIMESTAMP NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_jobs_sector_id (sector_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    """)

    job_columns = [
        ('salary_min', 'DECIMAL(12, 2) NULL'),
        ('salary_max', 'DECIMAL(12, 2) NULL'),
        ('salary_currency', "VARCHAR(10) DEFAULT 'EUR'"),
        ('title_es', 'VARCHAR(500) NULL'),
        ('description_snippet_es', 'MEDIUMTEXT NULL'),
        ('company_email', 'VARCHAR(255) NULL'),
        ('is_featured', 'BOOLEAN DEFAULT FALSE'),
        ('plan', "VARCHAR(50) DEFAULT 'basico'"),
        ('featured_expires_at', 'TIMESTAMP NULL'),
        ('stripe_session_id', 'VARCHAR(255) NULL'),
        ('views_count', 'INT DEFAULT 0'),
        ('applications_count', 'INT DEFAULT 0'),
        ('impressions_count', 'INT DEFAULT 0'),
        ('clicks_count', 'INT DEFAULT 0'),
        ('last_tweeted_at', 'TIMESTAMP NULL'),
        ('last_linkedin_posted_at', 'TIMESTAMP NULL'),
        ('last_tooted_at', 'TIMESTAMP NULL'),
        ('last_bluesky_posted_at', 'TIMESTAMP NULL'),
        ('last_pinterest_posted_at', 'TIMESTAMP NULL'),
        ('last_threads_posted_at', 'TIMESTAMP NULL'),
        ('last_youtube_posted_at', 'TIMESTAMP NULL'),
        ('last_instant_alert_sent_at', 'TIMESTAMP NULL'),
        ('google_indexed_at', 'TIMESTAMP NULL'),
        ('indexnow_sent_at', 'TIMESTAMP NULL'),
        ('alt_sources_json', 'JSON NULL'),
        ('geo_scope', 'VARCHAR(32) NULL'),
        ('salary_eur_min', 'INT NULL'),
        ('salary_eur_max', 'INT NULL'),
        ('fx_rate_date', 'DATE NULL'),
        ('has_initial_salary', 'BOOLEAN NULL'),
        ('has_collective_agreement', 'BOOLEAN NULL'),
        ('rdl_39_2026_compliant', 'BOOLEAN NULL'),
        ('gender_neutral_check', 'BOOLEAN NULL'),
    ]
    for col, col_def in job_columns:
        try:
            cols = execute(f"SHOW COLUMNS FROM jobs LIKE '{col}'")
            if not cols:
                execute(f"ALTER TABLE jobs ADD COLUMN {col} {col_def}")
                print(f"  + Columna '{col}' añadida a jobs.")
        except Exception as err:
            if "1060" in str(err) or "duplicate column" in str(err).lower():
                continue
            raise

    print("\n📦 [3/10] Verificando tabla 'subscribers'...")
    execute("""
        CREATE TABLE IF NOT EXISTS subscribers (
            id INT AUTO_INCREMENT PRIMARY KEY,
            email VARCHAR(255) UNIQUE NOT NULL,
            tech_keywords VARCHAR(500) DEFAULT 'todas',
            tech_keywords_json JSON NULL,
            location_pref VARCHAR(255) DEFAULT 'todas',
            frequency VARCHAR(50) DEFAULT 'daily',
            referred_by VARCHAR(255) NULL,
            referrals_count INT DEFAULT 0,
            referrals_notified_count INT DEFAULT 0,
            is_premium BOOLEAN DEFAULT FALSE,
            stripe_customer_id VARCHAR(255) NULL,
            stripe_subscription_id VARCHAR(255) NULL,
            last_sent_at TIMESTAMP NULL,
            onboarding_stage INT DEFAULT 0,
            onboarding_last_sent_at TIMESTAMP NULL,
            last_activity_at TIMESTAMP NULL,
            reactivation_stage INT DEFAULT 0,
            reactivation_last_sent_at TIMESTAMP NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    """)

    sub_columns = [
        ('is_premium', 'BOOLEAN DEFAULT FALSE'),
        ('tech_keywords_json', 'JSON NULL'),
        ('stripe_customer_id', 'VARCHAR(255) NULL'),
        ('stripe_subscription_id', 'VARCHAR(255) NULL'),
        ('referrals_count', 'INT DEFAULT 0'),
        ('referrals_notified_count', 'INT DEFAULT 0'),
        ('last_sent_at', 'TIMESTAMP NULL'),
        ('onboarding_stage', 'INT DEFAULT 0'),
        ('onboarding_last_sent_at', 'TIMESTAMP NULL'),
        ('last_activity_at', 'TIMESTAMP NULL'),
        ('reactivation_stage', 'INT DEFAULT 0'),
        ('reactivation_last_sent_at', 'TIMESTAMP NULL'),
        ('source', 'VARCHAR(100) NULL'),
        ('is_active', 'BOOLEAN DEFAULT TRUE'),
        ('consent_timestamp', 'TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP'),
        ('consent_ip_hash', 'VARCHAR(64) NULL'),
        ('consent_policy_version', 'VARCHAR(50) DEFAULT "v2026.11"'),
        ('marketing_accepted', 'BOOLEAN DEFAULT FALSE'),
        ('consent_alerts_at', 'TIMESTAMP NULL'),
        ('consent_marketing_at', 'TIMESTAMP NULL'),
        ('confirmed_at', 'TIMESTAMP NULL'),
        ('unsubscribed_at', 'TIMESTAMP NULL'),
        ('status', 'VARCHAR(50) DEFAULT "active"'),
        ('user_id', 'INT NULL'),
        ('newsletter_last_sent_at', 'TIMESTAMP NULL'),
        ('alert_last_sent_at', 'TIMESTAMP NULL'),
    ]
    for col, col_def in sub_columns:
        try:
            cols = execute(f"SHOW COLUMNS FROM subscribers LIKE '{col}'")
            if not cols:
                execute(f"ALTER TABLE subscribers ADD COLUMN {col} {col_def}")
                print(f"  + Columna '{col}' añadida a subscribers.")
        except Exception as err:
            if "1060" in str(err) or "duplicate column" in str(err).lower():
                continue
            raise

    print("\n📦 [4/10] Verificando tabla 'sponsored_jobs'...")
    execute("""
        CREATE TABLE IF NOT EXISTS sponsored_jobs (
            id INT AUTO_INCREMENT PRIMARY KEY,
            company_name VARCHAR(255) NOT NULL,
            company_email VARCHAR(255) NOT NULL,
            company_phone VARCHAR(100) NULL,
            company_nif VARCHAR(64) NULL,
            company_fiscal_address VARCHAR(300) NULL,
            job_title VARCHAR(500) NOT NULL,
            job_location VARCHAR(255) NULL,
            job_salary VARCHAR(100) NULL,
            job_description MEDIUMTEXT NULL,
            job_url VARCHAR(1000) NULL,
            plan VARCHAR(50) DEFAULT 'basico',
            status VARCHAR(50) DEFAULT 'pendiente',
            stripe_session_id VARCHAR(255) NULL,
            job_id VARCHAR(255) NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    """)
    for col, col_def in [
        ('company_nif', 'VARCHAR(64) NULL'),
        ('company_fiscal_address', 'VARCHAR(300) NULL'),
    ]:
        try:
            cols = execute(f"SHOW COLUMNS FROM sponsored_jobs LIKE '{col}'")
            if not cols:
                execute(f"ALTER TABLE sponsored_jobs ADD COLUMN {col} {col_def}")
                print(f"  + Columna '{col}' añadida a sponsored_jobs.")
        except Exception as err:
            print(f"  * Nota sobre sponsored_jobs.{col}: {err}")

    print("\n📦 [5/10] Verificando tabla 'premium_leads'...")
    execute("""
        CREATE TABLE IF NOT EXISTS premium_leads (
            id INT AUTO_INCREMENT PRIMARY KEY,
            name VARCHAR(255) NOT NULL,
            email VARCHAR(255) NOT NULL,
            stack VARCHAR(500) NOT NULL,
            experience VARCHAR(100) NOT NULL,
            linkedin VARCHAR(500) NULL,
            consent_timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            consent_ip_hash VARCHAR(64) NULL,
            consent_policy_version VARCHAR(50) DEFAULT 'v2026.11',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    """)

    lead_columns = [
        ('consent_timestamp', 'TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP'),
        ('consent_ip_hash', 'VARCHAR(64) NULL'),
        ('consent_policy_version', 'VARCHAR(50) DEFAULT "v2026.11"'),
    ]
    for col, col_def in lead_columns:
        try:
            cols = execute(f"SHOW COLUMNS FROM premium_leads LIKE '{col}'")
            if not cols:
                execute(f"ALTER TABLE premium_leads ADD COLUMN {col} {col_def}")
                print(f"  + Columna '{col}' añadida a premium_leads.")
        except Exception as err:
            print(f"  * Nota sobre premium_leads.{col}: {err}")

    print("\n📦 [6/10] Verificando tabla 'newsletter_sponsors'...")
    execute("""
        CREATE TABLE IF NOT EXISTS newsletter_sponsors (
            id INT AUTO_INCREMENT PRIMARY KEY,
            company_name VARCHAR(255) NOT NULL,
            company_email VARCHAR(255) NOT NULL,
            plan VARCHAR(50) DEFAULT 'newsletter_sponsorship',
            status VARCHAR(50) DEFAULT 'pendiente',
            stripe_session_id VARCHAR(255) NULL,
            job_id VARCHAR(255) NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    """)

    print("\n📦 [7/10] Verificando tabla 'recruiter_affiliates'...")
    execute("""
        CREATE TABLE IF NOT EXISTS recruiter_affiliates (
            id INT AUTO_INCREMENT PRIMARY KEY,
            recruiter_email VARCHAR(255) NOT NULL,
            affiliate_code VARCHAR(100) NOT NULL,
            referred_company_name VARCHAR(255) NULL,
            plan VARCHAR(50) NULL,
            commission_cents INT NOT NULL DEFAULT 0,
            stripe_session_id VARCHAR(255) NULL,
            commission_paid BOOLEAN DEFAULT FALSE,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_affiliate_code (affiliate_code)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    """)
    for col, col_def in [
        ('plan', 'VARCHAR(50) NULL'),
        ('commission_cents', 'INT NOT NULL DEFAULT 0'),
        ('stripe_session_id', 'VARCHAR(255) NULL'),
    ]:
        try:
            cols = execute(f"SHOW COLUMNS FROM recruiter_affiliates LIKE '{col}'")
            if not cols:
                execute(f"ALTER TABLE recruiter_affiliates ADD COLUMN {col} {col_def}")
                print(f"  + Columna '{col}' añadida a recruiter_affiliates.")
        except Exception as err:
            print(f"  * Nota sobre recruiter_affiliates.{col}: {err}")
    try:
        cols_owner = execute("SHOW COLUMNS FROM recruiter_affiliates LIKE 'base_email_key'")
        if not cols_owner:
            execute(
                "ALTER TABLE recruiter_affiliates ADD COLUMN base_email_key VARCHAR(255) "
                "GENERATED ALWAYS AS (CASE WHEN referred_company_name IS NULL THEN LOWER(recruiter_email) ELSE NULL END) STORED"
            )
        idx_owner = execute("SHOW INDEX FROM recruiter_affiliates WHERE Key_name = 'uniq_recruiter_affiliate_owner'")
        if not idx_owner:
            execute("ALTER TABLE recruiter_affiliates ADD UNIQUE KEY uniq_recruiter_affiliate_owner (base_email_key)")
        idx_sess = execute("SHOW INDEX FROM recruiter_affiliates WHERE Key_name = 'uniq_recruiter_affiliate_session'")
        if not idx_sess:
            execute("ALTER TABLE recruiter_affiliates ADD UNIQUE KEY uniq_recruiter_affiliate_session (affiliate_code, stripe_session_id)")
    except Exception as err:
        print(f"  * Nota índices recruiter_affiliates: {err}")

    print("\n📦 [7b/15] Verificando tabla 'recruiter_credits' (M03-019 Packs B2B)...")
    execute("""
        CREATE TABLE IF NOT EXISTS recruiter_credits (
            id INT AUTO_INCREMENT PRIMARY KEY,
            company_email VARCHAR(255) NOT NULL,
            company_name VARCHAR(255) NULL,
            plan VARCHAR(50) NOT NULL,
            target_job_plan VARCHAR(50) NOT NULL DEFAULT 'destacado_pro',
            credits_total INT NOT NULL,
            credits_remaining INT NOT NULL,
            stripe_session_id VARCHAR(255) NULL,
            expires_at TIMESTAMP NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE KEY uniq_recruiter_credits_stripe_session (stripe_session_id),
            INDEX idx_recruiter_credits_email (company_email, credits_remaining, expires_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    """)

    print("\n📦 [8/10] Verificando tabla 'stripe_processed_events'...")
    execute("""
        CREATE TABLE IF NOT EXISTS stripe_processed_events (
            event_id VARCHAR(255) PRIMARY KEY,
            event_type VARCHAR(100) NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    """)

    print("\n📦 [9/10] Verificando tabla 'report_downloads'...")
    execute("""
        CREATE TABLE IF NOT EXISTS report_downloads (
            session_id VARCHAR(255) PRIMARY KEY,
            email VARCHAR(255) NOT NULL,
            plan VARCHAR(50) NOT NULL,
            download_count INT DEFAULT 1,
            max_downloads INT DEFAULT 5,
            last_downloaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    """)

    print("\n📦 [10/11] Verificando tabla 'job_reactions'...")
    execute("""
        CREATE TABLE IF NOT EXISTS job_reactions (
            id INT AUTO_INCREMENT PRIMARY KEY,
            job_id VARCHAR(255) NOT NULL,
            reaction_type VARCHAR(50) NOT NULL,
            client_ip_hash VARCHAR(64) NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_reaction_job (job_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    """)

    print("\n📦 [11/15] Verificando tabla 'blog_posts'...")
    execute("""
        CREATE TABLE IF NOT EXISTS blog_posts (
            id INT AUTO_INCREMENT PRIMARY KEY,
            slug VARCHAR(255) UNIQUE NOT NULL,
            title VARCHAR(500) NOT NULL,
            excerpt TEXT NULL,
            content MEDIUMTEXT NULL,
            date DATE NULL,
            author VARCHAR(100) DEFAULT 'Equipo Editorial',
            is_evergreen BOOLEAN DEFAULT FALSE,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_blog_date (date DESC)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    """)

    print("\n📦 [12/15] Verificando tabla 'company_reviews'...")
    execute("""
        CREATE TABLE IF NOT EXISTS company_reviews (
            id INT AUTO_INCREMENT PRIMARY KEY,
            company_slug VARCHAR(255) NOT NULL,
            rating INT NOT NULL,
            review_text TEXT NOT NULL,
            role VARCHAR(255) DEFAULT 'Anónimo',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_company_slug (company_slug)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    """)

    print("\n📦 [13/15] Verificando tabla 'email_tracking'...")
    execute("""
        CREATE TABLE IF NOT EXISTS email_tracking (
            id INT AUTO_INCREMENT PRIMARY KEY,
            email VARCHAR(255) NOT NULL,
            campaign VARCHAR(100) NOT NULL,
            clicked_url VARCHAR(1000) NULL,
            opened_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_tracking_email (email),
            INDEX idx_tracking_campaign (campaign)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    """)

    print("\n📦 [14/17] Verificando tabla 'email_suppression_list'...")
    execute("""
        CREATE TABLE IF NOT EXISTS email_suppression_list (
            id INT AUTO_INCREMENT PRIMARY KEY,
            email_hash VARCHAR(64) UNIQUE NOT NULL,
            reason VARCHAR(100) DEFAULT 'unsubscribe',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_suppression_hash (email_hash)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    """)

    print("\n📦 [15/17] Verificando tabla 'consent_audit_log'...")
    execute("""
        CREATE TABLE IF NOT EXISTS consent_audit_log (
            id INT AUTO_INCREMENT PRIMARY KEY,
            email_hash VARCHAR(64) NOT NULL,
            action VARCHAR(50) NOT NULL,
            policy_version VARCHAR(50) NULL,
            marketing_accepted BOOLEAN DEFAULT FALSE,
            ip_hash VARCHAR(64) NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_consent_audit_hash (email_hash)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    """)

    print("\n📦 [16/17] Verificando tabla 'saved_jobs_reminders'...")
    execute("""
        CREATE TABLE IF NOT EXISTS saved_jobs_reminders (
            id INT AUTO_INCREMENT PRIMARY KEY,
            email VARCHAR(255) NOT NULL,
            sent_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_saved_jobs_email (email)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    """)

    print("\n📦 [15/15] Verificando tabla 'streak_reminders'...")
    execute("""
        CREATE TABLE IF NOT EXISTS streak_reminders (
            id INT AUTO_INCREMENT PRIMARY KEY,
            email VARCHAR(255) NOT NULL,
            sent_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            date_sent DATE NULL,
            INDEX idx_streak_reminders_email (email),
            UNIQUE KEY uq_streak_email_date (email, date_sent)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    """)

    print("\n📦 [16/16] Verificando tabla 'review_reports' (SEC-028)...")
    execute("""
        CREATE TABLE IF NOT EXISTS review_reports (
            id INT AUTO_INCREMENT PRIMARY KEY,
            review_id INT NOT NULL,
            company_slug VARCHAR(100) NOT NULL,
            reason VARCHAR(100) NOT NULL,
            explanation TEXT NOT NULL,
            reporter_email VARCHAR(150) NOT NULL,
            status VARCHAR(30) DEFAULT 'pendiente_moderacion',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            KEY idx_review_id (review_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    """)

    print("\n📦 [17/19] Verificando tabla maestra 'companies' (FUNC-049)...")
    execute("""
        CREATE TABLE IF NOT EXISTS companies (
            id INT AUTO_INCREMENT PRIMARY KEY,
            canonical_name VARCHAR(255) NOT NULL,
            slug VARCHAR(255) UNIQUE NOT NULL,
            domain VARCHAR(255) NULL,
            logo_url VARCHAR(500) NULL,
            verified BOOLEAN DEFAULT FALSE,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_companies_domain (domain)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    """)

    print("\n📦 [18/19] Verificando tabla 'email_tracking_daily' (FUNC-058)...")
    execute("""
        CREATE TABLE IF NOT EXISTS email_tracking_daily (
            campaign VARCHAR(100) NOT NULL,
            summary_date DATE NOT NULL,
            opens_count INT DEFAULT 0,
            clicks_count INT DEFAULT 0,
            PRIMARY KEY (campaign, summary_date)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    """)

    print("\n📦 [19/19] Verificando tabla 'subscriber_skills' (FUNC-053)...")
    execute("""
        CREATE TABLE IF NOT EXISTS subscriber_skills (
            subscriber_email VARCHAR(255) NOT NULL,
            skill VARCHAR(100) NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (subscriber_email, skill),
            INDEX idx_subscriber_skills_skill (skill)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    """)

    def ensure_column(table_name: str, column_name: str, col_def: str):
        rows = execute(
            "SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = %s AND COLUMN_NAME = %s",
            (table_name, column_name),
        )
        if not rows or int(rows[0][0]) == 0:
            execute(f"ALTER TABLE {table_name} ADD COLUMN {column_name} {col_def}")
            print(f"  + Columna '{table_name}.{column_name}' añadida.")

    print("\n📦 [20/21] Verificando tabla 'email_deliveries' (checkpoints SMTP, FUNC-046)...")
    execute("""
        CREATE TABLE IF NOT EXISTS email_deliveries (
            id INT AUTO_INCREMENT PRIMARY KEY,
            campaign_key VARCHAR(120) NOT NULL,
            subscriber_email VARCHAR(255) NOT NULL,
            status VARCHAR(30) DEFAULT 'sent',
            sent_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE KEY uq_delivery_campaign_email (campaign_key, subscriber_email),
            INDEX idx_delivery_campaign (campaign_key)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    """)

    print("\n📦 [21/25] Verificando tabla 'subscriber_job_notifications' (dedup alertas, FUNC-055)...")
    execute("""
        CREATE TABLE IF NOT EXISTS subscriber_job_notifications (
            subscriber_email VARCHAR(255) NOT NULL,
            job_id VARCHAR(255) NOT NULL,
            channel VARCHAR(40) DEFAULT 'email',
            sent_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (subscriber_email, job_id, channel)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    """)

    print("\n📦 [22/25] Verificando tabla 'users' (cuentas de usuario y preferencia de email)...")
    execute("""
        CREATE TABLE IF NOT EXISTS users (
            id INT AUTO_INCREMENT PRIMARY KEY,
            uuid CHAR(36) UNIQUE NOT NULL,
            email VARCHAR(255) UNIQUE NOT NULL,
            password_hash VARCHAR(255) NOT NULL,
            full_name VARCHAR(150) NULL,
            role ENUM('candidate', 'company', 'recruiter') DEFAULT 'candidate',
            email_verified BOOLEAN DEFAULT FALSE,
            email_notifications_enabled BOOLEAN NOT NULL DEFAULT FALSE,
            email_consent_updated_at TIMESTAMP NULL,
            privacy_policy_version VARCHAR(50) DEFAULT 'v2026.11',
            consent_ip_hash VARCHAR(64) NULL,
            session_version INT NOT NULL DEFAULT 1,
            last_login_at TIMESTAMP NULL,
            is_active BOOLEAN DEFAULT TRUE,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_users_email_notif (email_notifications_enabled, is_active)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    """)

    print("\n📦 [23/25] Verificando tabla 'user_sessions' (sesiones activas revocables)...")
    execute("""
        CREATE TABLE IF NOT EXISTS user_sessions (
            jti VARCHAR(64) PRIMARY KEY,
            user_id INT NOT NULL,
            ip_hash VARCHAR(64) NULL,
            user_agent VARCHAR(255) NULL,
            expires_at BIGINT NOT NULL,
            revoked BOOLEAN DEFAULT FALSE,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_user_sessions_user (user_id),
            INDEX idx_user_sessions_expires (expires_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    """)

    print("\n📦 [24/25] Verificando tabla 'user_password_resets' (recuperación de contraseña)...")
    execute("""
        CREATE TABLE IF NOT EXISTS user_password_resets (
            token_hash VARCHAR(64) PRIMARY KEY,
            user_id INT NOT NULL,
            expires_at BIGINT NOT NULL,
            used_at TIMESTAMP NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_password_resets_user (user_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    """)

    print("\n📦 [25/25] Verificando tabla 'user_saved_jobs' (ofertas guardadas en la nube)...")
    execute("""
        CREATE TABLE IF NOT EXISTS user_saved_jobs (
            user_id INT NOT NULL,
            job_id VARCHAR(255) NOT NULL,
            saved_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (user_id, job_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    """)

    ensure_column("newsletter_sponsors", "company_nif", "VARCHAR(64) NULL")
    ensure_column("newsletter_sponsors", "company_fiscal_address", "VARCHAR(300) NULL")
    ensure_column("newsletter_sponsors", "headline", "VARCHAR(120) NULL")
    # R3-M02-012 / R3-M02-016 / R3-M02-027: columnas aditivas candidato/auth/referidos
    ensure_column("users", "pending_prefs_json", "TEXT NULL")
    ensure_column("user_sessions", "last_active_at", "TIMESTAMP NULL")
    ensure_column("subscribers", "referral_code", "VARCHAR(16) NULL")
    try:
        idx_rows = execute("SHOW INDEX FROM subscribers WHERE Key_name = 'uq_subscribers_referral_code'")
        if not idx_rows:
            execute("CREATE UNIQUE INDEX uq_subscribers_referral_code ON subscribers (referral_code)")
            print("  + Índice único 'uq_subscribers_referral_code' añadido a subscribers.")
    except Exception as err:
        if "1061" not in str(err) and "duplicate key" not in str(err).lower():
            raise
    # R3-M03-007 / R3-M03-012 / R3-M03-016: columnas aditivas Stripe/B2B/facturación/afiliados
    ensure_column("subscribers", "subscription_status", "VARCHAR(32) NULL")
    ensure_column("subscribers", "cancel_at_period_end", "BOOLEAN NOT NULL DEFAULT FALSE")
    ensure_column("subscribers", "current_period_end", "TIMESTAMP NULL")
    ensure_column("display_sponsors", "subscription_status", "VARCHAR(32) NULL")
    ensure_column("display_sponsors", "cancel_at_period_end", "BOOLEAN NOT NULL DEFAULT FALSE")
    ensure_column("display_sponsors", "current_period_end", "TIMESTAMP NULL")
    ensure_column("recruiter_credits", "stripe_invoice_id", "VARCHAR(255) NULL")
    ensure_column("newsletter_sponsors", "stripe_invoice_id", "VARCHAR(255) NULL")
    ensure_column("recruiter_affiliates", "commission_status", "ENUM('pending','paid','reverted') NOT NULL DEFAULT 'pending'")
    ensure_column("newsletter_sponsors", "ad_copy", "VARCHAR(280) NULL")
    ensure_column("newsletter_sponsors", "target_url", "VARCHAR(500) NULL")
    ensure_column("newsletter_sponsors", "scheduled_edition_date", "DATE NULL")
    ensure_column("blog_posts", "cluster_id", "VARCHAR(64) NULL")
    ensure_column("sponsored_jobs", "stripe_invoice_id", "VARCHAR(128) NULL")
    ensure_column("recruiter_affiliates", "payout_requested_at", "TIMESTAMP NULL")
    ensure_column("recruiter_affiliates", "payout_method_note", "VARCHAR(255) NULL")
    ensure_column("companies", "industry", "VARCHAR(120) NULL")
    ensure_column("companies", "headquarters", "VARCHAR(120) NULL")
    ensure_column("companies", "career_page_url", "VARCHAR(500) NULL")
    ensure_column("companies", "salary_transparency_pct", "TINYINT UNSIGNED NULL")
    ensure_column("jobs", "company_slug", "VARCHAR(255) NULL")
    ensure_column("company_reviews", "salary_rating", "TINYINT NULL")
    ensure_column("company_reviews", "culture_rating", "TINYINT NULL")
    ensure_column("company_reviews", "remote_rating", "TINYINT NULL")
    ensure_column("company_reviews", "recommends", "BOOLEAN NULL")
    ensure_column("company_reviews", "pros", "VARCHAR(500) NULL")
    ensure_column("company_reviews", "cons", "VARCHAR(500) NULL")
    ensure_column("subscribers", "user_id", "INT NULL")
    ensure_column("users", "streak_count", "INT NOT NULL DEFAULT 0")
    ensure_column("users", "streak_last_date", "DATE NULL")
    ensure_column("users", "streak_freeze_used_at", "DATE NULL")
    ensure_column("user_saved_jobs", "application_status", "ENUM('saved','applied','interview','offer','rejected') NOT NULL DEFAULT 'saved'")
    ensure_column("user_saved_jobs", "applied_at", "TIMESTAMP NULL")
    ensure_column("user_saved_jobs", "personal_note", "VARCHAR(500) NULL")
    ensure_column("subscribers", "min_salary_pref", "INT UNSIGNED NULL")
    ensure_column("job_reactions", "user_id", "INT NULL")
    ensure_column("jobs", "dedup_hash", "VARCHAR(64) NULL")
    ensure_column("jobs", "company_id", "INT NULL")
    ensure_column("jobs", "work_mode", "ENUM('remote', 'hybrid', 'onsite') NULL")
    ensure_column("jobs", "skills_json", "JSON NULL")
    ensure_column("jobs", "normalized_city", "VARCHAR(100) NULL")
    ensure_column("jobs", "normalized_company", "VARCHAR(120) NULL")
    ensure_column("jobs", "english_level", "ENUM('none', 'basic', 'b2', 'c1_fluent') NULL")
    ensure_column("jobs", "visa_sponsorship", "BOOLEAN NULL")
    ensure_column("jobs", "source_key", "VARCHAR(40) NULL")
    ensure_column("jobs", "seniority_level", "ENUM('junior', 'mid', 'senior', 'lead') NULL")
    ensure_column("jobs", "salary_min_eur", "INT NULL")
    ensure_column("jobs", "salary_max_eur", "INT NULL")
    ensure_column("jobs", "expired_at", "TIMESTAMP NULL")
    ensure_column("jobs", "contract_type", "ENUM('full_time', 'freelance', 'internship', 'part_time') NULL")
    ensure_column("jobs", "last_seen_at", "TIMESTAMP NULL")
    ensure_column("jobs", "last_telegram_posted_at", "TIMESTAMP NULL")
    ensure_column("company_reviews", "company_id", "INT NULL")
    ensure_column("company_reviews", "is_hidden", "BOOLEAN NOT NULL DEFAULT FALSE")
    ensure_column("company_reviews", "content_hash", "CHAR(64) NULL")
    ensure_column("subscribers", "streak_reminder_enabled", "BOOLEAN NOT NULL DEFAULT FALSE")
    for utm_col in ("utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"):
        ensure_column("subscribers", utm_col, "VARCHAR(100) NULL")
        ensure_column("sponsored_jobs", utm_col, "VARCHAR(100) NULL")
    ensure_column("subscribers", "consent_text_snapshot", "VARCHAR(500) NULL")
    ensure_column("subscribers", "modality_pref", "VARCHAR(32) NULL")
    ensure_column("subscribers", "level_pref", "VARCHAR(32) NULL")
    ensure_column("premium_leads", "status", "VARCHAR(50) NOT NULL DEFAULT 'active'")

    print("\n📦 [26/27] Verificando tabla 'seo_category_metrics' (métricas pSEO precalculadas)...")
    execute("""
        CREATE TABLE IF NOT EXISTS seo_category_metrics (
            slug VARCHAR(180) PRIMARY KEY,
            route_type ENUM('jobs_sector', 'city_hub', 'salary', 'remote_tech', 'junior_tech', 'freelance_tech', 'company') NOT NULL,
            tech_slug VARCHAR(80) NULL,
            city_slug VARCHAR(80) NULL,
            seniority_slug VARCHAR(40) NULL,
            active_count INT NOT NULL DEFAULT 0,
            new_72h_count INT NOT NULL DEFAULT 0,
            historical_180d_count INT NOT NULL DEFAULT 0,
            salary_sample_count INT NOT NULL DEFAULT 0,
            salary_avg INT NULL,
            salary_median INT NULL,
            salary_p25 INT NULL,
            salary_p75 INT NULL,
            salary_min_observed INT NULL,
            salary_max_observed INT NULL,
            remote_pct TINYINT UNSIGNED NOT NULL DEFAULT 0,
            hybrid_pct TINYINT UNSIGNED NOT NULL DEFAULT 0,
            onsite_pct TINYINT UNSIGNED NOT NULL DEFAULT 0,
            top_companies_json JSON NULL,
            related_skills_json JSON NULL,
            last_job_created_at TIMESTAMP NULL,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_seo_route_active (route_type, active_count DESC),
            INDEX idx_seo_lastmod (last_job_created_at DESC)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    """)
    ensure_column("seo_category_metrics", "geo_scope", "VARCHAR(32) NOT NULL DEFAULT 'spain_all'")

    print("\n📦 [27/34] Verificando tabla 'expired_jobs_tombstones' (HTTP 410 / 301)...")
    execute("""
        CREATE TABLE IF NOT EXISTS expired_jobs_tombstones (
            job_id VARCHAR(255) PRIMARY KEY,
            action ENUM('410', '301') NOT NULL DEFAULT '410',
            redirect_path VARCHAR(500) NULL,
            expired_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_tombstones_expired (expired_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    """)

    print("\n📦 [28/34] Verificando tabla 'agent_registry' (oficina 24/7)...")
    execute("""
        CREATE TABLE IF NOT EXISTS agent_registry (
            agent_key VARCHAR(50) PRIMARY KEY,
            display_name VARCHAR(100) NOT NULL,
            role_title VARCHAR(120) NOT NULL,
            motor_type ENUM('deterministic', 'hybrid_llm', 'calibrated_judge') NOT NULL,
            status ENUM('idle', 'running', 'error', 'paused', 'sleeping') NOT NULL DEFAULT 'idle',
            is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
            schedule_spec VARCHAR(100) NULL,
            current_task VARCHAR(255) NULL,
            lock_token VARCHAR(64) NULL,
            lock_expires_at TIMESTAMP NULL,
            last_run_at TIMESTAMP NULL,
            last_success_at TIMESTAMP NULL,
            last_error_message TEXT NULL,
            consecutive_failures INT NOT NULL DEFAULT 0,
            total_runs INT NOT NULL DEFAULT 0,
            total_xp BIGINT NOT NULL DEFAULT 0,
            level INT NOT NULL DEFAULT 1,
            desk_zone VARCHAR(40) NOT NULL DEFAULT 'ops',
            sprite_key VARCHAR(50) NOT NULL DEFAULT 'bot_default',
            config_json JSON NULL,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    """)

    print("\n📦 [29/34] Verificando tabla 'agent_runs' (historial de ejecuciones)...")
    execute("""
        CREATE TABLE IF NOT EXISTS agent_runs (
            id BIGINT AUTO_INCREMENT PRIMARY KEY,
            agent_key VARCHAR(50) NOT NULL,
            trigger_type ENUM('schedule', 'event', 'manual_telegram', 'manual_admin', 'autofix_dryrun') NOT NULL DEFAULT 'schedule',
            started_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
            finished_at TIMESTAMP(3) NULL,
            duration_ms INT NULL,
            status ENUM('running', 'success', 'partial', 'error', 'timeout', 'skipped_budget') NOT NULL DEFAULT 'running',
            items_processed INT NOT NULL DEFAULT 0,
            items_succeeded INT NOT NULL DEFAULT 0,
            items_failed INT NOT NULL DEFAULT 0,
            llm_provider VARCHAR(50) NULL,
            llm_model VARCHAR(100) NULL,
            tokens_in INT NOT NULL DEFAULT 0,
            tokens_out INT NOT NULL DEFAULT 0,
            estimated_cost_usd DECIMAL(10, 6) NOT NULL DEFAULT 0.000000,
            xp_gained INT NOT NULL DEFAULT 0,
            metrics_json JSON NULL,
            error_trace TEXT NULL,
            INDEX idx_agent_runs_key_started (agent_key, started_at DESC),
            INDEX idx_agent_runs_status_started (status, started_at DESC)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    """)

    print("\n📦 [30/34] Verificando tabla 'agent_events' (eventos y cola silenciosa)...")
    execute("""
        CREATE TABLE IF NOT EXISTS agent_events (
            id BIGINT AUTO_INCREMENT PRIMARY KEY,
            run_id BIGINT NULL,
            agent_key VARCHAR(50) NOT NULL,
            severity ENUM('info', 'warn', 'error', 'critical_p0') NOT NULL DEFAULT 'info',
            event_type VARCHAR(80) NOT NULL,
            title VARCHAR(255) NOT NULL,
            details_json JSON NULL,
            requires_human_review BOOLEAN NOT NULL DEFAULT FALSE,
            review_status ENUM('not_needed', 'pending', 'approved', 'rejected') NOT NULL DEFAULT 'not_needed',
            telegram_delivery ENUM('not_needed', 'queued_window', 'immediate', 'sent_immediate', 'sent_digest') NOT NULL DEFAULT 'not_needed',
            telegram_sent_at TIMESTAMP NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_events_delivery (telegram_delivery, severity, created_at),
            INDEX idx_events_review (requires_human_review, review_status, created_at DESC)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    """)

    # Ampliación aditiva e idempotente de ENUM agent_events.telegram_delivery para alertas críticas 'immediate'
    try:
        tg_enum_rows = execute(
            "SELECT COLUMN_TYPE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'agent_events' AND COLUMN_NAME = 'telegram_delivery'"
        )
        tg_col_type = str(tg_enum_rows[0][0] or "") if tg_enum_rows and tg_enum_rows[0] else ""
        if tg_col_type and "'immediate'" not in tg_col_type:
            execute(
                "ALTER TABLE agent_events MODIFY COLUMN telegram_delivery ENUM('not_needed', 'queued_window', 'immediate', 'sent_immediate', 'sent_digest') NOT NULL DEFAULT 'not_needed'"
            )
            print("  + ENUM agent_events.telegram_delivery ampliado con 'immediate'.")
    except Exception as err:
        print(f"  * Nota sobre ENUM agent_events.telegram_delivery: {err}")

    print("\n📦 [31/34] Verificando tabla 'agent_daily_budgets' (control anti-bucle/cuotas)...")
    execute("""
        CREATE TABLE IF NOT EXISTS agent_daily_budgets (
            budget_date DATE NOT NULL,
            scope_key VARCHAR(80) NOT NULL,
            max_runs INT NOT NULL DEFAULT 50,
            used_runs INT NOT NULL DEFAULT 0,
            max_requests INT NOT NULL DEFAULT 0,
            used_requests INT NOT NULL DEFAULT 0,
            max_tokens INT NOT NULL DEFAULT 0,
            used_tokens INT NOT NULL DEFAULT 0,
            max_cost_usd DECIMAL(8, 4) NOT NULL DEFAULT 0.0000,
            used_cost_usd DECIMAL(8, 4) NOT NULL DEFAULT 0.0000,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY (budget_date, scope_key)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    """)

    print("\n📦 [32/34] Verificando tabla 'agent_content_drafts' (trazabilidad editorial/Juez IA)...")
    execute("""
        CREATE TABLE IF NOT EXISTS agent_content_drafts (
            id BIGINT AUTO_INCREMENT PRIMARY KEY,
            content_kind ENUM('news_post', 'evergreen_guide', 'trends_report', 'refresh_rewrite') NOT NULL,
            slug VARCHAR(255) NOT NULL,
            title VARCHAR(500) NOT NULL,
            excerpt TEXT NOT NULL,
            content_md MEDIUMTEXT NOT NULL,
            source_facts_json JSON NULL,
            judge_score TINYINT UNSIGNED NULL,
            judge_rubric_json JSON NULL,
            rewrite_attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
            status ENUM('pending_judge', 'rewrite_requested', 'auto_published', 'rejected_quality', 'manual_published') NOT NULL DEFAULT 'pending_judge',
            published_at TIMESTAMP NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_drafts_status_created (status, created_at DESC),
            INDEX idx_drafts_slug (slug)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    """)

    print("\n📦 [33/34] Verificando tabla 'blog_post_metrics_daily' (métricas blog + GSC)...")
    execute("""
        CREATE TABLE IF NOT EXISTS blog_post_metrics_daily (
            slug VARCHAR(255) NOT NULL,
            metric_date DATE NOT NULL,
            internal_views INT NOT NULL DEFAULT 0,
            cta_job_clicks INT NOT NULL DEFAULT 0,
            gsc_impressions INT NOT NULL DEFAULT 0,
            gsc_clicks INT NOT NULL DEFAULT 0,
            gsc_avg_position DECIMAL(5, 2) NULL,
            PRIMARY KEY (slug, metric_date),
            INDEX idx_blog_metrics_date (metric_date DESC)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    """)

    print("\n📦 [34/40] Verificando tabla 'blog_tombstones' (redirecciones 301/410 del Podador)...")
    execute("""
        CREATE TABLE IF NOT EXISTS blog_tombstones (
            slug VARCHAR(255) PRIMARY KEY,
            route_prefix ENUM('blog', 'noticias') NOT NULL DEFAULT 'noticias',
            http_action ENUM('301', '410') NOT NULL DEFAULT '410',
            redirect_to VARCHAR(500) NULL,
            pruned_reason VARCHAR(255) NOT NULL,
            pruned_stage TINYINT UNSIGNED NOT NULL DEFAULT 1,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    """)

    print("\n📦 [35/40] Verificando tabla 'analytics_events_raw' (crudo sin PII/cookies, retención 30d)...")
    execute("""
        CREATE TABLE IF NOT EXISTS analytics_events_raw (
            id BIGINT AUTO_INCREMENT PRIMARY KEY,
            event_type ENUM('pageview', 'apply_click', 'cta_click', 'search', 'checkout_start', 'ad_impression') NOT NULL DEFAULT 'pageview',
            route_group VARCHAR(48) NOT NULL DEFAULT 'other',
            path VARCHAR(255) NOT NULL,
            entity_slug VARCHAR(180) NULL,
            referrer_host VARCHAR(120) NOT NULL DEFAULT 'direct',
            utm_source VARCHAR(80) NOT NULL DEFAULT '',
            utm_medium VARCHAR(80) NOT NULL DEFAULT '',
            device_type ENUM('mobile', 'tablet', 'desktop', 'unknown') NOT NULL DEFAULT 'unknown',
            country_code CHAR(2) NOT NULL DEFAULT 'XX',
            visitor_day_hash CHAR(64) NOT NULL,
            search_zero_results BOOLEAN NOT NULL DEFAULT FALSE,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_aer_created (created_at),
            INDEX idx_aer_date_path (created_at, path),
            INDEX idx_aer_type_created (event_type, created_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    """)

    print("\n📦 [36/40] Verificando tabla 'analytics_daily_pages' (histórico por URL)...")
    execute("""
        CREATE TABLE IF NOT EXISTS analytics_daily_pages (
            metric_date DATE NOT NULL,
            path VARCHAR(255) NOT NULL,
            route_group VARCHAR(48) NOT NULL DEFAULT 'other',
            views INT UNSIGNED NOT NULL DEFAULT 0,
            unique_visitors INT UNSIGNED NOT NULL DEFAULT 0,
            apply_clicks INT UNSIGNED NOT NULL DEFAULT 0,
            cta_clicks INT UNSIGNED NOT NULL DEFAULT 0,
            checkout_starts INT UNSIGNED NOT NULL DEFAULT 0,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY (metric_date, path),
            INDEX idx_adp_route_date (route_group, metric_date DESC),
            INDEX idx_adp_views (metric_date DESC, views DESC)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    """)
    ensure_column("analytics_daily_pages", "checkout_starts", "INT UNSIGNED NOT NULL DEFAULT 0")
    ensure_column("analytics_daily_pages", "ad_impressions", "INT UNSIGNED NOT NULL DEFAULT 0")

    # R3-M10-006: Ampliación aditiva e idempotente de ENUM analytics_events_raw.event_type para 'ad_impression'
    try:
        ev_enum_rows = execute(
            "SELECT COLUMN_TYPE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'analytics_events_raw' AND COLUMN_NAME = 'event_type'"
        )
        ev_col_type = str(ev_enum_rows[0][0] or "") if ev_enum_rows and ev_enum_rows[0] else ""
        if ev_col_type and "'ad_impression'" not in ev_col_type:
            execute(
                "ALTER TABLE analytics_events_raw MODIFY COLUMN event_type ENUM('pageview', 'apply_click', 'cta_click', 'search', 'checkout_start', 'ad_impression') NOT NULL DEFAULT 'pageview'"
            )
            print("  + ENUM analytics_events_raw.event_type ampliado con 'ad_impression'.")
    except Exception as err:
        print(f"  * Nota sobre ENUM analytics_events_raw.event_type: {err}")

    print("\n📦 [37/40] Verificando tabla 'analytics_daily_sources' (fuentes, dispositivos y países)...")
    execute("""
        CREATE TABLE IF NOT EXISTS analytics_daily_sources (
            metric_date DATE NOT NULL,
            source VARCHAR(120) NOT NULL,
            medium VARCHAR(80) NOT NULL DEFAULT '',
            device_type ENUM('mobile', 'tablet', 'desktop', 'unknown') NOT NULL DEFAULT 'unknown',
            country_code CHAR(2) NOT NULL DEFAULT 'XX',
            views INT UNSIGNED NOT NULL DEFAULT 0,
            unique_visitors INT UNSIGNED NOT NULL DEFAULT 0,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY (metric_date, source, medium, device_type, country_code),
            INDEX idx_ads_date (metric_date DESC)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    """)

    print("\n📦 [38/40] Verificando tabla 'analytics_daily_searches' (búsquedas y huecos sin resultados)...")
    execute("""
        CREATE TABLE IF NOT EXISTS analytics_daily_searches (
            metric_date DATE NOT NULL,
            query_norm VARCHAR(160) NOT NULL,
            searches_count INT UNSIGNED NOT NULL DEFAULT 0,
            zero_results_count INT UNSIGNED NOT NULL DEFAULT 0,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY (metric_date, query_norm),
            INDEX idx_adq_date (metric_date DESC)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    """)

    print("\n📦 [39/40] Verificando tabla 'payments_ledger' (libro contable unificado sin PII)...")
    execute("""
        CREATE TABLE IF NOT EXISTS payments_ledger (
            id BIGINT AUTO_INCREMENT PRIMARY KEY,
            provider ENUM('stripe', 'paypal', 'adsense', 'affiliate', 'manual') NOT NULL DEFAULT 'stripe',
            provider_event_id VARCHAR(128) NOT NULL UNIQUE,
            product_line ENUM('sponsored_job', 'newsletter_sponsor', 'display_sponsor', 'market_report', 'premium_candidate', 'adsense', 'affiliate', 'other') NOT NULL DEFAULT 'other',
            amount_gross_cents INT NOT NULL DEFAULT 0,
            fee_cents INT NOT NULL DEFAULT 0,
            amount_net_cents INT NOT NULL DEFAULT 0,
            currency CHAR(3) NOT NULL DEFAULT 'EUR',
            status ENUM('succeeded', 'refunded', 'failed', 'disputed') NOT NULL DEFAULT 'succeeded',
            customer_hash CHAR(64) NULL,
            metadata_json JSON NULL,
            occurred_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_pl_occurred (occurred_at DESC),
            INDEX idx_pl_provider_line (provider, product_line, occurred_at DESC)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    """)

    print("\n📦 [40/40] Verificando tabla 'metrics_ingest_state' (cursores idempotentes de rollup/backfill)...")
    execute("""
        CREATE TABLE IF NOT EXISTS metrics_ingest_state (
            state_key VARCHAR(80) PRIMARY KEY,
            state_value VARCHAR(500) NULL,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    """)

    print("\n🔐 [SEC-2026-006] Tablas de seguridad de administración y tokens revocados (antes DDL en caliente en runtime web)...")
    execute("""
        CREATE TABLE IF NOT EXISTS admin_security_state (
            id TINYINT PRIMARY KEY,
            session_version INT NOT NULL DEFAULT 1,
            global_revoke_before BIGINT NOT NULL DEFAULT 0,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    """)
    execute("INSERT IGNORE INTO admin_security_state (id, session_version, global_revoke_before) VALUES (1, 1, 0)")
    execute("""
        CREATE TABLE IF NOT EXISTS revoked_admin_sessions (
            jti VARCHAR(64) PRIMARY KEY,
            expires_at BIGINT NOT NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    """)
    execute("""
        CREATE TABLE IF NOT EXISTS admin_audit_logs (
            id INT AUTO_INCREMENT PRIMARY KEY,
            event_type VARCHAR(64) NOT NULL,
            ip_hash VARCHAR(64) NOT NULL,
            user_agent VARCHAR(255) NULL,
            success BOOLEAN NOT NULL DEFAULT FALSE,
            details VARCHAR(255) NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_admin_audit_created (created_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    """)
    execute("""
        CREATE TABLE IF NOT EXISTS revoked_magic_tokens (
            jti VARCHAR(64) PRIMARY KEY,
            expires_at BIGINT NOT NULL,
            INDEX idx_revoked_magic_exp (expires_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    """)

    print("\n👁️ Creando/actualizando vistas SQL agregadas sin PII para IAs (v_ai_*)...")
    execute("""
        CREATE OR REPLACE VIEW v_ai_overview_30d AS
        SELECT
            COUNT(DISTINCT metric_date) AS active_days,
            COALESCE(SUM(views), 0) AS total_views,
            COALESCE(SUM(unique_visitors), 0) AS sum_daily_uniques,
            COALESCE(SUM(apply_clicks), 0) AS total_apply_clicks,
            COALESCE(SUM(cta_clicks), 0) AS total_cta_clicks,
            COALESCE(SUM(checkout_starts), 0) AS total_checkout_starts
        FROM analytics_daily_pages
        WHERE metric_date >= DATE_SUB(CURDATE(), INTERVAL 30 DAY);
    """)
    execute("""
        CREATE OR REPLACE VIEW v_ai_jobs_market_30d AS
        SELECT
            category,
            work_mode,
            seniority_level,
            COUNT(*) AS active_count,
            ROUND(AVG(salary_min_eur)) AS avg_salary_min_eur,
            ROUND(AVG(salary_max_eur)) AS avg_salary_max_eur
        FROM jobs
        WHERE is_active = TRUE
        GROUP BY category, work_mode, seniority_level;
    """)
    execute("""
        CREATE OR REPLACE VIEW v_ai_editorial_30d AS
        SELECT
            slug,
            SUM(gsc_impressions) AS impressions_30d,
            SUM(gsc_clicks) AS clicks_30d,
            ROUND(AVG(gsc_avg_position), 2) AS avg_position_30d
        FROM blog_post_metrics_daily
        WHERE metric_date >= DATE_SUB(CURDATE(), INTERVAL 30 DAY)
        GROUP BY slug;
    """)
    execute("""
        CREATE OR REPLACE VIEW v_ai_agents_health_7d AS
        SELECT
            agent_key,
            status,
            COUNT(*) AS runs_count,
            ROUND(AVG(duration_ms)) AS avg_duration_ms,
            COALESCE(SUM(tokens_in), 0) AS total_tokens_in,
            COALESCE(SUM(tokens_out), 0) AS total_tokens_out
        FROM agent_runs
        WHERE started_at >= DATE_SUB(NOW(), INTERVAL 7 DAY)
        GROUP BY agent_key, status;
    """)
    execute("""
        CREATE OR REPLACE VIEW v_ai_top_pages_30d AS
        SELECT
            route_group,
            path,
            SUM(views) AS views_30d,
            SUM(unique_visitors) AS uniques_30d,
            SUM(apply_clicks) AS apply_clicks_30d,
            SUM(cta_clicks) AS cta_clicks_30d
        FROM analytics_daily_pages
        WHERE metric_date >= DATE_SUB(CURDATE(), INTERVAL 30 DAY)
        GROUP BY route_group, path
        ORDER BY views_30d DESC
        LIMIT 100;
    """)
    execute("""
        CREATE OR REPLACE VIEW v_ai_search_gaps_30d AS
        SELECT
            query_norm,
            SUM(searches_count) AS searches_30d,
            SUM(zero_results_count) AS zero_results_30d
        FROM analytics_daily_searches
        WHERE metric_date >= DATE_SUB(CURDATE(), INTERVAL 30 DAY)
        GROUP BY query_norm
        ORDER BY zero_results_30d DESC, searches_30d DESC
        LIMIT 100;
    """)
    execute("""
        CREATE OR REPLACE VIEW v_ai_revenue_monthly AS
        SELECT
            DATE_FORMAT(occurred_at, '%Y-%m') AS month_ym,
            provider,
            product_line,
            status,
            currency,
            COUNT(*) AS transactions_count,
            COALESCE(SUM(amount_gross_cents), 0) AS gross_cents,
            COALESCE(SUM(fee_cents), 0) AS fee_cents,
            COALESCE(SUM(amount_net_cents), 0) AS net_cents
        FROM payments_ledger
        WHERE status IN ('succeeded', 'refunded', 'disputed')
        GROUP BY DATE_FORMAT(occurred_at, '%Y-%m'), provider, product_line, status, currency
        ORDER BY month_ym DESC;
    """)

    print("\n🧩 Aplicando columnas aditivas de observabilidad, moderación y SEO en 'jobs' y 'blog_posts'...")
    ensure_column("jobs", "enriched_at", "TIMESTAMP NULL")
    ensure_column("jobs", "enrichment_version", "TINYINT UNSIGNED NOT NULL DEFAULT 0")
    ensure_column("jobs", "last_link_check_at", "TIMESTAMP NULL")
    ensure_column("jobs", "link_fail_count", "TINYINT UNSIGNED NOT NULL DEFAULT 0")
    ensure_column("jobs", "archived_reason", "VARCHAR(80) NULL")
    ensure_column(
        "jobs",
        "moderation_status",
        "ENUM('auto_scraper', 'auto_paid', 'pending_ai', 'auto_approved_ai', 'flagged_ai', 'manual_approved', 'manual_rejected') NOT NULL DEFAULT 'auto_scraper'",
    )
    ensure_column("jobs", "moderation_notes", "TEXT NULL")
    ensure_column("jobs", "updated_at", "TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP")

    ensure_column("blog_posts", "post_type", "ENUM('evergreen', 'news', 'trends') NOT NULL DEFAULT 'evergreen'")
    ensure_column("blog_posts", "is_protected", "BOOLEAN NOT NULL DEFAULT FALSE")
    ensure_column("blog_posts", "views_count", "INT UNSIGNED NOT NULL DEFAULT 0")
    ensure_column("blog_posts", "cta_clicks_count", "INT UNSIGNED NOT NULL DEFAULT 0")
    ensure_column("blog_posts", "gsc_impressions_28d", "INT UNSIGNED NOT NULL DEFAULT 0")
    ensure_column("blog_posts", "gsc_clicks_28d", "INT UNSIGNED NOT NULL DEFAULT 0")
    ensure_column("blog_posts", "gsc_position_28d", "DECIMAL(5,2) NULL")
    ensure_column("blog_posts", "quality_score", "TINYINT UNSIGNED NULL")
    ensure_column("blog_posts", "last_pruner_eval_at", "TIMESTAMP NULL")
    ensure_column("blog_posts", "last_refreshed_at", "DATETIME NULL")
    ensure_column("blog_posts", "refresh_count", "INT NOT NULL DEFAULT 0")
    ensure_column("newsletter_sponsors", "sent_at", "TIMESTAMP NULL")
    ensure_column("agent_events", "telegram_chat_id", "VARCHAR(64) NULL")
    ensure_column("agent_events", "telegram_message_id", "BIGINT NULL")
    ensure_column("agent_events", "scope_key", "VARCHAR(120) NULL")
    ensure_column(
        "agent_events",
        "finding_id",
        "BIGINT GENERATED ALWAYS AS (CASE WHEN JSON_VALID(details_json) AND JSON_UNQUOTE(JSON_EXTRACT(details_json, '$.finding_id')) REGEXP '^[0-9]+$' THEN CAST(JSON_UNQUOTE(JSON_EXTRACT(details_json, '$.finding_id')) AS UNSIGNED) ELSE NULL END) STORED",
    )

    try:
        execute("""
            UPDATE subscribers s
            INNER JOIN users u ON LOWER(TRIM(u.email)) = LOWER(TRIM(s.email))
            SET s.user_id = u.id
            WHERE s.user_id IS NULL
        """)
    except Exception as backfill_err:
        print(f"  * Nota backfill subscribers.user_id: {backfill_err}")

    print("\n🔐 Verificando tablas 'admin_trusted_devices' y 'user_email_verifications' (SEC-022/026)...")
    execute("""
        CREATE TABLE IF NOT EXISTS admin_trusted_devices (
            device_id VARCHAR(64) PRIMARY KEY,
            user_agent_hash VARCHAR(64) NULL,
            issued_at BIGINT NOT NULL,
            expires_at BIGINT NOT NULL,
            revoked BOOLEAN NOT NULL DEFAULT FALSE,
            last_used_at TIMESTAMP NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_admin_trusted_exp (expires_at, revoked)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    """)
    execute("""
        CREATE TABLE IF NOT EXISTS user_email_verifications (
            token_hash VARCHAR(64) PRIMARY KEY,
            user_id INT NOT NULL,
            email VARCHAR(255) NOT NULL,
            expires_at BIGINT NOT NULL,
            used_at TIMESTAMP NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_email_verif_user (user_id),
            INDEX idx_email_verif_expires (expires_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    """)

    print("\n📦 [42/43] Verificando tabla 'display_sponsors' (patrocinadores display 79€/mes)...")
    execute("""
        CREATE TABLE IF NOT EXISTS display_sponsors (
            id INT AUTO_INCREMENT PRIMARY KEY,
            company_name VARCHAR(255) NOT NULL,
            company_email VARCHAR(255) NOT NULL,
            company_nif VARCHAR(64) NULL,
            company_fiscal_address VARCHAR(300) NULL,
            headline VARCHAR(120) NOT NULL,
            description VARCHAR(280) NULL,
            cta_text VARCHAR(60) DEFAULT 'Ver más →',
            target_url VARCHAR(500) NOT NULL,
            slot_type VARCHAR(40) DEFAULT 'all',
            status VARCHAR(40) DEFAULT 'pendiente',
            stripe_session_id VARCHAR(255) NULL,
            stripe_subscription_id VARCHAR(255) NULL,
            stripe_customer_id VARCHAR(255) NULL,
            expires_at TIMESTAMP NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_display_sponsors_status (status, expires_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    """)

    print("\n📦 [43/43] Verificando tabla 'market_trends_snapshots' (histórico de tendencias IT)...")
    execute("""
        CREATE TABLE IF NOT EXISTS market_trends_snapshots (
            snapshot_date DATE NOT NULL,
            slug VARCHAR(120) NOT NULL,
            route_type VARCHAR(40) NOT NULL DEFAULT 'jobs_sector',
            active_count INT NOT NULL DEFAULT 0,
            new_7d_count INT NOT NULL DEFAULT 0,
            salary_median INT NULL,
            remote_pct TINYINT UNSIGNED NOT NULL DEFAULT 0,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (snapshot_date, slug, route_type),
            INDEX idx_mts_slug_date (slug, snapshot_date DESC)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    """)

    print("\n📦 [41/41] Verificando tabla 'security_legal_findings' (Oficina de Cumplimiento)...")
    execute("""
        CREATE TABLE IF NOT EXISTS security_legal_findings (
            id BIGINT AUTO_INCREMENT PRIMARY KEY,
            fingerprint CHAR(64) NOT NULL UNIQUE,
            agent_key VARCHAR(50) NOT NULL,
            domain ENUM('security', 'legal') NOT NULL,
            check_id VARCHAR(80) NOT NULL,
            target VARCHAR(255) NOT NULL,
            severity ENUM('critical', 'high', 'medium', 'low', 'info') NOT NULL,
            complexity ENUM('low', 'medium', 'high') NOT NULL DEFAULT 'low',
            status ENUM('open', 'resolved', 'accepted_risk', 'false_positive') NOT NULL DEFAULT 'open',
            title VARCHAR(255) NOT NULL,
            details_json JSON NULL,
            remediation TEXT NULL,
            occurrences INT NOT NULL DEFAULT 1,
            first_seen_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            last_seen_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            resolved_at TIMESTAMP NULL,
            resolution_note VARCHAR(500) NULL,
            notified_severity VARCHAR(10) NULL,
            INDEX idx_slf_status_sev (status, severity, last_seen_at DESC),
            INDEX idx_slf_agent_check (agent_key, check_id, status)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    """)

    print("\n📦 [44/44] Verificando tabla 'newsletter_editions' (archivo web semanal de newsletter)...")
    execute("""
        CREATE TABLE IF NOT EXISTS newsletter_editions (
            id INT AUTO_INCREMENT PRIMARY KEY,
            slug VARCHAR(190) NOT NULL UNIQUE,
            title VARCHAR(255) NOT NULL,
            summary TEXT NOT NULL,
            editorial_md TEXT NOT NULL,
            highlights_json JSON NULL,
            featured_techs_json JSON NULL,
            top_jobs_count INT NOT NULL DEFAULT 0,
            salary_trends VARCHAR(500) NULL,
            sponsored_note VARCHAR(300) NULL,
            published_at DATE NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_nl_editions_published (published_at DESC)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    """)

    print("\n🤖 Registrando catálogo inicial de los 16 agentes en 'agent_registry' (idempotente)...")
    agent_seeds = [
        ("scout", "Agente Rastreo", "Ingesta determinista de ofertas IT", "deterministic", "0 */4 * * *", "ingesta", "bot_scout"),
        ("enricher", "Agente Enriquecedor", "Extracción de skills, modalidad y salarios", "hybrid_llm", "on_event:scout", "ingesta", "bot_enricher"),
        ("freshness", "Agente Frescura", "Verificación asíncrona de enlaces, caducidad y RGPD", "deterministic", "0 4 * * *", "ingesta", "bot_freshness"),
        ("seo_writer", "Agente Redactor SEO", "Actualidad IT y guías basadas en datos reales", "hybrid_llm", "30 10 * * 1,3,5", "editorial", "bot_writer"),
        ("quality_gate", "Agente Validador / Juez IA", "Rúbrica editorial y moderación de ofertas", "calibrated_judge", "on_event:draft_or_job", "editorial", "bot_judge"),
        ("blog_pruner", "Agente Podador SEO", "Optimización adaptativa con Google Search Console", "hybrid_llm", "0 5 * * 0", "editorial", "bot_pruner"),
        ("watchdog_maintainer", "Agente Vigía y Mantenimiento", "Salud SRE, sitemaps, R2 y autoreparación Modo B/A", "hybrid_llm", "*/15 * * * *", "sre", "bot_watchdog"),
        ("maint_inspector", "Jefe de Mantenimiento", "Agentes silenciosos, fallos crónicos, bandeja olvidada y servicios", "deterministic", "20,50 * * * *", "sre", "bot_maint_inspector"),
        ("error_sentinel", "Centinela de Errores", "Logs PM2/Nginx/journal, OOM, recursos, MySQL y smoke de rutas", "deterministic", "5,35 * * * *", "sre", "bot_error_sentinel"),
        ("messenger", "Agente Mensajero y Difusión", "Telegram Admin (12-20h), Email y OneSignal", "deterministic", "continuous+digest_13h", "comms", "bot_messenger"),
        ("sec_perimeter", "Centinela Perímetro", "Cabeceras HTTP, TLS, puertos y permisos", "deterministic", "10 * * * *", "security", "bot_sec_perimeter"),
        ("sec_codeguard", "Guardián de Código", "Dependencias OSV, Bandit SAST y reglas Next.js", "hybrid_llm", "15 3 * * *", "security", "bot_sec_codeguard"),
        ("sec_threatwatch", "Vigía de Amenazas", "Secretos en repo, fuerza bruta y logs Nginx", "deterministic", "40 * * * *", "security", "bot_sec_threatwatch"),
        ("legal_sources", "Auditor de Fuentes y Licencias", "TDM/robots.txt, ToS de fuentes y licencias OSS", "hybrid_llm", "45 3 * * *", "legal", "bot_legal_sources"),
        ("legal_privacy", "Delegado RGPD", "Retención RGPD, fugas PII, páginas legales y terceros", "hybrid_llm", "15 5 * * *", "legal", "bot_legal_privacy"),
        ("legal_content", "Revisor Contenido y Normativa", "Art. 50 AI Act, ofertas discriminatorias y BOE/EUR-Lex", "hybrid_llm", "45 5 * * *", "legal", "bot_legal_content"),
    ]
    for agent_key, display_name, role_title, motor_type, schedule_spec, desk_zone, sprite_key in agent_seeds:
        execute(
            """
            INSERT IGNORE INTO agent_registry (
                agent_key, display_name, role_title, motor_type, schedule_spec, desk_zone, sprite_key
            ) VALUES (%s, %s, %s, %s, %s, %s, %s)
            """,
            (agent_key, display_name, role_title, motor_type, schedule_spec, desk_zone, sprite_key),
        )

    print("\n📦 [44/44] Verificando tabla 'job_link_reports' (R3-M09-002: reportes de enlaces rotos sin PII)...")
    execute("""
        CREATE TABLE IF NOT EXISTS job_link_reports (
            id INT AUTO_INCREMENT PRIMARY KEY,
            job_id VARCHAR(255) NOT NULL,
            reason VARCHAR(100) NOT NULL DEFAULT 'broken_link',
            reporter_ip_hash CHAR(64) NULL,
            status VARCHAR(30) NOT NULL DEFAULT 'open',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_job_link_reports_job_status (job_id, status),
            INDEX idx_job_link_reports_created (created_at),
            UNIQUE KEY uq_job_link_report_dedup (job_id, reporter_ip_hash)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    """)

    # R3-M01-016: Garantizar índice único aditivo para instalaciones previas sin uq_job_link_report_dedup
    try:
        idx_rows = execute(
            "SHOW INDEX FROM job_link_reports WHERE Key_name = 'uq_job_link_report_dedup'"
        )
        if not idx_rows:
            execute("ALTER TABLE job_link_reports ADD UNIQUE KEY uq_job_link_report_dedup (job_id, reporter_ip_hash)")
    except Exception:
        pass

    # R3-M09-002: Ampliación aditiva e idempotente de ENUM payments_ledger.product_line para 'display_sponsor'
    try:
        enum_rows = execute(
            "SELECT COLUMN_TYPE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'payments_ledger' AND COLUMN_NAME = 'product_line'"
        )
        col_type = str(enum_rows[0][0] or "") if enum_rows and enum_rows[0] else ""
        if col_type and "'display_sponsor'" not in col_type:
            execute(
                "ALTER TABLE payments_ledger MODIFY COLUMN product_line ENUM('sponsored_job', 'newsletter_sponsor', 'display_sponsor', 'market_report', 'premium_candidate', 'adsense', 'affiliate', 'other') NOT NULL DEFAULT 'other'"
            )
            print("  + ENUM payments_ledger.product_line ampliado con 'display_sponsor'.")
    except Exception as err:
        print(f"  * Nota sobre ENUM payments_ledger.product_line: {err}")

    print("\n📦 [45/46] Verificando tabla 'google_indexing_queue' (Fase 2: cola priorizada 200/día reset Pacífico)...")
    execute("""
        CREATE TABLE IF NOT EXISTS google_indexing_queue (
            id BIGINT AUTO_INCREMENT PRIMARY KEY,
            job_id VARCHAR(64) NULL,
            url VARCHAR(768) NOT NULL,
            url_hash CHAR(64) NOT NULL,
            action ENUM('URL_DELETED', 'URL_UPDATED') NOT NULL,
            priority TINYINT NOT NULL DEFAULT 3,
            status ENUM('pending', 'sent', 'failed', 'skipped') NOT NULL DEFAULT 'pending',
            attempts TINYINT NOT NULL DEFAULT 0,
            last_error VARCHAR(500) NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            processed_at TIMESTAMP NULL,
            INDEX idx_giq_status_prio (status, priority, created_at),
            INDEX idx_giq_hash_action (url_hash, action, status)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    """)

    print("\n📦 [46/46] Verificando tabla 'google_indexing_log' (Fase 2: auditoría y cuota diaria America/Los_Angeles)...")
    execute("""
        CREATE TABLE IF NOT EXISTS google_indexing_log (
            id BIGINT AUTO_INCREMENT PRIMARY KEY,
            pacific_date DATE NOT NULL,
            url VARCHAR(768) NOT NULL,
            action ENUM('URL_DELETED', 'URL_UPDATED', 'GET_METADATA') NOT NULL,
            http_status SMALLINT NULL,
            success BOOLEAN NOT NULL DEFAULT FALSE,
            response_excerpt VARCHAR(500) NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_gil_pacific_action (pacific_date, action, success)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    """)

    print("\n⚡ Optimizando índices de rendimiento (idempotente vía INFORMATION_SCHEMA, FUNC-036/037)...")
    indexes = [
        ("jobs", "idx_jobs_category", "CREATE INDEX idx_jobs_category ON jobs (category)"),
        ("jobs", "idx_jobs_is_featured", "CREATE INDEX idx_jobs_is_featured ON jobs (is_featured)"),
        ("jobs", "idx_jobs_is_active", "CREATE INDEX idx_jobs_is_active ON jobs (is_active)"),
        ("jobs", "idx_jobs_created_at", "CREATE INDEX idx_jobs_created_at ON jobs (created_at DESC)"),
        ("jobs", "idx_jobs_active_created", "CREATE INDEX idx_jobs_active_created ON jobs (is_active, created_at DESC)"),
        ("jobs", "idx_jobs_active_cat_created", "CREATE INDEX idx_jobs_active_cat_created ON jobs (is_active, category, created_at DESC)"),
        ("jobs", "idx_jobs_active_feat_created", "CREATE INDEX idx_jobs_active_feat_created ON jobs (is_active, is_featured, created_at DESC)"),
        ("jobs", "idx_jobs_active_work_mode", "CREATE INDEX idx_jobs_active_work_mode ON jobs (is_active, work_mode, created_at DESC)"),
        ("jobs", "idx_jobs_city_active", "CREATE INDEX idx_jobs_city_active ON jobs (normalized_city, is_active, created_at DESC)"),
        ("jobs", "idx_jobs_seniority_active", "CREATE INDEX idx_jobs_seniority_active ON jobs (seniority_level, is_active, created_at DESC)"),
        ("jobs", "idx_jobs_expired_at", "CREATE INDEX idx_jobs_expired_at ON jobs (is_active, expired_at)"),
        ("jobs", "idx_jobs_active_expired_feat", "CREATE INDEX idx_jobs_active_expired_feat ON jobs (is_active, is_featured, expired_at)"),
        ("jobs", "idx_jobs_company_id", "CREATE INDEX idx_jobs_company_id ON jobs (company_id)"),
        ("jobs", "idx_jobs_company_slug", "CREATE INDEX idx_jobs_company_slug ON jobs (company_slug, is_active)"),
        ("jobs", "idx_jobs_dedup_hash", "CREATE INDEX idx_jobs_dedup_hash ON jobs (dedup_hash)"),
        ("jobs", "idx_jobs_url_source", "CREATE INDEX idx_jobs_url_source ON jobs (url_source(255))"),
        ("jobs", "idx_jobs_salary_range", "CREATE INDEX idx_jobs_salary_range ON jobs (salary_min, salary_max)"),
        ("jobs", "idx_jobs_salary_eur", "CREATE INDEX idx_jobs_salary_eur ON jobs (is_active, salary_min_eur, salary_max_eur)"),
        ("jobs", "idx_jobs_geo_scope_active", "CREATE INDEX idx_jobs_geo_scope_active ON jobs (is_active, geo_scope, contract_type)"),
        ("jobs", "idx_jobs_rdl_active", "CREATE INDEX idx_jobs_rdl_active ON jobs (is_active, has_initial_salary, has_collective_agreement)"),
        ("jobs", "idx_jobs_company_mode_created", "CREATE INDEX idx_jobs_company_mode_created ON jobs (company(120), work_mode, created_at DESC)"),
        ("jobs", "idx_jobs_norm_company_mode", "CREATE INDEX idx_jobs_norm_company_mode ON jobs (normalized_company, work_mode, is_active)"),
        ("jobs", "idx_jobs_source_key_active", "CREATE INDEX idx_jobs_source_key_active ON jobs (source_key, is_active, created_at DESC)"),
        ("agent_events", "idx_agent_events_scope_lookup", "CREATE INDEX idx_agent_events_scope_lookup ON agent_events (agent_key, event_type, review_status, scope_key)"),
        ("agent_events", "idx_events_finding_pending", "CREATE INDEX idx_events_finding_pending ON agent_events (finding_id, requires_human_review, review_status)"),
        ("jobs", "idx_jobs_moderation_status", "CREATE INDEX idx_jobs_moderation_status ON jobs (moderation_status, is_active, created_at DESC)"),
        ("jobs", "idx_jobs_enrichment", "CREATE INDEX idx_jobs_enrichment ON jobs (is_active, enriched_at, enrichment_version)"),
        ("jobs", "idx_jobs_link_check", "CREATE INDEX idx_jobs_link_check ON jobs (is_active, last_link_check_at)"),
        ("jobs", "ft_jobs_search", "CREATE FULLTEXT INDEX ft_jobs_search ON jobs (title, company, description_snippet)"),
        ("jobs", "ft_jobs_search_es", "CREATE FULLTEXT INDEX ft_jobs_search_es ON jobs (title, title_es, company, description_snippet, description_snippet_es)"),
        ("subscribers", "idx_subscribers_user_id", "CREATE INDEX idx_subscribers_user_id ON subscribers (user_id)"),
        ("subscribers", "idx_subscribers_referred_by", "CREATE INDEX idx_subscribers_referred_by ON subscribers (referred_by)"),
        ("sponsored_jobs", "idx_sponsored_email_status", "CREATE INDEX idx_sponsored_email_status ON sponsored_jobs (company_email, status, created_at DESC)"),
        ("sponsored_jobs", "idx_sponsored_status_created", "CREATE INDEX idx_sponsored_status_created ON sponsored_jobs (status, created_at)"),
        ("email_tracking", "idx_tracking_opened_at", "CREATE INDEX idx_tracking_opened_at ON email_tracking (opened_at)"),
        ("revoked_admin_sessions", "idx_revoked_admin_exp", "CREATE INDEX idx_revoked_admin_exp ON revoked_admin_sessions (expires_at)"),
        ("security_legal_findings", "idx_slf_domain_status_sev", "CREATE INDEX idx_slf_domain_status_sev ON security_legal_findings (domain, status, severity, last_seen_at DESC)"),
        ("security_legal_findings", "ft_slf_search", "CREATE FULLTEXT INDEX ft_slf_search ON security_legal_findings (title, target, check_id)"),
        ("job_reactions", "uniq_job_react_user", "CREATE UNIQUE INDEX uniq_job_react_user ON job_reactions (job_id, user_id)"),
        ("blog_posts", "idx_blog_post_type_date", "CREATE INDEX idx_blog_post_type_date ON blog_posts (post_type, date DESC)"),
        ("blog_posts", "idx_blog_cluster_id", "CREATE INDEX idx_blog_cluster_id ON blog_posts (cluster_id, date DESC)"),
        ("sponsored_jobs", "idx_sponsored_jobs_job_id", "CREATE INDEX idx_sponsored_jobs_job_id ON sponsored_jobs (job_id)"),
        ("companies", "idx_companies_domain", "CREATE INDEX idx_companies_domain ON companies (domain)"),
        ("company_reviews", "idx_company_reviews_slug_vis_created", "CREATE INDEX idx_company_reviews_slug_vis_created ON company_reviews (company_slug, is_hidden, created_at DESC)"),
        ("company_reviews", "idx_company_reviews_slug_hash", "CREATE INDEX idx_company_reviews_slug_hash ON company_reviews (company_slug, content_hash)"),
        ("review_reports", "idx_review_reports_status_created", "CREATE INDEX idx_review_reports_status_created ON review_reports (status, created_at DESC)"),
        ("subscribers", "idx_subscribers_retention", "CREATE INDEX idx_subscribers_retention ON subscribers (status, is_active, confirmed_at, created_at)"),
        ("job_reactions", "idx_job_reactions_job_ip", "CREATE INDEX idx_job_reactions_job_ip ON job_reactions (job_id, client_ip_hash)"),
    ]
    for table_name, idx_name, idx_sql in indexes:
        try:
            exists = execute(
                "SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = %s AND INDEX_NAME = %s",
                (table_name, idx_name),
            )
            if not exists or int(exists[0][0]) == 0:
                execute(idx_sql)
                print(f"  + Índice '{idx_name}' creado.")
            else:
                print(f"  = Índice '{idx_name}' ya existe.")
        except Exception as e:
            print(f"  ⚠️ No se pudo crear índice '{idx_name}': {e}")

    print("\n✅ Todas las tablas, columnas e índices están sincronizados y preparados para producción.")

def dump_consolidated_ddl() -> str:
    """Genera un snapshot SQL documental de solo lectura desde _run_migration_steps (R3-M09-026).

    Nota: los ALTER TABLE / CREATE INDEX del snapshot no incluyen guardas IF NOT EXISTS en MySQL 8;
    no re-ejecutar el archivo volcado directamente en producción — usar siempre este script Python.
    """
    statements: list[str] = [
        "-- Snapshot SQL documental de SOLO LECTURA generado desde backend/consolidate_production_schema.py (--dump-ddl).",
        "-- NO ejecutar directamente ni editar manualmente: usar `python3 backend/consolidate_production_schema.py` (idempotente).",
        "",
    ]
    import io
    import contextlib

    def capture_execute(sql, params=None):
        norm = " ".join(str(sql).split()).upper()
        if norm.startswith(("SHOW ", "SELECT ")):
            return []
        clean_sql = str(sql).strip().rstrip(";")
        if params:
            # No volcar INSERT seed dinámicos con %s sin formateo o omitir si es seed parametrizado
            if "INSERT " in norm:
                return []
        statements.append(f"{clean_sql};")
        return []

    with contextlib.redirect_stdout(io.StringIO()):
        _run_migration_steps(capture_execute)
    return "\n".join(statements) + "\n"


if __name__ == "__main__":
    if "--dump-ddl" in sys.argv:
        sys.stdout.write(dump_consolidated_ddl())
    else:
        run_migration()
