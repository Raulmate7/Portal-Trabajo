"""Regresión de paridad SEO: company_slug en ingestión y backfill en build_seo_metrics."""

from __future__ import annotations

import pathlib
import sys
from unittest.mock import MagicMock

BACKEND_DIR = pathlib.Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from logic.job_ingestor import build_prepared_job_record, insert_job_record


def test_build_and_insert_job_record_populates_company_slug():
    record = build_prepared_job_record(
        {
            "title": "Senior Python Engineer",
            "company": "R1 RCM & BeyondTrust!",
            "location": "Remoto España",
            "salary": "60000 - 70000 EUR",
            "description_snippet": "Python FastAPI AWS",
            "url_source": "https://example.com/jobs/123",
        },
        source_name="GetOnBoard",
        url_check_fn=lambda _: True,
    )
    assert record is not None
    assert record["company_slug"] == "r1-rcm-beyondtrust"

    cur = MagicMock()
    insert_job_record(cur, record)
    sql, params = cur.execute.call_args[0]
    assert "company_slug" in sql
    assert "r1-rcm-beyondtrust" in params


def test_build_seo_metrics_backfills_company_slug_and_skills_json():
    src = (BACKEND_DIR / "build_seo_metrics.py").read_text(encoding="utf-8")
    assert "company_slug = COALESCE(NULLIF(company_slug, ''), %s)" in src
    assert "skills_json = COALESCE(%s, skills_json)" in src
    assert "raw_company_slug, raw_skills_json" in src
