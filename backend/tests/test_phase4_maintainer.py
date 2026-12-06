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
    _build_clean_sandbox_env,
    _build_sandbox_cmd,
    _consume_autofix_budget,
    _has_pending_autofix_event,
    _is_safe_scraper_relpath,
    _rollback_failed_mode_b_if_needed,
    _validate_patched_python,
    detect_failing_scrapers,
    execute_mode_a_postmortem,
    execute_mode_b_for_scraper,
    run_maintenance_cycle,
    run_sandbox_dryrun_and_tests,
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

        # SEC-2026-054: Bloqueo de escapes AST (importlib, builtins, getattr, open, dunder, httpx)
        for bad_snippet in (
            "import importlib\ndef get_himalayas_jobs():\n    return []\n",
            "import httpx\ndef get_himalayas_jobs():\n    return []\n",
            "def get_himalayas_jobs():\n    return getattr({}, 'x', [])\n",
            "def get_himalayas_jobs():\n    return open('/etc/passwd').read()\n",
            "def get_himalayas_jobs():\n    return ().__class__.__bases__\n",
        ):
            ok_bad, _ = _validate_patched_python(bad_snippet, "get_himalayas_jobs")
            self.assertFalse(ok_bad, f"Debió rechazar snippet peligroso: {bad_snippet}")

    def test_sandbox_env_strips_secrets_and_wraps_bwrap(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp_backend = Path(tmp) / "backend"
            tmp_backend.mkdir()
            with patch.dict(os.environ, {"GITHUB_AUTOFIX_PAT": "secret_pat", "TELEGRAM_TOKEN": "secret_tg", "MYSQL_PASSWORD": "secret_db"}):
                env = _build_clean_sandbox_env(tmp, tmp_backend)
            self.assertNotIn("GITHUB_AUTOFIX_PAT", env)
            self.assertNotIn("TELEGRAM_TOKEN", env)
            self.assertNotIn("MYSQL_PASSWORD", env)
            self.assertEqual(env["PYTHONPATH"], str(tmp_backend))

            with patch("agents.maintainer.shutil.which", return_value="/usr/bin/bwrap"):
                cmd, _ = _build_sandbox_cmd(["python3", "-c", "print(1)"], tmp, tmp_backend, "/usr/bin/python3", allow_network=False)
            self.assertEqual(cmd[0], "/usr/bin/bwrap")
            self.assertIn("--unshare-net", cmd)
            self.assertIn("--unshare-pid", cmd)

    def test_detect_failing_scrapers_requires_two_consecutive_failures(self):
        run1 = json.dumps({"sources_failed": {"Himalayas": "HTTP 500"}, "source_counts": {"Himalayas": 0, "RemoteOK": 12}})
        run2 = json.dumps({"sources_failed": {}, "source_counts": {"Himalayas": 0, "RemoteOK": 0}})
        cursor = FakeCursor(fetchall_queue=[[(run1,), (run2,)]])
        failing = detect_failing_scrapers(FakeConnection(cursor))
        names = [name for name, _ in failing]
        self.assertEqual(names, ["Himalayas"])

    def test_detect_failing_scrapers_ignores_healthy_filtered_empty_and_tdm_block(self):
        run1 = json.dumps({
            "sources_failed": {},
            "source_counts": {"RemoteOK": 0},
            "source_statuses": {"RemoteOK": "ok_filtered_empty"},
            "source_raw_counts": {"RemoteOK": 99},
        })
        run2 = json.dumps({
            "sources_failed": {},
            "source_counts": {"RemoteOK": 0},
            "source_statuses": {"RemoteOK": "blocked_tdm"},
            "source_raw_counts": {"RemoteOK": 0},
        })
        failing_ok = detect_failing_scrapers(FakeConnection(FakeCursor(fetchall_queue=[[(run1,), (run2,)]])))
        self.assertEqual(failing_ok, [])

        err1 = json.dumps({"sources_failed": {"RemoteOK": "empty_or_invalid_feed"}, "source_counts": {"RemoteOK": 0}})
        err2 = json.dumps({"sources_failed": {"RemoteOK": "HTTP 503"}, "source_counts": {"RemoteOK": 0}})
        failing_err = detect_failing_scrapers(FakeConnection(FakeCursor(fetchall_queue=[[(err1,), (err2,)]])))
        self.assertEqual(failing_err, [("RemoteOK", "HTTP 503")])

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
                 patch("agents.maintainer._open_github_autofix_pr", return_value="https://github.com/Raulmate7/Portal-Trabajo/pull/99"), \
                 patch("agents.llm_router.FreeLLMRouter.generate_structured", return_value=(patch_obj, SimpleNamespace(provider="groq", model="openai/gpt-oss-120b"))):
                # Caso 1: sandbox falla -> archivo intacto
                with patch("agents.maintainer.run_sandbox_dryrun_and_tests", return_value=(False, "count=0")):
                    ok_fail, info_fail = execute_mode_b_for_scraper(conn, "Himalayas", "0_items_2x")
                self.assertFalse(ok_fail)
                self.assertEqual(info_fail["reason"], "sandbox_failed")
                self.assertEqual(scraper_file.read_text(encoding="utf-8"), original)

                # Caso 2: sandbox supera --dry-run + pytest -> guarda candidato para revisión humana sin sobrescribir producción
                with patch("agents.maintainer.run_sandbox_dryrun_and_tests", return_value=(True, '{"count": 5}')):
                    ok_pass, info_pass = execute_mode_b_for_scraper(conn, "Himalayas", "0_items_2x")
                self.assertTrue(ok_pass)
                self.assertEqual(info_pass["mode"], "mode_b_proposal_ready")
                self.assertEqual(scraper_file.read_text(encoding="utf-8"), original)
                self.assertTrue(Path(info_pass["candidate_path"]).is_file())
                self.assertTrue(any(p and "mode_b_proposal_ready" in p for _, p in cursor.executed))

    def test_mode_b_auto_rollback_reverts_when_source_stays_broken(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            fake_backend = tmp_path / "backend"
            (fake_backend / "scrapers").mkdir(parents=True)
            scraper_file = fake_backend / "scrapers" / "himalayas.py"
            scraper_file.write_text("# patched bad code\n", encoding="utf-8")
            forensics_dir = tmp_path / "forensics"
            forensics_dir.mkdir(parents=True)
            backup_file = forensics_dir / "backup_himalayas.py"
            valid_backup = "def get_himalayas_jobs():\n    return []\n"
            backup_file.write_text(valid_backup, encoding="utf-8")

            det = json.dumps({"source": "Himalayas", "rel_path": "scrapers/himalayas.py", "backup_path": str(backup_file)})
            cursor = FakeCursor(fetchall_queue=[[(77, det)]])
            conn = FakeConnection(cursor)

            with patch.dict(os.environ, {"PORTAL_RUNTIME_DIR": str(tmp)}), \
                 patch("agents.maintainer.BACKEND_DIR", fake_backend):
                rolled = _rollback_failed_mode_b_if_needed(conn, {"Himalayas"})

            self.assertEqual(rolled, ["Himalayas"])
            self.assertEqual(scraper_file.read_text(encoding="utf-8"), valid_backup)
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

    def test_mode_b_sandbox_ignores_env_and_unreadable_bak_files(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            fake_backend = tmp_path / "backend"
            (fake_backend / "scrapers").mkdir(parents=True)
            env_file = fake_backend / ".env"
            env_file.write_text("MYSQL_PASSWORD=super_secret\n", encoding="utf-8")
            bak_file = fake_backend / ".env.bak.sec019"
            bak_file.write_text("OLD_SECRET=123\n", encoding="utf-8")
            os.chmod(bak_file, 0)

            seen_sandboxes: list[tuple[bool, bool]] = []

            def fake_subprocess_run(cmd, cwd=None, env=None, **_kwargs):
                if env and "PYTHONPATH" in env:
                    sb = Path(env["PYTHONPATH"])
                    seen_sandboxes.append(((sb / ".env").exists(), (sb / ".env.bak.sec019").exists()))
                return SimpleNamespace(returncode=0, stdout='{"count": 3}', stderr="")

            try:
                with patch("agents.maintainer.BACKEND_DIR", fake_backend), \
                     patch("agents.maintainer.REPO_ROOT", tmp_path), \
                     patch("agents.maintainer.shutil.which", return_value=None), \
                     patch.dict(os.environ, {"REQUIRE_BWRAP_SANDBOX": "false"}), \
                     patch("agents.maintainer.subprocess.run", side_effect=fake_subprocess_run):
                    ok, detail = run_sandbox_dryrun_and_tests(
                        "scrapers/himalayas.py",
                        "get_himalayas_jobs",
                        "def get_himalayas_jobs():\n    return [{'title': 'Dev', 'url_source': 'https://himalayas.app/1'}]\n",
                    )
            finally:
                os.chmod(bak_file, 0o600)

            self.assertTrue(ok, detail)
            self.assertEqual(seen_sandboxes, [(False, False), (False, False)])

    def test_run_maintenance_cycle_skips_when_pending_autofix_exists(self):
        cursor = FakeCursor(
            fetchall_queue=[
                [(json.dumps({"source": "WeWorkRemotely", "pr_url": "https://github.com/org/repo/pull/1"}),)],
            ]
        )
        conn = FakeConnection(cursor)
        self.assertTrue(_has_pending_autofix_event(conn, "WeWorkRemotely"))

        with patch("agents.maintainer.detect_failing_scrapers", return_value=[("WeWorkRemotely", "0_items_returned")]), \
             patch("agents.maintainer._rollback_failed_mode_b_if_needed", return_value=[]), \
             patch("agents.maintainer._has_pending_autofix_event", return_value=True), \
             patch("agents.maintainer.execute_mode_b_for_scraper") as mock_b, \
             patch("agents.maintainer.execute_mode_a_postmortem") as mock_a:
            summary = run_maintenance_cycle(FakeConnection(FakeCursor()), trigger_type="schedule")

        mock_b.assert_not_called()
        mock_a.assert_not_called()
        self.assertEqual(summary, {"mode_b_fixed": [], "mode_b_rolled_back": [], "mode_a_created": []})


if __name__ == "__main__":
    unittest.main()
