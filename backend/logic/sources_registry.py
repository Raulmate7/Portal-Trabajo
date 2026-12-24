"""Registro centralizado de fuentes de empleo y política sui generis / TDM (Directiva 96/9/CE y Art. 133 LPI)."""

SOURCES_REGISTRY: dict[str, dict[str, object]] = {
    "remotive": {
        "name": "Remotive Public API",
        "name_short": "Remotive",
        "legal_basis": "public_api_with_attribution",
        "allow_full_description": False,
        "max_snippet_chars": 280,
        "require_rel_nofollow": True,
        # API README (github.com/remotive-com/remote-jobs-api): atribución obligatoria y prohibido enviar a Google Jobs/Jooble/LinkedIn/feeds de terceros.
        "require_source_mention": True,
        "allow_jobposting_schema": False,
        "allow_third_party_feeds": False,
        "allow_indexing_api": False,
        "is_international": True,
        "geo_scope": "EU/Global",
    },
    "remoteok": {
        "name": "Remote OK JSON Feed",
        "name_short": "Remote OK",
        "legal_basis": "public_feed_with_attribution_follow",
        "allow_full_description": False,
        "max_snippet_chars": 280,
        # API ToS de Remote OK exige enlace follow (sin nofollow) y mención expresa a "Remote OK" sin su logotipo.
        "require_rel_nofollow": False,
        "require_source_mention": True,
        "is_international": True,
        "geo_scope": "ES_only",
    },
    "himalayas": {
        "name": "Himalayas Remote Jobs API",
        "name_short": "Himalayas",
        "legal_basis": "public_api_with_attribution",
        "allow_full_description": False,
        "max_snippet_chars": 280,
        "require_rel_nofollow": True,
        # API Terms Cláusula 113: sin redistribución a feeds de terceros ni datos estructurados JobPosting.
        "require_source_mention": True,
        "allow_jobposting_schema": False,
        "allow_third_party_feeds": False,
        "allow_indexing_api": False,
        "is_international": True,
        "geo_scope": "ES/EU",
    },
    "workingnomads": {
        "name": "Working Nomads Public API",
        "name_short": "WorkingNomads",
        "legal_basis": "disabled_tos_3_1_d",
        "enabled": False,
        "allow_ingestion": False,
        "disabled_reason": "ToS 3.1(d) - commit 687e031",
        "allow_full_description": False,
        "max_snippet_chars": 280,
        "require_rel_nofollow": True,
        "allow_jobposting_schema": False,
        "allow_third_party_feeds": False,
        "allow_indexing_api": False,
        "is_international": True,
        "geo_scope": "ES/EU",
    },
    "wwr": {
        "name": "We Work Remotely RSS",
        "name_short": "We Work Remotely",
        "legal_basis": "public_rss_with_attribution",
        "allow_full_description": False,
        "max_snippet_chars": 280,
        "require_rel_nofollow": True,
        "is_international": True,
        "geo_scope": "EU/Global",
    },
    "pythonorg": {
        "name": "Python.org Jobs RSS",
        "name_short": "Python.org",
        "legal_basis": "open_community_rss",
        "allow_full_description": False,
        "max_snippet_chars": 280,
        "require_rel_nofollow": True,
        "is_international": True,
        "geo_scope": "ES/EU",
    },
    "jobfluent": {
        "name": "JobFluent Feed",
        "name_short": "JobFluent",
        "legal_basis": "attributed_metadata_only",
        "allow_full_description": False,
        "max_snippet_chars": 280,
        "require_rel_nofollow": True,
        "is_international": True,
        "geo_scope": "ES/Remote",
    },
    "tecnoempleo": {
        "name": "Tecnoempleo",
        "name_short": "Tecnoempleo",
        "legal_basis": "attributed_metadata_only",
        "allow_full_description": False,
        "max_snippet_chars": 240,
        "require_rel_nofollow": True,
        "is_international": False,
        "geo_scope": "ES",
    },
    "infoempleo": {
        "name": "Infoempleo",
        "name_short": "Infoempleo",
        "legal_basis": "attributed_metadata_only",
        "allow_full_description": False,
        "max_snippet_chars": 240,
        "require_rel_nofollow": True,
        "is_international": False,
        "geo_scope": "ES",
    },
    "stratos": {
        "name": "Stratos",
        "name_short": "Stratos",
        "legal_basis": "attributed_metadata_only",
        "allow_full_description": False,
        "max_snippet_chars": 240,
        "require_rel_nofollow": True,
        "is_international": False,
        "geo_scope": "ES",
    },
    "ats_boards": {
        "name": "Direct Company ATS APIs (Greenhouse / Lever / Ashby)",
        "name_short": "Company Careers",
        "legal_basis": "direct_company_ats_api",
        "allow_full_description": False,
        "max_snippet_chars": 240,
        "require_rel_nofollow": True,
        "is_international": True,
        "geo_scope": "ES/EU",
    },
}


def get_source_policy(source_key: str) -> dict[str, object]:
    return SOURCES_REGISTRY.get(
        (source_key or "").strip().lower(),
        {
            "name": source_key,
            "name_short": source_key,
            "legal_basis": "attributed_metadata_only",
            "allow_full_description": False,
            "max_snippet_chars": 240,
            "require_rel_nofollow": True,
            "is_international": False,
            "geo_scope": "ES",
        },
    )


def resolve_source_key(source_name_or_key: str) -> str:
    raw = (source_name_or_key or "").strip().lower()
    if raw in SOURCES_REGISTRY:
        return raw
    aliases = {
        "weworkremotely": "wwr",
        "we work remotely": "wwr",
        "remote ok": "remoteok",
        "working nomads": "workingnomads",
        "python.org": "pythonorg",
        "ats boards": "ats_boards",
        "company careers": "ats_boards",
    }
    if raw in aliases:
        return aliases[raw]
    for k, meta in SOURCES_REGISTRY.items():
        if str(meta.get("name_short", "")).lower() == raw or str(meta.get("name", "")).lower() == raw:
            return k
    return raw


def is_international_source(source_name_or_key: str) -> bool:
    key = resolve_source_key(source_name_or_key)
    policy = SOURCES_REGISTRY.get(key)
    if policy is not None:
        return bool(policy.get("is_international", False))
    return False


def is_ingestion_allowed(source_name_or_key: str) -> bool:
    """Fail-closed: impide ingesta accidental de fuentes deshabilitadas por ToS (ej. workingnomads)."""
    key = resolve_source_key(source_name_or_key)
    policy = SOURCES_REGISTRY.get(key)
    if policy is not None:
        if policy.get("enabled") is False or policy.get("allow_ingestion") is False:
            return False
    return True
