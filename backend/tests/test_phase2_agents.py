import asyncio
import json
import os
import sys
import tempfile
import time
import unittest
from datetime import datetime
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock, patch
from zoneinfo import ZoneInfo

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

from agents.base import (
    CIRCUIT_BREAKER_THRESHOLD,
    AgentContext,
    AgentRunResult,
    BaseAgentRunner,
    compute_level,
    compute_xp_gain,
)
from agents.db import cleanup_resolved_telegram_messages, record_agent_event, resolve_pending_agent_events
from agents.freshness import FreshnessAgent, check_single_url_status
from agents.messenger import (
    OPTIONAL_SOCIAL_ADAPTERS,
    MessengerAgent,
    get_due_queued_digest_slot,
    is_in_active_window,
)
from agents.orchestrator import AgentOrchestrator, AgentScheduleRule, SCHEDULE_RULES
from agents.quality_gate import QualityGateAgent
from agents.scout import ScoutAgent
from agents.watchdog import WatchdogAgent
from logic.telegram_admin import resolve_admin_destination, resolve_topic_for_agent
from psycopg2 import CursorWrapper


class DummySuccessAgent(BaseAgentRunner):
    agent_key = "scout"
    lock_ttl_seconds = 600
    default_max_runs_per_day = 10

    def execute(self, context: AgentContext) -> AgentRunResult:
        return AgentRunResult(status="success", items_processed=5, items_succeeded=5, items_failed=0)


class DummyErrorAgent(BaseAgentRunner):
    agent_key = "scout"
    lock_ttl_seconds = 600
    default_max_runs_per_day = 10

    def execute(self, context: AgentContext) -> AgentRunResult:
        raise RuntimeError("boom secret=abc")


class FakeCursor:
    def __init__(self, fetchone_queue=None, fetchall_queue=None, rowcount_queue=None):
        self.fetchone_queue = list(fetchone_queue or [])
        self.fetchall_queue = list(fetchall_queue or [])
        self.rowcount_queue = list(rowcount_queue or [])
        self.executed: list[tuple[str, object]] = []
        self.rowcount = 1
        self.lastrowid = 42

    def execute(self, sql, params=None):
        self.executed.append((" ".join(sql.split()), params))
        if self.rowcount_queue:
            self.rowcount = self.rowcount_queue.pop(0)

    def executemany(self, sql, seq_params):
        self.executed.append((" ".join(sql.split()), list(seq_params)))

    def fetchone(self):
        return self.fetchone_queue.pop(0) if self.fetchone_queue else None

    def fetchall(self):
        return self.fetchall_queue.pop(0) if self.fetchall_queue else []

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return False


class FakeConnection:
    def __init__(self, cursor: FakeCursor):
        self._cursor = cursor
        self.closed = False

    def cursor(self):
        return self._cursor

    def commit(self):
        pass

    def close(self):
        self.closed = True


class TestBaseAgentRunner(unittest.TestCase):
    def test_xp_and_level_progression(self):
        self.assertEqual(compute_level(0), 1)
        self.assertEqual(compute_level(100), 2)
        self.assertEqual(compute_level(400), 3)
        self.assertEqual(compute_xp_gain(AgentRunResult(status="success", items_succeeded=15)), 25)
        self.assertEqual(compute_xp_gain(AgentRunResult(status="error", items_succeeded=50)), 0)

    def test_kill_switch_skips_execution(self):
        cursor = FakeCursor(fetchone_queue=[(0, "idle", 0, 100, "{}")])
        conn = FakeConnection(cursor)
        agent = DummySuccessAgent()
        with patch("agents.base.get_agents_db_connection", return_value=conn):
            code = agent.run_lifecycle(trigger_type="schedule")
        self.assertEqual(code, 0)
        self.assertTrue(conn.closed)
        self.assertFalse(any("INSERT INTO agent_runs" in sql for sql, _ in cursor.executed))

    def test_paused_agent_skips_scheduled_run(self):
        cursor = FakeCursor(fetchone_queue=[(1, "paused", 3, 50, "{}")])
        conn = FakeConnection(cursor)
        agent = DummySuccessAgent()
        with patch("agents.base.get_agents_db_connection", return_value=conn):
            code = agent.run_lifecycle(trigger_type="schedule")
        self.assertEqual(code, 0)
        self.assertFalse(any("INSERT INTO agent_runs" in sql for sql, _ in cursor.executed))

    def test_daily_budget_exhausted_records_skipped_budget(self):
        cursor = FakeCursor(
            fetchone_queue=[
                (1, "idle", 0, 50, "{}"),
                (10, 10),
            ]
        )
        conn = FakeConnection(cursor)
        agent = DummySuccessAgent()
        with patch("agents.base.get_agents_db_connection", return_value=conn):
            code = agent.run_lifecycle(trigger_type="schedule")
        self.assertEqual(code, 0)
        sql_blob = "\n".join(sql for sql, _ in cursor.executed)
        self.assertIn("skipped_budget", sql_blob)
        self.assertIn("INSERT INTO agent_events", sql_blob)
        self.assertIn("GREATEST(max_runs, VALUES(max_runs))", sql_blob)

        # Segunda ejecución bloqueada con daily_budget_reached ya pendiente -> no duplica evento
        cursor_dup = FakeCursor(
            fetchone_queue=[(1, "idle", 0, 50, "{}"), (10, 10)],
            fetchall_queue=[[(99, json.dumps({"component": "budget:scout"}))]],
        )
        conn_dup = FakeConnection(cursor_dup)
        with patch("agents.base.get_agents_db_connection", return_value=conn_dup):
            code_dup = agent.run_lifecycle(trigger_type="schedule")
        self.assertEqual(code_dup, 0)
        self.assertFalse(any("INSERT INTO agent_events" in sql for sql, _ in cursor_dup.executed))

    def test_success_resolves_daily_budget_reached(self):
        cursor = FakeCursor(
            fetchone_queue=[(1, "idle", 0, 50, "{}"), (10, 0)],
            rowcount_queue=[1, 1, 1, 1, 1, 1, 1, 1],
        )
        conn = FakeConnection(cursor)
        agent = DummySuccessAgent()
        with patch("agents.base.get_agents_db_connection", return_value=conn), \
             patch("agents.base.resolve_pending_agent_events", return_value=0) as mock_resolve:
            code = agent.run_lifecycle(trigger_type="schedule")
        self.assertEqual(code, 0)
        first_call_types = mock_resolve.call_args_list[0].kwargs["event_types"]
        self.assertIn("daily_budget_reached", first_call_types)

    def test_lock_contention_returns_cleanly(self):
        # UPDATE agent_registry SET lock_token ... devuelve rowcount=0
        cursor = FakeCursor(
            fetchone_queue=[(1, "idle", 0, 50, "{}"), (10, 1)],
            rowcount_queue=[1, 1, 1, 0],
        )
        conn = FakeConnection(cursor)
        agent = DummySuccessAgent()
        with patch("agents.base.get_agents_db_connection", return_value=conn):
            code = agent.run_lifecycle(trigger_type="schedule")
        self.assertEqual(code, 0)
        self.assertFalse(any("INSERT INTO agent_runs" in sql for sql, _ in cursor.executed))

    def test_success_updates_xp_and_resets_failures(self):
        cursor = FakeCursor(
            fetchone_queue=[(1, "idle", 1, 95, '{"tecnoempleo_max_pages": 4}')],
            rowcount_queue=[1, 1, 1, 1, 1, 1, 1, 1],
        )
        # Añadir segunda respuesta fetchone para budget_row
        cursor.fetchone_queue.insert(1, (10, 0))
        conn = FakeConnection(cursor)
        agent = DummySuccessAgent()
        with patch("agents.base.get_agents_db_connection", return_value=conn):
            code = agent.run_lifecycle(trigger_type="manual_admin")
        self.assertEqual(code, 0)
        update_reg = [p for sql, p in cursor.executed if "UPDATE agent_registry SET status = %s, current_task = NULL" in sql]
        self.assertEqual(len(update_reg), 1)
        # 95 XP + (10 + 5) = 110 -> nivel 2
        self.assertEqual(update_reg[0][:3], ("idle", 110, 2))

    def test_circuit_breaker_trips_at_threshold(self):
        cursor = FakeCursor(
            fetchone_queue=[(1, "error", CIRCUIT_BREAKER_THRESHOLD - 1, 200, None), (10, 0)],
            rowcount_queue=[1, 1, 1, 1, 1, 1, 1, 1],
        )
        conn = FakeConnection(cursor)
        agent = DummyErrorAgent()
        with patch("agents.base.get_agents_db_connection", return_value=conn):
            code = agent.run_lifecycle(trigger_type="schedule")
        self.assertEqual(code, 1)
        paused_updates = [
            (sql, params)
            for sql, params in cursor.executed
            if "UPDATE agent_registry SET status = %s, current_task = NULL" in sql
        ]
        self.assertEqual(len(paused_updates), 1)
        self.assertEqual(paused_updates[0][1][0], "paused")
        self.assertEqual(paused_updates[0][1][2], CIRCUIT_BREAKER_THRESHOLD)
        events = [params for sql, params in cursor.executed if "INSERT INTO agent_events" in sql]
        self.assertTrue(any(params and params[2] == "error" and params[3] == "circuit_breaker_tripped" for params in events))


