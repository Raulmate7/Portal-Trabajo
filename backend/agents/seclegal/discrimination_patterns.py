"""Patrones heurísticos ES/EN para detectar lenguaje potencialmente discriminatorio en ofertas."""

from __future__ import annotations

import re
from typing import Any


DISCRIMINATION_RULES: tuple[tuple[str, str, str, re.Pattern[str]], ...] = (
    # Edad (Art. 16.1.c LISOS / Ley 15/2022)
    (
        "edad",
        "age_limit_es",
        "medium",
        re.compile(r"\b(?:menor|m[aá]ximo|hasta)\s+de\s+\d{2}\s+a[nñ]os\b", re.IGNORECASE),
    ),
    (
        "edad",
        "age_range_es",
        "medium",
        re.compile(r"\bentre\s+\d{2}\s+y\s+\d{2}\s+a[nñ]os\b", re.IGNORECASE),
    ),
    (
        "edad",
        "age_max_en",
        "medium",
        re.compile(r"\b(?:under|below|max(?:imum)?\s+age)\s+\d{2}\s+years?\b", re.IGNORECASE),
    ),
    (
        "edad",
        "young_term_es_en",
        "low",
        re.compile(r"\b(?:joven(?:es)?|young\s+(?:talent|team|professionals?)|reci[eé]n\s+licenciad[oa]s?)\b", re.IGNORECASE),
    ),
    # Sexo / apariencia física
    (
        "sexo_apariencia",
        "gender_only_es",
        "medium",
        re.compile(r"\bsolo\s+(?:hombres|mujeres|chicos|chicas|varones)\b", re.IGNORECASE),
    ),
    (
        "sexo_apariencia",
        "gender_term_es",
        "medium",
        re.compile(r"\b(?:se\s+busca\s+(?:var[oó]n|chica)|buena\s+presencia|imprescindible\s+buena\s+presencia)\b", re.IGNORECASE),
    ),
    (
        "sexo_apariencia",
        "gender_only_en",
        "medium",
        re.compile(r"\b(?:only\s+(?:men|women|male|female)|male\s+candidates\s+only|female\s+candidates\s+only)\b", re.IGNORECASE),
    ),
    # Origen / nacionalidad
    (
        "origen_nacionalidad",
        "nationality_es",
        "medium",
        re.compile(r"\b(?:solo\s+espa[nñ]oles|nacionalidad\s+espa[nñ]ola\s+(?:imprescindible|obligatoria)|imprescindible\s+nacionalidad)\b", re.IGNORECASE),
    ),
    (
        "origen_nacionalidad",
        "native_speaker",
        "low",
        re.compile(r"\b(?:native\s+(?:english|spanish)\s+speaker|hablante\s+nativo)\b", re.IGNORECASE),
    ),
    # Estado civil / embarazo
    (
        "estado_civil_maternidad",
        "marital_pregnancy",
        "medium",
        re.compile(r"\b(?:sin\s+cargas\s+familiares|estado\s+civil\s+solter[oa]|no\s+estar\s+embarazada|sin\s+hijos)\b", re.IGNORECASE),
    ),
    # Discapacidad excluyente
    (
        "discapacidad",
        "disability_exclusion",
        "medium",
        re.compile(r"\b(?:sin\s+ninguna\s+discapacidad|no\s+tener\s+discapacidad|free\s+of\s+disabilities)\b", re.IGNORECASE),
    ),
)


def scan_job_discrimination(title: str, snippet: str) -> list[dict[str, Any]]:
    """Escanea título y extracto de oferta devolviendo coincidencias sin incluir datos personales."""
    text = f"{title or ''} \n {snippet or ''}".strip()
    if not text:
        return []
    matches: list[dict[str, Any]] = []
    seen_ids: set[str] = set()
    for category, pattern_id, default_sev, regex in DISCRIMINATION_RULES:
        m = regex.search(text)
        if m and pattern_id not in seen_ids:
            seen_ids.add(pattern_id)
            matches.append(
                {
                    "category": category,
                    "pattern_id": pattern_id,
                    "default_severity": default_sev,
                    "matched_phrase": m.group(0)[:80],
                }
            )
    return matches
