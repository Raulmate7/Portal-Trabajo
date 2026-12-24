"""Tests de regresión para Ola 2 · Lote 2A (M07 P1-P3)."""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from logic.classifier import extract_skills, infer_seniority, is_eligible_eu_location, is_it_job
from logic.dedup import normalize_title_core
from logic.email_transport import html_to_plain_text
from logic.job_identity import canonicalize_job_url
from logic.job_ingestor import build_prepared_job_record
from logic.scraper_http import ScraperHttpClient, _get_header_ci, _parse_retry_after
from logic.social_sanitize import notify_admin_auth_error, truncate_for_platform
from logic.sources_registry import is_ingestion_allowed
from logic.subscriber_filters import matches_min_salary_pref, parse_subscriber_keywords
from logic.translator import _looks_spanish
from unittest.mock import patch


class TestR3Lote2A(unittest.TestCase):
    def test_m07_005_classifier_precision(self):
        self.assertNotIn("go", extract_skills("Marketing Manager on the go to market team"))
        self.assertIn("go", extract_skills("Senior Go Developer (Golang)"))
        self.assertNotIn("qa-engineer", extract_skills("Desarrollador software de calidad"))
        self.assertIn("qa-engineer", extract_skills("Ingeniero de Calidad de Software"))
        self.assertFalse(is_it_job("IT Recruiter (Java/Python)"))
        self.assertFalse(is_it_job("Sales Representative - Kubernetes"))
        self.assertEqual(infer_seniority("Junior Developer", "Reporting to the Tech Lead"), "junior")

    def test_m07_006_eu_location_de_and_worldwide_veto(self):
        self.assertTrue(is_eligible_eu_location("Berlin, DE", "Backend Engineer", "Remote from Europe"))
        self.assertFalse(
            is_eligible_eu_location("Remote, Worldwide", "Software Engineer", "Must be located in the US")
        )
        self.assertFalse(
            is_eligible_eu_location("Remote", "Engineer", "Ireland only")
        )

    def test_m07_007_dedup_preserves_tech_parens_and_sorts_query(self):
        self.assertNotEqual(
            normalize_title_core("Senior Backend Engineer (Python)"),
            normalize_title_core("Senior Backend Engineer (Java)"),
        )
        self.assertEqual(
            normalize_title_core("Senior Node.js Developer"),
            normalize_title_core("Senior NodeJS Developer"),
        )
        self.assertEqual(
            canonicalize_job_url("https://example.com/job?b=2&a=1"),
            canonicalize_job_url("https://example.com/job?a=1&b=2"),
        )

    def test_m07_008_scraper_http_retry_after_and_ssrf_no_circuit(self):
        self.assertEqual(_get_header_ci({"retry-after": "12"}, "Retry-After"), "12")
        self.assertEqual(_parse_retry_after("15"), 15.0)
        client = ScraperHttpClient("test_ssrf", max_failures=1, max_retries=2)
        with self.assertRaises(ValueError):
            client.get("http://169.254.169.254/", http_get=lambda *_a, **_k: (_ for _ in ()).throw(ValueError("SSRF")))
        self.assertEqual(client.consecutive_failures, 0)
        self.assertFalse(client.circuit_open)

    def test_m07_012_subscriber_filters(self):
        kws, op = parse_subscriber_keywords("python, react", '{"keywords":["python","fastapi"],"operator":"and"}')
        self.assertEqual((kws, op), (["python", "fastapi"], "AND"))
        self.assertTrue(matches_min_salary_pref(45000, 60000, 50000))
        self.assertFalse(matches_min_salary_pref(30000, 40000, 50000))
        self.assertFalse(matches_min_salary_pref(None, None, 50000))

    def test_m07_013_looks_spanish_ignores_spain_location(self):
        self.assertFalse(_looks_spanish("Senior Backend Developer — Madrid, España (remoto)"))
        self.assertTrue(_looks_spanish("Desarrollador Backend con experiencia en Python"))

    def test_m07_019_workingnomads_blocked_fail_closed(self):
        self.assertFalse(is_ingestion_allowed("workingnomads"))
        rec = build_prepared_job_record(
            {
                "title": "Senior Python Engineer",
                "company": "Acme",
                "location": "Remote, Europe",
                "url_source": "https://workingnomads.com/jobs/123",
                "source_key": "workingnomads",
            },
            "workingnomads",
            url_check_fn=lambda _u: True,
        )
        self.assertIsNone(rec)

    def test_m07_025_redact_secrets_and_plain_text_strips_title(self):
        with patch("logic.social_sanitize.notify_telegram_topic") as mock_notify:
            notify_admin_auth_error("TestSvc", 401, "Bearer sk-secret1234567890abcdef")
            sent_msg = mock_notify.call_args[0][1]
            self.assertNotIn("sk-secret1234567890abcdef", sent_msg)
        plain = html_to_plain_text("<html><head><title>Duplicate Subject</title></head><body><p>Hello world</p></body></html>")
        self.assertNotIn("Duplicate Subject", plain)
        self.assertIn("Hello world", plain)
        self.assertLessEqual(len(truncate_for_platform("a" * 500, 280)), 280)


if __name__ == "__main__":
    unittest.main()
