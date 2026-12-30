"""Tests de regresión para Lote 1 SEO (build_seo_metrics reloj MySQL + updated_at explícito)."""

from __future__ import annotations

import sys
import unittest
from datetime import datetime
from pathlib import Path
from unittest.mock import MagicMock, patch

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import build_seo_metrics


class TestBuildSeoMetricsClock(unittest.TestCase):
    def test_get_db_now_prefers_mysql_clock_over_local(self):
        mysql_utc = datetime(2026, 12, 20, 12, 0, 0)
        cur = MagicMock()
        cur.fetchone.return_value = (mysql_utc,)

        result = build_seo_metrics._get_db_now(cur)
        cur.execute.assert_called_once_with("SELECT NOW()")
        self.assertEqual(result, mysql_utc)

    def test_build_metrics_updates_updated_at_and_uses_db_clock(self):
        mysql_utc = datetime(2026, 12, 20, 12, 0, 0)
        sample_job = (
            "11111111-1111-1111-1111-111111111111",
            "Senior Python Developer",
            "Acme Corp",
            "Madrid, España",
            "Backend",
            "50000€",
            50000,
            60000,
            "EUR",
            "remote",
            1,
            datetime(2026, 12, 19, 10, 0, 0),
            "Python Django API",
            "madrid",
            "senior",
            None,
            None,
            "tecnoempleo",
            "full_time",
            "spain_eu_remote",
            50000,
            60000,
            "2026-12-30",
        )

        executed: list[tuple[str, object]] = []
        executemany_sqls: list[str] = []

        class FakeCursor:
            def __init__(self):
                self._last = None

            def execute(self, sql, params=None):
                executed.append((sql, params))
                if sql.strip().upper() == "SELECT NOW()":
                    self._last = (mysql_utc,)
                else:
                    self._last = None

            def fetchone(self):
                return self._last

            def fetchall(self):
                return [sample_job]

            def executemany(self, sql, rows):
                executemany_sqls.append(sql)

            def close(self):
                pass

        class FakeConn:
            def cursor(self):
                return FakeCursor()

            def commit(self):
                pass

            def close(self):
                pass

        with patch.object(build_seo_metrics, "get_db_connection", return_value=FakeConn()), patch(
            "logic.revalidate.trigger_revalidate", return_value=True
        ):
            build_seo_metrics.build_metrics()

        upsert_sql = "\n".join(executemany_sqls)
        self.assertIn("updated_at = NOW()", upsert_sql)

        reset_calls = [
            (sql, params)
            for sql, params in executed
            if "UPDATE seo_category_metrics SET active_count = 0" in sql
        ]
        self.assertEqual(len(reset_calls), 1)
        self.assertEqual(reset_calls[0][1], (mysql_utc,))


if __name__ == "__main__":
    unittest.main()
