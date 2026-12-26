"""Tests unitarios para el agente 16 (error_sentinel) y el diagnóstico server_doctor."""

from __future__ import annotations

import json
import os
import subprocess
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from agents.base import AgentContext
from agents.cli import AGENT_REGISTRY_MAP
from agents.error_sentinel import (
    ErrorSentinelAgent,
    check_app_logs,
    check_journal_errors,
    check_mysql_health,
    check_nginx_5xx_rate,
    check_nginx_error_log,
    check_oom_kills,
    check_route_smoke,
    check_system_resources,
    fingerprint_line,
    read_log_incremental,
    redact_log_text,
)
from agents.orchestrator import SCHEDULE_RULES, VALID_CLI_AGENTS
from agents import server_doctor


class _FakeMySQLCursor:
    def __init__(self, threads_connected: int = 10, max_connections: int = 150, aborted: int = 5):
        self.threads_connected = threads_connected
        self.max_connections = max_connections
        self.aborted = aborted
        self._rows: list[tuple] = []
        self._one: tuple | None = None

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, tb):
        return False

    def execute(self, sql: str, params=None):
        s = sql.upper()
        if "SHOW GLOBAL STATUS" in s:
            self._rows = [
                ("Threads_connected", str(self.threads_connected)),
                ("Threads_running", "2"),
                ("Max_used_connections", str(self.threads_connected + 3)),
                ("Aborted_connects", str(self.aborted)),
            ]
            self._one = None
        elif "SHOW GLOBAL VARIABLES" in s:
            self._one = ("max_connections", str(self.max_connections))
            self._rows = [self._one]
        elif "FROM AGENT_EVENTS" in s:
            self._rows = []
            self._one = None
        else:
            self._rows = []
            self._one = None

    def fetchall(self):
        return list(self._rows)

    def fetchone(self):
        return self._one


class _FakeConn:
    def __init__(self, cursor_obj: _FakeMySQLCursor | None = None):
        self._cursor = cursor_obj or _FakeMySQLCursor()

    def cursor(self):
        return self._cursor

    def close(self):
        pass


