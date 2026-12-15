import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

from pydantic import BaseModel

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

from agents.base import AgentContext, BaseAgentRunner
from agents.db import _extract_event_scope
from agents.error_sentinel import check_app_logs, check_journal_errors
from agents.freshness import _is_soft_404_response
from agents.llm_router import (
    FreeLLMRouter,
    OPENAI_COMPAT_PROVIDERS,
    PROFILE_FAST_STRUCTURED,
)
from agents.maintainer import SCRAPER_SOURCE_MAP, _is_safe_scraper_relpath
from agents.messenger import MessengerAgent
from agents.quality_gate import classify_free_job_checks, deterministic_article_checks
from logic.job_identity import extract_language_and_visa, is_recent_pubdate
from logic.salary_parser import parse_salary_eur
from logic.slug import get_job_slug
from logic.sources_registry import resolve_source_key


class _SampleOut(BaseModel):
    ok: bool


class _FakeCur:
    def __init__(self, fetchone_queue=None, fetchall_queue=None):
        self.fetchone_queue = list(fetchone_queue or [])
        self.fetchall_queue = list(fetchall_queue or [])
        self.executed = []
        self.rowcount = 1
        self.lastrowid = 10

    def execute(self, sql, params=None):
        self.executed.append((" ".join(sql.split()), params))

    def fetchone(self):
        return self.fetchone_queue.pop(0) if self.fetchone_queue else None

    def fetchall(self):
        return self.fetchall_queue.pop(0) if self.fetchall_queue else []

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return False


class _FakeConn:
    def __init__(self, cur):
        self._cur = cur

    def cursor(self):
        return self._cur

    def commit(self):
        pass


