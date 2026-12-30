import json
import os
import sys
import unittest
from datetime import datetime, timezone
from unittest.mock import MagicMock

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from index_new_jobs import _indexing_priority
from logic.dedup import compute_dedup_hash, compute_dedup_hash_loose
from logic.google_indexing_queue import (
    DAILY_QUOTA_LIMIT,
    drain_indexing_queue,
    enqueue_indexing_url,
    get_pacific_date_str,
    is_queueable_job_url,
)
from logic.job_ingestor import merge_duplicate_source
from scripts.validate_jobposting_jsonld import validate_html_page


class Phase2IndexingAndDedupTests(unittest.TestCase):
    def test_pacific_date_and_forbidden_sources(self):
        # 2026-12-31 02:00 UTC es aún 2026-12-30 18:00 en America/Los_Angeles
        dt_utc = datetime(2026, 12, 31, 2, 0, tzinfo=timezone.utc)
        self.assertEqual(get_pacific_date_str(dt_utc), "2026-12-30")
        self.assertEqual(DAILY_QUOTA_LIMIT, 200)
        self.assertTrue(is_queueable_job_url("https://portalempleoit.com/job/dev-123", source_key="ats_boards"))
        self.assertFalse(is_queueable_job_url("https://portalempleoit.com/job/dev-123", source_key="himalayas"))
        self.assertFalse(is_queueable_job_url("https://portalempleoit.com/job/dev-123", source_key="remotive"))
        self.assertFalse(is_queueable_job_url("https://portalempleoit.com/salarios", source_key="direct"))
        self.assertEqual(_indexing_priority("Madrid, España", 45000, False), 2)
        self.assertEqual(_indexing_priority("Remoto (Mundial)", None, False), 3)

    def test_enqueue_and_drain_priority_and_quota_stop(self):
        conn = MagicMock()
        cur = MagicMock()
        conn.cursor.return_value.__enter__.return_value = cur

        # No duplicado -> inserta
        cur.fetchone.return_value = None
        ok = enqueue_indexing_url(
            conn,
            "https://portalempleoit.com/job/python-madrid-1",
            "URL_DELETED",
            priority=1,
            job_id="1",
            source_key="tecnoempleo",
        )
        self.assertTrue(ok)

        # Drain con cuota restante=199 -> procesa en orden, corta en 429
        cur.fetchone.return_value = (199,)
        cur.fetchall.return_value = [
            (1, "1", "https://portalempleoit.com/job/dead-1", "URL_DELETED"),
            (2, "2", "https://portalempleoit.com/job/new-es-2", "URL_UPDATED"),
            (3, "3", "https://portalempleoit.com/job/rest-3", "URL_UPDATED"),
        ]

        r_ok = MagicMock(status_code=200, headers={"content-type": "application/json"})
        r_ok.json.return_value = {"success": True}
        r_429 = MagicMock(status_code=429, headers={"content-type": "application/json"})
        r_429.json.return_value = {"skippedReason": "quota_exhausted"}

        calls = []

        def fake_post(url, json=None, headers=None, timeout=10):
            calls.append(json)
            return r_ok if len(calls) == 1 else r_429

        stats = drain_indexing_queue(conn, "http://127.0.0.1:3000/api/index-job", "secret_1234567890", post_fn=fake_post)
        self.assertEqual(stats["sent"], 1)
        self.assertEqual(stats["stopped_quota"], 1)
        self.assertEqual(calls[0]["type"], "URL_DELETED")
        self.assertEqual(len(calls), 2)

    def test_dedup_hash_loose_and_merge_fills_missing_salary(self):
        self.assertNotEqual(
            compute_dedup_hash("Acme SL", "Senior Python Developer", "remote"),
            compute_dedup_hash("Acme SL", "Senior Python Developer", "hybrid"),
        )
        self.assertEqual(
            compute_dedup_hash_loose("Acme SL", "Senior Python Developer"),
            compute_dedup_hash_loose("Acme", "Desarrollador Python Senior"),
        )

        cursor = MagicMock()
        cursor.fetchone.return_value = ("https://source-a.example/job/1", None, None, None)
        merged = merge_duplicate_source(
            cursor,
            "job-1",
            {
                "url_source": "https://source-b.example/job/1",
                "source_key": "ats_boards",
                "salary": "45.000 - 55.000 EUR",
                "salary_min": 45000,
                "salary_max": 55000,
                "salary_currency": "EUR",
            },
        )
        self.assertTrue(merged)
        sql, params = cursor.execute.call_args_list[-1][0]
        self.assertIn("alt_sources_json = %s", sql)
        self.assertIn("salary_min = %s", sql)
        alts = json.loads(params[0])
        self.assertEqual(alts[0]["source_key"], "ats_boards")
        self.assertEqual(params[2], 45000)

    def test_jobposting_validator_detects_bad_listing_and_accepts_clean_detail(self):
        good_job = {
            "@context": "https://schema.org",
            "@type": "JobPosting",
            "title": "Senior Python Developer",
            "description": "<p>Desarrollo backend en España.</p>",
            "datePosted": "2026-12-28T10:00:00Z",
            "validThrough": "2027-02-11T10:00:00Z",
            "directApply": False,
            "hiringOrganization": {"@type": "Organization", "name": "Acme"},
            "jobLocationType": "TELECOMMUTE",
            "applicantLocationRequirements": {"@type": "Country", "name": "ES"},
        }
        good_html = f'<script type="application/ld+json">{json.dumps(good_job)}</script>'
        self.assertEqual(validate_html_page("/job/test-1", good_html, expect_jobposting=True), [])
        self.assertTrue(validate_html_page("/trabajos/python", good_html, expect_jobposting=False))

        bad_job = dict(good_job, description="<p>Salario: Ver en oferta.</p>")
        bad_html = f'<script type="application/ld+json">{json.dumps(bad_job)}</script>'
        errs = validate_html_page("/job/test-2", bad_html, expect_jobposting=True)
        self.assertTrue(any("salary_placeholder_in_description" in e for e in errs))


if __name__ == "__main__":
    unittest.main()
