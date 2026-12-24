import unittest
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]


class TestR3Lote1C(unittest.TestCase):
    def test_streak_reminder_enabled_column_and_query(self):
        schema_src = (BACKEND_DIR / "consolidate_production_schema.py").read_text(encoding="utf-8")
        self.assertIn("streak_reminder_enabled", schema_src)

        ddl_src = (BACKEND_DIR / "database_optimization.sql").read_text(encoding="utf-8")
        self.assertIn("streak_reminder_enabled", ddl_src)

        streak_src = (BACKEND_DIR / "send_streak_reminder.py").read_text(encoding="utf-8")
        self.assertIn("s.streak_reminder_enabled = TRUE", streak_src)


if __name__ == "__main__":
    unittest.main()
