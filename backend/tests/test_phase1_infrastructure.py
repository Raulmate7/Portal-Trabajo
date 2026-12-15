import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

from consolidate_production_schema import _run_migration_steps
from logic.runtime_paths import get_runtime_dir


REPO_ROOT = Path(__file__).resolve().parents[2]


class TestPhase1Infrastructure(unittest.TestCase):
    def test_consolidate_schema_includes_7_agent_tables_additive_cols_and_seed(self):
        executed_sql = []

        def fake_execute(sql, params=None):
            executed_sql.append((sql, params))
            normalized = " ".join(sql.split()).upper()
            if normalized.startswith("SHOW COLUMNS FROM"):
                return [("exists",)]
            if "FROM INFORMATION_SCHEMA.COLUMNS" in normalized:
                return [(0,)]
            if "FROM INFORMATION_SCHEMA.STATISTICS" in normalized:
                return [(0,)]
            return []

        _run_migration_steps(fake_execute)

        ddl_blob = "\n".join(sql for sql, _ in executed_sql)
        expected_tables = [
            "agent_registry",
            "agent_runs",
            "agent_events",
            "agent_daily_budgets",
            "agent_content_drafts",
            "blog_post_metrics_daily",
            "blog_tombstones",
            "security_legal_findings",
        ]
        for table in expected_tables:
            self.assertIn(f"CREATE TABLE IF NOT EXISTS {table}", ddl_blob)

        expected_job_cols = [
            "enriched_at",
            "enrichment_version",
            "last_link_check_at",
            "link_fail_count",
            "archived_reason",
            "moderation_status",
            "moderation_notes",
        ]
        for col in expected_job_cols:
            self.assertIn(f"ALTER TABLE jobs ADD COLUMN {col}", ddl_blob)

        expected_blog_cols = [
            "post_type",
            "is_protected",
            "views_count",
            "cta_clicks_count",
            "gsc_impressions_28d",
            "gsc_clicks_28d",
            "gsc_position_28d",
            "quality_score",
            "last_pruner_eval_at",
        ]
        for col in expected_blog_cols:
            self.assertIn(f"ALTER TABLE blog_posts ADD COLUMN {col}", ddl_blob)

        self.assertIn("referred_by", ddl_blob)
        self.assertIn("CREATE TABLE IF NOT EXISTS job_reactions", ddl_blob)
        self.assertIn("google_indexed_at", ddl_blob)
        self.assertIn("idx_subscribers_referred_by", ddl_blob)
        self.assertIn("v_ai_jobs_market_30d", ddl_blob)

        seeded_keys = [
            params[0]
            for sql, params in executed_sql
            if "INSERT IGNORE INTO agent_registry" in sql and params
        ]
        self.assertEqual(
            seeded_keys,
            [
                "scout",
                "enricher",
                "freshness",
                "seo_writer",
                "quality_gate",
                "blog_pruner",
                "watchdog_maintainer",
                "maint_inspector",
                "error_sentinel",
                "messenger",
                "sec_perimeter",
                "sec_codeguard",
                "sec_threatwatch",
                "legal_sources",
                "legal_privacy",
                "legal_content",
            ],
        )

    def test_least_privilege_portal_agents_boundaries(self):
        sql_path = REPO_ROOT / "backend" / "sql" / "least_privilege_users.sql"
        sql_text = sql_path.read_text(encoding="utf-8")

        self.assertIn("CREATE USER IF NOT EXISTS 'portal_agents'@'127.0.0.1'", sql_text)
        self.assertIn("CREATE USER IF NOT EXISTS 'portal_agents'@'localhost'", sql_text)
        agent_section = sql_text.split("'portal_agents'@'127.0.0.1'", 1)[1]

        for forbidden_grant in ("DROP ", "TRUNCATE ", "ALTER ", "CREATE ", "GRANT OPTION"):
            for line in agent_section.splitlines():
                stripped = line.strip().upper()
                if stripped.startswith("GRANT "):
                    self.assertNotIn(forbidden_grant, stripped, f"Privilegio prohibido en portal_agents: {line}")

        for protected_table in ("stripe_processed_events", "report_downloads", "recruiter_affiliates"):
            for line in agent_section.splitlines():
                stripped = line.strip()
                if stripped.upper().startswith("GRANT "):
                    self.assertNotIn(protected_table, stripped)

        self.assertIn(
            "GRANT SELECT (id, email_notifications_enabled, is_active) ON portal_empleo.users TO 'portal_agents'@'127.0.0.1';",
            sql_text,
        )
        self.assertIn(
            "GRANT SELECT (id, email_notifications_enabled, is_active) ON portal_empleo.users TO 'portal_agents'@'localhost';",
            sql_text,
        )

    def test_runtime_paths_respects_env_var(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            with patch.dict(os.environ, {"PORTAL_RUNTIME_DIR": tmpdir}):
                resolved = get_runtime_dir("press_releases")
                self.assertEqual(resolved, os.path.join(tmpdir, "press_releases"))
                self.assertTrue(os.path.isdir(resolved))

    def test_backup_mysql_script_syntax_and_retention(self):
        script_path = REPO_ROOT / "scripts" / "backup_mysql.sh"
        script_text = script_path.read_text(encoding="utf-8")

        self.assertEqual(script_text.count("[client]"), 1)
        self.assertIn('BACKUP_RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-30}"', script_text)
        self.assertIn("age -r", script_text)
        self.assertIn("rclone copy", script_text)

        res = subprocess.run(["bash", "-n", str(script_path)], capture_output=True, text=True, check=False)
        self.assertEqual(res.returncode, 0, res.stderr)

    def test_no_unsafe_xml_etree_imports_in_backend(self):
        scan_roots = [
            REPO_ROOT / "backend" / "agents",
            REPO_ROOT / "backend" / "scrapers",
            REPO_ROOT / "backend" / "logic",
            REPO_ROOT / "backend" / "job_aggregator",
        ]
        offenders = []
        for root in scan_roots:
            for py_file in root.rglob("*.py"):
                content = py_file.read_text(encoding="utf-8")
                if "xml.etree" in content:
                    offenders.append(str(py_file.relative_to(REPO_ROOT)))
        self.assertEqual(offenders, [], f"Modulos con xml.etree inseguro: {offenders}")


if __name__ == "__main__":
    unittest.main()
