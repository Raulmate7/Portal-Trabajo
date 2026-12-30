import os
import sys
import unittest
from unittest.mock import MagicMock, patch

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from logic.job_ingestor import build_prepared_job_record
from logic.slug import _compact_location_for_slug, get_job_slug
from scrapers import himalayas
from scripts.cleanup_ver_en_oferta_salaries import (
    apply_placeholder_salary_cleanup,
    find_placeholder_salary_rows,
)


class Phase1SlugAndSalaryTests(unittest.TestCase):
    def test_slug_truncation_and_no_country_dump(self):
        job_id = "529ce2d5-ee3e-4865-8a64-907709d68061"
        long_loc = (
            "Remoto (Anguilla, Antigua and Barbuda, Argentina, Aruba, Bahamas, "
            "Barbados, Belize, Bermuda, Bolivia, Brazil, Chile, Colombia)"
        )
        slug = get_job_slug(
            job_id,
            "Ingeniero de Software Senior Fullstack React Node.js",
            location=long_loc,
            company="ThriveCart Technologies Inc",
        )
        self.assertTrue(slug.endswith(f"-{job_id}"))
        prefix = slug[: -(len(job_id) + 1)]
        self.assertLessEqual(len(prefix), 70)
        for bad in ("anguilla", "antigua", "barbuda", "bahamas"):
            self.assertNotIn(bad, prefix)
        self.assertIn("remoto", prefix)
        self.assertEqual(_compact_location_for_slug("Remoto (Spain, France, Germany)"), "remoto-espana")
        self.assertEqual(_compact_location_for_slug("Remoto (Madrid, España)"), "remoto-madrid")
        self.assertEqual(_compact_location_for_slug("Barcelona, España (Híbrido)"), "barcelona")

    def test_job_ingestor_normalizes_ver_en_oferta_to_consultar(self):
        for placeholder in ("Ver en oferta", "ver salario", "No especificado", "A convenir", "N/A"):
            rec = build_prepared_job_record(
                {
                    "title": "Senior Python Developer",
                    "company": "Acme Corp",
                    "location": "Madrid",
                    "salary": placeholder,
                    "description_snippet": "Desarrollo backend con Python y FastAPI.",
                    "url_source": "https://example.com/jobs/python-1",
                    "source_key": "direct",
                },
                "direct",
                url_check_fn=lambda _u: True,
            )
            self.assertIsNotNone(rec)
            self.assertEqual(rec["salary"], "Consultar")

    def test_himalayas_compacts_location_and_salary_placeholder(self):
        fake_resp = MagicMock()
        fake_resp.status_code = 200
        fake_resp.headers = {}
        fake_resp.raise_for_status = lambda: None
        fake_resp.json.return_value = {
            "jobs": [
                {
                    "title": "Senior Software Engineer",
                    "companyName": "ThriveCart",
                    "locationRestrictions": [
                        "Spain",
                        "France",
                        "Germany",
                        "Italy",
                        "Portugal",
                    ],
                    "applicationLink": "https://himalayas.app/jobs/123",
                    "pubDate": "2026-12-29T10:00:00Z",
                    "description": "<p>Build backend systems with Python.</p>",
                    "categories": ["Software Engineering"],
                }
            ]
        }
        with patch.object(himalayas, "is_scraping_allowed", return_value=True), patch.object(
            himalayas._HTTP_CLIENT, "get", return_value=fake_resp
        ), patch.object(himalayas, "is_recent_pubdate", return_value=True):
            jobs = himalayas.get_himalayas_jobs()

        self.assertEqual(len(jobs), 1)
        self.assertEqual(jobs[0]["location"], "Remoto (España / UE)")
        self.assertEqual(jobs[0]["salary"], "Consultar")

    def test_cleanup_script_uses_parameterized_placeholders(self):
        cursor = MagicMock()
        cursor.fetchone.return_value = (12,)
        cursor.rowcount = 12
        self.assertEqual(find_placeholder_salary_rows(cursor), 12)
        self.assertEqual(apply_placeholder_salary_cleanup(cursor), 12)
        sql_update, params_update = cursor.execute.call_args_list[-1][0]
        self.assertIn("SET salary = 'Consultar'", sql_update)
        self.assertIn("ver en oferta", params_update)


if __name__ == "__main__":
    unittest.main()
