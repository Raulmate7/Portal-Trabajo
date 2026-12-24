"""Helpers compartidos para filtros de suscriptores y moderación en mailers (R3-M07-012)."""

from __future__ import annotations

import json
from typing import Any

ACTIVE_MODERATED_JOB_SQL = (
    "is_active = TRUE AND (moderation_status IS NULL OR moderation_status NOT IN ('pending_ai', 'flagged_ai', 'manual_rejected'))"
)


def parse_subscriber_keywords(tech_keywords: str | None, tech_keywords_json: str | None = None) -> tuple[list[str], str]:
    """Devuelve (keywords, operator 'AND'|'OR') priorizando tech_keywords_json."""
    keywords: list[str] = []
    operator = "OR"
    if tech_keywords_json:
        try:
            data = json.loads(tech_keywords_json)
            if isinstance(data, dict):
                raw_kws = data.get("keywords", [])
                if isinstance(raw_kws, list):
                    keywords = [str(k).strip() for k in raw_kws if str(k).strip()]
                op = str(data.get("operator", "OR") or "OR").strip().upper()
                operator = "AND" if op == "AND" else "OR"
            elif isinstance(data, list):
                keywords = [str(k).strip() for k in data if str(k).strip()]
        except Exception:
            pass
    if not keywords and tech_keywords:
        keywords = [k.strip() for k in str(tech_keywords).split(",") if k.strip()]
    wildcards = {"todas", "all", "cualquiera"}
    keywords = [k for k in keywords if k.lower() not in wildcards]
    return keywords, operator


def matches_min_salary_pref(
    salary_min_eur: Any,
    salary_max_eur: Any,
    min_salary_pref: Any,
    *,
    include_unknown: bool = False,
) -> bool:
    """Comprueba si la oferta cumple el salario mínimo preferido del suscriptor."""
    try:
        min_pref = int(min_salary_pref or 0)
    except (TypeError, ValueError):
        min_pref = 0
    if min_pref <= 0:
        return True
    s_max = None
    s_min = None
    try:
        if salary_max_eur is not None:
            s_max = float(salary_max_eur)
    except (TypeError, ValueError):
        pass
    try:
        if salary_min_eur is not None:
            s_min = float(salary_min_eur)
    except (TypeError, ValueError):
        pass
    upper = s_max if (s_max is not None and s_max > 0) else s_min
    if upper is None or upper <= 0:
        return include_unknown
    return upper >= min_pref
