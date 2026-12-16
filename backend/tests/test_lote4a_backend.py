"""Tests de regresión para Lote 4A-3 (M07-008, M07-031, M08-015, M08-034)."""

from __future__ import annotations

from datetime import datetime, timezone
import io
from contextlib import redirect_stdout
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import MagicMock, patch

from agents.base import AgentContext
from agents.cli import AGENT_REGISTRY_MAP, main as cli_main
from agents.maint_inspector import check_runtime_dir
from agents.metrics_rollup import MetricsRollupAgent
import logic.translator as translator_mod
from logic.translator import GoogleTranslator, translate_text_strict
from scrapers.ats_boards import get_ats_board_jobs, parse_ats_board_jobs


class _DummyCursor:
    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return False

    def execute(self, *_args, **_kwargs):
        return None


class _DummyConn:
    def cursor(self):
        return _DummyCursor()

    def commit(self):
        return None


class TestLote4ABackend(unittest.TestCase):
    def test_m07_008_ats_boards_greenhouse_lever_ashby_and_tdm(self):
        now_iso = datetime.now(timezone.utc).isoformat()
        now_ms = int(datetime.now(timezone.utc).timestamp() * 1000)

        gh_payload = {
            "jobs": [
                {
                    "title": "Senior Backend Python Engineer",
                    "location": {"name": "Barcelona, Spain"},
                    "absolute_url": "https://boards.greenhouse.io/travelperk/jobs/101",
                    "content": "<p>Build distributed APIs in Python &amp; Kubernetes. Contact jobs@travelperk.com</p>",
                    "updated_at": now_iso,
                },
                {
                    "title": "Account Executive",
                    "location": {"name": "New York, USA"},
                    "absolute_url": "https://boards.greenhouse.io/travelperk/jobs/102",
                    "content": "<p>Enterprise SaaS sales in US</p>",
                    "updated_at": now_iso,
                },
            ]
        }
        lever_payload = [
            {
                "text": "Staff Site Reliability Engineer",
                "categories": {"location": "Madrid, Spain"},
                "workplaceType": "hybrid",
                "hostedUrl": "https://jobs.lever.co/cabify/abc-1",
                "descriptionPlain": "Kubernetes, Terraform y GCP a escala global.",
                "createdAt": now_ms,
            },
            {
                "text": "Office Manager",
                "categories": {"location": "Madrid, Spain"},
                "hostedUrl": "https://jobs.lever.co/cabify/abc-2",
                "descriptionPlain": "Gestión administrativa de oficina.",
                "createdAt": now_ms,
            },
        ]
        ashby_payload = {
            "jobs": [
                {
                    "title": "Frontend React TypeScript Developer",
                    "location": "Remote - EMEA",
                    "isRemote": True,
                    "jobUrl": "https://jobs.ashbyhq.com/holded/role-1",
                    "descriptionPlain": "TypeScript, React, Next.js product architecture.",
                    "publishedAt": now_iso,
                }
            ]
        }

        gh_jobs = parse_ats_board_jobs({"ats": "greenhouse", "slug": "travelperk", "company": "TravelPerk"}, gh_payload)
        lever_jobs = parse_ats_board_jobs({"ats": "lever", "slug": "cabify", "company": "Cabify"}, lever_payload)
        ashby_jobs = parse_ats_board_jobs({"ats": "ashby", "slug": "holded", "company": "Holded"}, ashby_payload)

        self.assertEqual(len(gh_jobs), 1)
        self.assertEqual(gh_jobs[0]["source_key"], "ats_boards")
        self.assertTrue(gh_jobs[0]["description_snippet"].startswith("[Fuente: TravelPerk Careers] "))
        self.assertLessEqual(len(gh_jobs[0]["description_snippet"]), 240)
        self.assertNotIn("jobs@travelperk.com", gh_jobs[0]["description_snippet"])

        self.assertEqual(len(lever_jobs), 1)
        self.assertEqual(lever_jobs[0]["company"], "Cabify")
        self.assertTrue(lever_jobs[0]["description_snippet"].startswith("[Fuente: Cabify Careers] "))

        self.assertEqual(len(ashby_jobs), 1)
        self.assertEqual(ashby_jobs[0]["company"], "Holded")

        # TDM bloqueado devuelve lista vacía sin realizar descarga
        with patch("scrapers.ats_boards.is_scraping_allowed", return_value=False):
            blocked = get_ats_board_jobs([{"ats": "greenhouse", "slug": "travelperk", "company": "TravelPerk"}])
        self.assertEqual(blocked, [])

    def test_m07_031_google_translator_session_reuse_and_html_unescape(self):
        s1 = GoogleTranslator._get_session()
        s2 = GoogleTranslator._get_session()
        self.assertIs(s1, s2)

        translator_mod._CONSECUTIVE_FAILURES = 0
        translator_mod._CIRCUIT_OPEN_UNTIL = 0.0

        mock_session = MagicMock()
        seen_inputs: list[str] = []
        mock_resp = MagicMock()
        mock_resp.status_code = 200
        mock_resp.text = '<div class="result-container">Desarrollador Backend &amp; Datos</div>'

        def fake_get(_url, params=None, **_kwargs):
            seen_inputs.append((params or {}).get("q", ""))
            return mock_resp

        mock_session.get.side_effect = fake_get

        with patch.object(translator_mod, "_read_translation_cache", return_value=None), \
             patch.object(translator_mod, "_write_translation_cache"), \
             patch.object(GoogleTranslator, "_get_session", return_value=mock_session):
            out = translate_text_strict("Backend   &amp;  Data   Engineer&#39;s")

        self.assertEqual(seen_inputs[0], "PROTTECH23X0ZZ & Data Engineer's")
        self.assertIsNotNone(out)

    def test_m08_015_cli_list_without_fase3_and_metrics_rollup_agent(self):
        self.assertIs(AGENT_REGISTRY_MAP.get("metrics_rollup"), MetricsRollupAgent)
        buf = io.StringIO()
        with redirect_stdout(buf):
            rc = cli_main(["--list"])
        output = buf.getvalue()
        self.assertEqual(rc, 0)
        self.assertNotIn("planificado (Fase 3)", output)
        self.assertIn("metrics_rollup: activo (MetricsRollupAgent)", output)

        ctx = AgentContext(agent_key="metrics_rollup", trigger_type="schedule", run_id=99, conn=_DummyConn())
        with patch("agents.metrics_rollup.flush_redis_job_impressions", return_value=4), \
             patch("agents.metrics_rollup.rollup_daily_analytics", return_value={"pages_rows": 3, "sources_rows": 2, "searches_rows": 1}), \
             patch("agents.metrics_rollup.export_ai_snapshot", return_value={"overview_30d": {"total_views": 100}}):
            res = MetricsRollupAgent().execute(ctx)

        self.assertEqual(res.status, "success")
        self.assertEqual(res.items_processed, 6)
        self.assertEqual(res.metrics["flushed_redis_job_impressions"], 4)

    def test_m08_034_check_runtime_dir_breaks_down_by_subdir_mb(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            base = Path(tmpdir)
            (base / "forensics").mkdir()
            (base / "metrics").mkdir()
            (base / "forensics" / "dump.bin").write_bytes(b"x" * (2 * 1024 * 1024))
            (base / "metrics" / "snap.bin").write_bytes(b"y" * (1 * 1024 * 1024))

            findings, meta = check_runtime_dir(runtime_dir=base, max_gb=0.001)

        self.assertEqual(meta["by_subdir_mb"], {"forensics": 2.0, "metrics": 1.0})
        self.assertEqual(len(findings), 1)
        self.assertEqual(findings[0]["event_type"], "runtime_dir_bloat")
        self.assertEqual(findings[0]["details"]["by_subdir_mb"], {"forensics": 2.0, "metrics": 1.0})


if __name__ == "__main__":
    unittest.main()
