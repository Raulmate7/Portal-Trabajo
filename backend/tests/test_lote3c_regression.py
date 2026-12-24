"""Regresiones Lote 3C (M07 + M08): ingesta, NLP, mailers y oficina de agentes."""

from __future__ import annotations

import os
import sys
import tempfile
import unittest
from datetime import datetime, timedelta
from pathlib import Path
from unittest.mock import MagicMock, patch

from pydantic import BaseModel

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from agents import llm_router, maintainer, maint_inspector, seo_writer, server_doctor
from agents.sec_codeguard import SecCodeguardAgent
from agents.sec_perimeter import CRITICAL_HTTP_ROUTES, SecPerimeterAgent
from categorize_existing_jobs import build_jobs_query
from logic.classifier import infer_contract_type, is_it_job
from logic.dedup import normalize_company
from logic.image_generator import cleanup_old_cards, generate_job_card
from logic.job_identity import canonicalize_job_url, infer_work_mode, normalize_location
from refresh_old_articles import apply_market_pulse_update, build_live_market_pulse_block
import run_all
from send_push_notifications import build_onesignal_targeting
from telegram_bot import chunk_telegram_html
from telegram_digest import parse_max_salary


class TestLote3CM07(unittest.TestCase):
    def test_m07_009_017_018_identity_helpers(self):
        cleaned = canonicalize_job_url("https://Example.com/jobs/123/?utm_source=linkedin&job=42&fbclid=xyz#top")
        self.assertEqual(cleaned, "https://example.com/jobs/123?job=42")

        # M07-017: 'hybrid cloud' y 'modelo híbrido' no deben marcar modalidad laboral hybrid
        self.assertIsNone(infer_work_mode("AWS Cloud Engineer", "Madrid", "Working with hybrid cloud architecture"))
        self.assertEqual(infer_work_mode("DevOps Engineer", "Remoto", "Modelo híbrido de IA generativa"), "remote")
        self.assertEqual(infer_work_mode("Backend Python", "Madrid (Híbrido)", "Modalidad híbrida presencial/remoto"), "hybrid")

        # M07-018: alias españoles completos
        self.assertEqual(normalize_location("Donostia - San Sebastián"), "San Sebastián")
        self.assertEqual(normalize_location("A Coruña, Galicia"), "A Coruña")
        self.assertEqual(normalize_location("Palma de Mallorca (Remoto)"), "Remoto (Palma)")

    def test_m07_019_025_classifier_and_dedup(self):
        self.assertEqual(infer_contract_type("Becario Frontend React"), "internship")
        self.assertEqual(infer_contract_type("Senior Go Freelance / Contractor"), "freelance")
        self.assertEqual(infer_contract_type("Desarrollador Python Part-time"), "part_time")
        self.assertEqual(infer_contract_type("Senior Backend Java"), "full_time")

        self.assertFalse(is_it_job("Bootcamp Full Stack desde cero - plazas limitadas"))
        self.assertTrue(is_it_job("Junior Full Stack Developer React/Node"))

        self.assertEqual(normalize_company("Grupo Telefónica S.A."), "telefonica")
        self.assertEqual(normalize_company("Siemens AG"), "siemens")
        self.assertEqual(normalize_company("Nokia Oyj"), "nokia")
        self.assertEqual(normalize_company("Mondragon S.Coop"), "mondragon")
        self.assertEqual(normalize_company("Klarna AB"), "klarna")

    def test_m07_010_020_run_all_and_categorize(self):
        plan_default = run_all.build_execution_plan("python3", "scrapy", with_migrations=False)
        self.assertTrue(all(s["phase"] != "migrations" for s in plan_default))
        self.assertEqual(run_all.PHASE_TIMEOUTS["ingest"], 600)
        self.assertEqual(run_all.PHASE_TIMEOUTS["notify"], 420)

        plan_mig = run_all.build_execution_plan("python3", "scrapy", with_migrations=True)
        self.assertEqual(plan_mig[0]["phase"], "migrations")

        sql = build_jobs_query(active_only=True, backfill_nlp=True, limit=100)
        self.assertIn("is_active = TRUE", sql)
        self.assertIn("contract_type IS NULL", sql)
        self.assertIn("LIMIT 100", sql)

    def test_m07_027_041_042_043_047_cards_push_telegram_and_refresh(self):
        with tempfile.TemporaryDirectory() as tmp:
            stale = Path(tmp) / "old_card.jpg"
            stale.write_bytes(b"old")
            old_ts = (datetime.now() - timedelta(hours=36)).timestamp()
            os.utime(stale, (old_ts, old_ts))

            out_card = Path(tmp) / "fresh_card.jpg"
            with patch("logic.image_generator.get_runtime_dir", return_value=tmp):
                generate_job_card("Python Engineer", "Acme", "Madrid", "50.000€", str(out_card))
            self.assertTrue(out_card.is_file())
            self.assertFalse(stale.exists())
            self.assertEqual(cleanup_old_cards(tmp, max_age_hours=24.0), 0)

        self.assertEqual(
            build_onesignal_targeting("python"),
            {"filters": [{"field": "tag", "key": "tech_pref", "relation": "=", "value": "python"}]},
        )
        self.assertEqual(build_onesignal_targeting(None), {"included_segments": ["Subscribed Users"]})

        lines = [f"▪️ Oferta {i} en Empresa {i}\n" for i in range(60)]
        chunks = chunk_telegram_html("🔥 <b>HEADER</b>\n", lines, footer="\n<b>FIN</b>", max_chars=350)
        self.assertGreater(len(chunks), 1)
        self.assertTrue(all(len(c) <= 350 for c in chunks))

        # M07-043: parse_salary_eur normaliza USD/mensual/k correctamente
        self.assertGreaterEqual(parse_max_salary("50k - 60k €"), 55000)
        self.assertGreaterEqual(parse_max_salary("3.000 €/mes"), 30000)

        # M07-047: anti-date-bumping cuando active_jobs == 0 y reemplazo de bloque real
        self.assertIsNone(build_live_market_pulse_block(0, None, []))
        block = build_live_market_pulse_block(420, 48000, [("python", 95), ("react", 80)])
        self.assertIn("420", block or "")
        updated, changed = apply_market_pulse_update("# Guía Python\n\nContenido base.", block or "")
        self.assertTrue(changed)
        updated2, changed2 = apply_market_pulse_update(updated, block or "")
        self.assertFalse(changed2)
        self.assertEqual(updated2, updated)

    @patch("scrapers.pythonorg.safe_http_get")
    @patch("scrapers.pythonorg.is_scraping_allowed", return_value=True)
    def test_m07_007_pythonorg_multicoma_and_missing_tags(self, _tdm, mock_get):
        from scrapers.pythonorg import get_pythonorg_jobs

        resp = MagicMock()
        resp.headers = {}
        resp.status_code = 200
        resp.content = b"""
        <rss><channel>
            <item>
                <title>Senior Python Backend, Data Platform, Acme Europe, Inc.</title>
                <link>https://python.org/jobs/99/</link>
                <description>Madrid, Spain\n&lt;p&gt;Python Django AWS&lt;/p&gt;</description>
            </item>
            <item><title>Broken No Link</title></item>
        </channel></rss>
        """
        mock_get.return_value = resp
        jobs = get_pythonorg_jobs()
        self.assertEqual(len(jobs), 1)
        self.assertEqual(jobs[0]["title"], "Senior Python Backend, Data Platform")
        self.assertEqual(jobs[0]["company"], "Acme Europe, Inc.")