class TestFreshnessAgent(unittest.TestCase):
    def test_check_single_url_status_respects_ssrf_and_404_vs_403(self):
        import httpx

        class _FakeHttpxResp:
            def __init__(self, status_code: int, content: bytes = b""):
                self.status_code = status_code
                self.headers = {}
                self._content = content

            @property
            def text(self) -> str:
                return self._content.decode("utf-8", errors="ignore")

            async def aiter_bytes(self, chunk_size: int = 65536):
                if self._content:
                    yield self._content

            async def aclose(self):
                return None

        class _FakePinnedAsyncClient(httpx.AsyncClient):
            def build_request(self, method, url, headers=None, extensions=None, **kwargs):
                return SimpleNamespace(method=method, url=str(url), headers=headers or {}, extensions=extensions or {})

            async def send(self, request, stream=False, follow_redirects=False):
                host = (request.headers.get("Host") or "").lower()
                if request.method == "HEAD":
                    if "dead.example" in host:
                        return _FakeHttpxResp(404)
                    if "blocked.example" in host:
                        return _FakeHttpxResp(403)
                return _FakeHttpxResp(200)

        async def run_cases():
            locks = {}
            last_ts = {}
            client = _FakePinnedAsyncClient()

            with patch("agents.freshness.is_safe_public_url", side_effect=lambda u, resolve_dns=True: "127.0.0.1" not in u), \
                 patch("logic.ssrf.is_safe_public_url", side_effect=lambda u, resolve_dns=True: "127.0.0.1" not in u), \
                 patch("logic.ssrf.resolve_and_validate_public_ips", return_value=["93.184.216.34"]):
                self.assertEqual(
                    await check_single_url_status(client, "http://127.0.0.1/secret", locks, last_ts),
                    "unknown",
                )
                with patch("agents.freshness.is_safe_public_url", return_value=True):
                    self.assertEqual(
                        await check_single_url_status(client, "https://dead.example/job/1", locks, last_ts),
                        "dead",
                    )
                    self.assertEqual(
                        await check_single_url_status(client, "https://blocked.example/job/2", locks, last_ts),
                        "alive",
                    )
                    self.assertEqual(
                        await check_single_url_status(client, "https://ok.example/job/3", locks, last_ts),
                        "alive",
                    )
            await client.aclose()

        asyncio.run(run_cases())

    def test_freshness_execute_applies_2x_404_rule_and_tombstones(self):
        cursor = FakeCursor(
            fetchone_queue=[],
            fetchall_queue=[
                [("job-exp-1", "Old Dev", "Dev Viejo", "ACME", "Madrid", "tecnoempleo")],  # >45d expired
                [("job-dead", "https://example.com/1"), ("job-alive", "https://example.com/2")],  # URL check batch
                [("job-dead", "Dead Dev", "Dev Muerto", "ACME", "Madrid", "tecnoempleo")],  # dead 2x 404 lookup
                [("job-tomb-1", "Informática", "Madrid", 12, 2)],  # tombstones >30d
            ],
            rowcount_queue=[1, 1, 1, 1, 1, 1, 1, 1, 1],
        )
        conn = FakeConnection(cursor)
        ctx = AgentContext(agent_key="freshness", trigger_type="schedule", run_id=10, conn=conn, config={"check_batch": 250})
        agent = FreshnessAgent()

        with patch("agents.freshness.build_agent_database_url", return_value="mysql://u:p@127.0.0.1/db"), \
             patch("agents.freshness.verify_urls_batch", return_value={"job-dead": "dead", "job-alive": "alive"}), \
             patch("agents.freshness.trigger_internal_revalidate", return_value=True), \
             patch("agents.freshness.enqueue_indexing_url", return_value=True) as mock_enqueue, \
             patch("logic.indexnow.submit_urls_to_indexnow", return_value=None), \
             patch("cleanup_retention.run_retention_cleanup", return_value={"email_tracking": 2}):
            result = agent.execute(ctx)

        self.assertEqual(result.status, "success")
        sql_blob = "\n".join(sql for sql, _ in cursor.executed)
        self.assertIn("SET link_fail_count = link_fail_count + 1", sql_blob)
        self.assertIn("archived_reason = 'dead_link_2x_404'", sql_blob)
        self.assertIn("INSERT IGNORE INTO expired_jobs_tombstones", sql_blob)
        self.assertGreaterEqual(mock_enqueue.call_count, 2)
        self.assertTrue(all(call.args[2] == "URL_DELETED" and call.kwargs.get("priority") == 1 for call in mock_enqueue.call_args_list))


