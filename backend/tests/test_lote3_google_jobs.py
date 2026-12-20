"""Tests de regresión Lote 3 (Google Jobs: prioridad España, dead-link URL_DELETED y gone_jobs.map)."""

from __future__ import annotations

import os
import unittest
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]


class TestLote3GoogleJobs(unittest.TestCase):
    def test_index_new_jobs_prioritizes_spain_and_eur(self):
        src = (BACKEND_DIR / "index_new_jobs.py").read_text(encoding="utf-8")
        self.assertIn("espa[nñ]a|spain|madrid|barcelona", src)
        self.assertIn("UPPER(COALESCE(salary_currency, 'EUR')) = 'EUR'", src)
        self.assertIn("AND google_indexed_at IS NULL", src)

    def test_deactivate_expired_jobs_notifies_dead_links_and_exports_410_map(self):
        src = (BACKEND_DIR / "deactivate_expired_jobs.py").read_text(encoding="utf-8")
        self.assertIn("to_deactivate_dl", src)
        self.assertIn('"type": "URL_DELETED"', src)
        self.assertIn("submit_urls_to_indexnow(deactivated_dl_urls", src)
        self.assertIn("gone_jobs.map", src)


if __name__ == "__main__":
    unittest.main()
