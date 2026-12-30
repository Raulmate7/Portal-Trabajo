import os
import sys
from unittest.mock import patch

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from agents import gsc_client


def test_classify_gsc_template():
    assert gsc_client.classify_gsc_template("/job/senior-python-abc123") == "/job/"
    assert gsc_client.classify_gsc_template("/trabajos/react-remoto") == "/trabajos/"
    assert gsc_client.classify_gsc_template("/trabajo-madrid") == "/trabajos/"
    assert gsc_client.classify_gsc_template("/salarios/python") == "/salarios/"
    assert gsc_client.classify_gsc_template("/empresas/acme") == "/empresas/"
    assert gsc_client.classify_gsc_template("/observatorio-transparencia-salarial") == "/observatorio/"
    assert gsc_client.classify_gsc_template("/blog/guia-cv") == "/editorial/"
    assert gsc_client.classify_gsc_template("/contacto") == "other"


def test_fetch_gsc_generative_ai_metrics_aggregates_by_template():
    fake_rows = [
        {"keys": ["https://portalempleoit.com/job/dev-1"], "impressions": 100, "clicks": 5},
        {"keys": ["https://portalempleoit.com/salarios/python"], "impressions": 200, "clicks": 4},
        {"keys": ["https://portalempleoit.com/trabajos/react-remoto"], "impressions": 50, "clicks": 1},
    ]
    with patch.object(gsc_client, "_query_gsc_with_fallback", return_value=fake_rows) as mock_q:
        res = gsc_client.fetch_gsc_generative_ai_metrics(days=28)

    assert res is not None
    assert mock_q.call_args.args[0]["scope"] == "generativeAi"
    assert res["total_impressions"] == 350
    assert res["total_clicks"] == 10
    assert res["by_template"]["/job/"]["clicks"] == 5
    assert res["by_template"]["/salarios/"]["ctr_pct"] == 2.0
    assert res["by_template"]["/trabajos/"]["pages"] == 1


def test_fetch_gsc_generative_ai_metrics_handles_unsupported_scope():
    with patch.object(gsc_client, "_query_gsc_with_fallback", side_effect=RuntimeError("400 Invalid scope")):
        assert gsc_client.fetch_gsc_generative_ai_metrics(days=28) is None