class TestLote2DRegression(unittest.TestCase):
    def test_m07_slug_salary_sources_and_identity(self):
        slug = get_job_slug("99", "C++ & C# Backend Architect " + ("x" * 150), company="Acme & Co", location="Madrid")
        prefix, job_id = slug.rsplit("-", 1)
        self.assertEqual(job_id, "99")
        self.assertLessEqual(len(prefix), 120)
        self.assertIn("cpp", prefix)
        self.assertIn("csharp", prefix)

        s_chf = parse_salary_eur("95.000 - 110.000 CHF")
        self.assertIsNotNone(s_chf[0])
        self.assertGreater(s_chf[0], 95000)

        s_week = parse_salary_eur("1.200 €/semana")
        self.assertEqual(s_week[:2], (62400, 62400))

        self.assertEqual(resolve_source_key("WeWorkRemotely"), "wwr")
        lang, visa = extract_language_and_visa("English required B2, visa sponsorship available")
        self.assertIn("en", (lang or "").lower())
        self.assertTrue(visa)
        self.assertFalse(is_recent_pubdate("2020-01-01", max_days=30))

    def test_m08_extract_event_scope_and_touch_lock(self):
        self.assertEqual(_extract_event_scope({"slug": "guia-python"}), "slug:guia-python")
        self.assertEqual(_extract_event_scope({"route": "/salarios"}), "route:/salarios")
        self.assertEqual(_extract_event_scope({"package": "httpx"}), "package:httpx")

        cur = _FakeCur()
        ctx = AgentContext(
            agent_key="scout",
            trigger_type="schedule",
            run_id=7,
            conn=_FakeConn(cur),
            _lock_token="tok123",
            _lock_ttl_seconds=900,
        )
        self.assertTrue(ctx.touch_lock())
        self.assertTrue(any("DATE_ADD(NOW(), INTERVAL %s SECOND)" in s for s, _ in cur.executed))

    def test_m08_llm_router_json_schema_and_auth_cooldown(self):
        self.assertTrue(OPENAI_COMPAT_PROVIDERS["groq"]["supports_json_schema"])
        self.assertTrue(OPENAI_COMPAT_PROVIDERS["cerebras"]["supports_json_schema"])
        self.assertTrue(OPENAI_COMPAT_PROVIDERS["mistral"]["supports_json_schema"])

        cur = _FakeCur()
        router = FreeLLMRouter(conn=_FakeConn(cur), agent_key="enricher")
        with tempfile.TemporaryDirectory() as tmpdir:
            with patch.dict(os.environ, {"PORTAL_RUNTIME_DIR": tmpdir, "GROQ_API_KEY": "gsk_test"}):
                router._handle_auth_failure("groq", 401, "Invalid API key")
                self.assertTrue(router._is_provider_in_cooldown("groq"))
                self.assertTrue(any(p and "llm_auth_error" in p for _, p in cur.executed))

    def test_m08_error_sentinel_traceback_and_journal_cursor(self):
        with tempfile.TemporaryDirectory() as tmp:
            log_path = Path(tmp) / "err.log"
            log_path.write_text(
                "\n".join(
                    [
                        "Traceback (most recent call last):",
                        '  File "app.py", line 10, in run',
                        "    fail()",
                        "RuntimeError: broken_pipe",
                    ]
                )
                + "\n",
                encoding="utf-8",
            )
            findings, meta = check_app_logs([log_path], state={"logs": {}}, min_spike_count=5)
            self.assertEqual(meta["total_error_lines"], 1)
            self.assertEqual(len(findings), 1)
            self.assertIn("RuntimeError: broken_pipe", findings[0]["details"]["samples"][0])

        state: dict = {}
        seen_cmds: list[list[str]] = []

        def fake_runner(cmd):
            seen_cmds.append(cmd)
            out = json.dumps({"__CURSOR": "s=abc123", "_SYSTEMD_UNIT": "portal-web.service", "MESSAGE": "Err"})
            return subprocess.CompletedProcess(cmd, 0, stdout=out + "\n", stderr="")

        check_journal_errors(state=state, runner=fake_runner, which_fn=lambda _: "/usr/bin/journalctl")
        self.assertEqual(state.get("journal_cursor"), "s=abc123")
        check_journal_errors(state=state, runner=fake_runner, which_fn=lambda _: "/usr/bin/journalctl")
        self.assertIn("--after-cursor", seen_cmds[1])

    def test_m08_freshness_soft_404_and_quality_gate(self):
        resp_soft = SimpleNamespace(url="https://example.com/jobs/1", text="<html><body>Sorry, this job is no longer available.</body></html>")
        self.assertTrue(_is_soft_404_response(resp_soft))

        with patch("agents.quality_gate.is_safe_public_url", return_value=True), \
             patch("agents.quality_gate.safe_http_head", return_value=SimpleNamespace(status_code=200)):
            state, _ = classify_free_job_checks("Senior Dev", "Backend Python", "https://empresa.es/jobs/1", "")
        self.assertEqual(state, "ok")

        cur = _FakeCur(fetchall_queue=[[("python",)], []])
        ok, info = deterministic_article_checks(
            _FakeConn(cur),
            "news_post",
            "slug-test",
            "Titulo test",
            " ".join(["palabra"] * 400) + " [/salarios](/salarios)",
        )
        self.assertTrue(ok)
        self.assertEqual(info["faq_count"], 0)
        self.assertFalse(info["has_ai_act_notice"])

    def test_m08_maintainer_stratos_and_messenger_commands(self):
        self.assertIn("Stratos", SCRAPER_SOURCE_MAP)
        self.assertTrue(_is_safe_scraper_relpath("scraper_infoempleo.py"))

        cur = _FakeCur(
            fetchall_queue=[
                [("llm:groq", 5, 800, 1000, 450000)],
                [("job-1", "Dev", "Acme")],
                [(12, "scout", "warn", "Timeout")],
            ]
        )
        ctx = AgentContext(agent_key="messenger", trigger_type="schedule", run_id=1, conn=_FakeConn(cur), config={"telegram_update_offset": 1})
        agent = MessengerAgent()
        replies = []
        updates = {
            "ok": True,
            "result": [
                {"update_id": 2, "message": {"from": {"id": 999}, "chat": {"id": 999}, "text": "/help"}},
                {"update_id": 3, "message": {"from": {"id": 999}, "chat": {"id": 999}, "text": "/budgets"}},
                {"update_id": 4, "message": {"from": {"id": 999}, "chat": {"id": 999}, "text": "/quarantine"}},
                {"update_id": 5, "callback_query": {"id": "cb1", "from": {"id": 999}, "data": "cb_resume:scout"}},
            ],
        }
        with patch("agents.messenger.requests.get", return_value=SimpleNamespace(json=lambda: updates)), \
             patch("agents.messenger.requests.post", return_value=SimpleNamespace(status_code=200)), \
             patch("agents.messenger.send_telegram_admin", side_effect=lambda _t, _cid, msg, **_kw: replies.append(msg) or True):
            handled = agent._process_admin_commands(ctx, "tok", "999")
        self.assertEqual(handled, 4)
        self.assertIn("/diagnostico", replies[0])
        self.assertIn("llm:groq".replace("llm:", ""), replies[1])
        self.assertIn("Ofertas en cuarentena", replies[2])
        self.assertIn("scout", replies[3])


if __name__ == "__main__":
    unittest.main()
