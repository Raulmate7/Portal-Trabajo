"""Tests unitarios para el agente 15: Jefe de Mantenimiento (maint_inspector)."""

from __future__ import annotations

import json
import subprocess
import tempfile
import unittest
from datetime import datetime, timedelta
from pathlib import Path
from unittest.mock import patch

from agents.base import AgentContext
from agents.cli import AGENT_REGISTRY_MAP
from agents.maint_inspector import (
    MADRID_TZ,
    MaintInspectorAgent,
    check_chronic_failures,
    check_flapping,
    check_inbox_aging,
    check_llm_budgets,
    check_notification_queue,
    check_paused_long,
    check_repo_tree,
    check_runtime_dir,
    check_services,
    check_stale_agents,
    check_stuck_runs,
)
from agents.orchestrator import SCHEDULE_RULES


class _FakeCursor:
    def __init__(self, routes: list[tuple[str, object]]):
        self.routes = routes
        self._rows: list[tuple] = []
        self._one = None
        self.executed: list[tuple[str, tuple]] = []

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return False

    def execute(self, sql: str, params=None):
        norm = " ".join(sql.split()).upper()
        self.executed.append((norm, tuple(params or ())))
        self._rows = []
        self._one = None
        for needle, val in self.routes:
            if needle.upper() in norm:
                result = val(norm, params) if callable(val) else val
                if isinstance(result, tuple) and not (result and isinstance(result[0], tuple)):
                    self._one = result
                    self._rows = [result]
                elif isinstance(result, list):
                    self._rows = result
                    self._one = result[0] if result else None
                else:
                    self._one = result
                return

    def fetchall(self):
        return list(self._rows)

    def fetchone(self):
        return self._one


class _FakeConn:
    def __init__(self, routes: list[tuple[str, object]] | None = None):
        self.routes = routes or []
        self.cursors: list[_FakeCursor] = []

    def cursor(self):
        cur = _FakeCursor(self.routes)
        self.cursors.append(cur)
        return cur


