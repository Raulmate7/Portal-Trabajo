import json
import sys
import unittest
from pathlib import Path
from unittest.mock import MagicMock

BACKEND_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = BACKEND_DIR.parent
sys.path.insert(0, str(BACKEND_DIR))

import cleanup_retention
from logic.sources_registry import SOURCES_REGISTRY


class TestR3Lote1A(unittest.TestCase):
    def test_workingnomads_blocked_in_registry_and_terms(self):
        wn = SOURCES_REGISTRY["workingnomads"]
        self.assertIs(wn.get("enabled"), False)
        self.assertIs(wn.get("allow_jobposting_schema"), False)
        self.assertIs(wn.get("allow_third_party_feeds"), False)
        self.assertIs(wn.get("allow_indexing_api"), False)

        terms = json.loads((REPO_ROOT / "docs" / "legal" / "sources_terms.json").read_text(encoding="utf-8"))
        wn_policy = terms["workingnomads"]["policy"]
        self.assertIs(wn_policy.get("enabled"), False)
        self.assertIs(wn_policy["allow_jobposting_schema"], False)
        self.assertIs(wn_policy["allow_third_party_feeds"], False)
        self.assertIs(wn_policy["allow_indexing_api"], False)

    def test_cleanup_retention_covers_new_tables_and_truncation_flag(self):
        blob = "\n".join(sql for _, sql in cleanup_retention.RETENTION_TASKS)
        for tbl in (
            "saved_jobs_reminders",
            "streak_reminders",
            "email_deliveries",
            "premium_leads",
            "report_downloads",
            "security_legal_findings",
        ):
            self.assertIn(tbl, blob, f"Falta retención para {tbl}")

        cur = MagicMock()
        conn = MagicMock()
        cur.rowcount = 10
        deleted, truncated = cleanup_retention._delete_in_chunks(
            cur, conn, "DELETE FROM foo WHERE id > 0", chunk_size=10, max_batches=2
        )
        self.assertEqual(deleted, 20)
        self.assertTrue(truncated)

        cleanup_src = (BACKEND_DIR / "cleanup_retention.py").read_text(encoding="utf-8")
        self.assertNotIn("datetime.utcnow()", cleanup_src)
        self.assertIn("GREATEST(opens_count, VALUES(opens_count))", cleanup_src)

    def test_schema_and_deactivate_contracts(self):
        schema_src = (BACKEND_DIR / "consolidate_production_schema.py").read_text(encoding="utf-8")
        self.assertIn("'display_sponsor'", schema_src)
        self.assertIn("CREATE TABLE IF NOT EXISTS job_link_reports", schema_src)
        self.assertIn("idx_companies_domain", schema_src)
        self.assertIn("content_hash", schema_src)

        grants_src = (BACKEND_DIR / "sql" / "least_privilege_users.sql").read_text(encoding="utf-8")
        self.assertIn("portal_empleo.job_link_reports", grants_src)

        ddl_src = (BACKEND_DIR / "database_optimization.sql").read_text(encoding="utf-8")
        self.assertIn("display_sponsor", ddl_src)
        self.assertIn("job_link_reports", ddl_src)
        self.assertIn("idx_companies_domain", ddl_src)

        deact_src = (BACKEND_DIR / "deactivate_expired_jobs.py").read_text(encoding="utf-8")
        self.assertIn('os.path.join(os.path.dirname(os.path.abspath(__file__)), ".env")', deact_src)
        self.assertIn("stripe_session_id IS NULL OR stripe_session_id = ''", deact_src)
        self.assertIn("os.chmod(tmp_path, 0o644)", deact_src)
        self.assertIn("gone_301_jobs.map", deact_src)


if __name__ == "__main__":
    unittest.main()
