"""Conector TDM-compliant parametrizado para APIs públicas de ATS (Greenhouse, Lever, Ashby) — M07-008."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
import html
import json
import os
import re
from typing import Any
from urllib.parse import urlparse

from logic.classifier import is_eligible_eu_location, is_it_job
from logic.job_identity import extract_language_and_visa, is_recent_pubdate, is_spain_location, normalize_location
from logic.scraper_http import ScraperHttpClient
from logic.ssrf import is_safe_public_url, safe_http_get
from logic.tdm import is_scraping_allowed, redact_pii_contact, truncate_snippet

_ATS_MAX_SNIPPET_CHARS = 240
_EUROPE_OR_REMOTE_RE = re.compile(
    r"\b(?:spain|espa[nñ]a|espana|europe|europa|emea|european\s+union|eu\s+remote|remote\s*[-–—]?\s*(?:eu|emea|europe|spain)|remoto)\b",
    re.IGNORECASE,
)

# Tableros públicos verificados (HTTP 200) de empresas producto con presencia/remoto en España y EMEA.
DEFAULT_ATS_BOARDS: tuple[dict[str, str], ...] = (
    {"ats": "ashby", "slug": "perk", "company": "Perk (TravelPerk)"},
    {"ats": "ashby", "slug": "preply", "company": "Preply"},
    {"ats": "greenhouse", "slug": "typeform", "company": "Typeform"},
    {"ats": "greenhouse", "slug": "cabify", "company": "Cabify"},
    {"ats": "greenhouse", "slug": "feverup", "company": "Fever"},
)

_HTTP_CLIENTS: dict[str, ScraperHttpClient] = {}


def _get_client(board_key: str) -> ScraperHttpClient:
    client = _HTTP_CLIENTS.get(board_key)
    if client is None:
        client = ScraperHttpClient(f"ats:{board_key}", max_retries=2, timeout=(4, 10))
        _HTTP_CLIENTS[board_key] = client
    return client


def load_ats_boards_config() -> list[dict[str, str]]:
    """Carga tableros ATS por defecto o sobrescritos por ATS_BOARDS_CONFIG_JSON."""
    raw_override = (os.getenv("ATS_BOARDS_CONFIG_JSON") or "").strip()
    boards: list[dict[str, str]] = list(DEFAULT_ATS_BOARDS)
    if raw_override:
        try:
            parsed = json.loads(raw_override)
            if isinstance(parsed, list) and parsed:
                cleaned = []
                for item in parsed:
                    if not isinstance(item, dict):
                        continue
                    ats = str(item.get("ats") or "").strip().lower()
                    slug = str(item.get("slug") or "").strip()
                    company = str(item.get("company") or slug).strip()
                    if ats in ("greenhouse", "lever", "ashby") and slug:
                        cleaned.append({"ats": ats, "slug": slug, "company": company})
                if cleaned:
                    boards = cleaned
        except Exception:
            pass

    max_per_run = int(os.getenv("ATS_MAX_BOARDS_PER_RUN", "9") or 9)
    if max_per_run > 0 and len(boards) > max_per_run:
        hour_slot = datetime.now(timezone.utc).hour
        offset = (hour_slot * max_per_run) % len(boards)
        rotated = [boards[(offset + i) % len(boards)] for i in range(max_per_run)]
        return rotated
    return boards


def build_ats_api_url(ats_type: str, slug: str) -> str:
    """Construye el endpoint JSON público del ATS soportado."""
    safe_slug = re.sub(r"[^a-zA-Z0-9_.\-]", "", (slug or "").strip())
    if not safe_slug:
        return ""
    kind = (ats_type or "").strip().lower()
    if kind == "greenhouse":
        return f"https://boards-api.greenhouse.io/v1/boards/{safe_slug}/jobs?content=true"
    if kind == "lever":
        return f"https://api.lever.co/v0/postings/{safe_slug}?mode=json"
    if kind == "ashby":
        return f"https://api.ashbyhq.com/posting-api/job-board/{safe_slug}"
    return ""


def _format_ats_snippet(company: str, raw_text: str, location_display: str) -> str:
    """Formatea snippet <=240 chars con atribución nominal [Fuente: {Empresa} Careers] y redacción PII."""
    clean_company = (company or "Empresa IT").strip()
    prefix = f"[Fuente: {clean_company} Careers] "
    budget = max(40, _ATS_MAX_SNIPPET_CHARS - len(prefix))
    decoded = html.unescape(str(raw_text or ""))
    redacted = redact_pii_contact(decoded)
    body = truncate_snippet(redacted, max_chars=budget)
    if not body:
        body = truncate_snippet(
            f"Vacante tecnológica directa en {clean_company} ({location_display}).",
            max_chars=budget,
        )
    return truncate_snippet(f"{prefix}{body}".strip(), max_chars=_ATS_MAX_SNIPPET_CHARS)


def _is_es_eu_relevant(location_raw: str, title: str, description: str) -> bool:
    if not is_eligible_eu_location(location_raw, title, description):
        return False
    loc = (location_raw or "").strip()
    if is_spain_location(loc) or _EUROPE_OR_REMOTE_RE.search(loc):
        return True
    # Si la ubicación menciona explícitamente Remote en el título o Europa en la descripción corta
    if _EUROPE_OR_REMOTE_RE.search(title or "") or is_spain_location(title):
        return True
    return False


def _normalize_ats_entry(
    *,
    company: str,
    title: str,
    location_raw: str,
    url_source: str,
    description_raw: str,
    pub_date: Any = None,
    work_mode_hint: str = "",
    salary_display: str = "Consultar",
    company_has_eu_hub: bool = False,
) -> dict[str, Any] | None:
    title_s = re.sub(r"\s+", " ", html.unescape(str(title or ""))).strip()
    url_s = str(url_source or "").strip()
    if not title_s or not url_s or not urlparse(url_s).scheme.startswith("http"):
        return None
    if pub_date is not None and not is_recent_pubdate(pub_date, max_days=45):
        return None

    loc_probe = " ".join(part for part in (location_raw, work_mode_hint) if part).strip()
    desc_decoded = html.unescape(str(description_raw or ""))
    is_generic_remote = bool(re.search(r"\bremote\b", loc_probe, re.IGNORECASE)) and company_has_eu_hub
    if is_generic_remote:
        if not is_eligible_eu_location(loc_probe, title_s, desc_decoded):
            return None
    elif not _is_es_eu_relevant(loc_probe, title_s, desc_decoded):
        return None
    if not is_it_job(title_s, desc_decoded):
        return None

    hint_lower = (work_mode_hint or "").strip().lower()
    explicit_work_mode = (
        "remote" if "remote" in hint_lower
        else "hybrid" if "hybrid" in hint_lower
        else "onsite" if ("on-site" in hint_lower or "onsite" in hint_lower or "office" in hint_lower)
        else None
    )
    location_display = normalize_location(loc_probe, default="España / EMEA")
    eng_level, visa_flag = extract_language_and_visa(title_s, desc_decoded)
    return {
        "title": title_s[:240],
        "company": company,
        "location": location_display,
        "salary": salary_display or "Consultar",
        "work_mode": explicit_work_mode,
        "description_snippet": _format_ats_snippet(company, desc_decoded, location_display),
        "url_source": url_s,
        "english_level": eng_level,
        "visa_sponsorship": visa_flag,
        "source_key": "ats_boards",
    }


def _extract_greenhouse_items(payload: Any, company: str) -> list[dict[str, Any]]:
    raw_jobs = payload.get("jobs", []) if isinstance(payload, dict) else []
    results: list[dict[str, Any]] = []
    for item in raw_jobs:
        if not isinstance(item, dict):
            continue
        loc_obj = item.get("location")
        loc_name = loc_obj.get("name", "") if isinstance(loc_obj, dict) else str(loc_obj or "")
        item_out = _normalize_ats_entry(
            company=company,
            title=str(item.get("title") or ""),
            location_raw=loc_name,
            url_source=str(item.get("absolute_url") or ""),
            description_raw=str(item.get("content") or ""),
            pub_date=item.get("updated_at"),
        )
        if item_out:
            results.append(item_out)
    return results


def _extract_lever_items(payload: Any, company: str) -> list[dict[str, Any]]:
    raw_jobs = payload if isinstance(payload, list) else []
    results: list[dict[str, Any]] = []
    for item in raw_jobs:
        if not isinstance(item, dict):
            continue
        cats = item.get("categories") if isinstance(item.get("categories"), dict) else {}
        loc_name = str(cats.get("location") or "")
        all_locs = cats.get("allLocations")
        if not loc_name and isinstance(all_locs, list) and all_locs:
            loc_name = ", ".join(str(x) for x in all_locs if x)
        workplace_type = str(item.get("workplaceType") or "")
        created_ms = item.get("createdAt")
        pub_dt = None
        if isinstance(created_ms, (int, float)) and created_ms > 0:
            pub_dt = datetime.fromtimestamp(created_ms / 1000.0, tz=timezone.utc).isoformat()
        desc = str(item.get("descriptionPlain") or item.get("description") or "")
        sal_disp = "Consultar"
        sal_range = item.get("salaryRange")
        if isinstance(sal_range, dict):
            s_min = sal_range.get("min")
            s_max = sal_range.get("max")
            s_cur = str(sal_range.get("currency") or "EUR").upper()
            interval = str(sal_range.get("interval") or "").lower()
            suffix = "/mes" if "month" in interval else "/h" if "hour" in interval else ""
            if s_min and s_max:
                sal_disp = f"{int(s_min)} - {int(s_max)} {s_cur}{suffix}"
            elif s_min:
                sal_disp = f"Desde {int(s_min)} {s_cur}{suffix}"
        item_out = _normalize_ats_entry(
            company=company,
            title=str(item.get("text") or ""),
            location_raw=loc_name,
            url_source=str(item.get("hostedUrl") or ""),
            description_raw=desc,
            pub_date=pub_dt,
            work_mode_hint=workplace_type,
            salary_display=sal_disp,
            company_has_eu_hub=True,
        )
        if item_out:
            results.append(item_out)
    return results


def _extract_ashby_items(payload: Any, company: str) -> list[dict[str, Any]]:
    raw_jobs = payload.get("jobs", []) if isinstance(payload, dict) else []
    results: list[dict[str, Any]] = []
    for item in raw_jobs:
        if not isinstance(item, dict):
            continue
        loc_name = str(item.get("location") or "")
        secondary = item.get("secondaryLocations")
        if isinstance(secondary, list) and secondary:
            extra = ", ".join(
                str(s.get("location") or "") for s in secondary if isinstance(s, dict) and s.get("location")
            )
            if extra:
                loc_name = f"{loc_name}, {extra}".strip(", ")
        is_remote = bool(item.get("isRemote"))
        desc = str(item.get("descriptionPlain") or item.get("descriptionHtml") or "")
        comp = item.get("compensation") if isinstance(item.get("compensation"), dict) else {}
        sal_disp = str(comp.get("compensationTierSummary") or "").strip() or "Consultar"
        item_out = _normalize_ats_entry(
            company=company,
            title=str(item.get("title") or ""),
            location_raw=loc_name,
            url_source=str(item.get("jobUrl") or item.get("applyUrl") or ""),
            description_raw=desc,
            pub_date=item.get("publishedAt"),
            work_mode_hint="Remote" if is_remote else "",
            salary_display=sal_disp,
            company_has_eu_hub=True,
        )
        if item_out:
            results.append(item_out)
    return results


def parse_ats_board_jobs(board: dict[str, str], payload: Any) -> list[dict[str, Any]]:
    """Convierte el JSON de Greenhouse, Lever o Ashby en registros normalizados TDM-compliant."""
    ats = str(board.get("ats") or "").strip().lower()
    company = str(board.get("company") or board.get("slug") or "Empresa IT").strip()
    if ats == "greenhouse":
        return _extract_greenhouse_items(payload, company)
    if ats == "lever":
        return _extract_lever_items(payload, company)
    if ats == "ashby":
        return _extract_ashby_items(payload, company)
    return []


def _fetch_single_board(board: dict[str, str]) -> list[dict[str, Any]]:
    ats = str(board.get("ats") or "").strip().lower()
    slug = str(board.get("slug") or "").strip()
    url = build_ats_api_url(ats, slug)
    if not url or not is_safe_public_url(url, resolve_dns=False):
        return []
    if not is_scraping_allowed(url):
        return []

    client = _get_client(f"{ats}:{slug}")
    try:
        resp = client.get(url, http_get=safe_http_get, conditional=True)
        if getattr(resp, "status_code", 0) == 304:
            print(f"ℹ️ ATS {ats}/{slug}: HTTP 304 Not Modified (sin cambios).")
            return []
        if not is_scraping_allowed(url, getattr(resp, "headers", None)):
            return []
        resp.raise_for_status()
        payload = resp.json()
        return parse_ats_board_jobs(board, payload)
    except Exception as exc:
        print(f"⚠️ ATS {ats}/{slug}: {exc}")
        return []


def get_ats_board_jobs(boards: list[dict[str, str]] | None = None) -> list[dict[str, Any]]:
    """Recopila ofertas IT en España/EMEA de tableros públicos Greenhouse, Lever y Ashby."""
    target_boards = boards if boards is not None else load_ats_boards_config()
    if not target_boards:
        return []

    print(f"🏢 Consultando {len(target_boards)} tableros ATS directos (Greenhouse/Lever/Ashby)...")
    jobs: list[dict[str, Any]] = []
    seen_urls: set[str] = set()

    with ThreadPoolExecutor(max_workers=min(4, len(target_boards))) as pool:
        futures = [pool.submit(_fetch_single_board, b) for b in target_boards]
        for fut in as_completed(futures):
            try:
                for item in fut.result() or []:
                    u = item.get("url_source", "")
                    if u and u not in seen_urls:
                        seen_urls.add(u)
                        jobs.append(item)
            except Exception:
                continue

    print(f"✅ Encontradas {len(jobs)} ofertas IT directas en ATS Boards.")
    return jobs


if __name__ == "__main__":
    sample = get_ats_board_jobs()
    print(f"Total ATS jobs: {len(sample)}")
