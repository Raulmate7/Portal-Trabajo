"""Regresión de paridad SEO: company_slug en ingestión y backfill en build_seo_metrics."""

from __future__ import annotations

import pathlib
import sys
from unittest.mock import MagicMock

BACKEND_DIR = pathlib.Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from logic.job_ingestor import build_prepared_job_record, insert_job_record
from logic.slug import slugify


def test_build_and_insert_job_record_populates_company_slug():
    record = build_prepared_job_record(
        {
            "title": "Senior Python Engineer &amp; Architect",
            "company": "R1 RCM &amp; BeyondTrust!",
            "location": "Remoto España",
            "salary": "60000 - 70000 EUR",
            "description_snippet": "Python FastAPI AWS",
            "url_source": "https://example.com/jobs/123",
        },
        source_name="GetOnBoard",
        url_check_fn=lambda _: True,
    )
    assert record is not None
    assert record["title"] == "Senior Python Engineer & Architect"
    assert record["company"] == "R1 RCM & BeyondTrust!"
    assert record["company_slug"] == "r1-rcm-beyondtrust"

    cur = MagicMock()
    insert_job_record(cur, record)
    sql, params = cur.execute.call_args[0]
    assert "company_slug" in sql
    assert "r1-rcm-beyondtrust" in params


def test_slugify_decodes_html_entities_consistently():
    assert slugify("Senior Fullstack (Next.js &amp; Springboot)") == slugify(
        "Senior Fullstack (Next.js & Springboot)"
    )
    assert "amp" not in slugify("R&amp;D &amp;amp; AI")
    assert slugify("Projector Creative&amp;Tech") == slugify("Projector Creative&Tech")


def test_maintenance_updates_preserve_updated_at():
    metrics_src = (BACKEND_DIR / "build_seo_metrics.py").read_text(encoding="utf-8")
    assert "company_slug = COALESCE(NULLIF(company_slug, ''), %s)" in metrics_src
    assert "skills_json = COALESCE(%s, skills_json)" in metrics_src
    assert "updated_at = updated_at" in metrics_src
    assert "raw_company_slug, raw_skills_json" in metrics_src

    cleanup_src = (BACKEND_DIR / "scripts" / "cleanup_job_entities_and_quality.py").read_text(
        encoding="utf-8"
    )
    assert "updated_at = updated_at" in cleanup_src


def test_enricher_unescapes_safe_entities_after_bleach():
    enricher_src = (BACKEND_DIR / "agents" / "enricher.py").read_text(encoding="utf-8")
    assert "_clean_plain_text(" in enricher_src
    assert '("&amp;", "&")' in enricher_src
