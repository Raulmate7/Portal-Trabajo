import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

from logic.salary_parser import parse_salary, parse_salary_eur
from logic.classifier import classify_job
from logic.dedup import compute_dedup_hash, token_jaccard_similarity
from logic.tdm import is_scraping_allowed, truncate_snippet


class TestCoreBackendLogic(unittest.TestCase):
    def test_salary_parser_european_formats(self):
        self.assertEqual(parse_salary("45k - 55k €"), (45000, 55000, "EUR"))
        self.assertEqual(parse_salary("3.200,50€/mes"), (38400, 38400, "EUR"))
        self.assertEqual(parse_salary("45,5k€"), (45500, 45500, "EUR"))
        min_eur, max_eur, curr = parse_salary_eur("$100k")
        self.assertEqual(curr, "USD")
        self.assertEqual(min_eur, 92000)
        self.assertEqual(max_eur, 92000)

    def test_classifier_weighting_and_disambiguation(self):
        cat = classify_job(
            "Senior Backend Python Engineer",
            "Trabajarás en microservicios FastAPI y colaborarás con el equipo de Frontend React.",
        )
        self.assertEqual(cat, "Backend")
        self.assertEqual(classify_job("Platform Engineer / SRE", "Kubernetes AWS"), "Cloud & DevOps")

    def test_dedup_hash_consistency(self):
        h1 = compute_dedup_hash("Acme Tech S.L.", "Senior Python Developer (Remote)")
        h2 = compute_dedup_hash("Acme Inc.", "Senior Python Developer")
        self.assertEqual(h1, h2)
        self.assertGreater(token_jaccard_similarity("Senior Python Dev", "Senior Python Developer"), 0.4)

    def test_tdm_optout_headers(self):
        self.assertFalse(is_scraping_allowed("https://example.com", {"TDM-Reservation": "1"}))
        self.assertFalse(is_scraping_allowed("https://example.com", {"X-Robots-Tag": "noai"}))
        self.assertEqual(len(truncate_snippet("a " * 300, 100)), 100)

    def test_seo_regression_artifacts(self):
        repo_root = os.path.dirname(os.path.dirname(os.path.dirname(__file__)))
        with open(os.path.join(repo_root, "frontend", "app", "llms.txt", "route.ts"), "r", encoding="utf-8") as f:
            llms_txt = f.read()
        self.assertIn("Portal Trabajo IT España", llms_txt)
        self.assertIn("${BASE_URL}/sitemap.xml", llms_txt)
        self.assertNotIn("portalempleo-it.vercel.app", llms_txt)

        with open(os.path.join(repo_root, "frontend", "components", "CourseAffiliate.tsx"), "r", encoding="utf-8") as f:
            course_aff = f.read()
        self.assertNotIn("'@type': ['Course'", course_aff)

        with open(os.path.join(repo_root, "frontend", "lib", "schemas", "jobPosting.ts"), "r", encoding="utf-8") as f:
            job_schema = f.read()
        self.assertIn("applicantLocationRequirements", job_schema)
        self.assertIn("directApply", job_schema)

    def test_user_auth_and_email_optout_artifacts(self):
        repo_root = os.path.dirname(os.path.dirname(os.path.dirname(__file__)))
        required_files = [
            os.path.join(repo_root, "frontend", "lib", "userAuth.ts"),
            os.path.join(repo_root, "frontend", "lib", "emailSync.ts"),
            os.path.join(repo_root, "frontend", "app", "api", "auth", "register", "route.ts"),
            os.path.join(repo_root, "frontend", "app", "api", "auth", "login", "route.ts"),
            os.path.join(repo_root, "frontend", "app", "api", "auth", "logout", "route.ts"),
            os.path.join(repo_root, "frontend", "app", "api", "auth", "me", "route.ts"),
            os.path.join(repo_root, "frontend", "app", "(es)", "registro", "page.tsx"),
            os.path.join(repo_root, "frontend", "app", "(es)", "login", "page.tsx"),
            os.path.join(repo_root, "frontend", "app", "(es)", "recuperar-password", "page.tsx"),
        ]
        for path in required_files:
            self.assertTrue(os.path.exists(path), f"Falta archivo esperado: {path}")

        for mailer_rel in ("mailer.py", "send_custom_alerts.py", "send_instant_featured_alerts.py"):
            with open(os.path.join(repo_root, "backend", mailer_rel), "r", encoding="utf-8") as f:
                content = f.read()
            self.assertIn("email_notifications_enabled = FALSE", content, f"{mailer_rel} debe excluir opt-outs")

    def test_lote1f_deterministic_extractors_and_bilingual_dedup(self):
        from logic.classifier import (
            build_keyword_sql_filter,
            extract_skills,
            infer_seniority,
            match_keywords_boundary,
            normalize_city,
        )
        from logic.dedup import normalize_title_core

        skills = extract_skills("Senior Backend Python & React Engineer", "FastAPI PostgreSQL Docker AWS")
        self.assertIn("python", skills)
        self.assertIn("react", skills)
        self.assertIn("postgresql", skills)
        self.assertIn("docker", skills)
        self.assertEqual(infer_seniority("Cloud Security Analyst Senior", ""), "senior")
        self.assertEqual(infer_seniority("Becario Frontend React", ""), "junior")
        self.assertEqual(normalize_city("Madrid, España"), "madrid")
        self.assertEqual(normalize_city("Teletrabajo"), "remoto")

        # Deduplicación bilingüe ES/EN con stripping de modalidad/género y permutación
        self.assertEqual(
            normalize_title_core("Desarrollador Backend Python - Remoto H/M"),
            normalize_title_core("Backend Python Developer - Madrid/Remote"),
        )
        h_a = compute_dedup_hash("Acme SL", "Desarrollador Backend Python - Remoto (H/M)", "remote")
        h_b = compute_dedup_hash("Acme Tech", "Python Backend Developer - Remote", "remote")
        self.assertEqual(h_a, h_b)
        h_sr = compute_dedup_hash("Acme", "Senior Python Developer", "remote")
        h_jr = compute_dedup_hash("Acme", "Junior Python Developer", "remote")
        self.assertNotEqual(h_sr, h_jr)

        # Segmentación con límites de palabra sin falsos positivos (M07-033)
        self.assertFalse(match_keywords_boundary("Desarrollador Django y Google Cloud", ["Go"]))
        self.assertTrue(match_keywords_boundary("Backend Go Engineer", ["Go"]))
        self.assertFalse(match_keywords_boundary("Frontend JavaScript React", ["Java"]))
        self.assertTrue(match_keywords_boundary("Backend Java Spring Boot", ["Java"]))
        self.assertFalse(match_keywords_boundary("Madrid Spain Maintainer", ["AI"]))
        self.assertTrue(match_keywords_boundary("AI Engineer", ["AI"]))

        sql_clause, sql_params = build_keyword_sql_filter(["Go", "Java"], operator="OR")
        self.assertIn("REGEXP", sql_clause)
        self.assertIn("skills_json", sql_clause)
        self.assertGreaterEqual(len(sql_params), 4)

    def test_lote1f_indexing_and_insert_contracts(self):
        repo_root = os.path.dirname(os.path.dirname(os.path.dirname(__file__)))
        with open(os.path.join(repo_root, "backend/logic/job_ingestor.py"), encoding="utf-8") as fh:
            ing_src = fh.read()
        self.assertIn("skills_json", ing_src)
        self.assertIn("seniority_level", ing_src)
        self.assertIn("normalized_city", ing_src)

        for rel in ("backend/main.py", "backend/job_aggregator/pipelines.py", "backend/scraper_infoempleo.py"):
            with open(os.path.join(repo_root, rel), encoding="utf-8") as fh:
                src = fh.read()
            self.assertIn("insert_job_record", src)

        with open(os.path.join(repo_root, "backend/index_new_jobs.py"), encoding="utf-8") as fh:
            idx_src = fh.read()
        self.assertIn("AND google_indexed_at IS NULL", idx_src)
        self.assertNotIn("OR (google_indexed_at IS NULL", idx_src)

        with open(os.path.join(repo_root, "frontend/app/api/index-job/route.ts"), encoding="utf-8") as fh:
            api_src = fh.read()
        self.assertIn("process.env.NODE_ENV !== 'production'", api_src)


if __name__ == "__main__":
    unittest.main()
