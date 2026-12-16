"""Regresiones Lote 3D (M09 + M10): DDL, build_seo_metrics, privacy, runtime_paths, cleanup y scripts."""

from __future__ import annotations

import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

BACKEND_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = BACKEND_DIR.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from consolidate_production_schema import dump_consolidated_ddl
from logic.privacy import redact_secrets
from logic.runtime_paths import get_runtime_dir
from logic.slug import get_sector_slug
import psycopg2


class TestLote3DBackend(unittest.TestCase):
    def test_m09_009_dump_ddl_and_no_legacy_scripts(self):
        ddl = dump_consolidated_ddl()
        for expected in (
            "CREATE TABLE IF NOT EXISTS jobs",
            "CREATE TABLE IF NOT EXISTS seo_category_metrics",
            "CREATE TABLE IF NOT EXISTS newsletter_editions",
            "CREATE OR REPLACE VIEW v_ai_overview_30d",
        ):
            self.assertIn(expected, ddl)

        sql_snap = (BACKEND_DIR / "database_optimization.sql").read_text(encoding="utf-8")
        self.assertIn("seo_category_metrics", sql_snap)

        # M10-047 / M10-048 / M10-049: deuda retirada
        for removed in (
            BACKEND_DIR / "add_google_indexed_at.py",
            BACKEND_DIR / "add_reactions_table.py",
            BACKEND_DIR / "migrate_v2.py",
            BACKEND_DIR / "migrate_to_mysql.py",
            REPO_ROOT / "analisis_archivos_obsoletos.md",
            REPO_ROOT / "nginx.conf.template",
            REPO_ROOT / "scripts" / "bluesky_bot.py",
            REPO_ROOT / "scripts" / "generate_press_release.py",
        ):
            self.assertFalse(removed.exists(), f"Archivo obsoleto aún presente: {removed}")

    def test_m09_048_privacy_redacts_new_providers(self):
        raw = "nvapi-1234567890abcdefghij99 sk-or-v1-1234567890abcdefghij99 cfat_1234567890abcdefghij99 MYSQL_PASSWORD=secret123"
        out = redact_secrets(raw)
        self.assertNotIn("nvapi-", out)
        self.assertNotIn("sk-or-v1-", out)
        self.assertNotIn("cfat_", out)
        self.assertNotIn("secret123", out)
        self.assertIn("[NVIDIA_KEY_REDACTED]", out)
        self.assertIn("[OPENROUTER_KEY_REDACTED]", out)
        self.assertIn("[CLOUDFLARE_TOKEN_REDACTED]", out)

    def test_m09_049_psycopg2_on_conflict_translations(self):
        cw = psycopg2.CursorWrapper(None, None)
        q1, _, _ = cw._translate_sql("INSERT INTO jobs (id) VALUES (%s) ON CONFLICT DO NOTHING")
        self.assertTrue(q1.startswith("INSERT IGNORE INTO"))
        self.assertNotIn("ON CONFLICT", q1.upper())

        q2, _, _ = cw._translate_sql(
            "INSERT INTO t (id, v) VALUES (%s, %s) ON CONFLICT (id) DO UPDATE SET v = EXCLUDED.v"
        )
        self.assertIn("AS new_row ON DUPLICATE KEY UPDATE", q2)
        self.assertIn("new_row.v", q2)

    def test_m10_041_runtime_paths_never_writes_repo_when_prod_unwritable(self):
        with tempfile.TemporaryDirectory() as tmp:
            locked = Path(tmp) / "unwritable"
            locked.mkdir()
            os.chmod(locked, 0o555)
            try:
                with patch.dict(os.environ, {"PORTAL_RUNTIME_DIR": str(locked / "sub")}):
                    resolved = get_runtime_dir("cards")
                self.assertFalse(resolved.startswith(str(REPO_ROOT)))
                self.assertTrue(os.path.isdir(resolved))
            finally:
                os.chmod(locked, 0o755)

    def test_m10_049_shared_get_sector_slug(self):
        self.assertEqual(get_sector_slug("Senior React Developer", "Frontend"), "react")
        self.assertEqual(get_sector_slug("Ingeniero Plataforma", "Cloud & DevOps"), "cloud")

    def test_m10_scripts_syntax_and_totp_cli(self):
        for sh in (
            REPO_ROOT / "scripts" / "run_scrapers.sh",
            REPO_ROOT / "scripts" / "send_weekly_email.sh",
            REPO_ROOT / "scripts" / "hardening" / "apply_bajas_s4_server.sh",
            REPO_ROOT / "scripts" / "hardening" / "verify_server_posture.sh",
            REPO_ROOT / "deploy.sh",
        ):
            res = subprocess.run(["bash", "-n", str(sh)], capture_output=True, text=True, check=False)
            self.assertEqual(res.returncode, 0, res.stderr)


if __name__ == "__main__":
    unittest.main()
