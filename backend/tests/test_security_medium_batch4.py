import json
import os
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

from scrapy.exceptions import DropItem

import cleanup_retention
from agents import maintainer
from job_aggregator import settings as scrapy_settings
from job_aggregator.pipelines import PostgresPipeline
from logic.ssrf import _is_public_ip

REPO_ROOT = Path(__file__).resolve().parents[2]


class _DummyCursor:
    def __init__(self, rows):
        self.rows = rows
        self.executed = []

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False

    def execute(self, sql, params=None):
        self.executed.append((sql, params))

    def fetchall(self):
        return self.rows


class _DummyConn:
    def __init__(self, rows):
        self.cur = _DummyCursor(rows)

    def cursor(self):
        return self.cur


class TestSecurityMediumBatch4(unittest.TestCase):
    def test_ssrf_blocks_ipv4_mapped_cgnat_nat64_and_hex_variants(self):
        for bad_ip in (
            "::ffff:100.121.196.18",
            "::ffff:172.16.0.5",
            "::ffff:127.0.0.1",
            "::ffff:7f00:1",
            "64:ff9b::127.0.0.1",
            "ff02::1",
        ):
            self.assertFalse(_is_public_ip(bad_ip), f"Debe bloquear IPv6 evasiva: {bad_ip}")

        self.assertTrue(_is_public_ip("93.184.216.34"))
        self.assertTrue(_is_public_ip("2606:4700:4700::1111"))

    def test_mode_b_rollback_dead_code_removed(self):
        self.assertFalse(hasattr(maintainer, "_rollback_failed_mode_b_if_needed"))
        svc = (REPO_ROOT / "scripts" / "systemd" / "portal-agents.service").read_text(encoding="utf-8")
        rw_lines = [ln for ln in svc.splitlines() if ln.startswith("ReadWritePaths=")]
        self.assertTrue(rw_lines)
        self.assertNotIn("/var/www/proyecto_empleo/backend", rw_lines[0])

    def test_legacy_db_proxy_and_retired_workflows_removed(self):
        self.assertFalse((REPO_ROOT / "db_proxy.php").exists())
        for wf in ("deploy_cpanel.yml", "scrape_cron.yml", "generate_news.yml", "weekly_email.yml"):
            self.assertFalse((REPO_ROOT / ".github" / "workflows" / wf).exists())

    def test_retention_cleanup_covers_revoked_tokens_and_mysql_grants(self):
        sql_blob = "\n".join(sql for _, sql in cleanup_retention.RETENTION_TASKS)
        self.assertIn("INTERVAL 30 DAY", sql_blob)
        self.assertNotIn("INTERVAL '180 days'", sql_blob)
        self.assertIn("DELETE FROM revoked_admin_sessions", sql_blob)
        self.assertIn("DELETE FROM revoked_magic_tokens", sql_blob)
        self.assertIn("DELETE FROM user_email_verifications", sql_blob)
        self.assertIn("DELETE FROM admin_trusted_devices", sql_blob)

        grants = (REPO_ROOT / "backend" / "sql" / "least_privilege_users.sql").read_text(encoding="utf-8")
        self.assertIn("GRANT SELECT, INSERT, UPDATE, DELETE ON portal_empleo.subscribers TO 'portal_agents'", grants)
        self.assertIn("GRANT SELECT, DELETE ON portal_empleo.revoked_admin_sessions TO 'portal_agents'", grants)
        self.assertIn("GRANT SELECT, DELETE ON portal_empleo.revoked_magic_tokens TO 'portal_agents'", grants)

    def test_scrapy_limits_and_pipeline_ssrf_filter(self):
        self.assertLessEqual(getattr(scrapy_settings, "DOWNLOAD_MAXSIZE", 99999999), 5 * 1024 * 1024)
        pipeline = PostgresPipeline()
        pipeline.connection = MagicMock()
        pipeline.cur = MagicMock()
        spider = SimpleNamespace(logger=MagicMock())

        with self.assertRaises(DropItem):
            pipeline.process_item({"url_source": "http://127.0.0.1:8080/internal", "title": "Test"}, spider)
        with self.assertRaises(DropItem):
            pipeline.process_item({"url_source": "javascript:alert(1)", "title": "XSS"}, spider)
        pipeline.cur.execute.assert_not_called()


if __name__ == "__main__":
    unittest.main()
