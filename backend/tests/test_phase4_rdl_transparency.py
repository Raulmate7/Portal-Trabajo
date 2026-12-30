import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from logic.rdl_transparency import (
    analyze_rdl_39_2026,
    check_gender_neutral_text,
    detect_has_collective_agreement,
    detect_has_initial_salary,
)


def test_detect_has_initial_salary():
    assert detect_has_initial_salary("40.000€ - 55.000€") is True
    assert detect_has_initial_salary("Consultar", salary_min=35000, salary_max=45000) is True
    assert detect_has_initial_salary("Consultar") is False
    assert detect_has_initial_salary("A convenir") is False
    assert detect_has_initial_salary("Competitivo") is False
    assert detect_has_initial_salary("") is False


def test_detect_has_collective_agreement():
    assert detect_has_collective_agreement("Salario según convenio colectivo de consultoría TIC") is True
    assert detect_has_collective_agreement("Convenio de oficinas y despachos aplicable") is True
    assert detect_has_collective_agreement("Excelente ambiente y seguro médico") is False


def test_check_gender_neutral_text():
    assert check_gender_neutral_text("Senior Backend Engineer", "Experiencia con Python y SQL.") is True
    assert check_gender_neutral_text("Se busca chico joven programador", "") is False
    assert check_gender_neutral_text("Desarrollador/a Frontend", "Buena presencia imprescindible") is False
    assert check_gender_neutral_text("Coding ninja React", "") is False


def test_analyze_rdl_39_2026():
    full_ok = analyze_rdl_39_2026(
        title="Ingeniero/a Backend Python",
        salary_raw="45.000€ - 55.000€",
        salary_min=45000,
        salary_max=55000,
        description="Contrato indefinido bajo convenio colectivo de consultoría.",
    )
    assert full_ok == {
        "has_initial_salary": True,
        "has_collective_agreement": True,
        "gender_neutral_check": True,
        "rdl_39_2026_compliant": True,
    }

    missing_agreement = analyze_rdl_39_2026(
        title="Frontend Developer",
        salary_raw="38.000€",
        description="Trabajo en remoto con React.",
    )
    assert missing_agreement["has_initial_salary"] is True
    assert missing_agreement["has_collective_agreement"] is False
    assert missing_agreement["rdl_39_2026_compliant"] is False