class TestMessengerAndWatchdogAndScout(unittest.TestCase):
    def test_madrid_window_boundaries(self):
        tz = ZoneInfo("Europe/Madrid")
        self.assertFalse(is_in_active_window(datetime(2026, 6, 15, 11, 59, tzinfo=tz)))
        self.assertTrue(is_in_active_window(datetime(2026, 6, 15, 12, 0, tzinfo=tz)))
        self.assertTrue(is_in_active_window(datetime(2026, 6, 15, 19, 59, tzinfo=tz)))
        self.assertFalse(is_in_active_window(datetime(2026, 6, 15, 20, 0, tzinfo=tz)))
        self.assertFalse(is_in_active_window(datetime(2026, 6, 15, 3, 30, tzinfo=tz)))

    def test_optional_social_adapters_disabled_by_default(self):
        self.assertTrue(len(OPTIONAL_SOCIAL_ADAPTERS) >= 9)
        self.assertTrue(all(not adapter.is_enabled for adapter in OPTIONAL_SOCIAL_ADAPTERS))

    def test_silent_night_queues_normal_events_but_sends_critical_p0(self):
        cursor = FakeCursor(
            fetchall_queue=[
                [(101, "watchdog_maintainer", "Caída MySQL")],  # p0_rows
            ]
        )
        conn = FakeConnection(cursor)
        ctx = AgentContext(agent_key="messenger", trigger_type="schedule", run_id=5, conn=conn, config={})
        agent = MessengerAgent()
        night = datetime(2026, 6, 15, 3, 15, tzinfo=ZoneInfo("Europe/Madrid"))

        with patch("agents.messenger.send_telegram_admin", return_value=True) as mock_send:
            stats = agent._deliver_admin_notifications(ctx, "tok", "999", night)

        self.assertEqual(stats, {"sent_p0": 1, "sent_digest": 0, "daily_sent": 0})
        mock_send.assert_called_once()
        self.assertIn("sent_immediate", "\n".join(sql for sql, _ in cursor.executed))

    def test_daytime_window_sends_daily_digest_without_midafternoon_queue_flush(self):
        cursor = FakeCursor(
            fetchall_queue=[
                [],  # p0_rows
                [("success", 12), ("error", 1)],  # agent_runs 24h breakdown
            ],
            fetchone_queue=[
                None,  # daily_digest_sent not yet sent today
                (410,),  # active_jobs
                (3,),  # pending_mod
            ],
        )
        conn = FakeConnection(cursor)
        ctx = AgentContext(agent_key="messenger", trigger_type="schedule", run_id=6, conn=conn, config={})
        agent = MessengerAgent()
        day = datetime(2026, 6, 15, 13, 5, tzinfo=ZoneInfo("Europe/Madrid"))

        with patch.dict(os.environ, {"TELEGRAM_ADMIN_GROUP_ID": "", "TELEGRAM_INSTANT_DELIVERY": ""}), \
             patch("agents.messenger.send_telegram_admin", return_value=True) as mock_send:
            stats = agent._deliver_admin_notifications(ctx, "tok", "999", day)

        # A las 13:05 no toca resumen en cola (solo 12:00 y 20:00), únicamente Parte Diario
        self.assertEqual(stats, {"sent_p0": 0, "sent_digest": 0, "daily_sent": 1})
        self.assertEqual(mock_send.call_count, 1)
        sql_blob = "\n".join(sql for sql, _ in cursor.executed)
        self.assertIn("daily_digest_sent", sql_blob)

    def test_queued_digest_runs_only_at_12_00_and_20_00_with_dedup(self):
        tz = ZoneInfo("Europe/Madrid")
        self.assertEqual(get_due_queued_digest_slot(datetime(2026, 6, 15, 12, 0, tzinfo=tz)), ("2026-06-15_12:00", "12:00"))
        self.assertEqual(get_due_queued_digest_slot(datetime(2026, 6, 15, 20, 2, tzinfo=tz)), ("2026-06-15_20:00", "20:00"))
        self.assertIsNone(get_due_queued_digest_slot(datetime(2026, 6, 15, 12, 20, tzinfo=tz)))
        self.assertIsNone(get_due_queued_digest_slot(datetime(2026, 6, 15, 15, 0, tzinfo=tz)))

        # A las 20:02 sí vacía la cola pendiente y agrupa duplicados aunque ya haya terminado la ventana diurna
        cursor_20 = FakeCursor(
            fetchall_queue=[
                [],  # p0_rows
                [
                    (301, "warn", "freshness", "dead_links", "45 enlaces muertos", None),
                    (302, "warn", "freshness", "dead_links", "45 enlaces muertos", None),
                ],
            ],
            fetchone_queue=[
                ("2026-06-15_12:00",),  # slot actual 20:00 aún no enviado
            ],
        )
        ctx_20 = AgentContext(agent_key="messenger", trigger_type="schedule", run_id=10, conn=FakeConnection(cursor_20), config={})
        agent = MessengerAgent()
        sent_msgs = []
        with patch.dict(os.environ, {"TELEGRAM_ADMIN_GROUP_ID": "", "TELEGRAM_INSTANT_DELIVERY": ""}), \
             patch("agents.messenger.send_telegram_admin", side_effect=lambda _t, _c, msg: sent_msgs.append(msg) or True):
            stats_20 = agent._deliver_admin_notifications(ctx_20, "tok", "999", datetime(2026, 6, 15, 20, 2, tzinfo=tz))

        self.assertEqual(stats_20, {"sent_p0": 0, "sent_digest": 2, "daily_sent": 0})
        self.assertEqual(len(sent_msgs), 1)
        self.assertIn("(20:00 · Oficina 24/7)", sent_msgs[0])
        self.assertIn("(×2)", sent_msgs[0])

        # Si el mismo slot 20:00 vuelve a ejecutarse en 20:03, no reenvía ni consulta cola
        cursor_dup = FakeCursor(
            fetchall_queue=[[]],  # p0_rows
            fetchone_queue=[("2026-06-15_20:00",)],
        )
        ctx_dup = AgentContext(agent_key="messenger", trigger_type="schedule", run_id=11, conn=FakeConnection(cursor_dup), config={})
        with patch.dict(os.environ, {"TELEGRAM_ADMIN_GROUP_ID": "", "TELEGRAM_INSTANT_DELIVERY": ""}), \
             patch("agents.messenger.send_telegram_admin", return_value=True) as mock_dup:
            stats_dup = agent._deliver_admin_notifications(ctx_dup, "tok", "999", datetime(2026, 6, 15, 20, 3, tzinfo=tz))
        self.assertEqual(stats_dup, {"sent_p0": 0, "sent_digest": 0, "daily_sent": 0})
        mock_dup.assert_not_called()

    def test_telegram_admin_commands_auth_and_actions(self):
        updates_payload = {
            "ok": True,
            "result": [
                {"update_id": 10, "message": {"from": {"id": 111}, "text": "/pause scout"}},  # unauthorized
                {"update_id": 11, "message": {"from": {"id": 999}, "text": "/pause scout"}},
                {"update_id": 12, "message": {"from": {"id": 999}, "text": "/resume freshness"}},
                {"update_id": 13, "message": {"from": {"id": 999}, "text": "/run watchdog_maintainer"}},
            ],
        }
        cursor = FakeCursor(fetchone_queue=[(1,)], rowcount_queue=[1, 1, 1])
        conn = FakeConnection(cursor)
        ctx = AgentContext(agent_key="messenger", trigger_type="schedule", run_id=7, conn=conn, config={"telegram_update_offset": 9})
        agent = MessengerAgent()

        with patch("agents.messenger.requests.get", return_value=SimpleNamespace(json=lambda: updates_payload)), \
             patch("agents.messenger.send_telegram_admin", return_value=True) as mock_send:
            handled = agent._process_admin_commands(ctx, "tok", "999")

        self.assertEqual(handled, 3)
        self.assertEqual(mock_send.call_count, 3)
        queued_runs = [p for sql, p in cursor.executed if "INSERT INTO agent_events" in sql and p and p[3] == "manual_run_requested"]
        self.assertEqual(len(queued_runs), 1)
        self.assertEqual(queued_runs[0][1], "watchdog_maintainer")
        offset_updates = [p for sql, p in cursor.executed if "JSON_SET" in sql and "telegram_update_offset" in sql]
        self.assertEqual(len(offset_updates), 1)
        self.assertEqual(offset_updates[0][0], 14)

    def test_watchdog_emits_critical_p0_on_outage(self):
        cursor = FakeCursor()
        conn = FakeConnection(cursor)
        ctx = AgentContext(agent_key="watchdog_maintainer", trigger_type="schedule", run_id=8, conn=conn, config={})
        agent = WatchdogAgent()

        with patch.object(agent, "_check_local_web", return_value={"local_ok": False, "deep_status": "error"}), \
             patch.object(agent, "_check_public_url", return_value=(False, 502)), \
             patch.object(agent, "_check_redis", return_value=True), \
             patch.object(agent, "_check_disk", return_value={"used_pct": 40.0, "free_gb": 50.0}), \
             patch.object(agent, "_check_backups", return_value={"local_age_ok": True, "r2_26h_ok": True}):
            res = agent.execute(ctx)

        self.assertEqual(res.status, "partial")
        events = [p for sql, p in cursor.executed if "INSERT INTO agent_events" in sql]
        self.assertTrue(any(p and p[2] == "critical_p0" and p[3] == "portal_outage_p0" for p in events))

    def test_watchdog_distinguishes_degraded_from_p0_and_retries_transient_blip(self):
        cursor = FakeCursor()
        conn = FakeConnection(cursor)
        ctx = AgentContext(agent_key="watchdog_maintainer", trigger_type="schedule", run_id=18, conn=conn, config={})
        agent = WatchdogAgent()

        with patch.object(
            agent,
            "_check_local_web",
            return_value={
                "local_ok": True,
                "deep_status": "degraded",
                "deep_http_code": 503,
                "db_latency_ms": 12,
                "deep_checks": {"redis_ok": True, "b2b_tax_config_ok": False},
            },
        ), patch.object(agent, "_check_public_url", return_value=(True, 200)), \
           patch.object(agent, "_check_redis", return_value=True), \
           patch.object(agent, "_check_disk", return_value={"used_pct": 40.0, "free_gb": 50.0}), \
           patch.object(agent, "_check_backups", return_value={"local_age_ok": True, "r2_26h_ok": True}), \
           patch("agents.maintainer.detect_failing_scrapers", return_value=[]):
            agent.execute(ctx)

        events = [p for sql, p in cursor.executed if "INSERT INTO agent_events" in sql]
        self.assertFalse(any(p and p[3] == "portal_outage_p0" for p in events))
        degraded = [p for p in events if p and p[3] == "portal_health_degraded"]
        self.assertEqual(len(degraded), 1)
        self.assertEqual(degraded[0][2], "warn")
        self.assertIn("b2b_tax_config_ok", degraded[0][4])

        class _Resp:
            def __init__(self, code):
                self.status_code = code

        with patch("agents.watchdog.requests.get", side_effect=[RuntimeError("restart"), _Resp(200)]), \
             patch("agents.watchdog.time.sleep", return_value=None):
            ok, code = agent._check_public_url(retries=2, retry_delay=0)
        self.assertTrue(ok)
        self.assertEqual(code, 200)

    def test_watchdog_check_backups_uses_status_file_when_dir_unreadable(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            backup_dir = tmp_path / "mysql"
            backup_dir.mkdir()
            status_file = tmp_path / "backup_status.json"
            status_file.write_text(
                json.dumps(
                    {
                        "ts_epoch": time.time() - 60,
                        "iso": "2026-12-05T03:00:01+01:00",
                        "file": "portal_empleo_20261205_030001.sql.gz.age",
                        "r2_synced": True,
                    }
                ),
                encoding="utf-8",
            )
            agent = WatchdogAgent()
            with patch.dict(
                os.environ,
                {
                    "BACKUP_DIR": str(backup_dir),
                    "BACKUP_STATUS_FILE": str(status_file),
                    "RCLONE_CONFIG": str(tmp_path / "missing_rclone.conf"),
                },
            ), patch("agents.watchdog.os.access", return_value=False):
                res = agent._check_backups()

            self.assertTrue(res["local_age_ok"])
            self.assertTrue(res["r2_26h_ok"])
            self.assertEqual(res["latest_local"], "portal_empleo_20261205_030001.sql.gz.age")

            status_file.write_text(
                json.dumps(
                    {
                        "ts_epoch": time.time() - (30 * 3600),
                        "file": "portal_empleo_old.sql.gz.age",
                        "r2_synced": True,
                    }
                ),
                encoding="utf-8",
            )
            with patch.dict(
                os.environ,
                {
                    "BACKUP_DIR": str(backup_dir),
                    "BACKUP_STATUS_FILE": str(status_file),
                    "RCLONE_CONFIG": str(tmp_path / "missing_rclone.conf"),
                },
            ), patch("agents.watchdog.os.access", return_value=False):
                stale = agent._check_backups()

            self.assertFalse(stale["local_age_ok"])
            self.assertFalse(stale["r2_26h_ok"])

    def test_quality_gate_budget_exceeds_scheduled_runs(self):
        self.assertGreaterEqual(QualityGateAgent.default_max_runs_per_day, 64)

    def test_record_agent_event_deduplicates_pending_review_items(self):
        # Singleton (backup_missing_26h) ya pendiente -> no inserta duplicado
        cursor_dup = FakeCursor(fetchall_queue=[[(10, json.dumps({"local_age_ok": False}))]])
        conn_dup = FakeConnection(cursor_dup)
        record_agent_event(
            conn_dup,
            "watchdog_maintainer",
            "error",
            "backup_missing_26h",
            "Falta backup",
            details={"local_age_ok": False},
            requires_human_review=True,
        )
        self.assertFalse(any("INSERT INTO agent_events" in sql for sql, _ in cursor_dup.executed))

        # Scoped (offer_flagged_ai) con distinto job_id -> sí inserta; mismo job_id -> no inserta
        cursor_diff = FakeCursor(fetchall_queue=[[(11, json.dumps({"job_id": "job-1"}))]])
        conn_diff = FakeConnection(cursor_diff)
        record_agent_event(
            conn_diff,
            "quality_gate",
            "warn",
            "offer_flagged_ai",
            "Cuarentena job-2",
            details={"job_id": "job-2"},
            requires_human_review=True,
        )
        self.assertTrue(any("INSERT INTO agent_events" in sql for sql, _ in cursor_diff.executed))

        cursor_same = FakeCursor(fetchall_queue=[[(11, json.dumps({"job_id": "job-1"}))]])
        conn_same = FakeConnection(cursor_same)
        record_agent_event(
            conn_same,
            "quality_gate",
            "warn",
            "offer_flagged_ai",
            "Cuarentena job-1",
            details={"job_id": "job-1"},
            requires_human_review=True,
        )
        self.assertFalse(any("INSERT INTO agent_events" in sql for sql, _ in cursor_same.executed))

    def test_resolve_pending_agent_events_marks_solved_items_approved(self):
        cursor = FakeCursor(
            fetchall_queue=[
                [
                    (51, json.dumps({"component": "WeWorkRemotely"})),
                    (52, json.dumps({"source": "Himalayas"})),
                ]
            ]
        )
        conn = FakeConnection(cursor)
        resolved = resolve_pending_agent_events(
            conn,
            agent_key="watchdog_maintainer",
            event_types=("mode_a_pr_opened", "mode_a_postmortem_ready"),
            target_name="WeWorkRemotely",
        )
        self.assertEqual(resolved, 1)
        updates = [(sql, p) for sql, p in cursor.executed if "UPDATE agent_events SET review_status = %s" in sql]
        self.assertEqual(len(updates), 1)
        self.assertEqual(updates[0][1], ("approved", 51))

    def test_watchdog_reports_failing_scraper_without_auto_fixing(self):
        cursor = FakeCursor()
        conn = FakeConnection(cursor)
        ctx = AgentContext(agent_key="watchdog_maintainer", trigger_type="schedule", run_id=99, conn=conn, config={})
        agent = WatchdogAgent()

        with patch.dict(os.environ, {"AUTO_MAINTENANCE_ENABLED": "false"}), \
             patch.object(agent, "_check_local_web", return_value={"local_ok": True, "deep_status": "ok"}), \
             patch.object(agent, "_check_public_url", return_value=(True, 200)), \
             patch.object(agent, "_check_redis", return_value=True), \
             patch.object(agent, "_check_disk", return_value={"used_pct": 40.0, "free_gb": 50.0}), \
             patch.object(agent, "_check_backups", return_value={"local_age_ok": True, "r2_26h_ok": True}), \
             patch("agents.maintainer.detect_failing_scrapers", return_value=[("WeWorkRemotely", "0_items_returned")]), \
             patch("agents.maintainer.run_maintenance_cycle") as mock_maint:
            res = agent.execute(ctx)

        mock_maint.assert_not_called()
        self.assertEqual(res.metrics["maintenance"]["mode"], "report_only")
        self.assertEqual(res.metrics["maintenance"]["failing_scrapers"], ["WeWorkRemotely"])
        events = [p for sql, p in cursor.executed if "INSERT INTO agent_events" in sql]
        self.assertTrue(any(p and p[2] == "error" and p[3] == "scraper_failing_2x" and p[8] == "queued_window" for p in events))

    def test_scout_runs_bounded_sources_and_revalidates(self):
        cursor = FakeCursor(fetchone_queue=[(datetime.now(), 100), (2,), (103,), (3,)])
        conn = FakeConnection(cursor)
        ctx = AgentContext(agent_key="scout", trigger_type="schedule", run_id=9, conn=conn, config={"tecnoempleo_max_pages": 5})
        agent = ScoutAgent()

        with patch.object(agent, "_run_python_source", return_value=(2, None)), \
             patch("scraper_infoempleo.scrape_stratos", return_value={"count": 2, "saved": 2, "status": "ok", "error": None}), \
             patch.object(agent, "_run_tecnoempleo_bounded", return_value=(True, "ok")) as mock_tec, \
             patch("index_new_jobs.index_new_jobs", return_value=None), \
             patch("agents.scout.trigger_internal_revalidate", return_value=True) as mock_rev, \
             patch("agents.scout.enqueue_agent_trigger", return_value=True) as mock_enqueue:
            res = agent.execute(ctx)

        self.assertEqual(res.status, "success")
        self.assertEqual(res.items_succeeded, 3)
        mock_tec.assert_called_once()
        # R3-M08-021: si enricher fue encolado, no duplicar trigger_internal_revalidate en scout
        mock_rev.assert_not_called()
        mock_enqueue.assert_called_once()

    def test_scout_records_remoteok_healthy_filtered_empty_without_failing(self):
        from scrapers import remoteok as remoteok_mod

        cursor = FakeCursor(fetchone_queue=[(datetime.now(), 100), (100,), (0,)])
        conn = FakeConnection(cursor)
        ctx = AgentContext(agent_key="scout", trigger_type="schedule", run_id=10, conn=conn, source_filter="RemoteOK")
        agent = ScoutAgent()

        fake_report = {
            "jobs": [],
            "raw_count": 99,
            "filtered_count": 0,
            "status": "ok_filtered_empty",
            "error": None,
        }

        def fake_run_python_source(source_name, fn):
            if source_name == "RemoteOK":
                remoteok_mod._STATE.last_report = dict(fake_report)
            return 0, None

        with patch.object(agent, "_run_python_source", side_effect=fake_run_python_source), \
             patch("agents.scout.resolve_pending_agent_events") as mock_resolve:
            res = agent.execute(ctx)

        self.assertEqual(res.status, "success")
        self.assertEqual(res.metrics["sources_ok"], ["RemoteOK"])
        self.assertEqual(res.metrics["sources_failed"], {})
        self.assertEqual(res.metrics["source_statuses"], {"RemoteOK": "ok_filtered_empty"})
        self.assertEqual(res.metrics["source_raw_counts"], {"RemoteOK": 99})
        mock_resolve.assert_called_once()

    def test_scout_records_tecnoempleo_raw_count_from_stdout(self):
        cursor = FakeCursor(fetchone_queue=[(datetime.now(), 100), (0,), (100,), (0,)])
        conn = FakeConnection(cursor)
        ctx = AgentContext(agent_key="scout", trigger_type="schedule", run_id=11, conn=conn, source_filter="Tecnoempleo")
        agent = ScoutAgent()

        fake_proc = MagicMock(returncode=0, stdout="TECNOEMPLEO_RAW_COUNT=45\nTECNOEMPLEO_HTTP_STATUS=200\n", stderr="")
        with patch("agents.scout.subprocess.run", return_value=fake_proc) as mock_run, \
             patch("agents.scout.resolve_pending_agent_events") as mock_resolve:
            res = agent.execute(ctx)

        self.assertEqual(res.status, "success")
        self.assertEqual(res.metrics["source_counts"]["Tecnoempleo"], 0)
        self.assertEqual(res.metrics["source_raw_counts"]["Tecnoempleo"], 45)
        self.assertIn("Tecnoempleo", res.metrics["sources_ok"])
        mock_resolve.assert_called_once()
        self.assertEqual(mock_resolve.call_args.kwargs.get("target_name"), "Tecnoempleo")
        called_env = mock_run.call_args.kwargs["env"]
        self.assertEqual(called_env["HOME"], "/tmp")
        self.assertEqual(called_env["XDG_CACHE_HOME"], "/tmp")
        self.assertEqual(called_env["TLDEXTRACT_CACHE"], "/tmp/tldextract_cache")

        # Si devuelve 0 items, guarda diagnostico compacto en source_statuses
        cursor_zero = FakeCursor(fetchone_queue=[(datetime.now(), 100), (0,), (100,), (0,)])
        ctx_zero = AgentContext(agent_key="scout", trigger_type="schedule", run_id=12, conn=FakeConnection(cursor_zero), source_filter="Tecnoempleo")
        zero_proc = MagicMock(returncode=0, stdout="TECNOEMPLEO_RAW_COUNT=0\nTECNOEMPLEO_HTTP_STATUS=403\nTECNOEMPLEO_FINISH_REASON=finished\n", stderr="")
        with patch("agents.scout.subprocess.run", return_value=zero_proc):
            res_zero = agent.execute(ctx_zero)
        self.assertEqual(res_zero.metrics["source_statuses"].get("Tecnoempleo_diag"), "http=403 reason=finished")

    def test_orchestrator_schedule_rules_and_spawn(self):
        keys = {r.agent_key: r for r in SCHEDULE_RULES}
        self.assertEqual(keys["watchdog_maintainer"].every_minutes, 15)
        self.assertEqual(keys["scout"].hours, (2, 6, 10, 14, 18, 22))
        self.assertEqual(keys["freshness"].hours, (4,))
        self.assertEqual(keys["messenger"].every_minutes, 1)

        orch = AgentOrchestrator()
        rule = AgentScheduleRule("watchdog_maintainer", timeout_sec=180, every_minutes=15)
        self.assertEqual(orch._slot_key(rule, datetime(2026, 6, 15, 10, 29)), "2026-06-15 10:15")
        with patch("agents.orchestrator.subprocess.Popen") as mock_popen:
            orch._spawn("scout", "schedule", 900)
        cmd = mock_popen.call_args[0][0]
        self.assertEqual(cmd[:2], ["nice", "-n"])
        self.assertEqual(cmd[4:8], ["-m", "agents.cli", "--run", "scout"])

    def test_orchestrator_reap_finalizes_timed_out_and_signaled_runs(self):
        orch = AgentOrchestrator()
        cursor = FakeCursor()
        conn = FakeConnection(cursor)

        timed_out_proc = MagicMock()
        timed_out_proc.poll.return_value = None
        signaled_proc = MagicMock()
        signaled_proc.poll.return_value = -9
        rollup_proc = MagicMock()
        rollup_proc.poll.return_value = -15

        import time
        orch.active_procs = {
            "watchdog_maintainer": (timed_out_proc, time.monotonic() - 250, 180),
            "scout": (signaled_proc, time.monotonic() - 10, 900),
            "metrics_rollup": (rollup_proc, time.monotonic() - 10, 300),
        }

        with patch("agents.orchestrator.get_agents_db_connection", return_value=conn):
            orch._reap_finished()

        timed_out_proc.kill.assert_called_once()
        timed_out_proc.wait.assert_called_once()
        self.assertEqual(orch.active_procs, {})

        run_updates = [(sql, params) for sql, params in cursor.executed if "UPDATE agent_runs" in sql]
        reg_updates = [(sql, params) for sql, params in cursor.executed if "UPDATE agent_registry" in sql]
        self.assertEqual(len(run_updates), 2)
        self.assertEqual(len(reg_updates), 2)
        self.assertEqual(run_updates[0][1][0], "timeout")
        self.assertEqual(run_updates[0][1][2], "watchdog_maintainer")
        self.assertEqual(run_updates[1][1][0], "error")
        self.assertEqual(run_updates[1][1][2], "scout")

    def test_psycopg2_wrapper_escapes_sql_like_literals_with_percent(self):
        wrapper = CursorWrapper(None, None)
        translated, out_vars, _ret = wrapper._translate_sql(
            """
            SELECT u.id FROM users u
            WHERE u.email NOT LIKE '%@deleted.local'
              AND u.is_active = TRUE
              AND u.role = %s
            """,
            ("admin",),
        )
        self.assertIn("LIKE '%%@deleted.local'", translated)
        self.assertIn("u.role = %s", translated)
        self.assertEqual(out_vars, ("admin",))

    def test_telegram_topic_routing_and_dm_fallback(self):
        self.assertEqual(resolve_topic_for_agent("sec_codeguard", "warn", "finding"), "security")
        self.assertEqual(resolve_topic_for_agent("legal_privacy", "info", "audit"), "security")
        self.assertEqual(resolve_topic_for_agent("watchdog_maintainer", "critical_p0", "portal_outage_p0"), "security")
        self.assertEqual(resolve_topic_for_agent("blog_pruner", "info", "pruned"), "seo")
        self.assertEqual(resolve_topic_for_agent("seo_writer", "info", "post"), "seo")
        self.assertEqual(resolve_topic_for_agent("scout", "warn", "source_empty"), "agents")

        with patch.dict(os.environ, {}, clear=True):
            self.assertEqual(resolve_admin_destination("999", topic="security"), ("999", None))

        with patch.dict(
            os.environ,
            {
                "TELEGRAM_ADMIN_GROUP_ID": "-100999888",
                "TELEGRAM_TOPIC_SECURITY": "11",
                "TELEGRAM_TOPIC_SEO": "abc",
            },
            clear=True,
        ):
            self.assertEqual(resolve_admin_destination("999", topic="security"), ("-100999888", 11))
            # Topic malformado o ausente cae de forma segura al DM
            self.assertEqual(resolve_admin_destination("999", topic="seo"), ("999", None))
            self.assertEqual(resolve_admin_destination("999", topic="reports"), ("999", None))

    def test_queued_digest_splits_events_across_configured_topics(self):
        tz = ZoneInfo("Europe/Madrid")
        # Con TELEGRAM_ADMIN_GROUP_ID configurado, envía de inmediato a cualquier hora (incluso 03:15 AM)
        cursor = FakeCursor(
            fetchall_queue=[
                [],  # p0_rows
                [
                    (401, "warn", "sec_perimeter", "tls_warn", "Aviso TLS", None),
                    (402, "info", "blog_pruner", "pruned_posts", "2 posts podados", None),
                    (403, "warn", "freshness", "dead_links", "10 enlaces caídos", None),
                ],
            ],
        )
        ctx = AgentContext(agent_key="messenger", trigger_type="schedule", run_id=20, conn=FakeConnection(cursor), config={})
        agent = MessengerAgent()
        dispatched: list[tuple[str, str, int | None]] = []

        def fake_send(_tok, chat_id, msg, **kwargs):
            dispatched.append((chat_id, msg, kwargs.get("message_thread_id")))
            return True

        env_cfg = {
            "TELEGRAM_ADMIN_GROUP_ID": "-100555",
            "TELEGRAM_TOPIC_SECURITY": "10",
            "TELEGRAM_TOPIC_SEO": "20",
            "TELEGRAM_TOPIC_AGENTS": "30",
        }
        with patch.dict(os.environ, env_cfg, clear=False), \
             patch("agents.messenger.send_telegram_admin", side_effect=fake_send):
            stats = agent._deliver_admin_notifications(ctx, "tok", "999", datetime(2026, 6, 15, 3, 15, tzinfo=tz))

        self.assertEqual(stats, {"sent_p0": 0, "sent_digest": 3, "daily_sent": 0})
        self.assertEqual(len(dispatched), 3)
        by_thread = {tid: (cid, msg) for cid, msg, tid in dispatched}
        self.assertEqual(by_thread[10][0], "-100555")
        self.assertIn("sec_perimeter", by_thread[10][1])
        self.assertEqual(by_thread[20][0], "-100555")
        self.assertIn("blog_pruner", by_thread[20][1])
        self.assertEqual(by_thread[30][0], "-100555")
        self.assertIn("freshness", by_thread[30][1])
        sql_blob = "\n".join(sql for sql, _ in cursor.executed)
        self.assertIn("telegram_delivery = 'sent_immediate'", sql_blob)

    def test_telegram_admin_commands_reply_in_originating_topic(self):
        updates_payload = {
            "ok": True,
            "result": [
                {
                    "update_id": 20,
                    "message": {
                        "from": {"id": 111},
                        "chat": {"id": -100555, "type": "supergroup"},
                        "message_thread_id": 30,
                        "text": "/pause scout",
                    },
                },
                {
                    "update_id": 21,
                    "message": {
                        "from": {"id": 999},
                        "chat": {"id": -100555, "type": "supergroup"},
                        "message_thread_id": 30,
                        "text": "/pause scout",
                    },
                },
            ],
        }
        cursor = FakeCursor(rowcount_queue=[1])
        ctx = AgentContext(
            agent_key="messenger",
            trigger_type="schedule",
            run_id=21,
            conn=FakeConnection(cursor),
            config={"telegram_update_offset": 19},
        )
        agent = MessengerAgent()
        replies: list[tuple[str, str, int | None]] = []

        def fake_send(_tok, chat_id, msg, **kwargs):
            replies.append((chat_id, msg, kwargs.get("message_thread_id")))
            return True

        with patch("agents.messenger.requests.get", return_value=SimpleNamespace(json=lambda: updates_payload)), \
             patch("agents.messenger.send_telegram_admin", side_effect=fake_send):
            handled = agent._process_admin_commands(ctx, "tok", "999")

        self.assertEqual(handled, 1)
        self.assertEqual(len(replies), 1)
        self.assertEqual(replies[0][0], "-100555")
        self.assertEqual(replies[0][2], 30)
        self.assertIn("pausado", replies[0][1])

    def test_immediate_flush_stores_message_id_and_cleanup_deletes_on_resolve(self):
        cursor = FakeCursor(
            fetchall_queue=[
                [
                    (401, "error", "watchdog_maintainer", "backup_missing_26h", "Falta backup R2", None),
                    (402, "warn", "maint_inspector", "agent_paused_long", "Agente pausado", None),
                ]
            ]
        )
        conn = FakeConnection(cursor)
        ctx = AgentContext(agent_key="messenger", trigger_type="schedule", run_id=22, conn=conn, config={})
        agent = MessengerAgent()

        sent_ids = iter([8001, 8002])
        with patch.dict(os.environ, {"TELEGRAM_ADMIN_GROUP_ID": "-100999", "TELEGRAM_TOPIC_AGENTS": "42"}), \
             patch("agents.messenger.send_telegram_admin_message_with_id", side_effect=lambda *_a, **_kw: (True, next(sent_ids))):
            total_sent, all_ok = agent._flush_queued_events(ctx, "tok", "999", immediate=True)

        self.assertTrue(all_ok)
        self.assertEqual(total_sent, 2)
        ref_updates = [(sql, p) for sql, p in cursor.executed if "SET telegram_chat_id = %s, telegram_message_id = %s" in sql]
        self.assertEqual(len(ref_updates), 2)
        self.assertEqual(ref_updates[0][1], ("-100999", 8001, 401))
        self.assertEqual(ref_updates[1][1], ("-100999", 8002, 402))

        # Cuando no quedan otros pendientes en ese message_id, cleanup_resolved_telegram_messages borra el mensaje
        cleanup_cur = FakeCursor(
            fetchall_queue=[[("-100999", 8001)]],
            fetchone_queue=[(0,)],
        )
        cleanup_conn = FakeConnection(cleanup_cur)
        with patch.dict(os.environ, {"TELEGRAM_TOKEN": "tok"}), \
             patch("logic.telegram_admin.delete_telegram_admin_message", return_value=True) as mock_del:
            deleted = cleanup_resolved_telegram_messages(cleanup_conn, [401])

        self.assertEqual(deleted, 1)
        mock_del.assert_called_once_with("tok", "-100999", 8001)
        self.assertTrue(any("SET telegram_message_id = NULL" in sql for sql, _ in cleanup_cur.executed))

        # Si otro evento pendiente comparte el mismo message_id, NO lo borra aún
        keep_cur = FakeCursor(
            fetchall_queue=[[("-100999", 8002)]],
            fetchone_queue=[(1,)],
        )
        with patch.dict(os.environ, {"TELEGRAM_TOKEN": "tok"}), \
             patch("logic.telegram_admin.delete_telegram_admin_message", return_value=True) as mock_keep:
            deleted_keep = cleanup_resolved_telegram_messages(FakeConnection(keep_cur), [402])

        self.assertEqual(deleted_keep, 0)
        mock_keep.assert_not_called()

    def test_morning_dm_alerts_at_22h_only_when_nonzero(self):
        tz = ZoneInfo("Europe/Madrid")
        evening = datetime(2026, 12, 6, 22, 2, tzinfo=tz)
        agent = MessengerAgent()

        # 1) Con alertas abiertas: envía al DM privado (999) aunque exista TELEGRAM_ADMIN_GROUP_ID
        cur_open = FakeCursor(
            fetchone_queue=[None, (1,)],  # state not sent yet, 1 open security_legal finding
            fetchall_queue=[[("critical_p0", 1), ("error", 2)]],
        )
        ctx_open = AgentContext(agent_key="messenger", trigger_type="schedule", run_id=30, conn=FakeConnection(cur_open), config={})
        sent_calls: list[tuple[str, str]] = []
        with patch.dict(os.environ, {"TELEGRAM_ADMIN_GROUP_ID": "-100999", "TELEGRAM_TOPIC_AGENTS": "42"}), \
             patch("agents.messenger.send_telegram_admin", side_effect=lambda _t, cid, msg: sent_calls.append((cid, msg)) or True):
            sent = agent._maybe_send_morning_dm_alerts(ctx_open, "tok", "999", evening)

        self.assertTrue(sent)
        self.assertEqual(len(sent_calls), 1)
        self.assertEqual(sent_calls[0][0], "999")
        self.assertIn("22:00", sent_calls[0][1])
        self.assertIn("<b>3</b>", sent_calls[0][1])
        self.assertIn("Seguridad/Legal: <b>1</b>", sent_calls[0][1])

        # 2) Con 0 alertas: no envía ningún mensaje
        cur_zero = FakeCursor(
            fetchone_queue=[None, (0,)],
            fetchall_queue=[[]],
        )
        ctx_zero = AgentContext(agent_key="messenger", trigger_type="schedule", run_id=31, conn=FakeConnection(cur_zero), config={})
        with patch("agents.messenger.send_telegram_admin", return_value=True) as mock_zero:
            sent_zero = agent._maybe_send_morning_dm_alerts(ctx_zero, "tok", "999", evening)

        self.assertFalse(sent_zero)
        mock_zero.assert_not_called()

        # 3) Fuera de las 22:00-22:14: no actúa
        cur_late = FakeCursor()
        ctx_late = AgentContext(agent_key="messenger", trigger_type="schedule", run_id=32, conn=FakeConnection(cur_late), config={})
        with patch("agents.messenger.send_telegram_admin", return_value=True) as mock_late:
            self.assertFalse(agent._maybe_send_morning_dm_alerts(ctx_late, "tok", "999", datetime(2026, 12, 6, 8, 2, tzinfo=tz)))
        mock_late.assert_not_called()

    def test_resolve_pending_agent_events_cleans_not_needed_telegram_alerts(self):
        cursor = FakeCursor(
            fetchall_queue=[
                [
                    (313, json.dumps({"warn_count": 1}), "not_needed"),
                    (314, json.dumps({"source": "RemoteOK"}), "pending"),
                ]
            ]
        )
        conn = FakeConnection(cursor)
        with patch("agents.db.cleanup_resolved_telegram_messages", return_value=2) as mock_clean:
            resolved = resolve_pending_agent_events(
                conn,
                agent_key="watchdog_maintainer",
                event_types=("seo_monitor_warnings", "scraper_failing_2x"),
                include_telegram_notified=True,
            )

        self.assertEqual(resolved, 2)
        updates = [(sql, p) for sql, p in cursor.executed if "UPDATE agent_events SET review_status = %s" in sql]
        self.assertEqual(len(updates), 1)
        self.assertEqual(updates[0][1], ("approved", 314))
        mock_clean.assert_called_once_with(conn, [313, 314])

    def test_check_affiliate_links_skips_template_literals(self):
        agent = WatchdogAgent()
        seen_urls: list[str] = []

        class FakeResp:
            status_code = 200

        def fake_head(url, timeout=6.0):
            seen_urls.append(url)
            return FakeResp()

        with patch("agents.watchdog.is_safe_public_url", return_value=True), \
             patch("agents.watchdog.safe_http_head", side_effect=fake_head):
            broken = agent._check_affiliate_links()

        self.assertEqual(broken, [])
        self.assertGreater(len(seen_urls), 10)
        self.assertFalse(any("${" in u for u in seen_urls))


if __name__ == "__main__":
    unittest.main()