class TestErrorSentinel(unittest.TestCase):
    def test_registration_in_cli_and_orchestrator(self):
        self.assertIs(AGENT_REGISTRY_MAP.get("error_sentinel"), ErrorSentinelAgent)
        self.assertIn("error_sentinel", VALID_CLI_AGENTS)
        rules = [r for r in SCHEDULE_RULES if r.agent_key == "error_sentinel"]
        self.assertEqual(len(rules), 2)
        self.assertEqual(sorted(r.minute for r in rules), [5, 35])

    def test_redaction_and_fingerprinting(self):
        line1 = (
            "2026-12-15T10:00:01Z ERROR user user@example.com from 203.0.113.45 "
            "or 2001:db8::1 failed req=12345 uuid=550e8400-e29b-41d4-a716-446655440000 "
            "Authorization: Bearer abc123secret Cookie: session=xyz999; other=1"
        )
        line2 = (
            "2026-12-15T10:05:99Z ERROR user admin@other.es from 198.51.100.7 "
            "or 2001:db8::9 failed req=98765 uuid=11111111-2222-3333-4444-555555555555 "
            "Authorization: Bearer def456secret Cookie: session=qqq111"
        )
        red = redact_log_text(line1)
        self.assertNotIn("user@example.com", red)
        self.assertNotIn("203.0.113.45", red)
        self.assertNotIn("2001:db8::1", red)
        self.assertNotIn("abc123secret", red)
        self.assertNotIn("xyz999", red)
        self.assertIn("[EMAIL_REDACTED]", red)
        self.assertIn("[IP_REDACTED]", red)

        self.assertEqual(fingerprint_line(line1), fingerprint_line(line2))

    def test_incremental_read_and_rotation(self):
        with tempfile.TemporaryDirectory() as tmp:
            log_path = Path(tmp) / "app.log"
            log_path.write_text("line1\nline2\n", encoding="utf-8")
            state: dict = {"logs": {}}

            lines1, status1, _ = read_log_incremental(log_path, state)
            self.assertEqual(status1, "ok")
            self.assertEqual(lines1, ["line1", "line2"])

            # Añadir más líneas
            with log_path.open("a", encoding="utf-8") as fh:
                fh.write("line3\n")
            lines2, status2, _ = read_log_incremental(log_path, state)
            self.assertEqual(status2, "ok")
            self.assertEqual(lines2, ["line3"])

            # Simular rotación por truncado (archivo más pequeño que offset previo)
            log_path.write_text("rotated1\n", encoding="utf-8")
            lines3, status3, _ = read_log_incremental(log_path, state)
            self.assertEqual(status3, "ok")
            self.assertEqual(lines3, ["rotated1"])

    def test_app_logs_spike_and_pii_redaction(self):
        with tempfile.TemporaryDirectory() as tmp:
            log_path = Path(tmp) / "portal-trabajo-error.log"
            entries = [
                f"2026-12-15 12:0{i}:00 ERROR DB timeout for alice{i}@corp.es ip=198.51.100.{i+1} ?token=sec{i}"
                for i in range(6)
            ]
            entries.append("2026-12-15 12:09:00 Traceback (most recent call last): boom for bob@test.io")
            entries.extend(
                [
                    "Failed to update prerender cache [Error: EACCES: permission denied, mkdir '/tmp/x']",
                    "Error in calculateSalaryStats: Error: syntax near 'EUR'",
                    "⚠️ IndexNow respuesta HTTP 403: {\"errorCode\":\"UserForbiddedToAccessSite\"}",
                    "   ❌ Con errores:      0",
                ]
            )
            log_path.write_text("\n".join(entries) + "\n", encoding="utf-8")

            state = {"logs": {}}
            findings, meta = check_app_logs([log_path], state=state, min_spike_count=5)
            self.assertEqual(len(findings), 2)
            blob = json.dumps(findings, ensure_ascii=False)
            self.assertNotIn("alice0@corp.es", blob)
            self.assertNotIn("bob@test.io", blob)
            self.assertNotIn("198.51.100.1", blob)
            self.assertNotIn("sec0", blob)
            self.assertNotIn("IndexNow", json.dumps(meta))
            self.assertNotIn("Con errores", json.dumps(meta))
            self.assertEqual(meta["total_error_lines"], 9)

    def test_app_logs_since_seconds_filters_old_lines(self):
        from datetime import datetime
        from zoneinfo import ZoneInfo

        tz = ZoneInfo("Europe/Madrid")
        now = datetime(2026, 12, 26, 2, 0, 0, tzinfo=tz)
        with tempfile.TemporaryDirectory() as tmp:
            log_path = Path(tmp) / "portal-web.log"
            log_path.write_text(
                "2026-12-25 10:00:00 Traceback (most recent call last): old boom\n"
                "2026-12-26 01:30:00 Traceback (most recent call last): fresh boom\n",
                encoding="utf-8",
            )
            findings, meta = check_app_logs(
                [log_path], state={"logs": {}}, tail_only=True, since_seconds=3600, now=now
            )
            self.assertEqual(meta["total_error_lines"], 1)
            self.assertEqual(len(findings), 1)
            self.assertIn("fresh boom", json.dumps(findings))

    def test_nginx_error_and_5xx_rate(self):
        with tempfile.TemporaryDirectory() as tmp:
            err_log = Path(tmp) / "error.log"
            err_log.write_text(
                "\n".join(
                    [
                        "2026/12/15 10:00:01 [error] 1#1: *1 upstream timed out (110: Connection timed out), client: 198.51.100.10",
                        "2026/12/15 10:00:02 [error] 1#1: *2 connect() failed (111: Connection refused), client: 198.51.100.11",
                        "2026/12/15 10:00:03 [error] 1#1: *3 no live upstreams while connecting to upstream, client: 198.51.100.12",
                    ]
                )
                + "\n",
                encoding="utf-8",
            )
            f_err, _ = check_nginx_error_log(err_log, state={"logs": {}})
            self.assertEqual(len(f_err), 1)
            self.assertEqual(f_err[0]["event_type"], "nginx_upstream_errors")
            self.assertNotIn("198.51.100.10", json.dumps(f_err))

            acc_log = Path(tmp) / "access.log"
            ok_lines = [f'198.51.100.2 - - [15/Dec/2026:10:00:00 +0100] "GET / HTTP/1.1" 200 100 "-" "UA"' for _ in range(90)]
            bad_lines = [f'198.51.100.3 - - [15/Dec/2026:10:00:01 +0100] "GET /job/x HTTP/1.1" 502 50 "-" "UA"' for _ in range(12)]
            acc_log.write_text("\n".join(ok_lines + bad_lines) + "\n", encoding="utf-8")

            f_5xx, meta_5xx = check_nginx_5xx_rate(acc_log, state={"logs": {}})
            self.assertEqual(len(f_5xx), 1)
            self.assertEqual(f_5xx[0]["event_type"], "http_5xx_rate_high")
            self.assertEqual(meta_5xx["count_5xx"], 12)

    def test_journal_and_oom_checks(self):
        j_out = "\n".join(
            [
                json.dumps({"_SYSTEMD_UNIT": "portal-web.service", "MESSAGE": "Error 500 for user@foo.com"}),
                json.dumps({"_SYSTEMD_UNIT": "portal-web.service", "MESSAGE": "Unhandled rejection"}),
            ]
        )
        f_j, m_j = check_journal_errors(
            runner=lambda cmd: subprocess.CompletedProcess(cmd, 0, stdout=j_out, stderr=""),
            which_fn=lambda _: "/usr/bin/journalctl",
        )
        self.assertEqual(len(f_j), 1)
        self.assertEqual(f_j[0]["event_type"], "journal_errors")
        self.assertEqual(m_j["units_with_errors"], ["portal-web"])
        self.assertNotIn("user@foo.com", json.dumps(f_j))

        f_oom, _ = check_oom_kills(
            runner=lambda cmd: subprocess.CompletedProcess(
                cmd, 0, stdout="Out of memory: Killed process 4321 (node) total-vm:1024MB\n", stderr=""
            ),
            which_fn=lambda _: "/usr/bin/journalctl",
        )
        self.assertEqual(len(f_oom), 1)
        self.assertEqual(f_oom[0]["severity"], "critical_p0")
        self.assertEqual(f_oom[0]["event_type"], "oom_kill_detected")

    def test_system_resources_thresholds(self):
        with tempfile.TemporaryDirectory() as tmp:
            mem = Path(tmp) / "meminfo"
            load = Path(tmp) / "loadavg"
            mem.write_text(
                "MemTotal:       16000000 kB\n"
                "MemAvailable:     600000 kB\n"
                "SwapTotal:       8000000 kB\n"
                "SwapFree:        3000000 kB\n",
                encoding="utf-8",
            )
            load.write_text("5.10 7.20 4.80 3/400 12345\n", encoding="utf-8")

            fake_vfs = SimpleNamespace(f_files=1000, f_ffree=50)  # 95% inodos usados
            findings, meta = check_system_resources(
                meminfo_path=mem,
                loadavg_path=load,
                cpu_count=4,
                statvfs_fn=lambda _: fake_vfs,
            )
            ev_types = {f["event_type"] for f in findings}
            self.assertEqual(ev_types, {"memory_pressure", "swap_pressure", "load_high", "inode_pressure"})
            self.assertEqual(meta["inodes_used_pct"], 95.0)

    def test_mysql_health_and_route_smoke(self):
        conn = _FakeConn(_FakeMySQLCursor(threads_connected=130, max_connections=150, aborted=50))
        findings, meta = check_mysql_health(conn, prev_aborted=20)
        ev_types = {f["event_type"] for f in findings}
        self.assertEqual(ev_types, {"mysql_connections_high", "mysql_aborted_spike"})
        self.assertEqual(meta["aborted_delta"], 30)

        def fake_get_all_fail(url, **kwargs):
            return SimpleNamespace(status_code=503)

        f_all, _ = check_route_smoke(base_url="http://127.0.0.1:3000", get_fn=fake_get_all_fail)
        self.assertEqual(len(f_all), 1)
        self.assertEqual(f_all[0]["severity"], "critical_p0")
        self.assertEqual(f_all[0]["component"], "routes:all_down")

        def fake_get_partial(url, **kwargs):
            code = 500 if url.endswith("/blog") else 200
            return SimpleNamespace(status_code=code)

        f_one, _ = check_route_smoke(base_url="http://127.0.0.1:3000", get_fn=fake_get_partial)
        self.assertEqual(len(f_one), 1)
        self.assertEqual(f_one[0]["severity"], "error")
        self.assertEqual(f_one[0]["component"], "route:/blog")

    def test_agent_execute_records_telegram_and_oficina_and_preserves_oom(self):
        with tempfile.TemporaryDirectory() as tmp:
            state_path = Path(tmp) / "state.json"
            conn = _FakeConn()
            ctx = AgentContext(
                agent_key="error_sentinel",
                trigger_type="schedule",
                run_id=99,
                conn=conn,
                config={"state_path": str(state_path)},
            )
            recorded: list[dict] = []
            resolved: list[tuple] = []

            def fake_record(c, ag, sev, ev_type, ttl, details=None, run_id=None, requires_human_review=False, telegram_delivery="not_needed"):
                recorded.append(
                    {
                        "agent_key": ag,
                        "severity": sev,
                        "event_type": ev_type,
                        "title": ttl,
                        "details": details,
                        "requires_human_review": requires_human_review,
                        "telegram_delivery": telegram_delivery,
                    }
                )

            def fake_resolve(c, *, agent_key=None, event_types=None, target_name=None, **kwargs):
                resolved.append((agent_key, tuple(event_types or ()), target_name))
                return 1

            with patch("agents.error_sentinel.check_app_logs", side_effect=RuntimeError("boom_test")), \
                 patch("agents.error_sentinel.check_nginx_error_log", return_value=([], {"status": "missing"})), \
                 patch("agents.error_sentinel.check_nginx_5xx_rate", return_value=([], {"status": "missing"})), \
                 patch("agents.error_sentinel.check_journal_errors", return_value=([], {"status": "ok"})), \
                 patch("agents.error_sentinel.check_oom_kills", return_value=([], {"status": "ok"})), \
                 patch("agents.error_sentinel.check_system_resources", return_value=([], {})), \
                 patch("agents.error_sentinel.check_mysql_health", return_value=([], {"aborted_connects": 5})), \
                 patch("agents.error_sentinel.check_route_smoke", return_value=([], {"failed_count": 0})), \
                 patch.object(ErrorSentinelAgent, "_collect_pending_events", return_value={("oom_kill_detected", "kernel:oom"), ("route_smoke_failed", "route:/blog")}), \
                 patch("agents.error_sentinel.record_agent_event", side_effect=fake_record), \
                 patch("agents.error_sentinel.resolve_pending_agent_events", side_effect=fake_resolve):
                res = ErrorSentinelAgent().execute(ctx)

            self.assertEqual(res.status, "partial")
            self.assertEqual(len(recorded), 1)
            self.assertEqual(recorded[0]["event_type"], "sentinel_check_error")
            self.assertTrue(recorded[0]["requires_human_review"])
            self.assertEqual(recorded[0]["telegram_delivery"], "queued_window")
            # route_smoke_failed se auto-resuelve, pero oom_kill_detected nunca se auto-resuelve
            resolved_types = {ev_types for _, ev_types, _ in resolved}
            self.assertIn(("route_smoke_failed",), resolved_types)
            self.assertNotIn(("oom_kill_detected",), resolved_types)

    def test_server_doctor_exit_codes_and_readonly(self):
        with patch("agents.server_doctor._safe_connect_readonly", return_value=(_FakeConn(), None)), \
             patch("agents.server_doctor.WatchdogAgent") as mock_wd_cls, \
             patch("agents.server_doctor.check_route_smoke", return_value=([], {"failed_count": 0})), \
             patch("agents.server_doctor.check_services", return_value=([], {"systemd": {}})), \
             patch("agents.server_doctor.check_app_logs", return_value=([], {"top_fingerprints": []})), \
             patch("agents.server_doctor.check_nginx_error_log", return_value=([], {})), \
             patch("agents.server_doctor.check_nginx_5xx_rate", return_value=([], {})), \
             patch("agents.server_doctor.check_journal_errors", return_value=([], {})), \
             patch("agents.server_doctor.check_oom_kills", return_value=([], {})), \
             patch("agents.server_doctor.check_system_resources", return_value=([], {})), \
             patch("agents.server_doctor.check_mysql_health", return_value=([], {})), \
             patch("agents.server_doctor._collect_llm_and_metrics_health", return_value=([], {})), \
             patch("agents.error_sentinel.save_sentinel_state") as mock_save, \
             patch("agents.error_sentinel.record_agent_event") as mock_rec:
            wd_inst = mock_wd_cls.return_value
            wd_inst._check_local_web.return_value = {"local_ok": True, "deep_status": "ok", "deep_http_code": 200}
            wd_inst._check_public_url.return_value = (True, 200)
            wd_inst._check_redis.return_value = True
            wd_inst._check_disk.return_value = {"used_pct": 40.0, "free_gb": 50.0}
            wd_inst._check_backups.return_value = {"local_age_ok": True, "r2_26h_ok": True}

            rc_ok = server_doctor.main(["--since", "60m", "--format", "json"])
            self.assertEqual(rc_ok, 0)
            mock_save.assert_not_called()
            mock_rec.assert_not_called()

            wd_inst._check_redis.return_value = False
            rc_warn = server_doctor.main(["--since", "60m", "--format", "md"])
            self.assertEqual(rc_warn, 1)

        with patch("agents.server_doctor._safe_connect_readonly", return_value=(None, "Connection refused")), \
             patch("agents.server_doctor.WatchdogAgent") as mock_wd_cls, \
             patch("agents.server_doctor.check_route_smoke", return_value=([], {})), \
             patch("agents.server_doctor.check_services", return_value=([], {})), \
             patch("agents.server_doctor.check_app_logs", return_value=([], {"top_fingerprints": []})), \
             patch("agents.server_doctor.check_nginx_error_log", return_value=([], {})), \
             patch("agents.server_doctor.check_nginx_5xx_rate", return_value=([], {})), \
             patch("agents.server_doctor.check_journal_errors", return_value=([], {})), \
             patch("agents.server_doctor.check_oom_kills", return_value=([], {})), \
             patch("agents.server_doctor.check_system_resources", return_value=([], {})):
            wd_inst = mock_wd_cls.return_value
            wd_inst._check_local_web.return_value = {"local_ok": False, "deep_status": "error"}
            wd_inst._check_public_url.return_value = (False, 502)
            wd_inst._check_redis.return_value = True
            wd_inst._check_disk.return_value = {"used_pct": 40.0, "free_gb": 50.0}
            wd_inst._check_backups.return_value = {"local_age_ok": True, "r2_26h_ok": True}

            rc_crit = server_doctor.main(["--since", "15m", "--format", "md"])
            self.assertEqual(rc_crit, 2)


if __name__ == "__main__":
    unittest.main()
