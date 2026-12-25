import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

from agents import metrics_rollup
from logic import runtime_paths
import psycopg2 as pg_shim


class TestR3Lote4C(unittest.TestCase):
    def test_flush_redis_job_impressions_preserves_key_and_rolls_back_on_db_error(self):
        commands = []

        def fake_redis(_url, cmd):
            commands.append(cmd)
            op = cmd[0]
            if op == "SCAN":
                return ["0", ["analytics:job_impressions:flushing:100"]]
            if op == "RENAME":
                raise RuntimeError("ERR no such key")
            if op == "HGETALL":
                return ["42", "5"]
            return "OK"

        conn = MagicMock()
        cur = MagicMock()
        cur.executemany.side_effect = RuntimeError("MySQL deadlock")
        conn.cursor.return_value.__enter__.return_value = cur

        with patch.dict(os.environ, {"REDIS_URL": "redis://localhost:6379/0"}), patch(
            "agents.metrics_rollup._redis_exec", side_effect=fake_redis
        ):
            flushed = metrics_rollup.flush_redis_job_impressions(conn)

        self.assertEqual(flushed, 0)
        conn.rollback.assert_called_once()
        self.assertFalse(any(c[0] == "DEL" for c in commands))

    def test_psycopg2_executemany_escapes_literal_percent(self):
        raw_cursor = MagicMock()
        cur = pg_shim.CursorWrapper(raw_cursor, MagicMock())
        cur.executemany("UPDATE jobs SET a = %s WHERE title LIKE '%go%'", [("x",)])
        called_sql = raw_cursor.executemany.call_args.args[0]
        self.assertIn("%%go%%", called_sql)
        self.assertIn("%s", called_sql)

    def test_runtime_paths_private_tmp_rejects_symlink(self):
        with tempfile.TemporaryDirectory() as td:
            link_path = Path(td) / f"portal_empleo_runtime_{os.getuid()}"
            target = Path(td) / "real"
            target.mkdir()
            link_path.symlink_to(target)
            with self.assertRaises(RuntimeError):
                runtime_paths._ensure_private_tmp_dir(link_path)


if __name__ == "__main__":
    unittest.main()
