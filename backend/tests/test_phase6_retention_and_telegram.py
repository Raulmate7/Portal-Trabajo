import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from generate_weekly_social_draft import build_weekly_social_draft
from telegram_bot import filter_and_prioritize_telegram_jobs, resolve_telegram_topic_thread_id


def test_filter_and_prioritize_telegram_jobs_dedup_salary_and_cap():
    jobs = [
        ("1", "Frontend Dev", "Acme", "Worldwide", "Consultar", "Frontend", None),
        ("2", "Backend Python", "Beta", "Madrid, España", "50.000 €", "Backend", None),
        ("3", "Backend Python", "beta", "Madrid, España", "50.000 €", "Backend", None),  # duplicate
        ("4", "Data Engineer", "Gamma", "Remoto (España)", "Consultar", "Data & AI", None),
        ("5", "Go Developer", "Delta", "Remote - EU", "70.000 €", "Backend", None),
    ]
    # Add 10 extra filler jobs to verify max_items cap
    for i in range(6, 16):
        jobs.append((str(i), f"Role {i}", f"Comp{i}", "Worldwide", "Consultar", "Otros", None))

    out = filter_and_prioritize_telegram_jobs(jobs, max_items=10)
    assert len(out) == 10
    # Top 2 must be the ones with salary + ES/EU eligibility
    assert {out[0][0], out[1][0]} == {"2", "5"}
    # No duplicate company+title
    ids = [j[0] for j in out]
    assert "3" not in ids


def test_resolve_telegram_topic_thread_id(monkeypatch):
    monkeypatch.setenv("TELEGRAM_TOPIC_BACKEND", "101")
    monkeypatch.setenv("TELEGRAM_TOPIC_JUNIOR", "202")
    assert resolve_telegram_topic_thread_id("Backend", "Senior Java Engineer") == 101
    assert resolve_telegram_topic_thread_id("Backend", "Junior Python Developer") == 202
    assert resolve_telegram_topic_thread_id("Mobile", "iOS Dev") is None


def test_build_weekly_social_draft_contains_rdl_and_utms():
    draft = build_weekly_social_draft(
        [
            {
                "id": "abc-123",
                "title": "Senior Python Engineer",
                "title_es": "Ingeniero Python Senior",
                "company": "Acme",
                "location": "Remoto (España)",
                "salary": "60.000€",
            }
        ],
        total_es_week=100,
        with_salary_week=42,
        with_agreement_week=15,
        week_label="2026-W53",
    )
    assert "42.0%" in draft
    assert "15.0%" in draft
    assert "utm_source=linkedin" in draft
    assert "utm_source=x" in draft
    assert "Ingeniero Python Senior" in draft
    assert "60.000€" in draft
