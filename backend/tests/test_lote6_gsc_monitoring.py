"""Tests de regresión Lote 6 (monitorización GSC, alertas de caída/Googlebot y oportunidades España)."""

from __future__ import annotations

import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import monitor_search_console as msc
from agents import gsc_client, seo_writer


class TestLote6GscMonitoring(unittest.TestCase):
    def test_evaluate_gsc_impressions_drop_alerts_above_40pct(self):
        # 7 días baseline ~1000/día, 3 días recientes ~100/día => caída -90%
        trend = [{"date": f"2026-12-{d:02d}", "impressions": 1000, "clicks": 3, "position": 10.0} for d in range(1, 8)]
        trend += [{"date": f"2026-12-{d:02d}", "impressions": 100, "clicks": 0, "position": 12.0} for d in range(8, 11)]
        msg = msc.evaluate_gsc_impressions_drop(trend)
        self.assertIsNotNone(msg)
        self.assertIn("-90%", msg or "")

        stable = [{"date": f"2026-12-{d:02d}", "impressions": 500, "clicks": 4, "position": 12.0} for d in range(1, 11)]
        self.assertIsNone(msc.evaluate_gsc_impressions_drop(stable))

    def test_check_nginx_googlebot_errors_counts_without_pii(self):
        with tempfile.NamedTemporaryFile("w", delete=False, encoding="utf-8") as tmp:
            tmp.write('1.2.3.4 - - [20/Dec/2026:10:00:00 +0000] "GET /a HTTP/1.1" 502 10 "-" "Googlebot/2.1"\n')
            tmp.write('1.2.3.4 - - [20/Dec/2026:10:00:01 +0000] "GET /b HTTP/1.1" 429 10 "-" "Googlebot/2.1"\n')
            tmp.write('1.2.3.4 - - [20/Dec/2026:10:00:02 +0000] "GET /c HTTP/1.1" 404 10 "-" "Google-InspectionTool"\n')
            tmp.write('1.2.3.4 - - [20/Dec/2026:10:00:03 +0000] "GET /d HTTP/1.1" 500 10 "-" "curl/8.0"\n')
            tmp_path = tmp.name
        try:
            res = msc.check_nginx_googlebot_errors(tmp_path)
            self.assertEqual(res, {"5xx": 1, "429": 1, "404": 1})
        finally:
            os.unlink(tmp_path)

    def test_gsc_spain_opportunities_and_seo_writer_loader(self):
        fake_rows = [
            {"keys": ["https://portalempleoit.com/salarios/aws"], "impressions": 400, "clicks": 5, "position": 9.5},
            {"keys": ["https://portalempleoit.com/noise"], "impressions": 10, "clicks": 0, "position": 10.0},
            {"keys": ["https://portalempleoit.com/deep"], "impressions": 300, "clicks": 0, "position": 45.0},
        ]
        with patch.object(gsc_client, "_query_gsc_with_fallback", return_value=fake_rows):
            opps = gsc_client.fetch_gsc_spain_opportunities(days=28)
        self.assertEqual(len(opps or []), 1)
        self.assertEqual(opps[0]["path"], "/salarios/aws")

        with tempfile.TemporaryDirectory() as tmpdir:
            seo_dir = Path(tmpdir) / "seo"
            seo_dir.mkdir(parents=True)
            (seo_dir / "gsc_spain_opportunities.json").write_text(
                json.dumps({"items": opps}), encoding="utf-8"
            )
            with patch.object(seo_writer, "get_runtime_dir", return_value=str(seo_dir)):
                loaded = seo_writer._load_spain_gsc_opportunities(max_items=5)
            self.assertEqual(loaded, [{"path": "/salarios/aws", "impressions": 400, "position": 9.5}])


if __name__ == "__main__":
    unittest.main()