class TestMaintInspector(unittest.TestCase):
    def test_cli_and_orchestrator_registration(self):
        self.assertIs(AGENT_REGISTRY_MAP.get("maint_inspector"), MaintInspectorAgent)
        rules = [r for r in SCHEDULE_RULES if r.agent_key == "maint_inspector"]
        self.assertEqual(len(rules), 2)
        self.assertEqual(sorted(r.minute for r in rules), [20, 50])
        self.assertTrue(all(r.hours == tuple(range(24)) for r in rules))

    def test_stale_agents_thresholds_and_exclusions(self):
        now = datetime(2026, 12, 6, 12, 0, tzinfo=MADRID_TZ)

        # Watchdog ok at 30 min; scout stale at 10h; paused & disabled excluded
        conn_ok = _FakeConn(
            [
                (
                    "FROM AGENT_REGISTRY",
                    [
                        ("watchdog_maintainer", "idle", 1, now - timedelta(minutes=30), now - timedelta(minutes=30), 0),
                        ("scout", "idle", 1, now - timedelta(hours=10), now - timedelta(hours=10), 0),
                        ("freshness", "paused", 1, now - timedelta(days=5), now - timedelta(days=5), 3),
                        ("blog_pruner", "idle", 0, now - timedelta(days=30), now - timedelta(days=30), 0),
                        ("maint_inspector", "running", 1, now, now - timedelta(days=2), 0),
                    ],
                )
            ]
        )
        findings, _meta = check_stale_agents(conn_ok, now=now)
        self.assertEqual([f["component"] for f in findings], ["scout"])
        self.assertEqual(findings[0]["severity"], "warn")

        # Watchdog silent 50 min -> critical_p0
        conn_wd = _FakeConn(
            [
                (
                    "FROM AGENT_REGISTRY",
                    [
                        ("watchdog_maintainer", "idle", 1, now - timedelta(minutes=50), now - timedelta(minutes=50), 0),
                    ],
                )
            ]
        )
        wd_findings, _ = check_stale_agents(conn_wd, now=now)
        self.assertEqual(len(wd_findings), 1)
        self.assertEqual(wd_findings[0]["component"], "watchdog_maintainer")
        self.assertEqual(wd_findings[0]["severity"], "critical_p0")

    def test_chronic_failures_consecutive_and_rate(self):
        conn = _FakeConn(
            [
                ("CONSECUTIVE_FAILURES >= 3", [("seo_writer", 3)]),
                ("FROM AGENT_RUNS", [("scout", 6, 4)]),
            ]
        )
        findings, meta = check_chronic_failures(conn)
        self.assertEqual([f["component"] for f in findings], ["scout", "seo_writer"])
        self.assertTrue(all(f["severity"] == "error" for f in findings))
        self.assertTrue(all(f["event_type"] == "agent_failing_repeatedly" for f in findings))
        self.assertEqual(meta["chronic_agents"], ["scout", "seo_writer"])

    def test_stuck_runs_and_paused_long(self):
        now = datetime(2026, 12, 6, 12, 0, tzinfo=MADRID_TZ)
        conn = _FakeConn(
            [
                (
                    "FROM AGENT_RUNS",
                    [
                        (41, "watchdog_maintainer", now - timedelta(minutes=10)),  # limit 360s -> stuck
                        (42, "scout", now - timedelta(minutes=10)),  # limit 1800s -> ok
                    ],
                ),
                (
                    "WHERE STATUS = 'PAUSED'",
                    [
                        ("freshness", now - timedelta(hours=30)),
                        ("enricher", now - timedelta(hours=2)),
                    ],
                ),
            ]
        )
        stuck, _ = check_stuck_runs(conn, now=now)
        self.assertEqual(len(stuck), 1)
        self.assertEqual(stuck[0]["component"], "watchdog_maintainer")
        self.assertEqual(stuck[0]["details"]["run_id"], 41)

        paused, _ = check_paused_long(conn, now=now)
        self.assertEqual(len(paused), 1)
        self.assertEqual(paused[0]["component"], "freshness")
        self.assertEqual(paused[0]["severity"], "warn")

    def test_utc_mysql_naive_timestamps_do_not_false_positive_with_madrid_now(self):
        # 12:21:42 Europe/Madrid == 11:21:42 UTC (diferencia de 3600s en invierno)
        now_madrid = datetime(2026, 12, 6, 12, 21, 42, tzinfo=MADRID_TZ)
        conn = _FakeConn(
            [
                ("UTC_TIMESTAMP(), NOW()", (0,)),
                (
                    "FROM AGENT_RUNS",
                    [
                        (3320, "watchdog_maintainer", datetime(2026, 12, 6, 11, 21, 42)),  # 0s reales en UTC
                        (3321, "scout", datetime(2026, 12, 6, 10, 40, 0)),  # 2502s > 1800s -> zombi real
                    ],
                ),
                (
                    "WHERE STATUS = 'PAUSED'",
                    [
                        ("freshness", datetime(2026, 12, 6, 10, 21, 42)),  # 1h real
                    ],
                ),
                (
                    "FROM AGENT_REGISTRY",
                    [
                        ("watchdog_maintainer", "idle", 1, datetime(2026, 12, 6, 11, 19, 42), datetime(2026, 12, 6, 11, 19, 42), 0),
                    ],
                ),
                (
                    "FROM AGENT_EVENTS",
                    [
                        ("sec_perimeter", "critical_p0", datetime(2026, 12, 6, 8, 0, 0)),  # 3h21m reales (<4h)
                    ],
                ),
            ]
        )

        stuck, _ = check_stuck_runs(conn, now=now_madrid)
        self.assertEqual(len(stuck), 1)
        self.assertEqual(stuck[0]["component"], "scout")
        self.assertEqual(stuck[0]["details"]["elapsed_sec"], 2502)

        stale, _ = check_stale_agents(conn, now=now_madrid)
        self.assertEqual(stale, [])

        paused, _ = check_paused_long(conn, now=now_madrid)
        self.assertEqual(paused, [])

        inbox, inbox_meta = check_inbox_aging(conn, now=now_madrid)
        self.assertEqual(inbox, [])
        self.assertEqual(inbox_meta["p0_over_4h"], 0)

    def test_flapping_requires_three_occurrences(self):
        conn = _FakeConn(
            [
                (
                    "FROM AGENT_EVENTS",
                    [
                        ("scout", "scraper_failing_2x", json.dumps({"source": "RemoteOK"})),
                        ("scout", "scraper_failing_2x", json.dumps({"source": "RemoteOK"})),
                        ("scout", "scraper_failing_2x", json.dumps({"source": "RemoteOK"})),
                        ("freshness", "http_timeout", json.dumps({"component": "worker"})),
                        ("freshness", "http_timeout", json.dumps({"component": "worker"})),
                    ],
                )
            ]
        )
        findings, _ = check_flapping(conn)
        self.assertEqual(len(findings), 1)
        self.assertEqual(findings[0]["event_type"], "issue_flapping")
        self.assertEqual(findings[0]["component"], "scout:scraper_failing_2x:RemoteOK")

    def test_flapping_ignores_stale_and_stabilized_episodes(self):
        now = datetime(2026, 12, 6, 14, 0, tzinfo=MADRID_TZ)
        # DB en UTC (-1h respecto a Europe/Madrid en invierno)
        conn = _FakeConn(
            [
                ("UTC_TIMESTAMP(), NOW()", (0,)),
                (
                    "FROM AGENT_EVENTS",
                    [
                        # 1) Episodio >24h (quality_gate · daily_budget_reached) -> ignorado por antiguo
                        ("quality_gate", "daily_budget_reached", None, "not_needed", datetime(2026, 12, 4, 23, 0, 0), 10),
                        ("quality_gate", "daily_budget_reached", None, "not_needed", datetime(2026, 12, 4, 23, 15, 0), 11),
                        ("quality_gate", "daily_budget_reached", None, "not_needed", datetime(2026, 12, 4, 23, 30, 0), 12),
                        # 2) Episodio reciente pero con >=4 runs 'success' posteriores (redis_unreachable) -> estabilizado
                        ("watchdog_maintainer", "redis_unreachable", None, "not_needed", datetime(2026, 12, 6, 10, 0, 0), 20),
                        ("watchdog_maintainer", "redis_unreachable", None, "not_needed", datetime(2026, 12, 6, 10, 5, 0), 21),
                        ("watchdog_maintainer", "redis_unreachable", None, "not_needed", datetime(2026, 12, 6, 10, 10, 0), 22),
                        # 3) Episodio reciente inestable (<4 runs limpios tras el último fallo) -> sigue activo
                        ("scout", "http_timeout", json.dumps({"source": "GetOnBoard"}), "not_needed", datetime(2026, 12, 6, 11, 0, 0), 30),
                        ("scout", "http_timeout", json.dumps({"source": "GetOnBoard"}), "not_needed", datetime(2026, 12, 6, 11, 30, 0), 31),
                        ("scout", "http_timeout", json.dumps({"source": "GetOnBoard"}), "not_needed", datetime(2026, 12, 6, 12, 0, 0), 32),
                    ],
                ),
                (
                    "FROM AGENT_RUNS",
                    [
                        ("watchdog_maintainer", "success", datetime(2026, 12, 6, 12, 45, 0)),
                        ("watchdog_maintainer", "success", datetime(2026, 12, 6, 12, 30, 0)),
                        ("watchdog_maintainer", "success", datetime(2026, 12, 6, 12, 15, 0)),
                        ("watchdog_maintainer", "success", datetime(2026, 12, 6, 12, 0, 0)),
                        ("scout", "success", datetime(2026, 12, 6, 12, 40, 0)),
                        ("scout", "success", datetime(2026, 12, 6, 12, 20, 0)),
                    ],
                ),
            ]
        )
        findings, _ = check_flapping(conn, now=now)
        self.assertEqual(len(findings), 1)
        self.assertEqual(findings[0]["component"], "scout:http_timeout:GetOnBoard")

    def test_flapping_respects_manual_resolution_of_issue_flapping(self):
        now = datetime(2026, 12, 6, 14, 0, tzinfo=MADRID_TZ)
        conn = _FakeConn(
            [
                ("UTC_TIMESTAMP(), NOW()", (0,)),
                (
                    "FROM AGENT_EVENTS",
                    [
                        ("watchdog_maintainer", "backup_missing_26h", None, "approved", datetime(2026, 12, 5, 10, 0, 0), 10),
                        ("watchdog_maintainer", "backup_missing_26h", None, "approved", datetime(2026, 12, 5, 10, 15, 0), 11),
                        ("watchdog_maintainer", "backup_missing_26h", None, "approved", datetime(2026, 12, 5, 10, 30, 0), 12),
                        (
                            "maint_inspector",
                            "issue_flapping",
                            json.dumps({"component": "watchdog_maintainer:backup_missing_26h:general"}),
                            "approved",
                            datetime(2026, 12, 5, 10, 50, 0),
                            15,
                        ),
                        # Solo 1 evento posterior al cierre -> no debe reabrir
                        ("watchdog_maintainer", "backup_missing_26h", None, "pending", datetime(2026, 12, 6, 12, 0, 0), 20),
                    ],
                ),
            ]
        )
        findings, _ = check_flapping(conn, now=now)
        self.assertEqual(findings, [])

    def test_inbox_aging_and_p0_unreviewed(self):
        now = datetime(2026, 12, 6, 12, 0, tzinfo=MADRID_TZ)
        conn = _FakeConn(
            [
                (
                    "FROM AGENT_EVENTS",
                    [
                        ("scout", "error", now - timedelta(days=8)),
                        ("sec_perimeter", "critical_p0", now - timedelta(hours=5)),
                    ],
                )
            ]
        )
        findings, _ = check_inbox_aging(conn, now=now)
        by_type = {f["event_type"]: f for f in findings}
        self.assertEqual(by_type["inbox_backlog_aging"]["severity"], "error")
        self.assertEqual(by_type["inbox_backlog_aging"]["component"], "inbox")
        self.assertEqual(by_type["inbox_p0_unreviewed"]["severity"], "critical_p0")
        self.assertEqual(by_type["inbox_p0_unreviewed"]["component"], "inbox_p0")

    def test_services_systemd_failed_and_missing_systemctl(self):
        conn = _FakeConn([])

        def fake_which(cmd: str):
            return f"/usr/bin/{cmd}" if cmd == "systemctl" else None

        def fake_run(cmd: list[str]) -> subprocess.CompletedProcess[str]:
            if cmd[:2] == ["systemctl", "is-active"]:
                unit = cmd[2]
                if unit == "nginx":
                    return subprocess.CompletedProcess(cmd, 3, stdout="failed\n", stderr="")
                return subprocess.CompletedProcess(cmd, 0, stdout="active\n", stderr="")
            if cmd[:2] == ["systemctl", "--failed"]:
                return subprocess.CompletedProcess(cmd, 0, stdout="nginx.service loaded failed failed\n", stderr="")
            return subprocess.CompletedProcess(cmd, 0, stdout="", stderr="")

        findings, meta = check_services(conn, run_cmd=fake_run, which_fn=fake_which)
        self.assertEqual(len(findings), 1)
        self.assertEqual(findings[0]["event_type"], "systemd_unit_failed")
        self.assertEqual(findings[0]["component"], "nginx")
        self.assertEqual(meta["pm2"], "unavailable")

        # Without systemctl -> skipped without exception
        findings_none, meta_none = check_services(conn, run_cmd=fake_run, which_fn=lambda _c: None)
        self.assertEqual(findings_none, [])
        self.assertEqual(meta_none["systemd"], "unavailable")
        self.assertEqual(meta_none["pm2"], "unavailable")

    def test_notification_queue_and_llm_budgets(self):
        conn = _FakeConn(
            [
                ("SELECT COUNT(*)", (3,)),
                ("FROM AGENT_DAILY_BUDGETS", [("llm:gemini", 100, 95, 10000, 2000)]),
            ]
        )
        q_findings, _ = check_notification_queue(conn)
        self.assertEqual(len(q_findings), 1)
        self.assertEqual(q_findings[0]["event_type"], "notification_queue_stuck")
        self.assertEqual(q_findings[0]["severity"], "error")

        b_findings, _ = check_llm_budgets(conn)
        self.assertEqual(len(b_findings), 1)
        self.assertEqual(b_findings[0]["event_type"], "llm_budget_near_limit")
        self.assertEqual(b_findings[0]["component"], "llm:gemini")

    def test_runtime_dir_and_repo_tree(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / ".git").mkdir()
            (root / "blob.bin").write_bytes(b"x" * 2048)

            rt_findings, _ = check_runtime_dir(runtime_dir=root, max_gb=0.000001)
            self.assertEqual(len(rt_findings), 1)
            self.assertEqual(rt_findings[0]["event_type"], "runtime_dir_bloat")

            def fake_dirty(cmd: list[str]) -> subprocess.CompletedProcess[str]:
                return subprocess.CompletedProcess(cmd, 0, stdout="?? foo.json\n", stderr="")

            dirty_findings, _ = check_repo_tree(run_cmd=fake_dirty, repo_dir=root)
            self.assertEqual(len(dirty_findings), 1)
            self.assertEqual(dirty_findings[0]["event_type"], "repo_tree_dirty")
            self.assertEqual(dirty_findings[0]["details"]["sample_paths"], ["foo.json"])

            def fake_clean(cmd: list[str]) -> subprocess.CompletedProcess[str]:
                return subprocess.CompletedProcess(cmd, 0, stdout="", stderr="")

            clean_findings, _ = check_repo_tree(run_cmd=fake_clean, repo_dir=root)
            self.assertEqual(clean_findings, [])

    def test_execute_isolates_check_failure_and_avoids_pii(self):
        conn = _FakeConn([])
        ctx = AgentContext(agent_key="maint_inspector", trigger_type="schedule", run_id=77, conn=conn, config={})
        recorded: list[dict] = []

        def fake_record(_conn, agent_key, severity, event_type, title, details=None, **_kwargs):
            recorded.append(
                {
                    "agent_key": agent_key,
                    "severity": severity,
                    "event_type": event_type,
                    "title": title,
                    "details": details,
                }
            )

        agent = MaintInspectorAgent()
        with patch("agents.maint_inspector.check_stale_agents", side_effect=RuntimeError("boom_sql")), \
             patch("agents.maint_inspector.check_chronic_failures", return_value=([], {"chronic_agents": []})), \
             patch("agents.maint_inspector.check_stuck_runs", return_value=([], {"stuck_count": 0})), \
             patch("agents.maint_inspector.check_paused_long", return_value=([], {"paused_long_count": 0})), \
             patch("agents.maint_inspector.check_inbox_aging", return_value=([], {"pending_total": 0, "age_buckets": {}})), \
             patch("agents.maint_inspector.check_flapping", return_value=([], {"flapping_count": 0, "top_recurring": []})), \
             patch("agents.maint_inspector.check_notification_queue", return_value=([], {"stuck_count": 0})), \
             patch("agents.maint_inspector.check_services", return_value=([], {"systemd": "unavailable", "pm2": "unavailable", "pm2_restarts": {}})), \
             patch("agents.maint_inspector.check_llm_budgets", return_value=([], {"near_limit_count": 0})), \
             patch("agents.maint_inspector.check_runtime_dir", return_value=([], {"status": "skipped_missing"})), \
             patch("agents.maint_inspector.check_repo_tree", return_value=([], {"status": "skipped_no_git"})), \
             patch("agents.maint_inspector.record_agent_event", side_effect=fake_record), \
             patch("agents.maint_inspector.resolve_pending_agent_events", return_value=0) as mock_resolve:
            res = agent.execute(ctx)

        self.assertEqual(res.status, "partial")
        self.assertEqual(res.items_processed, 11)
        self.assertEqual(res.items_succeeded, 10)
        self.assertEqual(res.items_failed, 1)
        self.assertEqual(len(recorded), 1)
        self.assertEqual(recorded[0]["event_type"], "maint_check_error")
        self.assertEqual(recorded[0]["details"]["component"], "check:stale_agents")
        # No debe resolver agent_stale porque stale_agents falló
        resolved_types = {call.kwargs["event_types"][0] for call in mock_resolve.call_args_list}
        self.assertNotIn("agent_stale", resolved_types)
        self.assertIn("inbox_backlog_aging", resolved_types)
        serialized = json.dumps(res.metrics) + json.dumps(recorded)
        self.assertNotIn("@", serialized)


if __name__ == "__main__":
    unittest.main()