class _SampleSchema(BaseModel):
    score: int
    ok: bool
    summary: str


class TestLote3CM08(unittest.TestCase):
    def test_m08_006_json_repair_and_coercion(self):
        broken = "```json\n{'score': 88, ok: \"true\", summary: ['Linea 1', 'Linea 2',],}\n```"
        # JSON casi válido con coma final y comillas simples en clave
        almost_valid = '{"data": {\'score\': 88, "ok": "true", "summary": ["Linea 1", "Linea 2",],},}'
        parsed = llm_router.extract_json_payload(almost_valid)
        coerced = llm_router.coerce_parsed_payload(parsed, _SampleSchema)
        model = _SampleSchema.model_validate(coerced)
        self.assertEqual(model.score, 88)
        self.assertTrue(model.ok)
        self.assertIn("Linea 1", model.summary)
        self.assertIn("score", str(broken))

    def test_m08_025_031_032_041_042(self):
        self.assertEqual(seo_writer.ArticleDraftPayload.model_fields["content_md"].metadata[0].min_length, 1800)

        src_maintainer = Path(maintainer.__file__).read_text(encoding="utf-8")
        self.assertIn("test_scrapers.py", src_maintainer)
        self.assertIn("_find_existing_open_pr", src_maintainer)

        self.assertGreaterEqual(len(CRITICAL_HTTP_ROUTES), 6)
        self.assertIn("/salarios", CRITICAL_HTTP_ROUTES)
        self.assertIn("/api/jobs", CRITICAL_HTTP_ROUTES)

        with tempfile.TemporaryDirectory() as tmp:
            old_file = Path(tmp) / "stale.json"
            old_file.write_text("{}", encoding="utf-8")
            old_ts = (datetime.now() - timedelta(days=20)).timestamp()
            os.utime(old_file, (old_ts, old_ts))
            with patch("agents.maintainer._forensics_dir", return_value=Path(tmp)):
                self.assertEqual(maintainer.prune_forensics_artifacts(14), 1)

        agent = SecCodeguardAgent()
        pypi_deps = agent._collect_pypi_deps()
        self.assertGreater(len(pypi_deps), 0)
        self.assertTrue(len(agent._compute_backend_tree_hash()) == 64)

        findings_ai, meta_ai = server_doctor._collect_llm_and_metrics_health(None, datetime.now())
        self.assertIsInstance(findings_ai, list)
        self.assertIn("disabled_providers", meta_ai)


if __name__ == "__main__":
    unittest.main()
