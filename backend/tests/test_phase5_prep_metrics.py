"""Tests de contrato para Preparación de Métricas Privadas (esquema, permisos, rollup y orchestrator)."""

import gzip
import json
import os
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import patch

from consolidate_production_schema import _run_migration_steps
from agents.base import AgentContext
from agents.messenger import MessengerAgent
from agents.metrics_rollup import backfill_nginx_logs, export_ai_snapshot, rollup_daily_analytics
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
        self.assertIn("GRANT SELECT ON portal_empleo.payments_ledger TO 'portal_agents'@'127.0.0.1';", sql_text)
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
        orch._get_loadavg_1m = lambda: 0.5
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

    def test_backfill_nginx_logs_parses_14d_filters_bots_and_is_idempotent(self):
        cur_first = FakeCursor(fetchone_vals=[None])
        conn_first = FakeConn(cur_first)
        ts_recent = datetime.now(timezone.utc).strftime("%d/%b/%Y:%H:%M:%S +0000")

        log_lines = "\n".join(
            [
                f'198.51.100.10 - - [{ts_recent}] "GET /trabajo-remoto?utm_source=telegram HTTP/1.1" 200 4500 "-" "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148 Safari/604.1"',
                f'198.51.100.11 - - [{ts_recent}] "GET /?q=python%20senior HTTP/1.1" 200 8100 "https://www.google.es/" "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0.0.0"',
                f'198.51.100.12 - - [{ts_recent}] "GET /job/foo/opengraph-image HTTP/1.1" 200 1200 "-" "Mozilla/5.0 (compatible; AhrefsBot/7.0)"',
                f'198.51.100.13 - - [{ts_recent}] "GET /admin/oficina HTTP/1.1" 200 1200 "-" "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0.0.0"',
                f'198.51.100.15 - - [{ts_recent}] "GET /job/bar?_rsc=1a2b3 HTTP/1.1" 200 950 "-" "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0.0.0"',
            ]
        ) + "\n"

        with tempfile.TemporaryDirectory() as tmpdir:
            (Path(tmpdir) / "access.log").write_text(log_lines, encoding="utf-8")
            with gzip.open(Path(tmpdir) / "access.log.1.gz", "wt", encoding="utf-8") as gz:
                gz.write(
                    f'198.51.100.14 - - [{ts_recent}] "GET /salarios HTTP/1.1" 200 3200 "https://t.me/canal" "Mozilla/5.0 (Linux; Android 14; Mobile)"\n'
                )

            res = backfill_nginx_logs(conn_first, days=14, log_dir=tmpdir)

        self.assertFalse(res["skipped"])
        self.assertEqual(res["parsed_requests"], 3)
        self.assertEqual(res["daily_page_rows"], 3)
        self.assertEqual(res["daily_search_rows"], 1)
        self.assertTrue(conn_first.committed)
        sql_blob = "\n".join(sql for sql, _ in cur_first.executed)
        self.assertNotIn("198.51.100", sql_blob)

        # Segunda ejecución sin force debe omitirse (idempotente)
        cur_second = FakeCursor(fetchone_vals=[("2026-12-04T00:00:00+01:00",)])
        conn_second = FakeConn(cur_second)
        res2 = backfill_nginx_logs(conn_second, days=14, log_dir="/nonexistent")
        self.assertTrue(res2["skipped"])
        self.assertEqual(res2["reason"], "already_done")

    def test_messenger_weekly_metrics_digest_sends_once_on_monday_without_pii(self):
        cur = FakeCursor(
            fetchone_vals=[
                None,          # last_weekly_metrics_digest_week aún no enviado
                (1400, 420, 35),  # views_7d, uniques_7d, applies_7d
                (1000,),       # prev_views
                (9900,),       # net_cents_7d = 99.00 EUR
            ],
            fetchall_vals=[
                [("/trabajo-remoto", 500), ("/salarios", 300)],
                [("rust remote", 8)],
            ],
        )
        conn = FakeConn(cur)
        ctx = AgentContext(agent_key="messenger", trigger_type="schedule", run_id=99, conn=conn)
        agent = MessengerAgent()
        sent_texts = []

        with patch.dict(os.environ, {"TELEGRAM_ADMIN_GROUP_ID": "", "TELEGRAM_INSTANT_DELIVERY": ""}), \
             patch("agents.messenger.send_telegram_admin", side_effect=lambda _t, _c, msg: sent_texts.append(msg) or True), \
             patch("agents.messenger.record_agent_event"):
            ok = agent._maybe_send_weekly_metrics_digest(
                ctx, "tok", "123", datetime(2026, 12, 7, 13, 0, tzinfo=MADRID_TZ)
            )

        self.assertTrue(ok)
        self.assertEqual(len(sent_texts), 1)
        self.assertIn("Parte Semanal de Métricas", sent_texts[0])
        self.assertIn("+40%", sent_texts[0])
        self.assertIn("99.00 €", sent_texts[0])
        self.assertIn("rust remote", sent_texts[0])

        # Si ya existe la semana ISO en metrics_ingest_state, no reenvía
        cur_dup = FakeCursor(fetchone_vals=[("2026-W50",)])
        ctx_dup = AgentContext(agent_key="messenger", trigger_type="schedule", run_id=100, conn=FakeConn(cur_dup))
        self.assertFalse(
            agent._maybe_send_weekly_metrics_digest(
                ctx_dup, "tok", "123", datetime(2026, 12, 7, 14, 0, tzinfo=MADRID_TZ)
            )
        )


if __name__ == "__main__":
    unittest.main()
