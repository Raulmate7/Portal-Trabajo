-- Snapshot SQL consolidado generado desde backend/consolidate_production_schema.py (--dump-ddl).
-- NO editar manualmente: la fuente única de verdad es consolidate_production_schema.py.

CREATE TABLE IF NOT EXISTS sectors (
            id INT AUTO_INCREMENT PRIMARY KEY,
            name VARCHAR(255) NOT NULL,
            slug VARCHAR(255) UNIQUE NOT NULL,
            keywords JSON NOT NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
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
ALTER TABLE jobs ADD COLUMN salary_min DECIMAL(12, 2) NULL;
ALTER TABLE jobs ADD COLUMN salary_max DECIMAL(12, 2) NULL;
ALTER TABLE jobs ADD COLUMN salary_currency VARCHAR(10) DEFAULT 'EUR';
ALTER TABLE jobs ADD COLUMN title_es VARCHAR(500) NULL;
ALTER TABLE jobs ADD COLUMN description_snippet_es MEDIUMTEXT NULL;
ALTER TABLE jobs ADD COLUMN company_email VARCHAR(255) NULL;
ALTER TABLE jobs ADD COLUMN is_featured BOOLEAN DEFAULT FALSE;
ALTER TABLE jobs ADD COLUMN plan VARCHAR(50) DEFAULT 'basico';
ALTER TABLE jobs ADD COLUMN featured_expires_at TIMESTAMP NULL;
ALTER TABLE jobs ADD COLUMN stripe_session_id VARCHAR(255) NULL;
ALTER TABLE jobs ADD COLUMN views_count INT DEFAULT 0;
ALTER TABLE jobs ADD COLUMN applications_count INT DEFAULT 0;
ALTER TABLE jobs ADD COLUMN impressions_count INT DEFAULT 0;
ALTER TABLE jobs ADD COLUMN clicks_count INT DEFAULT 0;
ALTER TABLE jobs ADD COLUMN last_tweeted_at TIMESTAMP NULL;
ALTER TABLE jobs ADD COLUMN last_linkedin_posted_at TIMESTAMP NULL;
ALTER TABLE jobs ADD COLUMN last_tooted_at TIMESTAMP NULL;
ALTER TABLE jobs ADD COLUMN last_bluesky_posted_at TIMESTAMP NULL;
ALTER TABLE jobs ADD COLUMN last_pinterest_posted_at TIMESTAMP NULL;
ALTER TABLE jobs ADD COLUMN last_threads_posted_at TIMESTAMP NULL;
ALTER TABLE jobs ADD COLUMN last_youtube_posted_at TIMESTAMP NULL;
ALTER TABLE jobs ADD COLUMN last_instant_alert_sent_at TIMESTAMP NULL;
ALTER TABLE jobs ADD COLUMN google_indexed_at TIMESTAMP NULL;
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
ALTER TABLE subscribers ADD COLUMN is_premium BOOLEAN DEFAULT FALSE;
ALTER TABLE subscribers ADD COLUMN tech_keywords_json JSON NULL;
ALTER TABLE subscribers ADD COLUMN stripe_customer_id VARCHAR(255) NULL;
ALTER TABLE subscribers ADD COLUMN stripe_subscription_id VARCHAR(255) NULL;
ALTER TABLE subscribers ADD COLUMN referrals_count INT DEFAULT 0;
ALTER TABLE subscribers ADD COLUMN referrals_notified_count INT DEFAULT 0;
ALTER TABLE subscribers ADD COLUMN last_sent_at TIMESTAMP NULL;
ALTER TABLE subscribers ADD COLUMN onboarding_stage INT DEFAULT 0;
ALTER TABLE subscribers ADD COLUMN onboarding_last_sent_at TIMESTAMP NULL;
ALTER TABLE subscribers ADD COLUMN last_activity_at TIMESTAMP NULL;
ALTER TABLE subscribers ADD COLUMN reactivation_stage INT DEFAULT 0;
ALTER TABLE subscribers ADD COLUMN reactivation_last_sent_at TIMESTAMP NULL;
ALTER TABLE subscribers ADD COLUMN source VARCHAR(100) NULL;
ALTER TABLE subscribers ADD COLUMN is_active BOOLEAN DEFAULT TRUE;
ALTER TABLE subscribers ADD COLUMN consent_timestamp TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE subscribers ADD COLUMN consent_ip_hash VARCHAR(64) NULL;
ALTER TABLE subscribers ADD COLUMN consent_policy_version VARCHAR(50) DEFAULT "v2026.11";
ALTER TABLE subscribers ADD COLUMN marketing_accepted BOOLEAN DEFAULT FALSE;
ALTER TABLE subscribers ADD COLUMN consent_alerts_at TIMESTAMP NULL;
ALTER TABLE subscribers ADD COLUMN consent_marketing_at TIMESTAMP NULL;
ALTER TABLE subscribers ADD COLUMN confirmed_at TIMESTAMP NULL;
ALTER TABLE subscribers ADD COLUMN unsubscribed_at TIMESTAMP NULL;
ALTER TABLE subscribers ADD COLUMN status VARCHAR(50) DEFAULT "active";
ALTER TABLE subscribers ADD COLUMN user_id INT NULL;
ALTER TABLE subscribers ADD COLUMN newsletter_last_sent_at TIMESTAMP NULL;
ALTER TABLE subscribers ADD COLUMN alert_last_sent_at TIMESTAMP NULL;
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
ALTER TABLE sponsored_jobs ADD COLUMN company_nif VARCHAR(64) NULL;
ALTER TABLE sponsored_jobs ADD COLUMN company_fiscal_address VARCHAR(300) NULL;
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
ALTER TABLE premium_leads ADD COLUMN consent_timestamp TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE premium_leads ADD COLUMN consent_ip_hash VARCHAR(64) NULL;
ALTER TABLE premium_leads ADD COLUMN consent_policy_version VARCHAR(50) DEFAULT "v2026.11";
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
ALTER TABLE recruiter_affiliates ADD COLUMN plan VARCHAR(50) NULL;
ALTER TABLE recruiter_affiliates ADD COLUMN commission_cents INT NOT NULL DEFAULT 0;
ALTER TABLE recruiter_affiliates ADD COLUMN stripe_session_id VARCHAR(255) NULL;
ALTER TABLE recruiter_affiliates ADD COLUMN base_email_key VARCHAR(255) GENERATED ALWAYS AS (CASE WHEN referred_company_name IS NULL THEN LOWER(recruiter_email) ELSE NULL END) STORED;
ALTER TABLE recruiter_affiliates ADD UNIQUE KEY uniq_recruiter_affiliate_owner (base_email_key);
ALTER TABLE recruiter_affiliates ADD UNIQUE KEY uniq_recruiter_affiliate_session (affiliate_code, stripe_session_id);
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
CREATE TABLE IF NOT EXISTS stripe_processed_events (
            event_id VARCHAR(255) PRIMARY KEY,
            event_type VARCHAR(100) NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS report_downloads (
            session_id VARCHAR(255) PRIMARY KEY,
            email VARCHAR(255) NOT NULL,
            plan VARCHAR(50) NOT NULL,
            download_count INT DEFAULT 1,
            max_downloads INT DEFAULT 5,
            last_downloaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS job_reactions (
            id INT AUTO_INCREMENT PRIMARY KEY,
            job_id VARCHAR(255) NOT NULL,
            reaction_type VARCHAR(50) NOT NULL,
            client_ip_hash VARCHAR(64) NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_reaction_job (job_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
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
CREATE TABLE IF NOT EXISTS company_reviews (
            id INT AUTO_INCREMENT PRIMARY KEY,
            company_slug VARCHAR(255) NOT NULL,
            rating INT NOT NULL,
            review_text TEXT NOT NULL,
            role VARCHAR(255) DEFAULT 'Anónimo',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_company_slug (company_slug)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS email_tracking (
            id INT AUTO_INCREMENT PRIMARY KEY,
            email VARCHAR(255) NOT NULL,
            campaign VARCHAR(100) NOT NULL,
            clicked_url VARCHAR(1000) NULL,
            opened_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_tracking_email (email),
            INDEX idx_tracking_campaign (campaign)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS email_suppression_list (
            id INT AUTO_INCREMENT PRIMARY KEY,
            email_hash VARCHAR(64) UNIQUE NOT NULL,
            reason VARCHAR(100) DEFAULT 'unsubscribe',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_suppression_hash (email_hash)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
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
CREATE TABLE IF NOT EXISTS saved_jobs_reminders (
            id INT AUTO_INCREMENT PRIMARY KEY,
            email VARCHAR(255) NOT NULL,
            sent_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_saved_jobs_email (email)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS streak_reminders (
            id INT AUTO_INCREMENT PRIMARY KEY,
            email VARCHAR(255) NOT NULL,
            sent_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            date_sent DATE NULL,
            INDEX idx_streak_reminders_email (email),
            UNIQUE KEY uq_streak_email_date (email, date_sent)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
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
CREATE TABLE IF NOT EXISTS email_tracking_daily (
            campaign VARCHAR(100) NOT NULL,
            summary_date DATE NOT NULL,
            opens_count INT DEFAULT 0,
            clicks_count INT DEFAULT 0,
            PRIMARY KEY (campaign, summary_date)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS subscriber_skills (
            subscriber_email VARCHAR(255) NOT NULL,
            skill VARCHAR(100) NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (subscriber_email, skill),
            INDEX idx_subscriber_skills_skill (skill)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS email_deliveries (
            id INT AUTO_INCREMENT PRIMARY KEY,
            campaign_key VARCHAR(120) NOT NULL,
            subscriber_email VARCHAR(255) NOT NULL,
            status VARCHAR(30) DEFAULT 'sent',
            sent_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE KEY uq_delivery_campaign_email (campaign_key, subscriber_email),
            INDEX idx_delivery_campaign (campaign_key)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS subscriber_job_notifications (
            subscriber_email VARCHAR(255) NOT NULL,
            job_id VARCHAR(255) NOT NULL,
            channel VARCHAR(40) DEFAULT 'email',
            sent_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (subscriber_email, job_id, channel)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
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
CREATE TABLE IF NOT EXISTS user_password_resets (
            token_hash VARCHAR(64) PRIMARY KEY,
            user_id INT NOT NULL,
            expires_at BIGINT NOT NULL,
            used_at TIMESTAMP NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_password_resets_user (user_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS user_saved_jobs (
            user_id INT NOT NULL,
            job_id VARCHAR(255) NOT NULL,
            saved_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (user_id, job_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
ALTER TABLE newsletter_sponsors ADD COLUMN company_nif VARCHAR(64) NULL;
ALTER TABLE newsletter_sponsors ADD COLUMN company_fiscal_address VARCHAR(300) NULL;
ALTER TABLE newsletter_sponsors ADD COLUMN headline VARCHAR(120) NULL;
ALTER TABLE newsletter_sponsors ADD COLUMN ad_copy VARCHAR(280) NULL;
ALTER TABLE newsletter_sponsors ADD COLUMN target_url VARCHAR(500) NULL;
ALTER TABLE newsletter_sponsors ADD COLUMN scheduled_edition_date DATE NULL;
ALTER TABLE blog_posts ADD COLUMN cluster_id VARCHAR(64) NULL;
ALTER TABLE sponsored_jobs ADD COLUMN stripe_invoice_id VARCHAR(128) NULL;
ALTER TABLE recruiter_affiliates ADD COLUMN payout_requested_at TIMESTAMP NULL;
ALTER TABLE companies ADD COLUMN industry VARCHAR(120) NULL;
ALTER TABLE companies ADD COLUMN headquarters VARCHAR(120) NULL;
ALTER TABLE companies ADD COLUMN career_page_url VARCHAR(500) NULL;
ALTER TABLE companies ADD COLUMN salary_transparency_pct TINYINT UNSIGNED NULL;
ALTER TABLE jobs ADD COLUMN company_slug VARCHAR(255) NULL;
ALTER TABLE company_reviews ADD COLUMN salary_rating TINYINT NULL;
ALTER TABLE company_reviews ADD COLUMN culture_rating TINYINT NULL;
ALTER TABLE company_reviews ADD COLUMN remote_rating TINYINT NULL;
ALTER TABLE company_reviews ADD COLUMN recommends BOOLEAN NULL;
ALTER TABLE company_reviews ADD COLUMN pros VARCHAR(500) NULL;
ALTER TABLE company_reviews ADD COLUMN cons VARCHAR(500) NULL;
ALTER TABLE subscribers ADD COLUMN user_id INT NULL;
ALTER TABLE users ADD COLUMN streak_count INT NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN streak_last_date DATE NULL;
ALTER TABLE users ADD COLUMN streak_freeze_used_at DATE NULL;
ALTER TABLE user_saved_jobs ADD COLUMN application_status ENUM('saved','applied','interview','offer','rejected') NOT NULL DEFAULT 'saved';
ALTER TABLE user_saved_jobs ADD COLUMN applied_at TIMESTAMP NULL;
ALTER TABLE user_saved_jobs ADD COLUMN personal_note VARCHAR(500) NULL;
ALTER TABLE subscribers ADD COLUMN min_salary_pref INT UNSIGNED NULL;
ALTER TABLE job_reactions ADD COLUMN user_id INT NULL;
ALTER TABLE jobs ADD COLUMN dedup_hash VARCHAR(64) NULL;
ALTER TABLE jobs ADD COLUMN company_id INT NULL;
ALTER TABLE jobs ADD COLUMN work_mode ENUM('remote', 'hybrid', 'onsite') NULL;
ALTER TABLE jobs ADD COLUMN skills_json JSON NULL;
ALTER TABLE jobs ADD COLUMN normalized_city VARCHAR(100) NULL;
ALTER TABLE jobs ADD COLUMN normalized_company VARCHAR(120) NULL;
ALTER TABLE jobs ADD COLUMN english_level ENUM('none', 'basic', 'b2', 'c1_fluent') NULL;
ALTER TABLE jobs ADD COLUMN visa_sponsorship BOOLEAN NULL;
ALTER TABLE jobs ADD COLUMN source_key VARCHAR(40) NULL;
ALTER TABLE jobs ADD COLUMN seniority_level ENUM('junior', 'mid', 'senior', 'lead') NULL;
ALTER TABLE jobs ADD COLUMN salary_min_eur INT NULL;
ALTER TABLE jobs ADD COLUMN salary_max_eur INT NULL;
ALTER TABLE jobs ADD COLUMN expired_at TIMESTAMP NULL;
ALTER TABLE jobs ADD COLUMN contract_type ENUM('full_time', 'freelance', 'internship', 'part_time') NULL;
ALTER TABLE jobs ADD COLUMN last_seen_at TIMESTAMP NULL;
ALTER TABLE jobs ADD COLUMN last_telegram_posted_at TIMESTAMP NULL;
ALTER TABLE company_reviews ADD COLUMN company_id INT NULL;
ALTER TABLE company_reviews ADD COLUMN is_hidden BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE company_reviews ADD COLUMN content_hash CHAR(64) NULL;
ALTER TABLE subscribers ADD COLUMN streak_reminder_enabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE premium_leads ADD COLUMN status VARCHAR(50) NOT NULL DEFAULT 'active';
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
CREATE TABLE IF NOT EXISTS expired_jobs_tombstones (
            job_id VARCHAR(255) PRIMARY KEY,
            action ENUM('410', '301') NOT NULL DEFAULT '410',
            redirect_path VARCHAR(500) NULL,
            expired_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_tombstones_expired (expired_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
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
            telegram_delivery ENUM('not_needed', 'queued_window', 'sent_immediate', 'sent_digest') NOT NULL DEFAULT 'not_needed',
            telegram_sent_at TIMESTAMP NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_events_delivery (telegram_delivery, severity, created_at),
            INDEX idx_events_review (requires_human_review, review_status, created_at DESC)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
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
CREATE TABLE IF NOT EXISTS blog_tombstones (
            slug VARCHAR(255) PRIMARY KEY,
            route_prefix ENUM('blog', 'noticias') NOT NULL DEFAULT 'noticias',
            http_action ENUM('301', '410') NOT NULL DEFAULT '410',
            redirect_to VARCHAR(500) NULL,
            pruned_reason VARCHAR(255) NOT NULL,
            pruned_stage TINYINT UNSIGNED NOT NULL DEFAULT 1,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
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
ALTER TABLE analytics_daily_pages ADD COLUMN checkout_starts INT UNSIGNED NOT NULL DEFAULT 0;
ALTER TABLE analytics_daily_pages ADD COLUMN ad_impressions INT UNSIGNED NOT NULL DEFAULT 0;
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
CREATE TABLE IF NOT EXISTS analytics_daily_searches (
            metric_date DATE NOT NULL,
            query_norm VARCHAR(160) NOT NULL,
            searches_count INT UNSIGNED NOT NULL DEFAULT 0,
            zero_results_count INT UNSIGNED NOT NULL DEFAULT 0,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY (metric_date, query_norm),
            INDEX idx_adq_date (metric_date DESC)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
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
CREATE TABLE IF NOT EXISTS metrics_ingest_state (
            state_key VARCHAR(80) PRIMARY KEY,
            state_value VARCHAR(500) NULL,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS admin_security_state (
            id TINYINT PRIMARY KEY,
            session_version INT NOT NULL DEFAULT 1,
            global_revoke_before BIGINT NOT NULL DEFAULT 0,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
INSERT IGNORE INTO admin_security_state (id, session_version, global_revoke_before) VALUES (1, 1, 0);
CREATE TABLE IF NOT EXISTS revoked_admin_sessions (
            jti VARCHAR(64) PRIMARY KEY,
            expires_at BIGINT NOT NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS admin_audit_logs (
            id INT AUTO_INCREMENT PRIMARY KEY,
            event_type VARCHAR(64) NOT NULL,
            ip_hash VARCHAR(64) NOT NULL,
            user_agent VARCHAR(255) NULL,
            success BOOLEAN NOT NULL DEFAULT FALSE,
            details VARCHAR(255) NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_admin_audit_created (created_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS revoked_magic_tokens (
            jti VARCHAR(64) PRIMARY KEY,
            expires_at BIGINT NOT NULL,
            INDEX idx_revoked_magic_exp (expires_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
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
CREATE OR REPLACE VIEW v_ai_editorial_30d AS
        SELECT
            slug,
            SUM(gsc_impressions) AS impressions_30d,
            SUM(gsc_clicks) AS clicks_30d,
            ROUND(AVG(gsc_avg_position), 2) AS avg_position_30d
        FROM blog_post_metrics_daily
        WHERE metric_date >= DATE_SUB(CURDATE(), INTERVAL 30 DAY)
        GROUP BY slug;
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
ALTER TABLE jobs ADD COLUMN enriched_at TIMESTAMP NULL;
ALTER TABLE jobs ADD COLUMN enrichment_version TINYINT UNSIGNED NOT NULL DEFAULT 0;
ALTER TABLE jobs ADD COLUMN last_link_check_at TIMESTAMP NULL;
ALTER TABLE jobs ADD COLUMN link_fail_count TINYINT UNSIGNED NOT NULL DEFAULT 0;
ALTER TABLE jobs ADD COLUMN archived_reason VARCHAR(80) NULL;
ALTER TABLE jobs ADD COLUMN moderation_status ENUM('auto_scraper', 'auto_paid', 'pending_ai', 'auto_approved_ai', 'flagged_ai', 'manual_approved', 'manual_rejected') NOT NULL DEFAULT 'auto_scraper';
ALTER TABLE jobs ADD COLUMN moderation_notes TEXT NULL;
ALTER TABLE jobs ADD COLUMN updated_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP;
ALTER TABLE blog_posts ADD COLUMN post_type ENUM('evergreen', 'news', 'trends') NOT NULL DEFAULT 'evergreen';
ALTER TABLE blog_posts ADD COLUMN is_protected BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE blog_posts ADD COLUMN views_count INT UNSIGNED NOT NULL DEFAULT 0;
ALTER TABLE blog_posts ADD COLUMN cta_clicks_count INT UNSIGNED NOT NULL DEFAULT 0;
ALTER TABLE blog_posts ADD COLUMN gsc_impressions_28d INT UNSIGNED NOT NULL DEFAULT 0;
ALTER TABLE blog_posts ADD COLUMN gsc_clicks_28d INT UNSIGNED NOT NULL DEFAULT 0;
ALTER TABLE blog_posts ADD COLUMN gsc_position_28d DECIMAL(5,2) NULL;
ALTER TABLE blog_posts ADD COLUMN quality_score TINYINT UNSIGNED NULL;
ALTER TABLE blog_posts ADD COLUMN last_pruner_eval_at TIMESTAMP NULL;
ALTER TABLE blog_posts ADD COLUMN last_refreshed_at DATETIME NULL;
ALTER TABLE blog_posts ADD COLUMN refresh_count INT NOT NULL DEFAULT 0;
ALTER TABLE sponsored_jobs ADD COLUMN job_id VARCHAR(255) NULL;
ALTER TABLE sponsored_jobs ADD COLUMN company_nif VARCHAR(64) NULL;
ALTER TABLE sponsored_jobs ADD COLUMN company_fiscal_address VARCHAR(255) NULL;
ALTER TABLE newsletter_sponsors ADD COLUMN sent_at TIMESTAMP NULL;
ALTER TABLE agent_events ADD COLUMN telegram_chat_id VARCHAR(64) NULL;
ALTER TABLE agent_events ADD COLUMN telegram_message_id BIGINT NULL;
ALTER TABLE agent_events ADD COLUMN scope_key VARCHAR(120) NULL;
ALTER TABLE agent_events ADD COLUMN finding_id BIGINT GENERATED ALWAYS AS (CASE WHEN JSON_VALID(details_json) AND JSON_UNQUOTE(JSON_EXTRACT(details_json, '$.finding_id')) REGEXP '^[0-9]+$' THEN CAST(JSON_UNQUOTE(JSON_EXTRACT(details_json, '$.finding_id')) AS UNSIGNED) ELSE NULL END) STORED;
UPDATE subscribers s
            INNER JOIN users u ON LOWER(TRIM(u.email)) = LOWER(TRIM(s.email))
            SET s.user_id = u.id
            WHERE s.user_id IS NULL;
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
CREATE TABLE IF NOT EXISTS job_link_reports (
            id INT AUTO_INCREMENT PRIMARY KEY,
            job_id VARCHAR(255) NOT NULL,
            reason VARCHAR(100) NOT NULL DEFAULT 'broken_link',
            reporter_ip_hash CHAR(64) NULL,
            status VARCHAR(30) NOT NULL DEFAULT 'open',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_job_link_reports_job_status (job_id, status),
            INDEX idx_job_link_reports_created (created_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE INDEX idx_jobs_category ON jobs (category);
CREATE INDEX idx_jobs_is_featured ON jobs (is_featured);
CREATE INDEX idx_jobs_is_active ON jobs (is_active);
CREATE INDEX idx_jobs_created_at ON jobs (created_at DESC);
CREATE INDEX idx_jobs_active_created ON jobs (is_active, created_at DESC);
CREATE INDEX idx_jobs_active_cat_created ON jobs (is_active, category, created_at DESC);
CREATE INDEX idx_jobs_active_feat_created ON jobs (is_active, is_featured, created_at DESC);
CREATE INDEX idx_jobs_active_work_mode ON jobs (is_active, work_mode, created_at DESC);
CREATE INDEX idx_jobs_city_active ON jobs (normalized_city, is_active, created_at DESC);
CREATE INDEX idx_jobs_seniority_active ON jobs (seniority_level, is_active, created_at DESC);
CREATE INDEX idx_jobs_expired_at ON jobs (is_active, expired_at);
CREATE INDEX idx_jobs_active_expired_feat ON jobs (is_active, is_featured, expired_at);
CREATE INDEX idx_jobs_company_id ON jobs (company_id);
CREATE INDEX idx_jobs_company_slug ON jobs (company_slug, is_active);
CREATE INDEX idx_jobs_dedup_hash ON jobs (dedup_hash);
CREATE INDEX idx_jobs_url_source ON jobs (url_source(255));
CREATE INDEX idx_jobs_salary_range ON jobs (salary_min, salary_max);
CREATE INDEX idx_jobs_salary_eur ON jobs (is_active, salary_min_eur, salary_max_eur);
CREATE INDEX idx_jobs_company_mode_created ON jobs (company(120), work_mode, created_at DESC);
CREATE INDEX idx_jobs_norm_company_mode ON jobs (normalized_company, work_mode, is_active);
CREATE INDEX idx_jobs_source_key_active ON jobs (source_key, is_active, created_at DESC);
CREATE INDEX idx_agent_events_scope_lookup ON agent_events (agent_key, event_type, review_status, scope_key);
CREATE INDEX idx_events_finding_pending ON agent_events (finding_id, requires_human_review, review_status);
CREATE INDEX idx_jobs_moderation_status ON jobs (moderation_status, is_active, created_at DESC);
CREATE INDEX idx_jobs_enrichment ON jobs (is_active, enriched_at, enrichment_version);
CREATE INDEX idx_jobs_link_check ON jobs (is_active, last_link_check_at);
CREATE FULLTEXT INDEX ft_jobs_search ON jobs (title, company, description_snippet);
CREATE FULLTEXT INDEX ft_jobs_search_es ON jobs (title, title_es, company, description_snippet, description_snippet_es);
CREATE INDEX idx_subscribers_user_id ON subscribers (user_id);
CREATE INDEX idx_subscribers_referred_by ON subscribers (referred_by);
CREATE INDEX idx_sponsored_email_status ON sponsored_jobs (company_email, status, created_at DESC);
CREATE INDEX idx_sponsored_status_created ON sponsored_jobs (status, created_at);
CREATE INDEX idx_tracking_opened_at ON email_tracking (opened_at);
CREATE INDEX idx_revoked_admin_exp ON revoked_admin_sessions (expires_at);
CREATE INDEX idx_slf_domain_status_sev ON security_legal_findings (domain, status, severity, last_seen_at DESC);
CREATE FULLTEXT INDEX ft_slf_search ON security_legal_findings (title, target, check_id);
CREATE UNIQUE INDEX uniq_job_react_user ON job_reactions (job_id, user_id);
CREATE INDEX idx_blog_post_type_date ON blog_posts (post_type, date DESC);
CREATE INDEX idx_blog_cluster_id ON blog_posts (cluster_id, date DESC);
CREATE INDEX idx_sponsored_jobs_job_id ON sponsored_jobs (job_id);
CREATE INDEX idx_companies_domain ON companies (domain);
CREATE INDEX idx_company_reviews_slug_vis_created ON company_reviews (company_slug, is_hidden, created_at DESC);
CREATE INDEX idx_company_reviews_slug_hash ON company_reviews (company_slug, content_hash);
