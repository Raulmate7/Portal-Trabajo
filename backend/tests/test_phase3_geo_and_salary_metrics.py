import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from build_seo_metrics import is_salary_metric_eligible
from logic.classifier import classify_geo_scope
from logic.salary_parser import FX_RATE_DATE, parse_salary_eur_detailed


def test_classify_geo_scope_three_segments():
    assert classify_geo_scope("Madrid, España", work_mode="onsite", source_key="tecnoempleo") == "spain_onsite_hybrid"
    assert classify_geo_scope("Barcelona (Híbrido)", work_mode="hybrid", source_key="infoempleo") == "spain_onsite_hybrid"
    assert classify_geo_scope("Remoto (España)", work_mode="remote", source_key="tecnoempleo") == "spain_eu_remote"
    assert classify_geo_scope("Remote - Europe / EMEA", work_mode="remote", source_key="himalayas") == "spain_eu_remote"
    assert classify_geo_scope("Remoto (Mundial)", work_mode="remote", source_key="remotive") == "global_remote"
    assert classify_geo_scope("Remote - Worldwide", work_mode="remote", source_key="himalayas") == "global_remote"
    assert (
        classify_geo_scope(
            "Anguilla, Antigua, Argentina, Aruba, Bahamas, Barbados, Spain",
            work_mode="remote",
            source_key="himalayas",
        )
        == "global_remote"
    )
    assert classify_geo_scope("LATAM / Americas", work_mode="remote", source_key="wwr") == "global_remote"


def test_parse_salary_eur_detailed_pagas_and_bounds():
    d12 = parse_salary_eur_detailed("2.500 €/mes")
    assert d12["min_eur"] == 30000
    assert d12["max_eur"] == 30000
    assert d12["pagas"] == 12
    assert d12["fx_rate_date"] == FX_RATE_DATE

    d14 = parse_salary_eur_detailed("2.500 €/mes en 14 pagas")
    assert d14["min_eur"] == 35000
    assert d14["max_eur"] == 35000
    assert d14["pagas"] == 14

    usd = parse_salary_eur_detailed("$100k - $120k")
    assert usd["currency"] == "USD"
    assert usd["min_eur"] == 92000
    assert usd["max_eur"] == 110400

    low = parse_salary_eur_detailed("8.000 €/año")
    assert low["min_eur"] is None and low["max_eur"] is None

    high = parse_salary_eur_detailed("450.000 €/año")
    assert high["min_eur"] is None and high["max_eur"] is None


def test_is_salary_metric_eligible_filters_strictly():
    assert is_salary_metric_eligible(
        is_active=True, geo_scope="spain_onsite_hybrid", contract_type="full_time", annual_eur=45000
    )
    assert is_salary_metric_eligible(
        is_active=True, geo_scope="spain_eu_remote", contract_type="full_time", annual_eur=60000
    )
    # Expired
    assert not is_salary_metric_eligible(
        is_active=False, geo_scope="spain_onsite_hybrid", contract_type="full_time", annual_eur=45000
    )
    # Global remote excluded from Spain metrics
    assert not is_salary_metric_eligible(
        is_active=True, geo_scope="global_remote", contract_type="full_time", annual_eur=95000
    )
    # Internships excluded
    assert not is_salary_metric_eligible(
        is_active=True, geo_scope="spain_onsite_hybrid", contract_type="internship", annual_eur=16000
    )
    # Out of [15000, 180000] bounds
    assert not is_salary_metric_eligible(
        is_active=True, geo_scope="spain_onsite_hybrid", contract_type="full_time", annual_eur=14000
    )
    assert not is_salary_metric_eligible(
        is_active=True, geo_scope="spain_eu_remote", contract_type="full_time", annual_eur=210000
    )
