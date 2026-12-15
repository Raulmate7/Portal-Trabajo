"""Tests de regresión para Lote 2E (M09 y M10 backend/infra/legal)."""

from __future__ import annotations

import json
import unittest
from pathlib import Path
from unittest.mock import patch

from logic import tdm
from logic.revalidate import trigger_revalidate

REPO_ROOT = Path(__file__).resolve().parents[2]


class TestLote2ERegression(unittest.TestCase):
    def test_revalidate_helper_handles_missing_secret(self):
        with patch.dict("os.environ", {"REVALIDATE_SECRET": ""}, clear=False):
            self.assertFalse(trigger_revalidate(paths=["/"]))

    def test_tdm_detects_noai_nosnippet_and_caps_robots_max_bytes(self):
        self.assertTrue(tdm.has_html_tdm_reservation('<meta name="robots" content="noai, noimageai">'))
        self.assertTrue(tdm.has_html_tdm_reservation('<meta name="robots" content="nosnippet">'))

        captured: dict[str, object] = {}

        class _Resp:
            status_code = 200
            text = "User-agent: *\nCrawl-delay: 5\nDisallow: /private/\n"
            headers: dict[str, str] = {}

        def fake_get(url, **kwargs):
            captured.update(kwargs)
            return _Resp()

        tdm._ROBOTS_CACHE.clear()
        with patch("logic.tdm.safe_http_get", side_effect=fake_get):
            allowed = tdm.is_scraping_allowed("https://example.com/jobs")
            delay = tdm.get_crawl_delay("https://example.com/jobs")
        self.assertTrue(allowed)
        self.assertEqual(captured.get("max_bytes"), 512 * 1024)
        self.assertEqual(delay, 5.0)

    def test_schema_and_least_privilege_updates_present(self):
        schema_src = (REPO_ROOT / "backend" / "consolidate_production_schema.py").read_text(encoding="utf-8")
        for needle in (
            "total_checkout_starts",
            "v_ai_jobs_market_30d",
            "v_ai_editorial_30d",
            "v_ai_agents_health_7d",
            "finding_id",
            "GENERATED ALWAYS AS",
            "idx_events_finding_pending",
            "idx_slf_domain_status_sev",
        ):
            self.assertIn(needle, schema_src)

        sql_src = (REPO_ROOT / "backend" / "sql" / "least_privilege_users.sql").read_text(encoding="utf-8")
        self.assertIn("GRANT SELECT, INSERT, UPDATE ON portal_empleo.companies TO 'portal_scraper'", sql_src)
        self.assertIn("GRANT SELECT, INSERT, UPDATE ON portal_empleo.jobs TO 'portal_user'", sql_src)

    def test_third_parties_and_sources_terms_aligned(self):
        tp = json.loads((REPO_ROOT / "docs" / "legal" / "third_parties.json").read_text(encoding="utf-8"))
        self.assertNotIn("logo.clearbit.com", tp)
        for domain in ("api.groq.com", "integrate.api.nvidia.com", "openrouter.ai", "r2.cloudflarestorage.com"):
            self.assertIn(domain, tp)

        terms = json.loads((REPO_ROOT / "docs" / "legal" / "sources_terms.json").read_text(encoding="utf-8"))
        self.assertFalse(terms["himalayas"]["policy"]["allow_jobposting_schema"])
        self.assertFalse(terms["remoteok"]["policy"]["require_rel_nofollow"])

    def test_ci_deploy_infra_and_obsolete_cleanup(self):
        self.assertFalse((REPO_ROOT / "frontend" / ".htaccess").exists())
        self.assertFalse((REPO_ROOT / ".vercelignore").exists())
        self.assertFalse((REPO_ROOT / "frontend" / ".vercelignore").exists())
        self.assertFalse((REPO_ROOT / "frontend" / "server.js").exists())
        self.assertFalse((REPO_ROOT / "docker-compose.yml").exists())
        self.assertTrue((REPO_ROOT / "docker-compose.dev.yml").exists())
        self.assertTrue((REPO_ROOT / "scripts" / "systemd" / "portal-web.service").exists())

        ci_yml = (REPO_ROOT / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8")
        self.assertIn("pytest backend/tests", ci_yml)
        self.assertNotIn("continue-on-error: true", ci_yml)

        deploy_yml = (REPO_ROOT / ".github" / "workflows" / "deploy_server.yml").read_text(encoding="utf-8")
        self.assertIn("st != 'ok'", deploy_yml)
        self.assertIn("/api/admin/metricas", deploy_yml)

        backup_sh = (REPO_ROOT / "scripts" / "backup_mysql.sh").read_text(encoding="utf-8")
        self.assertIn("flock -n 200", backup_sh)
        self.assertIn("notify_backup_error", backup_sh)

        req_txt = (REPO_ROOT / "backend" / "requirements.txt").read_text(encoding="utf-8")
        self.assertNotIn("httpcore2==", req_txt)
        self.assertNotIn("httpx2==", req_txt)


if __name__ == "__main__":
    unittest.main()
