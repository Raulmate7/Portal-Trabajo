"""Evaluación determinista e informativa de transparencia salarial (RDL 39/2026).

Nota legal: Este módulo genera una *estimación automatizada informativa* basada en
patrones textuales y no constituye asesoramiento jurídico ni certificación oficial.
"""

from __future__ import annotations

import re

_PLACEHOLDER_SALARIES = frozenset(
    {
        "",
        "consultar",
        "sin especificar",
        "no especificado",
        "ver en oferta",
        "ver salario",
        "negotiable",
        "negociable",
        "a convenir",
        "según valía",
        "segun valia",
        "competitivo",
        "competitive",
        "n/a",
        "por definir",
    }
)

_COLLECTIVE_AGREEMENT_RE = re.compile(
    r"\b("
    r"convenio\s+colectivo|"
    r"convenio\s+(?:de\s+)?(?:consultor[ií]a|tic|oficinas\s+y\s+despachos|metal|siderometal[uú]rgico|telecomunicaciones|banca|ingenier[ií]a|comercio|artes\s+gr[aá]ficas|seguros|audiovisual)|"
    r"convenio\s+propio|"
    r"seg[uú]n\s+convenio|"
    r"por\s+encima\s+de\s+convenio|"
    r"xviii\s+convenio|xix\s+convenio|xx\s+convenio|"
    r"estatuto\s+de\s+los\s+trabajadores"
    r")\b",
    re.IGNORECASE,
)

# Indicadores habituales de lenguaje no neutro, edadismo o requisitos subjetivos excluyentes
_NON_NEUTRAL_RE = re.compile(
    r"\b("
    r"chico\s+joven|chica\s+joven|mujer\s+joven|hombre\s+joven|"
    r"buena\s+presencia|excelente\s+presencia|imagen\s+impecable|"
    r"nativo\s+digital|nativa\s+digital|edad\s+(?:m[aá]xima|comprendida|entre)|"
    r"menores?\s+de\s+\d{2}\s+a[ñn]os|"
    r"solo\s+(?:hombres|mujeres|chicos|chicas)|"
    r"se\s+busca\s+(?:programador|desarrollador|ingeniero|t[eé]cnico|analista)\s+(?:hombre|var[oó]n|mujer)|"
    r"rockstar|coding\s+ninja"
    r")\b",
    re.IGNORECASE,
)


def detect_has_initial_salary(
    salary_raw: str | None,
    salary_min: float | int | None = None,
    salary_max: float | int | None = None,
) -> bool:
    if (salary_min is not None and float(salary_min) > 0) or (
        salary_max is not None and float(salary_max) > 0
    ):
        return True
    s = (salary_raw or "").strip().lower()
    if not s or s in _PLACEHOLDER_SALARIES:
        return False
    return bool(re.search(r"\d", s))


def detect_has_collective_agreement(description: str | None) -> bool:
    if not description:
        return False
    return bool(_COLLECTIVE_AGREEMENT_RE.search(description))


def check_gender_neutral_text(title: str | None, description: str | None) -> bool:
    """Retorna True si no detecta fórmulas claramente excluyentes o no neutras."""
    combined = f"{title or ''}\n{description or ''}"
    if not combined.strip():
        return True
    return not bool(_NON_NEUTRAL_RE.search(combined))


def analyze_rdl_39_2026(
    *,
    title: str | None,
    salary_raw: str | None,
    salary_min: float | int | None = None,
    salary_max: float | int | None = None,
    description: str | None = "",
) -> dict[str, bool]:
    """Evalúa los indicadores informativos de transparencia del RDL 39/2026."""
    has_salary = detect_has_initial_salary(salary_raw, salary_min, salary_max)
    has_agreement = detect_has_collective_agreement(description)
    is_neutral = check_gender_neutral_text(title, description)
    return {
        "has_initial_salary": has_salary,
        "has_collective_agreement": has_agreement,
        "gender_neutral_check": is_neutral,
        "rdl_39_2026_compliant": has_salary and has_agreement and is_neutral,
    }
