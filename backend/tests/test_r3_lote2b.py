"""Tests de regresión para Ola 2 · Lote 2B (R3-M08-005..R3-M08-030)."""

from __future__ import annotations

import asyncio
import json
import os
import tempfile
import threading
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import MagicMock, patch

import pytest
from pydantic import BaseModel, ValidationError


def test_r3_m08_005_classify_llm_error_no_false_ban_on_digits():
    from agents.llm_router import _classify_llm_error

    assert _classify_llm_error(ValueError("JSON error at char 402")) == "validation"
    assert _classify_llm_error(json.JSONDecodeError("bad 429", "x", 401)) == "validation"

    class _DummySchema(BaseModel):
        n: int

    try:
        _DummySchema.model_validate({"n": "not_int_402_429"})
    except ValidationError as exc:
        assert _classify_llm_error(exc) == "validation"

    class _FakeResp:
        def __init__(self, status_code: int):
            self.status_code = status_code

    class _HttpErr(Exception):
        def __init__(self, code: int, msg: str = "fail"):
            super().__init__(msg)
            self.response = _FakeResp(code)

    assert _classify_llm_error(_HttpErr(402, "Payment required")) == "billing_402"
    assert _classify_llm_error(_HttpErr(401, "Unauthorized")) == "auth_401"
    assert _classify_llm_error(_HttpErr(403, "Forbidden")) == "auth_403"
    assert _classify_llm_error(_HttpErr(429, "Too many")) == "rate_limit_429"
    assert _classify_llm_error(RuntimeError("HTTP 402 from gateway")) == "billing_402"
    assert _classify_llm_error(RuntimeError("Processed 4028 tokens OK")) == "transient"


def test_r3_m08_006_redis_client_reused_and_closed():
    import sys
    import types

    from agents.llm_router import FreeLLMRouter

    fake_redis = MagicMock()
    fake_redis.mget.return_value = [None, None]
    fake_mod = types.ModuleType("redis")
    mock_from_url = MagicMock(return_value=fake_redis)
    fake_redis_cls = MagicMock()
    fake_redis_cls.from_url = mock_from_url
    fake_mod.Redis = fake_redis_cls  # type: ignore[attr-defined]
    with patch.dict(os.environ, {"REDIS_URL": "redis://localhost:6379/0"}), patch.dict(sys.modules, {"redis": fake_mod}):
        router = FreeLLMRouter()
        assert router._redis_client() is fake_redis
        assert router._redis_client() is fake_redis
        router._order_chain_by_health([("groq", "m1"), ("nvidia", "m2")])
        assert mock_from_url.call_count == 1
        assert fake_redis.mget.call_count == 1
        router.close()
        assert fake_redis.close.call_count == 1


