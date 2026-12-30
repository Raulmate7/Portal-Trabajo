#!/usr/bin/env python3
"""Validador CLI de JSON-LD JobPosting sobre URLs locales o de muestra (Fase 2).

Uso:
  python3 backend/scripts/validate_jobposting_jsonld.py --base-url http://127.0.0.1:3000 --sample 20
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from datetime import datetime
from typing import Any
from urllib.parse import urlparse

import requests

_LD_JSON_RE = re.compile(
    r'<script[^>]+type=["\']application/ld\+json["\'][^>]*>(.*?)</script>',
    re.IGNORECASE | re.DOTALL,
)
_BAD_SALARY_PLACEHOLDERS = ("ver en oferta", "ver salario", "consultar", "no especificado", "n/a")


def extract_jsonld_blocks(html: str) -> list[dict[str, Any]]:
    blocks: list[dict[str, Any]] = []
    for raw in _LD_JSON_RE.findall(html or ""):
        txt = raw.strip()
        if not txt:
            continue
        try:
            parsed = json.loads(txt)
        except json.JSONDecodeError:
            continue
        if isinstance(parsed, dict):
            blocks.append(parsed)
        elif isinstance(parsed, list):
            blocks.extend(item for item in parsed if isinstance(item, dict))
    return blocks


def validate_jobposting_obj(obj: dict[str, Any]) -> list[str]:
    errors: list[str] = []
    for req in ("title", "description", "datePosted", "validThrough", "hiringOrganization"):
        if not obj.get(req):
            errors.append(f"missing_field:{req}")

    desc = str(obj.get("description") or "").lower()
    for ph in _BAD_SALARY_PLACEHOLDERS:
        if f"salario: {ph}" in desc:
            errors.append(f"salary_placeholder_in_description:{ph}")

    vt = obj.get("validThrough")
    if isinstance(vt, str) and vt:
        try:
            datetime.fromisoformat(vt.replace("Z", "+00:00"))
        except ValueError:
            errors.append("invalid_validThrough_iso")

    if not isinstance(obj.get("directApply"), bool):
        errors.append("directApply_not_boolean")

    is_remote = obj.get("jobLocationType") == "TELECOMMUTE"
    if is_remote:
        if not obj.get("applicantLocationRequirements"):
            errors.append("missing_applicantLocationRequirements_for_telecommute")
        if obj.get("jobLocation"):
            errors.append("unexpected_jobLocation_for_telecommute")
    else:
        loc = obj.get("jobLocation")
        if not isinstance(loc, dict) or not loc.get("address"):
            errors.append("missing_jobLocation_address_for_non_remote")

    return errors


def validate_html_page(url: str, html: str, *, expect_jobposting: bool) -> list[str]:
    blocks = extract_jsonld_blocks(html)
    job_postings = [b for b in blocks if b.get("@type") == "JobPosting"]
    faq_pages = [b for b in blocks if b.get("@type") == "FAQPage"]
    errors: list[str] = []

    if expect_jobposting:
        if len(job_postings) != 1:
            errors.append(f"{url}: expected_1_JobPosting_got_{len(job_postings)}")
        else:
            for e in validate_jobposting_obj(job_postings[0]):
                errors.append(f"{url}: {e}")
        if faq_pages:
            errors.append(f"{url}: unexpected_FAQPage_on_job_detail")
    else:
        if job_postings:
            errors.append(f"{url}: unexpected_JobPosting_on_listing")
    return errors


def main() -> int:
    parser = argparse.ArgumentParser(description="Valida JSON-LD JobPosting en HTML renderizado.")
    parser.add_argument("--base-url", default="http://127.0.0.1:3000", help="URL base del servidor Next.js.")
    parser.add_argument("--sample", type=int, default=10, help="Número de ofertas a muestrear desde /api/jobs.")
    args = parser.parse_args()

    parsed = urlparse(args.base_url)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        print("❌ --base-url inválida", file=sys.stderr)
        return 2

    base = args.base_url.rstrip("/")
    all_errors: list[str] = []

    # 1. Validar que listados NO emitan JobPosting
    for listing_path in ("/trabajos/react", "/trabajos/python"):
        resp = requests.get(f"{base}{listing_path}", timeout=15)
        if resp.status_code == 200:
            all_errors.extend(validate_html_page(listing_path, resp.text, expect_jobposting=False))

    # 2. Muestrear ofertas activas desde /api/jobs usando su slug canónico y excluyendo fuentes sin JobPosting por ToS
    import os

    sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    from logic.slug import get_job_slug

    restricted_sources = {"himalayas", "remotive", "workingnomads"}
    jobs_resp = requests.get(f"{base}/api/jobs?limit={max(20, min(args.sample * 3, 100))}", timeout=15)
    jobs_resp.raise_for_status()
    payload = jobs_resp.json()
    jobs = payload.get("jobs", payload) if isinstance(payload, dict) else payload
    checked = 0
    for job in jobs or []:
        if checked >= args.sample:
            break
        jid = job.get("id")
        if not jid:
            continue
        src = str(job.get("source_key") or "").strip().lower()
        url_src = str(job.get("url_source") or "").lower()
        if src in restricted_sources or any(dom in url_src for dom in ("himalayas.app", "remotive.com", "workingnomads.com")):
            continue
        canonical_slug = get_job_slug(
            jid,
            job.get("title") or "",
            job.get("location") or "",
            job.get("company") or "",
            title_es=job.get("title_es"),
        )
        r = requests.get(f"{base}/job/{canonical_slug}", timeout=15, allow_redirects=True)
        if r.status_code != 200:
            continue
        checked += 1
        all_errors.extend(validate_html_page(f"/job/{canonical_slug}", r.text, expect_jobposting=True))

    print(f"🔎 Ofertas validadas: {checked} | Errores detectados: {len(all_errors)}")
    for err in all_errors:
        print(f"  - {err}")
    return 1 if all_errors else 0


if __name__ == "__main__":
    raise SystemExit(main())
