"""Tests de contrato para Preparación de Métricas Privadas (esquema, permisos, rollup y orchestrator)."""

import json
import os
import tempfile
import unittest
from datetime import datetime
from pathlib import Path
from unittest.mock import patch

from consolidate_production_schema import _run_migration_steps
from agents.metrics_rollup import export_ai_snapshot, rollup_daily_analytics
from agents.orchestrator import AgentOrchestrator, MADRID_TZ

REPO_ROOT = Path(__file__).resolve().parents[2]


class FakeCursor:
    def __init__(self, fetchone_vals=None, fetchall_vals=None):
        self.fetchone_vals = list(fetchone_vals or [])
        self.fetchall_vals = list(fetchall_vals or [])
        self.executed = []
        self.rowcount = 1

    def execute(self, sql, params=None):
        self.executed.append((sql, params))

    def fetchone(self):
        return self.fetchone_vals.pop(0) if self.fetchone_vals else (0, 0, 0, 0, 0)

    def fetchall(self):
        return self.fetchall_vals.pop(0) if self.fetchall_vals else []

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return False


class FakeConn:
    def __init__(self, cursor):
        self._cur = cursor
        self.committed = False

    def cursor(self):
        return self._cur

    def commit(self):
        self.committed = True


class TestPhase5PrepMetrics(unittest.TestCase):
    def test_schema_includes_analytics_payments_and_non_pii_ai_views(self):
        executed_sql = []

        def fake_execute(sql, params=None):
            executed_sql.append((sql, params))
            norm = " ".join(sql.split()).upper()
            if norm.startswith("SHOW COLUMNS FROM"):
                return [("exists",)]
            if "FROM INFORMATION_SCHEMA." in norm:
                return [(0,)]
            return []

        _run_migration_steps(fake_execute)
        ddl = "\n".join(sql for sql, _ in executed_sql)

        for tbl in (
            "analytics_events_raw",
            "analytics_daily_pages",
            "analytics_daily_sources",
            "analytics_daily_searches",
            "payments_ledger",
            "metrics_ingest_state",
        ):
            self.assertIn(f"CREATE TABLE IF NOT EXISTS {tbl}", ddl)

        for view_name in (
            "v_ai_overview_30d",
            "v_ai_top_pages_30d",
            "v_ai_search_gaps_30d",
            "v_ai_revenue_monthly",
        ):
            self.assertIn(f"CREATE OR REPLACE VIEW {view_name}", ddl)

    def test_least_privilege_analyst_and_ledger_boundaries(self):
        sql_text = (REPO_ROOT / "backend" / "sql" / "least_privilege_users.sql").read_text(encoding="utf-8")

        self.assertIn("CREATE USER IF NOT EXISTS 'portal_analyst'@'127.0.0.1'", sql_text)
        self.assertIn("GRANT SELECT ON payments_ledger TO 'portal_agents'@'127.0.0.1';", sql_text)
        self.assertNotIn("INSERT, UPDATE ON payments_ledger", sql_text)

        analyst_section = sql_text.split("'portal_analyst'@'127.0.0.1'", 1)[1]
        for line in analyst_section.splitlines():
            upper = line.strip().upper()
            if upper.startswith("GRANT "):
                self.assertTrue(upper.startswith("GRANT SELECT ON "))
                for forbidden in ("USERS", "SUBSCRIBERS", "PAYMENTS_LEDGER", "ADMIN_AUDIT_LOGS"):
                    self.assertNotIn(f" {forbidden} ", upper)

    def test_orchestrator_dispatches_daily_metrics_rollup_at_0330(self):
        orch = AgentOrchestrator()
        spawned_agents = []
        spawned_modules = []

        with patch.object(orch, "_poll_manual_requests"), \
             patch.object(orch, "_spawn", side_effect=lambda k, t, to: spawned_agents.append(k)), \
             patch.object(orch, "_spawn_module", side_effect=lambda k, m, a, to: spawned_modules.append((k, m, a))):
            orch.tick(datetime(2026, 12, 4, 3, 30, tzinfo=MADRID_TZ))
            orch.tick(datetime(2026, 12, 4, 3, 31, tzinfo=MADRID_TZ))

        self.assertEqual(spawned_modules, [("metrics_rollup", "agents.metrics_rollup", ["--once"])])
        self.assertIn("messenger", spawned_agents)

    def test_rollup_and_ai_snapshot_writes_runtime_files_without_pii(self):
        cur = FakeCursor(
            fetchone_vals=[(3, 1200, 840, 45, 22)],
            fetchall_vals=[
                [("jobs", "/trabajo-remoto", 400, 310, 18)],
                [("rust remote", 25, 19)],
                [("2026-12", "stripe", "sponsored_job", "succeeded", "EUR", 2, 19000)],
            ],
        )
        conn = FakeConn(cur)

        with tempfile.TemporaryDirectory() as tmpdir:
            with patch.dict(os.environ, {"PORTAL_RUNTIME_DIR": tmpdir}):
                stats = rollup_daily_analytics(conn)
                snapshot = export_ai_snapshot(conn)

            self.assertTrue(conn.committed)
            self.assertEqual(stats["pages_rows"], 1)
            self.assertFalse(snapshot["pii_included"])
            self.assertEqual(snapshot["overview_30d"]["total_views"], 1200)

            json_file = Path(tmpdir) / "metrics" / "latest_summary.json"
            md_file = Path(tmpdir) / "metrics" / "latest_summary.md"
            self.assertTrue(json_file.is_file())
            self.assertTrue(md_file.is_file())
            loaded = json.loads(json_file.read_text(encoding="utf-8"))
            self.assertEqual(loaded["top_pages_30d"][0]["path"], "/trabajo-remoto")


if __name__ == "__main__":
    unittest.main()