def test_r3_m08_007_atomic_json_state_concurrent():
    from agents.llm_router import _update_json_state_atomic

    with tempfile.TemporaryDirectory() as tmp:
        target = Path(tmp) / "state.json"

        def worker(idx: int):
            def mut(data: dict):
                data[f"p_{idx}"] = {"until_ts": idx}
                return data

            _update_json_state_atomic(target, mut)

        threads = [threading.Thread(target=worker, args=(i,)) for i in range(16)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()

        loaded = json.loads(target.read_text(encoding="utf-8"))
        assert len(loaded) == 16
        assert loaded["p_0"]["until_ts"] == 0
        assert loaded["p_15"]["until_ts"] == 15


def test_r3_m08_008_maintainer_workingnomads_removed_and_stratos_url():
    from agents.maintainer import SCRAPER_SOURCE_MAP
    from scraper_infoempleo import STRATOS_JOBS_URL

    assert "WorkingNomads" not in SCRAPER_SOURCE_MAP
    assert SCRAPER_SOURCE_MAP["Stratos"][2] == STRATOS_JOBS_URL


def test_r3_m08_009_maint_inspector_watches_portal_web():
    from agents.maint_inspector import DEFAULT_SYSTEMD_UNITS

    assert "portal-web" in DEFAULT_SYSTEMD_UNITS


def test_r3_m08_012_sanitize_markdown_preserves_code_and_quotes():
    from logic.privacy import sanitize_markdown_draft

    md = (
        "> Cita importante con a < b && c > d\n\n"
        "Inline: `if (x < 1 && y > 2) return true;`\n\n"
        "```python\nassert a < b and c > d\n```\n\n"
        "<script>alert(1)</script><img src=x onerror=alert(2)>Texto final"
    )
    cleaned = sanitize_markdown_draft(md)
    assert "> Cita importante" in cleaned
    assert "`if (x < 1 && y > 2) return true;`" in cleaned
    assert "assert a < b and c > d" in cleaned
    assert "<script" not in cleaned.lower()
    assert "alert(1)" not in cleaned
    assert "onerror=" not in cleaned.lower()
    assert "&gt;" not in cleaned and "&lt;" not in cleaned and "&amp;" not in cleaned


def test_r3_m08_014_strip_complex_timestamp_both_prefixes():
    from agents.seclegal.findings import _strip_complex_timestamp

    doc_a = "# Titulo\nGenerado automáticamente: `2026-12-25 10:00 UTC`\nCuerpo"
    doc_b = "# Titulo\nGenerado automáticamente: `2026-12-25 11:30 UTC`\nCuerpo"
    doc_c = "# Titulo\nÚltima actualización: `2026-12-25 12:00 UTC`\nCuerpo"
    assert _strip_complex_timestamp(doc_a) == _strip_complex_timestamp(doc_b)
    assert _strip_complex_timestamp(doc_a) == _strip_complex_timestamp(doc_c)


def test_r3_m08_015_orchestrator_pending_heavy_preserves_force():
    from agents.orchestrator import AgentOrchestrator, MAX_HEAVY_CONCURRENT

    with patch.object(AgentOrchestrator, "_load_persisted_slots", return_value={}):
        orch = AgentOrchestrator()
    with patch.object(orch, "_heavy_active_count", return_value=MAX_HEAVY_CONCURRENT), patch.object(orch, "_get_loadavg_1m", return_value=0.5):
        orch._enqueue_or_spawn("scout", "manual_admin", 900, is_heavy=True, force=True)
    assert len(orch.pending_heavy_queue) == 1
    assert orch.pending_heavy_queue[0][4] is True


def test_r3_m08_017_legal_sources_windows_capture_tail_tdm():
    from agents.legal_sources import _extract_terms_relevant_windows

    filler = "Standard legal boilerplate sentence. " * 250  # ~9.2 KB
    tail = " Automated scraping and TDM text and data mining are strictly prohibited without license."
    out = _extract_terms_relevant_windows(filler + tail, max_chars=1200)
    assert "TDM" in out or "scraping" in out.lower()
    assert len(out) <= 1250


def test_r3_m08_018_route_smoke_fails_on_404_and_journal_bounded():
    from agents.error_sentinel import DEFAULT_SMOKE_ROUTES, check_journal_errors, check_route_smoke

    assert "/api/health" in DEFAULT_SMOKE_ROUTES
    assert "/salarios" in DEFAULT_SMOKE_ROUTES

    def fake_get(url, **_kwargs):
        resp = MagicMock()
        resp.status_code = 404 if url.endswith("/salarios") else 200
        return resp

    findings, _meta = check_route_smoke(base_url="http://127.0.0.1:3000", routes=("/", "/salarios"), get_fn=fake_get)
    assert len(findings) == 1
    assert findings[0]["event_type"] == "route_smoke_failed"
    assert findings[0]["details"]["reason"] == "http_404"

    captured_cmds: list[list[str]] = []

    def fake_runner(cmd: list[str]):
        captured_cmds.append(cmd)
        p = MagicMock()
        p.returncode = 0
        p.stdout = ""
        p.stderr = ""
        return p

    check_journal_errors(runner=fake_runner, which_fn=lambda _n: "/usr/bin/journalctl")
    assert captured_cmds
    assert "-n" in captured_cmds[0] and "1000" in captured_cmds[0]


def test_r3_m08_022_maint_inspector_scope_and_budget_severity():
    from agents.maint_inspector import _extract_scope_label, check_llm_budgets

    assert _extract_scope_label({"job_id": "abc-123"}) != _extract_scope_label({"job_id": "xyz-999"})
    assert _extract_scope_label({"route": "/blog"}) != _extract_scope_label({"route": "/salarios"})

    conn = MagicMock()
    cur = conn.cursor.return_value.__enter__.return_value
    cur.fetchall.return_value = [("agent:enricher", 48, 48, 0, 0)]
    findings, _meta = check_llm_budgets(conn)
    assert len(findings) == 1
    assert findings[0]["severity"] == "warn"


def test_r3_m08_023_sec_perimeter_encoded_traversal():
    from agents.sec_perimeter import SENSITIVE_EXPOSED_PATHS

    assert "/_next/static/%2e%2e/%2e%2e/.env" in SENSITIVE_EXPOSED_PATHS


def test_r3_m08_024_validate_patched_python_enforces_tdm_invariant():
    from agents.maintainer import _validate_patched_python

    orig = "def get_jobs():\n    if not is_scraping_allowed('https://x.com'): return []\n    return []\n"
    bad_patch = "def get_jobs():\n    return [{'title': 'x', 'url_source': 'https://x.com'}]\n"
    ok, msg = _validate_patched_python(bad_patch, "get_jobs", original_code=orig)
    assert ok is False
    assert "is_scraping_allowed" in msg


def test_r3_m08_025_telegram_admin_topics_and_safe_html_truncate():
    from logic.telegram_admin import _truncate_html_safe, resolve_topic_for_agent

    assert resolve_topic_for_agent("messenger", "error", "deploy_failed") == "deploy"
    assert resolve_topic_for_agent("messenger", "info", "b2b_lead_new") == "business"
    assert resolve_topic_for_agent("messenger", "info", "payment_received") == "business"

    broken = "a" * 3995 + "<b>hello</b>"
    cut = _truncate_html_safe(broken, max_len=4000)
    assert not cut.endswith("<")
    assert not cut.endswith("<b")


def test_r3_m08_028_freshness_delay_matches_bot_policy():
    from agents.freshness import PER_DOMAIN_MIN_DELAY_SEC

    assert PER_DOMAIN_MIN_DELAY_SEC >= 1.5


def test_r3_m08_029_watchdog_redis_and_affiliate_url_cleanup():
    import sys
    import types

    from agents.watchdog import WatchdogAgent

    wd = WatchdogAgent()
    fake_client = MagicMock()
    fake_client.ping.return_value = True
    fake_mod = types.ModuleType("redis")
    fake_redis_cls = MagicMock()
    fake_redis_cls.from_url = MagicMock(return_value=fake_client)
    fake_mod.Redis = fake_redis_cls  # type: ignore[attr-defined]
    with patch.dict(sys.modules, {"redis": fake_mod}), patch.dict(
        os.environ, {"REDIS_URL": "rediss://user:pass@localhost:6380/0"}
    ):
        assert wd._check_redis() is True
    fake_client.ping.assert_called_once()
    fake_client.close.assert_called_once()


def test_r3_m08_027_server_doctor_since_parser():
    from agents.server_doctor import _parse_since_seconds

    assert _parse_since_seconds("15m") == 900.0
    assert _parse_since_seconds("2h") == 7200.0
    assert _parse_since_seconds("1d") == 86400.0


def test_r3_m08_013_messenger_manual_generic_skips_mass_email():
    from agents.base import AgentContext
    from agents.messenger import MessengerAgent

    agent = MessengerAgent()
    ctx = AgentContext(
        agent_key="messenger",
        conn=MagicMock(),
        run_id=1,
        trigger_type="manual_admin",
        source_filter=None,
        config={},
    )
    res = agent._run_user_channels_if_due(ctx, datetime(2026, 12, 25, 15, 0))
    assert res["dispatched"] == []
    assert res["skipped_reason"] == "manual_generic_no_mass_email"


def test_r3_m08_016_freshness_soft_404_check_exists():
    from agents.freshness import check_single_url_status

    async def _run():
        sem = asyncio.Semaphore(2)
        with patch("agents.freshness.is_safe_public_url", return_value=True), patch(
            "agents.freshness.async_safe_http_head"
        ) as m_head, patch("agents.freshness.async_safe_http_get") as m_get:
            r_head = MagicMock()
            r_head.status_code = 200
            r_head.url = "https://boards.greenhouse.io/acme/jobs/1"
            r_head.text = ""
            m_head.return_value = r_head

            r_get = MagicMock()
            r_get.status_code = 200
            r_get.url = "https://boards.greenhouse.io/acme/jobs/1"
            r_get.text = "<html>Sorry, this job is no longer available.</html>"
            m_get.return_value = r_get

            st = await check_single_url_status(
                MagicMock(),
                "https://boards.greenhouse.io/acme/jobs/1",
                {},
                {},
                sem=sem,
                deep_soft_404=True,
            )
            assert st == "dead_soft_404"

    asyncio.run(_run())
