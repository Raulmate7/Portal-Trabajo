import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

from agents.maintainer import (
    ScraperPatchPayload,
    _consume_autofix_budget,
    _is_safe_scraper_relpath,
    _rollback_failed_mode_b_if_needed,
    _validate_patched_python,
    detect_failing_scrapers,
    execute_mode_a_postmortem,
    execute_mode_b_for_scraper,
    run_maintenance_cycle,
)
from agents.orchestrator import AgentOrchestrator


class FakeCursor:
    def __init__(self, fetchone_queue=None, fetchall_queue=None, rowcount_queue=None):
        self.fetchone_queue = list(fetchone_queue or [])
        self.fetchall_queue = list(fetchall_queue or [])
        self.rowcount_queue = list(rowcount_queue or [])
        self.executed: list[tuple[str, object]] = []
        self.rowcount = 1

    def execute(self, sql, params=None):
        self.executed.append((" ".join(sql.split()), params))
        if self.rowcount_queue:
            self.rowcount = self.rowcount_queue.pop(0)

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

    def cursor(self):
        return self._cursor

    def close(self):
        pass


class TestPhase4Maintainer(unittest.TestCase):
    def test_scraper_scope_and_ast_safety(self):
        self.assertTrue(_is_safe_scraper_relpath("scrapers/himalayas.py"))
        self.assertFalse(_is_safe_scraper_relpath("agents/base.py"))
        self.assertFalse(_is_safe_scraper_relpath("../frontend/app/page.tsx"))

        ok, _ = _validate_patched_python("def get_himalayas_jobs():\n    return []\n", "get_himalayas_jobs")
        self.assertTrue(ok)

        bad_imp, msg = _validate_patched_python("import subprocess\ndef get_himalayas_jobs():\n    return []\n", "get_himalayas_jobs")
        self.assertFalse(bad_imp)
        self.assertIn("Import prohibido", msg)

        bad_eval, msg2 = _validate_patched_python("def get_himalayas_jobs():\n    return eval('[]')\n", "get_himalayas_jobs")
        self.assertFalse(bad_eval)
        self.assertIn("eval", msg2)

    def test_detect_failing_scrapers_requires_two_consecutive_failures(self):
        run1 = json.dumps({"sources_failed": {"Himalayas": "HTTP 500"}, "source_counts": {"Himalayas": 0, "RemoteOK": 12}})
        run2 = json.dumps({"sources_failed": {}, "source_counts": {"Himalayas": 0, "RemoteOK": 0}})
        cursor = FakeCursor(fetchall_queue=[[(run1,), (run2,)]])
        failing = detect_failing_scrapers(FakeConnection(cursor))
        names = [name for name, _ in failing]
        self.assertEqual(names, ["Himalayas"])

    def test_autofix_budget_enforces_max_two_per_day(self):
        cursor = FakeCursor(fetchone_queue=[(2, 2)])
        conn = FakeConnection(cursor)
        self.assertFalse(_consume_autofix_budget(conn, "himalayas"))

        cursor2 = FakeCursor(fetchone_queue=[(2, 1)])
        conn2 = FakeConnection(cursor2)
        self.assertTrue(_consume_autofix_budget(conn2, "himalayas"))
        self.assertTrue(any("used_runs = used_runs + 1" in s for s, _ in cursor2.executed))

    def test_mode_b_dryrun_rejects_bad_patch_and_applies_validated_patch(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            fake_backend = tmp_path / "backend"
            (fake_backend / "scrapers").mkdir(parents=True)
            scraper_file = fake_backend / "scrapers" / "himalayas.py"
            original = "def get_himalayas_jobs():\n    return []\n"
            scraper_file.write_text(original, encoding="utf-8")

            cursor = FakeCursor()
            conn = FakeConnection(cursor)
            patch_obj = ScraperPatchPayload(diagnosis="Selector actualizado", patched_code="def get_himalayas_jobs():\n    return [{'title': 'Dev', 'url_source': 'https://himalayas.app/1'}]\n")

            with patch.dict(os.environ, {"PORTAL_RUNTIME_DIR": str(tmp_path / "runtime")}), \
                 patch("agents.maintainer.BACKEND_DIR", fake_backend), \
                 patch("agents.maintainer._capture_scraper_sample", return_value="HTTP 200\n{}"), \
                 patch("agents.llm_router.FreeLLMRouter.generate_structured", return_value=(patch_obj, SimpleNamespace(provider="groq", model="openai/gpt-oss-120b"))):
                # Caso 1: sandbox falla -> archivo intacto
                with patch("agents.maintainer.run_sandbox_dryrun_and_tests", return_value=(False, "count=0")):
                    ok_fail, info_fail = execute_mode_b_for_scraper(conn, "Himalayas", "0_items_2x")
                self.assertFalse(ok_fail)
                self.assertEqual(info_fail["reason"], "sandbox_failed")
                self.assertEqual(scraper_file.read_text(encoding="utf-8"), original)

                # Caso 2: sandbox supera --dry-run + pytest -> aplica y guarda backup
                with patch("agents.maintainer.run_sandbox_dryrun_and_tests", return_value=(True, '{"count": 5}')):
                    ok_pass, info_pass = execute_mode_b_for_scraper(conn, "Himalayas", "0_items_2x")
                self.assertTrue(ok_pass)
                self.assertIn("url_source", scraper_file.read_text(encoding="utf-8"))
                self.assertTrue(Path(info_pass["backup_path"]).is_file())

    def test_mode_b_auto_rollback_reverts_when_source_stays_broken(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            fake_backend = tmp_path / "backend"
            (fake_backend / "scrapers").mkdir(parents=True)
            scraper_file = fake_backend / "scrapers" / "himalayas.py"
            scraper_file.write_text("# patched bad code\n", encoding="utf-8")
            backup_file = tmp_path / "backup_himalayas.py"
            backup_file.write_text("# original clean code\n", encoding="utf-8")

            det = json.dumps({"source": "Himalayas", "rel_path": "scrapers/himalayas.py", "backup_path": str(backup_file)})
            cursor = FakeCursor(fetchall_queue=[[(77, det)]])
            conn = FakeConnection(cursor)

            with patch("agents.maintainer.BACKEND_DIR", fake_backend):
                rolled = _rollback_failed_mode_b_if_needed(conn, {"Himalayas"})

            self.assertEqual(rolled, ["Himalayas"])
            self.assertEqual(scraper_file.read_text(encoding="utf-8"), "# original clean code\n")
            self.assertTrue(any(p and "mode_b_auto_rollback" in p for _, p in cursor.executed))

    def test_mode_a_creates_postmortem_and_opens_pr(self):
        with tempfile.TemporaryDirectory() as tmp:
            cursor = FakeCursor()
            conn = FakeConnection(cursor)
            with patch.dict(os.environ, {"PORTAL_RUNTIME_DIR": str(tmp)}), \
                 patch("agents.llm_router.FreeLLMRouter.generate_structured", return_value=(None, SimpleNamespace())), \
                 patch("agents.maintainer._open_github_autofix_pr", return_value="https://github.com/Raulmate7/Portal-Trabajo/pull/42"):
                info = execute_mode_a_postmortem(conn, "seo_writer", "Timeout repetido", "traceback line 1")

            self.assertEqual(info["pr_url"], "https://github.com/Raulmate7/Portal-Trabajo/pull/42")
            pm_text = Path(info["postmortem_path"]).read_text(encoding="utf-8")
            self.assertIn("# Post-Mortem: Incidencia en `seo_writer`", pm_text)
            self.assertTrue(any(p and "mode_a_pr_opened" in p for _, p in cursor.executed))

    def test_orchestrator_polls_manual_run_requests(self):
        cursor = FakeCursor(fetchall_queue=[[(501, "enricher")]], rowcount_queue=[1, 1])
        conn = FakeConnection(cursor)
        orch = AgentOrchestrator()
        with patch("agents.orchestrator.get_agents_db_connection", return_value=conn), \
             patch.object(orch, "_spawn") as mock_spawn:
            orch._poll_manual_requests()

        mock_spawn.assert_called_once_with("enricher", "manual_admin", 600)
        self.assertTrue(any("UPDATE agent_events SET review_status = 'approved'" in s for s, _ in cursor.executed))


if __name__ == "__main__":
    unittest.main()
