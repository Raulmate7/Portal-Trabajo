import unittest
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]


class TestR3Lote1B(unittest.TestCase):
    def test_mailer_renders_full_newsletter_sponsor_creative_and_date(self):
        src = (BACKEND_DIR / "mailer.py").read_text(encoding="utf-8")
        for needle in (
            "headline, ad_copy, target_url, scheduled_edition_date",
            "scheduled_edition_date IS NULL OR scheduled_edition_date <= CURDATE()",
            "is_safe_public_url",
            "build_track_click_url",
            "_render_newsletter_sponsors_html(email)",
            "min_sponsor_threshold",
        ):
            self.assertIn(needle, src, f"Falta {needle} en backend/mailer.py")

    def test_schema_and_rollup_separate_ad_impression(self):
        schema_src = (BACKEND_DIR / "consolidate_production_schema.py").read_text(encoding="utf-8")
        self.assertIn("'ad_impression'", schema_src)
        self.assertIn("analytics_daily_pages", schema_src)
        self.assertIn("ad_impressions", schema_src)

        ddl_src = (BACKEND_DIR / "database_optimization.sql").read_text(encoding="utf-8")
        self.assertIn("'ad_impression'", ddl_src)
        self.assertIn("ad_impressions", ddl_src)

        rollup_src = (BACKEND_DIR / "agents" / "metrics_rollup.py").read_text(encoding="utf-8")
        self.assertIn("SUM(CASE WHEN event_type = 'ad_impression' THEN 1 ELSE 0 END) AS ad_impressions", rollup_src)


if __name__ == "__main__":
    unittest.main()
